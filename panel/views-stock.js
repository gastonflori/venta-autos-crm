/* Vistas: login, contraseña, inicio, stock, ingreso y ficha del vehículo */
"use strict";
(function (L) {
  const { x, fld, money, date, $, $$ } = L;
  let catalog = null;
  const loadCatalog = async () => catalog || (catalog = await fetch("/data/vehiculos-ar.json").then(r => r.json()).catch(() => ({})));

  // ---------- Login ----------
  L.views.login = async () => {
    document.body.innerHTML = `<div class="login-page"><form class="login-card" novalidate>
      <img src="/assets/logo-web.png" alt="Lake Motors" width="96" height="96"><h1>Panel interno</h1><p class="muted">Ingresá con tu usuario de la agencia</p>
      <label class="fld full">Email<input type="email" name="email" required autocomplete="username"></label>
      <label class="fld full">Contraseña<input type="password" name="password" required autocomplete="current-password"></label>
      <p class="form-err" role="alert"></p><button class="btn block" type="submit">Ingresar</button>
      <p class="muted small">Acceso para el personal de la agencia. ¿Sos cliente? <a href="/mi-cuenta">Entrá a Mi cuenta</a>.</p>
      <a class="muted small" href="/">← Ir al sitio público</a></form></div><div id="toasts"></div>`;
    const f = $(".login-card");
    f.addEventListener("submit", async e => {
      e.preventDefault(); const d = L.formData(f); const err = $(".form-err", f);
      if (!d.email || !d.password) { err.textContent = "Completá email y contraseña"; return; }
      try {
        await L.post("/api/auth/login", d);
        await L.reloadMeta();
        location.hash = L.user.must_change_password ? "#/clave" : "#/"; L.render();
      } catch (ex) { err.textContent = ex.message; }
    });
  };
  L.views.clave = async () => `<div class="page narrow"><h1>Cambiar contraseña</h1>
    ${L.user.must_change_password ? `<p class="alert warn">Por seguridad, cambiá la contraseña inicial antes de continuar.</p>` : ""}
    <form class="card form" id="pwf" novalidate>${fld("current", "Contraseña actual", "", { type: "password", required: true, full: true, ac: "current-password" })}
    ${fld("password", "Nueva contraseña (mínimo 8 caracteres)", "", { type: "password", required: true, full: true, ac: "new-password" })}
    ${fld("password2", "Repetir nueva contraseña", "", { type: "password", required: true, full: true, ac: "new-password" })}
    <p class="form-err" role="alert"></p><button class="btn">Guardar</button></form></div>`;
  L.views.clave.after = m => $("#pwf", m).addEventListener("submit", async e => {
    e.preventDefault(); const d = L.formData(e.target); const err = $(".form-err", e.target);
    if (d.password !== d.password2) { err.textContent = "Las contraseñas no coinciden"; return; }
    try { await L.post("/api/auth/password", d); L.user.must_change_password = false; L.toast("Contraseña actualizada"); location.hash = "#/"; } catch (ex) { err.textContent = ex.message; }
  });

  // ---------- Inicio ----------
  const periods = () => ({ mes: [L.today().slice(0, 8) + "01", L.today()], "30d": [L.today(-30), L.today()], anio: [L.today().slice(0, 5) + "01-01", L.today()] });
  L.views.inicio = async r => {
    const per = r.q.p || "30d"; const [from, to] = periods()[per] || periods()["30d"];
    const d = await L.get("/api/dashboard" + L.qs({ from, to })); L._counts = d;
    const fin = L.can("reports.financial");
    const kpi = (label, value, link, note = "", kind = "") => `<a class="kpi ${kind}" href="${link}"><span>${x(label)}</span><strong>${value}</strong>${note ? `<small>${note}</small>` : ""}</a>`;
    const c = d.counts;
    return `<div class="page">
      <div class="page-head"><div><h1>Hola, ${x(L.user.name.split(" ")[0])}</h1><p class="muted">${new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" })}</p></div>
        <div class="seg" role="group" aria-label="Período">${[["mes", "Este mes"], ["30d", "Últimos 30 días"], ["anio", "Este año"]].map(([k, l]) => `<button class="${per === k ? "on" : ""}" data-p="${k}">${l}</button>`).join("")}</div></div>
      ${d.alerts.length ? `<div class="alerts">${d.alerts.map(a => `<a class="alert-item ${a.level}" href="${a.link}"><span class="dot"></span>${x(a.text)}<span class="go">Ver →</span></a>`).join("")}</div>` : `<div class="alert ok">Todo al día: no hay alertas pendientes.</div>`}
      ${d.me ? `<h2 class="sec">Mi rendimiento <small class="muted">en el período</small></h2><div class="kpis">
        ${kpi("Consultas asignadas", d.me.leads, "#/consultas?assigned=me", `${d.me.answered} respondidas`)}
        ${kpi(`Respondidas en menos de ${d.me.response_hours} h`, d.me.on_time_pct === null ? "—" : d.me.on_time_pct + "%", "#/consultas?unanswered=1", "", d.me.on_time_pct !== null && d.me.on_time_pct < 70 ? "warn" : "")}
        ${kpi("Mis ventas", d.me.sales, "#/operaciones?tab=ventas", Object.entries(d.me.sales_by_currency).map(([k, v]) => money(v, k)).join(" · ") || "Sin ventas")}
        ${kpi("Comisiones a cobrar", L.moneyMap(d.me.commissions_pending, "$ 0"), "#/operaciones?tab=ventas", "Según lo registrado en cuentas por pagar")}
      </div>` : ""}
      <h2 class="sec">Stock</h2>
      <div class="kpis">
        ${kpi("En preparación", (c.ingresado + c.revision + c.preparacion), "#/stock?status=ingresado,revision,preparacion", `${c.ingresado} ingresadas · ${c.revision} en revisión`)}
        ${kpi("Listas para publicar", c.listo, "#/stock?status=listo")}
        ${kpi("Publicadas", c.publicado, "#/stock?status=publicado")}
        ${kpi("Reservadas", c.reservado, "#/stock?status=reservado", d.reservations.expiring ? `${d.reservations.expiring} por vencer` : "")}
        ${kpi("Vendidas sin entregar", c.vendido, "#/stock?status=vendido")}
        ${kpi("Entregadas", c.entregado, "#/stock?status=entregado")}
        ${kpi("Publicación incompleta", d.incomplete_publications, "#/stock?incomplete=1", "", d.incomplete_publications ? "warn" : "")}
        ${kpi(`Más de ${d.stale_days} días`, d.stale_units, "#/stock?stale=1", "Baja rotación", d.stale_units ? "warn" : "")}
      </div>
      ${fin ? `<h2 class="sec">Dinero</h2><div class="kpis">
        ${kpi("Capital invertido en stock propio", L.moneyMap(d.stock_investment), "#/reportes?r=stock", "Costo + preparación (excluye consignaciones)")}
        ${kpi("Costos de preparación en stock", L.moneyMap(d.preparation_costs), "#/reportes?r=preparacion")}
        ${kpi("Margen estimado (disponibles)", L.moneyMap(d.estimated_margin_available), "#/stock?status=listo,publicado", "Precio de lista − costos")}
        ${kpi("Ventas del período", `${d.sales.count}`, `#/operaciones?tab=ventas&from=${from}&to=${to}`, Object.entries(d.sales.by_currency).map(([k, v]) => `Acordado ${money(v.agreed, k)}`).join(" · ") || "Sin ventas")}
        ${kpi("Ganancia de ventas cerradas", Object.entries(d.sales.by_currency).map(([k, v]) => money(v.margin, k)).join(" · ") || "—", `#/reportes?r=ventas&from=${from}&to=${to}`, "Resultado de gestión, no contable")}
        ${kpi("Cobrado en el período", Object.entries(d.cash || {}).map(([k, v]) => money(v.ingresos, k)).join(" · ") || "—", `#/caja?type=ingreso&from=${from}&to=${to}`, "Dinero que entró a caja")}
        ${kpi("Pagado en el período", Object.entries(d.cash || {}).map(([k, v]) => money(v.egresos, k)).join(" · ") || "—", `#/caja?type=egreso&from=${from}&to=${to}`)}
        ${kpi("Cuentas por cobrar", L.moneyMap(d.receivables, "$ 0"), "#/cuotas?tab=saldos")}
        ${kpi("Cuentas por pagar", L.moneyMap(d.payables, "$ 0"), "#/caja?tab=pagar")}
      </div>` : ""}
      <h2 class="sec">Comercial</h2>
      <div class="kpis">
        ${kpi("Consultas sin responder", d.leads.unanswered, "#/consultas?unanswered=1", d.leads.late ? `${d.leads.late} atrasadas` : "", d.leads.late ? "danger" : "")}
        ${kpi("Seguimientos para hoy", d.leads.followups_due, "#/consultas?followup=1")}
        ${kpi("Oportunidades abiertas", d.leads.open, "#/consultas")}
        ${d.installments ? kpi("Cuotas vencidas", d.installments.overdue.count, "#/cuotas?filter=vencidas", L.moneyMap(d.installments.overdue.by_currency, ""), d.installments.overdue.count ? "danger" : "") : ""}
        ${d.installments ? kpi(`Cuotas a ${d.installments.alert_days} días`, d.installments.due_soon.count, "#/cuotas?filter=proximas", L.moneyMap(d.installments.due_soon.by_currency, "")) : ""}
        ${kpi("Reservas activas", d.reservations.active, "#/operaciones?tab=reservas", d.reservations.expired ? `${d.reservations.expired} vencidas` : "")}
        ${kpi("Tareas pendientes", d.tasks.open, "#/agenda", `${d.tasks.overdue} vencidas · ${d.tasks.today} hoy`, d.tasks.overdue ? "warn" : "")}
      </div>
      <div class="cols2">
        <div class="card"><div class="card-head"><h3>Próximos 7 días</h3><a href="#/agenda">Ver agenda</a></div>${weekList(d.week || [])}</div>
        <div class="card"><div class="card-head"><h3>Actividad reciente</h3>${L.can("audit.read") ? `<a href="#/actividad">Ver todo</a>` : ""}</div>
          <ul class="list">${d.recent.map(a => `<li><small class="muted">${L.ago(a.at)} · ${x(a.user_name || "")}</small><br>${x(a.summary)}</li>`).join("") || "<li class='muted'>Sin actividad.</li>"}</ul></div>
      </div>
      ${fin && d.accounts?.length ? `<div class="card"><div class="card-head"><h3>Saldos de caja</h3><a href="#/caja">Ir a caja</a></div><div class="acc-row">${d.accounts.map(a => `<div><small>${x(a.name)}</small><strong>${money(a.balance, a.currency)}</strong></div>`).join("")}</div></div>` : ""}
    </div>`;
  };
  const WK = { tarea: ["✅", "Tarea"], entrega: ["🔑", "Entrega"], reserva: ["📌", "Reserva"], cuota: ["💵", "Cuota"], vtv: ["🧾", "VTV"], consignacion: ["🤝", "Consignación"] };
  function weekList(items) {
    if (!items.length) return `<p class="muted">Nada programado ni por vencer en los próximos 7 días.</p>`;
    const today = L.today(); const tom = new Date(Date.now() - 3 * 3600000 + 86400000).toISOString().slice(0, 10);
    const label = dt => dt < today ? "Atrasado" : dt === today ? "Hoy" : dt === tom ? "Mañana" : new Date(dt + "T12:00:00").toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "numeric" });
    const groups = []; for (const it of items) { const k = it.date < today ? "0" : it.date; let g = groups.find(z => z.k === k); if (!g) groups.push(g = { k, label: label(it.date), items: [] }); g.items.push(it); }
    return groups.map(g => `<h4 class="wk-day ${g.k === "0" ? "neg" : ""}">${x(g.label)}</h4><ul class="list wk">${g.items.map(it => `<li><a href="${x(it.link)}"><span class="wk-ic" title="${x(WK[it.kind]?.[1] || "")}">${WK[it.kind]?.[0] || "•"}</span>${it.time ? `<b>${x(it.time)}</b> ` : ""}${x(it.text)}${it.late && g.k !== "0" ? ` <span class="neg">(atrasado)</span>` : ""}${it.detail ? `<br><small class="muted">${x(it.detail)}</small>` : ""}</a></li>`).join("")}</ul>`).join("");
  }
  L.views.inicio.after = m => $$("[data-p]", m).forEach(b => b.addEventListener("click", () => L.setQuery({ p: b.dataset.p })));

  // ---------- Tablero de preparación (del ingreso a "listo para publicar") ----------
  const RECON_COLS = [["ingresado", "Ingresadas"], ["revision", "En revisión"], ["preparacion", "En preparación"], ["listo", "Listas para publicar"]];
  const RECON_NEXT = { ingresado: "revision", revision: "preparacion", preparacion: "listo", listo: "publicado" };
  L.views.preparacion = async () => {
    const d = await L.get("/api/recon"); L._recon = d.rows; const lim = 7;
    const card = v => `<div class="rc-card ${v.days_in_status > lim ? "late" : ""}"><a href="#/vehiculo/${v.id}"><b>${x(v.code)}</b> ${x(v.title)} ${v.year || ""}</a>
      <small class="muted">${x(v.plate || "s/dominio")}${v.location ? " · " + x(v.location) : ""}</small>
      <div class="rc-meta"><span class="${v.days_in_status > lim ? "neg" : ""}" title="Días en este estado">⏱ ${v.days_in_status} d</span>${v.days_in_stock !== null ? `<span title="Días desde el ingreso">📅 ${v.days_in_stock} d</span>` : ""}
        <span title="Tareas abiertas">✅ ${v.open_tasks}${v.late_tasks ? ` <b class="neg">(${v.late_tasks} atrasada${v.late_tasks > 1 ? "s" : ""})</b>` : ""}</span><span title="Fotos públicas">📷 ${v.public_photos}</span>
        ${v.inspection ? `<span>🔎 ${x({ pendiente: "Insp. pendiente", aprobado: "Insp. aprobada", con_observaciones: "Insp. con obs.", rechazado: "Insp. rechazada" }[v.inspection] || v.inspection)}</span>` : `<span class="warn-t">🔎 Sin inspección</span>`}
        ${v.prep_costs !== undefined && v.prep_costs ? `<span>💲 ${money(v.prep_costs, v.currency)}</span>` : ""}</div>
      ${v.status === "listo" && v.issues.length ? `<small class="warn-t">Falta: ${x(v.issues.join(" · "))}</small>` : ""}
      ${L.can("vehicles.status") || L.can("vehicles.write") ? `<button class="btn small ${v.status === "listo" ? "" : "ghost"}" data-rc-next="${v.id}">${v.status === "listo" ? "Publicar" : "Pasar a " + x(L.meta.enums.vehicle_statuses[RECON_NEXT[v.status]])} →</button>` : ""}</div>`;
    return `<div class="page wide"><div class="page-head"><div><a class="back" href="#/stock">← Stock</a><h1>Tablero de preparación</h1>
      <p class="muted">${d.rows.length} unidad(es) todavía no publicadas${d.avg_days_to_publish !== null ? ` · promedio del ingreso a la publicación: <b>${d.avg_days_to_publish} días</b> (últimos 90 días, ${d.published_last_90} unidades)` : ""}. En rojo: más de ${lim} días en el mismo estado.</p></div></div>
      <div class="recon">${RECON_COLS.map(([k, l]) => { const list = d.rows.filter(v => v.status === k); return `<section class="rc-col"><h3>${l} <small>${list.length}</small></h3>${list.map(card).join("") || `<p class="muted small">Sin unidades.</p>`}</section>`; }).join("")}</div></div>`;
  };
  L.views.preparacion.after = m => $$("[data-rc-next]", m).forEach(b => b.addEventListener("click", async () => {
    const v = L._recon.find(z => z.id === Number(b.dataset.rcNext)); const to = RECON_NEXT[v.status];
    try { await L.post(`/api/vehicles/${v.id}/status`, { status: to }); L.toast(`${v.code}: ${L.meta.enums.vehicle_statuses[to]}`); L.render(); }
    catch (e) {
      if (e.details?.can_force && await L.confirm(`${x(e.message)}<br><br>¿Publicar igual?`, { ok: "Publicar igual" })) { await L.post(`/api/vehicles/${v.id}/status`, { status: to, force: true }).then(() => { L.toast("Publicado"); L.render(); }, L.fail); }
      else if (!e.details?.can_force) L.fail(e);
    }
  }));

  // ---------- Stock ----------
  L.views.stock = async r => {
    const q = r.q;
    const d = await L.get("/api/vehicles" + L.qs({ status: q.status || (q.incomplete || q.stale || q.deleted || q.docs || q.cold ? "" : "stock"), q: q.q, origin: q.origin, incomplete: q.incomplete, stale: q.stale, deleted: q.deleted, docs: q.docs, cold: q.cold, paginate: 1, page: q.page || 1 }));
    const st = L.meta.enums.vehicle_statuses;
    const chips = [["stock", "En stock"], ["ingresado,revision,preparacion", "En preparación"], ["listo", "Listos"], ["publicado", "Publicados"], ["reservado", "Reservados"], ["vendido", "Vendidos"], ["entregado", "Entregados"], ["retirado", "Retirados"]];
    const cur = q.status || (q.incomplete || q.stale || q.deleted || q.docs || q.cold ? "" : "stock");
    L._stock = d.rows;
    const costs = L.can("vehicles.costs");
    return `<div class="page">
      <div class="page-head"><h1>Stock de vehículos</h1><div class="actions">
        ${L.can("vehicles.write") ? `<a class="btn" href="#/ingreso">+ Ingresar unidad</a><button class="btn ghost" data-import>Importar CSV</button>` : ""}
        <a class="btn ghost" href="/api/vehicles/export" download>Exportar CSV</a><a class="btn ghost" href="#/preparacion">Tablero de preparación</a></div></div>
      <div class="filters-bar">
        <input type="search" id="sq" placeholder="Marca, modelo, dominio, VIN, código o consignante" value="${x(q.q || "")}" aria-label="Buscar en stock">
        <select id="so" aria-label="Origen"><option value="">Todos los orígenes</option>${Object.entries(L.meta.enums.origins).map(([k, l]) => `<option value="${k}" ${q.origin === k ? "selected" : ""}>${l}</option>`).join("")}</select>
      </div>
      <div class="chips">${chips.map(([k, l]) => `<button class="chip ${cur === k || (k.includes(",") && k.split(",").includes(cur)) ? "on" : ""}" data-st="${k}">${l}</button>`).join("")}
        <button class="chip ${q.incomplete ? "on" : ""}" data-flag="incomplete">Publicación incompleta</button><button class="chip ${q.stale ? "on" : ""}" data-flag="stale">Baja rotación</button><button class="chip ${q.cold ? "on" : ""}" data-flag="cold" title="Publicadas hace 15 días o más sin consultas recientes">Sin consultas (15 d)</button><button class="chip ${q.docs ? "on" : ""}" data-flag="docs">Documentación / VTV</button>
        ${L.can("vehicles.status") ? `<button class="chip ${q.deleted ? "on" : ""}" data-flag="deleted">Dados de baja</button>` : ""}</div>
      <p class="muted small">${d.total} unidad(es) · página ${d.page} de ${d.pages}</p>
      ${L.table(d.rows, [
        { l: "", cls: "thumb-col", f: v => v.main_photo ? `<img class="thumb" src="${x(v.main_photo)}" alt="" loading="lazy">` : `<div class="thumb ph">Sin foto</div>` },
        { l: "Unidad", f: v => `<strong>${x(v.brand)} ${x(v.model)}</strong> ${x(v.version || "")}${L.demo(v)}<br><small class="muted">${x(v.code)} · ${v.year || "s/año"} · ${v.km !== null ? L.num(v.km) + " km" : "s/km"} · ${x(v.plate || "s/dominio")}</small>${(v.doc_issues || []).length || v.docs_pending ? `<br><small class="warn-t" title="${x([...(v.doc_issues || []), v.docs_pending].filter(Boolean).join(" · "))}">📄 Documentación pendiente${(v.doc_issues || []).length ? ` (${v.doc_issues.length})` : ""}</small>` : ""}` },
        { l: "Estado", f: v => L.vstatus(v.status) + (v.publication_issues.length && ["listo", "publicado", "reservado"].includes(v.status) ? `<br><small class="warn-t" title="${x(v.publication_issues.join("; "))}">⚠ ${v.publication_issues.length} pendiente(s)</small>` : "") },
        { l: "Origen", f: v => x(v.origin_label) + (v.owner ? `<br><small class="muted">${x(v.owner.name)}</small>` : "") },
        { l: "Días", cls: "r", f: v => `<span class="${v.days_in_stock >= L.meta.settings.commercial.stale_days && !["vendido", "entregado"].includes(v.status) ? "warn-t" : ""}">${v.days_in_stock ?? "—"}</span>` },
        { l: "Precio", cls: "r", f: v => money(v.list_price, v.currency) },
        ...(costs ? [{ l: "Costo total", cls: "r", f: v => money(v.economics.total_cost, v.currency) }, { l: "Margen est.", cls: "r", f: v => v.economics.estimated_margin === null ? "—" : `<span class="${v.economics.estimated_margin < 0 ? "neg" : ""}">${money(v.economics.estimated_margin, v.currency)}</span>` }] : []),
        { l: "Ubicación", f: v => x(v.location || "—") },
        { l: "", cls: "act-col", f: v => `<button class="icon-btn" data-qa="${v.id}" aria-label="Acciones rápidas para ${x(v.code)}">⋯</button>` }
      ], { onRow: v => "#/vehiculo/" + v.id, empty: q.q ? "No hay unidades que coincidan con la búsqueda." : "Todavía no hay unidades en esta vista. <a href='#/ingreso'>Ingresá la primera</a>." })}
      ${d.pages > 1 ? `<nav class="stock-pages" aria-label="Páginas de stock"><button class="btn ghost small" data-page="${d.page - 1}" ${d.page === 1 ? "disabled" : ""}>Anterior</button><span>Página ${d.page} de ${d.pages}</span><button class="btn ghost small" data-page="${d.page + 1}" ${d.page === d.pages ? "disabled" : ""}>Siguiente</button></nav>` : ""}
    </div>`;
  };
  function quickActions(v) {
    const st = L.meta.enums.vehicle_statuses;
    const trans = (L.meta.enums.manual_transitions[v.status] || []);
    const pub = ["publicado", "reservado"].includes(v.status);
    const link = location.origin + "/autos/" + v.slug;
    const text = `${v.brand} ${v.model} ${v.version || ""} ${v.year || ""} — ${v.km !== null ? L.num(v.km) + " km" : ""} — ${money(v.list_price, v.currency)}${pub ? "\n" + link : ""}`.replace(/ +/g, " ");
    L.modal({ title: `${v.code} · ${v.brand} ${v.model}`, body: `<p>${L.vstatus(v.status)} ${money(v.list_price, v.currency)}</p>
      <div class="quick">
        <a class="qbtn" href="#/vehiculo/${v.id}" data-close>📄<span>Abrir ficha</span></a>
        ${L.can("leads.read") ? `<a class="qbtn" href="#/consultas?view=lista&vehicle_id=${v.id}" data-close>👥<span>Ver consultas</span></a>` : ""}
        ${pub ? `<button class="qbtn" data-copy>🔗<span>Copiar enlace público</span></button>` : ""}
        <a class="qbtn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}">💬<span>Compartir por WhatsApp</span></a>
        ${L.can("vehicles.write") ? `<a class="qbtn" href="#/vehiculo/${v.id}/fotos" data-close>📷<span>Fotos</span></a>` : ""}
      </div>
      ${L.can("vehicles.write") && trans.length && !v.deleted_at ? `<h4>Cambiar estado</h4><div class="actions">${trans.map(t => `<button class="btn small ${t === "publicado" ? "" : "ghost"}" data-to="${t}">${x(st[t])}</button>`).join("")}</div>` : ""}`,
      onOpen: (mo, close) => {
        $("[data-copy]", mo)?.addEventListener("click", () => (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => L.toast("Enlace copiado"), () => L.toast(link)));
        $$("[data-to]", mo).forEach(b => b.addEventListener("click", async () => {
          const to = b.dataset.to;
          try { await L.post(`/api/vehicles/${v.id}/status`, { status: to }); close(); L.toast("Estado: " + st[to]); L.render(); }
          catch (e) {
            if (e.details?.can_force && await L.confirm(`${x(e.message)}<br><br>¿Publicar igual?`, { ok: "Publicar igual" })) { await L.post(`/api/vehicles/${v.id}/status`, { status: to, force: true }).then(() => { close(); L.toast("Publicado"); L.render(); }, L.fail); }
            else if (!e.details?.can_force) L.fail(e);
          }
        }));
      } });
  }
  L.views.stock.after = (m, r) => {
    $$("[data-qa]", m).forEach(b => b.addEventListener("click", ev => { ev.stopPropagation(); quickActions(L._stock.find(v => v.id === Number(b.dataset.qa))); }));
    $$("[data-page]", m).forEach(b => b.addEventListener("click", () => L.setQuery({ page: b.dataset.page })));
    let t; $("#sq", m).addEventListener("input", e => { clearTimeout(t); t = setTimeout(() => L.setQuery({ q: e.target.value, page: "" }), 350); });
    $("#so", m).addEventListener("change", e => L.setQuery({ origin: e.target.value, page: "" }));
    $$("[data-st]", m).forEach(b => b.addEventListener("click", () => L.setQuery({ status: b.dataset.st, incomplete: "", stale: "", deleted: "", docs: "", cold: "", page: "" })));
    $$("[data-flag]", m).forEach(b => b.addEventListener("click", () => L.setQuery({ status: "", incomplete: "", stale: "", deleted: "", docs: "", cold: "", page: "", [b.dataset.flag]: r.q[b.dataset.flag] ? "" : "1" })));
    $("[data-import]", m)?.addEventListener("click", () => L.formModal({ title: "Importar unidades desde CSV", ok: "Importar",
      fields: `<p class="muted">Columnas reconocidas: Marca, Modelo, Versión, Año, Km, Combustible, Transmisión, Color, Dominio, VIN, Ubicación, Moneda, Precio publicación, Costo adquisición, Descripción. Separador ; o ,. Las unidades entran como "Ingresado".</p>
        <label class="fld full">Archivo CSV<input type="file" name="file" accept=".csv,text/csv" required></label>`,
      submit: async (d, f) => {
        const file = f.querySelector("input[type=file]").files[0]; if (!file) throw new Error("Elegí un archivo");
        const csv = await file.text(); const res = await L.post("/api/vehicles/import", { csv });
        L.toast(`${res.created} unidad(es) importada(s)${res.errors.length ? `, ${res.errors.length} con error` : ""}`, res.errors.length ? "err" : "ok");
        if (res.errors.length) setTimeout(() => L.modal({ title: "Filas con error", body: `<ul>${res.errors.map(e => `<li>Fila ${e.row}: ${x(e.error)}</li>`).join("")}</ul>` }), 50);
        L.render();
      } }));
  };

  // ---------- Formulario de vehículo ----------
  const FUELS = ["Nafta", "Diésel", "GNC", "Nafta/GNC", "Híbrido", "Eléctrico"], TRANS = ["Manual", "Automática", "CVT", "Automatizada"],
    BODIES = ["Sedán", "Hatchback", "SUV", "Pick-up", "Utilitario", "Monovolumen", "Coupé", "Rural", "Convertible"], TRACTION = ["4x2", "4x4", "AWD"];
  function vehicleForm(v = {}, { isNew } = {}) {
    const s = L.meta.settings; const costs = L.can("vehicles.costs"); const minp = L.can("vehicles.minprice");
    const feats = Array.from(new Set([...(s.lists.features || []), ...(v.features || [])]));
    return `
    <fieldset><legend>Origen de la unidad</legend><div class="grid3">
      ${fld("origin", "Origen", v.origin || "compra", { type: "select", options: Object.entries(L.meta.enums.origins), empty: false, required: true })}
      ${fld("condition", "Condición", v.condition || "usado", { type: "select", options: [["usado", "Usado"], ["0km", "0 km"]], empty: false })}
      ${fld("intake_date", "Fecha de ingreso", v.intake_date || L.today(), { type: "date" })}
    </div>
    <div class="owner-box ${v.origin === "consignacion" || isNew ? "" : "hidden"}" data-owner>
      ${v.owner ? `<p>Propietario / consignante: <a href="#/cliente/${v.owner.id}">${x(v.owner.name)}</a></p><input type="hidden" name="owner_customer_id" value="${v.owner.id}">`
        : L.customerPicker("owner_customer_id", "Propietario / consignante (quien entrega la unidad)")}
      <p class="muted small">Obligatorio en consignación. En compras, permite registrar a quién se le compró.</p>
    </div></fieldset>
    <fieldset><legend>Datos del vehículo</legend><div class="grid3">
      ${fld("brand", "Marca", v.brand, { required: true, list: "dl-brands" })}
      ${fld("model", "Modelo", v.model, { required: true, list: "dl-models" })}
      ${fld("version", "Versión", v.version)}
      ${fld("year", "Año", v.year, { type: "number", step: 1, min: 1950 })}
      ${fld("km", "Kilometraje", v.km, { type: "number", step: 1, min: 0 })}
      ${fld("color", "Color", v.color)}
      ${fld("fuel", "Combustible", v.fuel, { type: "select", options: FUELS })}
      ${fld("transmission", "Transmisión", v.transmission, { type: "select", options: TRANS })}
      ${fld("engine", "Motor", v.engine, { ph: "Ej: 1.6 16v 110 CV" })}
      ${fld("body_type", "Carrocería", v.body_type, { type: "select", options: BODIES })}
      ${fld("doors", "Puertas", v.doors, { type: "number", step: 1, min: 1 })}
      ${fld("traction", "Tracción", v.traction, { type: "select", options: TRACTION })}
    </div><datalist id="dl-brands"></datalist><datalist id="dl-models"></datalist></fieldset>
    <fieldset><legend>Identificación</legend><div class="grid3">
      ${fld("plate", "Dominio / patente", v.plate, { ph: "AA123BB" })}
      ${fld("vin", "VIN / N° de chasis", v.vin)}
      ${fld("engine_number", "N° de motor", v.engine_number)}
      ${fld("vtv_until", "VTV / RTO vigente hasta", v.vtv_until, { type: "date" })}
      ${fld("docs_pending", "Documentación pendiente", v.docs_pending, { full: true, ph: "Ej: falta 08 firmado, informe de dominio, cédula azul" })}
    </div></fieldset>
    <fieldset><legend>Precios ${costs ? "y costos" : ""}</legend><div class="grid3">
      ${fld("currency", "Moneda", v.currency || s.commercial.default_currency, { type: "select", options: [["ARS", "Pesos (ARS)"], ["USD", "Dólares (USD)"]], empty: false })}
      ${costs ? fld("purchase_price", "Precio de compra / valor de toma", v.purchase_price, { type: "number", min: 0, hint: "En consignación no es inversión propia: dejalo en 0." }) : ""}
      ${fld("list_price", "Precio de publicación", v.list_price, { type: "number", min: 0 })}
      ${minp ? fld("min_price", "Precio mínimo autorizado (interno)", v.min_price, { type: "number", min: 0 }) : ""}
    </div>
    ${costs ? `<div class="consig ${v.origin === "consignacion" ? "" : "hidden"}" data-consig><div class="grid3">
      ${fld("consignment_owner_price", "Importe a liquidar al consignante", v.consignment_owner_price, { type: "number", min: 0, hint: "Si se fija un neto para el dueño" })}
      ${fld("consignment_commission_type", "Comisión de la agencia", v.consignment_commission_type, { type: "select", options: [["porcentaje", "Porcentaje"], ["fijo", "Importe fijo"]] })}
      ${fld("consignment_commission_value", "Valor de la comisión", v.consignment_commission_value, { type: "number", min: 0 })}
      ${fld("consignment_until", "Vence la consignación", v.consignment_until, { type: "date" })}
      ${fld("consignment_terms", "Condiciones del acuerdo", v.consignment_terms, { type: "textarea", full: true, rows: 2 })}
    </div></div>` : ""}
    ${isNew && costs ? `<label class="chk"><input type="checkbox" name="register_acquisition_payable"> Registrar el pago al vendedor como cuenta por pagar (compra propia)</label>` : ""}
    </fieldset>
    <fieldset><legend>Publicación</legend>
      ${fld("description", "Descripción comercial (se ve en el sitio)", v.description, { type: "textarea", full: true, rows: 4, hint: "Podés armar un borrador con los datos cargados y después completarlo." })}
      <div class="full"><button type="button" class="btn small ghost" data-gen-desc>✍️ Armar descripción con los datos</button></div>
      <div class="feat-grid" role="group" aria-label="Equipamiento">${feats.map(f => `<label class="chk"><input type="checkbox" name="features" value="${x(f)}" data-multi ${(v.features || []).includes(f) ? "checked" : ""}> ${x(f)}</label>`).join("")}</div>
      ${fld("features_extra", "Otro equipamiento (separado por comas)", "", { full: true })}
      ${fld("featured", "Destacar en la página principal", v.featured, { type: "checkbox" })}
    </fieldset>
    <fieldset><legend>Ubicación y responsable</legend><div class="grid3">
      ${fld("location", "Ubicación física", v.location, { type: "select", options: [...new Set([...(s.commercial.locations || []), v.location].filter(Boolean))] })}${L.can("settings") ? `<a class="small" href="#/config?tab=ubicaciones">+ Agregar o editar lugares</a>` : ""}
      ${fld("assigned_user_id", "Responsable", v.assigned_user_id, { type: "select", options: L.userOptions() })}
      ${fld("warranty_info", "Garantía ofrecida", v.warranty_info, { ph: "Ej: 3 meses motor y caja" })}
    </div>
      ${fld("internal_notes", "Observaciones internas (no se publican)", v.internal_notes, { type: "textarea", full: true, rows: 3 })}
    </fieldset>`;
  }
  function bindVehicleForm(f) {
    loadCatalog().then(cat => {
      const db = $("#dl-brands", f), dm = $("#dl-models", f);
      db.innerHTML = Object.keys(cat).map(b => `<option>${x(b)}</option>`).join("");
      const upd = () => { dm.innerHTML = (cat[f.brand.value] || []).map(m => `<option>${x(m)}</option>`).join(""); };
      f.brand.addEventListener("input", upd); upd();
    });
    const o = f.origin, toggle = () => {
      $("[data-consig]", f)?.classList.toggle("hidden", o.value !== "consignacion");
      const pp = f.purchase_price; if (pp && o.value === "consignacion" && !pp.value) pp.value = 0;
    };
    o.addEventListener("change", toggle); toggle();
    L.bindPickers(f);
    $("[data-gen-desc]", f)?.addEventListener("click", async () => {
      const ta = f.description;
      if (ta.value.trim().length > 20 && !await L.confirm("Ya hay una descripción. ¿Reemplazarla por el borrador armado con los datos?", { ok: "Reemplazar" })) return;
      ta.value = describe(L.formData(f)); ta.dispatchEvent(new Event("input", { bubbles: true })); ta.focus();
    });
  }
  // Borrador de descripción solo con datos cargados: no agrega afirmaciones que el sistema no puede verificar.
  function describe(d) {
    const feats = [...[].concat(d.features || []), ...String(d.features_extra || "").split(",").map(s => s.trim()).filter(Boolean)];
    const title = [d.brand, d.model, d.version].filter(Boolean).join(" ");
    const parts = [];
    parts.push(`${title}${d.year ? " modelo " + d.year : ""}${d.condition === "0km" ? ", 0 km" : d.km ? `, con ${L.num(Number(String(d.km).replace(/\D/g, "")))} km` : ""}.`);
    const tech = [d.engine && `motor ${d.engine}`, d.fuel && d.fuel.toLowerCase(), d.transmission && `transmisión ${d.transmission.toLowerCase()}`, d.traction && `tracción ${d.traction}`].filter(Boolean);
    if (tech.length) parts.push(tech.join(", ").replace(/^./, c => c.toUpperCase()) + ".");
    const body = [d.body_type, d.doors && `${d.doors} puertas`, d.color && `color ${d.color.toLowerCase()}`].filter(Boolean);
    if (body.length) parts.push(body.join(", ").replace(/^./, c => c.toUpperCase()) + ".");
    if (feats.length) parts.push(`Equipamiento: ${feats.join(", ")}.`);
    if (d.warranty_info) parts.push(`Garantía: ${d.warranty_info}.`.replace(/\.\.$/, "."));
    parts.push(`Podés verla en ${L.meta.settings.business.name}. Consultanos por formas de pago.`);
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }
  function vehiclePayload(d) {
    const extra = String(d.features_extra || "").split(",").map(s => s.trim()).filter(Boolean);
    const out = { ...d, features: [...(d.features || []), ...extra], featured: !!d.featured };
    delete out.features_extra;
    if (!d.owner_customer_id && d.nc_name) out.new_owner = { name: d.nc_name, phone: d.nc_phone, email: d.nc_email, doc_number: d.nc_doc_number, doc_type: d.nc_doc_number ? "DNI" : "" };
    ["nc_name", "nc_phone", "nc_email", "nc_doc_number"].forEach(k => delete out[k]);
    return out;
  }

  // ---------- Ingreso de unidad ----------
  const DRAFT = "lake-ingreso-borrador";
  L.views.ingreso = async () => {
    if (!L.can("vehicles.write")) return `<div class="empty">No tenés permiso para ingresar unidades.</div>`;
    let draft = {}; try { draft = JSON.parse(localStorage.getItem(DRAFT) || "{}"); } catch {}
    return `<div class="page narrow-l"><div class="page-head"><h1>Ingresar unidad</h1><a class="btn ghost" href="#/stock">Cancelar</a></div>
      ${Object.keys(draft).length ? `<p class="alert info">Recuperamos un borrador sin guardar. <button class="link" data-clear-draft>Descartarlo</button></p>` : ""}
      <form class="form card" id="vform" novalidate>${vehicleForm({ ...draft, features: draft.features || [] }, { isNew: true })}
      <p class="form-err" role="alert"></p>
      <div class="form-actions"><button class="btn" type="submit">Guardar e iniciar inspección</button><button class="btn ghost" type="submit" data-only>Solo guardar</button></div></form></div>`;
  };
  L.views.ingreso.after = m => {
    const f = $("#vform", m); bindVehicleForm(f);
    f.addEventListener("input", () => { try { const d = L.formData(f); delete d.register_acquisition_payable; localStorage.setItem(DRAFT, JSON.stringify(d)); } catch {} });
    $("[data-clear-draft]", m)?.addEventListener("click", () => { localStorage.removeItem(DRAFT); L.render(); });
    let only = false; $("[data-only]", m).addEventListener("click", () => { only = true; });
    f.addEventListener("submit", async e => {
      e.preventDefault(); const err = $(".form-err", f); err.textContent = "";
      const btns = $$("button[type=submit]", f); btns.forEach(b => b.disabled = true);
      try {
        const d = vehiclePayload(L.formData(f));
        let res;
        try { res = await L.post("/api/vehicles", d); }
        catch (ex) {
          if (ex.status === 409 && ex.details?.duplicate_id && await L.confirm(`${x(ex.message)}. ¿Crear igualmente un cliente nuevo? (Si es la misma persona, cancelá y buscala en el selector.)`)) { d.new_owner.force = true; res = await L.post("/api/vehicles", d); }
          else throw ex;
        }
        localStorage.removeItem(DRAFT);
        L.toast("Unidad ingresada");
        if (!only) { await L.post(`/api/vehicles/${res.id}/inspections`, { kind: "ingreso" }); location.hash = `#/vehiculo/${res.id}/inspeccion`; }
        else location.hash = `#/vehiculo/${res.id}`;
      } catch (ex) { err.textContent = ex.message; only = false; }
      finally { btns.forEach(b => b.disabled = false); }
    });
  };

  // ---------- Ficha del vehículo ----------
  const TABS = [["resumen", "Resumen"], ["fotos", "Fotos"], ["inspeccion", "Inspección"], ["gastos", "Gastos", "expenses.read"], ["precio", "Precio y margen"], ["tareas", "Tareas"], ["consultas", "Consultas"], ["operacion", "Reserva / venta"], ["documentos", "Documentos", "files.private"], ["historial", "Historial"]];
  L.views.vehiculo = async r => {
    const v = await L.get("/api/vehicles/" + r.id);
    const tab = r.sub || "resumen";
    L._v = v;
    const st = L.meta.enums.vehicle_statuses;
    const canW = L.can("vehicles.write");
    const actionBtns = [];
    if (canW && v.allowed_transitions.length && !v.deleted_at) actionBtns.push(`<div class="dropdown"><button class="btn ghost" data-dd>Cambiar estado ▾</button><div class="dd-menu hidden">${v.allowed_transitions.map(t => `<button data-status="${t}">${x(st[t])}</button>`).join("")}</div></div>`);
    if (canW && v.status === "listo") actionBtns.push(`<button class="btn" data-status="publicado">Publicar en el sitio</button>`);
    const tdOut = (v.test_drives || []).find(t => t.status === "en_curso");
    if (L.can("leads.write") && tdOut) actionBtns.unshift(`<button class="btn" data-td-back="${tdOut.id}">🚗 En prueba — registrar regreso</button>`);
    else if (L.can("leads.write") && ["publicado", "listo", "reservado", "preparacion"].includes(v.status)) actionBtns.push(`<button class="btn ghost" data-td>Prueba de manejo</button>`);
    if (L.can("deals.write") && ["publicado", "listo"].includes(v.status)) actionBtns.push(`<button class="btn ghost" data-reserve>Reservar</button>`);
    if (L.can("deals.write") && ["publicado", "listo", "reservado"].includes(v.status)) actionBtns.push(`<button class="btn" data-sell>Vender</button>`);
    if (["publicado", "reservado"].includes(v.status)) actionBtns.push(`<a class="btn ghost" href="/autos/${x(v.slug)}" target="_blank" rel="noopener">Ver en el sitio ↗</a>`);
    if (["listo", "publicado", "reservado"].includes(v.status)) actionBtns.push(`<button class="btn ghost" data-adtext>Texto para publicar</button>`);
    if (["publicado", "reservado"].includes(v.status) && (v.photos || []).some(p => p.visibility === "public")) actionBtns.push(`<button class="btn ghost" data-adimg>Imagen para redes</button>`);
    actionBtns.push(`<button class="btn ghost" data-print>Imprimir ficha</button>`);
    if (["listo", "publicado", "reservado"].includes(v.status)) actionBtns.push(`<button class="btn ghost" data-sticker>Ficha de parabrisas</button>`);
    if (v.origin === "consignacion" && L.can("vehicles.costs")) actionBtns.push(`<button class="btn ghost" data-consig-print>Acuerdo de consignación</button>`);
    if (L.can("vehicles.status") && !v.deleted_at && !["reservado", "vendido", "entregado"].includes(v.status)) actionBtns.push(`<button class="btn ghost danger" data-delete>Dar de baja</button>`);
    if (L.can("vehicles.status") && v.deleted_at) actionBtns.push(`<button class="btn" data-restore>Restaurar</button>`);
    const body = await tabContent(tab, v);
    return `<div class="page">
      <a class="back" href="#/stock">← Stock</a>
      <div class="vhead">
        <div class="vhead-img">${v.main_photo ? `<img src="${x(v.main_photo)}" alt="">` : `<div class="thumb ph">Sin foto</div>`}</div>
        <div class="vhead-main"><h1>${x(v.brand)} ${x(v.model)} <span class="light">${x(v.version || "")}</span>${L.demo(v)}</h1>
          <p class="muted">${x(v.code)} · ${v.year || "s/año"} · ${v.km !== null ? L.num(v.km) + " km" : "s/km"} · ${x(v.plate || "s/dominio")} · ${x(v.origin_label)}${v.trade_in_sale ? ` (venta <a href="#/venta/${v.trade_in_sale.id}">${x(v.trade_in_sale.number)}</a>)` : ""}</p>
          <p>${L.vstatus(v.status)} ${v.deleted_at ? L.badge("Dada de baja", "red") : ""} <strong class="vprice">${money(v.list_price, v.currency)}</strong> ${v.days_in_stock !== null ? `<span class="muted">· ${v.days_in_stock} días en stock</span>` : ""}</p>
          ${v.publication_issues.length && !["vendido", "entregado", "retirado"].includes(v.status) ? `<p class="alert warn small">Para publicar falta: ${x(v.publication_issues.join(" · "))}</p>` : ""}
        </div>
        <div class="vhead-actions">${actionBtns.join("")}</div>
      </div>
      <nav class="tabs" aria-label="Secciones de la ficha">${TABS.filter(t => !t[2] || L.can(t[2])).map(([k, l]) => `<a href="#/vehiculo/${v.id}/${k}" class="${tab === k ? "on" : ""}">${l}${k === "fotos" ? ` <small>${v.photos.length}</small>` : k === "consultas" && v.leads.length ? ` <small>${v.leads.length}</small>` : k === "tareas" && v.tasks.filter(t => ["pendiente", "en_curso"].includes(t.status)).length ? ` <small>${v.tasks.filter(t => ["pendiente", "en_curso"].includes(t.status)).length}</small>` : ""}</a>`).join("")}</nav>
      <div class="tab-body">${body}</div></div>`;
  };

  async function tabContent(tab, v) {
    const costs = L.can("vehicles.costs");
    switch (tab) {
      case "resumen": {
        const kv = (k, val) => val === null || val === undefined || val === "" ? "" : `<div><dt>${k}</dt><dd>${val}</dd></div>`;
        return `<div class="card work-link"><div><b>Taller y preparación</b><p class="muted">Seguí trabajos, presupuesto y gastos vinculados a esta unidad.</p></div><a class="btn small" href="#/taller?vehicle_id=${v.id}">Ver órdenes de taller</a>${L.can("expenses.write")&&!v.deleted_at?`<a class="btn small ghost" href="#/taller?vehicle_id=${v.id}">+ Orden de taller</a>`:""}</div><div class="cols2"><div class="card"><div class="card-head"><h3>Datos generales</h3>${L.can("vehicles.write") && !v.deleted_at ? `<button class="btn small" data-edit>Editar</button>` : ""}</div>
          <dl class="kv">${kv("Marca", x(v.brand))}${kv("Modelo", x(v.model))}${kv("Versión", x(v.version))}${kv("Año", v.year)}${kv("Km", v.km !== null ? L.num(v.km) : null)}${kv("Combustible", x(v.fuel))}${kv("Transmisión", x(v.transmission))}
          ${kv("Motor", x(v.engine))}${kv("Color", x(v.color))}${kv("Carrocería", x(v.body_type))}${kv("Puertas", v.doors)}${kv("Tracción", x(v.traction))}${kv("Condición", v.condition === "0km" ? "0 km" : "Usado")}
          ${kv("Dominio", x(v.plate))}${kv("VTV hasta", v.vtv_until ? `<span class="${v.vtv_until <= L.today(30) ? "warn-t" : ""}">${date(v.vtv_until)}</span>` : null)}${kv("Documentación pendiente", v.docs_pending ? `<span class="warn-t">${x(v.docs_pending)}</span>` : null)}${kv("VIN / chasis", x(v.vin))}${kv("N° motor", x(v.engine_number))}${kv("Ubicación", x(v.location))}${kv("Ingreso", date(v.intake_date))}${kv("Responsable", x(v.assigned_user_name))}
          ${kv("Origen", x(v.origin_label))}${v.owner ? kv(v.origin === "consignacion" ? "Consignante" : "Vendedor / titular anterior", `<a href="#/cliente/${v.owner.id}">${x(v.owner.name)}</a> ${x(v.owner.phone || "")}`) : ""}
          ${v.origin === "consignacion" ? kv("Consignación vence", date(v.consignment_until)) : ""}${kv("Garantía", x(v.warranty_info))}${kv("Destacado", v.featured ? "Sí" : "")}</dl></div>
          <div><div class="card"><h3>Descripción comercial</h3><p class="pre">${x(v.description || "Sin descripción.")}</p>${v.features.length ? `<div class="tags">${v.features.map(f => `<span>${x(f)}</span>`).join("")}</div>` : ""}</div>
          ${v.internal_notes ? `<div class="card"><h3>Observaciones internas</h3><p class="pre">${x(v.internal_notes)}</p></div>` : ""}
          ${v.origin === "consignacion" && v.consignment_terms ? `<div class="card"><h3>Acuerdo de consignación</h3><p class="pre">${x(v.consignment_terms)}</p></div>` : ""}</div></div>`;
      }
      case "fotos": return `<div class="card"><div class="card-head"><h3>Fotos públicas (sitio web)</h3>${L.can("vehicles.write") ? `<div class="actions"><label class="btn small upl">Subir fotos<input type="file" accept="image/*" multiple data-up="public" hidden></label><label class="btn small ghost upl cam">📷 Sacar foto<input type="file" accept="image/*" capture="environment" data-up="public" hidden></label></div>` : ""}</div>
          <p class="muted small">Arrastrá para ordenar (o usá las flechas). La foto principal es la portada en el catálogo. Se optimizan automáticamente (máx. 1600 px). Se recomiendan al menos 3.</p>
          <div class="drop" data-drop="public">Soltá aquí las fotos o tocá "Subir fotos"</div>
          <div class="photos" data-sortable>${v.photos.filter(p => p.visibility === "public").map((p, i, arr) => photoTile(p, i, arr.length)).join("") || `<p class="muted">Todavía no hay fotos públicas.</p>`}</div>
          <div class="upl-progress hidden" aria-live="polite"></div></div>
          <div class="card"><div class="card-head"><h3>Fotos internas (no se publican)</h3>${L.can("vehicles.write") ? `<div class="actions"><label class="btn small ghost upl">Subir<input type="file" accept="image/*" multiple data-up="private" hidden></label><label class="btn small ghost upl cam">📷 Sacar foto<input type="file" accept="image/*" capture="environment" data-up="private" hidden></label></div>` : ""}</div>
          <p class="muted small">Daños, tablero, documentación, dominio, detalles de ingreso.</p>
          <div class="photos">${v.photos.filter(p => p.visibility === "private").map(p => `<figure class="ph-tile"><a href="${x(p.url)}" target="_blank" rel="noopener"><img src="${x(p.thumb)}" alt="" loading="lazy"></a><figcaption>${x(p.category || "")}<button class="link danger small" data-delphoto="${p.id}">Quitar</button></figcaption></figure>`).join("") || `<p class="muted">Sin fotos internas.</p>`}</div></div>`;
      case "inspeccion": {
        const list = v.inspections;
        return `<div class="card"><div class="card-head"><h3>Inspecciones y verificaciones</h3>${L.can("inspections.write") ? `<div class="actions"><button class="btn small" data-new-insp="ingreso">Nueva inspección de ingreso</button><button class="btn small ghost" data-new-insp="periodica">Revisión periódica</button><button class="btn small ghost" data-new-insp="entrega">Checklist de entrega</button></div>` : ""}</div>
          <p class="muted small">Se distinguen tres tipos de dato: <b>cargado manualmente</b>, <b>revisión interna</b> de la agencia y <b>verificación oficial</b> (organismos externos). Una verificación oficial solo se marca como verificada con N° de informe/comprobante; el sistema no consulta organismos automáticamente.</p>
          ${L.table(list, [{ l: "Fecha", f: i => L.dt(i.performed_at) }, { l: "Tipo", f: i => x({ ingreso: "Ingreso", periodica: "Periódica", entrega: "Entrega" }[i.kind]) }, { l: "Resultado", f: i => L.badge({ pendiente: "En curso", aprobado: "Aprobado", con_observaciones: "Con observaciones", rechazado: "Rechazado" }[i.result], { pendiente: "amber", aprobado: "green", con_observaciones: "purple", rechazado: "red" }[i.result]) },
            { l: "Observados", cls: "r", f: i => i.issues }, { l: "Responsable", f: i => x(i.performed_by_name || "") }, { l: "", f: i => `<button class="btn small" data-open-insp="${i.id}">Abrir</button>` }], { empty: "Sin inspecciones. Iniciá la inspección de ingreso para registrar el estado de la unidad." })}</div>`;
      }
      case "gastos": {
        const ex = v.expenses || []; const unit = ex.filter(e => e.kind === "costo_unidad");
        return `<div class="card"><div class="card-head"><h3>Gastos de preparación y costos de la unidad</h3>${L.can("expenses.write") ? `<button class="btn small" data-new-exp>+ Registrar gasto</button>` : ""}</div>
          ${costs && v.economics ? `<div class="kpis sm"><div class="kpi"><span>Costo de adquisición</span><strong>${money(v.economics.acquisition, v.currency)}</strong></div><div class="kpi"><span>Preparación acumulada</span><strong>${money(v.economics.preparation_costs, v.currency)}</strong></div><div class="kpi"><span>Costo total</span><strong>${money(v.economics.total_cost, v.currency)}</strong></div></div>
            ${v.economics.unconverted_expense_ids.length ? `<p class="alert warn small">Hay gastos en otra moneda sin tipo de cambio: no se suman al costo.</p>` : ""}` : ""}
          ${L.table(ex, [{ l: "Fecha", f: e => date(e.date) }, { l: "Categoría", f: e => x(e.category) + (e.kind !== "costo_unidad" ? ` <small class="muted">(${x({ adquisicion: "adquisición", comision: "comisión", liquidacion_consignacion: "liquidación consignación", gasto_operacion: "gasto de operación", general: "general" }[e.kind])})</small>` : "") },
            { l: "Detalle", f: e => x(e.description || "") + (e.provider_name ? `<br><small class="muted">${x(e.provider_name)}</small>` : "") }, { l: "Importe", cls: "r", f: e => money(e.amount, e.currency) + (e.fx_rate ? `<br><small class="muted">TC ${e.fx_rate}</small>` : "") },
            { l: "Estado", f: e => L.badge({ pagado: "Pagado", parcial: "Parcial", pendiente: "Pendiente" }[e.status], { pagado: "green", parcial: "amber", pendiente: "red" }[e.status]) + (e.due_date && e.status !== "pagado" ? `<br><small class="muted">vence ${date(e.due_date)}</small>` : "") },
            { l: "", f: e => `${L.can("cash.write") && e.status !== "pagado" ? `<button class="btn small" data-pay-exp="${e.id}">Pagar</button>` : ""} ${L.can("expenses.write") && e.paid <= 0 ? `<button class="link danger small" data-void-exp="${e.id}">Anular</button>` : ""}` }], { empty: "Sin gastos registrados para esta unidad." })}
          <p class="muted small">${unit.length} gasto(s) de preparación. Los gastos impagos aparecen en Caja → Cuentas por pagar.</p></div>`;
      }
      case "precio": {
        const e = v.economics;
        const refs = v.market_refs; const avg = refs.length ? refs.filter(r => r.currency === v.currency).reduce((a, r, _, arr) => a + r.price / arr.length, 0) : null;
        return `<div class="cols2"><div class="card"><h3>Precio y margen</h3>
          <dl class="kv"><div><dt>Precio de publicación</dt><dd>${money(v.list_price, v.currency)}</dd></div>
          ${v.min_price !== undefined ? `<div><dt>Precio mínimo autorizado</dt><dd>${money(v.min_price, v.currency)}</dd></div>` : ""}
          ${e ? `<div><dt>Costo total</dt><dd>${money(e.total_cost, v.currency)}</dd></div>
          ${v.origin === "consignacion" ? `<div><dt>Liquidación estimada al consignante</dt><dd>${money(e.consignment_payout_estimate, v.currency)}</dd></div>` : ""}
          <div><dt>Margen estimado</dt><dd class="${e.estimated_margin < 0 ? "neg" : ""}">${money(e.estimated_margin, v.currency)} ${e.estimated_margin_pct !== null ? `(${e.estimated_margin_pct}%)` : ""}</dd></div>
          ${e.min_price_margin !== null ? `<div><dt>Margen vendiendo al mínimo</dt><dd class="${e.min_price_margin < 0 ? "neg" : ""}">${money(e.min_price_margin, v.currency)}</dd></div>` : ""}` : ""}</dl>
          ${L.can("vehicles.write") ? `<button class="btn small" data-price>Cambiar precio</button>` : ""}</div>
          <div class="card"><h3>Historial de precios</h3>${L.table(v.price_history, [{ l: "Fecha", f: p => L.dt(p.at) }, { l: "Campo", f: p => ({ list_price: "Publicación", min_price: "Mínimo", purchase_price: "Costo" }[p.field]) }, { l: "Antes", cls: "r", f: p => money(p.old_value, p.currency) }, { l: "Después", cls: "r", f: p => money(p.new_value, p.currency) }, { l: "Usuario", f: p => x(p.user_name || "") }], { empty: "Sin cambios de precio." })}</div></div>
          <div class="card"><div class="card-head"><h3>Comparación con el mercado</h3>${L.can("vehicles.write") ? `<button class="btn small ghost" data-ref>+ Agregar referencia</button>` : ""}</div>
          <p class="muted small">Referencias cargadas manualmente (otros avisos, guías de precios). No hay consulta automática a portales.</p>
          ${avg ? `<p>Promedio de referencias en ${v.currency}: <strong>${money(avg, v.currency)}</strong> · tu precio está ${v.list_price ? `<strong class="${v.list_price > avg ? "warn-t" : "ok-t"}">${Math.round((v.list_price / avg - 1) * 100)}% ${v.list_price > avg ? "por encima" : "por debajo"}</strong>` : "sin definir"}</p>` : ""}
          ${L.table(refs, [{ l: "Fecha", f: r => date(r.at) }, { l: "Fuente", f: r => r.url ? `<a href="${x(r.url)}" target="_blank" rel="noopener">${x(r.source || "Enlace")}</a>` : x(r.source || "") }, { l: "Año", f: r => r.year || "" }, { l: "Km", cls: "r", f: r => r.km !== null ? L.num(r.km) : "" }, { l: "Precio", cls: "r", f: r => money(r.price, r.currency) }, { l: "Nota", f: r => x(r.notes || "") }, { l: "", f: r => L.can("vehicles.write") ? `<button class="link danger small" data-delref="${r.id}">Quitar</button>` : "" }], { empty: "Sin referencias de mercado." })}</div>`;
      }
      case "tareas": return `<div class="card"><div class="card-head"><h3>Tareas de preparación y seguimiento</h3><button class="btn small" data-new-task>+ Nueva tarea</button></div>${L.tasksTable(v.tasks)}</div>`;
      case "consultas": return `<div class="card"><div class="card-head"><h3>Consultas recibidas por esta unidad</h3>${L.can("leads.write") ? `<button class="btn small" data-new-lead>+ Registrar consulta</button>` : ""}</div>
        ${L.table(v.leads, [{ l: "Fecha", f: l => L.dt(l.created_at) }, { l: "Cliente", f: l => `<a href="#/cliente/${l.customer_id}">${x(l.customer_name)}</a><br><small class="muted">${x(l.customer_phone || "")}</small>` }, { l: "Origen", k: "source" }, { l: "Estado", f: l => L.lstatus(l.status) }, { l: "Mensaje", f: l => `<small>${x((l.message || "").slice(0, 120))}</small>` }], { onRow: l => "#/consultas?lead=" + l.id, empty: "Sin consultas para esta unidad." })}</div>
        <div class="card"><h3>Pruebas de manejo</h3>${L.table(v.test_drives || [], [{ l: "Salida", f: t => L.dt(t.out_at) }, { l: "Conductor", f: t => `${x(t.driver_name)}<br><small class="muted">${x(t.customer_name)}</small>` }, { l: "Km", cls: "r", f: t => t.km_back !== null ? `${L.num(t.km_out)} → ${L.num(t.km_back)}` : (t.km_out !== null ? L.num(t.km_out) : "—") }, { l: "Estado", f: t => L.badge(t.status === "en_curso" ? "En curso" : t.status === "finalizada" ? (t.damage ? "Con novedades" : "Finalizada") : "Cancelada", t.status === "en_curso" ? "amber" : t.damage ? "red" : t.status === "finalizada" ? "green" : "gray") }, { l: "", f: t => `<button class="link small" data-td-print="${t.id}">Constancia</button>` }], { empty: "Sin pruebas de manejo registradas." })}</div>
        <div class="card"><div class="card-head"><h3>Clientes que podrían estar interesados</h3></div>
        <p class="muted small">Clientes que consultaron por la misma marca o modelo en los últimos 6 meses, o que lo anotaron entre sus intereses. Avisales cuando la unidad esté publicada.</p>
        <div data-matches><p class="muted">Buscando coincidencias…</p></div></div>`;
      case "operacion": return `<div class="card"><h3>Reservas</h3>${L.table(v.reservations, [{ l: "Fecha", f: r => date(r.date) }, { l: "Cliente", f: r => x(r.customer_name) }, { l: "Seña", cls: "r", f: r => money(r.deposit_amount, r.currency) }, { l: "Vence", f: r => date(r.expires_at) }, { l: "Estado", f: r => L.badge(r.status, { activa: "purple", vencida: "red", cancelada: "gray", aplicada: "green" }[r.status]) }], { onRow: () => "#/operaciones?tab=reservas", empty: "Sin reservas." })}</div>
        <div class="card"><h3>Ventas</h3>${L.table(v.sales, [{ l: "Operación", k: "number" }, { l: "Fecha", f: s => date(s.date) }, { l: "Comprador", f: s => x(s.customer_name) }, { l: "Precio", cls: "r", f: s => money(s.final_price, s.currency) }, { l: "Estado", f: s => L.badge(s.status, { confirmada: "blue", entregada: "green", anulada: "gray" }[s.status]) }], { onRow: s => "#/venta/" + s.id, empty: "Sin ventas registradas." })}</div>`;
      case "documentos": return L.docsBlock("vehicle", v.id, v.documents, { title: "Documentación de la unidad", categories: ["Título", "Cédula", "Formulario 08", "Informe de dominio", "Verificación policial", "Informe de multas", "VTV", "Contrato de consignación", "Boleto de compra", "Otro"] });
      case "historial": return `<div class="card"><h3>Historial de cambios</h3><ul class="timeline">${v.history.map(h => `<li><small class="muted">${L.dt(h.at)} · ${x(h.user_name || "Sistema")}</small><br>${x(h.summary)}</li>`).join("") || "<li class='muted'>Sin cambios registrados.</li>"}</ul></div>`;
    }
    return "";
  }
  function photoTile(p, i, n) {
    const w = L.can("vehicles.write");
    return `<figure class="ph-tile ${p.is_main ? "main" : ""}" draggable="${w}" data-id="${p.id}">
      <a href="${x(p.url)}" target="_blank" rel="noopener"><img src="${x(p.thumb)}" alt="Foto ${i + 1}" loading="lazy"></a>
      ${p.is_main ? `<span class="badge green ph-main">Principal</span>` : ""}
      ${w ? `<figcaption><button class="icon-btn sm" data-move="-1" aria-label="Mover antes" ${i === 0 ? "disabled" : ""}>←</button><button class="icon-btn sm" data-move="1" aria-label="Mover después" ${i === n - 1 ? "disabled" : ""}>→</button>
        ${p.is_main ? "" : `<button class="link small" data-main="${p.id}">Principal</button>`}<button class="link danger small" data-delphoto="${p.id}">Quitar</button></figcaption>` : ""}</figure>`;
  }

  L.views.vehiculo.after = (m, r) => {
    const v = L._v; const id = v.id;
    const dd = $("[data-dd]", m); dd?.addEventListener("click", () => dd.nextElementSibling.classList.toggle("hidden"));
    $$("[data-status]", m).forEach(b => b.addEventListener("click", async () => {
      const to = b.dataset.status;
      try { await L.post(`/api/vehicles/${id}/status`, { status: to }); L.toast("Estado actualizado: " + L.meta.enums.vehicle_statuses[to]); L.render(); }
      catch (e) {
        if (e.details?.can_force && await L.confirm(`${x(e.message)}<br><br>¿Publicar igual?`, { ok: "Publicar igual" })) {
          await L.post(`/api/vehicles/${id}/status`, { status: to, force: true }).then(() => { L.toast("Publicado"); L.render(); }, L.fail);
        } else if (!e.details?.can_force) L.fail(e);
      }
    }));
    $("[data-reserve]", m)?.addEventListener("click", () => L.actions.newReservation({ vehicle: v }));
    $("[data-sell]", m)?.addEventListener("click", () => L.actions.newSale({ vehicle: v }));
    $("[data-print]", m)?.addEventListener("click", () => printVehicle(v));
    $("[data-delete]", m)?.addEventListener("click", async () => {
      const reason = await L.confirm("La unidad se dará de baja (baja lógica: queda en el historial y se puede restaurar).", { danger: true, ok: "Dar de baja", input: "Motivo" });
      if (reason) await L.del(`/api/vehicles/${id}`, { reason }).then(() => { L.toast("Unidad dada de baja"); L.render(); }, L.fail);
    });
    $("[data-restore]", m)?.addEventListener("click", () => L.post(`/api/vehicles/${id}/restore`).then(() => { L.toast("Unidad restaurada"); L.render(); }, L.fail));
    $("[data-edit]", m)?.addEventListener("click", () => L.formModal({ title: `Editar ${v.code}`, wide: true, fields: vehicleForm(v),
      onOpen: f => bindVehicleForm(f), submit: async d => { const res = await L.put(`/api/vehicles/${id}`, vehiclePayload(d)); L.toast(res.changed ? "Cambios guardados" : "Sin cambios"); L.render(); } }));
    // Fotos
    const upload = async (files, visibility) => {
      const prog = $(".upl-progress", m); let ok = 0; const list = Array.from(files);
      if (prog) prog.classList.remove("hidden");
      for (let i = 0; i < list.length; i++) {
        if (prog) prog.textContent = `Subiendo ${i + 1} de ${list.length}…`;
        try { const img = await L.resizeImage(list[i]); await L.post(`/api/vehicles/${id}/photos`, { ...img, visibility, category: visibility === "private" ? "ingreso" : "exterior" }); ok++; }
        catch (e) { L.fail(e); }
      }
      if (ok) L.toast(`${ok} foto(s) subida(s)`); L.render();
    };
    $$("[data-up]", m).forEach(inp => inp.addEventListener("change", () => upload(inp.files, inp.dataset.up)));
    const drop = $("[data-drop]", m);
    if (drop && L.can("vehicles.write")) {
      ["dragover", "dragenter"].forEach(ev => drop.addEventListener(ev, e => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); drop.classList.add("over"); } }));
      ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, () => drop.classList.remove("over")));
      drop.addEventListener("drop", e => { e.preventDefault(); if (e.dataTransfer.files.length) upload(e.dataTransfer.files, "public"); });
    }
    const grid = $("[data-sortable]", m);
    if (grid && L.can("vehicles.write")) {
      let dragEl = null;
      const saveOrder = () => L.put(`/api/vehicles/${id}/photos/order`, { ids: $$(".ph-tile", grid).map(t => Number(t.dataset.id)) }).then(() => { L.toast("Orden guardado"); L.render(); }, L.fail);
      grid.addEventListener("dragstart", e => { dragEl = e.target.closest(".ph-tile"); dragEl?.classList.add("dragging"); });
      grid.addEventListener("dragover", e => { if (!dragEl) return; e.preventDefault(); const t = e.target.closest(".ph-tile"); if (t && t !== dragEl) { const rect = t.getBoundingClientRect(); grid.insertBefore(dragEl, (e.clientX - rect.left) > rect.width / 2 ? t.nextSibling : t); } });
      grid.addEventListener("dragend", () => { if (dragEl) { dragEl.classList.remove("dragging"); dragEl = null; saveOrder(); } });
      $$("[data-move]", grid).forEach(b => b.addEventListener("click", () => {
        const t = b.closest(".ph-tile"); const dir = Number(b.dataset.move);
        if (dir < 0 && t.previousElementSibling) grid.insertBefore(t, t.previousElementSibling); else if (dir > 0 && t.nextElementSibling) grid.insertBefore(t.nextElementSibling, t);
        saveOrder();
      }));
    }
    $$("[data-main]", m).forEach(b => b.addEventListener("click", () => L.post(`/api/files/${b.dataset.main}/main`).then(() => { L.toast("Foto principal actualizada"); L.render(); }, L.fail)));
    $$("[data-delphoto]", m).forEach(b => b.addEventListener("click", async () => { if (await L.confirm("¿Quitar esta foto?", { danger: true, ok: "Quitar" })) L.del(`/api/files/${b.dataset.delphoto}`).then(() => { L.toast("Foto quitada"); L.render(); }, L.fail); }));
    // Inspecciones
    $$("[data-new-insp]", m).forEach(b => b.addEventListener("click", async () => { try { const r2 = await L.post(`/api/vehicles/${id}/inspections`, { kind: b.dataset.newInsp }); L.openInspection(r2.id); } catch (e) { L.fail(e); } }));
    $$("[data-open-insp]", m).forEach(b => b.addEventListener("click", () => L.openInspection(Number(b.dataset.openInsp))));
    if (r.sub === "inspeccion" && v.inspections[0]?.result === "pendiente" && sessionStorage.getItem("insp-opened") !== String(v.inspections[0].id)) { sessionStorage.setItem("insp-opened", v.inspections[0].id); L.openInspection(v.inspections[0].id); }
    // Gastos
    $("[data-new-exp]", m)?.addEventListener("click", () => L.actions.newExpense({ vehicle: v }));
    $$("[data-pay-exp]", m).forEach(b => b.addEventListener("click", () => L.actions.payExpense((v.expenses || []).find(e => e.id === Number(b.dataset.payExp)))));
    $$("[data-void-exp]", m).forEach(b => b.addEventListener("click", async () => { const reason = await L.confirm("¿Anular este gasto?", { danger: true, ok: "Anular", input: "Motivo" }); if (reason) L.post(`/api/expenses/${b.dataset.voidExp}/void`, { reason }).then(() => { L.toast("Gasto anulado"); L.render(); }, L.fail); }));
    // Precio
    $("[data-price]", m)?.addEventListener("click", () => L.formModal({ title: "Cambiar precio", fields: `<div class="grid2">${fld("list_price", "Precio de publicación", v.list_price, { type: "number", min: 0, required: true })}${v.min_price !== undefined ? fld("min_price", "Precio mínimo", v.min_price, { type: "number", min: 0 }) : ""}</div><p class="muted small">El cambio queda registrado en el historial de precios y se refleja en el sitio público.</p>`,
      submit: async d => { await L.put(`/api/vehicles/${id}`, d); L.toast("Precio actualizado"); await L.render(); if (Number(d.list_price) > 0 && v.list_price && Number(d.list_price) < v.list_price) setTimeout(() => notifyPriceDrop({ ...v, list_price: Number(d.list_price) }, v.list_price), 60); } }));
    $("[data-ref]", m)?.addEventListener("click", () => L.formModal({ title: "Referencia de mercado", fields: `<div class="grid2">${fld("source", "Fuente", "", { ph: "Ej: aviso en portal, guía de precios" })}${fld("url", "Enlace", "", { type: "url", ph: "https://" })}${fld("price", "Precio", "", { type: "number", required: true })}${fld("currency", "Moneda", v.currency, { type: "select", options: ["ARS", "USD"], empty: false })}${fld("year", "Año", v.year, { type: "number" })}${fld("km", "Km", "", { type: "number" })}</div>${fld("notes", "Nota", "", { full: true })}`,
      submit: async d => { await L.post(`/api/vehicles/${id}/market-refs`, d); L.toast("Referencia agregada"); L.render(); } }));
    $$("[data-delref]", m).forEach(b => b.addEventListener("click", () => L.del(`/api/market-refs/${b.dataset.delref}`).then(() => L.render(), L.fail)));
    $("[data-new-task]", m)?.addEventListener("click", () => L.actions.newTask({ vehicle_id: id, type: "preparacion" }));
    $("[data-new-lead]", m)?.addEventListener("click", () => L.actions.newLead({ vehicle: v }));
    const mbox = $("[data-matches]", m);
    if (mbox) L.get(`/api/vehicles/${id}/matches`).then(res => {
      const link = location.origin + "/autos/" + v.slug;
      mbox.innerHTML = L.table(res.rows, [{ l: "Cliente", f: c => `<a href="#/cliente/${c.id}">${x(c.name)}</a>${L.demo(c)}<br><small class="muted">${x(c.phone || c.email || "")}</small>` },
        { l: "Por qué", f: c => `<small>${c.reasons.map(x).join("<br>")}</small>` }, { l: "Vendedor", f: c => x(c.assigned_name || "—") },
        { l: "", f: c => `${c.phone ? `<a class="btn small wa" target="_blank" rel="noopener" href="${x(L.waUrl(c.phone, L.tpl("unidad_nueva", { nombre: L.first(c.name), vehiculo: `${v.brand} ${v.model} ${v.year || ""}`.trim(), link: ["publicado", "reservado"].includes(v.status) ? link : "" })))}">WhatsApp</a>` : ""} ${L.can("leads.write") ? `<button class="btn small ghost" data-mk-lead="${c.id}">Crear oportunidad</button>` : ""}` }],
        { empty: "No hay clientes con intereses coincidentes por ahora." });
      $$("[data-mk-lead]", mbox).forEach(b => b.addEventListener("click", async () => {
        try { await L.post("/api/leads", { customer_id: Number(b.dataset.mkLead), vehicle_id: id, source: "Seguimiento", message: "Oportunidad creada por coincidencia de intereses", assigned_user_id: L.user.role === "vendedor" ? L.user.id : undefined }); L.toast("Oportunidad creada"); L.render(); } catch (e) { L.fail(e); }
      }));
    }).catch(e => { mbox.innerHTML = `<p class="muted">${x(e.message)}</p>`; });
    $("[data-adtext]", m)?.addEventListener("click", () => adText(v));
    $("[data-adimg]", m)?.addEventListener("click", () => adImage(v));
    $("[data-sticker]", m)?.addEventListener("click", () => printSticker(v));
    $("[data-consig-print]", m)?.addEventListener("click", async () => {
      const owner = v.owner ? await L.get("/api/customers/" + v.owner.id).catch(() => v.owner) : null;
      const c = L.meta.settings.commercial;
      const comm = v.consignment_commission_type === "porcentaje" ? `${v.consignment_commission_value || 0}% del precio de venta` : v.consignment_commission_type === "fijo" ? money(v.consignment_commission_value, v.currency) : "—";
      L.print("Acuerdo de consignación " + v.code, `<h2>Acuerdo de consignación de vehículo — ${x(v.code)}</h2>
        <p>Fecha: ${date(v.intake_date || L.today())}</p>
        <h2>Consignante (propietario)</h2><table><tbody><tr><th>Nombre</th><td>${x(owner?.name || "")}</td></tr><tr><th>Documento</th><td>${x([owner?.doc_type, owner?.doc_number].filter(Boolean).join(" ") || "")}</td></tr>
          <tr><th>Teléfono</th><td>${x(owner?.phone || "")}</td></tr><tr><th>Domicilio</th><td>${x([owner?.address, owner?.city].filter(Boolean).join(", "))}</td></tr></tbody></table>
        <h2>Vehículo</h2><table><tbody><tr><th>Unidad</th><td>${x(v.brand)} ${x(v.model)} ${x(v.version || "")} ${v.year || ""}</td></tr><tr><th>Dominio</th><td>${x(v.plate || "")}</td></tr>
          <tr><th>VIN / chasis</th><td>${x(v.vin || "")}</td></tr><tr><th>N° de motor</th><td>${x(v.engine_number || "")}</td></tr><tr><th>Kilometraje al ingreso</th><td>${v.km !== null ? L.num(v.km) : ""}</td></tr><tr><th>Color</th><td>${x(v.color || "")}</td></tr></tbody></table>
        <h2>Condiciones comerciales acordadas</h2><table><tbody><tr><th>Precio de publicación</th><td>${money(v.list_price, v.currency)}</td></tr>
          ${v.consignment_owner_price ? `<tr><th>Importe neto para el consignante</th><td>${money(v.consignment_owner_price, v.currency)}</td></tr>` : ""}
          <tr><th>Comisión de la agencia</th><td>${comm}</td></tr><tr><th>Vigencia de la consignación</th><td>${v.consignment_until ? "hasta el " + date(v.consignment_until) : "—"}</td></tr>
          ${v.consignment_terms ? `<tr><th>Condiciones particulares</th><td>${x(v.consignment_terms).replace(/\n/g, "<br>")}</td></tr>` : ""}</tbody></table>
        ${c.consignment_conditions ? `<h2>Condiciones generales</h2><p>${x(c.consignment_conditions).replace(/\n/g, "<br>")}</p>` : `<p class="muted">Condiciones generales: no configuradas (Configuración → Parámetros).</p>`}
        <div class="sig"><div>Consignante</div><div>${x(L.meta.settings.business.name)}</div></div>`);
    });
    $$("[data-td-print]", m).forEach(b => b.addEventListener("click", () => L.printTestDrive((v.test_drives || []).find(t => t.id === Number(b.dataset.tdPrint)))));
    $("[data-td]", m)?.addEventListener("click", () => L.actions.startTestDrive({ vehicle: v }));
    $("[data-td-back]", m)?.addEventListener("click", () => L.actions.finishTestDrive((v.test_drives || []).find(t => t.id === Number($("[data-td-back]", m).dataset.tdBack))));
    L.bindTaskRows(m); L.bindDocs(m);
  };

  // ---------- Inspección (modal completo) ----------
  L.openInspection = async id => {
    const ins = await L.get("/api/inspections/" + id).catch(L.fail); if (!ins) return;
    const SRC = { manual: ["Dato cargado", "gray"], interna: ["Revisión interna", "blue"], oficial: ["Verificación oficial", "purple"] };
    const sections = {}; ins.items.forEach(i => (sections[i.section] = sections[i.section] || []).push(i));
    const opts = [["pendiente", "Pendiente"], ["ok", "OK"], ["observado", "Observado"], ["mal", "Mal / rechaza"], ["na", "No aplica"]];
    const body = `<form class="form insp" novalidate>
      <p class="muted">${x(ins.vehicle.code)} · ${x(ins.vehicle.brand)} ${x(ins.vehicle.model)} ${ins.vehicle.year || ""} · Dominio ${x(ins.vehicle.plate || "—")} · VIN ${x(ins.vehicle.vin || "—")}</p>
      <fieldset><legend>Recepción</legend><div class="grid3">
        ${fld("performed_at", "Fecha y hora", (ins.performed_at || "").slice(0, 16), { type: "datetime-local" })}
        ${fld("delivered_by_name", "Entregado por (nombre)", ins.delivered_by_name)}${fld("delivered_by_doc", "Documento", ins.delivered_by_doc)}${fld("delivered_by_phone", "Teléfono", ins.delivered_by_phone, { type: "tel" })}
        ${fld("km_observed", "Km observado", ins.km_observed, { type: "number", step: 1 })}${fld("keys_count", "Cantidad de llaves", ins.keys_count, { type: "number", step: 1 })}
        ${fld("fuel_level", "Nivel de combustible", ins.fuel_level, { type: "select", options: ["Reserva", "1/4", "1/2", "3/4", "Lleno"] })}
      </div><p class="muted small">Recibió: ${x(ins.performed_by_name || L.user.name)}</p></fieldset>
      ${Object.entries(sections).map(([sec, items]) => `<fieldset><legend>${x(sec)}</legend>${items.map(i => `<div class="insp-row" data-item="${i.id}">
        <div class="insp-label">${x(i.label)} ${L.badge(SRC[i.source][0], SRC[i.source][1])}</div>
        <div class="insp-ctrl"><select name="st_${i.id}" aria-label="Estado de ${x(i.label)}">${opts.map(([k, l]) => `<option value="${k}" ${i.status === k ? "selected" : ""}>${l}</option>`).join("")}</select>
        <input name="note_${i.id}" value="${x(i.note || "")}" placeholder="Observación" aria-label="Observación">
        ${i.source === "oficial" ? `<input name="ref_${i.id}" value="${x(i.reference || "")}" placeholder="N° de informe / comprobante" aria-label="Comprobante">` : ""}</div></div>`).join("")}</fieldset>`).join("")}
      <fieldset><legend>Ítems adicionales</legend><div data-extra></div><button type="button" class="link" data-add-item>+ Agregar ítem al checklist de esta unidad</button></fieldset>
      <fieldset><legend>Fotos y archivos de la inspección (privados)</legend>
        <div class="photos">${ins.files.map(f => `<figure class="ph-tile"><a href="${x(f.url)}" target="_blank" rel="noopener">${f.mime.startsWith("image/") ? `<img src="${x(f.thumb)}" alt="">` : "📄 " + x(f.original_name)}</a><figcaption>${x(f.category || "")}</figcaption></figure>`).join("") || "<p class='muted'>Sin archivos.</p>"}</div>
        <label class="fld">Categoría<select data-icat>${["Exterior", "Interior", "Tablero", "Dominio", "Daños", "Documentación", "Otro"].map(c => `<option>${c}</option>`).join("")}</select></label>
        <div class="actions"><label class="btn small ghost upl">Agregar fotos o PDF<input type="file" multiple accept="image/*,application/pdf" data-ifiles hidden></label><label class="btn small ghost upl cam">📷 Sacar foto<input type="file" accept="image/*" capture="environment" data-ifiles hidden></label></div></fieldset>
      <fieldset><legend>Tareas necesarias antes de publicar</legend><div data-tasks></div><button type="button" class="link" data-add-task>+ Agregar tarea</button></fieldset>
      <fieldset><legend>Resultado de la revisión interna</legend><div class="grid2">
        ${fld("result", "Resultado", ins.result, { type: "select", empty: false, options: [["pendiente", "En curso"], ["aprobado", "Aprobado"], ["con_observaciones", "Aprobado con observaciones"], ["rechazado", "Rechazado"]] })}</div>
        ${fld("notes", "Observaciones generales, daños y detalles visibles", ins.notes, { type: "textarea", full: true, rows: 3 })}</fieldset>
      <p class="form-err" role="alert"></p>
      <div class="modal-foot inline"><button type="button" class="btn ghost" data-print-insp>Imprimir</button><button type="button" class="btn ghost" data-close>Cerrar</button><button class="btn" type="submit">Guardar inspección</button></div></form>`;
    L.modal({ title: `Inspección de ${{ ingreso: "ingreso", periodica: "revisión periódica", entrega: "entrega" }[ins.kind]}`, wide: true, body, onOpen: (mo, close) => {
      const f = $("form", mo);
      $("[data-add-item]", f).addEventListener("click", () => $("[data-extra]", f).insertAdjacentHTML("beforeend", `<div class="grid3 extra-item"><input placeholder="Sección" data-x="section" value="Otros"><input placeholder="Ítem" data-x="label"><select data-x="status">${opts.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></div>`));
      $("[data-add-task]", f).addEventListener("click", () => $("[data-tasks]", f).insertAdjacentHTML("beforeend", `<div class="grid3 task-item"><input placeholder="Tarea (ej: cambiar cubiertas)" data-t="title"><select data-t="priority"><option value="media">Prioridad media</option><option value="alta">Alta</option><option value="baja">Baja</option></select><input type="date" data-t="due_at"><select data-t="assigned_user_id"><option value="">Responsable</option>${L.userOptions().map(([i, n]) => `<option value="${i}">${x(n)}</option>`).join("")}</select></div>`));
      $$("[data-ifiles]", f).forEach(inp => inp.addEventListener("change", async e => { if (await L.uploadDocs("inspection", id, Array.from(e.target.files), $("[data-icat]", f).value)) { close(); L.openInspection(id); } }));
      $("[data-print-insp]", f).addEventListener("click", () => printInspection(ins));
      f.addEventListener("submit", async e => {
        e.preventDefault(); const d = L.formData(f); const err = $(".form-err", f);
        const payload = { ...d, items: ins.items.map(i => ({ id: i.id, status: d["st_" + i.id], note: d["note_" + i.id], reference: d["ref_" + i.id] })),
          new_items: $$(".extra-item", f).map(r => ({ section: $("[data-x=section]", r).value, label: $("[data-x=label]", r).value, status: $("[data-x=status]", r).value })).filter(i => i.label),
          tasks: $$(".task-item", f).map(r => ({ title: $("[data-t=title]", r).value, priority: $("[data-t=priority]", r).value, due_at: $("[data-t=due_at]", r).value, assigned_user_id: $("[data-t=assigned_user_id]", r).value })).filter(t => t.title) };
        try { await L.put("/api/inspections/" + id, payload); L.toast("Inspección guardada"); close(); L.render(); } catch (ex) { err.textContent = ex.message; err.scrollIntoView({ block: "center" }); }
      });
    } });
  };
  function printInspection(ins) {
    const SRC = { manual: "Dato cargado", interna: "Revisión interna", oficial: "Verificación oficial" };
    const ST = { pendiente: "Pendiente", ok: "OK", observado: "Observado", mal: "Mal", na: "N/A" };
    L.print("Inspección " + ins.vehicle.code, `<h2>Informe de inspección de ${x(ins.kind)} — ${x(ins.vehicle.code)}</h2>
      <p><b>${x(ins.vehicle.brand)} ${x(ins.vehicle.model)}</b> ${ins.vehicle.year || ""} · Dominio ${x(ins.vehicle.plate || "—")} · VIN ${x(ins.vehicle.vin || "—")}<br>
      Fecha: ${L.dt(ins.performed_at)} · Recibió: ${x(ins.performed_by_name || "")} · Entregó: ${x(ins.delivered_by_name || "—")} ${x(ins.delivered_by_doc || "")}<br>
      Km observado: ${ins.km_observed ?? "—"} · Llaves: ${ins.keys_count ?? "—"} · Combustible: ${x(ins.fuel_level || "—")}</p>
      <table><thead><tr><th>Sección</th><th>Ítem</th><th>Tipo</th><th>Estado</th><th>Observación / comprobante</th></tr></thead><tbody>
      ${ins.items.map(i => `<tr><td>${x(i.section)}</td><td>${x(i.label)}</td><td>${SRC[i.source]}</td><td>${ST[i.status]}</td><td>${x([i.note, i.reference].filter(Boolean).join(" · "))}</td></tr>`).join("")}</tbody></table>
      <p><b>Resultado:</b> ${x(ins.result.replace("_", " "))}<br>${x(ins.notes || "")}</p>
      <p class="muted">Las verificaciones oficiales se registran manualmente con el comprobante indicado; este informe no constituye una verificación oficial.</p>
      <div class="sig"><div>Firma de quien entrega</div><div>Firma de quien recibe</div></div>`);
  }
  // Texto listo para copiar en Marketplace, Instagram, portales o WhatsApp (sin integración automática).
  // Baja de precio: lista a quienes consultaron por la unidad o tienen intereses compatibles para avisarles por WhatsApp.
  async function notifyPriceDrop(v, oldPrice) {
    let leads = [], matches = [];
    try { leads = (await L.get(`/api/leads?vehicle_id=${v.id}&status=abiertas`)).rows; } catch {}
    try { matches = (await L.get(`/api/vehicles/${v.id}/matches`)).rows; } catch {}
    const seen = new Set(); const people = [];
    for (const l of leads) if (!seen.has(l.customer_id)) { seen.add(l.customer_id); people.push({ id: l.customer_id, name: l.customer_name, phone: l.customer_phone, why: "Consultó por esta unidad", lead_id: l.id }); }
    for (const c of matches) if (!seen.has(c.id)) { seen.add(c.id); people.push({ id: c.id, name: c.name, phone: c.phone, why: (c.reasons || []).join(", ") || "Intereses compatibles" }); }
    if (!people.length) return;
    const link = ["publicado", "reservado"].includes(v.status) ? location.origin + "/autos/" + v.slug : "";
    const vehiculo = `${v.brand} ${v.model} ${v.year || ""}`.trim(); const precio = money(v.list_price, v.currency);
    L.modal({ title: `Bajó de ${money(oldPrice, v.currency)} a ${precio}: avisar a ${people.length} interesado${people.length === 1 ? "" : "s"}`, body: `<p class="muted small">El mensaje se abre en WhatsApp para revisarlo antes de enviar y queda registrado en la ficha del cliente.</p>
      ${L.table(people, [{ l: "Cliente", f: c => `<a href="#/cliente/${c.id}">${x(c.name)}</a><br><small class="muted">${x(c.phone || "Sin teléfono")}</small>` }, { l: "Por qué", f: c => `<small>${x(c.why)}</small>` },
        { l: "", f: c => c.phone ? `<a class="btn small wa" target="_blank" rel="noopener" data-drop-wa="${c.id}" href="${x(L.waUrl(c.phone, L.tpl("baja_precio", { nombre: L.first(c.name), vehiculo, precio, link })))}">WhatsApp</a>` : "" }])}`,
      onOpen: mo => $$("[data-drop-wa]", mo).forEach(a => a.addEventListener("click", () => {
        const c = people.find(z => z.id === Number(a.dataset.dropWa)); a.textContent = "Enviado ✓"; a.classList.add("ghost");
        if (L.can("leads.write")) L.post("/api/activities", { customer_id: c.id, lead_id: c.lead_id, type: "whatsapp", note: `Aviso de baja de precio: ${vehiculo} a ${precio}` }).catch(() => {});
      })) });
  }
  L.notifyPriceDrop = notifyPriceDrop;

  function adText(v) {
    const s = L.meta.settings; const link = location.origin + "/autos/" + v.slug;
    const price = s.site.show_prices && v.list_price ? money(v.list_price, v.currency) : "Consultar precio";
    const lines = (kind) => [
      `${v.brand} ${v.model} ${v.version || ""} ${v.year || ""}`.replace(/\s+/g, " ").trim(),
      kind === "ig" ? "" : null,
      `💲 ${price}`, v.km !== null ? `📍 ${L.num(v.km)} km` : null, [v.fuel, v.transmission, v.engine].filter(Boolean).length ? `⚙️ ${[v.fuel, v.transmission, v.engine].filter(Boolean).join(" · ")}` : null,
      v.color ? `🎨 ${v.color}` : null, "",
      v.features.length ? "Equipamiento: " + v.features.join(", ") + "." : null,
      v.description || null, "",
      v.warranty_info ? `Garantía: ${v.warranty_info}` : null,
      `${s.business.name}${s.business.address ? " · " + s.business.address + (s.business.city ? ", " + s.business.city : "") : ""}`,
      s.business.whatsapp ? `WhatsApp: ${s.business.whatsapp}` : (s.business.phone ? `Tel: ${s.business.phone}` : null),
      kind === "ig" ? "Link en la bio · " + link : `Más fotos y datos: ${link}`,
      kind === "ig" ? `\n#${v.brand.replace(/\s/g, "")} #${v.model.replace(/\s/g, "")} #autosusados #${(s.business.city || "argentina").replace(/\s/g, "").toLowerCase()} #${s.business.name.replace(/\s/g, "").toLowerCase()}` : null
    ].filter(l => l !== null).join("\n").replace(/\n{3,}/g, "\n\n");
    const pub = v.photos.filter(p => p.visibility === "public");
    L.modal({ title: "Texto para publicar", wide: true, body: `
      <p class="muted small">Copiá el texto y descargá las fotos para publicar en Facebook Marketplace, Instagram, portales o estados de WhatsApp. No se publica automáticamente: no hay integración con esas plataformas.</p>
      <div class="seg" role="group"><button class="on" data-k="mp">Marketplace / portales</button><button data-k="ig">Instagram</button></div>
      <textarea class="copy ad" rows="14" readonly>${x(lines("mp"))}</textarea>
      <div class="actions"><button class="btn" data-copy>Copiar texto</button>${!s.business.whatsapp && !s.business.phone ? `<span class="warn-t small">Configurá el WhatsApp o teléfono de la agencia para que aparezca en el texto.</span>` : ""}</div>
      <h4>Fotos (${pub.length})</h4><div class="photos">${pub.map((p, i) => `<figure class="ph-tile"><img src="${x(p.thumb)}" alt=""><figcaption><a href="${x(p.url)}" download="${x(v.code)}-${i + 1}">Descargar</a></figcaption></figure>`).join("") || "<p class='muted'>Sin fotos públicas.</p>"}</div>`,
      onOpen: mo => {
        const ta = $("textarea", mo);
        $$("[data-k]", mo).forEach(b => b.addEventListener("click", () => { $$("[data-k]", mo).forEach(z => z.classList.toggle("on", z === b)); ta.value = lines(b.dataset.k); }));
        $("[data-copy]", mo).addEventListener("click", () => { ta.select(); (navigator.clipboard ? navigator.clipboard.writeText(ta.value) : Promise.reject()).then(() => L.toast("Texto copiado"), () => { document.execCommand("copy"); L.toast("Texto copiado"); }); });
      } });
  }
  // Ficha para exhibir en el parabrisas del salón: precio grande, datos clave y dirección de la ficha web.
  // Imagen 1080×1350 para estados de WhatsApp, Instagram o Marketplace: foto principal, precio, datos y QR a la ficha.
  async function adImage(v) {
    const s = L.meta.settings; const b = s.business;
    const ph = (v.photos || []).filter(p => p.visibility === "public").sort((a, c) => (c.is_main - a.is_main) || (a.position - c.position))[0];
    const load = src => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error("No se pudo cargar " + src)); i.src = src; });
    try {
      const [img, qr, logo] = await Promise.all([load(ph.url), load(`/qr.svg?p=${encodeURIComponent("/autos/" + v.slug)}`), load(b.logo_url || "/assets/logo-web.png").catch(() => null)]);
      const W = 1080, H = 1350, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
      g.fillStyle = "#0d0d10"; g.fillRect(0, 0, W, H);
      const ih = 760, r = Math.max(W / img.width, ih / img.height), dw = img.width * r, dh = img.height * r; g.drawImage(img, (W - dw) / 2, (ih - dh) / 2, dw, dh);
      if (v.status === "reservado") { g.fillStyle = "#f59e0b"; g.fillRect(40, 40, 300, 70); g.fillStyle = "#111"; g.font = "bold 40px Arial"; g.fillText("RESERVADO", 60, 90); }
      g.fillStyle = "#d3202a"; g.fillRect(0, ih, W, 10);
      const fit = (t, max, size, weight = "bold") => { let z = size; do { g.font = `${weight} ${z}px Arial`; z -= 2; } while (g.measureText(t).width > max && z > 20); return t; };
      g.fillStyle = "#fff"; g.fillText(fit(`${v.brand} ${v.model}`, W - 80, 76), 40, ih + 100);
      g.fillStyle = "#c9c9cf"; g.fillText(fit([v.version, v.year].filter(Boolean).join(" · "), W - 80, 40, "normal"), 40, ih + 155);
      const data = [v.km !== null && v.km !== undefined ? L.num(v.km) + " km" : null, v.fuel, v.transmission].filter(Boolean).join("  ·  ");
      g.fillStyle = "#fff"; g.fillText(fit(data, W - 80, 38, "normal"), 40, ih + 215);
      const price = s.site.show_prices && v.list_price ? money(v.list_price, v.currency) : "Consultá el precio";
      g.fillStyle = "#fff"; g.fillText(fit(price, 620, 92), 40, ih + 340);
      g.fillStyle = "#fff"; g.fillRect(W - 300, ih + 240, 260, 260); g.drawImage(qr, W - 290, ih + 250, 240, 240);
      g.fillStyle = "#c9c9cf"; g.font = "normal 26px Arial"; g.fillText("Escaneá para ver fotos y datos", W - 300 - 380, ih + 470);
      if (logo) g.drawImage(logo, 40, H - 120, 80, 80);
      g.fillStyle = "#fff"; g.font = "bold 34px Arial"; g.fillText(b.name, logo ? 140 : 40, H - 85);
      g.fillStyle = "#c9c9cf"; g.font = "normal 26px Arial"; g.fillText([b.whatsapp || b.phone, b.city].filter(Boolean).join(" · "), logo ? 140 : 40, H - 48);
      const blob = await new Promise(ok => c.toBlob(ok, "image/jpeg", 0.9));
      const file = new File([blob], `${v.code}-${U_slug(v.brand + "-" + v.model)}.jpg`, { type: "image/jpeg" });
      const url = URL.createObjectURL(blob);
      L.modal({ title: "Imagen para redes", body: `<img src="${url}" alt="Vista previa" style="width:100%;max-width:360px;display:block;margin:0 auto 12px;border-radius:8px">
        <p class="muted small">1080 × 1350 px, sirve para estados de WhatsApp, Instagram y Marketplace. Si la unidad cambia de precio, generala de nuevo.</p>`,
        actions: `${navigator.canShare && navigator.canShare({ files: [file] }) ? `<button class="btn" data-share-img>Compartir</button>` : ""}<a class="btn ${navigator.canShare ? "ghost" : ""}" href="${url}" download="${x(file.name)}">Descargar</a>`,
        onOpen: mo => $("[data-share-img]", mo)?.addEventListener("click", () => navigator.share({ files: [file], text: `${v.brand} ${v.model} ${v.year || ""} — ${location.origin}/autos/${v.slug}` }).catch(() => {})) });
    } catch (e) { L.fail(e); }
  }
  const U_slug = t => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  function printSticker(v) {
    const s = L.meta.settings; const b = s.business;
    const url = (b.site_url || location.origin).replace(/^https?:\/\//, "").replace(/\/$/, "") + "/autos/" + v.slug;
    const price = s.site.show_prices && v.list_price ? money(v.list_price, v.currency) : "Consultar";
    const w = window.open("", "_blank"); if (!w) return L.toast("Permití las ventanas emergentes para imprimir", "err");
    w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Parabrisas ${x(v.code)}</title><style>
      @page{size:A4;margin:12mm}body{font-family:Arial,sans-serif;margin:0;color:#111}.st{border:6px solid #d3202a;border-radius:18px;padding:28px;min-height:250mm;display:flex;flex-direction:column;gap:14px}
      .hd{display:flex;justify-content:space-between;align-items:center}.hd img{height:90px}h1{font-size:46px;margin:0;line-height:1.05}h2{font-size:26px;margin:0;color:#444;font-weight:400}
      .price{font-size:78px;font-weight:900;color:#d3202a;margin:6px 0}.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px 24px;font-size:22px}.grid b{display:block;font-size:14px;color:#666;text-transform:uppercase}
      .feats{font-size:18px;color:#333}.ft{margin-top:auto;border-top:2px solid #ddd;padding-top:12px;font-size:20px}.qrrow{display:flex;gap:18px;align-items:center}.qr{width:150px;height:150px}.ft .u{font-size:22px;font-weight:700;word-break:break-all}
      @media print{button{display:none}}</style></head><body><div class="st">
      <div class="hd"><div><h1>${x(v.brand)} ${x(v.model)}</h1><h2>${x(v.version || "")}</h2></div><img src="${location.origin}${x(b.logo_url || "/assets/logo-web.png")}" alt=""></div>
      <div class="price">${x(price)}</div>
      <div class="grid">${[["Año", v.year], ["Kilómetros", v.km !== null ? L.num(v.km) : null], ["Combustible", v.fuel], ["Transmisión", v.transmission], ["Motor", v.engine], ["Color", v.color],
        ["VTV", v.vtv_until && v.vtv_until >= L.today() ? "Vigente hasta " + date(v.vtv_until) : null], ["Garantía", v.warranty_info]].filter(r => r[1]).map(r => `<div><b>${r[0]}</b>${x(r[1])}</div>`).join("")}</div>
      ${v.features.length ? `<div class="feats"><b>Equipamiento:</b> ${v.features.map(x).join(" · ")}</div>` : ""}
      <div class="ft"><div class="qrrow"><img class="qr" src="${location.origin}/qr.svg?p=${encodeURIComponent("/autos/" + v.slug)}" alt="QR"><div>Escaneá para ver fotos y todos los datos:<div class="u">${x(url)}</div></div></div>${b.whatsapp ? `WhatsApp: <b>${x(b.whatsapp)}</b> · ` : ""}${b.phone ? `Tel: ${x(b.phone)} · ` : ""}Código ${x(v.code)}</div>
      </div></body></html>`);
    w.document.close(); setTimeout(() => w.print(), 400);
  }
  function printVehicle(v) {
    L.print("Ficha " + v.code, `<h2>${x(v.brand)} ${x(v.model)} ${x(v.version || "")} ${v.year || ""}</h2>
      <p>Código ${x(v.code)} · Dominio ${x(v.plate || "—")} · ${v.km !== null ? L.num(v.km) + " km" : ""}</p>
      ${v.main_photo ? `<img src="${location.origin}${x(v.photos.find(p => p.is_main)?.url || v.main_photo)}" style="max-width:420px;border-radius:6px">` : ""}
      <table><tbody>${[["Combustible", v.fuel], ["Transmisión", v.transmission], ["Motor", v.engine], ["Color", v.color], ["Carrocería", v.body_type], ["Puertas", v.doors], ["Tracción", v.traction]].filter(r => r[1]).map(r => `<tr><th>${r[0]}</th><td>${x(r[1])}</td></tr>`).join("")}</tbody></table>
      <h2>Precio</h2><p style="font-size:22px"><b>${money(v.list_price, v.currency)}</b></p>
      ${v.features.length ? `<h2>Equipamiento</h2><p>${v.features.map(x).join(" · ")}</p>` : ""}
      ${v.description ? `<h2>Descripción</h2><p>${x(v.description)}</p>` : ""}`);
  }

  // ---------- Tareas (compartido) ----------
  L.tasksTable = (rows) => L.table(rows, [
    { l: "", f: t => `<input type="checkbox" data-done="${t.id}" ${t.status === "hecha" ? "checked" : ""} ${["cancelada"].includes(t.status) ? "disabled" : ""} aria-label="Marcar hecha">` },
    { l: "Tarea", f: t => `<span class="${t.status === "hecha" ? "done" : ""}">${x(t.title)}</span>${L.demo(t)}<br><small class="muted">${x({ tarea: "Tarea", preparacion: "Preparación", visita: "Visita", prueba_manejo: "Prueba de manejo", llamada: "Llamada", entrega: "Entrega", documentacion: "Documentación", posventa: "Posventa" }[t.type] || t.type)}${t.vehicle_code ? " · " + x(t.vehicle_code) : ""}${t.customer_name ? " · " + x(t.customer_name) : ""}${t.sale_number ? " · " + x(t.sale_number) : ""}</small>` },
    { l: "Vence", f: t => `<span class="${t.due_at && t.due_at.slice(0, 10) < L.today() && !["hecha", "cancelada"].includes(t.status) ? "neg" : ""}">${L.dt(t.due_at)}</span>` },
    { l: "Prioridad", f: t => L.badge(t.priority, { alta: "red", media: "amber", baja: "gray" }[t.priority]) },
    { l: "Responsable", f: t => x(t.assigned_name || "—") },
    { l: "Estado", f: t => L.badge({ pendiente: "Pendiente", en_curso: "En curso", hecha: "Hecha", cancelada: "Cancelada" }[t.status], { pendiente: "amber", en_curso: "blue", hecha: "green", cancelada: "gray" }[t.status]) },
    { l: "", f: t => `<button class="link small" data-edit-task="${t.id}">Editar</button>` }
  ], { empty: "Sin tareas." });
  L.bindTaskRows = root => {
    $$("[data-done]", root).forEach(c => c.addEventListener("change", () => L.put("/api/tasks/" + c.dataset.done, { status: c.checked ? "hecha" : "pendiente" }).then(() => { L.toast(c.checked ? "Tarea completada" : "Tarea reabierta"); L.invalidateCounts(); L.render(); }, L.fail)));
    $$("[data-edit-task]", root).forEach(b => b.addEventListener("click", async () => {
      const t = (await L.get("/api/tasks?status=todas")).rows.find(r => r.id === Number(b.dataset.editTask)); if (t) L.actions.newTask(t);
    }));
  };
})(window.L);
