"use strict";
// Cálculos económicos. Fuente única de verdad:
//  - "Venta acordada" = sales.final_price (devengado, no es dinero).
//  - "Dinero cobrado / pagado" = movements (caja). Una seña, un cobro de contado y una cuota
//    son movimientos distintos vinculados a la misma venta: se suman UNA sola vez en caja y
//    se descuentan del saldo de la venta, nunca se agregan como ingresos adicionales.
//  - "Ganancia (resultado de gestión)" = precio final − costo de la unidad − costos de la operación.
const { r2, todayAR } = require("./util");

function convert(amount, from, to, fx) {
  if (from === to) return r2(amount);
  if (!fx || fx <= 0) return null;
  if (from === "USD" && to === "ARS") return r2(amount * fx);
  if (from === "ARS" && to === "USD") return r2(amount / fx);
  return null;
}

function expenseRows(db, where, params) {
  return db.prepare(`SELECT e.*, (SELECT COALESCE(SUM(m.amount),0) FROM movements m WHERE m.expense_id = e.id AND m.voided_at IS NULL AND m.type='egreso') AS paid
    FROM expenses e WHERE e.voided_at IS NULL AND ${where}`).all(...params);
}

function sumConverted(rows, currency) {
  let total = 0; const unconverted = [];
  for (const e of rows) {
    const v = convert(e.amount, e.currency, currency, e.fx_rate);
    if (v === null) unconverted.push(e.id); else total += v;
  }
  return { total: r2(total), unconverted };
}

// Costo y margen de una unidad.
function vehicleEconomics(db, v) {
  const unitCosts = expenseRows(db, "e.vehicle_id = ? AND e.kind = 'costo_unidad'", [v.id]);
  const prep = sumConverted(unitCosts, v.currency);
  const isConsignment = v.origin === "consignacion";
  const acquisition = isConsignment ? 0 : r2(v.purchase_price);
  const totalCost = r2(acquisition + prep.total);
  const list = v.list_price ? r2(v.list_price) : null;
  let consignmentPayoutEst = null;
  let estMargin = null;
  if (list !== null) {
    if (isConsignment) {
      if (v.consignment_owner_price) consignmentPayoutEst = r2(v.consignment_owner_price);
      else if (v.consignment_commission_type === "porcentaje") consignmentPayoutEst = r2(list - list * (v.consignment_commission_value || 0) / 100);
      else if (v.consignment_commission_type === "fijo") consignmentPayoutEst = r2(list - (v.consignment_commission_value || 0));
      estMargin = consignmentPayoutEst === null ? null : r2(list - consignmentPayoutEst - prep.total);
    } else {
      estMargin = r2(list - totalCost);
    }
  }
  return {
    currency: v.currency,
    acquisition,
    preparation_costs: prep.total,
    unconverted_expense_ids: prep.unconverted,
    total_cost: totalCost,
    own_investment: isConsignment ? prep.total : totalCost,
    consignment_payout_estimate: consignmentPayoutEst,
    estimated_margin: estMargin,
    estimated_margin_pct: estMargin !== null && list ? r2(estMargin / list * 100) : null,
    min_price_margin: v.min_price ? r2(v.min_price - (isConsignment ? (consignmentPayoutEst || 0) + prep.total : totalCost)) : null
  };
}

function planInfo(db, saleId) {
  const plan = db.prepare("SELECT * FROM installment_plans WHERE sale_id = ? AND status = 'activo'").get(saleId);
  if (!plan) return null;
  const today = todayAR();
  const items = db.prepare(`SELECT i.*, (SELECT COALESCE(SUM(m.amount),0) FROM movements m WHERE m.installment_id = i.id AND m.voided_at IS NULL AND m.type='ingreso') AS paid
    FROM installments i WHERE i.plan_id = ? ORDER BY i.number`).all(plan.id).map(i => decorateInstallment(i, today, plan.late_fee_pct_monthly));
  const total = r2(items.reduce((s, i) => s + i.amount, 0));
  const paid = r2(items.reduce((s, i) => s + i.paid, 0));
  return { ...plan, installments: items, total, paid, balance: r2(total - paid),
    overdue: items.filter(i => i.status === "vencida").length };
}

function decorateInstallment(i, today, lateFeePct) {
  i.paid = r2(i.paid);
  i.balance = r2(Math.max(0, i.amount - i.paid));
  if (i.balance <= 0.009) i.status = "pagada";
  else if (i.due_date < today) i.status = "vencida";
  else if (i.paid > 0) i.status = "parcial";
  else i.status = "pendiente";
  if (i.status === "vencida") {
    i.days_overdue = Math.round((Date.parse(today) - Date.parse(i.due_date)) / 86400000);
    // Recargo SOLO si se configuró un porcentaje (por defecto 0). Es una sugerencia, no se cobra automáticamente.
    i.suggested_late_fee = lateFeePct ? r2(i.balance * lateFeePct / 100 * (i.days_overdue / 30)) : 0;
  }
  return i;
}

// Estado de cuenta de una venta.
function saleSummary(db, sale) {
  const plan = planInfo(db, sale.id);
  const movs = db.prepare("SELECT * FROM movements WHERE sale_id = ? AND voided_at IS NULL ORDER BY date, id").all(sale.id);
  const collected = r2(movs.filter(m => m.type === "ingreso" && m.currency === sale.currency).reduce((s, m) => s + m.amount, 0));
  const refunded = r2(movs.filter(m => m.type === "egreso" && m.category === "Devolución a cliente" && m.currency === sale.currency).reduce((s, m) => s + m.amount, 0));
  const otherCurrency = movs.filter(m => m.currency !== sale.currency && m.type === "ingreso");
  const interest = plan ? r2(plan.interest_total) : 0;
  const totalDue = r2(sale.final_price + interest);
  const credits = r2(sale.trade_in_value + collected - refunded);
  const balance = sale.status === "anulada" ? 0 : r2(totalDue - credits);

  // Rentabilidad realizada
  const v = db.prepare("SELECT * FROM vehicles WHERE id = ?").get(sale.vehicle_id);
  const unitCosts = expenseRows(db, "e.vehicle_id = ? AND e.kind = 'costo_unidad'", [sale.vehicle_id]);
  const opCosts = expenseRows(db, "e.sale_id = ? AND e.kind IN ('comision','gasto_operacion','liquidacion_consignacion')", [sale.id]);
  const prep = sumConverted(unitCosts, sale.currency);
  const ops = sumConverted(opCosts, sale.currency);
  const acquisition = v.origin === "consignacion" ? 0 : (v.currency === sale.currency ? r2(v.purchase_price) : null);
  const cost = acquisition === null ? null : r2(acquisition + prep.total + ops.total);
  const margin = cost === null ? null : r2(sale.final_price - cost);

  return {
    total_due: totalDue, interest, collected, refunded, trade_in: r2(sale.trade_in_value), credits, balance,
    paid_off: balance <= 0.009,
    other_currency_payments: otherCurrency.length,
    movements: movs,
    plan,
    economics: {
      revenue: r2(sale.final_price), acquisition, preparation_costs: prep.total, operation_costs: ops.total,
      total_cost: cost, realized_margin: margin,
      realized_margin_pct: margin !== null && sale.final_price ? r2(margin / sale.final_price * 100) : null,
      unconverted_expense_ids: [...prep.unconverted, ...ops.unconverted]
    }
  };
}

function payablesList(db) {
  return expenseRows(db, "1=1", []).map(e => ({ ...e, paid: r2(e.paid), balance: r2(e.amount - e.paid) })).filter(e => e.balance > 0.009);
}

function expenseStatus(e) {
  const bal = r2(e.amount - e.paid);
  return bal <= 0.009 ? "pagado" : e.paid > 0 ? "parcial" : "pendiente";
}

module.exports = { convert, vehicleEconomics, saleSummary, planInfo, decorateInstallment, payablesList, expenseRows, expenseStatus };
