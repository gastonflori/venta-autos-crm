/* Vistas: agenda, tasaciones, reportes, actividad y configuración */
"use strict";
(function (L) {
  const { x, fld, money, date, $, $$ } = L;

  // ---------- Agenda ----------
  L.views.agenda = async r => {
    const atabs = `<nav class="tabs"><a href="#/agenda" class="${r.q.tab !== "pruebas" ? "on" : ""}">Tareas y citas</a>${L.can("leads.read") ? `<a href="#/agenda?tab=pruebas" class="${r.q.tab === "pruebas" ? "on" : ""}">Pruebas de manejo</a>` : ""}</nav>`;
    if (r.q.tab === "pruebas") {
      const d = await L.get("/api/test-drives"); L._tds = d.rows;
      const now = d.rows.filter(t => t.status === "en_curso");
      return `<div class="page wide"><div class="page-head"><h1>Agenda y tareas</h1>${L.can("leads.write") ? `<button class="btn" data-td-new>+ Salida a prueba de manejo</button>` : ""}</div>${atabs}
        ${now.length ? `<h2 class="sec">En curso ahora <small>${now.length}</small></h2>` : ""}
        ${L.table(d.rows, [{ l: "Salida", f: t => `<span class="${t.status === "en_curso" && Date.now() - Date.parse(t.out_at + ":00-03:00") > 2 * 3600e3 ? "neg" : ""}">${L.dt(t.out_at)}</span>` }, { l: "Unidad", f: t => `<a href="#/vehiculo/${t.vehicle_id}">${x(t.vehicle_code)}</a> ${x(t.vehicle_title)}` },
          { l: "Conductor", f: t => `${x(t.driver_name)} · DNI ${x(t.driver_doc)}<br><small class="muted">Licencia ${x(t.license_number)} (vence ${L.date(t.license_expiry)})</small>` }, { l: "Cliente", f: t => `<a href="#/cliente/${t.customer_id}">${x(t.customer_name)}</a>` },
          { l: "Km", cls: "r", f: t => t.km_back !== null ? `${L.num(t.km_out)} → ${L.num(t.km_back)}` : (t.km_out !== null ? L.num(t.km_out) : "—") }, { l: "Acompañó", f: t => x(t.companion_name || "") },
          { l: "Estado", f: t => L.badge(t.status === "en_curso" ? "En curso" : t.status === "finalizada" ? (t.damage ? "Con novedades" : "Finalizada") : "Cancelada", t.status === "en_curso" ? "amber" : t.damage ? "red" : t.status === "finalizada" ? "green" : "gray") },
          { l: "", f: t => `${t.status === "en_curso" && L.can("leads.write") ? `<button class="btn small" data-td-back="${t.id}">Regreso</button> <button class="link danger small" data-td-cancel="${t.id}">Cancelar</button> ` : ""}<button class="link small" data-td-print="${t.id}">Constancia</button>` }], { empty: "Sin pruebas de manejo registradas." })}</div>`;
    }
    const st = r.q.status || "abiertas";
    const d = await L.get("/api/tasks" + L.qs({ status: st, mine: r.q.mine, type: r.q.type }));
    const today = L.today();
    const groups = st === "abiertas" ? [["Vencidas", d.rows.filter(t => t.due_at && t.due_at.slice(0, 10) < today)], ["Hoy", d.rows.filter(t => t.due_at && t.due_at.slice(0, 10) === today)],
      ["Próximas", d.rows.filter(t => t.due_at && t.due_at.slice(0, 10) > today)], ["Sin fecha", d.rows.filter(t => !t.due_at)]] : [["", d.rows]];
    return `<div class="page wide"><div class="page-head"><h1>Agenda y tareas</h1><div class="actions"><button class="btn ghost" data-cal>📅 Ver en mi calendario</button><button class="btn" data-new>+ Tarea o cita</button></div></div>${atabs}
      <div class="chips">${[["abiertas", "Pendientes"], ["hecha", "Hechas"], ["todas", "Todas"]].map(([k, l]) => `<button class="chip ${st === k ? "on" : ""}" data-st="${k}">${l}</button>`).join("")}
        <button class="chip ${r.q.mine ? "on" : ""}" data-mine>Solo mías</button>
        <select id="ty" aria-label="Tipo"><option value="">Todos los tipos</option>${[["prueba_manejo", "Pruebas de manejo"], ["visita", "Visitas"], ["preparacion", "Preparación"], ["entrega", "Entregas"], ["llamada", "Llamadas"], ["documentacion", "Documentación"], ["posventa", "Posventa"]].map(([k, l]) => `<option value="${k}" ${r.q.type === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      ${groups.filter(g => g[1].length || st !== "abiertas").map(([t, rows]) => `${t ? `<h2 class="sec">${t} <small>${rows.length}</small></h2>` : ""}<div class="card">${L.tasksTable(rows)}</div>`).join("") || `<div class="empty">No hay tareas pendientes. 🎉</div>`}</div>`;
  };
  L.views.agenda.after = (m, r) => {
    if (r.q.tab === "pruebas") {
      $("[data-td-new]", m)?.addEventListener("click", () => L.actions.startTestDrive());
      $$("[data-td-back]", m).forEach(b => b.addEventListener("click", () => L.actions.finishTestDrive(L._tds.find(t => t.id === Number(b.dataset.tdBack)))));
      $$("[data-td-print]", m).forEach(b => b.addEventListener("click", () => L.printTestDrive(L._tds.find(t => t.id === Number(b.dataset.tdPrint)))));
      $$("[data-td-cancel]", m).forEach(b => b.addEventListener("click", async () => { const reason = await L.confirm("¿Cancelar esta prueba de manejo?", { danger: true, input: "Motivo" }); if (reason) L.post(`/api/test-drives/${b.dataset.tdCancel}/cancel`, { reason }).then(() => { L.toast("Prueba cancelada"); L.render(); }, L.fail); }));
      return;
    }
    $("[data-new]", m).addEventListener("click", () => L.actions.newTask());
    $("[data-cal]", m)?.addEventListener("click", async () => {
      if (!await L.confirm("Se genera un enlace privado para suscribirte desde Google Calendar o el calendario del celular, con tus tareas, entregas, pruebas de manejo y vencimientos de reservas. Si ya tenías uno, el anterior deja de funcionar.", { ok: "Generar enlace" })) return;
      try {
        const r0 = await L.post("/api/me/calendar"); const url = location.origin + r0.path; const wc = url.replace(/^https?:/, "webcal:");
        L.modal({ title: "Tu calendario", body: `<p>Copiá este enlace y agregalo como calendario por URL. Es personal: no lo compartas.</p><input class="cal-url" readonly value="${x(url)}" aria-label="Enlace del calendario">
          <ol class="small"><li><b>Google Calendar</b> (desde la computadora): Otros calendarios → + → Desde URL → pegá el enlace.</li><li><b>iPhone</b>: tocá "Abrir en el calendario".</li><li>Los cambios aparecen según la frecuencia de actualización de cada calendario (Google tarda algunas horas).</li></ol>`,
          actions: `<a class="btn ghost" href="${x(wc)}">Abrir en el calendario</a><button class="btn" data-copy-cal>Copiar enlace</button>`,
          onOpen: mo => $("[data-copy-cal]", mo).addEventListener("click", () => { const i = $(".cal-url", mo); i.select(); (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => L.toast("Enlace copiado"), () => { document.execCommand("copy"); L.toast("Enlace copiado"); }); }) });
      } catch (e) { L.fail(e); }
    });
    $$("[data-st]", m).forEach(b => b.addEventListener("click", () => L.setQuery({ status: b.dataset.st })));
    $("[data-mine]", m).addEventListener("click", () => L.setQuery({ mine: r.q.mine ? "" : "1" }));
    $("#ty", m).addEventListener("change", e => L.setQuery({ type: e.target.value }));
    L.bindTaskRows(m);
  };

  // ---------- Tasaciones ----------
  L.views.tasaciones = async r => {
    const d = await L.get("/api/appraisals"); L._apps = d.rows;
    const web = r && r.q.web === "1"; const pendWeb = d.rows.filter(a => a.from_web && a.status === "pendiente").length;
    if (web) d.rows = d.rows.filter(a => a.from_web && a.status === "pendiente");
    return `<div class="page wide"><div class="page-head"><h1>Tasaciones</h1><button class="btn" data-new>+ Nueva tasación</button></div>
      <p class="muted small">Registrá las tasaciones de usados (compras o tomas en parte de pago). Los valores de mercado se cargan a mano: no hay consulta automática a guías de precios.</p>
      <div class="chips"><a class="chip ${web ? "" : "on"}" href="#/tasaciones">Todas</a><a class="chip ${web ? "on" : ""}" href="#/tasaciones?web=1">Pedidos web sin responder${pendWeb ? ` (${pendWeb})` : ""}</a></div>
      ${L.table(d.rows, [{ l: "Fecha", f: a => date(a.created_at) }, { l: "Vehículo", f: a => `<strong>${x(a.brand)} ${x(a.model)}</strong> ${x(a.version || "")} ${a.year || ""}${L.demo(a)} ${a.from_web ? L.badge("Pedido web", "blue") : ""}<br><small>${a.km !== null ? L.num(a.km) + " km" : ""} ${x(a.plate || "")}</small>${a.photos?.length ? `<div class="app-ph">${a.photos.map(p => `<a href="${x(p.url)}" target="_blank" rel="noopener"><img src="${x(p.thumb)}" alt="Foto" loading="lazy"></a>`).join("")}</div>` : ""}${a.from_web && a.condition_notes ? `<br><small class="muted">${x(a.condition_notes).replace(/\n/g, "<br>")}</small>` : ""}` },
        { l: "Cliente", f: a => a.customer_id ? `<a href="#/cliente/${a.customer_id}">${x(a.customer_name)}</a>${a.customer_phone ? `<br><a class="btn small wa" target="_blank" rel="noopener" href="${x(L.waUrl(a.customer_phone, `Hola ${L.first(a.customer_name)}! Te escribo de ${L.meta.settings.business.name} por la tasación de tu ${a.brand} ${a.model} ${a.year || ""}.`.trim()))}">WhatsApp</a>` : ""}` : "—" }, { l: "Mercado", cls: "r", f: a => money(a.market_value, a.currency) }, { l: "Ofrecido", cls: "r", f: a => money(a.offered_value, a.currency) },
        { l: "Venta esperada", cls: "r", f: a => money(a.expected_list_price, a.currency) }, { l: "Margen esperado", cls: "r", f: a => a.expected_list_price && a.offered_value ? money(a.expected_list_price - a.offered_value - (a.estimated_costs || 0), a.currency) : "—" },
        { l: "Estado", f: a => L.badge(a.status) + (a.vehicle_code ? `<br><a href="#/vehiculo/${a.vehicle_id}">${x(a.vehicle_code)}</a>` : "") },
        { l: "", f: a => a.status !== "convertida" ? `<button class="link small" data-edit="${a.id}">Editar</button> ${L.can("vehicles.write") && ["aceptada", "ofertada"].includes(a.status) ? `<button class="btn small" data-convert="${a.id}">Ingresar a stock</button>` : ""}` : "" }], { empty: "Sin tasaciones." })}</div>`;
  };
  const appForm = (a = {}) => {
    let photos = [];
    return L.formModal({ title: a.id ? "Editar tasación" : "Nueva tasación", wide: true, fields: `
    ${a.customer_id ? `<input type="hidden" name="customer_id" value="${a.customer_id}"><p>Cliente: <b>${x(a.customer_name)}</b></p>` : L.customerPicker("customer_id", "Cliente (opcional)")}
    <div class="grid3">${fld("brand", "Marca", a.brand, { required: true })}${fld("model", "Modelo", a.model, { required: true })}${fld("version", "Versión", a.version)}${fld("year", "Año", a.year, { type: "number" })}${fld("km", "Km", a.km, { type: "number" })}${fld("plate", "Dominio", a.plate)}
    ${fld("currency", "Moneda", a.currency || "ARS", { type: "select", empty: false, options: ["ARS", "USD"] })}${fld("market_value", "Valor de mercado (referencia)", a.market_value, { type: "number" })}${fld("offered_value", "Valor ofrecido al cliente", a.offered_value, { type: "number" })}
    ${fld("expected_list_price", "Precio de venta esperado", a.expected_list_price, { type: "number" })}${fld("estimated_costs", "Costos de preparación estimados", a.estimated_costs, { type: "number" })}
    ${fld("status", "Estado", a.status || "pendiente", { type: "select", empty: false, options: [["pendiente", "Pendiente"], ["ofertada", "Ofertada"], ["aceptada", "Aceptada"], ["rechazada", "Rechazada"]] })}</div>
    ${fld("condition_notes", "Estado de la unidad / observaciones", a.condition_notes, { type: "textarea", full: true })}
    <div class="app-upload"><h3>Fotos de la unidad</h3><p class="muted small">Podés sacar fotos con el celular o elegirlas de la galería. Quedan privadas en la tasación.</p><div class="actions"><label class="btn ghost upl">📷 Sacar foto<input type="file" accept="image/*" capture="environment" data-app-camera hidden></label><label class="btn ghost upl">+ Elegir fotos<input type="file" accept="image/*" multiple data-app-photos hidden></label></div><div data-app-preview class="app-preview">${(a.photos||[]).map(p=>`<img src="${x(p.thumb)}" alt="Foto de tasación">`).join("")}</div><p class="muted small" data-app-count>${(a.photos||[]).length} foto(s) guardadas</p></div>`,
    onOpen: f => {
      L.bindPickers(f);
      const preview=$("[data-app-preview]",f),count=$("[data-app-count]",f);
      $$('[data-app-camera],[data-app-photos]',f).forEach(input=>input.addEventListener("change",()=>{
        const selected=Array.from(input.files||[]);if(photos.length+selected.length>12){L.toast("Máximo 12 fotos por carga","err");return;}
        photos.push(...selected);selected.forEach(file=>{const img=document.createElement("img"),url=URL.createObjectURL(file);img.onload=()=>URL.revokeObjectURL(url);img.src=url;img.alt=file.name;preview.appendChild(img)});
        count.textContent=`${(a.photos||[]).length} guardadas · ${photos.length} nuevas para subir`;input.value="";
      }));
    },
    submit: async d => {
      const body = { ...d, customer_id: d.customer_id || undefined };
      let id=a.id;
      if(id)await L.put("/api/appraisals/"+id,body);else id=(await L.post("/api/appraisals",body)).id;
      let ok=0;const errors=[];
      for(const file of photos){try{const img=await L.resizeImage(file);await L.post("/api/files",{owner_type:"appraisal",owner_id:id,kind:"photo",category:"Tasación",...img});ok++;}catch(ex){errors.push(file.name+": "+ex.message)}}
      if(errors.length)L.toast(`${ok} fotos subidas; ${errors.length} fallaron. Podés reintentar desde Editar: ${errors[0]}`,"err");
      else L.toast(`Tasación guardada${ok?` con ${ok} foto(s)`:""}`);
      L.render();
    } });
  };
  L.views.tasaciones.after = m => {
    $("[data-new]", m).addEventListener("click", () => appForm());
    $$("[data-edit]", m).forEach(b => b.addEventListener("click", () => appForm(L._apps.find(a => a.id === Number(b.dataset.edit)))));
    $$("[data-convert]", m).forEach(b => b.addEventListener("click", async () => {
      if (!await L.confirm("Se creará la unidad en stock como compra propia, con el valor ofrecido como costo de adquisición. Las fotos que mandó el cliente pasan a la unidad como fotos internas. (Si la recibís como parte de pago de una venta, cargala desde la venta.)", { ok: "Ingresar a stock" })) return;
      try { const r = await L.post(`/api/appraisals/${b.dataset.convert}/convert`); L.toast("Unidad ingresada"); location.hash = "#/vehiculo/" + r.vehicle_id; } catch (e) { L.fail(e); }
    }));
  };

  // ---------- Reportes ----------
  const REPORTS = [["ventas", "Ventas"], ["stock", "Stock y rotación"], ["caja", "Ingresos y egresos", "cash.read"], ["consultas", "Consultas y conversión"], ["comisiones", "Comisiones", "reports.financial"], ["preparacion", "Costos de preparación", "reports.financial"], ["resultado", "Resultado mensual", "reports.financial"]];
  L.views.reportes = async r => {
    const name = r.q.r || "ventas";
    const from = r.q.from || L.today().slice(0, 5) + "01-01", to = r.q.to || L.today();
    const d = await L.get(`/api/reports/${name}` + L.qs({ from, to, seller_id: r.q.seller_id }));
    const s = d.summary || {};
    let sum = "";
    if (name === "ventas") sum = `<div class="kpis sm">${Object.entries(s.by_currency || {}).map(([c, v]) => `<div class="kpi"><span>Ventas ${c}</span><strong>${v.count}</strong></div><div class="kpi"><span>Venta acordada</span><strong>${money(v.agreed, c)}</strong></div><div class="kpi"><span>Cobrado</span><strong>${money(v.collected, c)}</strong></div><div class="kpi"><span>Saldo</span><strong>${money(v.balance, c)}</strong></div>${v.margin !== undefined ? `<div class="kpi"><span>Ganancia</span><strong>${money(v.margin, c)}</strong></div>` : ""}`).join("")}
        <div class="kpi"><span>Días promedio en stock</span><strong>${s.avg_days_to_sell ?? "—"}</strong></div>
        <div class="kpi"><span>Satisfacción (NPS)</span><strong>${s.surveys?.nps ?? "—"}</strong>${s.surveys?.answered ? `<small>${s.surveys.answered} respuesta(s) · promedio ${s.surveys.avg}/10</small>` : "<small>Sin encuestas respondidas</small>"}</div></div>
        <div class="cols2"><div class="card"><h3>Por marca</h3>${bars(s.by_brand)}</div><div class="card"><h3>Por vendedor</h3>${bars(s.by_seller)}</div></div>`;
    if (name === "stock") sum = `<div class="kpis sm"><div class="kpi"><span>Unidades en stock</span><strong>${s.units}</strong></div><div class="kpi"><span>Días promedio</span><strong>${s.avg_days ?? "—"}</strong></div><div class="kpi"><span>Baja rotación</span><strong>${s.stale}</strong></div>${s.investment ? `<div class="kpi"><span>Inversión inmovilizada</span><strong>${L.moneyMap(s.investment)}</strong></div>` : ""}</div>`;
    if (name === "caja") sum = `<div class="kpis sm">${Object.entries(s).map(([c, v]) => `<div class="kpi"><span>Ingresos ${c}</span><strong class="ok-t">${money(v.ingresos, c)}</strong></div><div class="kpi"><span>Egresos ${c}</span><strong class="neg">${money(v.egresos, c)}</strong></div><div class="kpi"><span>Neto ${c}</span><strong>${money(v.neto, c)}</strong></div>`).join("")}</div>`;
    if (name === "consultas") sum = `<div class="kpis sm"><div class="kpi"><span>Consultas</span><strong>${s.total}</strong></div><div class="kpi"><span>Llegaron a visita</span><strong>${s.visits} <small>(${s.conv_visit}%)</small></strong></div><div class="kpi"><span>Reservaron</span><strong>${s.reservations} <small>(${s.conv_reservation}%)</small></strong></div><div class="kpi"><span>Compraron</span><strong>${s.sales} <small>(${s.conv_sale}%)</small></strong></div><div class="kpi"><span>Respuesta promedio</span><strong>${s.avg_response_hours !== null ? s.avg_response_hours + " h" : "—"}</strong></div></div>
      <div class="cols2"><div class="card"><h3>Embudo</h3>${bars({ Consultas: s.total, Visitas: s.visits, Reservas: s.reservations, Ventas: s.sales })}
        <p class="muted small">Días promedio hasta la venta: <b>${s.avg_days_to_sale ?? "—"}</b> · hasta el descarte: <b>${s.avg_days_to_discard ?? "—"}</b></p></div><div class="card"><h3>Motivos de descarte</h3>${bars(s.lost_reasons)}</div></div>
      <div class="card"><h3>Rendimiento por vendedor</h3>${L.table(Object.entries(s.by_seller || {}).map(([k, v]) => ({ k, ...v })), [{ l: "Vendedor", k: "k" }, { l: "Consultas", cls: "r", k: "total" }, { l: "Ventas", cls: "r", k: "vendidas" }, { l: "Conversión", cls: "r", f: z => z.conversion + "%" }, { l: "Respuesta promedio", cls: "r", f: z => z.respuesta_horas !== null ? z.respuesta_horas + " h" : "—" }], { empty: "Sin consultas en el período." })}</div>`;
    if (name === "resultado") sum = `<div class="kpis sm">${Object.entries(s.totals || {}).map(([c, v]) => `<div class="kpi"><span>Ventas ${c}</span><strong>${money(v.revenue, c)}</strong></div><div class="kpi"><span>Ganancia de ventas</span><strong>${money(v.gross_margin, c)}</strong></div><div class="kpi"><span>Gastos generales</span><strong class="neg">${money(v.general_costs, c)}</strong></div><div class="kpi"><span>Resultado ${c}</span><strong class="${v.result < 0 ? "neg" : "ok-t"}">${money(v.result, c)}</strong></div>`).join("") || `<p class="muted">Sin ventas ni gastos en el período.</p>`}</div>
      ${s.sales_without_cost ? `<p class="warn-t small">${s.sales_without_cost} venta(s) sin costo comparable (por ejemplo, unidad comprada en otra moneda): no suman a la ganancia.</p>` : ""}
      <div class="cols2">${Object.entries(s.cost_categories || {}).map(([c, v]) => `<div class="card"><h3>Gastos generales ${c}</h3>${bars(v, n => money(n, c))}</div>`).join("")}</div>
      <p class="muted small">No se cuentan como gastos: ${x((s.excluded_categories || []).join(", "))}, ni lo pagado por unidades u operaciones (eso ya está en la ganancia de cada venta).</p>`;
    const fmtCell = (row, c) => { const v = row[c[0]]; if (typeof v === "number" && row.currency && /price|total|amount|cost|margin$|gross_margin|investment|preparation|collected|balance|paid|per_unit|revenue|result/i.test(c[0])) return money(v, row.currency);
      if (typeof v === "number" && (c[0] === "conversion" || c[0] === "margin_pct")) return v + "%"; if (c[0] === "result" && typeof v === "number") return `<b class="${v < 0 ? "neg" : "ok-t"}">${money(v, row.currency)}</b>`; if (c[0] === "month" && v) { const [yy, mm] = v.split("-"); return ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"][Number(mm) - 1] + " " + yy; } if (/date/.test(c[0])) return date(v); return x(v ?? "—"); };
    return `<div class="page wide"><div class="page-head"><h1>Reportes</h1><a class="btn ghost" href="/api/reports/${name}${L.qs({ from, to, seller_id: r.q.seller_id, format: "csv" })}">Descargar CSV</a></div>
      <nav class="tabs">${REPORTS.filter(z => !z[2] || L.can(z[2])).map(([k, l]) => `<a href="#/reportes?r=${k}&from=${from}&to=${to}" class="${name === k ? "on" : ""}">${l}</a>`).join("")}</nav>
      <div class="filters-bar wrap">${name !== "stock" ? `<label>Desde <input type="date" id="rf" value="${from}"></label><label>Hasta <input type="date" id="rt" value="${to}"></label>` : ""}
        ${name === "ventas" ? `<select id="rs" aria-label="Vendedor"><option value="">Todos los vendedores</option>${L.userOptions().map(([i, n]) => `<option value="${i}" ${String(r.q.seller_id) === String(i) ? "selected" : ""}>${x(n)}</option>`).join("")}</select>` : ""}</div>
      ${sum}
      <div class="card">${L.table(d.rows, d.columns.map(c => ({ l: c[1], cls: /price|total|amount|cost|margin|investment|preparation|collected|balance|paid|days|n$|units|count|per_unit|leads|conversion|revenue|result/.test(c[0]) ? "r" : "", f: row => fmtCell(row, c) })), { empty: "Sin datos para el período." })}</div>
      <p class="muted small">Los importes se calculan con los mismos registros que ves en Stock, Ventas y Caja. "Ganancia" es un resultado de gestión: no es contabilidad oficial.</p></div>`;
  };
  const bars = (obj, fmt) => { const e = Object.entries(obj || {}).sort((a, b) => b[1] - a[1]); const max = Math.max(1, ...e.map(z => z[1])); return e.length ? `<div class="bars">${e.map(([k, v]) => `<div class="bar"><span>${x(k)}</span><div><i style="width:${Math.round(v / max * 100)}%"></i></div><b>${fmt ? fmt(v) : v}</b></div>`).join("")}</div>` : `<p class="muted">Sin datos.</p>`; };
  L.views.reportes.after = (m, r) => {
    const upd = () => L.setQuery({ from: $("#rf", m)?.value, to: $("#rt", m)?.value, seller_id: $("#rs", m)?.value });
    ["#rf", "#rt", "#rs"].forEach(s => $(s, m)?.addEventListener("change", upd));
  };

  // ---------- Actividad ----------
  L.views.actividad = async r => {
    const d = await L.get("/api/audit" + L.qs({ q: r.q.q, user_id: r.q.user_id, entity: r.q.entity, from: r.q.from, to: r.q.to }));
    const link = a => ({ vehicle: `#/vehiculo/${a.entity_id}`, sale: `#/venta/${a.entity_id}`, customer: `#/cliente/${a.entity_id}`, lead: `#/consultas?lead=${a.entity_id}` }[a.entity]);
    return `<div class="page wide"><div class="page-head"><h1>Actividad y trazabilidad</h1></div>
      <div class="filters-bar wrap"><input type="search" id="aq" placeholder="Buscar en la actividad" value="${x(r.q.q || "")}">
        <select id="au"><option value="">Todos los usuarios</option>${L.userOptions().map(([i, n]) => `<option value="${i}" ${String(r.q.user_id) === String(i) ? "selected" : ""}>${x(n)}</option>`).join("")}</select>
        <select id="ae"><option value="">Todo</option>${[["vehicle", "Vehículos"], ["sale", "Ventas"], ["movement", "Caja"], ["customer", "Clientes"], ["lead", "Consultas"], ["user", "Usuarios"], ["settings", "Configuración"]].map(([k, l]) => `<option value="${k}" ${r.q.entity === k ? "selected" : ""}>${l}</option>`).join("")}</select>
        <label>Desde <input type="date" id="af" value="${x(r.q.from || "")}"></label><label>Hasta <input type="date" id="at" value="${x(r.q.to || "")}"></label></div>
      ${L.table(d.rows, [{ l: "Fecha", f: a => L.dt(a.at.replace("Z", "")) }, { l: "Usuario", f: a => x(a.user_name || "Sistema") }, { l: "Acción", f: a => `${link(a) ? `<a href="${link(a)}">` : ""}${x(a.summary || a.action)}${link(a) ? "</a>" : ""}` },
        { l: "Detalle", f: a => a.changes ? `<small>${Object.entries(JSON.parse(a.changes)).map(([k, v]) => `${x(k)}: ${x(v[0] ?? "—")} → ${x(v[1] ?? "—")}`).join("<br>")}</small>` : "" }], { empty: "Sin actividad." })}
      <p class="muted small">Se muestran los últimos 500 registros con los filtros aplicados. Las fechas están en hora UTC.</p></div>`;
  };
  L.views.actividad.after = m => {
    let t; $("#aq", m).addEventListener("input", e => { clearTimeout(t); t = setTimeout(() => L.setQuery({ q: e.target.value }), 400); });
    [["#au", "user_id"], ["#ae", "entity"], ["#af", "from"], ["#at", "to"]].forEach(([s, k]) => $(s, m).addEventListener("change", e => L.setQuery({ [k]: e.target.value })));
  };

  // ---------- Configuración ----------
  const CTABS = [["agencia", "Agencia"], ["sitio", "Sitio público"], ["comercial", "Parámetros"], ["ubicaciones", "Ubicaciones"], ["listas", "Listas"], ["mensajes", "Mensajes"], ["checklist", "Checklist de ingreso"], ["usuarios", "Usuarios"], ["respaldo", "Respaldo"], ["demo", "Datos de demostración"], ["integraciones", "Integraciones"]];
  // Guías operativas: separar lo que ya funciona de las API que todavía no están implementadas.
  const INTEGRATIONS = [
    { id: "whatsapp", name: "WhatsApp: botones y recordatorios", status: "Manual, disponible", color: "green", detail: "Abre WhatsApp con un mensaje preparado; una persona confirma el envío.",
      current: "Consultas, avisos y recordatorios abren wa.me. El botón público necesita el número de la agencia; las plantillas se editan en Mensajes.",
      options: ["Número de WhatsApp visible en el sitio", "Textos de los botones y plantillas de recordatorios", "Atención y envío manual desde el teléfono o WhatsApp Web"],
      steps: ["Cargá el número de la agencia en formato internacional (por ejemplo +54 9...).", "Guardá y abrí la web para probar el botón con tu propio teléfono.", "Editá las plantillas en Configuración → Mensajes; probá una consulta y confirmá el texto antes de enviarlo."],
      needs: "Un número activo de WhatsApp. Los mensajes no se envían solos.", link: "#/config?tab=mensajes", linkLabel: "Editar plantillas" },
    { id: "whatsapp_api", name: "WhatsApp Business Platform: envío automático", status: "Pendiente de desarrollo", color: "gray", detail: "No envía mensajes automáticos ni recibe respuestas por API.",
      current: "La aplicación no está conectada a la API de Meta. Los botones manuales siguen funcionando.",
      options: ["Recordatorios automáticos con plantillas aprobadas", "Registro de entregas y respuestas mediante webhooks", "Reglas de horario, consentimiento y frecuencia antes de cada envío"],
      steps: ["Definí qué mensajes querés automatizar y cuándo se enviarían.", "Prepará una cuenta de Meta Business y un número apto para la plataforma.", "Creá y aprobá las plantillas necesarias en Meta.", "Después hay que desarrollar, probar y activar el envío y los webhooks en Lake Motors. No pegues tokens en esta pantalla."],
      needs: "Cuenta de Meta Business, identificador del número, token protegido en Railway y plantillas aprobadas. Meta puede cobrar por mensajes.", docs: "https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/" },
    { id: "email", name: "Correo: avisos y recuperación de contraseña", status: "Pendiente de desarrollo", color: "gray", detail: "Todavía no se envían correos desde el sistema.",
      current: "La recuperación de acceso la realiza el administrador desde Usuarios; no hay envío de email.",
      options: ["Invitaciones y avisos por correo", "Recuperación de contraseña con enlaces de un solo uso", "Registro de entregas y errores"],
      steps: ["Elegí un proveedor de correo transaccional y verificá el dominio remitente.", "Definí qué avisos se enviarán y a quién.", "La conexión SMTP/API y la recuperación segura deben implementarse y probarse antes de cargar las credenciales en Railway."],
      needs: "Dominio de envío, proveedor, credenciales y dirección remitente. No guardes contraseñas de correo en una nota del CRM.", link: "#/config?tab=usuarios", linkLabel: "Gestionar usuarios" },
    { id: "marketplace", name: "Mercado Libre y portales de avisos", status: "Requiere conectar cuenta", color: "amber", detail: "Módulo de avisos disponible; se activa al autorizar la cuenta y configurar la aplicación en Railway.",
      current: "Mercado Libre tiene un módulo propio: comprueba datos de cada auto, publica y vincula avisos con confirmación de la API, permite pausar o reactivar y revisa cada minuto si un auto reservado, vendido o retirado debe pausarse. Otros portales siguen siendo manuales.",
      options: ["Publicar autos desde la ficha preparada", "Vincular un anuncio existente sin duplicarlo", "Pausar y reactivar con confirmación de Mercado Libre", "Ver errores de sincronización y estado del aviso"],
      steps: ["Completá fotos, precio, versión, dominio y VIN del auto.", "Solicitá acceso de desarrollador y verificá el paquete de publicaciones de vehículos en la cuenta.", "Configurá APP ID, Secret, clave de cifrado y URL de retorno en Railway; autorizá desde el módulo Mercado Libre.", "Elegí provincia, ciudad y categoría antes de publicar. Revisá la respuesta y el estado del aviso."],
      needs: "Cuenta de agencia y paquete de vehículos, aplicación aprobada, permiso OAuth y credenciales guardadas en Railway. La publicación puede consumir cupo; no ingreses tu contraseña en Lake Motors.", link: "#/mercado-libre", linkLabel: "Abrir Mercado Libre", docs: "https://developers.mercadolibre.com.ar/publica-vehiculos" },
    { id: "dnrpa", name: "DNRPA: dominio y verificación", status: "Registro manual", color: "amber", detail: "La inspección guarda número, fecha y comprobantes; no consulta registros oficiales.",
      current: "La ficha permite registrar controles internos y adjuntar documentos privados. Un ítem oficial exige número de comprobante para marcarlo verificado.",
      options: ["Informe de dominio", "Verificación física/policial", "Constancias y pendientes de documentación"],
      steps: ["Pedí el trámite correspondiente en el canal oficial; verificá su resultado.", "Abrí Stock → ficha de la unidad → Inspección o Documentos.", "Registrá fecha, número y resultado; adjuntá el comprobante. Una carga manual no equivale a una validación online."],
      needs: "Dominio de la unidad y comprobantes oficiales. Las tasas y requisitos dependen del trámite.", link: "#/stock?docs=1", linkLabel: "Ver documentación pendiente", docs: "https://www.dnrpa.gov.ar/portal_dnrpa/guia_tramites/informe_dominio.htm" },
    { id: "arca", name: "ARCA: facturación electrónica", status: "Pendiente de desarrollo", color: "gray", detail: "Los recibos de Lake Motors son internos; no son facturas electrónicas.",
      current: "Ventas y recibos quedan registrados en el CRM. La emisión fiscal debe hacerse por el sistema que use la agencia hasta implementar y validar ARCA.",
      options: ["Emitir comprobantes autorizados", "Guardar CAE, número y PDF asociados a la venta", "Conciliar anulaciones y notas de crédito"],
      steps: ["Definí con tu contador qué comprobantes corresponde emitir y para qué CUIT.", "Habilitá punto de venta y certificados para homologación/producción según ARCA.", "Implementá WSFEv1, probá en homologación y conciliá numeración y errores antes de emitir en producción."],
      needs: "CUIT, punto de venta, certificado y clave privada protegidos. No ingreses clave fiscal en esta pantalla.", docs: "https://www.arca.gob.ar/ws/documentacion/ws-factura-electronica.asp" },
    { id: "payments", name: "Pagos online", status: "Registro manual", color: "amber", detail: "La caja registra cobros; todavía no se generan enlaces de pago ni se concilian webhooks.",
      current: "Registrá cobros y cuotas en Caja. El pago en una plataforma externa no se acredita solo en el CRM.",
      options: ["Enlace de pago para señas o cuotas", "Confirmación por notificación del proveedor", "Conciliación e idempotencia para evitar cobros duplicados"],
      steps: ["Elegí el proveedor y definí qué conceptos se cobrarán online.", "Creá la integración y obtené credenciales de prueba y producción.", "Desarrollá el cobro y verificá webhooks firmados en pruebas antes de habilitarlo. Hasta entonces, registrá cada pago confirmado manualmente."],
      needs: "Cuenta del proveedor, comisiones y credenciales guardadas en Railway. Nunca marques una cuota pagada por el solo regreso del navegador.", link: "#/caja", linkLabel: "Ir a Caja", docs: "https://www.mercadopago.com.ar/developers/es/docs/checkout-pro-preferences/overview" }
  ];
  const integrationRows = s => INTEGRATIONS.map(i => `<tr><td><button type="button" class="int-open" data-int="${i.id}" aria-label="Abrir guía de ${x(i.name)}">${x(i.name)} <span aria-hidden="true">→</span></button></td><td>${L.badge(i.id === "whatsapp" && !s.business.whatsapp ? "Falta número público" : i.status, i.id === "whatsapp" && !s.business.whatsapp ? "amber" : i.color)}</td><td>${x(i.detail)}</td></tr>`).join("");
  const integrationGuide = (i, s) => {
    const list = (arr, tag) => `<${tag}>${arr.map(t => `<li>${x(t)}</li>`).join("")}</${tag}>`;
    const phone = i.id === "whatsapp" ? `<form class="int-phone form"><label class="fld full">Número de la agencia (formato internacional)<input name="whatsapp" type="tel" value="${x(s.business.whatsapp || "")}" placeholder="+54 9 342 555 1234" autocomplete="tel"></label><p class="form-err" role="alert"></p><button class="btn" type="submit">Guardar número</button></form>` : "";
    L.modal({ title: i.name, wide: true, body: `<div class="int-guide"><p>${L.badge(i.status, i.color)} <span class="muted">${x(i.detail)}</span></p><h3>Qué hace hoy</h3><p>${x(i.current)}</p><h3>Qué podrías configurar</h3>${list(i.options, "ul")}<h3>Pasos para ponerlo en marcha</h3>${list(i.steps, "ol")}<p class="alert warn"><b>Necesitás:</b> ${x(i.needs)}</p>${phone}<div class="actions">${i.link ? `<a class="btn ghost" data-close href="${i.link}">${x(i.linkLabel)}</a>` : ""}${i.docs ? `<a class="btn ghost" href="${x(i.docs)}" target="_blank" rel="noopener noreferrer">Documentación oficial ↗</a>` : ""}</div></div>`, actions: '<button class="btn ghost" data-close>Volver a integraciones</button>',
      onOpen: (m, close) => m.querySelector(".int-phone")?.addEventListener("submit", async ev => {
        ev.preventDefault(); const f = ev.currentTarget, btn = f.querySelector("button"), err = f.querySelector(".form-err"); err.textContent = ""; btn.disabled = true;
        try { await L.put("/api/settings/business", { value: { whatsapp: f.elements.whatsapp.value.trim() } }); await L.reloadMeta(); close(); L.toast("Número guardado. Probá el botón en el sitio público."); L.render(); }
        catch (e) { err.textContent = e.message; } finally { btn.disabled = false; }
      }) });
  };
  L.views.config = async r => {
    if (!L.can("settings")) return `<div class="empty">Solo el administrador puede modificar la configuración.</div>`;
    const tab = r.q.tab || "agencia";
    const s = await L.get("/api/settings"); L._set = s;
    let body = "";
    const b = s.business;
    if (tab === "agencia") body = `<form class="form card" data-key="business">
      <div class="logo-row"><img src="${x(b.logo_url)}" alt="Logo" class="logo-prev"><label class="btn small ghost upl">Cambiar logo<input type="file" accept="image/png,image/jpeg,image/webp" data-logo hidden></label></div>
      <div class="grid2">${fld("name", "Nombre comercial", b.name, { required: true })}${fld("legal_name", "Razón social / CUIT (para documentos)", b.legal_name)}
      ${fld("tagline", "Frase / slogan", b.tagline)}${fld("address", "Dirección", b.address)}${fld("city", "Localidad", b.city)}${fld("phone", "Teléfono", b.phone, { type: "tel" })}
      ${fld("whatsapp", "WhatsApp (formato internacional)", b.whatsapp, { ph: "+54 9 342 555 1234", hint: "Se usa en el botón de WhatsApp del sitio" })}${fld("email", "Email", b.email, { type: "email" })}
      ${fld("hours", "Horarios", b.hours, { ph: "Lun a Vie 9 a 18 · Sáb 9 a 13" })}${fld("instagram", "Instagram (enlace)", b.instagram, { type: "url" })}${fld("facebook", "Facebook (enlace)", b.facebook, { type: "url" })}
      ${fld("maps_url", "Enlace de Google Maps", b.maps_url, { type: "url" })}${fld("site_url", "Dominio del sitio (opcional)", b.site_url, { type: "url", hint: "Ej: https://www.lakemotors.com.ar — para enlaces y SEO" })}</div>
      ${fld("about", "Texto institucional (Nosotros)", b.about, { type: "textarea", full: true, rows: 4 })}<div class="form-actions"><button class="btn">Guardar</button></div></form>`;
    if (tab === "sitio") { const st = s.site; body = `<form class="form card" data-key="site"><div class="grid2">${fld("hero_title", "Título principal", st.hero_title)}${fld("hero_subtitle", "Subtítulo", st.hero_subtitle)}</div>
      ${fld("show_prices", "Mostrar precios en el sitio", st.show_prices, { type: "checkbox" })}${fld("show_reserved", "Mostrar unidades reservadas (con la etiqueta Reservado)", st.show_reserved, { type: "checkbox" })}${fld("show_vtv", "Mostrar \"VTV vigente hasta\" en la ficha (solo si está vigente)", st.show_vtv, { type: "checkbox" })}${fld("show_price_drop", "Mostrar \"Bajó de precio\" con el precio anterior tachado", st.show_price_drop !== false, { type: "checkbox" })}${fld("price_drop_days", "Días que se muestra la rebaja", st.price_drop_days || 30, { type: "number", min: 1, max: 180 })}${fld("show_tradein", "Página \"Vendé tu auto\" (pedidos de tasación con fotos)", st.show_tradein !== false, { type: "checkbox" })}
      ${fld("whatsapp_message", "Mensaje predeterminado de WhatsApp en la ficha", st.whatsapp_message, { full: true, hint: "{vehiculo} y {link} se reemplazan automáticamente" })}
      ${fld("footer_note", "Nota legal al pie", st.footer_note, { full: true })}<div class="form-actions"><button class="btn">Guardar</button> <a class="btn ghost" href="/" target="_blank" rel="noopener">Ver sitio ↗</a></div>
      <p class="muted small">Reglas de publicación: aparecen las unidades en estado "Publicado" (y "Reservado" si está activado). Al vender, la ficha muestra "Vendido" y deja de listarse. Nunca se publican costos, márgenes, precio mínimo, notas internas ni datos de clientes.</p></form>`; }
    if (tab === "comercial") { const c = s.commercial; body = `<form class="form card" data-key="commercial"><div class="grid3">
      ${fld("default_currency", "Moneda predeterminada", c.default_currency, { type: "select", empty: false, options: [["ARS", "Pesos"], ["USD", "Dólares"]] })}
      ${fld("reservation_days", "Días de vigencia de una reserva", c.reservation_days, { type: "number", step: 1, min: 1 })}
      ${fld("stale_days", "Días para considerar baja rotación", c.stale_days, { type: "number", step: 1, min: 7 })}
      ${fld("lead_response_hours", "Horas máximas para responder una consulta", c.lead_response_hours, { type: "number", step: 1, min: 1 })}
      ${fld("installment_alert_days", "Avisar cuotas que vencen en (días)", c.installment_alert_days, { type: "number", step: 1, min: 1 })}
      ${fld("late_fee_pct_monthly", "Recargo por mora sugerido (% mensual)", c.late_fee_pct_monthly, { type: "number", min: 0, hint: "0 = sin recargo. Lo define la agencia." })}
      ${fld("lead_assignment", "Consultas del sitio sin vendedor", c.lead_assignment || "manual", { type: "select", empty: false, options: [["manual", "Quedan sin asignar (las reparte alguien)"], ["rotacion", "Rotación automática entre vendedores activos"]] })}
      ${fld("commission_base", "Base de comisión de vendedores", c.commission_base, { type: "select", empty: false, options: [["margen", "Sobre la ganancia de la venta"], ["precio", "Sobre el precio de venta"]] })}
      ${fld("commission_default_pct", "Comisión predeterminada %", c.commission_default_pct, { type: "number", min: 0 })}
      ${fld("consignment_default_commission_pct", "Comisión de consignación predeterminada %", c.consignment_default_commission_pct, { type: "number", min: 0 })}
      ${fld("postsale_days", "Seguimiento posventa (días después de la entrega, separados por coma)", (c.postsale_days || []).join(", "), { hint: "Se crea una tarea por cada valor. Vacío = sin seguimiento automático." })}
      ${fld("doc_alert_days", "Avisar VTV por vencer con (días)", c.doc_alert_days || 30, { type: "number", step: 1, min: 1 })}</div>
      ${fld("financing_plans", "Planes de financiación para el simulador del sitio (uno por línea)", (c.financing_plans || []).map(p => `${p.name}; ${p.months}; ${p.coef}; ${p.min_down_pct}`).join("\n"), { type: "textarea", full: true, rows: 4, ph: "Ej: Banco X 12 cuotas; 12; 0,1012; 30", hint: "Formato: nombre; cantidad de cuotas; coeficiente (cuota ÷ monto financiado, lo informa el banco o la financiera); anticipo mínimo %. Vacío = el simulador no se muestra." })}
      ${fld("financing_note", "Aclaración del simulador", c.financing_note, { full: true })}
      ${fld("sale_contract_clauses", "Cláusulas del boleto de compraventa (se imprimen en el boleto; una por línea)", c.sale_contract_clauses, { type: "textarea", full: true, rows: 5, hint: "Vacío por defecto: el sistema no agrega texto legal. Te conviene que las redacte o revise tu asesor." })}
      ${fld("consignment_conditions", "Condiciones generales del acuerdo de consignación (se imprimen en el acuerdo)", c.consignment_conditions, { type: "textarea", full: true, rows: 4, hint: "Redactalas con tu asesor. El sistema no agrega cláusulas propias." })}
      <p class="muted small">El sistema no inventa tasas, recargos ni condiciones legales: todos los valores se definen acá o en cada operación.</p><div class="form-actions"><button class="btn">Guardar</button></div></form>`; }
    if (tab === "ubicaciones") body = `<form class="form card" data-locations><h3>Ubicaciones de vehículos</h3><p class="muted">Agregá un lugar por línea: Agencia, Galpón, Depósito, Taller externo, etc. Luego elegí el lugar desde la ficha de cada unidad. Renombrar o quitar un lugar de esta lista no cambia las fichas existentes.</p>${fld("locations", "Lugares (uno por línea)", (s.commercial.locations || []).join("\n"), { type: "textarea", full: true, rows: 8 })}<div class="form-actions"><button class="btn">Guardar ubicaciones</button></div></form>`;
    if (tab === "listas") { const l = s.lists; const ta = (k, label) => fld(k, label + " (una por línea)", (l[k] || []).join("\n"), { type: "textarea", rows: 6 });
      body = `<form class="form card" data-key="lists"><div class="grid2">${ta("expense_categories", "Categorías de gastos de unidades")}${ta("general_categories", "Categorías de ingresos/egresos generales")}${ta("payment_methods", "Medios de pago")}${ta("lead_sources", "Orígenes de consultas")}${ta("lost_reasons", "Motivos de descarte")}${ta("delivery_checklist", "Checklist de entrega (se crea en cada venta)")}${ta("transfer_steps", "Pasos del trámite de transferencia (se crean en cada venta)")}</div>
      ${ta("features", "Equipamiento sugerido")}<div class="form-actions"><button class="btn">Guardar</button></div></form>`; }
    if (tab === "mensajes") { const ms = s.messages || {};
      body = `<form class="form card" data-key="messages"><p class="muted">Plantillas para los botones de WhatsApp del panel. Variables disponibles: <code>{nombre}</code> (primer nombre del cliente), <code>{agencia}</code>, <code>{vehiculo}</code>, <code>{link}</code>, <code>{detalle}</code> y <code>{total}</code> (cuotas). El mensaje siempre se abre en WhatsApp para revisarlo antes de enviar.</p>
        ${fld("saludo", "Saludo general (ficha del cliente)", ms.saludo, { type: "textarea", full: true, rows: 2 })}
        ${fld("consulta", "Respuesta a una consulta por una unidad", ms.consulta, { type: "textarea", full: true, rows: 2 })}
        ${fld("unidad_nueva", "Aviso de unidad nueva a interesados", ms.unidad_nueva, { type: "textarea", full: true, rows: 2 })}
        ${fld("encuesta", "Encuesta de satisfacción posventa (usa {link})", ms.encuesta, { type: "textarea", full: true, rows: 2 })}
        ${fld("baja_precio", "Aviso de baja de precio a interesados (usa {precio})", ms.baja_precio, { type: "textarea", full: true, rows: 2 })}
        ${fld("recordatorio_cuota", "Recordatorio de cuotas", ms.recordatorio_cuota, { type: "textarea", full: true, rows: 2 })}
        ${fld("reserva", "Aviso de vencimiento de reserva", ms.reserva, { type: "textarea", full: true, rows: 2 })}
        ${fld("portal", "Invitación al portal del cliente", ms.portal, { type: "textarea", full: true, rows: 2 })}
        <div class="form-actions"><button class="btn">Guardar</button></div></form>`; }
    if (tab === "checklist") body = `<div class="card"><p class="muted">Ítems que se crean en cada inspección. Tipo: <b>manual</b> (dato cargado), <b>interna</b> (revisión de la agencia), <b>oficial</b> (organismo externo: exige N° de comprobante para darlo por verificado).</p>
      <div id="ckl">${s.checklist.map(it => ckRow(it)).join("")}</div><button class="link" data-add-ck>+ Agregar ítem</button><div class="form-actions"><button class="btn" data-save-ck>Guardar checklist</button></div></div>`;
    if (tab === "usuarios") { const u = await L.get("/api/users"); L._users = u.rows;
      body = `<div class="card"><div class="card-head"><h3>Usuarios</h3><button class="btn small" data-new-user>+ Usuario</button></div>
        ${L.table(u.rows, [{ l: "Nombre", f: z => `<strong>${x(z.name)}</strong>${z.email.endsWith("@demo.lake") ? ' <span class="badge demo">DEMO</span>' : ""}<br><small>${x(z.email)}</small>` }, { l: "Rol", f: z => x(L.meta.enums.roles[z.role] || z.role) }, { l: "Comisión", f: z => z.commission_pct !== null ? z.commission_pct + "%" : "—" }, { l: "Último ingreso", f: z => L.dt(z.last_login_at) }, { l: "Estado", f: z => z.active ? L.badge("Activo", "green") : L.badge("Inactivo", "gray") }, { l: "", f: z => `<button class="link small" data-edit-user="${z.id}">Editar</button>` }])}
        <h4>Permisos por rol</h4><ul class="small"><li><b>Propietario / Administrador:</b> todo, incluida configuración, usuarios y respaldos.</li><li><b>Personal administrativo:</b> stock con costos, caja, cuotas, proveedores, reportes financieros y auditoría. No configura usuarios.</li><li><b>Vendedor:</b> stock sin costos ni precio mínimo, clientes, consultas propias, reservas y ventas propias. No ve caja ni márgenes.</li></ul>
        <p class="muted small">Recuperación de acceso: el administrador restablece la contraseña desde "Editar" (el usuario debe cambiarla al ingresar). No hay recuperación por email porque no hay un servicio de correo configurado.</p></div>`; }
    if (tab === "respaldo") { const bk = await L.get("/api/backups");
      body = `<div class="card"><h3>Respaldo de tus datos</h3><p>La base de clientes, stock, ventas y cuotas está en <code>/data/autos-crm.db</code>. Las fotos y documentos están en <code>/data/uploads</code>. Es un volumen persistente en la nube de Railway.</p>
        <p>La aplicación guarda <b>una copia diaria de la base</b> en <code>/data/backups</code> (conserva las últimas 14), además de una copia antes de cada migración. Estas copias están en el <b>mismo volumen</b> y no protegen si se pierde ese volumen.</p>
        <p class="alert warn">Antes de cargar datos reales y luego al menos cada semana, descargá el <b>respaldo completo</b>, guardalo en otro lugar seguro y comprobá que el archivo se abra. Incluye la base, las fotos y los documentos. No lo subas a un repositorio público ni lo compartas: contiene información privada de clientes.</p>
        <p class="muted small">${bk.last_full_requested_at ? `Última descarga solicitada desde el panel: ${new Date(bk.last_full_requested_at).toLocaleString("es-AR")}. Comprobá que el archivo esté guardado fuera de Railway.` : "No hay ninguna descarga completa registrada. El servidor no puede verificar si el archivo llegó a tu computadora o nube personal."}</p>
        <div class="actions"><a class="btn" href="/api/backup/full">Descargar respaldo completo (.tar.gz)</a><a class="btn ghost" href="/api/backup">Solo la base (.db)</a><button class="btn ghost" data-mkbk>Crear respaldo en el servidor</button><a class="btn ghost" href="/api/backup/legacy">Descargar datos de la versión anterior (JSON)</a></div>
        <h4>Respaldos en el servidor</h4>${L.table(bk.rows, [{ l: "Archivo", k: "name" }, { l: "Fecha", f: z => new Date(z.at).toLocaleString("es-AR") }, { l: "Tamaño", cls: "r", f: z => Math.round(z.size / 1024) + " KB" }], { empty: "Sin respaldos." })}
        <h4>Cómo restaurar</h4><ol class="small"><li>Abrí el respaldo completo (.tar.gz, se abre con 7-Zip): adentro están <code>autos-crm.db</code> y la carpeta <code>uploads</code> con fotos y documentos.</li><li>En Railway, detené el servicio y reemplazá <code>/data/autos-crm.db</code> y <code>/data/uploads</code> por los del respaldo.</li><li>Iniciá el servicio. Ver README → "Respaldo y recuperación".</li></ol>
        <p class="muted small">Las copias nativas del volumen de Railway no están activadas en este proyecto; requieren un plan compatible. La descarga completa de la aplicación funciona con el plan actual.</p></div>`; }
    if (tab === "demo") body = `<div class="card"><h3>Datos de demostración</h3>
      <p>Cargan unidades, clientes, consultas, una reserva, una venta con usado en parte de pago y plan de cuotas, gastos y movimientos ficticios, todos marcados <span class="badge demo">DEMO</span>. También crean dos usuarios de prueba: <code>vendedor@demo.lake</code> y <code>administrativo@demo.lake</code> (contraseña <code>demo1234</code>).</p>
      <p>Estado: ${s.demo.loaded ? L.badge("Cargados", "amber") : L.badge("No cargados", "gray")}</p>
      <div class="actions">${s.demo.loaded ? `<button class="btn danger" data-demo-clear>Eliminar datos de demostración</button>` : `<button class="btn" data-demo-load>Cargar datos de demostración</button>`}</div>
      <p class="muted small">Eliminar la demo borra solo los registros DEMO y desactiva los usuarios de prueba. Si alguna operación real usa un dato demo, no se borra nada y se avisa.</p></div>`;
    if (tab === "integraciones") body = `<div class="card"><h3>Estado de integraciones</h3><p class="muted">Tocá cada servicio para ver qué funciona, qué se puede configurar y los pasos. Las conexiones pendientes no se activan hasta implementar y probar su API.</p><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Servicio</th><th>Estado</th><th>Detalle</th></tr></thead><tbody>${integrationRows(s)}</tbody></table></div></div>`;
    return `<div class="page"><div class="page-head"><h1>Configuración</h1></div><nav class="tabs">${CTABS.map(([k, l]) => `<a href="#/config?tab=${k}" class="${tab === k ? "on" : ""}">${l}</a>`).join("")}</nav>${body}</div>`;
  };
  const ckRow = (it = ["Otros", "", "interna"]) => `<div class="grid3 ck-row"><input value="${x(it[0])}" data-c="0" aria-label="Sección"><input value="${x(it[1])}" data-c="1" aria-label="Ítem"><div class="row"><select data-c="2" aria-label="Tipo">${["manual", "interna", "oficial"].map(z => `<option ${it[2] === z ? "selected" : ""}>${z}</option>`).join("")}</select><button class="icon-btn sm" data-rm aria-label="Quitar">✕</button></div></div>`;
  L.views.config.after = m => {
    const s = L._set;
    $$("form[data-key]", m).forEach(f => f.addEventListener("submit", async e => {
      e.preventDefault(); const key = f.dataset.key; let v = L.formData(f);
      if (key === "lists") Object.keys(v).forEach(k => { v[k] = String(v[k]).split("\n").map(z => z.trim()).filter(Boolean); });
      if (key === "commercial" && "locations" in v) v.locations = String(v.locations).split("\n").map(z => z.trim()).filter(Boolean);
      try { await L.put("/api/settings/" + key, { value: v }); await L.reloadMeta(); L.toast("Configuración guardada"); L.render(); } catch (ex) { L.fail(ex); }
    }));
    $("[data-locations]", m)?.addEventListener("submit", async e => {
      e.preventDefault(); const input = e.currentTarget.elements.locations;
      const locations = [...new Set(input.value.split("\n").map(z => z.trim()).filter(Boolean))];
      if (!locations.length) return L.toast("Agregá por lo menos una ubicación", "err");
      try { await L.put("/api/settings/commercial", { value: { locations } }); await L.reloadMeta(); L.toast("Ubicaciones guardadas"); L.render(); } catch (ex) { L.fail(ex); }
    });
    $("[data-logo]", m)?.addEventListener("change", async e => { try { const img = await L.resizeImage(e.target.files[0], 512, 0.9); await L.post("/api/settings/logo", { data: img.data }); await L.reloadMeta(); L.toast("Logo actualizado"); location.reload(); } catch (ex) { L.fail(ex); } });
    $("[data-add-ck]", m)?.addEventListener("click", () => $("#ckl", m).insertAdjacentHTML("beforeend", ckRow()));
    $("#ckl", m)?.addEventListener("click", e => { if (e.target.closest("[data-rm]")) e.target.closest(".ck-row").remove(); });
    $("[data-save-ck]", m)?.addEventListener("click", async () => {
      const value = $$(".ck-row", m).map(r => [0, 1, 2].map(i => $(`[data-c="${i}"]`, r).value.trim())).filter(r => r[1]);
      try { await L.put("/api/settings/checklist", { value }); L.toast("Checklist guardado. Se aplica a las nuevas inspecciones."); } catch (ex) { L.fail(ex); }
    });
    const userForm = (u = {}) => L.formModal({ title: u.id ? "Editar usuario" : "Nuevo usuario", fields: `<div class="grid2">${fld("name", "Nombre", u.name, { required: true })}${u.id ? `<p>Email: <b>${x(u.email)}</b></p>` : fld("email", "Email (usuario)", "", { type: "email", required: true })}
      ${fld("role", "Rol", u.role || "vendedor", { type: "select", empty: false, options: Object.entries(L.meta.enums.roles) })}${fld("phone", "Teléfono", u.phone, { type: "tel" })}${fld("commission_pct", "Comisión %", u.commission_pct, { type: "number", min: 0 })}
      ${fld("password", u.id ? "Nueva contraseña (dejar vacío para no cambiar)" : "Contraseña inicial", "", { type: "password", required: !u.id, ac: "new-password", hint: "Mínimo 8 caracteres. Deberá cambiarla al ingresar." })}
      ${u.id ? fld("active", "Usuario activo", u.active, { type: "checkbox" }) : ""}</div>`,
      submit: async d => { if (!d.password) delete d.password; if (u.id) await L.put("/api/users/" + u.id, d); else await L.post("/api/users", d); await L.reloadMeta(); L.toast("Usuario guardado"); L.render(); } });
    $("[data-new-user]", m)?.addEventListener("click", () => userForm());
    $$("[data-edit-user]", m).forEach(b => b.addEventListener("click", () => userForm(L._users.find(u => u.id === Number(b.dataset.editUser)))));
    $$("[data-int]", m).forEach(b => b.addEventListener("click", () => integrationGuide(INTEGRATIONS.find(i => i.id === b.dataset.int), s)));
    $("[data-mkbk]", m)?.addEventListener("click", () => L.post("/api/backups").then(r => { L.toast("Respaldo creado: " + r.name); L.render(); }, L.fail));
    $("[data-demo-load]", m)?.addEventListener("click", async () => {
      if (!await L.confirm("Se cargarán datos ficticios marcados como DEMO, visibles también en el sitio público hasta que los elimines.", { ok: "Cargar demo" })) return;
      try { await L.post("/api/demo/load"); await L.reloadMeta(); L.toast("Datos de demostración cargados"); location.reload(); } catch (ex) { L.fail(ex); }
    });
    $("[data-demo-clear]", m)?.addEventListener("click", async () => {
      if (!await L.confirm("Se eliminarán TODOS los registros DEMO (unidades, fotos, clientes, operaciones y movimientos de prueba). Los datos reales no se tocan.", { danger: true, ok: "Eliminar demo" })) return;
      try { const r = await L.post("/api/demo/clear"); await L.reloadMeta(); L.toast(`Demo eliminada: ${r.removed.vehicles} unidades, ${r.removed.customers} clientes`); location.reload(); } catch (ex) { L.fail(ex); }
    });
    void s;
  };
})(window.L);
