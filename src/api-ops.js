"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const U = require("./util");
const C = require("./config");
const F = require("./finance");
const { tx } = require("./db");

module.exports = function register(app) {
  const r = app.route;
  const H = app.helpers;
  const { audit, getOr404 } = H;

  function expireReservations(db) {
    db.prepare("UPDATE reservations SET status = 'vencida', updated_at = ? WHERE status = 'activa' AND expires_at < ?").run(U.nowIso(), U.todayAR());
  }
  app.expireReservations = expireReservations;

  function accountFor(db, id, currency) {
    if (!id) return null;
    const a = getOr404(db, "accounts", id, "Cuenta / caja no encontrada");
    if (a.currency !== currency) throw U.bad(`La cuenta "${a.name}" es en ${a.currency} y el importe en ${currency}`);
    return a;
  }
  // Aviso de saldo insuficiente: un egreso que deja la cuenta en negativo requiere confirmación explícita.
  function checkFunds(ctx, accountId, amount, force) {
    if (!accountId || force) return;
    const a = accountsWithBalance(ctx.db).find(z => z.id === Number(accountId));
    if (a && a.balance - amount < -0.009) throw Object.assign(U.bad(`La cuenta "${a.name}" tiene ${U.fmtMoney(a.balance, a.currency)} y el egreso es de ${U.fmtMoney(amount, a.currency)}: quedaría en negativo. Revisá si elegiste la cuenta correcta o si falta registrar un ingreso.`), { details: { can_force: true, insufficient_funds: true } });
  }
  app.checkFunds = checkFunds;
  function insertMovement(ctx, m) {
    const row = { date: m.date || U.todayAR(), type: m.type, category: m.category, concept: String(m.concept).slice(0, 200), amount: U.r2(m.amount), currency: m.currency,
      method: m.method || null, account_id: m.account_id || null, customer_id: m.customer_id || null, provider_id: m.provider_id || null, vehicle_id: m.vehicle_id || null,
      sale_id: m.sale_id || null, reservation_id: m.reservation_id || null, installment_id: m.installment_id || null, expense_id: m.expense_id || null,
      transfer_group: m.transfer_group || null, reference: m.reference || null, is_demo: m.is_demo || 0, created_by: ctx.user?.id || null, created_at: U.nowIso() };
    if (!(row.amount > 0)) throw U.bad("El importe debe ser mayor a cero");
    const cols = Object.keys(row);
    const id = Number(ctx.db.prepare(`INSERT INTO movements (${cols.join(",")}) VALUES (${cols.map(c => "@" + c).join(",")})`).run(row).lastInsertRowid);
    audit(ctx, "movement", id, "create", `${row.type === "ingreso" ? "Ingreso" : "Egreso"} ${row.category}: ${U.fmtMoney(row.amount, row.currency)} — ${row.concept}`);
    return id;
  }
  app.insertMovement = insertMovement;

  function closeLeads(ctx, customerId, vehicleId, leadId, status) {
    const now = U.nowIso();
    if (leadId) ctx.db.prepare("UPDATE leads SET status = ?, updated_at = ?, closed_at = CASE WHEN ? = 'vendido' THEN ? ELSE closed_at END WHERE id = ?").run(status, now, status, now, leadId);
    ctx.db.prepare(`UPDATE leads SET status = ?, updated_at = ?, closed_at = CASE WHEN ? = 'vendido' THEN ? ELSE closed_at END
      WHERE customer_id = ? AND (vehicle_id = ? OR vehicle_id IS NULL) AND status IN (${C.LEAD_OPEN.map(() => "?").join(",")})`).run(status, now, status, now, customerId, vehicleId, ...C.LEAD_OPEN);
  }

  // ---------- Reservas ----------
  r("GET", "/api/reservations", { perm: "deals.read" }, ctx => {
    expireReservations(ctx.db);
    const w = ["1=1"]; const p = [];
    if (ctx.query.status) w.push("r.status = ?"), p.push(ctx.query.status);
    const rows = ctx.db.prepare(`SELECT r.*, c.name AS customer_name, c.phone AS customer_phone, v.code AS vehicle_code, v.brand || ' ' || v.model || COALESCE(' ' || v.year,'') AS vehicle_title, u.name AS seller_name
      FROM reservations r JOIN customers c ON c.id = r.customer_id JOIN vehicles v ON v.id = r.vehicle_id LEFT JOIN users u ON u.id = r.seller_id WHERE ${w.join(" AND ")} ORDER BY r.id DESC LIMIT 300`).all(...p);
    return { rows };
  });
  r("POST", "/api/reservations", { perm: "deals.write" }, ctx => tx(ctx.db, () => {
    expireReservations(ctx.db);
    const b = ctx.body; const s = C.getSettings(ctx.db);
    const v = getOr404(ctx.db, "vehicles", b.vehicle_id, "Vehículo no encontrado");
    if (v.deleted_at) throw U.bad("La unidad está dada de baja");
    if (!["publicado", "listo"].includes(v.status)) throw U.bad(`No se puede reservar una unidad en estado "${C.VEHICLE_STATUSES[v.status]}"`);
    let customerId = U.idOrNull(b.customer_id);
    if (!customerId && b.customer) customerId = H.upsertCustomer(ctx, b.customer, { allowDuplicate: !!b.force });
    if (!customerId) throw U.bad("Indicá el cliente");
    getOr404(ctx.db, "customers", customerId, "Cliente no encontrado");
    const currency = U.currency(b.currency || v.currency);
    const deposit = U.num(b.deposit_amount, { min: 0, label: "Importe de seña" }) || 0;
    const date = U.date(b.date) || U.todayAR();
    const expires = U.date(b.expires_at, { label: "Vencimiento" }) || new Date(Date.parse(date) + s.commercial.reservation_days * 86400000).toISOString().slice(0, 10);
    if (expires < date) throw U.bad("El vencimiento no puede ser anterior a la fecha de reserva");
    const account = deposit ? accountFor(ctx.db, U.idOrNull(b.account_id), currency) : null;
    const agreed = U.num(b.agreed_price, { min: 0, label: "Precio acordado" });
    if (agreed && v.min_price && agreed < v.min_price && !ctx.can("vehicles.minprice")) throw U.bad("El precio acordado está por debajo del mínimo autorizado. Pedí autorización a un administrador.");
    const now = U.nowIso();
    const id = Number(ctx.db.prepare(`INSERT INTO reservations (vehicle_id, customer_id, seller_id, lead_id, date, expires_at, deposit_amount, currency, agreed_price, conditions, status, prev_vehicle_status, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'activa', ?, ?, ?, ?)`).run(v.id, customerId, U.idOrNull(b.seller_id) || ctx.user.id, U.idOrNull(b.lead_id), date, expires, deposit, currency, agreed,
      U.str(b.conditions, { max: 2000, label: "Condiciones" }), v.status, ctx.user.id, now, now).lastInsertRowid);
    if (deposit > 0) insertMovement(ctx, { date, type: "ingreso", category: "Seña", concept: `Seña reserva #${id} — ${H.vehicleTitle(v)} (${v.code})`, amount: deposit, currency,
      method: U.str(b.method, { max: 40 }), account_id: account?.id, customer_id: customerId, vehicle_id: v.id, reservation_id: id });
    ctx.db.prepare("UPDATE vehicles SET status = 'reservado', reserved_at = ?, updated_at = ? WHERE id = ?").run(now, now, v.id);
    audit(ctx, "vehicle", v.id, "reservation", `Reservado (reserva #${id}) — seña ${U.fmtMoney(deposit, currency)}, vence ${expires}`);
    closeLeads(ctx, customerId, v.id, U.idOrNull(b.lead_id), "reservado");
    return { id };
  }));
  r("POST", "/api/reservations/:id/cancel", { perm: "deals.cancel" }, ctx => tx(ctx.db, () => {
    const res = getOr404(ctx.db, "reservations", ctx.params.id, "Reserva no encontrada");
    if (!["activa", "vencida"].includes(res.status)) throw U.bad("La reserva ya fue cerrada");
    const reason = U.str(ctx.body.reason, { max: 300, required: true, label: "Motivo" });
    const outcome = res.deposit_amount > 0 ? U.oneOf(ctx.body.deposit_outcome, ["devuelta", "retenida"], { label: "Qué pasa con la seña" }) : "sin_sena";
    if (outcome === "devuelta") {
      const acc = accountFor(ctx.db, U.idOrNull(ctx.body.account_id), res.currency);
      checkFunds(ctx, acc?.id, res.deposit_amount, ctx.body.force);
      insertMovement(ctx, { type: "egreso", category: "Devolución de seña", concept: `Devolución seña reserva #${res.id}`, amount: res.deposit_amount, currency: res.currency,
        method: U.str(ctx.body.method, { max: 40 }), account_id: acc?.id, customer_id: res.customer_id, vehicle_id: res.vehicle_id, reservation_id: res.id });
    }
    ctx.db.prepare("UPDATE reservations SET status = 'cancelada', cancel_reason = ?, deposit_outcome = ?, updated_at = ? WHERE id = ?").run(reason, outcome, U.nowIso(), res.id);
    const v = ctx.db.prepare("SELECT * FROM vehicles WHERE id = ?").get(res.vehicle_id);
    if (v.status === "reservado") {
      const back = ["publicado", "listo"].includes(res.prev_vehicle_status) ? res.prev_vehicle_status : "listo";
      ctx.db.prepare("UPDATE vehicles SET status = ?, reserved_at = NULL, updated_at = ? WHERE id = ?").run(back, U.nowIso(), v.id);
    }
    ctx.db.prepare("UPDATE leads SET status = 'negociacion', updated_at = ? WHERE customer_id = ? AND vehicle_id = ? AND status = 'reservado'").run(U.nowIso(), res.customer_id, res.vehicle_id);
    audit(ctx, "vehicle", res.vehicle_id, "reservation_cancel", `Reserva #${res.id} cancelada (${reason}). Seña: ${outcome}`);
    return { ok: true };
  }));
  r("PUT", "/api/reservations/:id", { perm: "deals.write" }, ctx => {
    const res = getOr404(ctx.db, "reservations", ctx.params.id, "Reserva no encontrada");
    if (!["activa", "vencida"].includes(res.status)) throw U.bad("La reserva ya fue cerrada");
    const expires = U.date(ctx.body.expires_at, { required: true, label: "Vencimiento" });
    ctx.db.prepare("UPDATE reservations SET expires_at = ?, conditions = ?, status = CASE WHEN ? >= ? THEN 'activa' ELSE status END, updated_at = ? WHERE id = ?")
      .run(expires, U.str(ctx.body.conditions ?? res.conditions, { max: 2000 }), expires, U.todayAR(), U.nowIso(), res.id);
    audit(ctx, "vehicle", res.vehicle_id, "reservation", `Reserva #${res.id}: vencimiento ${expires}`);
    return { ok: true };
  });

  // ---------- Ventas ----------
  function nextSaleNumber(db) {
    const y = U.todayAR().slice(0, 4);
    const last = db.prepare("SELECT number FROM sales WHERE number LIKE ? ORDER BY id DESC LIMIT 1").get(`V${y}-%`);
    return `V${y}-${String(last ? parseInt(last.number.split("-")[1], 10) + 1 : 1).padStart(4, "0")}`;
  }
  r("GET", "/api/sales", { perm: "deals.read" }, ctx => {
    const q = ctx.query; const w = ["1=1"]; const p = [];
    if (q.status) w.push("s.status = ?"), p.push(q.status);
    if (q.from) w.push("s.date >= ?"), p.push(q.from);
    if (q.to) w.push("s.date <= ?"), p.push(q.to);
    if (q.seller_id) w.push("s.seller_id = ?"), p.push(Number(q.seller_id));
    if (ctx.user.role === "vendedor") w.push("s.seller_id = ?"), p.push(ctx.user.id);
    const rows = ctx.db.prepare(`SELECT s.*, c.name AS customer_name, v.code AS vehicle_code, v.brand || ' ' || v.model || COALESCE(' ' || v.year,'') AS vehicle_title, u.name AS seller_name
      FROM sales s JOIN customers c ON c.id = s.customer_id JOIN vehicles v ON v.id = s.vehicle_id LEFT JOIN users u ON u.id = s.seller_id WHERE ${w.join(" AND ")} ORDER BY s.date DESC, s.id DESC LIMIT 500`).all(...p);
    return { rows: rows.map(s => { const sum = F.saleSummary(ctx.db, s); return { ...s, balance: sum.balance, collected: sum.collected, has_plan: !!sum.plan, overdue: sum.plan?.overdue || 0,
      realized_margin: ctx.can("reports.financial") ? sum.economics.realized_margin : undefined }; }) };
  });
  r("POST", "/api/sales", { perm: "deals.write" }, ctx => tx(ctx.db, () => {
    expireReservations(ctx.db);
    const b = ctx.body; const s = C.getSettings(ctx.db);
    const v = getOr404(ctx.db, "vehicles", b.vehicle_id, "Vehículo no encontrado");
    if (v.deleted_at) throw U.bad("La unidad está dada de baja");
    const active = ctx.db.prepare("SELECT number FROM sales WHERE vehicle_id = ? AND status <> 'anulada'").get(v.id);
    if (active) throw U.conflict(`Esta unidad ya fue vendida en la operación ${active.number}`);
    if (!["publicado", "listo", "reservado"].includes(v.status)) throw U.bad(`No se puede vender una unidad en estado "${C.VEHICLE_STATUSES[v.status]}"`);
    let customerId = U.idOrNull(b.customer_id);
    let reservation = null;
    const openRes = ctx.db.prepare("SELECT * FROM reservations WHERE vehicle_id = ? AND status IN ('activa','vencida') ORDER BY id DESC LIMIT 1").get(v.id);
    if (openRes) {
      if (b.reservation_id && Number(b.reservation_id) !== openRes.id) throw U.bad("La reserva indicada no corresponde a esta unidad");
      if (customerId && customerId !== openRes.customer_id) throw U.bad("La unidad está reservada por otro cliente. Cancelá esa reserva antes de vender a un cliente distinto.");
      reservation = openRes; customerId = openRes.customer_id;
    }
    if (!customerId && b.customer) customerId = H.upsertCustomer(ctx, b.customer, { allowDuplicate: !!b.force });
    if (!customerId) throw U.bad("Indicá el comprador");
    const customer = getOr404(ctx.db, "customers", customerId, "Cliente no encontrado");
    const currency = v.currency;
    const finalPrice = U.num(b.final_price, { min: 1, required: true, label: "Precio final" });
    if (v.min_price && finalPrice < v.min_price && !ctx.can("vehicles.minprice")) throw U.bad("El precio final está por debajo del mínimo autorizado. Pedí autorización a un administrador.");
    const listPrice = v.list_price || finalPrice;
    const date = U.date(b.date) || U.todayAR();
    const sellerId = U.idOrNull(b.seller_id) || reservation?.seller_id || ctx.user.id;
    const seller = ctx.db.prepare("SELECT * FROM users WHERE id = ?").get(sellerId);
    const now = U.nowIso();
    const number = nextSaleNumber(ctx.db);

    // Parte de pago
    let tradeInValue = 0;
    const ti = b.trade_in && b.trade_in.brand ? b.trade_in : null;
    if (ti) tradeInValue = U.num(ti.value, { min: 1, required: true, label: "Valor de toma del usado" });
    if (tradeInValue >= finalPrice + 0.01) throw U.bad("El valor del usado no puede superar el precio de venta (registrá la diferencia a favor del cliente por separado)");

    const saleId = Number(ctx.db.prepare(`INSERT INTO sales (number, vehicle_id, customer_id, seller_id, reservation_id, lead_id, date, currency, list_price, discount, final_price, trade_in_value,
      payment_terms, delivery_planned_at, warranty_until, warranty_notes, notes, status, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmada', ?, ?, ?)`).run(number, v.id, customerId, sellerId, reservation?.id || null, U.idOrNull(b.lead_id), date, currency,
      listPrice, U.r2(Math.max(0, listPrice - finalPrice)), finalPrice, tradeInValue, U.str(b.payment_terms, { max: 2000, label: "Condiciones de pago" }),
      U.datetime(b.delivery_planned_at, { label: "Entrega prevista" }), U.date(b.warranty_until, { label: "Garantía hasta" }), U.str(b.warranty_notes, { max: 1000 }), U.str(b.notes, { max: 3000 }), ctx.user.id, now, now).lastInsertRowid);

    if (ti) {
      const tv = H.readVehicleInput(ctx, { origin: "parte_pago", brand: ti.brand, model: ti.model, version: ti.version, year: ti.year, km: ti.km, plate: ti.plate, vin: ti.vin,
        color: ti.color, fuel: ti.fuel, transmission: ti.transmission, currency, purchase_price: tradeInValue, owner_customer_id: customerId, internal_notes: U.str(ti.notes, { max: 2000 }) });
      tv.purchase_price = tradeInValue; // costo de la unidad tomada = valor reconocido al cliente
      Object.assign(tv, { code: H.nextCode(ctx.db), status: "ingresado", trade_in_sale_id: saleId, created_by: ctx.user.id, created_at: now, updated_at: now });
      tv.slug = `${U.slugify([tv.brand, tv.model, tv.version, tv.year].filter(Boolean).join(" "))}-${tv.code.toLowerCase()}`;
      const cols = Object.keys(tv);
      const tvId = Number(ctx.db.prepare(`INSERT INTO vehicles (${cols.join(",")}) VALUES (${cols.map(c => "@" + c).join(",")})`).run(tv).lastInsertRowid);
      ctx.db.prepare("UPDATE sales SET trade_in_vehicle_id = ? WHERE id = ?").run(tvId, saleId);
      audit(ctx, "vehicle", tvId, "create", `Ingreso ${tv.code} como parte de pago de la venta ${number}`);
    }
    // Seña aplicada: el dinero ya ingresó a caja; solo se vincula a la venta (no se vuelve a contar).
    if (reservation) {
      ctx.db.prepare("UPDATE movements SET sale_id = ? WHERE reservation_id = ? AND voided_at IS NULL").run(saleId, reservation.id);
      ctx.db.prepare("UPDATE reservations SET status = 'aplicada', sale_id = ?, updated_at = ? WHERE id = ?").run(saleId, now, reservation.id);
    }
    // Cobros al momento de la venta
    for (const pay of Array.isArray(b.payments) ? b.payments : []) {
      const amount = U.num(pay.amount, { min: 0.01, label: "Importe cobrado" });
      if (!amount) continue;
      const acc = accountFor(ctx.db, U.idOrNull(pay.account_id), currency);
      insertMovement(ctx, { date: U.date(pay.date) || date, type: "ingreso", category: "Cobro de venta", concept: `Cobro venta ${number} — ${H.vehicleTitle(v)}`, amount, currency,
        method: U.str(pay.method, { max: 40 }), account_id: acc?.id, customer_id: customerId, vehicle_id: v.id, sale_id: saleId, reference: U.str(pay.reference, { max: 100 }) });
    }
    const sale = ctx.db.prepare("SELECT * FROM sales WHERE id = ?").get(saleId);
    const sum0 = F.saleSummary(ctx.db, sale);
    if (sum0.balance < -0.009) throw U.bad(`Los cobros superan el precio de venta por ${U.fmtMoney(-sum0.balance, currency)}`);

    // Consignación: lo que se le debe al consignante es una cuenta por pagar y un costo de la operación.
    if (v.origin === "consignacion") {
      let payout = U.num(b.consignment_payout, { min: 0, label: "Liquidación al consignante" });
      if (payout === null) {
        if (v.consignment_owner_price) payout = v.consignment_owner_price;
        else if (v.consignment_commission_type === "porcentaje") payout = U.r2(finalPrice - finalPrice * (v.consignment_commission_value || 0) / 100);
        else if (v.consignment_commission_type === "fijo") payout = U.r2(finalPrice - (v.consignment_commission_value || 0));
        else throw U.bad("Indicá cuánto se le liquida al consignante");
      }
      if (payout > finalPrice) throw U.bad("La liquidación al consignante no puede superar el precio de venta");
      ctx.db.prepare("UPDATE sales SET consignment_payout = ? WHERE id = ?").run(payout, saleId);
      ctx.db.prepare(`INSERT INTO expenses (kind, vehicle_id, sale_id, payee_customer_id, category, description, date, due_date, amount, currency, created_by, created_at, updated_at)
        VALUES ('liquidacion_consignacion', ?, ?, ?, 'Liquidación consignación', ?, ?, ?, ?, ?, ?, ?, ?)`).run(v.id, saleId, v.owner_customer_id, `Liquidación ${v.code} — venta ${number}`, date, U.date(b.consignment_due) || date, payout, currency, ctx.user.id, now, now);
    }
    // Gastos de la operación a cargo de la agencia
    for (const g of Array.isArray(b.operation_expenses) ? b.operation_expenses : []) {
      const amount = U.num(g.amount, { min: 0.01, label: "Gasto de operación" });
      if (!amount) continue;
      ctx.db.prepare(`INSERT INTO expenses (kind, vehicle_id, sale_id, provider_id, category, description, date, amount, currency, created_by, created_at, updated_at)
        VALUES ('gasto_operacion', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(v.id, saleId, U.idOrNull(g.provider_id), U.str(g.category, { max: 60 }) || "Gestoría", U.str(g.description, { max: 200 }), date, amount, currency, ctx.user.id, now, now);
    }
    // Comisión del vendedor (configurable: % sobre precio o sobre margen)
    const pct = U.num(b.commission_pct ?? seller?.commission_pct ?? s.commercial.commission_default_pct, { min: 0, max: 100, label: "Comisión %" }) || 0;
    let commission = 0;
    if (pct > 0) {
      const marginBase = F.saleSummary(ctx.db, sale).economics.realized_margin;
      const base = s.commercial.commission_base === "precio" ? finalPrice : Math.max(0, marginBase || 0);
      commission = U.r2(base * pct / 100);
      if (commission > 0) ctx.db.prepare(`INSERT INTO expenses (kind, vehicle_id, sale_id, payee_user_id, category, description, date, amount, currency, created_by, created_at, updated_at)
        VALUES ('comision', ?, ?, ?, 'Comisión de venta', ?, ?, ?, ?, ?, ?, ?)`).run(v.id, saleId, sellerId, `Comisión ${pct}% venta ${number} (${seller?.name || ""})`, date, commission, currency, ctx.user.id, now, now);
    }
    ctx.db.prepare("UPDATE sales SET commission_pct = ?, commission_amount = ? WHERE id = ?").run(pct, commission, saleId);
    ctx.db.prepare("UPDATE vehicles SET status = 'vendido', sold_at = ?, updated_at = ? WHERE id = ?").run(now, now, v.id);
    // Tareas de entrega (checklist configurable)
    const insT = ctx.db.prepare("INSERT INTO tasks (title, type, priority, due_at, assigned_user_id, vehicle_id, customer_id, sale_id, created_by, created_at, updated_at) VALUES (?, 'entrega', 'alta', ?, ?, ?, ?, ?, ?, ?, ?)");
    for (const t of s.lists.delivery_checklist || []) insT.run(`${t} — ${number}`, U.datetime(b.delivery_planned_at), sellerId, v.id, customerId, saleId, ctx.user.id, now, now);
    closeLeads(ctx, customerId, v.id, U.idOrNull(b.lead_id), "vendido");
    audit(ctx, "vehicle", v.id, "sale", `Vendido — operación ${number} a ${customer.name} por ${U.fmtMoney(finalPrice, currency)}`);
    audit(ctx, "sale", saleId, "create", `Venta ${number}: ${H.vehicleTitle(v)} a ${customer.name}, ${U.fmtMoney(finalPrice, currency)}`);
    return { id: saleId, number };
  }));

  function saleOut(ctx, sale) {
    const sum = F.saleSummary(ctx.db, sale);
    const v = ctx.db.prepare("SELECT * FROM vehicles WHERE id = ?").get(sale.vehicle_id);
    const out = { ...sale, summary: sum, vehicle: { id: v.id, code: v.code, title: H.vehicleTitle(v), year: v.year, plate: v.plate, vin: v.vin, km: v.km, origin: v.origin, color: v.color, engine_number: v.engine_number },
      customer: ctx.db.prepare("SELECT id, name, phone, email, doc_type, doc_number, address, city FROM customers WHERE id = ?").get(sale.customer_id),
      seller_name: H.userName(ctx.db, sale.seller_id),
      trade_in_vehicle: sale.trade_in_vehicle_id ? ctx.db.prepare("SELECT id, code, brand, model, year, plate, status FROM vehicles WHERE id = ?").get(sale.trade_in_vehicle_id) : null,
      reservation: sale.reservation_id ? ctx.db.prepare("SELECT * FROM reservations WHERE id = ?").get(sale.reservation_id) : null,
      tasks: ctx.db.prepare("SELECT t.*, u.name AS assigned_name FROM tasks t LEFT JOIN users u ON u.id = t.assigned_user_id WHERE t.sale_id = ? ORDER BY t.id").all(sale.id),
      documents: ctx.can("files.private") ? H.filesFor(ctx.db, "sale", sale.id) : [],
      history: ctx.db.prepare("SELECT at, user_name, action, summary FROM audit_log WHERE entity = 'sale' AND entity_id = ? ORDER BY id DESC").all(sale.id) };
    if (ctx.can("expenses.read")) out.expenses = F.expenseRows(ctx.db, "e.sale_id = ?", [sale.id]).map(e => ({ ...e, status: F.expenseStatus(e) }));
    if (!ctx.can("reports.financial")) delete out.summary.economics;
    return out;
  }
  r("GET", "/api/sales/:id", { perm: "deals.read" }, ctx => {
    const sale = getOr404(ctx.db, "sales", ctx.params.id, "Venta no encontrada");
    if (ctx.user.role === "vendedor" && sale.seller_id !== ctx.user.id) throw U.forbidden("Esta venta pertenece a otro vendedor");
    return saleOut(ctx, sale);
  });
  r("PUT", "/api/sales/:id", { perm: "deals.write" }, ctx => {
    const sale = getOr404(ctx.db, "sales", ctx.params.id, "Venta no encontrada");
    if (sale.status === "anulada") throw U.bad("La venta está anulada");
    const b = ctx.body;
    ctx.db.prepare("UPDATE sales SET delivery_planned_at = ?, warranty_until = ?, warranty_notes = ?, payment_terms = ?, notes = ?, updated_at = ? WHERE id = ?")
      .run(U.datetime(b.delivery_planned_at ?? sale.delivery_planned_at), U.date(b.warranty_until ?? sale.warranty_until), U.str(b.warranty_notes ?? sale.warranty_notes, { max: 1000 }),
        U.str(b.payment_terms ?? sale.payment_terms, { max: 2000 }), U.str(b.notes ?? sale.notes, { max: 3000 }), U.nowIso(), sale.id);
    audit(ctx, "sale", sale.id, "update", `Venta ${sale.number} actualizada`);
    return { ok: true };
  });

  function registerSalePayment(ctx, sale, b) {
    if (sale.status === "anulada") throw U.bad("La venta está anulada");
    const sum = F.saleSummary(ctx.db, sale);
    const amount = U.num(b.amount, { min: 0.01, required: true, label: "Importe" });
    if (amount > sum.balance + 0.009) throw U.bad(`El cobro supera el saldo adeudado (${U.fmtMoney(sum.balance, sale.currency)})`);
    const acc = accountFor(ctx.db, U.idOrNull(b.account_id), sale.currency);
    const date = U.date(b.date) || U.todayAR();
    const v = ctx.db.prepare("SELECT * FROM vehicles WHERE id = ?").get(sale.vehicle_id);
    const base = { date, type: "ingreso", currency: sale.currency, method: U.str(b.method, { max: 40 }), account_id: acc?.id, customer_id: sale.customer_id, vehicle_id: sale.vehicle_id, sale_id: sale.id, reference: U.str(b.reference, { max: 100 }) };
    const ids = [];
    let left = amount;
    if (sum.plan) {
      let targets = sum.plan.installments.filter(i => i.balance > 0.009);
      if (b.installment_id) targets = targets.filter(i => i.id === Number(b.installment_id));
      for (const i of targets) {
        if (left <= 0.009) break;
        const part = U.r2(Math.min(left, i.balance));
        ids.push(insertMovement(ctx, { ...base, amount: part, category: "Cobro de cuota", installment_id: i.id, concept: `Cuota ${i.number}/${sum.plan.count} — venta ${sale.number}` }));
        left = U.r2(left - part);
      }
    }
    if (left > 0.009) ids.push(insertMovement(ctx, { ...base, amount: left, category: "Cobro de venta", concept: `Cobro venta ${sale.number} — ${H.vehicleTitle(v)}` }));
    audit(ctx, "sale", sale.id, "payment", `Cobro ${U.fmtMoney(amount, sale.currency)} (${ids.length} movimiento/s)`);
    return ids;
  }
  r("POST", "/api/sales/:id/payments", { perm: "installments.write" }, ctx => tx(ctx.db, () => {
    const sale = getOr404(ctx.db, "sales", ctx.params.id, "Venta no encontrada");
    return { movement_ids: registerSalePayment(ctx, sale, ctx.body) };
  }));

  r("POST", "/api/sales/:id/plan", { perm: "installments.write" }, ctx => tx(ctx.db, () => {
    const sale = getOr404(ctx.db, "sales", ctx.params.id, "Venta no encontrada");
    if (sale.status === "anulada") throw U.bad("La venta está anulada");
    if (ctx.db.prepare("SELECT id FROM installment_plans WHERE sale_id = ? AND status = 'activo'").get(sale.id)) throw U.conflict("La venta ya tiene un plan de cuotas activo");
    const sum = F.saleSummary(ctx.db, sale);
    const b = ctx.body; const s = C.getSettings(ctx.db);
    const principal = U.num(b.principal ?? sum.balance, { min: 1, required: true, label: "Saldo a financiar" });
    if (principal > sum.balance + 0.009) throw U.bad(`El monto a financiar supera el saldo adeudado (${U.fmtMoney(sum.balance, sale.currency)})`);
    const count = U.num(b.count, { min: 1, max: 120, int: true, required: true, label: "Cantidad de cuotas" });
    const firstDue = U.date(b.first_due, { required: true, label: "Primer vencimiento" });
    const freq = U.num(b.frequency_months, { min: 1, max: 12, int: true, label: "Frecuencia (meses)" }) || 1;
    // Interés: lo define la agencia. Se puede indicar el importe de cada cuota o el interés total; por defecto 0.
    let interest = U.num(b.interest_total, { min: 0, label: "Interés total" }) || 0;
    const perInst = U.num(b.installment_amount, { min: 0.01, label: "Importe de cuota" });
    if (perInst) {
      interest = U.r2(perInst * count - principal);
      if (interest < -0.01 * count) throw U.bad("La suma de las cuotas es menor al saldo a financiar");
      interest = Math.max(0, interest);
    }
    const total = U.r2(principal + interest);
    const late = U.num(b.late_fee_pct_monthly ?? s.commercial.late_fee_pct_monthly, { min: 0, max: 100, label: "Recargo por mora % mensual" }) || 0;
    const planId = Number(ctx.db.prepare(`INSERT INTO installment_plans (sale_id, customer_id, currency, principal, interest_total, count, first_due, frequency_months, late_fee_pct_monthly, terms, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(sale.id, sale.customer_id, sale.currency, principal, interest, count, firstDue, freq, late, U.str(b.terms, { max: 2000, label: "Condiciones" }), ctx.user.id, U.nowIso()).lastInsertRowid);
    const each = perInst || Math.floor(total / count * 100) / 100;
    const ins = ctx.db.prepare("INSERT INTO installments (plan_id, number, due_date, amount) VALUES (?, ?, ?, ?)");
    let acc = 0;
    for (let n = 1; n <= count; n++) {
      const amt = n === count ? U.r2(total - acc) : U.r2(each);
      acc = U.r2(acc + amt);
      ins.run(planId, n, U.addMonths(firstDue, (n - 1) * freq), amt);
    }
    audit(ctx, "sale", sale.id, "plan", `Plan de ${count} cuotas sobre ${U.fmtMoney(principal, sale.currency)}${interest ? ` + interés ${U.fmtMoney(interest, sale.currency)}` : ""}`);
    return { id: planId };
  }));
  r("POST", "/api/sales/:id/plan/cancel", { perm: "installments.write" }, ctx => {
    const sale = getOr404(ctx.db, "sales", ctx.params.id);
    const plan = ctx.db.prepare("SELECT * FROM installment_plans WHERE sale_id = ? AND status = 'activo'").get(sale.id);
    if (!plan) throw U.bad("No hay plan activo");
    const paid = ctx.db.prepare("SELECT COUNT(*) n FROM movements m JOIN installments i ON i.id = m.installment_id WHERE i.plan_id = ? AND m.voided_at IS NULL").get(plan.id).n;
    if (paid) throw U.bad("El plan tiene cuotas cobradas; no se puede anular. Para refinanciar, contactá al administrador.");
    ctx.db.prepare("UPDATE installment_plans SET status = 'anulado' WHERE id = ?").run(plan.id);
    audit(ctx, "sale", sale.id, "plan_cancel", `Plan de cuotas #${plan.id} anulado: ${U.str(ctx.body.reason, { max: 200 }) || "sin motivo"}`);
    return { ok: true };
  });

  r("POST", "/api/sales/:id/deliver", { perm: "deals.write" }, ctx => tx(ctx.db, () => {
    const sale = getOr404(ctx.db, "sales", ctx.params.id, "Venta no encontrada");
    if (sale.status !== "confirmada") throw U.bad("Solo se puede entregar una venta confirmada");
    const sum = F.saleSummary(ctx.db, sale);
    if (sum.balance > 0.009 && !sum.plan && !ctx.body.force) throw Object.assign(U.bad(`La venta tiene saldo pendiente de ${U.fmtMoney(sum.balance, sale.currency)} y no tiene plan de cuotas`), { details: { can_force: true } });
    const when = U.datetime(ctx.body.delivered_at) || U.nowLocal();
    ctx.db.prepare("UPDATE sales SET status = 'entregada', delivered_at = ?, updated_at = ? WHERE id = ?").run(when, U.nowIso(), sale.id);
    ctx.db.prepare("UPDATE vehicles SET status = 'entregado', delivered_at = ?, updated_at = ? WHERE id = ?").run(when, U.nowIso(), sale.vehicle_id);
    // Seguimiento posventa automático (días configurables en Parámetros)
    const days = (C.getSettings(ctx.db).commercial.postsale_days || []).map(Number).filter(n => n > 0 && n <= 730);
    const veh = ctx.db.prepare("SELECT brand, model FROM vehicles WHERE id = ?").get(sale.vehicle_id);
    const cust = ctx.db.prepare("SELECT name FROM customers WHERE id = ?").get(sale.customer_id);
    for (const dd of days) {
      const due = new Date(Date.parse(when.slice(0, 10)) + dd * 86400000).toISOString().slice(0, 10) + "T10:00";
      ctx.db.prepare("INSERT INTO tasks (title, type, priority, due_at, assigned_user_id, vehicle_id, customer_id, sale_id, created_by, created_at, updated_at) VALUES (?, 'posventa', 'media', ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(`Seguimiento posventa ${dd} días — ${cust.name} (${veh.brand} ${veh.model})`, due, sale.seller_id, sale.vehicle_id, sale.customer_id, sale.id, ctx.user.id, U.nowIso(), U.nowIso());
    }
    audit(ctx, "vehicle", sale.vehicle_id, "delivery", `Entregado — venta ${sale.number}${sum.balance > 0.009 ? ` (saldo pendiente ${U.fmtMoney(sum.balance, sale.currency)})` : ""}`);
    audit(ctx, "sale", sale.id, "delivery", `Entrega registrada ${when.replace("T", " ")}${ctx.body.notes ? ": " + String(ctx.body.notes).slice(0, 200) : ""}`);
    return { ok: true };
  }));
  r("POST", "/api/sales/:id/cancel", { perm: "deals.cancel" }, ctx => tx(ctx.db, () => {
    const sale = getOr404(ctx.db, "sales", ctx.params.id, "Venta no encontrada");
    if (sale.status === "anulada") throw U.bad("La venta ya está anulada");
    if (sale.status === "entregada" && ctx.user.role !== "admin") throw U.forbidden("Solo un administrador puede anular una venta ya entregada");
    const reason = U.str(ctx.body.reason, { max: 300, required: true, label: "Motivo de anulación" });
    const sum = F.saleSummary(ctx.db, sale);
    ctx.db.prepare("UPDATE sales SET status = 'anulada', cancel_reason = ?, updated_at = ? WHERE id = ?").run(reason, U.nowIso(), sale.id);
    ctx.db.prepare("UPDATE installment_plans SET status = 'anulado' WHERE sale_id = ? AND status = 'activo'").run(sale.id);
    // Comisiones / liquidaciones sin pagos se anulan; las pagadas quedan para revisión.
    for (const e of F.expenseRows(ctx.db, "e.sale_id = ? AND e.kind IN ('comision','liquidacion_consignacion')", [sale.id])) {
      if (e.paid <= 0) ctx.db.prepare("UPDATE expenses SET voided_at = ?, void_reason = ? WHERE id = ?").run(U.nowIso(), `Venta ${sale.number} anulada`, e.id);
    }
    ctx.db.prepare("UPDATE vehicles SET status = 'listo', sold_at = NULL, delivered_at = NULL, updated_at = ? WHERE id = ?").run(U.nowIso(), sale.vehicle_id);
    ctx.db.prepare("UPDATE tasks SET status = 'cancelada', updated_at = ? WHERE sale_id = ? AND status IN ('pendiente','en_curso')").run(U.nowIso(), sale.id);
    audit(ctx, "sale", sale.id, "cancel", `Venta ${sale.number} anulada: ${reason}`);
    audit(ctx, "vehicle", sale.vehicle_id, "sale_cancel", `Venta ${sale.number} anulada — la unidad vuelve a "Listo para publicar"`);
    const warnings = [];
    if (sum.collected > 0) warnings.push(`Se habían cobrado ${U.fmtMoney(sum.collected, sale.currency)}. Si corresponde devolverlos, registrá el egreso "Devolución a cliente" en Caja vinculado a esta venta.`);
    if (sale.trade_in_vehicle_id) warnings.push("Revisá la unidad recibida en parte de pago: sigue en stock.");
    return { ok: true, warnings };
  }));

  // ---------- Pruebas de manejo (registro de quién manejó cada unidad y cuándo) ----------
  const TD_SQL = `SELECT t.*, v.code AS vehicle_code, v.brand || ' ' || v.model || COALESCE(' ' || v.year, '') AS vehicle_title, v.plate, c.name AS customer_name, c.phone AS customer_phone, u.name AS companion_name
    FROM test_drives t JOIN vehicles v ON v.id = t.vehicle_id JOIN customers c ON c.id = t.customer_id LEFT JOIN users u ON u.id = t.companion_user_id`;
  r("GET", "/api/test-drives", { perm: "leads.read" }, ctx => {
    const w = ["1=1"]; const p = [];
    if (ctx.query.status) w.push("t.status = ?"), p.push(ctx.query.status);
    if (ctx.query.vehicle_id) w.push("t.vehicle_id = ?"), p.push(Number(ctx.query.vehicle_id));
    if (ctx.query.customer_id) w.push("t.customer_id = ?"), p.push(Number(ctx.query.customer_id));
    return { rows: ctx.db.prepare(`${TD_SQL} WHERE ${w.join(" AND ")} ORDER BY t.status = 'en_curso' DESC, t.out_at DESC LIMIT 200`).all(...p) };
  });
  r("POST", "/api/test-drives", { perm: "leads.write" }, ctx => tx(ctx.db, () => {
    const b = ctx.body;
    const v = getOr404(ctx.db, "vehicles", b.vehicle_id, "Vehículo no encontrado");
    if (v.deleted_at || ["vendido", "entregado", "retirado"].includes(v.status)) throw U.bad(`La unidad está "${C.VEHICLE_STATUSES[v.status]}": no se puede hacer una prueba de manejo`);
    const busy = ctx.db.prepare("SELECT id FROM test_drives WHERE vehicle_id = ? AND status = 'en_curso'").get(v.id);
    if (busy) throw U.conflict("Esta unidad ya está en una prueba de manejo. Registrá el regreso antes de iniciar otra.");
    let customerId = U.idOrNull(b.customer_id);
    if (!customerId && b.customer) customerId = H.upsertCustomer(ctx, b.customer, { allowDuplicate: !!b.force });
    if (!customerId) throw U.bad("Indicá el cliente");
    const cust = getOr404(ctx.db, "customers", customerId, "Cliente no encontrado");
    const expiry = U.date(b.license_expiry, { required: true, label: "Vencimiento de la licencia" });
    if (expiry < U.todayAR()) throw U.bad("La licencia de conducir está vencida: no se puede iniciar la prueba");
    const row = {
      vehicle_id: v.id, customer_id: customerId, lead_id: U.idOrNull(b.lead_id),
      driver_name: U.str(b.driver_name || cust.name, { max: 120, required: true, label: "Conductor" }),
      driver_doc: U.str(b.driver_doc || cust.doc_number, { max: 20, required: true, label: "DNI del conductor" }),
      license_number: U.str(b.license_number, { max: 30, required: true, label: "N° de licencia" }), license_expiry: expiry,
      companion_user_id: U.idOrNull(b.companion_user_id) || ctx.user.id,
      out_at: U.datetime(b.out_at) || U.nowLocal(), km_out: U.num(b.km_out ?? v.km, { min: 0, int: true, label: "Km de salida" }),
      notes: U.str(b.notes, { max: 1000 }), created_by: ctx.user.id, created_at: U.nowIso()
    };
    const cols = Object.keys(row);
    const id = Number(ctx.db.prepare(`INSERT INTO test_drives (${cols.join(",")}) VALUES (${cols.map(c => "@" + c).join(",")})`).run(row).lastInsertRowid);
    ctx.db.prepare("INSERT INTO activities (customer_id, lead_id, vehicle_id, type, note, at, user_id) VALUES (?, ?, ?, 'prueba_manejo', ?, ?, ?)")
      .run(customerId, row.lead_id, v.id, `Salida a prueba de manejo con ${H.vehicleTitle(v)} (${v.code}). Conductor: ${row.driver_name}, licencia ${row.license_number}.`, U.nowIso(), ctx.user.id);
    ctx.db.prepare(`UPDATE leads SET status = 'visita', updated_at = ?, first_response_at = COALESCE(first_response_at, ?) WHERE customer_id = ? AND (vehicle_id = ? OR id = ?) AND status IN ('nueva','contactado','interesado')`)
      .run(U.nowIso(), U.nowIso(), customerId, v.id, row.lead_id || 0);
    audit(ctx, "vehicle", v.id, "test_drive", `Prueba de manejo #${id}: salida con ${row.driver_name} (licencia ${row.license_number}) — km ${row.km_out ?? "—"}`);
    // Si había una tarea de prueba de manejo pendiente para este cliente y unidad, se marca hecha
    ctx.db.prepare("UPDATE tasks SET status = 'hecha', done_at = ?, updated_at = ? WHERE type = 'prueba_manejo' AND status IN ('pendiente','en_curso') AND vehicle_id = ? AND customer_id = ?").run(U.nowIso(), U.nowIso(), v.id, customerId);
    return { id };
  }));
  r("POST", "/api/test-drives/:id/finish", { perm: "leads.write" }, ctx => tx(ctx.db, () => {
    const t = getOr404(ctx.db, "test_drives", ctx.params.id, "Prueba no encontrada");
    if (t.status !== "en_curso") throw U.bad("La prueba ya fue cerrada");
    const kmBack = U.num(ctx.body.km_back, { min: 0, int: true, required: true, label: "Km de regreso" });
    if (t.km_out !== null && kmBack < t.km_out) throw U.bad(`El km de regreso (${kmBack}) no puede ser menor al de salida (${t.km_out})`);
    if (t.km_out !== null && kmBack - t.km_out > 300) throw U.bad("Más de 300 km de diferencia: revisá el kilometraje cargado");
    const damage = U.bool(ctx.body.damage);
    const notes = U.str(ctx.body.return_notes, { max: 1000, label: "Observaciones del regreso" });
    if (damage && !notes) throw U.bad("Describí el daño o la novedad en las observaciones");
    const back = U.datetime(ctx.body.back_at) || U.nowLocal();
    ctx.db.prepare("UPDATE test_drives SET status = 'finalizada', back_at = ?, km_back = ?, damage = ?, return_notes = ? WHERE id = ?").run(back, kmBack, damage, notes, t.id);
    const v = ctx.db.prepare("SELECT * FROM vehicles WHERE id = ?").get(t.vehicle_id);
    if (v.km === null || kmBack > v.km) ctx.db.prepare("UPDATE vehicles SET km = ?, updated_at = ? WHERE id = ?").run(kmBack, U.nowIso(), v.id);
    audit(ctx, "vehicle", v.id, "test_drive", `Prueba de manejo #${t.id}: regreso — km ${kmBack} (${t.km_out !== null ? kmBack - t.km_out + " km recorridos" : ""})${damage ? " — CON NOVEDADES: " + notes : ""}`);
    if (damage) ctx.db.prepare("INSERT INTO tasks (title, type, priority, vehicle_id, customer_id, notes, created_by, created_at, updated_at) VALUES (?, 'preparacion', 'alta', ?, ?, ?, ?, ?, ?)")
      .run(`Revisar novedad tras prueba de manejo — ${v.code}`, v.id, t.customer_id, notes, ctx.user.id, U.nowIso(), U.nowIso());
    return { ok: true };
  }));
  r("POST", "/api/test-drives/:id/cancel", { perm: "leads.write" }, ctx => {
    const t = getOr404(ctx.db, "test_drives", ctx.params.id, "Prueba no encontrada");
    if (t.status !== "en_curso") throw U.bad("La prueba ya fue cerrada");
    const reason = U.str(ctx.body.reason, { max: 300, required: true, label: "Motivo" });
    ctx.db.prepare("UPDATE test_drives SET status = 'cancelada', return_notes = ? WHERE id = ?").run(reason, t.id);
    audit(ctx, "vehicle", t.vehicle_id, "test_drive", `Prueba de manejo #${t.id} cancelada: ${reason}`);
    return { ok: true };
  });

  // ---------- Cuotas y cuentas por cobrar ----------
  function receivables(ctx) {
    const sales = ctx.db.prepare(`SELECT s.*, c.name AS customer_name, c.phone AS customer_phone, v.code AS vehicle_code, v.brand || ' ' || v.model AS vehicle_title
      FROM sales s JOIN customers c ON c.id = s.customer_id JOIN vehicles v ON v.id = s.vehicle_id WHERE s.status <> 'anulada'`).all();
    return sales.map(s => { const sum = F.saleSummary(ctx.db, s); return { ...s, balance: sum.balance, collected: sum.collected, total_due: sum.total_due,
      plan: sum.plan ? { id: sum.plan.id, count: sum.plan.count, overdue: sum.plan.overdue, next: sum.plan.installments.find(i => i.balance > 0.009) || null } : null }; })
      .filter(s => s.balance > 0.009);
  }
  app.helpers.receivablesByCustomer = ctx => {
    const out = {};
    for (const s of receivables(ctx)) { out[s.customer_id] = out[s.customer_id] || {}; out[s.customer_id][s.currency] = U.r2((out[s.customer_id][s.currency] || 0) + s.balance); }
    return out;
  };
  r("GET", "/api/receivables", { perm: "installments.read" }, ctx => {
    const rows = receivables(ctx).filter(s => ctx.user.role !== "vendedor" || s.seller_id === ctx.user.id);
    const totals = rows.reduce((a, s) => { a[s.currency] = U.r2((a[s.currency] || 0) + s.balance); return a; }, {});
    return { rows, totals };
  });
  r("GET", "/api/installments", { perm: "installments.read" }, ctx => {
    const s = C.getSettings(ctx.db);
    const plans = ctx.db.prepare(`SELECT p.*, sa.number AS sale_number, sa.seller_id, c.name AS customer_name, c.phone AS customer_phone, v.brand || ' ' || v.model AS vehicle_title
      FROM installment_plans p JOIN sales sa ON sa.id = p.sale_id JOIN customers c ON c.id = p.customer_id JOIN vehicles v ON v.id = sa.vehicle_id WHERE p.status = 'activo'`).all();
    const today = U.todayAR(); const soon = U.todayAR(Number(ctx.query.days || s.commercial.installment_alert_days));
    let rows = [];
    for (const p of plans) {
      if (ctx.user.role === "vendedor" && p.seller_id !== ctx.user.id) continue;
      const items = ctx.db.prepare(`SELECT i.*, (SELECT COALESCE(SUM(m.amount),0) FROM movements m WHERE m.installment_id = i.id AND m.voided_at IS NULL AND m.type='ingreso') AS paid FROM installments i WHERE plan_id = ? ORDER BY number`).all(p.id);
      for (const i of items) rows.push({ ...F.decorateInstallment(i, today, p.late_fee_pct_monthly), plan_id: p.id, count: p.count, currency: p.currency, sale_id: p.sale_id, sale_number: p.sale_number,
        customer_id: p.customer_id, customer_name: p.customer_name, customer_phone: p.customer_phone, vehicle_title: p.vehicle_title });
    }
    const f = ctx.query.filter || "pendientes";
    if (f === "vencidas") rows = rows.filter(i => i.status === "vencida");
    else if (f === "proximas") rows = rows.filter(i => i.balance > 0.009 && i.due_date >= today && i.due_date <= soon);
    else if (f === "pendientes") rows = rows.filter(i => i.balance > 0.009);
    rows.sort((a, b) => a.due_date.localeCompare(b.due_date));
    const totals = {};
    for (const i of rows) { totals[i.currency] = totals[i.currency] || { count: 0, balance: 0 }; totals[i.currency].count++; totals[i.currency].balance = U.r2(totals[i.currency].balance + i.balance); }
    return { rows, totals, today, soon };
  });
  r("GET", "/api/payables", { perm: "expenses.read" }, ctx => {
    const rows = F.payablesList(ctx.db).map(e => ({ ...e, status: F.expenseStatus(e),
      payee: e.provider_id ? ctx.db.prepare("SELECT name FROM providers WHERE id = ?").get(e.provider_id)?.name : e.payee_customer_id ? ctx.db.prepare("SELECT name FROM customers WHERE id = ?").get(e.payee_customer_id)?.name : e.payee_user_id ? H.userName(ctx.db, e.payee_user_id) : null,
      vehicle_code: e.vehicle_id ? ctx.db.prepare("SELECT code FROM vehicles WHERE id = ?").get(e.vehicle_id)?.code : null }));
    rows.sort((a, b) => (a.due_date || a.date).localeCompare(b.due_date || b.date));
    const totals = rows.reduce((a, e) => { a[e.currency] = U.r2((a[e.currency] || 0) + e.balance); return a; }, {});
    return { rows, totals };
  });

  // ---------- Caja ----------
  function accountsWithBalance(db) {
    return db.prepare(`SELECT a.*, a.opening_balance
      + COALESCE((SELECT SUM(amount) FROM movements m WHERE m.account_id = a.id AND m.voided_at IS NULL AND m.type = 'ingreso'),0)
      - COALESCE((SELECT SUM(amount) FROM movements m WHERE m.account_id = a.id AND m.voided_at IS NULL AND m.type = 'egreso'),0) AS balance,
      (SELECT COUNT(*) FROM movements m WHERE m.account_id = a.id AND m.voided_at IS NULL AND m.reconciled = 0) AS unreconciled
      FROM accounts a ORDER BY a.active DESC, a.name`).all().map(a => ({ ...a, balance: U.r2(a.balance) }));
  }
  r("GET", "/api/accounts", { perm: "cash.read" }, ctx => ({ rows: accountsWithBalance(ctx.db) }));
  r("POST", "/api/accounts", { perm: "cash.write" }, ctx => {
    const b = ctx.body;
    const id = Number(ctx.db.prepare("INSERT INTO accounts (name, currency, type, opening_balance, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(U.str(b.name, { max: 60, required: true, label: "Nombre" }), U.currency(b.currency), U.oneOf(b.type, ["caja", "banco", "billetera", "otro"], { fallback: "caja" }), U.num(b.opening_balance, { label: "Saldo inicial" }) || 0, U.nowIso()).lastInsertRowid);
    audit(ctx, "account", id, "create", `Cuenta creada: ${b.name}`);
    return { id };
  });
  r("PUT", "/api/accounts/:id", { perm: "cash.write" }, ctx => {
    const a = getOr404(ctx.db, "accounts", ctx.params.id);
    ctx.db.prepare("UPDATE accounts SET name = ?, type = ?, active = ? WHERE id = ?").run(U.str(ctx.body.name ?? a.name, { max: 60, required: true }), U.oneOf(ctx.body.type ?? a.type, ["caja", "banco", "billetera", "otro"]), ctx.body.active === undefined ? a.active : U.bool(ctx.body.active), a.id);
    return { ok: true };
  });
  // Arqueo: se compara lo contado con el saldo del sistema; la diferencia queda registrada y puede ajustarse.
  r("POST", "/api/accounts/:id/count", { perm: "cash.write" }, ctx => tx(ctx.db, () => {
    const a = getOr404(ctx.db, "accounts", ctx.params.id, "Cuenta no encontrada");
    const counted = U.num(ctx.body.counted_amount, { min: 0, required: true, label: "Importe contado" });
    const system = accountsWithBalance(ctx.db).find(z => z.id === a.id).balance;
    const diff = U.r2(counted - system);
    const notes = U.str(ctx.body.notes, { max: 500, label: "Observaciones" });
    if (Math.abs(diff) > 0.009 && ctx.body.adjust && !notes) throw U.bad("Para ajustar una diferencia indicá el motivo en observaciones");
    let mid = null;
    if (Math.abs(diff) > 0.009 && ctx.body.adjust) {
      mid = insertMovement(ctx, { type: diff > 0 ? "ingreso" : "egreso", category: "Ajuste de arqueo", concept: `Ajuste de arqueo ${a.name}: ${notes}`, amount: Math.abs(diff), currency: a.currency, account_id: a.id });
    }
    const id = Number(ctx.db.prepare("INSERT INTO cash_counts (account_id, counted_at, counted_amount, system_balance, difference, adjustment_movement_id, notes, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(a.id, U.nowLocal(), counted, system, diff, mid, notes, ctx.user.id, U.nowIso()).lastInsertRowid);
    audit(ctx, "account", a.id, "count", `Arqueo de ${a.name}: contado ${U.fmtMoney(counted, a.currency)}, sistema ${U.fmtMoney(system, a.currency)}, diferencia ${U.fmtMoney(diff, a.currency)}${mid ? " (ajustada)" : ""}`);
    return { id, system_balance: system, difference: diff, adjusted: !!mid };
  }));
  r("GET", "/api/cash-counts", { perm: "cash.read" }, ctx => ({
    rows: ctx.db.prepare("SELECT k.*, a.name AS account_name, a.currency, u.name AS user_name FROM cash_counts k JOIN accounts a ON a.id = k.account_id LEFT JOIN users u ON u.id = k.user_id ORDER BY k.id DESC LIMIT 100").all()
  }));
  r("GET", "/api/movements", { perm: "cash.read" }, ctx => {
    const q = ctx.query; const w = ["1=1"]; const p = [];
    if (q.voided !== "1") w.push("m.voided_at IS NULL");
    if (q.from) w.push("m.date >= ?"), p.push(q.from);
    if (q.to) w.push("m.date <= ?"), p.push(q.to);
    if (q.type) w.push("m.type = ?"), p.push(q.type);
    if (q.account_id) w.push("m.account_id = ?"), p.push(Number(q.account_id));
    if (q.category) w.push("m.category = ?"), p.push(q.category);
    if (q.currency) w.push("m.currency = ?"), p.push(q.currency);
    if (q.customer_id) w.push("m.customer_id = ?"), p.push(Number(q.customer_id));
    if (q.vehicle_id) w.push("m.vehicle_id = ?"), p.push(Number(q.vehicle_id));
    if (q.sale_id) w.push("m.sale_id = ?"), p.push(Number(q.sale_id));
    if (q.reconciled === "0") w.push("m.reconciled = 0");
    if (q.q) { const like = `%${q.q}%`; w.push("(m.concept LIKE ? OR m.reference LIKE ?)"); p.push(like, like); }
    const rows = ctx.db.prepare(`SELECT m.*, a.name AS account_name, c.name AS customer_name, pr.name AS provider_name, v.code AS vehicle_code, s.number AS sale_number, u.name AS user_name
      FROM movements m LEFT JOIN accounts a ON a.id = m.account_id LEFT JOIN customers c ON c.id = m.customer_id LEFT JOIN providers pr ON pr.id = m.provider_id
      LEFT JOIN vehicles v ON v.id = m.vehicle_id LEFT JOIN sales s ON s.id = m.sale_id LEFT JOIN users u ON u.id = m.created_by
      WHERE ${w.join(" AND ")} ORDER BY m.date DESC, m.id DESC LIMIT 2000`).all(...p);
    const totals = {};
    for (const m of rows) {
      if (m.voided_at || m.category === "Transferencia interna") continue;
      totals[m.currency] = totals[m.currency] || { ingresos: 0, egresos: 0, neto: 0 };
      totals[m.currency][m.type === "ingreso" ? "ingresos" : "egresos"] = U.r2(totals[m.currency][m.type === "ingreso" ? "ingresos" : "egresos"] + m.amount);
      totals[m.currency].neto = U.r2(totals[m.currency].ingresos - totals[m.currency].egresos);
    }
    if (q.format === "csv") {
      ctx.res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="movimientos-${U.todayAR()}.csv"` });
      return void ctx.res.end(U.toCsv(rows, [["date", "Fecha"], ["type", "Tipo"], ["category", "Categoría"], ["concept", "Concepto"], ["amount", "Importe"], ["currency", "Moneda"], ["method", "Medio"],
        ["account_name", "Cuenta"], ["customer_name", "Cliente"], ["provider_name", "Proveedor"], ["vehicle_code", "Unidad"], ["sale_number", "Operación"], ["reference", "Referencia"], ["user_name", "Registró"], [m => m.reconciled ? "Sí" : "No", "Conciliado"], [m => m.voided_at ? "ANULADO" : "", "Anulado"]]));
    }
    return { rows, totals };
  });
  r("POST", "/api/movements", { perm: "cash.write" }, ctx => tx(ctx.db, () => {
    const b = ctx.body;
    if (b.sale_id || b.installment_id || b.reservation_id || b.expense_id) {
      // Devolución a cliente vinculada a una venta anulada
      if (b.sale_id && b.type === "egreso" && b.category === "Devolución a cliente") {
        const sale = getOr404(ctx.db, "sales", b.sale_id, "Venta no encontrada");
        const currency = sale.currency;
        const acc = accountFor(ctx.db, U.idOrNull(b.account_id), currency);
        return { id: insertMovement(ctx, { date: U.date(b.date) || U.todayAR(), type: "egreso", category: "Devolución a cliente", concept: U.str(b.concept, { max: 200 }) || `Devolución venta ${sale.number}`,
          amount: U.num(b.amount, { min: 0.01, required: true, label: "Importe" }), currency, method: U.str(b.method, { max: 40 }), account_id: acc?.id, customer_id: sale.customer_id, vehicle_id: sale.vehicle_id, sale_id: sale.id }) };
      }
      throw U.bad("Los cobros de ventas, cuotas, señas y pagos de gastos se registran desde su operación para mantener los saldos correctos");
    }
    const currency = U.currency(b.currency);
    const acc = accountFor(ctx.db, U.idOrNull(b.account_id), currency);
    if (b.type === "egreso") checkFunds(ctx, acc?.id, U.num(b.amount, { min: 0.01, required: true, label: "Importe" }), b.force);
    const id = insertMovement(ctx, { date: U.date(b.date, { required: true }), type: U.oneOf(b.type, ["ingreso", "egreso"], { label: "Tipo" }),
      category: U.str(b.category, { max: 60, required: true, label: "Categoría" }), concept: U.str(b.concept, { max: 200, required: true, label: "Concepto" }),
      amount: U.num(b.amount, { min: 0.01, required: true, label: "Importe" }), currency, method: U.str(b.method, { max: 40 }), account_id: acc?.id,
      customer_id: U.idOrNull(b.customer_id), provider_id: U.idOrNull(b.provider_id), vehicle_id: U.idOrNull(b.vehicle_id), reference: U.str(b.reference, { max: 100 }) });
    return { id };
  }));
  r("POST", "/api/movements/:id/void", { perm: "cash.write" }, ctx => {
    const m = getOr404(ctx.db, "movements", ctx.params.id, "Movimiento no encontrado");
    if (m.voided_at) throw U.bad("El movimiento ya está anulado");
    const reason = U.str(ctx.body.reason, { max: 300, required: true, label: "Motivo" });
    tx(ctx.db, () => {
      ctx.db.prepare("UPDATE movements SET voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?").run(U.nowIso(), ctx.user.id, reason, m.id);
      if (m.transfer_group) ctx.db.prepare("UPDATE movements SET voided_at = ?, voided_by = ?, void_reason = ? WHERE transfer_group = ? AND voided_at IS NULL").run(U.nowIso(), ctx.user.id, reason, m.transfer_group);
      audit(ctx, "movement", m.id, "void", `Movimiento anulado (${m.category} ${U.fmtMoney(m.amount, m.currency)}): ${reason}`);
      if (m.sale_id) audit(ctx, "sale", m.sale_id, "payment_void", `Cobro anulado ${U.fmtMoney(m.amount, m.currency)}: ${reason}`);
    });
    return { ok: true };
  });
  r("POST", "/api/movements/:id/reconcile", { perm: "cash.write" }, ctx => {
    const m = getOr404(ctx.db, "movements", ctx.params.id);
    ctx.db.prepare("UPDATE movements SET reconciled = ? WHERE id = ?").run(ctx.body.reconciled === false ? 0 : 1, m.id);
    return { ok: true };
  });
  r("POST", "/api/transfers", { perm: "cash.write" }, ctx => tx(ctx.db, () => {
    const b = ctx.body;
    const from = getOr404(ctx.db, "accounts", b.from_account_id, "Cuenta de origen no encontrada");
    const to = getOr404(ctx.db, "accounts", b.to_account_id, "Cuenta de destino no encontrada");
    if (from.id === to.id) throw U.bad("Elegí cuentas distintas");
    if (from.currency !== to.currency) throw U.bad("Las transferencias entre monedas distintas se registran como egreso e ingreso por separado (cambio de moneda)");
    const amount = U.num(b.amount, { min: 0.01, required: true, label: "Importe" });
    checkFunds(ctx, from.id, amount, b.force);
    const g = crypto.randomBytes(8).toString("hex"); const date = U.date(b.date) || U.todayAR();
    insertMovement(ctx, { date, type: "egreso", category: "Transferencia interna", concept: `Transferencia a ${to.name}`, amount, currency: from.currency, account_id: from.id, transfer_group: g });
    insertMovement(ctx, { date, type: "ingreso", category: "Transferencia interna", concept: `Transferencia desde ${from.name}`, amount, currency: to.currency, account_id: to.id, transfer_group: g });
    return { ok: true };
  }));

  // ---------- Tablero ----------
  r("GET", "/api/dashboard", ctx => {
    expireReservations(ctx.db);
    const db = ctx.db; const s = C.getSettings(db); const today = U.todayAR();
    const from = ctx.query.from || today.slice(0, 8) + "01"; const to = ctx.query.to || today;
    const counts = Object.fromEntries(Object.keys(C.VEHICLE_STATUSES).map(k => [k, 0]));
    for (const r of db.prepare("SELECT status, COUNT(*) n FROM vehicles WHERE deleted_at IS NULL GROUP BY status").all()) counts[r.status] = r.n;
    const stock = db.prepare(`SELECT * FROM vehicles WHERE deleted_at IS NULL AND status IN (${C.STOCK_STATUSES.map(() => "?").join(",")})`).all(...C.STOCK_STATUSES);
    const incomplete = stock.filter(v => ["listo", "publicado", "reservado"].includes(v.status) && H.publicationIssues(db, v).length).length;
    const stale = stock.filter(v => v.intake_date && U.daysBetween(v.intake_date, today) >= s.commercial.stale_days).length;
    const out = { period: { from, to }, counts, incomplete_publications: incomplete, stale_units: stale, stale_days: s.commercial.stale_days };
    const leadsNew = db.prepare("SELECT COUNT(*) n FROM leads WHERE status = 'nueva' AND first_response_at IS NULL").get().n;
    const lateLimit = new Date(Date.now() - s.commercial.lead_response_hours * 3600000).toISOString();
    out.leads = { unanswered: leadsNew, late: db.prepare("SELECT COUNT(*) n FROM leads WHERE status = 'nueva' AND first_response_at IS NULL AND created_at < ?").get(lateLimit).n,
      followups_due: db.prepare("SELECT COUNT(*) n FROM leads WHERE next_action_at IS NOT NULL AND next_action_at <= ? AND status IN ('nueva','contactado','interesado','visita','negociacion')").get(today + "T23:59").n,
      open: db.prepare(`SELECT COUNT(*) n FROM leads WHERE status IN (${C.LEAD_OPEN.map(() => "?").join(",")})`).get(...C.LEAD_OPEN).n };
    out.tasks = { overdue: db.prepare("SELECT COUNT(*) n FROM tasks WHERE status IN ('pendiente','en_curso') AND due_at < ?").get(today).n,
      today: db.prepare("SELECT COUNT(*) n FROM tasks WHERE status IN ('pendiente','en_curso') AND substr(due_at,1,10) = ?").get(today).n,
      open: db.prepare("SELECT COUNT(*) n FROM tasks WHERE status IN ('pendiente','en_curso')").get().n };
    const soonRes = U.todayAR(2);
    out.reservations = { active: db.prepare("SELECT COUNT(*) n FROM reservations WHERE status = 'activa'").get().n,
      expiring: db.prepare("SELECT COUNT(*) n FROM reservations WHERE status = 'activa' AND expires_at <= ?").get(soonRes).n,
      expired: db.prepare("SELECT COUNT(*) n FROM reservations WHERE status = 'vencida'").get().n };
    const sales = db.prepare("SELECT * FROM sales WHERE status <> 'anulada' AND date BETWEEN ? AND ?").all(from, to);
    out.sales = { count: sales.length, by_currency: {} };
    for (const sa of sales) { const c = out.sales.by_currency[sa.currency] = out.sales.by_currency[sa.currency] || { agreed: 0, margin: 0, margin_known: 0 }; c.agreed = U.r2(c.agreed + sa.final_price); }
    if (ctx.can("installments.read")) {
      const inst = []; const plans = db.prepare("SELECT * FROM installment_plans WHERE status = 'activo'").all();
      for (const p of plans) for (const i of db.prepare(`SELECT i.*, (SELECT COALESCE(SUM(m.amount),0) FROM movements m WHERE m.installment_id = i.id AND m.voided_at IS NULL AND m.type='ingreso') AS paid FROM installments i WHERE plan_id = ?`).all(p.id)) inst.push({ ...F.decorateInstallment(i, today, 0), currency: p.currency });
      const soon = U.todayAR(s.commercial.installment_alert_days);
      const agg = list => list.reduce((a, i) => { a.count++; a.by_currency[i.currency] = U.r2((a.by_currency[i.currency] || 0) + i.balance); return a; }, { count: 0, by_currency: {} });
      out.installments = { overdue: agg(inst.filter(i => i.status === "vencida")), due_soon: agg(inst.filter(i => i.balance > 0.009 && i.due_date >= today && i.due_date <= soon)), alert_days: s.commercial.installment_alert_days };
      const rec = receivables(ctx);
      out.receivables = rec.reduce((a, x) => { a[x.currency] = U.r2((a[x.currency] || 0) + x.balance); return a; }, {});
    }
    if (ctx.can("reports.financial")) {
      const inv = {}; const prep = {}; const est = {};
      for (const v of stock) {
        const e = F.vehicleEconomics(db, v);
        inv[v.currency] = U.r2((inv[v.currency] || 0) + e.own_investment);
        prep[v.currency] = U.r2((prep[v.currency] || 0) + e.preparation_costs);
        if (["publicado", "listo"].includes(v.status) && e.estimated_margin !== null) est[v.currency] = U.r2((est[v.currency] || 0) + e.estimated_margin);
      }
      out.stock_investment = inv; out.preparation_costs = prep; out.estimated_margin_available = est;
      for (const sa of sales) {
        const m = F.saleSummary(db, sa).economics.realized_margin;
        const c = out.sales.by_currency[sa.currency];
        if (m !== null) { c.margin = U.r2(c.margin + m); c.margin_known++; }
      }
      const cash = db.prepare(`SELECT currency, type, SUM(amount) total FROM movements WHERE voided_at IS NULL AND category <> 'Transferencia interna' AND date BETWEEN ? AND ? GROUP BY currency, type`).all(from, to);
      out.cash = {};
      for (const c of cash) { out.cash[c.currency] = out.cash[c.currency] || { ingresos: 0, egresos: 0 }; out.cash[c.currency][c.type === "ingreso" ? "ingresos" : "egresos"] = U.r2(c.total); }
      out.payables = F.payablesList(db).reduce((a, e) => { a[e.currency] = U.r2((a[e.currency] || 0) + e.balance); return a; }, {});
      out.accounts = accountsWithBalance(db).filter(a => a.active);
    } else {
      for (const c of Object.values(out.sales.by_currency)) { delete c.margin; delete c.margin_known; }
    }
    // Alertas accionables
    const alerts = [];
    if (out.leads.late) alerts.push({ level: "alta", text: `${out.leads.late} consulta(s) sin responder hace más de ${s.commercial.lead_response_hours} h`, link: "#/consultas?unanswered=1" });
    if (out.installments?.overdue.count) alerts.push({ level: "alta", text: `${out.installments.overdue.count} cuota(s) vencida(s)`, link: "#/cuotas?filter=vencidas" });
    if (out.reservations.expired) alerts.push({ level: "alta", text: `${out.reservations.expired} reserva(s) vencida(s) sin resolver`, link: "#/operaciones?tab=reservas" });
    if (out.reservations.expiring) alerts.push({ level: "media", text: `${out.reservations.expiring} reserva(s) vencen en los próximos 2 días`, link: "#/operaciones?tab=reservas" });
    if (out.tasks.overdue) alerts.push({ level: "media", text: `${out.tasks.overdue} tarea(s) vencida(s)`, link: "#/agenda" });
    if (out.leads.followups_due) alerts.push({ level: "media", text: `${out.leads.followups_due} seguimiento(s) para hoy o atrasados`, link: "#/consultas?followup=1" });
    if (incomplete) alerts.push({ level: "media", text: `${incomplete} publicación(es) incompleta(s)`, link: "#/stock?incomplete=1" });
    if (stale) alerts.push({ level: "baja", text: `${stale} unidad(es) con más de ${s.commercial.stale_days} días en stock`, link: "#/stock?stale=1" });
    if (out.installments?.due_soon.count) alerts.push({ level: "baja", text: `${out.installments.due_soon.count} cuota(s) vencen en ${s.commercial.installment_alert_days} días`, link: "#/cuotas?filter=proximas" });
    const docDays = s.commercial.doc_alert_days || 30;
    const vtv = db.prepare(`SELECT COUNT(*) n FROM vehicles WHERE deleted_at IS NULL AND vtv_until IS NOT NULL AND vtv_until <= ? AND status IN (${C.STOCK_STATUSES.map(() => "?").join(",")})`).get(U.todayAR(docDays), ...C.STOCK_STATUSES).n;
    if (vtv) alerts.push({ level: "media", text: `${vtv} unidad(es) en stock con VTV vencida o por vencer en ${docDays} días`, link: "#/stock?docs=1" });
    const pend = db.prepare(`SELECT COUNT(*) n FROM vehicles WHERE deleted_at IS NULL AND docs_pending IS NOT NULL AND docs_pending <> '' AND status IN ('listo','publicado','reservado','vendido')`).get().n;
    if (pend) alerts.push({ level: "media", text: `${pend} unidad(es) a la venta o vendidas con documentación pendiente`, link: "#/stock?docs=1" });
    out.docs_alerts = { vtv, pending: pend };
    const consExp = db.prepare("SELECT COUNT(*) n FROM vehicles WHERE origin = 'consignacion' AND deleted_at IS NULL AND consignment_until IS NOT NULL AND consignment_until <= ? AND status IN ('ingresado','revision','preparacion','listo','publicado')").get(U.todayAR(7)).n;
    if (consExp) alerts.push({ level: "media", text: `${consExp} consignación(es) vencen en 7 días o menos`, link: "#/stock?origin=consignacion" });
    // Unidades publicadas/listas que tienen clientes compatibles todavía sin oportunidad abierta
    try {
      const pub = db.prepare("SELECT id FROM vehicles WHERE deleted_at IS NULL AND status IN ('publicado','listo') ORDER BY id DESC LIMIT 60").all();
      let withMatches = 0, firstId = null;
      if (ctx.can("customers.read") && pub.length) {
        const idx = H.buildMatchIndex(db);
        for (const v of pub) { const full = db.prepare("SELECT * FROM vehicles WHERE id = ?").get(v.id); if (idx.count(full)) { withMatches++; firstId = firstId || v.id; } }
      }
      out.units_with_matches = withMatches;
      if (withMatches) alerts.push({ level: "baja", text: `${withMatches} unidad(es) disponibles con clientes que podrían estar interesados`, link: `#/vehiculo/${firstId}/consultas` });
    } catch (e) { void e; }
    const outNow = db.prepare("SELECT id, out_at FROM test_drives WHERE status = 'en_curso'").all();
    out.test_drives_out = outNow.length;
    if (outNow.length) {
      const late = outNow.filter(t => Date.now() - Date.parse(t.out_at + ":00-03:00") > 2 * 3600000).length;
      alerts.unshift({ level: late ? "alta" : "media", text: `${outNow.length} unidad(es) en prueba de manejo ahora${late ? ` (${late} hace más de 2 horas)` : ""}`, link: "#/agenda?tab=pruebas" });
    }
    out.alerts = alerts;
    out.recent = db.prepare(`SELECT at, user_name, entity, entity_id, action, summary FROM audit_log WHERE action NOT IN ('login') ${ctx.can("audit.read") ? "" : "AND entity IN ('vehicle','lead','customer')"} ORDER BY id DESC LIMIT 15`).all();
    out.agenda = db.prepare("SELECT t.id, t.title, t.type, t.due_at, t.priority, v.code AS vehicle_code, c.name AS customer_name FROM tasks t LEFT JOIN vehicles v ON v.id = t.vehicle_id LEFT JOIN customers c ON c.id = t.customer_id WHERE t.status IN ('pendiente','en_curso') AND t.due_at IS NOT NULL AND t.due_at <= ? ORDER BY t.due_at LIMIT 8").all(U.todayAR(1) + "T23:59");
    return out;
  });

  // ---------- Reportes ----------
  r("GET", "/api/reports/:name", { perm: "reports.read" }, ctx => {
    const db = ctx.db; const q = ctx.query; const today = U.todayAR();
    const from = q.from || today.slice(0, 5) + "01-01"; const to = q.to || today;
    let rows = [], cols = [], summary = {};
    const fin = ctx.can("reports.financial");
    switch (ctx.params.name) {
      case "ventas": {
        const w = ["s.status <> 'anulada'", "s.date BETWEEN ? AND ?"]; const p = [from, to];
        if (q.seller_id) w.push("s.seller_id = ?"), p.push(Number(q.seller_id));
        if (q.brand) w.push("v.brand = ?"), p.push(q.brand);
        rows = db.prepare(`SELECT s.*, v.code, v.brand, v.model, v.year, v.origin, v.intake_date, c.name AS customer_name, u.name AS seller_name FROM sales s JOIN vehicles v ON v.id = s.vehicle_id
          JOIN customers c ON c.id = s.customer_id LEFT JOIN users u ON u.id = s.seller_id WHERE ${w.join(" AND ")} ORDER BY s.date`).all(...p).map(s => {
          const sum = F.saleSummary(db, s);
          return { ...s, origin: C.ORIGINS[s.origin] || s.origin, days_to_sell: s.intake_date ? U.daysBetween(s.intake_date, s.date) : null, collected: sum.collected, balance: sum.balance,
            margin: fin ? sum.economics.realized_margin : null, cost: fin ? sum.economics.total_cost : null };
        });
        cols = [["date", "Fecha"], ["number", "Operación"], ["code", "Unidad"], ["brand", "Marca"], ["model", "Modelo"], ["year", "Año"], ["origin", "Origen"], ["customer_name", "Cliente"], ["seller_name", "Vendedor"], ["currency", "Moneda"], ["final_price", "Precio final"], ["collected", "Cobrado"], ["balance", "Saldo"], ["days_to_sell", "Días en stock"]];
        if (fin) cols.push(["cost", "Costo total"], ["margin", "Ganancia"]);
        const byCur = {}; const byBrand = {}; const bySeller = {};
        for (const s of rows) {
          const c = byCur[s.currency] = byCur[s.currency] || { count: 0, agreed: 0, collected: 0, balance: 0, margin: 0 };
          c.count++; c.agreed = U.r2(c.agreed + s.final_price); c.collected = U.r2(c.collected + s.collected); c.balance = U.r2(c.balance + s.balance); if (s.margin !== null) c.margin = U.r2(c.margin + s.margin);
          byBrand[s.brand] = (byBrand[s.brand] || 0) + 1; bySeller[s.seller_name || "—"] = (bySeller[s.seller_name || "—"] || 0) + 1;
        }
        const d = rows.filter(s => s.days_to_sell !== null);
        summary = { by_currency: byCur, by_brand: byBrand, by_seller: bySeller, avg_days_to_sell: d.length ? Math.round(d.reduce((a, s) => a + s.days_to_sell, 0) / d.length) : null };
        if (!fin) for (const c of Object.values(byCur)) delete c.margin;
        break;
      }
      case "stock": {
        rows = db.prepare(`SELECT * FROM vehicles WHERE deleted_at IS NULL AND status IN (${C.STOCK_STATUSES.map(() => "?").join(",")}) ORDER BY intake_date`).all(...C.STOCK_STATUSES).map(v => {
          const e = fin ? F.vehicleEconomics(db, v) : {};
          return { code: v.code, brand: v.brand, model: v.model, year: v.year, status: C.VEHICLE_STATUSES[v.status], origin: C.ORIGINS[v.origin], location: v.location, intake_date: v.intake_date,
            days: v.intake_date ? U.daysBetween(v.intake_date, today) : null, currency: v.currency, list_price: v.list_price, investment: e.own_investment ?? null, preparation: e.preparation_costs ?? null, est_margin: e.estimated_margin ?? null,
            leads: db.prepare("SELECT COUNT(*) n FROM leads WHERE vehicle_id = ?").get(v.id).n };
        });
        cols = [["code", "Unidad"], ["brand", "Marca"], ["model", "Modelo"], ["year", "Año"], ["status", "Estado"], ["origin", "Origen"], ["location", "Ubicación"], ["intake_date", "Ingreso"], ["days", "Días"], ["currency", "Moneda"], ["list_price", "Precio"], ["leads", "Consultas"]];
        if (fin) cols.push(["investment", "Inversión propia"], ["preparation", "Preparación"], ["est_margin", "Margen estimado"]);
        const d = rows.filter(r => r.days !== null);
        summary = { units: rows.length, avg_days: d.length ? Math.round(d.reduce((a, r) => a + r.days, 0) / d.length) : null, stale: rows.filter(r => r.days >= C.getSettings(db).commercial.stale_days).length };
        if (fin) summary.investment = rows.reduce((a, r) => { a[r.currency] = U.r2((a[r.currency] || 0) + (r.investment || 0)); return a; }, {});
        break;
      }
      case "caja": {
        if (!ctx.can("cash.read")) throw U.forbidden();
        rows = db.prepare(`SELECT currency, type, category, COUNT(*) n, SUM(amount) total FROM movements WHERE voided_at IS NULL AND category <> 'Transferencia interna' AND date BETWEEN ? AND ? GROUP BY currency, type, category ORDER BY currency, type, total DESC`).all(from, to)
          .map(r => ({ ...r, total: U.r2(r.total) }));
        cols = [["currency", "Moneda"], ["type", "Tipo"], ["category", "Categoría"], ["n", "Movimientos"], ["total", "Total"]];
        summary = rows.reduce((a, r) => { a[r.currency] = a[r.currency] || { ingresos: 0, egresos: 0 }; a[r.currency][r.type === "ingreso" ? "ingresos" : "egresos"] = U.r2(a[r.currency][r.type === "ingreso" ? "ingresos" : "egresos"] + r.total); return a; }, {});
        for (const c of Object.values(summary)) c.neto = U.r2(c.ingresos - c.egresos);
        break;
      }
      case "consultas": {
        const leads = db.prepare("SELECT l.*, (SELECT COUNT(*) FROM activities a WHERE a.lead_id = l.id AND a.type IN ('visita','prueba_manejo')) AS visits, (SELECT COUNT(*) FROM reservations r WHERE r.customer_id = l.customer_id AND r.date >= substr(l.created_at,1,10)) AS res FROM leads l WHERE substr(l.created_at,1,10) BETWEEN ? AND ?").all(from, to);
        const total = leads.length;
        const reached = st => leads.filter(l => st.includes(l.status)).length;
        const visited = leads.filter(l => ["visita", "negociacion", "reservado", "vendido"].includes(l.status) || l.visits > 0).length;
        const reserved = leads.filter(l => ["reservado", "vendido"].includes(l.status) || l.res > 0).length;
        const sold = reached(["vendido"]);
        const bySource = {};
        for (const l of leads) { const b = bySource[l.source] = bySource[l.source] || { total: 0, vendidas: 0 }; b.total++; if (l.status === "vendido") b.vendidas++; }
        const responded = leads.filter(l => l.first_response_at);
        summary = { total, visits: visited, reservations: reserved, sales: sold, discarded: reached(["descartado"]),
          conv_visit: total ? U.r2(visited / total * 100) : 0, conv_reservation: total ? U.r2(reserved / total * 100) : 0, conv_sale: total ? U.r2(sold / total * 100) : 0,
          avg_response_hours: responded.length ? U.r2(responded.reduce((a, l) => a + (Date.parse(l.first_response_at) - Date.parse(l.created_at)) / 3600000, 0) / responded.length) : null,
          by_source: bySource, lost_reasons: leads.filter(l => l.lost_reason).reduce((a, l) => { a[l.lost_reason] = (a[l.lost_reason] || 0) + 1; return a; }, {}) };
        const avgDays = list => list.length ? U.r2(list.reduce((t, l) => t + (Date.parse(l.closed_at) - Date.parse(l.created_at)) / 86400000, 0) / list.length) : null;
        summary.avg_days_to_sale = avgDays(leads.filter(l => l.status === "vendido" && l.closed_at));
        summary.avg_days_to_discard = avgDays(leads.filter(l => l.status === "descartado" && l.closed_at));
        // Rendimiento por vendedor
        const bySeller = {};
        for (const l of leads) {
          const k = l.assigned_user_id ? (H.userName(db, l.assigned_user_id) || "—") : "Sin asignar";
          const b = bySeller[k] = bySeller[k] || { total: 0, vendidas: 0, respondidas: 0, horas: 0 };
          b.total++; if (l.status === "vendido") b.vendidas++;
          if (l.first_response_at) { b.respondidas++; b.horas += (Date.parse(l.first_response_at) - Date.parse(l.created_at)) / 3600000; }
        }
        summary.by_seller = Object.fromEntries(Object.entries(bySeller).map(([k, b]) => [k, { total: b.total, vendidas: b.vendidas, conversion: b.total ? U.r2(b.vendidas / b.total * 100) : 0, respuesta_horas: b.respondidas ? U.r2(b.horas / b.respondidas) : null }]));
        rows = Object.entries(bySource).map(([source, v]) => ({ source, ...v, conversion: v.total ? U.r2(v.vendidas / v.total * 100) : 0 }));
        cols = [["source", "Origen"], ["total", "Consultas"], ["vendidas", "Ventas"], ["conversion", "Conversión %"]];
        break;
      }
      case "comisiones": {
        if (!fin) throw U.forbidden();
        rows = F.expenseRows(db, "e.kind = 'comision' AND e.date BETWEEN ? AND ?", [from, to]).map(e => ({ date: e.date, seller: H.userName(db, e.payee_user_id), description: e.description, currency: e.currency, amount: e.amount, paid: U.r2(e.paid), balance: U.r2(e.amount - e.paid) }));
        cols = [["date", "Fecha"], ["seller", "Vendedor"], ["description", "Detalle"], ["currency", "Moneda"], ["amount", "Comisión"], ["paid", "Pagado"], ["balance", "Saldo"]];
        break;
      }
      case "preparacion": {
        if (!fin) throw U.forbidden();
        rows = db.prepare("SELECT e.category, e.currency, COUNT(*) n, SUM(e.amount) total, COUNT(DISTINCT e.vehicle_id) units FROM expenses e WHERE e.voided_at IS NULL AND e.kind = 'costo_unidad' AND e.date BETWEEN ? AND ? GROUP BY e.category, e.currency ORDER BY total DESC").all(from, to)
          .map(r => ({ ...r, total: U.r2(r.total), per_unit: r.units ? U.r2(r.total / r.units) : 0 }));
        cols = [["category", "Categoría"], ["currency", "Moneda"], ["n", "Gastos"], ["units", "Unidades"], ["total", "Total"], ["per_unit", "Promedio por unidad"]];
        break;
      }
      default: throw U.notFound("Reporte inexistente");
    }
    if (q.format === "csv") {
      ctx.res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="reporte-${ctx.params.name}-${from}-a-${to}.csv"` });
      return void ctx.res.end(U.toCsv(rows, cols));
    }
    return { from, to, rows, columns: cols, summary };
  });

  // ---------- Auditoría ----------
  r("GET", "/api/audit", { perm: "audit.read" }, ctx => {
    const q = ctx.query; const w = ["1=1"]; const p = [];
    if (q.entity) w.push("entity = ?"), p.push(q.entity);
    if (q.entity_id) w.push("entity_id = ?"), p.push(Number(q.entity_id));
    if (q.user_id) w.push("user_id = ?"), p.push(Number(q.user_id));
    if (q.from) w.push("at >= ?"), p.push(q.from);
    if (q.to) w.push("at <= ?"), p.push(q.to + "T23:59:59");
    if (q.q) w.push("summary LIKE ?"), p.push(`%${q.q}%`);
    return { rows: ctx.db.prepare(`SELECT * FROM audit_log WHERE ${w.join(" AND ")} ORDER BY id DESC LIMIT 500`).all(...p) };
  });

  // ---------- Configuración y usuarios ----------
  const SETTING_KEYS = ["business", "site", "commercial", "lists", "checklist", "messages"];
  r("GET", "/api/settings", { perm: "settings" }, ctx => C.getSettings(ctx.db));
  r("PUT", "/api/settings/:key", { perm: "settings" }, ctx => {
    const key = ctx.params.key;
    if (!SETTING_KEYS.includes(key)) throw U.bad("Sección de configuración inválida");
    let v = ctx.body.value;
    if (key === "checklist") {
      if (!Array.isArray(v) || !v.length) throw U.bad("El checklist debe tener al menos un ítem");
      v = v.map(it => [String(it[0] || "Otros").slice(0, 60), String(it[1] || "").slice(0, 160), ["manual", "interna", "oficial"].includes(it[2]) ? it[2] : "interna"]).filter(it => it[1]);
    } else if (!v || typeof v !== "object" || Array.isArray(v)) throw U.bad("Valor inválido");
    if (key === "commercial") {
      for (const [k, min, max] of [["reservation_days", 1, 90], ["stale_days", 7, 720], ["lead_response_hours", 1, 240], ["installment_alert_days", 1, 60], ["late_fee_pct_monthly", 0, 100], ["commission_default_pct", 0, 100], ["consignment_default_commission_pct", 0, 100]])
        if (k in v) v[k] = U.num(v[k], { min, max, label: k }) ?? 0;
      if ("commission_base" in v) v.commission_base = U.oneOf(v.commission_base, ["margen", "precio"], { label: "Base de comisión" });
      if ("default_currency" in v) v.default_currency = U.currency(v.default_currency);
      if ("postsale_days" in v) v.postsale_days = (Array.isArray(v.postsale_days) ? v.postsale_days : String(v.postsale_days).split(/[,;\s]+/)).map(Number).filter(n => Number.isInteger(n) && n > 0 && n <= 730).slice(0, 6);
      if ("consignment_conditions" in v) v.consignment_conditions = String(v.consignment_conditions || "").slice(0, 5000);
      if ("doc_alert_days" in v) v.doc_alert_days = U.num(v.doc_alert_days, { min: 1, max: 365, int: true, label: "Días de aviso de documentación" }) ?? 30;
    }
    if (key === "messages") {
      for (const k of Object.keys(v)) { if (!["saludo", "consulta", "unidad_nueva", "recordatorio_cuota", "portal", "reserva"].includes(k)) delete v[k]; else v[k] = String(v[k] || "").slice(0, 1000); }
    }
    if (key === "business") {
      if (v.whatsapp && !/^\+?\d[\d\s-]{7,}$/.test(v.whatsapp)) throw U.bad("WhatsApp: usá formato internacional, ej. +54 9 342 555 1234");
      if (v.email) v.email = U.email(v.email);
      for (const k of ["instagram", "facebook", "maps_url", "site_url"]) if (v[k] && !/^https?:\/\//i.test(v[k])) throw U.bad(`${k}: debe ser un enlace completo (https://...)`);
      for (const k of Object.keys(v)) if (typeof v[k] === "string") v[k] = v[k].slice(0, 2000);
    }
    const current = C.getSettings(ctx.db)[key];
    const merged = Array.isArray(v) ? v : { ...current, ...v };
    C.setSetting(ctx.db, key, merged);
    audit(ctx, "settings", null, "update", `Configuración actualizada: ${key}`);
    return { ok: true };
  });
  r("POST", "/api/settings/logo", { perm: "settings", bodyLimit: 4 * 1048576 }, ctx => {
    const id = H.storeFile(ctx, { owner_type: "settings", owner_id: 0, kind: "photo", category: "logo", visibility: "public", dataUrl: ctx.body.data, original_name: "logo" });
    const f = ctx.db.prepare("SELECT stored_name FROM files WHERE id = ?").get(id);
    const b = C.getSettings(ctx.db).business; b.logo_url = `/media/${f.stored_name}`;
    C.setSetting(ctx.db, "business", b);
    audit(ctx, "settings", null, "update", "Logo actualizado");
    return { logo_url: b.logo_url };
  });
  r("GET", "/api/users", { perm: "settings" }, ctx => ({ rows: ctx.db.prepare("SELECT id, name, email, role, phone, commission_pct, active, created_at, last_login_at FROM users ORDER BY active DESC, name").all() }));
  r("POST", "/api/users", { perm: "settings" }, ctx => {
    const b = ctx.body;
    const pw = String(b.password || "");
    if (pw.length < 8) throw U.bad("La contraseña inicial debe tener al menos 8 caracteres");
    const email = U.email(b.email); if (!email) throw U.bad("Email obligatorio");
    if (ctx.db.prepare("SELECT id FROM users WHERE email = ?").get(email)) throw U.conflict("Ya existe un usuario con ese email");
    const id = Number(ctx.db.prepare("INSERT INTO users (name, email, password_hash, role, phone, commission_pct, active, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?)")
      .run(U.str(b.name, { max: 80, required: true, label: "Nombre" }), email, U.hashPassword(pw), U.oneOf(b.role, Object.keys(C.ROLES), { label: "Rol" }), U.phone(b.phone), U.num(b.commission_pct, { min: 0, max: 100, label: "Comisión" }), U.nowIso()).lastInsertRowid);
    audit(ctx, "user", id, "create", `Usuario creado: ${b.name} (${C.ROLES[b.role]})`);
    return { id };
  });
  r("PUT", "/api/users/:id", { perm: "settings" }, ctx => {
    const u = getOr404(ctx.db, "users", ctx.params.id, "Usuario no encontrado"); const b = ctx.body;
    const role = U.oneOf(b.role ?? u.role, Object.keys(C.ROLES), { label: "Rol" });
    const active = b.active === undefined ? u.active : U.bool(b.active);
    if (u.role === "admin" && (role !== "admin" || !active)) {
      const admins = ctx.db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'admin' AND active = 1 AND id <> ?").get(u.id).n;
      if (!admins) throw U.bad("Tiene que quedar al menos un administrador activo");
    }
    ctx.db.prepare("UPDATE users SET name = ?, role = ?, phone = ?, commission_pct = ?, active = ? WHERE id = ?")
      .run(U.str(b.name ?? u.name, { max: 80, required: true }), role, U.phone(b.phone ?? u.phone), U.num(b.commission_pct ?? u.commission_pct, { min: 0, max: 100 }), active, u.id);
    if (b.password) {
      if (String(b.password).length < 8) throw U.bad("La contraseña debe tener al menos 8 caracteres");
      ctx.db.prepare("UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?").run(U.hashPassword(b.password), u.id);
      ctx.db.prepare("DELETE FROM sessions WHERE user_id = ?").run(u.id);
    }
    if (!active) ctx.db.prepare("DELETE FROM sessions WHERE user_id = ?").run(u.id);
    audit(ctx, "user", u.id, "update", `Usuario ${u.name}: rol ${C.ROLES[role]}${active ? "" : ", desactivado"}${b.password ? ", contraseña restablecida" : ""}`);
    return { ok: true };
  });

  // ---------- Respaldo ----------
  r("GET", "/api/backup", { perm: "settings" }, ctx => {
    const tmp = path.join(os.tmpdir(), `respaldo-${Date.now()}.db`);
    ctx.db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    const data = fs.readFileSync(tmp); fs.unlinkSync(tmp);
    audit(ctx, "settings", null, "backup", "Descarga de respaldo de la base de datos");
    ctx.res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="lake-motors-respaldo-${U.todayAR()}.db"` });
    ctx.res.end(data);
  });
  r("GET", "/api/backup/legacy", { perm: "settings" }, ctx => {
    const row = ctx.db.prepare("SELECT data, updated_at FROM app_state WHERE id = 1").get();
    if (!row) throw U.notFound("No hay datos de la versión anterior");
    ctx.res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="version-anterior-${row.updated_at.slice(0, 10)}.json"` });
    ctx.res.end(row.data);
  });
  r("GET", "/api/backups", { perm: "settings" }, ctx => {
    const dir = path.join(ctx.app.dataDir, "backups");
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith(".db")).map(f => ({ name: f, size: fs.statSync(path.join(dir, f)).size, at: fs.statSync(path.join(dir, f)).mtime })) : [];
    return { rows: files.sort((a, b) => b.at - a.at) };
  });
  r("POST", "/api/backups", { perm: "settings" }, ctx => {
    const dir = path.join(ctx.app.dataDir, "backups"); fs.mkdirSync(dir, { recursive: true });
    const name = `manual-${U.todayAR()}-${Date.now()}.db`;
    ctx.db.exec(`VACUUM INTO '${path.join(dir, name).replace(/'/g, "''")}'`);
    audit(ctx, "settings", null, "backup", `Respaldo creado en el servidor: ${name}`);
    return { name };
  });

  // ---------- Datos de demostración ----------
  r("POST", "/api/demo/load", { perm: "settings" }, ctx => require("./demo").load(ctx));
  r("POST", "/api/demo/clear", { perm: "settings" }, ctx => require("./demo").clear(ctx));

  // ---------- Portal de clientes: alta de acceso (desde el panel) ----------
  r("POST", "/api/customers/:id/portal", { perm: "customers.write" }, ctx => {
    const c = getOr404(ctx.db, "customers", ctx.params.id, "Cliente no encontrado");
    const email = U.email(ctx.body.email || c.email);
    if (!email) throw U.bad("Indicá el email con el que el cliente va a ingresar");
    const other = ctx.db.prepare("SELECT customer_id FROM customer_portal WHERE email = ? AND customer_id <> ?").get(email, c.id);
    if (other) throw U.conflict("Ese email ya está asignado al portal de otro cliente");
    const token = crypto.randomBytes(24).toString("base64url");
    const expires = new Date(Date.now() + 7 * 86400000).toISOString();
    ctx.db.prepare(`INSERT INTO customer_portal (customer_id, email, invite_token_hash, invite_expires_at, active, created_by, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(customer_id) DO UPDATE SET email = excluded.email, invite_token_hash = excluded.invite_token_hash, invite_expires_at = excluded.invite_expires_at, active = 1`)
      .run(c.id, email, U.tokenHash(token), expires, ctx.user.id, U.nowIso());
    ctx.db.prepare("DELETE FROM portal_sessions WHERE customer_id = ?").run(c.id);
    audit(ctx, "customer", c.id, "portal", `Acceso al portal habilitado/reenviado para ${email}`);
    return { path: `/mi-cuenta/activar?token=${token}`, email, expires_at: expires };
  });
  r("DELETE", "/api/customers/:id/portal", { perm: "customers.write" }, ctx => {
    ctx.db.prepare("UPDATE customer_portal SET active = 0 WHERE customer_id = ?").run(Number(ctx.params.id));
    ctx.db.prepare("DELETE FROM portal_sessions WHERE customer_id = ?").run(Number(ctx.params.id));
    audit(ctx, "customer", Number(ctx.params.id), "portal", "Acceso al portal deshabilitado");
    return { ok: true };
  });
  r("GET", "/api/customers/:id/portal", { perm: "customers.read" }, ctx => {
    const p = ctx.db.prepare("SELECT email, active, invite_expires_at, password_hash IS NOT NULL AS activated, last_login_at FROM customer_portal WHERE customer_id = ?").get(Number(ctx.params.id));
    return p || { enabled: false };
  });

  // ---------- API pública ----------
  r("POST", "/api/public/inquiry", { public: true, rate: 12 }, ctx => tx(ctx.db, () => {
    const b = ctx.body;
    if (b.website) return { ok: true }; // honeypot anti-spam
    const name = U.str(b.name, { max: 120, required: true, label: "Nombre" });
    const phone = U.phone(b.phone); const email = U.email(b.email);
    if (!phone && !email) throw U.bad("Dejanos un teléfono o un email para responderte");
    const message = U.str(b.message, { max: 2000, label: "Mensaje" });
    let vehicle = null;
    if (b.vehicle_slug) vehicle = ctx.db.prepare("SELECT * FROM vehicles WHERE slug = ? AND deleted_at IS NULL").get(String(b.vehicle_slug));
    const sysCtx = { ...ctx, user: null };
    let customer = H.findDuplicateCustomer(ctx.db, { phone, email, doc_number: null });
    let customerId = customer?.id;
    if (!customerId) customerId = H.upsertCustomer(sysCtx, { name, phone, email, source: "Sitio web", interests: vehicle ? H.vehicleTitle(vehicle) : null }, { allowDuplicate: true });
    const now = U.nowIso();
    const open = ctx.db.prepare(`SELECT id FROM leads WHERE customer_id = ? AND COALESCE(vehicle_id,0) = ? AND status IN (${C.LEAD_OPEN.map(() => "?").join(",")})`).get(customerId, vehicle?.id || 0, ...C.LEAD_OPEN);
    let leadId = open?.id;
    if (!leadId) leadId = Number(ctx.db.prepare("INSERT INTO leads (customer_id, vehicle_id, source, status, message, assigned_user_id, created_at, updated_at) VALUES (?, ?, 'Sitio web', 'nueva', ?, ?, ?, ?)")
      .run(customerId, vehicle?.id || null, message, vehicle?.assigned_user_id || null, now, now).lastInsertRowid);
    else ctx.db.prepare("UPDATE leads SET updated_at = ?, status = CASE WHEN status = 'descartado' THEN 'nueva' ELSE status END WHERE id = ?").run(now, leadId);
    ctx.db.prepare("INSERT INTO activities (customer_id, lead_id, vehicle_id, type, note, at) VALUES (?, ?, ?, 'otro', ?, ?)")
      .run(customerId, leadId, vehicle?.id || null, `Consulta desde el sitio web${vehicle ? " por " + H.vehicleTitle(vehicle) + " (" + vehicle.code + ")" : ""}: ${message || "(sin mensaje)"} — Tel: ${phone || "-"} Email: ${email || "-"}`, now);
    audit(sysCtx, "lead", leadId, "create", `Consulta web de ${name}${vehicle ? " por " + vehicle.code : ""}`);
    return { ok: true };
  }));

  // ---------- Portal de clientes (sesión propia) ----------
  function portalCustomer(ctx) {
    const token = String(ctx.req.headers.cookie || "").split(";").map(s => s.trim()).find(s => s.startsWith("lake_portal="));
    if (!token) return null;
    const t = decodeURIComponent(token.slice("lake_portal=".length));
    return ctx.db.prepare(`SELECT c.id, c.name, c.email, c.phone FROM portal_sessions s JOIN customer_portal p ON p.customer_id = s.customer_id JOIN customers c ON c.id = s.customer_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND p.active = 1 AND c.deleted_at IS NULL`).get(U.tokenHash(t), U.nowIso()) || null;
  }
  app.portalCustomer = portalCustomer;
  function portalLogin(ctx, customerId) {
    const token = crypto.randomBytes(32).toString("hex");
    const exp = new Date(Date.now() + 7 * 86400000).toISOString();
    ctx.db.prepare("INSERT INTO portal_sessions (token_hash, customer_id, expires_at, created_at) VALUES (?, ?, ?, ?)").run(U.tokenHash(token), customerId, exp, U.nowIso());
    ctx.db.prepare("UPDATE customer_portal SET last_login_at = ? WHERE customer_id = ?").run(U.nowIso(), customerId);
    ctx.res.setHeader("Set-Cookie", `lake_portal=${token}; Path=/; HttpOnly; SameSite=Lax; Expires=${new Date(exp).toUTCString()}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
  }
  r("POST", "/api/public/portal/activate", { public: true, rate: 20 }, ctx => {
    const p = ctx.db.prepare("SELECT * FROM customer_portal WHERE invite_token_hash = ? AND active = 1").get(U.tokenHash(String(ctx.body.token || "")));
    if (!p || p.invite_expires_at < U.nowIso()) throw U.bad("El enlace de activación no es válido o venció. Pedile a la agencia uno nuevo.");
    const pw = String(ctx.body.password || "");
    if (pw.length < 8) throw U.bad("La contraseña debe tener al menos 8 caracteres");
    ctx.db.prepare("UPDATE customer_portal SET password_hash = ?, invite_token_hash = NULL, invite_expires_at = NULL WHERE customer_id = ?").run(U.hashPassword(pw), p.customer_id);
    portalLogin(ctx, p.customer_id);
    return { ok: true };
  });
  r("POST", "/api/public/portal/login", { public: true, rate: 30 }, ctx => {
    const email = String(ctx.body.email || "").trim().toLowerCase();
    const p = ctx.db.prepare("SELECT * FROM customer_portal WHERE email = ? AND active = 1").get(email);
    if (!p || !p.password_hash || !U.verifyPassword(String(ctx.body.password || ""), p.password_hash)) throw new U.HttpError(401, "Email o contraseña incorrectos");
    portalLogin(ctx, p.customer_id);
    return { ok: true };
  });
  r("POST", "/api/public/portal/logout", { public: true }, ctx => {
    const raw = String(ctx.req.headers.cookie || "").split(";").map(s => s.trim()).find(s => s.startsWith("lake_portal="));
    if (raw) ctx.db.prepare("DELETE FROM portal_sessions WHERE token_hash = ?").run(U.tokenHash(decodeURIComponent(raw.slice(12))));
    ctx.res.setHeader("Set-Cookie", "lake_portal=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
    return { ok: true };
  });
  app.portalAccount = (db, customerId) => {
    const sales = db.prepare("SELECT * FROM sales WHERE customer_id = ? AND status <> 'anulada' ORDER BY date DESC").all(customerId);
    const out = { sales: [], payments: [], totals: {} };
    for (const s of sales) {
      const sum = F.saleSummary(db, s);
      const v = db.prepare("SELECT brand, model, version, year, plate FROM vehicles WHERE id = ?").get(s.vehicle_id);
      out.sales.push({ number: s.number, date: s.date, status: s.status, vehicle: `${H.vehicleTitle(v)}${v.year ? " " + v.year : ""}`, plate: v.plate, currency: s.currency,
        final_price: s.final_price, interest: sum.interest, trade_in: sum.trade_in, collected: sum.collected, balance: sum.balance,
        installments: sum.plan ? sum.plan.installments.map(i => ({ number: i.number, count: sum.plan.count, due_date: i.due_date, amount: i.amount, paid: i.paid, balance: i.balance, status: i.status })) : [] });
      out.totals[s.currency] = U.r2((out.totals[s.currency] || 0) + sum.balance);
    }
    out.payments = db.prepare(`SELECT m.date, m.concept, m.amount, m.currency, m.method, m.type, s.number AS sale_number FROM movements m LEFT JOIN sales s ON s.id = m.sale_id
      WHERE m.customer_id = ? AND m.voided_at IS NULL AND m.category IN ('Seña','Cobro de venta','Cobro de cuota','Devolución de seña','Devolución a cliente') ORDER BY m.date DESC, m.id DESC`).all(customerId);
    out.reservations = db.prepare("SELECT r.date, r.expires_at, r.deposit_amount, r.currency, r.status, v.brand || ' ' || v.model AS vehicle FROM reservations r JOIN vehicles v ON v.id = r.vehicle_id WHERE r.customer_id = ? AND r.status IN ('activa','vencida')").all(customerId);
    return out;
  };
  r("GET", "/api/public/portal/me", { public: true }, ctx => {
    const c = portalCustomer(ctx);
    if (!c) throw new U.HttpError(401, "Iniciá sesión para ver tu cuenta");
    return { customer: { name: c.name, email: c.email }, ...app.portalAccount(ctx.db, c.id) };
  });
};
