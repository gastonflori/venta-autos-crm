/* Vistas: consultas, clientes, reservas/ventas, cuotas, caja y acciones rápidas */
"use strict";
(function (L) {
  const { x, fld, money, date, $, $$ } = L;
  const waUrl = (phone, text = "") => { let n = String(phone || "").replace(/\D/g, ""); if (!n) return null; if (!n.startsWith("54")) n = "549" + n.replace(/^0/, ""); return `https://wa.me/${n}${text ? "?text=" + encodeURIComponent(text) : ""}`; };
  L.waUrl = waUrl;

  // ---------- Acciones (modales reutilizables) ----------
  const vehicleSelect = async (statuses, value) => {
    const r = await L.get("/api/vehicles" + L.qs({ status: statuses }));
    return fld("vehicle_id", "Unidad", value, { type: "select", required: true, options: r.rows.map(v => [v.id, `${v.code} · ${v.brand} ${v.model} ${v.year || ""} · ${money(v.list_price, v.currency)}${v.status === "reservado" ? " (reservado)" : ""}`]), full: true });
  };
  L.actions.newCustomer = (pre = {}) => L.formModal({ title: "Nuevo cliente", wide: true, fields: customerFields(pre), submit: async d => {
    try { const r = await L.post("/api/customers", d); L.toast("Cliente creado"); location.hash = "#/cliente/" + r.id; }
    catch (e) { if (e.status === 409 && e.details?.duplicate_id) { if (await L.confirm(`${x(e.message)}.<br>¿Ver el cliente existente?`, { ok: "Ver cliente" })) location.hash = "#/cliente/" + e.details.duplicate_id; return; } throw e; }
  } });
  function customerFields(c = {}) {
    const s = L.meta.settings;
    return `<div class="grid3">${fld("kind", "Tipo", c.kind || "persona", { type: "select", empty: false, options: [["persona", "Persona"], ["empresa", "Empresa"]] })}
      ${fld("name", "Nombre o razón social", c.name, { required: true })}${fld("phone", "Teléfono / WhatsApp", c.phone, { type: "tel" })}${fld("email", "Email", c.email, { type: "email" })}
      ${fld("doc_type", "Tipo de documento", c.doc_type, { type: "select", options: ["DNI", "CUIT", "CUIL", "Pasaporte"] })}${fld("doc_number", "Número", c.doc_number)}
      ${fld("city", "Localidad", c.city)}${fld("address", "Dirección", c.address)}${fld("source", "Cómo nos conoció", c.source, { type: "select", options: s.lists.lead_sources })}
      ${fld("assigned_user_id", "Vendedor responsable", c.assigned_user_id ?? (L.user.role === "vendedor" ? L.user.id : ""), { type: "select", options: L.userOptions() })}
      ${fld("next_action", "Próxima acción", c.next_action)}${fld("next_action_at", "Fecha próxima acción", (c.next_action_at || "").slice(0, 16), { type: "datetime-local" })}</div>
      ${fld("interests", "Preferencias e intereses", c.interests, { full: true, ph: "Ej: SUV automática hasta $30M, acepta permuta" })}
      ${fld("notes", "Notas", c.notes, { type: "textarea", full: true, rows: 2 })}`;
  }
  L.actions.editCustomer = c => L.formModal({ title: "Editar cliente", wide: true, fields: customerFields(c), submit: async d => { await L.put("/api/customers/" + c.id, d); L.toast("Cliente actualizado"); L.render(); } });

  L.actions.newLead = async (pre = {}) => {
    const s = L.meta.settings;
    const vs = await vehicleSelect("listo,publicado,reservado,preparacion,revision,ingresado", pre.vehicle?.id);
    L.formModal({ title: "Nueva consulta / oportunidad", wide: true, fields: `${pre.customer ? `<input type="hidden" name="customer_id" value="${pre.customer.id}"><p>Cliente: <b>${x(pre.customer.name)}</b></p>` : L.customerPicker()}
      ${vs.replace("required", "").replace("Unidad *", "Unidad de interés (opcional)")}
      <div class="grid2">${fld("source", "Origen", "WhatsApp", { type: "select", options: s.lists.lead_sources, empty: false })}${fld("assigned_user_id", "Asignar a", L.user.role === "vendedor" ? L.user.id : "", { type: "select", options: L.userOptions() })}
      ${fld("next_action_at", "Próximo seguimiento", "", { type: "datetime-local" })}</div>
      ${fld("message", "Consulta / detalle", "", { type: "textarea", full: true })}`,
      onOpen: f => L.bindPickers(f),
      submit: async d => {
        const body = { ...d, ...L.pickerValue(d) };
        if (!body.customer_id && !body.customer) throw new Error("Elegí un cliente o cargá uno nuevo");
        const r = await L.post("/api/leads", body); L.toast("Consulta registrada"); L.invalidateCounts(); location.hash = "#/consultas?lead=" + r.id; L.render();
      } });
  };

  L.actions.newTask = (t = {}) => L.formModal({ title: t.id ? "Editar tarea" : "Nueva tarea o cita", fields: `
    ${fld("title", "Título", t.title, { required: true, full: true })}
    <div class="grid2">${fld("type", "Tipo", t.type || "tarea", { type: "select", empty: false, options: [["tarea", "Tarea"], ["preparacion", "Preparación de unidad"], ["visita", "Visita al salón"], ["prueba_manejo", "Prueba de manejo"], ["llamada", "Llamada / seguimiento"], ["entrega", "Entrega"], ["documentacion", "Documentación"], ["posventa", "Posventa / garantía"]] })}
    ${fld("priority", "Prioridad", t.priority || "media", { type: "select", empty: false, options: [["alta", "Alta"], ["media", "Media"], ["baja", "Baja"]] })}
    ${fld("due_at", "Fecha y hora", (t.due_at || "").slice(0, 16), { type: "datetime-local" })}
    ${fld("assigned_user_id", "Responsable", t.assigned_user_id ?? L.user.id, { type: "select", options: L.userOptions() })}
    ${t.id ? fld("status", "Estado", t.status, { type: "select", empty: false, options: [["pendiente", "Pendiente"], ["en_curso", "En curso"], ["hecha", "Hecha"], ["cancelada", "Cancelada"]] }) : ""}</div>
    ${fld("notes", "Notas", t.notes, { type: "textarea", full: true, rows: 2 })}
    ${["vehicle_id", "customer_id", "lead_id", "sale_id"].map(k => t[k] ? `<input type="hidden" name="${k}" value="${t[k]}">` : "").join("")}`,
    submit: async d => { if (t.id) await L.put("/api/tasks/" + t.id, d); else await L.post("/api/tasks", d); L.toast("Tarea guardada"); L.invalidateCounts(); L.render(); } });

  // ---------- Pruebas de manejo ----------
  L.actions.startTestDrive = async (pre = {}) => {
    const v = pre.vehicle;
    const vs = v ? `<input type="hidden" name="vehicle_id" value="${v.id}"><p>Unidad: <b>${x(v.code)} · ${x(v.brand)} ${x(v.model)} ${v.year || ""}</b> · ${x(v.plate || "s/dominio")}</p>` : await vehicleSelect("publicado,listo,reservado,preparacion");
    L.formModal({ title: "Salida a prueba de manejo", wide: true, ok: "Registrar salida", fields: `${vs}
      ${pre.customer ? `<input type="hidden" name="customer_id" value="${pre.customer.id}"><p>Cliente: <b>${x(pre.customer.name)}</b></p>` : L.customerPicker()}
      <fieldset><legend>Conductor</legend><div class="grid2">${fld("driver_name", "Nombre del conductor (si no es el cliente)", "")}${fld("driver_doc", "DNI del conductor", "", { required: true })}
        ${fld("license_number", "N° de licencia de conducir", "", { required: true })}${fld("license_expiry", "Vencimiento de la licencia", "", { type: "date", required: true })}</div>
        <p class="muted small">Verificá la licencia física. No se puede iniciar una prueba con la licencia vencida.</p></fieldset>
      <div class="grid3">${fld("km_out", "Km de salida", v?.km ?? "", { type: "number", step: 1, min: 0 })}${fld("companion_user_id", "Acompañante de la agencia", L.user.id, { type: "select", options: L.userOptions(), empty: false })}${fld("out_at", "Salida", "", { type: "datetime-local", hint: "Vacío = ahora" })}</div>
      ${fld("notes", "Observaciones (recorrido, condiciones)", "", { full: true })}${pre.lead_id ? `<input type="hidden" name="lead_id" value="${pre.lead_id}">` : ""}`,
      onOpen: f => L.bindPickers(f),
      submit: async d => {
        const body = { ...d, ...L.pickerValue(d) }; if (!body.customer_id && !body.customer) throw new Error("Elegí el cliente");
        const r = await L.post("/api/test-drives", body); L.toast("Salida registrada"); L.invalidateCounts(); L.render();
        setTimeout(async () => { if (await L.confirm("¿Imprimir la constancia para que firme el conductor?", { ok: "Imprimir" })) { const t = (await L.get("/api/test-drives")).rows.find(z => z.id === r.id); if (t) L.printTestDrive(t); } }, 60);
      } });
  };
  L.actions.finishTestDrive = t => L.formModal({ title: `Regreso de prueba — ${t.vehicle_code}`, ok: "Registrar regreso", fields: `<p>${x(t.vehicle_title)} · conductor ${x(t.driver_name)} · salió ${L.dt(t.out_at)} con ${t.km_out !== null ? L.num(t.km_out) + " km" : "km sin registrar"}</p>
    <div class="grid2">${fld("km_back", "Km de regreso", t.km_out ?? "", { type: "number", step: 1, min: t.km_out || 0, required: true })}${fld("back_at", "Regreso", "", { type: "datetime-local", hint: "Vacío = ahora" })}</div>
    ${fld("damage", "Volvió con daños o novedades", false, { type: "checkbox" })}${fld("return_notes", "Observaciones del regreso", "", { type: "textarea", full: true, rows: 2 })}`,
    submit: async d => { await L.post(`/api/test-drives/${t.id}/finish`, d); L.toast(d.damage ? "Regreso registrado. Se creó una tarea para revisar la novedad." : "Regreso registrado"); L.invalidateCounts(); L.render(); } });
  L.printTestDrive = t => L.print("Prueba de manejo " + t.id, `<h2>Constancia de prueba de manejo N° ${String(t.id).padStart(5, "0")}</h2>
    <table><tbody><tr><th>Unidad</th><td>${x(t.vehicle_title)} · Dominio ${x(t.plate || "—")} · Código ${x(t.vehicle_code)}</td></tr>
    <tr><th>Conductor</th><td>${x(t.driver_name)} · DNI ${x(t.driver_doc)}</td></tr><tr><th>Licencia</th><td>N° ${x(t.license_number)} · vence ${L.date(t.license_expiry)}</td></tr>
    <tr><th>Cliente</th><td>${x(t.customer_name)}</td></tr><tr><th>Acompañante</th><td>${x(t.companion_name || "")}</td></tr>
    <tr><th>Salida</th><td>${L.dt(t.out_at)} · km ${t.km_out ?? "—"}</td></tr><tr><th>Regreso</th><td>${t.back_at ? L.dt(t.back_at) + " · km " + t.km_back : "_______________ · km ________"}</td></tr>
    <tr><th>Observaciones</th><td>${x([t.notes, t.return_notes].filter(Boolean).join(" · "))}</td></tr></tbody></table>
    <p>El conductor declara poseer licencia de conducir vigente, conducir respetando las normas de tránsito y las indicaciones del acompañante, y se hace responsable por las infracciones que cometa durante la prueba.</p>
    <div class="sig"><div>Firma y aclaración del conductor</div><div>Acompañante — ${x(L.meta.settings.business.name)}</div></div>`);

  L.actions.newReservation = async (pre = {}) => {
    const s = L.meta.settings;
    const v = pre.vehicle;
    const vs = v ? `<input type="hidden" name="vehicle_id" value="${v.id}"><p>Unidad: <b>${x(v.code)} · ${x(v.brand)} ${x(v.model)} ${v.year || ""}</b> — ${money(v.list_price, v.currency)}</p>` : await vehicleSelect("listo,publicado");
    L.formModal({ title: "Nueva reserva", wide: true, ok: "Reservar", fields: `${vs}
      ${pre.customer ? `<input type="hidden" name="customer_id" value="${pre.customer.id}"><p>Cliente: <b>${x(pre.customer.name)}</b></p>` : L.customerPicker()}
      <div class="grid3">${fld("date", "Fecha", L.today(), { type: "date" })}${fld("expires_at", "Vence", L.today(s.commercial.reservation_days), { type: "date", required: true, hint: `Política configurada: ${s.commercial.reservation_days} días` })}
      ${fld("seller_id", "Vendedor", L.user.id, { type: "select", options: L.userOptions(), empty: false })}
      ${fld("deposit_amount", "Importe de seña", "", { type: "number", min: 0 })}${fld("currency", "Moneda", v?.currency || s.commercial.default_currency, { type: "select", empty: false, options: ["ARS", "USD"] })}
      ${fld("method", "Medio de pago", "", { type: "select", options: L.methodOptions() })}${fld("account_id", "Caja / cuenta", "", { type: "select", options: L.accountOptions() })}
      ${fld("agreed_price", "Precio acordado", v?.list_price || "", { type: "number", min: 0 })}</div>
      ${fld("conditions", "Condiciones y observaciones", "", { type: "textarea", full: true, rows: 2 })}
      ${pre.lead_id ? `<input type="hidden" name="lead_id" value="${pre.lead_id}">` : ""}
      <p class="muted small">La seña ingresa a caja una sola vez. Al vender, se aplica al saldo de la venta sin volver a contarse como ingreso.</p>`,
      onOpen: f => L.bindPickers(f),
      submit: async d => {
        const body = { ...d, ...L.pickerValue(d) }; if (!body.customer_id && !body.customer) throw new Error("Elegí el cliente");
        if (Number(d.deposit_amount) > 0 && !d.account_id) throw new Error("Indicá en qué caja ingresa la seña");
        const created = await L.post("/api/reservations", body); L.toast("Reserva registrada. La unidad quedó como Reservada."); L.invalidateCounts(); L.render();
        if (Number(d.deposit_amount) > 0) setTimeout(async () => { if (await L.confirm("¿Imprimir el comprobante de seña?", { ok: "Imprimir" })) { const all = (await L.get("/api/reservations")).rows; const r0 = all.find(z => z.id === created.id); if (r0) printDeposit(r0); } }, 60);
      } });
  };

  L.actions.newSale = async (pre = {}) => {
    const s = L.meta.settings; const v = pre.vehicle;
    let res = null;
    if (v && v.status === "reservado") res = (v.reservations || []).find(r => ["activa", "vencida"].includes(r.status));
    const vs = v ? `<input type="hidden" name="vehicle_id" value="${v.id}"><p>Unidad: <b>${x(v.code)} · ${x(v.brand)} ${x(v.model)} ${v.year || ""}</b> — lista ${money(v.list_price, v.currency)}${v.min_price !== undefined && v.min_price ? ` · mínimo ${money(v.min_price, v.currency)}` : ""} · moneda de la operación: <b>${v.currency}</b></p>` : await vehicleSelect("listo,publicado,reservado");
    const cur = v?.currency || "ARS";
    L.formModal({ title: "Registrar venta", wide: true, ok: "Confirmar venta", fields: `${vs}
      ${res ? `<p class="alert info">Reservada por <b>${x(res.customer_name)}</b> con seña de ${money(res.deposit_amount, res.currency)}: se aplica automáticamente.</p><input type="hidden" name="reservation_id" value="${res.id}">` : (pre.customer ? `<input type="hidden" name="customer_id" value="${pre.customer.id}"><p>Comprador: <b>${x(pre.customer.name)}</b></p>` : L.customerPicker("customer_id", "Comprador"))}
      <fieldset><legend>Precio</legend><div class="grid3">${fld("date", "Fecha de la venta", L.today(), { type: "date" })}${fld("final_price", "Precio final", res?.agreed_price || v?.list_price || "", { type: "number", min: 1, required: true })}
        ${fld("seller_id", "Vendedor", res?.seller_id || L.user.id, { type: "select", options: L.userOptions(), empty: false })}
        ${L.can("reports.financial") ? fld("commission_pct", "Comisión vendedor %", "", { type: "number", min: 0, hint: `Vacío = la del vendedor o ${s.commercial.commission_default_pct}% (base: ${s.commercial.commission_base})` }) : ""}</div></fieldset>
      <fieldset><legend>Cobro en el acto</legend><div class="grid3">${fld("pay_amount", "Importe cobrado ahora", "", { type: "number", min: 0, hint: "Anticipo o contado. Debe ser en " + cur })}
        ${fld("pay_method", "Medio de pago", "", { type: "select", options: L.methodOptions() })}${fld("pay_account", "Caja / cuenta", "", { type: "select", options: L.accountOptions(v ? cur : null) })}</div></fieldset>
      <fieldset><legend><label class="chk"><input type="checkbox" name="has_trade_in" data-ti> Recibe un usado en parte de pago</label></legend>
        <div class="grid3 hidden" data-ti-box>${fld("ti_brand", "Marca")}${fld("ti_model", "Modelo")}${fld("ti_version", "Versión")}${fld("ti_year", "Año", "", { type: "number" })}${fld("ti_km", "Km", "", { type: "number" })}${fld("ti_plate", "Dominio")}
        ${fld("ti_value", "Valor de toma (se descuenta del precio)", "", { type: "number", min: 0 })}${fld("ti_notes", "Estado / observaciones")}</div></fieldset>
      ${v?.origin === "consignacion" && L.can("vehicles.costs") ? `<fieldset><legend>Consignación</legend>${fld("consignment_payout", "Liquidación al consignante", v.economics?.consignment_payout_estimate ?? "", { type: "number", min: 0, hint: "Queda como cuenta por pagar al dueño" })}</fieldset>` : ""}
      <fieldset><legend>Gastos de la operación a cargo de la agencia</legend><div class="grid3">${fld("op_category", "Concepto", "Gestoría", { list: "dl-opc" })}${fld("op_amount", "Importe", "", { type: "number", min: 0 })}</div>
        <datalist id="dl-opc">${s.lists.expense_categories.map(c => `<option>${x(c)}</option>`).join("")}</datalist></fieldset>
      <fieldset><legend>Entrega y condiciones</legend><div class="grid3">${fld("delivery_planned_at", "Entrega prevista", "", { type: "datetime-local" })}${fld("warranty_until", "Garantía hasta", "", { type: "date" })}${fld("warranty_notes", "Detalle de garantía / compromiso posventa")}</div>
        ${fld("payment_terms", "Condiciones de pago acordadas", "", { type: "textarea", full: true, rows: 2, ph: "Ej: anticipo + 6 cuotas mensuales; el plan se arma después de confirmar" })}
        ${fld("notes", "Notas internas", "", { type: "textarea", full: true, rows: 2 })}</fieldset>
      ${pre.lead_id ? `<input type="hidden" name="lead_id" value="${pre.lead_id}">` : ""}
      <p class="muted small">No se puede vender dos veces la misma unidad. Si queda saldo, después de confirmar podés crear el plan de cuotas.</p>`,
      onOpen: f => { L.bindPickers(f); $("[data-ti]", f).addEventListener("change", e => $("[data-ti-box]", f).classList.toggle("hidden", !e.target.checked)); },
      submit: async d => {
        const body = { vehicle_id: d.vehicle_id, reservation_id: d.reservation_id, date: d.date, final_price: d.final_price, seller_id: d.seller_id, commission_pct: d.commission_pct === "" ? undefined : d.commission_pct,
          delivery_planned_at: d.delivery_planned_at, warranty_until: d.warranty_until, warranty_notes: d.warranty_notes, payment_terms: d.payment_terms, notes: d.notes, lead_id: d.lead_id,
          consignment_payout: d.consignment_payout === "" ? undefined : d.consignment_payout, ...L.pickerValue(d), payments: [], operation_expenses: [] };
        if (!body.reservation_id && !body.customer_id && !body.customer) throw new Error("Elegí el comprador");
        if (Number(d.pay_amount) > 0) { if (!d.pay_account) throw new Error("Indicá la caja donde ingresa el cobro"); body.payments.push({ amount: d.pay_amount, method: d.pay_method, account_id: d.pay_account, date: d.date }); }
        if (d.has_trade_in) { if (!d.ti_brand || !d.ti_model || !d.ti_value) throw new Error("Completá marca, modelo y valor del usado"); body.trade_in = { brand: d.ti_brand, model: d.ti_model, version: d.ti_version, year: d.ti_year, km: d.ti_km, plate: d.ti_plate, value: d.ti_value, notes: d.ti_notes }; }
        if (Number(d.op_amount) > 0) body.operation_expenses.push({ category: d.op_category, amount: d.op_amount });
        const r = await L.post("/api/sales", body); L.toast(`Venta ${r.number} registrada`); L.invalidateCounts(); location.hash = "#/venta/" + r.id;
      } });
  };

  L.actions.payExpense = e => L.formModal({ title: `Pagar: ${e.category}`, ok: "Registrar pago", fields: `<p>${x(e.description || "")} — saldo ${money(U_bal(e), e.currency)}</p>
    <div class="grid2">${fld("amount", "Importe", U_bal(e), { type: "number", min: 0.01, required: true })}${fld("date", "Fecha", L.today(), { type: "date" })}
    ${fld("method", "Medio de pago", "", { type: "select", options: L.methodOptions() })}${fld("account_id", "Caja / cuenta", "", { type: "select", options: L.accountOptions(e.currency), required: true })}</div>`,
    submit: async d => {
      await L.post(`/api/expenses/${e.id}/pay`, d); L.toast("Pago registrado en caja"); L.render();
      if (e.kind === "liquidacion_consignacion" && e.sale_id && await L.confirm("¿Imprimir el comprobante de liquidación para el consignante?", { ok: "Imprimir" })) printSettlement(e.sale_id, Number(d.amount), d.date, d.method);
    } });
  async function printSettlement(saleId, paidNow, date0, method) {
    const s = await L.get("/api/sales/" + saleId).catch(L.fail); if (!s) return;
    const liq = (s.expenses || []).find(z => z.kind === "liquidacion_consignacion");
    const v = await L.get("/api/vehicles/" + s.vehicle.id).catch(() => null);
    const owner = v?.owner?.name || liq?.payee || "";
    const bal = liq ? Math.round((liq.amount - liq.paid) * 100) / 100 : 0;
    L.print("Liquidación consignación " + s.vehicle.code, `<h2>Liquidación de consignación</h2>
      <p>Consignante: <b>${x(owner)}</b><br>Unidad: ${x(s.vehicle.title)} ${s.vehicle.year || ""} · Dominio ${x(s.vehicle.plate || "—")} · Código ${x(s.vehicle.code)}</p>
      <table><tbody><tr><th>Precio de venta (operación ${x(s.number)}, ${L.date(s.date)})</th><td class="r">${money(s.final_price, s.currency)}</td></tr>
      <tr><th>Comisión / retención de la agencia</th><td class="r">− ${money(s.final_price - (liq?.amount || 0), s.currency)}</td></tr>
      <tr><th>Total a liquidar al consignante</th><td class="r"><b>${money(liq?.amount, s.currency)}</b></td></tr>
      <tr><th>Pagado en esta fecha (${L.date(date0 || L.today())}${method ? ", " + x(method) : ""})</th><td class="r">${money(paidNow, s.currency)}</td></tr>
      <tr><th>Total pagado a la fecha</th><td class="r">${money(liq?.paid, s.currency)}</td></tr><tr><th>Saldo pendiente</th><td class="r">${money(bal, s.currency)}</td></tr></tbody></table>
      <div class="sig"><div>Recibí conforme — ${x(owner)}</div><div>${x(L.meta.settings.business.name)}</div></div>`);
  }
  L.printSettlement = printSettlement;
  const U_bal = e => Math.round((e.amount - (e.paid || 0)) * 100) / 100;

  L.actions.newExpense = async (pre = {}) => {
    const s = L.meta.settings; const v = pre.vehicle;
    const provs = L.can("providers.read") ? (await L.get("/api/providers")).rows : [];
    const vs = v ? `<input type="hidden" name="vehicle_id" value="${v.id}"><p>Unidad: <b>${x(v.code)} · ${x(v.brand)} ${x(v.model)}</b> (moneda ${v.currency})</p>` : (await vehicleSelect("stock,vendido,entregado")).replace("required", "").replace("Unidad *", "Unidad (si es un costo de la unidad)");
    L.formModal({ title: v ? "Gasto de la unidad" : "Nuevo gasto / cuenta por pagar", wide: true, fields: `${vs}
      <div class="grid3">${!v ? fld("kind", "Tipo", "general", { type: "select", empty: false, options: [["general", "Gasto general de la agencia"], ["costo_unidad", "Costo de una unidad (preparación)"]] }) : `<input type="hidden" name="kind" value="costo_unidad">`}
      ${fld("category", "Categoría", "", { required: true, list: "dl-cat" })}${fld("date", "Fecha", L.today(), { type: "date", required: true })}
      ${fld("amount", "Importe", "", { type: "number", min: 0.01, required: true })}${fld("currency", "Moneda", v?.currency || s.commercial.default_currency, { type: "select", empty: false, options: ["ARS", "USD"] })}
      ${fld("fx_rate", "Tipo de cambio (ARS por USD)", "", { type: "number", min: 0, hint: "Solo si la moneda del gasto difiere de la de la unidad" })}
      ${fld("provider_id", "Proveedor", "", { type: "select", options: provs.map(p => [p.id, p.name]) })}${fld("due_date", "Vencimiento del pago", "", { type: "date" })}</div>
      <datalist id="dl-cat">${[...s.lists.expense_categories, ...s.lists.general_categories].map(c => `<option>${x(c)}</option>`).join("")}</datalist>
      ${fld("description", "Descripción", "", { full: true })}
      ${L.can("cash.write") ? `<label class="chk"><input type="checkbox" name="pay_now" data-pn> Ya está pagado (registrar egreso de caja ahora)</label>
      <div class="grid2 hidden" data-pn-box>${fld("method", "Medio de pago", "", { type: "select", options: L.methodOptions() })}${fld("account_id", "Caja / cuenta", "", { type: "select", options: L.accountOptions() })}</div>` : ""}`,
      onOpen: f => $("[data-pn]", f)?.addEventListener("change", e => $("[data-pn-box]", f).classList.toggle("hidden", !e.target.checked)),
      submit: async d => {
        if (d.pay_now && !d.account_id) throw new Error("Indicá la caja del pago");
        await L.post("/api/expenses", { ...d, kind: d.vehicle_id && !v ? (d.kind === "general" ? "costo_unidad" : d.kind) : d.kind });
        L.toast(d.pay_now ? "Gasto registrado y pagado" : "Gasto registrado como cuenta por pagar"); L.render();
      } });
  };

  L.actions.newMovement = async () => {
    const s = L.meta.settings;
    L.formModal({ title: "Movimiento de caja", fields: `<p class="muted small">Para cobros de ventas, cuotas, señas o pagos de gastos usá la operación correspondiente: así los saldos se mantienen correctos.</p>
      <div class="grid2">${fld("type", "Tipo", "egreso", { type: "select", empty: false, options: [["ingreso", "Ingreso"], ["egreso", "Egreso"]] })}${fld("date", "Fecha", L.today(), { type: "date", required: true })}
      ${fld("category", "Categoría", "", { required: true, list: "dl-gc" })}${fld("amount", "Importe", "", { type: "number", min: 0.01, required: true })}
      ${fld("currency", "Moneda", s.commercial.default_currency, { type: "select", empty: false, options: ["ARS", "USD"] })}${fld("account_id", "Caja / cuenta", "", { type: "select", options: L.accountOptions(), required: true })}
      ${fld("method", "Medio", "", { type: "select", options: L.methodOptions() })}${fld("reference", "Comprobante / referencia")}</div>
      <datalist id="dl-gc">${s.lists.general_categories.map(c => `<option>${x(c)}</option>`).join("")}</datalist>
      ${fld("concept", "Concepto", "", { required: true, full: true })}`,
      submit: async d => { await L.post("/api/movements", d); L.toast("Movimiento registrado"); L.render(); } });
  };

  L.actions.salePayment = (sale, inst) => L.formModal({ title: `Registrar cobro — ${sale.number}`, ok: "Registrar cobro", fields: `
    <p>Saldo adeudado: <b>${money(sale.balance ?? sale.summary?.balance, sale.currency)}</b>${inst ? ` · Cuota ${inst.number}: saldo ${money(inst.balance, sale.currency)}` : ""}</p>
    <div class="grid2">${fld("amount", "Importe", inst ? inst.balance : "", { type: "number", min: 0.01, required: true, hint: "Si hay plan, se aplica a las cuotas más antiguas impagas" })}${fld("date", "Fecha", L.today(), { type: "date" })}
    ${fld("method", "Medio de pago", "", { type: "select", options: L.methodOptions() })}${fld("account_id", "Caja / cuenta", "", { type: "select", options: L.accountOptions(sale.currency), required: true })}
    ${fld("reference", "Comprobante / referencia")}</div>${inst ? `<input type="hidden" name="installment_id" value="${inst.id}">` : ""}`,
    submit: async d => { const r = await L.post(`/api/sales/${sale.id}/payments`, d); L.toast("Cobro registrado"); L.invalidateCounts(); L.render(); return r; } });

  // ---------- Consultas / oportunidades ----------
  L.views.consultas = async r => {
    const q = r.q; const view = q.view || "tablero";
    const d = await L.get("/api/leads" + L.qs({ status: q.status || (view === "tablero" || q.vehicle_id ? "" : "abiertas"), q: q.q, assigned: q.assigned, unanswered: q.unanswered, followup: q.followup, source: q.source, vehicle_id: q.vehicle_id }));
    const selectedVehicle = q.vehicle_id ? await L.get("/api/vehicles/" + encodeURIComponent(q.vehicle_id)).catch(() => null) : null;
    const S = L.meta.enums.lead_statuses;
    let content;
    if (view === "tablero") {
      const cols = Object.keys(S);
      content = `<div class="kanban">${cols.map(k => { const items = d.rows.filter(l => l.status === k); return `<section class="kcol" data-col="${k}"><h3>${x(S[k])} <small>${items.length}</small></h3>
        ${items.slice(0, k === "descartado" || k === "vendido" ? 15 : 100).map(l => `<article class="kcard" data-lead="${l.id}" tabindex="0"><strong>${x(l.customer_name)}</strong>${L.demo(l)}<small>${x(l.vehicle_title || "Sin unidad")}</small><small class="muted">${x(l.source)} · ${L.ago(l.created_at)}${l.assigned_name ? " · " + x(l.assigned_name) : ""}</small>${l.next_action_at ? `<small class="${l.next_action_at.slice(0, 10) <= L.today() ? "warn-t" : ""}">⏰ ${L.dt(l.next_action_at)}</small>` : ""}</article>`).join("")}</section>`; }).join("")}</div>`;
    } else {
      content = L.table(d.rows, [{ l: "Recibida", f: l => L.dt(l.created_at) }, { l: "Cliente", f: l => `<strong>${x(l.customer_name)}</strong>${L.demo(l)}<br><small>${x(l.customer_phone || l.customer_email || "")}</small>` }, { l: "Unidad", f: l => x(l.vehicle_title || "—") },
        { l: "Origen", k: "source" }, { l: "Estado", f: l => L.lstatus(l.status) }, { l: "Asignada", f: l => x(l.assigned_name || "Sin asignar") }, { l: "Seguimiento", f: l => l.next_action_at ? `<span class="${l.next_action_at.slice(0, 10) <= L.today() ? "warn-t" : ""}">${L.dt(l.next_action_at)}</span>` : "—" }],
        { rowCls: () => "clickable", empty: "No hay consultas con estos filtros." });
    }
    return `<div class="page wide"><div class="page-head"><h1>Consultas y oportunidades</h1><div class="actions">${L.can("leads.write") ? `<button class="btn" data-new>+ Nueva consulta</button>` : ""}</div></div>
      ${q.vehicle_id ? `<p class="muted">Unidad: ${selectedVehicle ? `<a href="#/vehiculo/${selectedVehicle.id}">${x(selectedVehicle.code)} · ${x(selectedVehicle.brand)} ${x(selectedVehicle.model)}</a>` : x(q.vehicle_id)} · <a href="#/consultas?view=lista">Ver todas las consultas</a></p>` : ""}
      <div class="filters-bar"><input type="search" id="lq" placeholder="Buscar cliente, teléfono, unidad o mensaje" value="${x(q.q || "")}" aria-label="Buscar consultas">
        <div class="seg">${[["tablero", "Tablero"], ["lista", "Lista"]].map(([k, l]) => `<button class="${view === k ? "on" : ""}" data-view="${k}">${l}</button>`).join("")}</div></div>
      <div class="chips"><button class="chip ${q.unanswered ? "on" : ""}" data-f="unanswered">Sin responder</button><button class="chip ${q.followup ? "on" : ""}" data-f="followup">Seguimientos vencidos/hoy</button><button class="chip ${q.assigned === "me" ? "on" : ""}" data-f="assigned">Asignadas a mí</button></div>
      ${content}</div>`;
  };
  L.views.consultas.after = (m, r) => {
    let t; $("#lq", m).addEventListener("input", e => { clearTimeout(t); t = setTimeout(() => L.setQuery({ q: e.target.value }), 350); });
    $$("[data-view]", m).forEach(b => b.addEventListener("click", () => L.setQuery({ view: b.dataset.view })));
    $$("[data-f]", m).forEach(b => b.addEventListener("click", () => L.setQuery({ [b.dataset.f]: r.q[b.dataset.f] ? "" : (b.dataset.f === "assigned" ? "me" : "1") })));
    $("[data-new]", m)?.addEventListener("click", () => L.actions.newLead());
    const open = id => openLead(Number(id));
    $$("[data-lead]", m).forEach(c => { c.addEventListener("click", () => open(c.dataset.lead)); c.addEventListener("keydown", e => e.key === "Enter" && open(c.dataset.lead)); });
    $$("tr.clickable", m).forEach((tr, i) => tr.addEventListener("click", async () => { const rows = (await L.get("/api/leads" + L.qs({ ...r.q, status: r.q.status || "abiertas" }))).rows; open(rows[i].id); }));
    if (r.q.lead) open(r.q.lead);
  };
  async function openLead(id) {
    const all = (await L.get("/api/leads?status=")).rows; const l = all.find(z => z.id === id);
    if (!l) return L.toast("No se encontró la consulta (puede estar asignada a otro vendedor)", "err");
    const c = await L.get("/api/customers/" + l.customer_id);
    const acts = c.activities.filter(a => a.lead_id === l.id || !a.lead_id);
    const S = L.meta.enums.lead_statuses; const s = L.meta.settings;
    const wa = waUrl(l.customer_phone, l.vehicle_title ? L.tpl("consulta", { nombre: L.first(l.customer_name), vehiculo: l.vehicle_title }) : L.tpl("saludo", { nombre: L.first(l.customer_name) }));
    L.modal({ title: `Consulta de ${l.customer_name}`, wide: true, body: `
      <div class="lead-top"><div>${L.lstatus(l.status)} <small class="muted">${x(l.source)} · ${L.dt(l.created_at)}</small><p><b>${x(l.vehicle_title || "Sin unidad específica")}</b>${l.vehicle_id ? ` · <a href="#/vehiculo/${l.vehicle_id}" data-close>ver unidad</a>` : ""}</p>
        <p>${x(l.customer_phone || "")} ${x(l.customer_email || "")} · <a href="#/cliente/${l.customer_id}" data-close>ficha del cliente</a></p>${l.message ? `<blockquote>${x(l.message)}</blockquote>` : ""}</div>
        <div class="lead-actions">${wa ? `<a class="btn wa small" href="${x(wa)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}${l.customer_phone ? `<a class="btn ghost small" href="tel:${x(l.customer_phone)}">Llamar</a>` : ""}${l.customer_email ? `<a class="btn ghost small" href="mailto:${x(l.customer_email)}">Email</a>` : ""}</div></div>
      ${L.can("leads.write") ? `<form class="form lead-form" novalidate><div class="grid3">
        ${fld("status", "Estado", l.status, { type: "select", empty: false, options: Object.entries(S).filter(([k]) => !["reservado", "vendido"].includes(k) || k === l.status) })}
        ${fld("assigned_user_id", "Asignada a", l.assigned_user_id, { type: "select", options: L.userOptions() })}
        ${fld("next_action_at", "Próximo seguimiento", (l.next_action_at || "").slice(0, 16), { type: "datetime-local" })}
        ${fld("lost_reason", "Motivo de descarte", l.lost_reason, { type: "select", options: s.lists.lost_reasons })}</div>
        <div class="form-actions"><button class="btn small">Guardar cambios</button></div></form>
      <form class="form act-form" novalidate><h3>Registrar contacto</h3><div class="grid3">${fld("type", "Tipo", "whatsapp", { type: "select", empty: false, options: [["whatsapp", "WhatsApp"], ["llamada", "Llamada"], ["email", "Email"], ["visita", "Visita"], ["prueba_manejo", "Prueba de manejo"], ["nota", "Nota interna"]] })}
        ${fld("next_action_at", "Próximo seguimiento", "", { type: "datetime-local" })}</div>${fld("note", "Qué se habló", "", { type: "textarea", full: true, rows: 2, required: true })}
        <div class="form-actions"><button class="btn small">Registrar</button></div></form>
      <div class="actions wrap">${["nueva", "contactado", "interesado", "visita", "negociacion"].includes(l.status) ? `<button class="btn small ghost" data-visit>Agendar visita / prueba</button>${l.vehicle_id && L.can("deals.write") ? `<button class="btn small ghost" data-res>Reservar</button><button class="btn small" data-sale>Vender</button>` : ""}` : ""}</div>` : ""}
      <h3>Historial</h3><ul class="timeline">${acts.map(a => `<li><small class="muted">${L.dt(a.at)} · ${x(a.user_name || "Sitio web")} · ${x(a.type)}</small><br>${x(a.note)}</li>`).join("") || "<li class='muted'>Sin actividad.</li>"}</ul>`,
      onOpen: (mo, close) => {
        $(".lead-form", mo)?.addEventListener("submit", async e => { e.preventDefault(); try { await L.put("/api/leads/" + id, L.formData(e.target)); L.toast("Consulta actualizada"); L.invalidateCounts(); close(); L.render(); } catch (ex) { L.fail(ex); } });
        $(".act-form", mo)?.addEventListener("submit", async e => { e.preventDefault(); const d = L.formData(e.target); if (!d.note.trim()) return L.toast("Escribí qué se habló", "err"); try { await L.post("/api/activities", { ...d, lead_id: id, next_action_at: d.next_action_at || undefined }); L.toast("Contacto registrado"); L.invalidateCounts(); close(); openLead(id); L.render(); } catch (ex) { L.fail(ex); } });
        $("[data-visit]", mo)?.addEventListener("click", () => { close(); L.actions.newTask({ title: `Visita / prueba: ${l.customer_name}${l.vehicle_title ? " — " + l.vehicle_title : ""}`, type: "prueba_manejo", lead_id: id, customer_id: l.customer_id, vehicle_id: l.vehicle_id, assigned_user_id: l.assigned_user_id || L.user.id }); });
        $("[data-res]", mo)?.addEventListener("click", async () => { close(); const v = await L.get("/api/vehicles/" + l.vehicle_id); L.actions.newReservation({ vehicle: v, customer: { id: l.customer_id, name: l.customer_name }, lead_id: id }); });
        $("[data-sale]", mo)?.addEventListener("click", async () => { close(); const v = await L.get("/api/vehicles/" + l.vehicle_id); L.actions.newSale({ vehicle: v, customer: { id: l.customer_id, name: l.customer_name }, lead_id: id }); });
      } });
  }

  // ---------- Clientes ----------
  L.views.clientes = async r => {
    const d = await L.get("/api/customers" + L.qs({ q: r.q.q, assigned: r.q.assigned, followup: r.q.followup }));
    return `<div class="page"><div class="page-head"><h1>Clientes</h1><div class="actions">${L.can("customers.write") ? `<button class="btn" data-new>+ Nuevo cliente</button><button class="btn ghost" data-import>Importar CSV</button>` : ""}${L.can("data.export") ? `<a class="btn ghost" href="/api/customers/export">Exportar CSV</a>` : ""}${L.can("audit.read") ? `<button class="btn ghost" data-dups>Posibles duplicados</button>` : ""}</div></div>
      <div class="filters-bar"><input type="search" id="cq" placeholder="Nombre, teléfono, email, DNI o interés" value="${x(r.q.q || "")}" aria-label="Buscar clientes"></div>
      <div class="chips"><button class="chip ${r.q.assigned ? "on" : ""}" data-f="assigned">Mis clientes</button><button class="chip ${r.q.followup ? "on" : ""}" data-f="followup">Con seguimiento pendiente</button></div>
      ${L.table(d.rows, [{ l: "Cliente", f: c => `<strong>${x(c.name)}</strong>${L.demo(c)}<br><small class="muted">${x(c.city || "")}</small>` }, { l: "Contacto", f: c => `${x(c.phone || "")}<br><small>${x(c.email || "")}</small>` },
        { l: "Intereses", f: c => `<small>${x((c.interests || "").slice(0, 80))}</small>` }, { l: "Oport.", cls: "r", k: "open_leads" }, { l: "Compras", cls: "r", k: "purchases" },
        ...(L.can("installments.read") ? [{ l: "Cta. corriente", f: c => c.debt ? `<span class="neg">Debe ${L.moneyMap(c.debt)}</span>` : (c.purchases ? `<span class="ok-t">Al día</span>` : "—") }] : []),
        { l: "Próxima acción", f: c => c.next_action_at ? `<span class="${c.next_action_at.slice(0, 10) <= L.today() ? "warn-t" : ""}">${L.dt(c.next_action_at)}</span><br><small>${x(c.next_action || "")}</small>` : "—" }, { l: "Vendedor", f: c => x(c.assigned_name || "—") }],
        { onRow: c => "#/cliente/" + c.id, empty: "Sin clientes." })}</div>`;
  };
  L.views.clientes.after = (m, r) => {
    let t; $("#cq", m).addEventListener("input", e => { clearTimeout(t); t = setTimeout(() => L.setQuery({ q: e.target.value }), 350); });
    $$("[data-f]", m).forEach(b => b.addEventListener("click", () => L.setQuery({ [b.dataset.f]: r.q[b.dataset.f] ? "" : (b.dataset.f === "assigned" ? "me" : "1") })));
    $("[data-new]", m)?.addEventListener("click", () => L.actions.newCustomer());
    $("[data-dups]", m)?.addEventListener("click", openDuplicates);
    $("[data-import]", m)?.addEventListener("click", () => L.formModal({ title: "Importar clientes desde CSV", ok: "Importar",
      fields: `<p class="muted">Columnas reconocidas: Nombre, Teléfono, Email, DNI/CUIT, Localidad, Dirección, Intereses, Origen, Notas. Separador ; o ,. Los clientes que ya existen (mismo teléfono, email o documento) no se duplican.</p>
        <label class="fld full">Archivo CSV<input type="file" name="file" accept=".csv,text/csv" required></label>`,
      submit: async (d, f) => {
        const file = f.querySelector("input[type=file]").files[0]; if (!file) throw new Error("Elegí un archivo");
        const res = await L.post("/api/customers/import", { csv: await file.text() });
        L.toast(`${res.created} cliente(s) importado(s)${res.skipped.length ? `, ${res.skipped.length} ya existían` : ""}${res.errors.length ? `, ${res.errors.length} con error` : ""}`, res.errors.length ? "err" : "ok");
        if (res.skipped.length || res.errors.length) setTimeout(() => L.modal({ title: "Detalle de la importación", body: `${res.skipped.length ? `<h4>Ya existían (no se duplicaron)</h4><ul class="small">${res.skipped.map(z => `<li>Fila ${z.row}: ${x(z.name || "")} → ${x(z.existing)}</li>`).join("")}</ul>` : ""}${res.errors.length ? `<h4>Con error</h4><ul class="small">${res.errors.map(z => `<li>Fila ${z.row}: ${x(z.error)}</li>`).join("")}</ul>` : ""}` }), 50);
        L.render();
      } }));
  };
  L.views.cliente = async r => {
    const c = await L.get("/api/customers/" + r.id); L._c = c;
    const portal = L.can("customers.write") ? await L.get(`/api/customers/${c.id}/portal`).catch(() => null) : null;
    const wa = waUrl(c.phone, L.tpl("saludo", { nombre: L.first(c.name) }));
    const debt = {}; (c.sales || []).forEach(s => { if (s.balance > 0.009) debt[s.currency] = (debt[s.currency] || 0) + s.balance; });
    return `<div class="page"><a class="back" href="#/clientes">← Clientes</a>
      <div class="page-head"><div><h1>${x(c.name)}${L.demo(c)}</h1><p class="muted">${x([c.kind === "empresa" ? "Empresa" : "Persona", c.doc_type && c.doc_number ? `${c.doc_type} ${c.doc_number}` : "", c.city].filter(Boolean).join(" · "))}</p></div>
      <div class="actions">${wa ? `<a class="btn wa" href="${x(wa)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}${L.can("customers.write") ? `<button class="btn ghost" data-edit>Editar</button>` : ""}${L.can("leads.write") ? `<button class="btn ghost" data-lead>+ Oportunidad</button>` : ""}
      ${L.can("deals.write") ? `<button class="btn ghost" data-res>Reservar</button><button class="btn" data-sale>Vender</button>` : ""}${c.sales?.length ? `<button class="btn ghost" data-statement>Estado de cuenta</button>` : ""}</div></div>
      <div class="cols3">
        <div class="card"><h3>Contacto</h3><dl class="kv one"><div><dt>Teléfono</dt><dd>${x(c.phone || "—")}</dd></div><div><dt>Email</dt><dd>${x(c.email || "—")}</dd></div><div><dt>Dirección</dt><dd>${x(c.address || "—")}</dd></div>
          <div><dt>Vendedor</dt><dd>${x(c.assigned_name || "—")}</dd></div><div><dt>Origen</dt><dd>${x(c.source || "—")}</dd></div><div><dt>Próxima acción</dt><dd>${c.next_action_at ? L.dt(c.next_action_at) + " · " + x(c.next_action || "") : "—"}</dd></div></dl></div>
        <div class="card"><h3>Intereses y notas</h3><p>${x(c.interests || "—")}</p><p class="pre muted">${x(c.notes || "")}</p></div>
        <div class="card ${Object.keys(debt).length ? "debt" : ""}"><h3>Cuenta corriente</h3>${c.sales ? `<p class="big">${Object.keys(debt).length ? `<span class="neg">Debe ${L.moneyMap(debt)}</span>` : `<span class="ok-t">${c.sales.length ? "Al día" : "Sin operaciones"}</span>`}</p>` : `<p class="muted">Sin permiso.</p>`}
          ${portal ? `<hr><h4>Portal del cliente</h4>${portal.email ? `<p class="small">${portal.active ? (portal.activated ? `Activo (${x(portal.email)})${portal.last_login_at ? " · último ingreso " + L.dt(portal.last_login_at) : ""}` : `Invitación enviada a ${x(portal.email)}, pendiente de activar`) : "Deshabilitado"}</p>` : `<p class="small muted">El cliente puede ver su saldo, cuotas y pagos en "Mi cuenta" del sitio.</p>`}
            <button class="btn small ghost" data-portal>${portal.email ? "Generar nuevo enlace" : "Habilitar acceso"}</button>${portal.email && portal.active ? ` <button class="link danger small" data-portal-off>Deshabilitar</button>` : ""}` : ""}</div>
      </div>
      ${c.sales ? `<div class="card"><h3>Operaciones</h3>${L.table(c.sales, [{ l: "Operación", k: "number" }, { l: "Fecha", f: s => date(s.date) }, { l: "Unidad", f: s => `${x(s.code)} · ${x(s.vehicle_title)}` }, { l: "Precio", cls: "r", f: s => money(s.final_price, s.currency) }, { l: "Cobrado", cls: "r", f: s => money(s.collected, s.currency) }, { l: "Saldo", cls: "r", f: s => `<b class="${s.balance > 0.009 ? "neg" : ""}">${money(s.balance, s.currency)}</b>` }, { l: "Cuotas", f: s => s.plan ? `${s.plan.count} cuotas${s.plan.overdue ? ` · <span class="neg">${s.plan.overdue} vencida(s)</span>` : ""}` : "—" }, { l: "Estado", f: s => L.badge(s.status) }], { onRow: s => "#/venta/" + s.id, empty: "Sin compras." })}
        ${c.reservations?.length ? `<h4>Reservas</h4>${L.table(c.reservations, [{ l: "Fecha", f: r2 => date(r2.date) }, { l: "Unidad", f: r2 => x(r2.vehicle_title) }, { l: "Seña", cls: "r", f: r2 => money(r2.deposit_amount, r2.currency) }, { l: "Vence", f: r2 => date(r2.expires_at) }, { l: "Estado", f: r2 => L.badge(r2.status) }])}` : ""}</div>` : ""}
      ${c.payments?.length ? `<div class="card"><h3>Historial de pagos</h3>${L.table(c.payments, [{ l: "Fecha", f: p => date(p.date) }, { l: "Concepto", f: p => `${x(p.concept)}${p.sale_number ? `<br><small class="muted">${x(p.sale_number)}</small>` : ""}` }, { l: "Medio", f: p => x(p.method || "") },
        { l: "Importe", cls: "r", f: p => `<b class="${p.type === "ingreso" ? "ok-t" : "neg"}">${p.type === "egreso" ? "− " : ""}${money(p.amount, p.currency)}</b>` },
        { l: "Recibo", f: p => p.type === "ingreso" ? `<button class="link small" data-receipt="${p.id}">${p.receipt_number ? "N° " + String(p.receipt_number).padStart(6, "0") : "Emitir"}</button>` : "" }])}</div>` : ""}
      <div class="cols2"><div class="card"><h3>Oportunidades</h3>${L.table(c.leads, [{ l: "Fecha", f: l => date(l.created_at) }, { l: "Unidad", f: l => x(l.vehicle_title || "—") }, { l: "Estado", f: l => L.lstatus(l.status) }, { l: "Vendedor", f: l => x(l.assigned_name || "—") }], { onRow: l => "#/consultas?lead=" + l.id, empty: "Sin oportunidades." })}</div>
        <div class="card"><div class="card-head"><h3>Conversaciones y notas</h3>${L.can("leads.write") ? `<button class="btn small ghost" data-note>+ Registrar</button>` : ""}</div><ul class="timeline">${c.activities.map(a => `<li><small class="muted">${L.dt(a.at)} · ${x(a.user_name || "Sitio web")} · ${x(a.type)}</small><br>${x(a.note)}</li>`).join("") || "<li class='muted'>Sin registros.</li>"}</ul></div></div>
      ${c.consigned_vehicles.length ? `<div class="card"><h3>Unidades de su propiedad / consignadas</h3>${L.table(c.consigned_vehicles, [{ l: "Código", k: "code" }, { l: "Unidad", f: v => x(`${v.brand} ${v.model} ${v.year || ""}`) + (v.origin === "consignacion" && v.consignment_until && !["vendido", "entregado", "retirado"].includes(v.status) ? `<br><small class="muted">Consignada hasta ${date(v.consignment_until)}</small>` : "") }, { l: "Estado", f: v => L.vstatus(v.status) },
        { l: "Liquidación", cls: "r", f: v => v.liquidation ? `${money(v.liquidation.amount, v.liquidation.currency)}<br><small class="${v.liquidation.balance > 0.009 ? "neg" : "ok-t"}">${v.liquidation.balance > 0.009 ? "Falta pagar " + money(v.liquidation.balance, v.liquidation.currency) : "Pagada"}</small>` : "—" },
        { l: "", f: v => v.liquidation && v.liquidation.balance > 0.009 && L.can("cash.write") ? `<button class="btn small" data-pay-liq="${v.id}">Pagar</button>` : "" }], { onRow: v => "#/vehiculo/" + v.id })}</div>` : ""}
      <div class="card"><div class="card-head"><h3>Tareas</h3><button class="btn small ghost" data-task>+ Tarea</button></div>${L.tasksTable(c.tasks)}</div>
      ${L.can("files.private") ? L.docsBlock("customer", c.id, c.documents, { title: "Documentos del cliente", categories: ["DNI", "Constancia de CUIT", "Comprobante de domicilio", "Recibo de sueldo", "Otro"] }) : ""}
    </div>`;
  };
  L.views.cliente.after = m => {
    const c = L._c;
    $("[data-edit]", m)?.addEventListener("click", () => L.actions.editCustomer(c));
    $("[data-lead]", m)?.addEventListener("click", () => L.actions.newLead({ customer: c }));
    $("[data-res]", m)?.addEventListener("click", () => L.actions.newReservation({ customer: c }));
    $("[data-sale]", m)?.addEventListener("click", () => L.actions.newSale({ customer: c }));
    $("[data-task]", m)?.addEventListener("click", () => L.actions.newTask({ customer_id: c.id }));
    $("[data-statement]", m)?.addEventListener("click", () => printStatement(c));
    $$("[data-pay-liq]", m).forEach(b => b.addEventListener("click", () => L.actions.payExpense(c.consigned_vehicles.find(v => v.id === Number(b.dataset.payLiq)).liquidation)));
    $$("[data-receipt]", m).forEach(b => b.addEventListener("click", async () => { await printReceipt(Number(b.dataset.receipt)); L.render(); }));
    $("[data-note]", m)?.addEventListener("click", () => L.formModal({ title: "Registrar contacto o nota", fields: `${fld("type", "Tipo", "llamada", { type: "select", empty: false, options: [["llamada", "Llamada"], ["whatsapp", "WhatsApp"], ["email", "Email"], ["visita", "Visita"], ["nota", "Nota"]] })}${fld("note", "Detalle", "", { type: "textarea", required: true, full: true })}${fld("next_action", "Próxima acción", "")}${fld("next_action_at", "Fecha próxima acción", "", { type: "datetime-local" })}`,
      submit: async d => { await L.post("/api/activities", { ...d, customer_id: c.id }); L.toast("Registrado"); L.render(); } }));
    $("[data-portal]", m)?.addEventListener("click", () => L.formModal({ title: "Acceso al portal del cliente", ok: "Generar enlace", fields: `<p class="muted">El cliente recibe un enlace (válido 7 días) para crear su contraseña. Con ella ve su saldo, cuotas e historial de pagos en el sitio. No ve datos internos.</p>${fld("email", "Email del cliente (usuario)", c.email, { type: "email", required: true, full: true })}`,
      submit: async d => {
        const r = await L.post(`/api/customers/${c.id}/portal`, d); const link = location.origin + r.path;
        const wa = waUrl(c.phone, L.tpl("portal", { nombre: L.first(c.name), link }));
        await L.modal({ title: "Enlace de activación", body: `<p>Enviale este enlace al cliente (vence el ${L.date(r.expires_at)}):</p><input class="copy" readonly value="${x(link)}"><div class="actions">${wa ? `<a class="btn wa" href="${x(wa)}" target="_blank" rel="noopener">Enviar por WhatsApp</a>` : ""}<button class="btn ghost" data-copy>Copiar</button></div>`,
          onOpen: mo => $("[data-copy]", mo).addEventListener("click", () => navigator.clipboard?.writeText(link).then(() => L.toast("Enlace copiado"))) });
        L.render();
      } }));
    $("[data-portal-off]", m)?.addEventListener("click", async () => { if (await L.confirm("¿Deshabilitar el acceso del cliente al portal?", { danger: true })) L.del(`/api/customers/${c.id}/portal`).then(() => { L.toast("Acceso deshabilitado"); L.render(); }, L.fail); });
    L.bindTaskRows(m); L.bindDocs(m);
  };
  async function printStatement(c) {
    const sales = await Promise.all((c.sales || []).filter(s => s.status !== "anulada").map(s => L.get("/api/sales/" + s.id)));
    L.print("Estado de cuenta " + c.name, `<h2>Estado de cuenta — ${x(c.name)}</h2><p>${x([c.doc_type, c.doc_number].filter(Boolean).join(" "))} · ${x(c.phone || "")} · al ${L.date(L.today())}</p>
      ${sales.map(s => `<h2>${x(s.number)} · ${x(s.vehicle.title)} ${s.vehicle.year || ""} ${x(s.vehicle.plate || "")}</h2>
      <table><tbody><tr><th>Precio de venta</th><td class="r">${money(s.final_price, s.currency)}</td></tr>${s.summary.interest ? `<tr><th>Financiación</th><td class="r">${money(s.summary.interest, s.currency)}</td></tr>` : ""}${s.summary.trade_in ? `<tr><th>Usado en parte de pago</th><td class="r">− ${money(s.summary.trade_in, s.currency)}</td></tr>` : ""}<tr><th>Pagos recibidos</th><td class="r">− ${money(s.summary.collected - s.summary.refunded, s.currency)}</td></tr><tr><th>Saldo</th><td class="r"><b>${money(s.summary.balance, s.currency)}</b></td></tr></tbody></table>
      ${s.summary.plan ? `<table><thead><tr><th>Cuota</th><th>Vence</th><th class="r">Importe</th><th class="r">Pagado</th><th class="r">Saldo</th><th>Estado</th></tr></thead><tbody>${s.summary.plan.installments.map(i => `<tr><td>${i.number}/${s.summary.plan.count}</td><td>${L.date(i.due_date)}</td><td class="r">${money(i.amount, s.currency)}</td><td class="r">${money(i.paid, s.currency)}</td><td class="r">${money(i.balance, s.currency)}</td><td>${i.status}</td></tr>`).join("")}</tbody></table>` : ""}
      <table><thead><tr><th>Fecha</th><th>Concepto</th><th>Medio</th><th class="r">Importe</th></tr></thead><tbody>${s.summary.movements.map(mv => `<tr><td>${L.date(mv.date)}</td><td>${x(mv.concept)}</td><td>${x(mv.method || "")}</td><td class="r">${mv.type === "egreso" ? "− " : ""}${money(mv.amount, mv.currency)}</td></tr>`).join("")}</tbody></table>`).join("")}`);
  }
  L.printStatement = printStatement;

  // ---------- Reservas y ventas ----------
  L.views.operaciones = async r => {
    const tab = r.q.tab || "ventas";
    let content;
    if (tab === "reservas") {
      const d = await L.get("/api/reservations" + L.qs({ status: r.q.status }));
      content = `<div class="chips">${[["", "Todas"], ["activa", "Activas"], ["vencida", "Vencidas"], ["aplicada", "Aplicadas a venta"], ["cancelada", "Canceladas"]].map(([k, l]) => `<button class="chip ${(r.q.status || "") === k ? "on" : ""}" data-st="${k}">${l}</button>`).join("")}</div>
        ${L.table(d.rows, [{ l: "Fecha", f: x2 => date(x2.date) }, { l: "Unidad", f: x2 => `<a href="#/vehiculo/${x2.vehicle_id}">${x(x2.vehicle_code)}</a> ${x(x2.vehicle_title)}` }, { l: "Cliente", f: x2 => `<a href="#/cliente/${x2.customer_id}">${x(x2.customer_name)}</a>${L.demo(x2)}` }, { l: "Vendedor", f: x2 => x(x2.seller_name || "") },
          { l: "Seña", cls: "r", f: x2 => money(x2.deposit_amount, x2.currency) }, { l: "Vence", f: x2 => `<span class="${x2.status === "activa" && x2.expires_at <= L.today(2) ? "warn-t" : ""}">${date(x2.expires_at)}</span>` },
          { l: "Estado", f: x2 => L.badge(x2.status, { activa: "purple", vencida: "red", cancelada: "gray", aplicada: "green" }[x2.status]) + (x2.deposit_outcome && x2.status === "cancelada" ? `<br><small>Seña ${x(x2.deposit_outcome)}</small>` : "") },
          { l: "", f: x2 => ["activa", "vencida"].includes(x2.status) ? `${x2.customer_phone ? `<a class="link small" target="_blank" rel="noopener" href="${x(waUrl(x2.customer_phone, L.tpl("reserva", { nombre: L.first(x2.customer_name), vehiculo: x2.vehicle_title, detalle: date(x2.expires_at) })))}">Avisar</a> ` : ""}${L.can("deals.write") ? `<button class="btn small" data-sell="${x2.vehicle_id}">Vender</button> <button class="link small" data-extend="${x2.id}">Prorrogar</button>` : ""} ${L.can("deals.cancel") ? `<button class="link danger small" data-cancel-res="${x2.id}">Cancelar</button>` : ""}` : (x2.sale_id ? `<a href="#/venta/${x2.sale_id}">Ver venta</a>` : "") + (x2.deposit_amount > 0 ? ` <button class="link small" data-dep="${x2.id}">Comprobante</button>` : "") }], { empty: "Sin reservas." })}`;
      L._res = d.rows;
    } else {
      const d = await L.get("/api/sales" + L.qs({ status: r.q.status, from: r.q.from, to: r.q.to, transfer: r.q.transfer }));
      content = `<div class="chips">${[["", "Todas"], ["confirmada", "Pendientes de entrega"], ["entregada", "Entregadas"], ["anulada", "Anuladas"]].map(([k, l]) => `<button class="chip ${(r.q.status || "") === k && !r.q.transfer ? "on" : ""}" data-st="${k}">${l}</button>`).join("")}
        <a class="chip ${r.q.transfer ? "on" : ""}" href="#/operaciones?tab=ventas&transfer=1">Transferencia sin terminar</a>
        ${r.q.from ? `<span class="chip on">Del ${date(r.q.from)} al ${date(r.q.to)} <button class="link" data-clear-dates>✕</button></span>` : ""}</div>
        ${L.table(d.rows, [{ l: "Operación", f: s => `<strong>${x(s.number)}</strong>${L.demo(s)}` }, { l: "Fecha", f: s => date(s.date) }, { l: "Unidad", f: s => `${x(s.vehicle_code)} ${x(s.vehicle_title)}` }, { l: "Comprador", f: s => x(s.customer_name) }, { l: "Vendedor", f: s => x(s.seller_name || "") },
          { l: "Precio", cls: "r", f: s => money(s.final_price, s.currency) }, { l: "Cobrado", cls: "r", f: s => money(s.collected, s.currency) }, { l: "Saldo", cls: "r", f: s => `<b class="${s.balance > 0.009 ? "neg" : ""}">${money(s.balance, s.currency)}</b>${s.overdue ? `<br><small class="neg">${s.overdue} cuota(s) vencida(s)</small>` : ""}` },
          ...(L.can("reports.financial") ? [{ l: "Ganancia", cls: "r", f: s => s.realized_margin === null ? "—" : `<span class="${s.realized_margin < 0 ? "neg" : ""}">${money(s.realized_margin, s.currency)}</span>` }] : []),
          { l: "Estado", f: s => L.badge(s.status, { confirmada: "blue", entregada: "green", anulada: "gray" }[s.status]) + (s.tr_total && s.status !== "anulada" ? `<br><small class="${s.tr_done < s.tr_total ? "warn-t" : "ok-t"}">Transferencia ${s.tr_done}/${s.tr_total}</small>` : "") }], { onRow: s => "#/venta/" + s.id, empty: "Sin ventas." })}`;
    }
    return `<div class="page wide"><div class="page-head"><h1>Reservas y ventas</h1><div class="actions">${L.can("deals.write") ? `<button class="btn ghost" data-new-res>+ Reserva</button><button class="btn" data-new-sale>+ Venta</button>` : ""}</div></div>
      <nav class="tabs"><a href="#/operaciones?tab=ventas" class="${tab === "ventas" ? "on" : ""}">Ventas</a><a href="#/operaciones?tab=reservas" class="${tab === "reservas" ? "on" : ""}">Reservas</a></nav>${content}</div>`;
  };
  L.views.operaciones.after = m => {
    $$("[data-st]", m).forEach(b => b.addEventListener("click", () => L.setQuery({ status: b.dataset.st, transfer: "" })));
    $("[data-clear-dates]", m)?.addEventListener("click", () => L.setQuery({ from: "", to: "" }));
    $("[data-new-res]", m)?.addEventListener("click", () => L.actions.newReservation());
    $("[data-new-sale]", m)?.addEventListener("click", () => L.actions.newSale());
    $$("[data-sell]", m).forEach(b => b.addEventListener("click", async () => { const v = await L.get("/api/vehicles/" + b.dataset.sell); L.actions.newSale({ vehicle: v }); }));
    $$("[data-dep]", m).forEach(b => b.addEventListener("click", () => printDeposit(L._res.find(z => z.id === Number(b.dataset.dep)))));
    $$("[data-extend]", m).forEach(b => b.addEventListener("click", () => { const res = L._res.find(z => z.id === Number(b.dataset.extend)); L.formModal({ title: "Prorrogar reserva", fields: `${fld("expires_at", "Nuevo vencimiento", res.expires_at, { type: "date", required: true })}${fld("conditions", "Condiciones", res.conditions, { type: "textarea", full: true })}`, submit: async d => { await L.put("/api/reservations/" + res.id, d); L.toast("Reserva prorrogada"); L.render(); } }); }));
    $$("[data-cancel-res]", m).forEach(b => b.addEventListener("click", () => {
      const res = L._res.find(z => z.id === Number(b.dataset.cancelRes));
      L.formModal({ title: "Cancelar reserva", ok: "Cancelar reserva", fields: `<p>${x(res.vehicle_title)} — ${x(res.customer_name)}. La unidad vuelve a su estado anterior.</p>${fld("reason", "Motivo", "", { required: true, full: true })}
        ${res.deposit_amount > 0 ? `${fld("deposit_outcome", `Seña de ${money(res.deposit_amount, res.currency)}`, "", { type: "select", required: true, options: [["devuelta", "Se devuelve al cliente (egreso de caja)"], ["retenida", "Queda retenida por la agencia"]] })}
        <div class="grid2">${fld("method", "Medio de devolución", "", { type: "select", options: L.methodOptions() })}${fld("account_id", "Caja de egreso", "", { type: "select", options: L.accountOptions(res.currency) })}</div>` : ""}`,
        submit: async d => { if (d.deposit_outcome === "devuelta" && !d.account_id) throw new Error("Indicá la caja de la devolución"); await L.post(`/api/reservations/${res.id}/cancel`, d); L.toast("Reserva cancelada"); L.render(); } });
    }));
  };

  L.views.venta = async r => {
    const s = await L.get("/api/sales/" + r.id); L._s = s;
    const sm = s.summary; const e = sm.economics; const p = sm.plan;
    const canPay = L.can("installments.write") && s.status !== "anulada";
    return `<div class="page"><a class="back" href="#/operaciones">← Ventas</a>
      <div class="page-head"><div><h1>Venta ${x(s.number)}${L.demo(s)}</h1><p class="muted">${date(s.date)} · ${x(s.vehicle.code)} ${x(s.vehicle.title)} ${s.vehicle.year || ""} · <a href="#/cliente/${s.customer.id}">${x(s.customer.name)}</a> · vendedor ${x(s.seller_name || "")}</p>
        <p>${L.badge(s.status, { confirmada: "blue", entregada: "green", anulada: "gray" }[s.status])} ${s.status === "anulada" ? `<span class="muted">Motivo: ${x(s.cancel_reason)}</span>` : ""}</p></div>
        <div class="actions">${canPay && sm.balance > 0.009 ? `<button class="btn" data-pay>Registrar cobro</button>` : ""}${canPay && !p && sm.balance > 0.009 ? `<button class="btn ghost" data-plan>Crear plan de cuotas</button>` : ""}
          ${L.can("deals.write") && s.status === "confirmada" ? `<button class="btn ghost" data-deliver>Registrar entrega</button>` : ""}
          <button class="btn ghost" data-print-sale>Imprimir</button>${L.can("deals.cancel") && s.status !== "anulada" ? `<button class="btn ghost danger" data-cancel>Anular venta</button>` : ""}</div></div>
      <div class="cols3">
        <div class="card"><h3>Cuenta de la operación</h3><table class="mini"><tbody>
          <tr><td>Precio de lista</td><td class="r">${money(s.list_price, s.currency)}</td></tr><tr><td>Descuento</td><td class="r">${money(s.discount, s.currency)}</td></tr>
          <tr><td><b>Precio final (venta acordada)</b></td><td class="r"><b>${money(s.final_price, s.currency)}</b></td></tr>${sm.interest ? `<tr><td>Financiación (interés)</td><td class="r">${money(sm.interest, s.currency)}</td></tr>` : ""}
          ${sm.trade_in ? `<tr><td>Usado en parte de pago</td><td class="r">− ${money(sm.trade_in, s.currency)}</td></tr>` : ""}<tr><td>Dinero cobrado</td><td class="r">− ${money(sm.collected, s.currency)}</td></tr>${sm.refunded ? `<tr><td>Devuelto</td><td class="r">+ ${money(sm.refunded, s.currency)}</td></tr>` : ""}
          <tr class="tot"><td>Saldo por cobrar</td><td class="r ${sm.balance > 0.009 ? "neg" : "ok-t"}">${money(sm.balance, s.currency)}</td></tr></tbody></table>
          ${sm.other_currency_payments ? `<p class="alert warn small">Hay cobros en otra moneda que no se descuentan del saldo.</p>` : ""}</div>
        ${e ? `<div class="card"><h3>Rentabilidad (resultado de gestión)</h3><table class="mini"><tbody><tr><td>Ingreso por venta</td><td class="r">${money(e.revenue, s.currency)}</td></tr>
          <tr><td>${s.vehicle.origin === "consignacion" ? "Costo propio (consignación)" : "Costo de adquisición"}</td><td class="r">− ${money(e.acquisition, s.currency)}</td></tr><tr><td>Preparación</td><td class="r">− ${money(e.preparation_costs, s.currency)}</td></tr>
          <tr><td>Costos de la operación (comisión, gestoría${s.vehicle.origin === "consignacion" ? ", liquidación" : ""})</td><td class="r">− ${money(e.operation_costs, s.currency)}</td></tr>
          <tr class="tot"><td>Ganancia</td><td class="r ${e.realized_margin < 0 ? "neg" : ""}">${money(e.realized_margin, s.currency)} ${e.realized_margin_pct !== null ? `(${e.realized_margin_pct}%)` : ""}</td></tr></tbody></table>
          <p class="muted small">No es contabilidad oficial ni incluye impuestos.</p></div>` : ""}
        <div class="card"><h3>Datos</h3><dl class="kv one"><div><dt>Comprador</dt><dd>${x(s.customer.name)} ${x(s.customer.doc_number || "")}</dd></div><div><dt>Unidad</dt><dd>${x(s.vehicle.title)} · ${x(s.vehicle.plate || "")}</dd></div>
          ${s.reservation ? `<div><dt>Reserva aplicada</dt><dd>#${s.reservation.id} · seña ${money(s.reservation.deposit_amount, s.reservation.currency)}</dd></div>` : ""}
          ${s.trade_in_vehicle ? `<div><dt>Usado recibido</dt><dd><a href="#/vehiculo/${s.trade_in_vehicle.id}">${x(s.trade_in_vehicle.code)} ${x(s.trade_in_vehicle.brand)} ${x(s.trade_in_vehicle.model)}</a></dd></div>` : ""}
          <div><dt>Entrega prevista</dt><dd>${L.dt(s.delivery_planned_at)}</dd></div><div><dt>Entregada</dt><dd>${L.dt(s.delivered_at)}</dd></div><div><dt>Garantía</dt><dd>${s.warranty_until ? "hasta " + date(s.warranty_until) : "—"} ${x(s.warranty_notes || "")}</dd></div>
          <div><dt>Condiciones de pago</dt><dd class="pre">${x(s.payment_terms || "—")}</dd></div></dl>${L.can("deals.write") && s.status !== "anulada" ? `<button class="btn small ghost" data-edit-sale>Editar datos</button>` : ""}</div>
      </div>
      ${p ? `<div class="card"><div class="card-head"><h3>Plan de cuotas</h3><div class="actions">${(() => { const due = p.installments.filter(i => i.balance > 0.009 && (i.status === "vencida" || i.due_date <= L.today(L.meta.settings.commercial.installment_alert_days))); if (!due.length || !s.customer.phone) return ""; const tot = due.reduce((a, i) => a + i.balance, 0); const det = due.map(i => `cuota ${i.number}/${p.count} (${money(i.balance, s.currency)}, ${i.status === "vencida" ? "venció" : "vence"} el ${date(i.due_date)})`).join("; "); return `<a class="btn small wa" target="_blank" rel="noopener" data-remind="${s.customer.id}" data-remind-det="${x(det)}" href="${x(L.waUrl(s.customer.phone, L.tpl("recordatorio_cuota", { nombre: L.first(s.customer.name), detalle: det, total: money(tot, s.currency) })))}">Recordar por WhatsApp (${due.length})</a>`; })()}${canPay ? `<button class="link danger small" data-cancel-plan>Anular plan</button>` : ""}</div></div><p class="muted small">Financiado ${money(p.principal, s.currency)}${p.interest_total ? ` + interés ${money(p.interest_total, s.currency)}` : ""} en ${p.count} cuotas · cada ${p.frequency_months} mes(es)${p.late_fee_pct_monthly ? ` · recargo por mora configurado ${p.late_fee_pct_monthly}% mensual (sugerido, no se cobra automáticamente)` : ""}${p.terms ? " · " + x(p.terms) : ""}</p>
        ${L.table(p.installments, [{ l: "Cuota", f: i => `${i.number}/${p.count}` }, { l: "Vence", f: i => date(i.due_date) }, { l: "Importe", cls: "r", f: i => money(i.amount, s.currency) }, { l: "Pagado", cls: "r", f: i => money(i.paid, s.currency) }, { l: "Saldo", cls: "r", f: i => money(i.balance, s.currency) },
          { l: "Estado", f: i => L.badge({ pagada: "Pagada", parcial: "Parcial", pendiente: "Pendiente", vencida: `Vencida (${i.days_overdue} d)` }[i.status], { pagada: "green", parcial: "amber", pendiente: "gray", vencida: "red" }[i.status]) + (i.suggested_late_fee ? `<br><small>Recargo sugerido ${money(i.suggested_late_fee, s.currency)}</small>` : "") },
          { l: "", f: i => canPay && i.balance > 0.009 ? `<button class="btn small" data-pay-inst="${i.id}">Cobrar</button>` : "" }])}</div>` : ""}
      <div class="card"><h3>Cobros y movimientos vinculados</h3>${L.table(sm.movements, [{ l: "Fecha", f: mv => date(mv.date) }, { l: "Tipo", f: mv => L.badge(mv.category, mv.type === "ingreso" ? "green" : "red") }, { l: "Concepto", k: "concept" }, { l: "Medio", f: mv => x(mv.method || "") }, { l: "Importe", cls: "r", f: mv => (mv.type === "egreso" ? "− " : "") + money(mv.amount, mv.currency) }, { l: "", f: mv => mv.type === "ingreso" ? `<button class="link small" data-receipt="${mv.id}">Recibo</button>` : "" }], { empty: "Sin cobros registrados." })}</div>
      ${s.status !== "anulada" ? transferCard(s) : ""}
      ${s.status === "entregada" ? `<div class="card"><div class="card-head"><h3>Satisfacción del cliente</h3>${!s.survey?.answered_at && L.can("deals.write") && s.customer.phone ? `<button class="btn small wa" data-survey>${s.survey ? "Reenviar encuesta" : "Enviar encuesta por WhatsApp"}</button>` : ""}</div>
        ${s.survey?.answered_at ? `<p><b class="${s.survey.score >= 9 ? "ok-t" : s.survey.score <= 6 ? "neg" : "warn-t"}" style="font-size:1.4rem">${s.survey.score}/10</b> · respondida el ${L.dt(s.survey.answered_at)}</p>${s.survey.comment ? `<p class="pre">“${x(s.survey.comment)}”</p>` : ""}` : s.survey ? `<p class="muted small">Enlace enviado el ${L.dt(s.survey.created_at)}, todavía sin respuesta (vence el ${date(s.survey.expires_at.slice(0, 10))}).</p>` : `<p class="muted small">Una pregunta de 0 a 10 sin necesidad de cuenta. Las respuestas de 6 o menos crean una tarea para contactar al cliente.</p>`}</div>` : ""}
      <div class="cols2"><div class="card"><h3>Checklist de entrega</h3>${L.tasksTable(s.tasks)}</div>
        ${L.can("files.private") ? L.docsBlock("sale", s.id, s.documents, { title: "Documentos de la operación", categories: ["Boleto de compraventa", "Formulario 08", "Recibo firmado", "Constancia de entrega", "Pagaré", "Otro"] }) : ""}</div>
      ${s.expenses?.length ? `<div class="card"><h3>Costos y cuentas por pagar de la operación</h3>${L.table(s.expenses, [{ l: "Concepto", f: ex => x(ex.category) + " — " + x(ex.description || "") }, { l: "Importe", cls: "r", f: ex => money(ex.amount, ex.currency) }, { l: "Estado", f: ex => L.badge(ex.status) }, { l: "", f: ex => L.can("cash.write") && ex.status !== "pagado" ? `<button class="btn small" data-pay-exp="${ex.id}">Pagar</button>` : "" }])}</div>` : ""}
      <div class="card"><h3>Historial</h3><ul class="timeline">${s.history.map(h => `<li><small class="muted">${L.dt(h.at)} · ${x(h.user_name || "")}</small><br>${x(h.summary)}</li>`).join("")}</ul></div></div>`;
  };
  L.views.venta.after = m => {
    const s = L._s; const sm = s.summary;
    const saleLite = { ...s, balance: sm.balance };
    $("[data-pay]", m)?.addEventListener("click", () => L.actions.salePayment(saleLite));
    $$("[data-pay-inst]", m).forEach(b => b.addEventListener("click", () => L.actions.salePayment(saleLite, sm.plan.installments.find(i => i.id === Number(b.dataset.payInst)))));
    $("[data-plan]", m)?.addEventListener("click", () => L.formModal({ title: "Plan de cuotas", ok: "Crear plan", fields: `<p>Saldo adeudado: <b>${money(sm.balance, s.currency)}</b></p>
      <div class="grid3">${fld("principal", "Saldo a financiar", sm.balance, { type: "number", min: 1, required: true })}${fld("count", "Cantidad de cuotas", 6, { type: "number", step: 1, min: 1, required: true })}
      ${fld("first_due", "Primer vencimiento", L.today(30), { type: "date", required: true })}${fld("frequency_months", "Frecuencia (meses)", 1, { type: "number", step: 1, min: 1 })}
      ${fld("installment_amount", "Importe de cada cuota (opcional)", "", { type: "number", min: 0, hint: "Si lo indicás, la diferencia con el saldo se registra como interés" })}
      ${fld("interest_total", "o interés total", "", { type: "number", min: 0 })}${fld("late_fee_pct_monthly", "Recargo por mora % mensual", L.meta.settings.commercial.late_fee_pct_monthly, { type: "number", min: 0, hint: "Lo define la agencia. 0 = sin recargo" })}</div>
      ${fld("terms", "Condiciones", "", { type: "textarea", full: true, rows: 2 })}<p class="muted small">El sistema no aplica tasas propias: el interés y los recargos son los que vos cargues.</p>`,
      submit: async d => { await L.post(`/api/sales/${s.id}/plan`, d); L.toast("Plan creado"); L.render(); } }));
    $("[data-cancel-plan]", m)?.addEventListener("click", async () => { const reason = await L.confirm("¿Anular el plan de cuotas? Solo es posible si no tiene cuotas cobradas.", { danger: true, input: "Motivo" }); if (reason) L.post(`/api/sales/${s.id}/plan/cancel`, { reason }).then(() => { L.toast("Plan anulado"); L.render(); }, L.fail); });
    $("[data-deliver]", m)?.addEventListener("click", () => L.formModal({ title: "Registrar entrega", ok: "Confirmar entrega", fields: `${sm.balance > 0.009 ? `<p class="alert warn">Queda saldo de ${money(sm.balance, s.currency)}${sm.plan ? " (con plan de cuotas)" : " sin plan de cuotas"}.</p>` : ""}${fld("delivered_at", "Fecha y hora de entrega", new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 16), { type: "datetime-local", required: true })}${fld("notes", "Observaciones", "", { full: true })}
      ${(s.tasks || []).some(t => t.type === "entrega" && ["pendiente", "en_curso"].includes(t.status)) ? `<fieldset class="ck-deliver"><legend>Checklist de entrega</legend><p class="muted small">Destildá lo que todavía no se hizo: quedará como tarea pendiente.</p>${s.tasks.filter(t => t.type === "entrega" && ["pendiente", "en_curso"].includes(t.status)).map(t => `<label class="chk"><input type="checkbox" data-done-task="${t.id}" checked> ${x(t.title.replace(/ — V\d+-\d+$/, ""))}</label>`).join("")}</fieldset>` : ""}`,
      submit: async (d, f) => { d.done_task_ids = $$("[data-done-task]", f).filter(c => c.checked).map(c => Number(c.dataset.doneTask)); await L.post(`/api/sales/${s.id}/deliver`, d); L.toast("Entrega registrada"); L.render(); if (await L.confirm("¿Imprimir la constancia de entrega?", { ok: "Imprimir" })) printDelivery(await L.get("/api/sales/" + s.id)); } }));
    $("[data-cancel]", m)?.addEventListener("click", async () => {
      const reason = await L.confirm(`Se anulará la venta ${x(s.number)}. La unidad vuelve a "Listo para publicar". Los cobros ya registrados quedan en caja; si corresponde devolverlos registrá el egreso.`, { danger: true, ok: "Anular venta", input: "Motivo de la anulación" });
      if (!reason) return;
      try { const r = await L.post(`/api/sales/${s.id}/cancel`, { reason }); L.toast("Venta anulada"); if (r.warnings?.length) await L.modal({ title: "Revisá", body: `<ul>${r.warnings.map(w => `<li>${x(w)}</li>`).join("")}</ul>` }); L.render(); } catch (e) { L.fail(e); }
    });
    $("[data-edit-sale]", m)?.addEventListener("click", () => L.formModal({ title: "Editar datos de la venta", fields: `<div class="grid2">${fld("delivery_planned_at", "Entrega prevista", (s.delivery_planned_at || "").slice(0, 16), { type: "datetime-local" })}${fld("warranty_until", "Garantía hasta", s.warranty_until, { type: "date" })}</div>${fld("warranty_notes", "Garantía / posventa", s.warranty_notes, { full: true })}${fld("payment_terms", "Condiciones de pago", s.payment_terms, { type: "textarea", full: true })}${fld("notes", "Notas", s.notes, { type: "textarea", full: true })}`,
      submit: async d => { await L.put("/api/sales/" + s.id, d); L.toast("Guardado"); L.render(); } }));
    bindTransfer(m, s); L.bindReminders(m);
    $("[data-survey]", m)?.addEventListener("click", async () => {
      const w = window.open("", "_blank");
      try { const r = await L.post(`/api/sales/${s.id}/survey`); const url = L.waUrl(s.customer.phone, L.tpl("encuesta", { nombre: L.first(s.customer.name), link: location.origin + r.path }));
        if (w) w.location = url; else location.href = url; L.toast("Encuesta generada"); L.render(); }
      catch (e) { if (w) w.close(); L.fail(e); }
    });
    $("[data-print-sale]", m)?.addEventListener("click", () => L.modal({ title: "Imprimir", body: `<div class="quick"><button class="qbtn" data-p="resumen">📄<span>Resumen de la operación</span></button><button class="qbtn" data-p="cuenta">📊<span>Estado de cuenta</span></button><button class="qbtn" data-p="entrega">🔑<span>Constancia de entrega</span></button><button class="qbtn" data-p="boleto">✍️<span>Boleto de compraventa</span></button></div>${L.meta.settings.commercial.sale_contract_clauses ? "" : `<p class="muted small">El boleto se imprime sin cláusulas hasta que las cargues en Configuración → Parámetros.</p>`}`,
      onOpen: (mo, close) => mo.addEventListener("click", ev => { const b = ev.target.closest("[data-p]"); if (!b) return; close(); ({ resumen: () => printSale(s), cuenta: () => printStatement({ ...s.customer, sales: [s] }), entrega: () => printDelivery(s), boleto: () => printContract(s) })[b.dataset.p](); }) }));
    $$("[data-receipt]", m).forEach(b => b.addEventListener("click", () => printReceipt(Number(b.dataset.receipt))));
    $$("[data-pay-exp]", m).forEach(b => b.addEventListener("click", () => L.actions.payExpense(s.expenses.find(ex => ex.id === Number(b.dataset.payExp)))));
    L.bindTaskRows(m); L.bindDocs(m);
  };
  function printDeposit(r) {
    L.print("Comprobante de seña " + r.id, `<h2>Comprobante de seña — Reserva N° ${String(r.id).padStart(5, "0")}</h2>
      <p>Fecha: ${date(r.date)}</p>
      <p>Recibimos de <b>${x(r.customer_name)}</b> la suma de <b>${money(r.deposit_amount, r.currency, true)}</b> en concepto de seña por la unidad <b>${x(r.vehicle_title)}</b> (código ${x(r.vehicle_code)}).</p>
      <table><tbody><tr><th>Precio acordado</th><td>${r.agreed_price ? money(r.agreed_price, r.currency) : "—"}</td></tr><tr><th>Vencimiento de la reserva</th><td>${date(r.expires_at)}</td></tr>
      <tr><th>Vendedor</th><td>${x(r.seller_name || "")}</td></tr><tr><th>Condiciones</th><td>${x(r.conditions || "—")}</td></tr></tbody></table>
      <p class="muted">La seña se aplica al precio de la unidad al concretarse la operación. Las condiciones de devolución son las indicadas arriba.</p>
      <div class="sig"><div>Firma del cliente</div><div>Recibí conforme — ${x(L.meta.settings.business.name)}</div></div>`);
  }
  function printSale(s) {
    const sm = s.summary;
    L.print("Venta " + s.number, `<h2>Resumen de operación ${x(s.number)} — ${date(s.date)}</h2>
      <table><tbody><tr><th>Comprador</th><td>${x(s.customer.name)} ${x([s.customer.doc_type, s.customer.doc_number].filter(Boolean).join(" "))}<br>${x(s.customer.phone || "")} ${x(s.customer.address || "")}</td></tr>
      <tr><th>Unidad</th><td>${x(s.vehicle.title)} ${s.vehicle.year || ""} · Dominio ${x(s.vehicle.plate || "—")} · VIN ${x(s.vehicle.vin || "—")} · Motor ${x(s.vehicle.engine_number || "—")} · ${s.vehicle.km !== null ? L.num(s.vehicle.km) + " km" : ""}</td></tr>
      <tr><th>Precio final</th><td>${money(s.final_price, s.currency)}</td></tr>${sm.trade_in ? `<tr><th>Usado en parte de pago</th><td>${s.trade_in_vehicle ? x(s.trade_in_vehicle.brand + " " + s.trade_in_vehicle.model + " " + (s.trade_in_vehicle.year || "") + " " + (s.trade_in_vehicle.plate || "")) : ""} — ${money(sm.trade_in, s.currency)}</td></tr>` : ""}
      <tr><th>Cobrado</th><td>${money(sm.collected, s.currency)}</td></tr><tr><th>Saldo</th><td><b>${money(sm.balance, s.currency)}</b></td></tr>
      <tr><th>Condiciones</th><td>${x(s.payment_terms || "—")}</td></tr>${s.warranty_until || s.warranty_notes ? `<tr><th>Garantía</th><td>${s.warranty_until ? "Hasta " + date(s.warranty_until) + ". " : ""}${x(s.warranty_notes || "")}</td></tr>` : ""}</tbody></table>
      <div class="sig"><div>Comprador</div><div>${x(L.meta.settings.business.name)}</div></div>`);
  }
  // Boleto de compraventa: datos de la operación + cláusulas que carga la agencia (el sistema no redacta texto legal).
  function printContract(s) {
    const b = L.meta.settings.business; const sm = s.summary; const c = s.customer; const v = s.vehicle; const cur = s.currency;
    const clauses = String(L.meta.settings.commercial.sale_contract_clauses || "").split("\n").map(z => z.trim()).filter(Boolean);
    const pay = [["Precio total", money(s.final_price, cur)]];
    if (sm.trade_in) pay.push(["Usado recibido en parte de pago", `${money(sm.trade_in, cur)}${s.trade_in_vehicle ? ` — ${x(s.trade_in_vehicle.brand + " " + s.trade_in_vehicle.model + " " + (s.trade_in_vehicle.year || ""))}, dominio ${x(s.trade_in_vehicle.plate || "—")}` : ""}`]);
    for (const mv of sm.movements.filter(z => z.type === "ingreso" && z.date <= s.date)) pay.push([`Pago ${date(mv.date)}`, `${money(mv.amount, mv.currency)}${mv.method ? " · " + x(mv.method) : ""}`]);
    if (sm.plan) pay.push(["Saldo financiado", `${sm.plan.count} cuotas — ${sm.plan.installments.map(i => `${i.number}) ${date(i.due_date)} ${money(i.amount, cur)}`).join("; ")}`]);
    else if (sm.balance > 0.009) pay.push(["Saldo pendiente", money(sm.balance, cur)]);
    L.print("Boleto " + s.number, `<h2>Boleto de compraventa — ${x(s.number)}</h2>
      <p>En ${x(b.city || "__________")}, a los ${date(s.date)}, entre <b>${x(b.name)}</b>${b.address ? `, con domicilio en ${x(b.address)}` : ""} (en adelante "el vendedor"), y <b>${x(c.name)}</b>, ${x([c.doc_type || "DNI", c.doc_number || "__________"].join(" "))}, con domicilio en ${x([c.address, c.city].filter(Boolean).join(", ") || "__________________________")} (en adelante "el comprador"), se celebra el presente boleto sobre la siguiente unidad:</p>
      <table><tbody><tr><th>Marca / modelo / versión</th><td>${x(v.title)} ${v.year || ""}</td></tr><tr><th>Dominio</th><td>${x(v.plate || "—")}</td></tr><tr><th>N° de chasis (VIN)</th><td>${x(v.vin || "—")}</td></tr><tr><th>N° de motor</th><td>${x(v.engine_number || "—")}</td></tr><tr><th>Kilometraje declarado</th><td>${v.km !== null && v.km !== undefined ? L.num(v.km) + " km" : "—"}</td></tr></tbody></table>
      <h2>Precio y forma de pago</h2><table><tbody>${pay.map(([k, val]) => `<tr><th>${k}</th><td>${val}</td></tr>`).join("")}</tbody></table>
      ${s.payment_terms ? `<p><b>Condiciones acordadas:</b> ${x(s.payment_terms)}</p>` : ""}${s.warranty_until || s.warranty_notes ? `<p><b>Garantía:</b> ${s.warranty_until ? "hasta el " + date(s.warranty_until) + ". " : ""}${x(s.warranty_notes || "")}</p>` : ""}
      ${clauses.length ? `<h2>Cláusulas</h2><ol>${clauses.map(z => `<li>${x(z)}</li>`).join("")}</ol>` : ""}
      <div class="sig"><div>El comprador<br>${x(c.name)}</div><div>El vendedor<br>${x(b.name)}</div></div>`, { note: `Operación ${s.number} · impreso el ${new Date().toLocaleDateString("es-AR")}` });
  }
  function printDelivery(s) {
    L.print("Constancia de entrega " + s.number, `<h2>Constancia de entrega de unidad</h2>
      <p>En la fecha ${L.dt(s.delivered_at || new Date().toISOString())}, ${x(L.meta.settings.business.name)} entrega a <b>${x(s.customer.name)}</b> ${x([s.customer.doc_type, s.customer.doc_number].filter(Boolean).join(" "))} la siguiente unidad, correspondiente a la operación ${x(s.number)}:</p>
      <table><tbody><tr><th>Unidad</th><td>${x(s.vehicle.title)} ${s.vehicle.year || ""}</td></tr><tr><th>Dominio</th><td>${x(s.vehicle.plate || "—")}</td></tr><tr><th>VIN / chasis</th><td>${x(s.vehicle.vin || "—")}</td></tr><tr><th>N° de motor</th><td>${x(s.vehicle.engine_number || "—")}</td></tr><tr><th>Kilometraje</th><td>${s.vehicle.km !== null ? L.num(s.vehicle.km) : "—"}</td></tr></tbody></table>
      <h2>Checklist de entrega</h2><table><tbody>${s.tasks.map(t => `<tr><td>${t.status === "hecha" ? "☑" : "☐"} ${x(t.title.replace(/ — V\d+-\d+$/, ""))}</td></tr>`).join("")}</tbody></table>
      <p>El comprador declara recibir la unidad en el estado en que se encuentra, habiéndola revisado.</p><div class="sig"><div>Firma y aclaración del comprador</div><div>Por ${x(L.meta.settings.business.name)}</div></div>`);
  }
  const TR_ST = { pendiente: ["Pendiente", "gray"], en_tramite: ["En trámite", "amber"], listo: ["Listo", "green"], no_aplica: ["No aplica", "gray"] };
  function transferCard(s) {
    const st = s.transfer_steps || []; const can = L.can("deals.write");
    if (!st.length) return `<div class="card"><div class="card-head"><h3>Trámite de transferencia</h3>${can ? `<button class="btn small ghost" data-tr-start>Iniciar checklist</button>` : ""}</div><p class="muted small">Seguimiento interno de los pasos de la transferencia (se configuran en Configuración → Listas).</p></div>`;
    const done = st.filter(t => ["listo", "no_aplica"].includes(t.status)).length;
    return `<div class="card"><div class="card-head"><h3>Trámite de transferencia</h3><span class="${done < st.length ? "warn-t" : "ok-t"}"><b>${done}/${st.length}</b> ${done < st.length ? "pasos listos" : "completo"}</span></div>
      <div class="progress"><i style="width:${Math.round(done / st.length * 100)}%"></i></div>
      <p class="muted small">Registro interno de la agencia. Los informes y certificados los emiten los organismos correspondientes: adjuntalos en Documentos.</p>
      ${L.table(st, [{ l: "Paso", f: t => `${x(t.title)}${t.notes ? `<br><small class="muted">${x(t.notes)}</small>` : ""}` },
        { l: "Estado", f: t => can ? `<select data-tr-st="${t.id}" aria-label="Estado de ${x(t.title)}">${Object.entries(TR_ST).map(([k, [l]]) => `<option value="${k}" ${t.status === k ? "selected" : ""}>${l}</option>`).join("")}</select>` : L.badge(TR_ST[t.status][0], TR_ST[t.status][1]) },
        { l: "Vence / turno", f: t => t.due_date ? `<span class="${t.due_date < L.today() && !["listo", "no_aplica"].includes(t.status) ? "neg" : ""}">${date(t.due_date)}</span>` : "—" },
        { l: "Resuelto", f: t => t.done_at ? `<small>${L.dt(t.done_at)}${t.updated_by_name ? "<br>" + x(t.updated_by_name) : ""}</small>` : "—" },
        { l: "", f: t => can ? `<button class="link small" data-tr-edit="${t.id}">Nota / fecha</button>` : "" }])}</div>`;
  }
  function bindTransfer(m, s) {
    $("[data-tr-start]", m)?.addEventListener("click", () => L.post(`/api/sales/${s.id}/transfer/start`).then(() => { L.toast("Checklist iniciado"); L.render(); }, L.fail));
    $$("[data-tr-st]", m).forEach(sel => sel.addEventListener("change", () => L.put(`/api/transfer-steps/${sel.dataset.trSt}`, { status: sel.value }).then(() => { L.toast("Paso actualizado"); L.render(); }, e => { L.fail(e); L.render(); })));
    $$("[data-tr-edit]", m).forEach(b => b.addEventListener("click", () => {
      const t = s.transfer_steps.find(z => z.id === Number(b.dataset.trEdit));
      L.formModal({ title: t.title, fields: `<div class="grid2">${fld("due_date", "Vencimiento o turno", t.due_date, { type: "date" })}${fld("status", "Estado", t.status, { type: "select", empty: false, options: Object.entries(TR_ST).map(([k, [l]]) => [k, l]) })}</div>${fld("notes", "Nota", t.notes, { full: true, ph: "Ej: turno en el registro, número de trámite" })}`,
        submit: async d => { await L.put(`/api/transfer-steps/${t.id}`, d); L.toast("Paso actualizado"); L.render(); } });
    }));
  }

  // ---------- Cuenta corriente del proveedor ----------
  L.views.proveedor = async r => {
    const p = await L.get("/api/providers/" + r.id); L._prov = p;
    const tot = Object.entries(p.totals);
    return `<div class="page wide"><div class="page-head"><div><a class="back" href="#/caja?tab=proveedores">← Proveedores</a><h1>${x(p.name)}</h1><p class="muted">${x([p.category, p.cuit && "CUIT " + p.cuit, p.phone, p.email].filter(Boolean).join(" · "))}</p></div>
      <div class="actions"><a class="btn ghost" href="/api/providers/${p.id}?format=csv">Exportar CSV</a><button class="btn ghost" data-prov-print>Imprimir</button>${p.phone ? `<a class="btn wa" target="_blank" rel="noopener" href="${x(L.waUrl(p.phone, `Hola, te escribo de ${L.meta.settings.business.name}.`))}">WhatsApp</a>` : ""}</div></div>
      <div class="kpis sm">${tot.map(([c, t]) => `<div class="kpi"><span>Gastos ${c}</span><strong>${money(t.debit, c)}</strong></div><div class="kpi"><span>Pagado ${c}</span><strong>${money(t.credit, c)}</strong></div><div class="kpi"><span>Saldo ${c}</span><strong class="${t.balance > 0.009 ? "neg" : "ok-t"}">${money(t.balance, c)}</strong></div>`).join("") || `<p class="muted">Sin movimientos.</p>`}</div>
      <div class="card"><h3>Cuenta corriente</h3>${L.table(p.lines, [{ l: "Fecha", f: l => date(l.date) }, { l: "Tipo", f: l => L.badge(l.kind === "gasto" ? "Gasto" : "Pago", l.kind === "gasto" ? "amber" : "green") }, { l: "Concepto", f: l => x(l.concept) + (l.due_date && l.kind === "gasto" ? `<br><small class="muted">Vence ${date(l.due_date)}</small>` : "") },
        { l: "Debe", cls: "r", f: l => l.debit ? money(l.debit, l.currency) : "" }, { l: "Haber", cls: "r", f: l => l.credit ? money(l.credit, l.currency) : "" }, { l: "Saldo", cls: "r", f: l => `<b>${money(l.balance, l.currency)}</b>` }], { empty: "Todavía no hay gastos ni pagos con este proveedor." })}</div>
      ${p.notes ? `<div class="card"><h3>Notas</h3><p class="pre">${x(p.notes)}</p></div>` : ""}</div>`;
  };
  L.views.proveedor.after = m => {
    const p = L._prov;
    $("[data-prov-print]", m)?.addEventListener("click", () => L.print("Cuenta " + p.name, `<h2>Cuenta corriente — ${x(p.name)}</h2><p>${x([p.cuit && "CUIT " + p.cuit, p.phone].filter(Boolean).join(" · "))} · al ${L.date(L.today())}</p>
      <table><thead><tr><th>Fecha</th><th>Concepto</th><th class="r">Debe</th><th class="r">Haber</th><th class="r">Saldo</th></tr></thead><tbody>${[...p.lines].reverse().map(l => `<tr><td>${date(l.date)}</td><td>${x(l.concept)}</td><td class="r">${l.debit ? money(l.debit, l.currency) : ""}</td><td class="r">${l.credit ? money(l.credit, l.currency) : ""}</td><td class="r">${money(l.balance, l.currency)}</td></tr>`).join("")}</tbody></table>
      <p>${Object.entries(p.totals).map(([c, t]) => `Saldo ${c}: <b>${money(t.balance, c)}</b>`).join(" · ")}</p>`));
  };

  // ---------- Duplicados de clientes ----------
  async function openDuplicates() {
    let d; try { d = await L.get("/api/customers/duplicates"); } catch (e) { return L.fail(e); }
    const R = { phone: "mismo teléfono", doc: "mismo DNI/CUIT", email: "mismo email" };
    L.modal({ title: `Posibles duplicados (${d.groups.length})`, wide: true, body: d.groups.length ? `<p class="muted small">Elegí qué ficha se conserva. Consultas, operaciones, pagos, documentos y notas del otro pasan a esa ficha; el duplicado queda dado de baja (no se borra) y la fusión queda registrada en Actividad.</p>
      ${d.groups.map((g, gi) => `<div class="card dup" data-g="${gi}"><p><b>${g.reasons.map(r => R[r] || r).join(" · ")}</b></p>${g.customers.map((c, ci) => `<label class="dup-row"><input type="radio" name="keep${gi}" value="${c.id}" ${ci === 0 ? "checked" : ""}> <span><b>${x(c.name)}</b>${L.demo(c)} <small class="muted">#${c.id} · ${x([c.phone, c.email, c.doc_number].filter(Boolean).join(" · "))} · alta ${date(c.created_at)}</small><br><small>${c.sales} venta(s) · ${c.reservations} reserva(s) · ${c.leads} consulta(s)</small></span></label>`).join("")}
        <button class="btn small" data-merge="${gi}">Fusionar en la ficha elegida</button></div>`).join("")}` : `<p>No se encontraron clientes duplicados. 👍</p>`,
      onOpen: (mo, close) => $$("[data-merge]", mo).forEach(b => b.addEventListener("click", async () => {
        const gi = Number(b.dataset.merge); const g = d.groups[gi]; const keep = Number($(`input[name=keep${gi}]:checked`, mo).value);
        const others = g.customers.filter(c => c.id !== keep); const k = g.customers.find(c => c.id === keep);
        if (!await L.confirm(`Se fusionarán ${others.map(c => x(c.name) + " #" + c.id).join(", ")} en <b>${x(k.name)} #${k.id}</b>. Esta acción mueve sus registros y no se deshace con un botón (queda el detalle en Actividad).`, { ok: "Fusionar", danger: true })) return;
        try { for (const o of others) await L.post(`/api/customers/${keep}/merge`, { from_id: o.id }); L.toast("Clientes fusionados"); close(); L.render(); } catch (e) { L.fail(e); }
      })) });
  }

  // Recibo interno reimprimible desde Caja, la venta o el cliente. El saldo es el de la operación a la fecha del cobro.
  async function printReceipt(movId) {
    let d; try { d = await L.post(`/api/movements/${movId}/receipt`); } catch (e) { return L.fail(e); }
    const mv = d.movement, c = d.customer || {};
    const rows = [["Medio de pago", x(mv.method || "—")], ["Cuenta", x(mv.account_name || "—")], ["Referencia", x(mv.reference || "—")]];
    if (d.vehicle) rows.push(["Unidad", `${x(d.vehicle.title)} ${d.vehicle.year || ""} · ${x(d.vehicle.plate || d.vehicle.code || "")}`]);
    if (d.installment) rows.push(["Cuota", `N° ${d.installment.number} · vence ${date(d.installment.due_date)} · ${money(d.installment.amount, mv.currency)}`]);
    if (d.reservation && !d.sale) rows.push(["Reserva", `N° ${String(d.reservation.id).padStart(5, "0")} · vence ${date(d.reservation.expires_at)}${d.reservation.agreed_price ? " · precio acordado " + money(d.reservation.agreed_price, d.reservation.currency) : ""}`]);
    if (d.sale) {
      const sl = d.sale;
      rows.push(["Operación", `${x(sl.number)} del ${date(sl.date)}${sl.status === "anulada" ? " (ANULADA)" : ""}`]);
      rows.push(["Total de la operación", money(sl.total_due, sl.currency) + (sl.interest ? ` <small>(incluye ${money(sl.interest, sl.currency)} de interés)</small>` : "")]);
      if (sl.trade_in) rows.push(["Parte de pago", money(sl.trade_in, sl.currency)]);
      rows.push(["Cobrado a esta fecha", money(sl.collected_to_date, sl.currency)]);
      rows.push(["Saldo luego de este pago", `<b>${money(Math.max(0, sl.balance_at_date), sl.currency)}</b>`]);
      if (Math.abs(sl.balance_now - sl.balance_at_date) > 0.009) rows.push(["Saldo actual", money(Math.max(0, sl.balance_now), sl.currency)]);
      if (!sl.same_currency) rows.push(["Nota", "El pago se recibió en una moneda distinta a la de la operación y no se descuenta automáticamente del saldo."]);
    }
    const num = String(d.receipt.number).padStart(6, "0");
    L.print("Recibo " + num, `<h2>Recibo interno N° ${num} — ${d.receipt.duplicate ? "DUPLICADO" : "ORIGINAL"}</h2><p>Fecha del pago: ${date(mv.date)}${d.receipt.duplicate ? ` · emitido originalmente el ${L.date(d.receipt.issued_at)}` : ""}</p>
      <p>Recibimos de <b>${x(c.name || "—")}</b>${c.doc_number ? ` (${x([c.doc_type, c.doc_number].filter(Boolean).join(" "))})` : ""} la suma de <b>${money(mv.amount, mv.currency, true)}</b> en concepto de: ${x(mv.concept)}.</p>
      <table><tbody>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join("")}</tbody></table>
      <div class="sig"><div>Firma del cliente</div><div>Recibí conforme — ${x(L.meta.settings.business.name)}</div></div>`);
  }
  L.printReceipt = printReceipt;

  // ---------- Cuotas y cobranzas ----------
  L.views.cuotas = async r => {
    const tab = r.q.tab || "cuotas";
    if (tab === "saldos") {
      const d = await L.get("/api/receivables");
      return `<div class="page wide"><div class="page-head"><h1>Cuotas y cobranzas</h1></div>${cuotasTabs(tab)}
        <p>Total por cobrar: <b>${L.moneyMap(d.totals, "$ 0")}</b></p>
        ${L.table(d.rows, [{ l: "Cliente", f: s => `<a href="#/cliente/${s.customer_id}">${x(s.customer_name)}</a><br><small>${x(s.customer_phone || "")}</small>` }, { l: "Operación", f: s => `${x(s.number)} · ${x(s.vehicle_code)} ${x(s.vehicle_title)}` }, { l: "Total", cls: "r", f: s => money(s.total_due, s.currency) }, { l: "Cobrado", cls: "r", f: s => money(s.collected, s.currency) },
          { l: "Saldo", cls: "r", f: s => `<b class="neg">${money(s.balance, s.currency)}</b>` }, { l: "Plan", f: s => s.plan ? `${s.plan.count} cuotas${s.plan.overdue ? ` · <span class="neg">${s.plan.overdue} vencida(s)</span>` : ""}${s.plan.next ? `<br><small>Próxima: ${date(s.plan.next.due_date)}</small>` : ""}` : `<span class="warn-t">Sin plan</span>` }], { onRow: s => "#/venta/" + s.id, empty: "No hay saldos pendientes." })}</div>`;
    }
    const f = r.q.filter || "pendientes";
    const d = await L.get("/api/installments" + L.qs({ filter: f }));
    L._inst = d.rows;
    return `<div class="page wide"><div class="page-head"><h1>Cuotas y cobranzas</h1></div>${cuotasTabs(tab)}
      <div class="chips">${[["vencidas", "Vencidas"], ["proximas", `Vencen en ${L.meta.settings.commercial.installment_alert_days} días`], ["pendientes", "Todas las impagas"], ["todas", "Todas"]].map(([k, l]) => `<button class="chip ${f === k ? "on" : ""}" data-f="${k}">${l}</button>`).join("")}</div>
      <div class="row wrap-row"><p class="muted">${Object.entries(d.totals).map(([c, t]) => `${t.count} cuota(s) · saldo ${money(t.balance, c)}`).join(" · ") || "Sin cuotas en esta vista."}</p>
        ${["vencidas", "proximas"].includes(f) && d.rows.some(i => i.customer_phone && i.balance > 0.009) ? `<button class="btn small ghost" data-bulk>Recordar a todos por WhatsApp</button>` : ""}</div>
      ${L.table(d.rows, [{ l: "Vence", f: i => `<span class="${i.status === "vencida" ? "neg" : ""}">${date(i.due_date)}</span>` }, { l: "Cliente", f: i => `<a href="#/cliente/${i.customer_id}">${x(i.customer_name)}</a><br><small>${x(i.customer_phone || "")}</small>` },
        { l: "Operación", f: i => `<a href="#/venta/${i.sale_id}">${x(i.sale_number)}</a> · ${x(i.vehicle_title)}` }, { l: "Cuota", f: i => `${i.number}/${i.count}` }, { l: "Importe", cls: "r", f: i => money(i.amount, i.currency) }, { l: "Pagado", cls: "r", f: i => money(i.paid, i.currency) },
        { l: "Saldo", cls: "r", f: i => `<b>${money(i.balance, i.currency)}</b>` }, { l: "Estado", f: i => (i.last_reminder_at && i.balance > 0.009 ? `<small class="muted" title="Último recordatorio">Avisado ${L.dt(i.last_reminder_at)}</small><br>` : "") + L.badge({ pagada: "Pagada", parcial: "Parcial", pendiente: "Pendiente", vencida: `Vencida ${i.days_overdue} d` }[i.status], { pagada: "green", parcial: "amber", pendiente: "gray", vencida: "red" }[i.status]) },
        { l: "", f: i => `${i.balance > 0.009 && L.can("installments.write") ? `<button class="btn small" data-cobrar="${i.id}">Cobrar</button>` : ""} ${i.customer_phone && i.balance > 0.009 ? `<a class="link small" data-remind="${i.customer_id}" data-remind-det="${x(`cuota ${i.number}/${i.count} de ${money(i.balance, i.currency)}`)}" target="_blank" rel="noopener" href="${x(waUrl(i.customer_phone, L.tpl("recordatorio_cuota", { nombre: L.first(i.customer_name), detalle: `cuota ${i.number}/${i.count} de ${money(i.balance, i.currency)} ${i.status === "vencida" ? "venció" : "vence"} el ${date(i.due_date)}`, total: money(i.balance, i.currency) })))}">Recordar</a>` : ""}` }],
        { empty: f === "vencidas" ? "No hay cuotas vencidas. 👍" : "Sin cuotas." })}</div>`;
  };
  const cuotasTabs = tab => `<nav class="tabs"><a href="#/cuotas" class="${tab === "cuotas" ? "on" : ""}">Cuotas</a><a href="#/cuotas?tab=saldos" class="${tab === "saldos" ? "on" : ""}">Saldos por operación</a></nav>`;
  // Registra en el historial del cliente cada recordatorio de cuotas abierto en WhatsApp.
  L.bindReminders = root => $$("[data-remind]", root).forEach(a => a.addEventListener("click", () => {
    if (!L.can("leads.write")) return;
    L.post("/api/activities", { customer_id: Number(a.dataset.remind), type: "whatsapp", note: `Recordatorio de cuotas por WhatsApp: ${a.dataset.remindDet}` }).catch(() => {});
  }));
  L.views.cuotas.after = m => {
    L.bindReminders(m);
    $$("[data-f]", m).forEach(b => b.addEventListener("click", () => L.setQuery({ filter: b.dataset.f })));
    $("[data-bulk]", m)?.addEventListener("click", () => {
      // Agrupa por cliente: un mensaje por persona con todas sus cuotas de esta vista.
      const byC = new Map();
      for (const i of L._inst.filter(z => z.customer_phone && z.balance > 0.009)) { const k = i.customer_id; byC.set(k, [...(byC.get(k) || []), i]); }
      const items = [...byC.values()].map(list => {
        const c = list[0]; const total = {};
        list.forEach(i => { total[i.currency] = (total[i.currency] || 0) + i.balance; });
        const det = list.map(i => `cuota ${i.number}/${i.count} (${money(i.balance, i.currency)}, ${i.status === "vencida" ? "venció" : "vence"} el ${date(i.due_date)})`).join("; ");
        return { c, det, url: L.waUrl(c.customer_phone, L.tpl("recordatorio_cuota", { nombre: L.first(c.customer_name), detalle: det, total: L.moneyMap(total) })), n: list.length, total };
      });
      L.modal({ title: `Recordatorios (${items.length} cliente/s)`, body: `<p class="muted small">Abrí cada enlace: WhatsApp se abre con el mensaje listo para enviar. No se envía nada automáticamente.</p>
        <ul class="docs">${items.map(it => `<li><a class="btn small wa" target="_blank" rel="noopener" href="${x(it.url)}" data-sent data-remind="${it.c.customer_id}" data-remind-det="${x(it.det)}">Enviar</a> <b>${x(it.c.customer_name)}</b> · ${it.n} cuota(s) · ${L.moneyMap(it.total)}</li>`).join("")}</ul>`,
        onOpen: mo => { L.bindReminders(mo); $$("[data-sent]", mo).forEach(a => a.addEventListener("click", () => { a.textContent = "Abierto ✓"; a.classList.add("ghost"); })); } });
    });
    $$("[data-cobrar]", m).forEach(b => b.addEventListener("click", async () => {
      const i = L._inst.find(z => z.id === Number(b.dataset.cobrar)); const s = await L.get("/api/sales/" + i.sale_id);
      L.actions.salePayment({ ...s, balance: s.summary.balance }, i);
    }));
  };

  // ---------- Caja ----------
  L.views.caja = async r => {
    const tab = r.q.tab || "movimientos";
    const tabs = `<nav class="tabs"><a href="#/caja" class="${tab === "movimientos" ? "on" : ""}">Movimientos</a><a href="#/caja?tab=pagar" class="${tab === "pagar" ? "on" : ""}">Cuentas por pagar</a>${L.can("providers.read") ? `<a href="#/caja?tab=proveedores" class="${tab === "proveedores" ? "on" : ""}">Proveedores</a>` : ""}<a href="#/caja?tab=cuentas" class="${tab === "cuentas" ? "on" : ""}">Cajas y cuentas</a></nav>`;
    const head = `<div class="page-head"><h1>Caja y pagos</h1><div class="actions">${L.can("cash.write") ? `<button class="btn" data-mov>+ Movimiento</button><button class="btn ghost" data-transfer>Transferencia entre cuentas</button>` : ""}${L.can("expenses.write") ? `<button class="btn ghost" data-exp>+ Gasto / a pagar</button>` : ""}</div></div>`;
    if (tab === "pagar") {
      const d = await L.get("/api/payables"); L._pay = d.rows;
      return `<div class="page wide">${head}${tabs}<p>Total a pagar: <b>${L.moneyMap(d.totals, "$ 0")}</b></p>
        ${L.table(d.rows, [{ l: "Vence", f: e => `<span class="${(e.due_date || e.date) < L.today() ? "neg" : ""}">${date(e.due_date || e.date)}</span>` }, { l: "A quién", f: e => x(e.payee || "—") }, { l: "Concepto", f: e => `${x(e.category)}${e.description ? " — " + x(e.description) : ""}${e.vehicle_code ? `<br><small>Unidad ${x(e.vehicle_code)}</small>` : ""}` },
          { l: "Tipo", f: e => x({ costo_unidad: "Preparación", adquisicion: "Compra de unidad", liquidacion_consignacion: "Consignación", comision: "Comisión", gasto_operacion: "Gasto de operación", general: "General" }[e.kind]) },
          { l: "Importe", cls: "r", f: e => money(e.amount, e.currency) }, { l: "Pagado", cls: "r", f: e => money(e.paid, e.currency) }, { l: "Saldo", cls: "r", f: e => `<b>${money(e.balance, e.currency)}</b>` },
          { l: "", f: e => L.can("cash.write") ? `<button class="btn small" data-pay="${e.id}">Pagar</button>` : "" }], { empty: "No hay cuentas por pagar." })}</div>`;
    }
    if (tab === "proveedores") {
      const d = await L.get("/api/providers"); L._provs = d.rows;
      return `<div class="page">${head}${tabs}<div class="actions">${L.can("providers.write") ? `<button class="btn small" data-new-prov>+ Proveedor</button>` : ""}</div>
        ${L.table(d.rows, [{ l: "Proveedor", f: p => `<strong>${x(p.name)}</strong>${L.demo(p)}<br><small>${x(p.category || "")}</small>` }, { l: "Contacto", f: p => `${x(p.phone || "")} ${x(p.email || "")}` }, { l: "CUIT", k: "cuit" }, { l: "Saldo a pagar", cls: "r", f: p => L.moneyMap(p.balance, "—") }, { l: "", f: p => L.can("providers.write") ? `<button class="link small" data-edit-prov="${p.id}">Editar</button>` : "" }], { onRow: p => "#/proveedor/" + p.id, empty: "Sin proveedores." })}</div>`;
    }
    if (tab === "cuentas") {
      const d = await L.get("/api/accounts"); L._accs = d.rows;
      const counts = await L.get("/api/cash-counts").catch(() => ({ rows: [] }));
      return `<div class="page">${head}${tabs}<div class="actions">${L.can("cash.write") ? `<button class="btn small" data-new-acc>+ Caja / cuenta</button>` : ""}</div>
        ${L.table(d.rows, [{ l: "Cuenta", f: a => `<strong>${x(a.name)}</strong> ${a.active ? "" : L.badge("inactiva", "gray")}` }, { l: "Tipo", k: "type" }, { l: "Moneda", k: "currency" }, { l: "Saldo", cls: "r", f: a => `<b>${money(a.balance, a.currency)}</b>` }, { l: "Sin conciliar", cls: "r", f: a => a.unreconciled ? `<a href="#/caja?account_id=${a.id}&reconciled=0">${a.unreconciled}</a>` : "0" }, { l: "", f: a => L.can("cash.write") ? `<button class="btn small ghost" data-arqueo="${a.id}">Arqueo</button> <button class="link small" data-edit-acc="${a.id}">Editar</button>` : "" }], { empty: "Creá al menos una caja para registrar movimientos." })}
        <h3 class="sec">Historial de arqueos</h3>${L.table(counts.rows, [{ l: "Fecha", f: k => L.dt(k.counted_at) }, { l: "Cuenta", k: "account_name" }, { l: "Contado", cls: "r", f: k => money(k.counted_amount, k.currency) }, { l: "Sistema", cls: "r", f: k => money(k.system_balance, k.currency) },
          { l: "Diferencia", cls: "r", f: k => `<b class="${Math.abs(k.difference) > 0.009 ? "neg" : "ok-t"}">${money(k.difference, k.currency)}</b>${k.adjustment_movement_id ? "<br><small>ajustada</small>" : ""}` }, { l: "Registró", f: k => x(k.user_name || "") }, { l: "Notas", f: k => `<small>${x(k.notes || "")}</small>` }], { empty: "Sin arqueos registrados." })}
        <p class="muted small">Conciliación básica: marcá cada movimiento como conciliado cuando lo verifiques contra el extracto bancario o el arqueo de caja.</p></div>`;
    }
    const q = r.q; const from = q.from || L.today(-30), to = q.to || L.today();
    const d = await L.get("/api/movements" + L.qs({ from, to, type: q.type, account_id: q.account_id, currency: q.currency, q: q.q, reconciled: q.reconciled, category: q.category }));
    L._movs = d.rows;
    return `<div class="page wide">${head}${tabs}
      <div class="filters-bar wrap"><label>Desde <input type="date" id="mf" value="${from}"></label><label>Hasta <input type="date" id="mt" value="${to}"></label>
        <select id="mty" aria-label="Tipo"><option value="">Ingresos y egresos</option><option value="ingreso" ${q.type === "ingreso" ? "selected" : ""}>Solo ingresos</option><option value="egreso" ${q.type === "egreso" ? "selected" : ""}>Solo egresos</option></select>
        <select id="mac" aria-label="Cuenta"><option value="">Todas las cuentas</option>${L.accountOptions().map(([i, n]) => `<option value="${i}" ${String(q.account_id) === String(i) ? "selected" : ""}>${x(n)}</option>`).join("")}</select>
        <input type="search" id="mq" placeholder="Concepto o referencia" value="${x(q.q || "")}"><label class="chk"><input type="checkbox" id="mrc" ${q.reconciled === "0" ? "checked" : ""}> Sin conciliar</label>
        <a class="btn ghost small" href="/api/movements${L.qs({ from, to, type: q.type, account_id: q.account_id, format: "csv" })}">Exportar CSV</a></div>
      <div class="kpis sm">${Object.entries(d.totals).map(([c, t]) => `<div class="kpi"><span>Ingresos ${c}</span><strong class="ok-t">${money(t.ingresos, c)}</strong></div><div class="kpi"><span>Egresos ${c}</span><strong class="neg">${money(t.egresos, c)}</strong></div><div class="kpi"><span>Neto ${c}</span><strong>${money(t.neto, c)}</strong></div>`).join("") || `<p class="muted">Sin movimientos en el período.</p>`}</div>
      <p class="muted small">Las transferencias internas entre cuentas no se suman como ingreso ni egreso.</p>
      ${L.table(d.rows, [{ l: "Fecha", f: mv => date(mv.date) }, { l: "Categoría", f: mv => L.badge(mv.category, mv.type === "ingreso" ? "green" : "red") + L.demo(mv) }, { l: "Concepto", f: mv => `${x(mv.concept)}<br><small class="muted">${x([mv.customer_name, mv.provider_name, mv.vehicle_code, mv.sale_number, mv.reference].filter(Boolean).join(" · "))}</small>` },
        { l: "Cuenta", f: mv => x(mv.account_name || "—") + `<br><small>${x(mv.method || "")}</small>` }, { l: "Importe", cls: "r", f: mv => `<b class="${mv.type === "ingreso" ? "ok-t" : "neg"}">${mv.type === "egreso" ? "− " : ""}${money(mv.amount, mv.currency)}</b>` },
        { l: "Registró", f: mv => `<small>${x(mv.user_name || "")}</small>` }, { l: "Concil.", f: mv => L.can("cash.write") ? `<input type="checkbox" data-rec="${mv.id}" ${mv.reconciled ? "checked" : ""} aria-label="Conciliado">` : (mv.reconciled ? "✓" : "") },
        { l: "", f: mv => `<span class="wrap-row">${mv.type === "ingreso" && (mv.customer_id || mv.sale_id || mv.reservation_id) ? `<button class="link small" data-receipt="${mv.id}">Recibo</button>` : ""}${L.can("cash.write") ? ` <button class="link danger small" data-void="${mv.id}">Anular</button>` : ""}</span>` }], { empty: "Sin movimientos con estos filtros." })}</div>`;
  };
  L.views.caja.after = (m, r) => {
    $("[data-mov]", m)?.addEventListener("click", () => L.actions.newMovement());
    $("[data-exp]", m)?.addEventListener("click", () => L.actions.newExpense());
    $("[data-transfer]", m)?.addEventListener("click", () => L.formModal({ title: "Transferencia entre cuentas", fields: `<div class="grid2">${fld("from_account_id", "Desde", "", { type: "select", required: true, options: L.accountOptions() })}${fld("to_account_id", "Hacia", "", { type: "select", required: true, options: L.accountOptions() })}${fld("amount", "Importe", "", { type: "number", min: 0.01, required: true })}${fld("date", "Fecha", L.today(), { type: "date" })}</div>`, submit: async d => { await L.post("/api/transfers", d); L.toast("Transferencia registrada"); L.render(); } }));
    const upd = () => L.setQuery({ from: $("#mf", m).value, to: $("#mt", m).value, type: $("#mty", m).value, account_id: $("#mac", m).value, reconciled: $("#mrc", m).checked ? "0" : "" });
    ["#mf", "#mt", "#mty", "#mac", "#mrc"].forEach(s => $(s, m)?.addEventListener("change", upd));
    let t; $("#mq", m)?.addEventListener("input", e => { clearTimeout(t); t = setTimeout(() => L.setQuery({ q: e.target.value }), 400); });
    $$("[data-rec]", m).forEach(c => c.addEventListener("change", () => L.post(`/api/movements/${c.dataset.rec}/reconcile`, { reconciled: c.checked }).then(() => L.toast(c.checked ? "Conciliado" : "Marcado sin conciliar"), L.fail)));
    $$("[data-void]", m).forEach(b => b.addEventListener("click", async () => {
      const mv = L._movs.find(z => z.id === Number(b.dataset.void));
      const reason = await L.confirm(`Anular ${x(mv.category)} de ${money(mv.amount, mv.currency)}. Si está vinculado a una venta o cuota, el saldo se recalcula.`, { danger: true, ok: "Anular", input: "Motivo" });
      if (reason) L.post(`/api/movements/${mv.id}/void`, { reason }).then(() => { L.toast("Movimiento anulado"); L.render(); }, L.fail);
    }));
    $$("[data-receipt]", m).forEach(b => b.addEventListener("click", () => printReceipt(Number(b.dataset.receipt))));
    $$("[data-pay]", m).forEach(b => b.addEventListener("click", () => L.actions.payExpense(L._pay.find(e => e.id === Number(b.dataset.pay)))));
    const provForm = (p = {}) => L.formModal({ title: p.id ? "Editar proveedor" : "Nuevo proveedor", fields: `<div class="grid2">${fld("name", "Nombre", p.name, { required: true })}${fld("category", "Rubro", p.category, { list: "dl-pc" })}${fld("phone", "Teléfono", p.phone, { type: "tel" })}${fld("email", "Email", p.email, { type: "email" })}${fld("cuit", "CUIT", p.cuit)}</div><datalist id="dl-pc">${L.meta.settings.lists.expense_categories.map(c => `<option>${x(c)}</option>`).join("")}</datalist>${fld("notes", "Notas", p.notes, { type: "textarea", full: true })}`,
      submit: async d => { if (p.id) await L.put("/api/providers/" + p.id, d); else await L.post("/api/providers", d); L.toast("Proveedor guardado"); L.render(); } });
    $("[data-new-prov]", m)?.addEventListener("click", () => provForm());
    $$("[data-edit-prov]", m).forEach(b => b.addEventListener("click", () => provForm(L._provs.find(p => p.id === Number(b.dataset.editProv)))));
    const accForm = (a = {}) => L.formModal({ title: a.id ? "Editar cuenta" : "Nueva caja / cuenta", fields: `<div class="grid2">${fld("name", "Nombre", a.name, { required: true })}${fld("type", "Tipo", a.type || "caja", { type: "select", empty: false, options: [["caja", "Caja (efectivo)"], ["banco", "Banco"], ["billetera", "Billetera virtual"], ["otro", "Otro"]] })}
      ${a.id ? fld("active", "Activa", a.active, { type: "checkbox" }) : fld("currency", "Moneda", "ARS", { type: "select", empty: false, options: ["ARS", "USD"] }) + fld("opening_balance", "Saldo inicial", 0, { type: "number" })}</div>`,
      submit: async d => { if (a.id) await L.put("/api/accounts/" + a.id, d); else await L.post("/api/accounts", d); await L.reloadMeta(); L.toast("Cuenta guardada"); L.render(); } });
    $("[data-new-acc]", m)?.addEventListener("click", () => accForm());
    $$("[data-arqueo]", m).forEach(b => b.addEventListener("click", () => {
      const a = L._accs.find(z => z.id === Number(b.dataset.arqueo));
      L.formModal({ title: `Arqueo de ${a.name}`, ok: "Registrar arqueo", fields: `<p>Saldo según el sistema: <b>${money(a.balance, a.currency)}</b></p>
        ${fld("counted_amount", `Importe contado / según extracto (${a.currency})`, "", { type: "number", min: 0, required: true })}<p class="muted small" data-diff></p>
        ${fld("adjust", "Si hay diferencia, registrar un movimiento de ajuste", false, { type: "checkbox" })}${fld("notes", "Observaciones / motivo de la diferencia", "", { full: true })}`,
        onOpen: f => f.counted_amount.addEventListener("input", () => { const dif = Math.round((Number(f.counted_amount.value || 0) - a.balance) * 100) / 100; $("[data-diff]", f).innerHTML = f.counted_amount.value === "" ? "" : `Diferencia: <b class="${Math.abs(dif) > 0.009 ? "neg" : "ok-t"}">${money(dif, a.currency, true)}</b>`; }),
        submit: async d => { const res = await L.post(`/api/accounts/${a.id}/count`, d); L.toast(Math.abs(res.difference) < 0.01 ? "Arqueo OK: sin diferencias" : `Arqueo registrado con diferencia de ${money(res.difference, a.currency, true)}${res.adjusted ? " (ajustada)" : ""}`, Math.abs(res.difference) < 0.01 ? "ok" : "err"); L.render(); } });
    }));
    $$("[data-edit-acc]", m).forEach(b => b.addEventListener("click", () => accForm(L._accs.find(a => a.id === Number(b.dataset.editAcc)))));
  };
})(window.L);
