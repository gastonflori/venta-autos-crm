/* Lake Motors — panel interno. Núcleo: API, router, componentes y utilidades. */
"use strict";
window.L = (function () {
  const L = { views: {}, meta: null, user: null };
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  L.$ = $; L.$$ = $$;

  // ---------- Formato ----------
  const x = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  L.x = x;
  const nf0 = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
  const nf2 = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  L.money = (n, cur = "ARS", dec = false) => n === null || n === undefined || n === "" ? "—" : (cur === "USD" ? "US$ " : "$ ") + (dec ? nf2 : nf0).format(Number(n));
  L.moneyMap = (obj, empty = "—") => { const e = Object.entries(obj || {}).filter(([, v]) => v); return e.length ? e.map(([c, v]) => L.money(v, c)).join(" · ") : empty; };
  L.num = n => n === null || n === undefined ? "—" : nf0.format(n);
  L.date = d => d ? String(/Z$/.test(String(d)) ? new Date(Date.parse(d) - 3 * 3600e3).toISOString() : d).slice(0, 10).split("-").reverse().join("/") : "—";
  // Las marcas de tiempo del sistema están en UTC (terminan en Z); las cargadas a mano ya son hora local.
  L.local = d => { if (!d) return d; const t = String(d); return /Z$|[+-]\d\d:\d\d$/.test(t) ? new Date(Date.parse(t) - 3 * 3600e3).toISOString().slice(0, 16) : t; };
  L.dt = d => { if (!d) return "—"; const t = L.local(d); return L.date(t) + (String(t).length > 10 ? " " + String(t).slice(11, 16) : ""); };
  L.ago = iso => {
    if (!iso) return "";
    const s = (Date.now() - Date.parse(iso)) / 1000;
    if (s < 60) return "recién"; if (s < 3600) return `hace ${Math.floor(s / 60)} min`; if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
    return `hace ${Math.floor(s / 86400)} d`;
  };
  L.today = (off = 0) => { const d = new Date(Date.now() - 3 * 3600e3 + off * 864e5); return d.toISOString().slice(0, 10); };
  L.can = p => !!L.user && (L.user.perms.includes("*") || L.user.perms.includes(p));
  L.isAdmin = () => L.user?.role === "admin";

  // ---------- API ----------
  L.api = async (path, opts = {}) => {
    let res;
    try { res = await fetch(path, { method: opts.method || "GET", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-Requested-With": "lake-panel" }, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined }); }
    catch { throw Object.assign(new Error("No hay conexión con el servidor. Revisá internet y probá de nuevo."), { status: 0 }); }
    const text = await res.text();
    // Respuestas que no son de la API (por ejemplo, una página de error del hosting mientras se actualiza) no se muestran tal cual.
    let data = {}; try { data = text ? JSON.parse(text) : {}; } catch { data = { error: res.status >= 500 ? "El sistema no está disponible en este momento (puede estar actualizándose). Probá de nuevo en un minuto." : res.status === 413 ? "El archivo es demasiado grande." : "Respuesta inesperada del servidor." }; }
    if (res.status === 401 && !path.startsWith("/api/auth/login")) { L.user = null; L.go("#/login"); throw new Error(data.error || "Sesión expirada"); }
    if (!res.ok) { const e = new Error(data.error || "Error del servidor"); e.details = data.details; e.status = res.status; throw e; }
    return data;
  };
  L.get = p => L.api(p);
  L.post = (p, b = {}) => L.api(p, { method: "POST", body: b });
  L.put = (p, b = {}) => L.api(p, { method: "PUT", body: b });
  L.del = (p, b = {}) => L.api(p, { method: "DELETE", body: b });
  L.qs = o => { const p = new URLSearchParams(); Object.entries(o || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== "") p.set(k, v); }); const s = p.toString(); return s ? "?" + s : ""; };

  // ---------- Notificaciones ----------
  L.toast = (msg, kind = "ok") => {
    const t = document.createElement("div"); t.className = "toast " + kind; t.setAttribute("role", kind === "err" ? "alert" : "status"); t.textContent = msg;
    $("#toasts").appendChild(t); setTimeout(() => t.classList.add("out"), kind === "err" ? 6000 : 3200); setTimeout(() => t.remove(), kind === "err" ? 6600 : 3800);
  };
  L.fail = e => L.toast(e.message || String(e), "err");

  // ---------- Modal ----------
  L.modal = ({ title, body, wide, onOpen, actions }) => new Promise(resolve => {
    const wrap = document.createElement("div");
    wrap.className = "modal-bg";
    wrap.innerHTML = `<div class="modal ${wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-labelledby="mt"><div class="modal-head"><h2 id="mt">${x(title)}</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div><div class="modal-body">${body}</div>${actions ? `<div class="modal-foot">${actions}</div>` : ""}</div>`;
    document.body.appendChild(wrap); document.body.classList.add("noscroll");
    const prevFocus = document.activeElement;
    let close = val => { wrap.remove(); if (!$(".modal-bg")) document.body.classList.remove("noscroll"); prevFocus?.focus?.(); resolve(val); };
    wrap.addEventListener("click", e => { if (e.target === wrap || e.target.closest("[data-close]")) close(null); });
    const onKey = e => { if (e.key === "Escape" && document.querySelectorAll(".modal-bg")[document.querySelectorAll(".modal-bg").length - 1] === wrap) { e.stopPropagation(); close(null); } };
    document.addEventListener("keydown", onKey);
    const _close = close; close = val => { document.removeEventListener("keydown", onKey); _close(val); };
    const first = wrap.querySelector("input:not([type=hidden]),select,textarea,button:not([data-close])");
    setTimeout(() => first?.focus(), 30);
    onOpen?.(wrap.querySelector(".modal"), close);
  });
  L.confirm = (text, { title = "Confirmar", ok = "Confirmar", danger = false, input = null } = {}) => L.modal({
    title, body: `<p>${text}</p>${input ? `<label class="fld full">${x(input)}<textarea name="reason" rows="2" required></textarea></label>` : ""}`,
    actions: `<button class="btn ghost" data-close>Cancelar</button><button class="btn ${danger ? "danger" : ""}" data-ok>${x(ok)}</button>`,
    onOpen: (m, close) => m.querySelector("[data-ok]").addEventListener("click", () => {
      if (input) { const v = m.querySelector("textarea").value.trim(); if (!v) { m.querySelector("textarea").focus(); L.toast("Completá el motivo", "err"); return; } close(v); } else close(true);
    })
  });
  // Formulario en modal: fields = HTML; submit(data) debe devolver promesa; cierra si resuelve.
  L.formModal = ({ title, fields, submit, ok = "Guardar", wide, onOpen }) => L.modal({
    title, wide, body: `<form class="form" novalidate>${fields}<p class="form-err" role="alert"></p><div class="modal-foot inline"><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn" type="submit">${x(ok)}</button></div></form>`,
    onOpen: (m, close) => {
      const f = m.querySelector("form");
      onOpen?.(f, m);
      f.addEventListener("submit", async ev => {
        ev.preventDefault();
        const btn = f.querySelector("button[type=submit]"); const err = f.querySelector(".form-err"); err.textContent = "";
        const missing = $$("[required]", f).find(i => !String(i.value || "").trim());
        if (missing) { err.textContent = `Completá: ${missing.closest("label")?.firstChild?.textContent?.trim() || missing.name}`; missing.focus(); return; }
        btn.disabled = true; btn.classList.add("loading");
        try { const r = await submit(L.formData(f), f); close(r ?? true); }
        catch (e) {
          if (e.details?.can_force && await L.confirm(x(e.message) + "<br><br>¿Querés continuar igual?", { ok: "Continuar igual" })) {
            try { const r = await submit({ ...L.formData(f), force: true }, f); close(r ?? true); return; } catch (e2) { err.textContent = e2.message; }
          } else err.textContent = e.message;
        }
        finally { btn.disabled = false; btn.classList.remove("loading"); }
      });
    }
  });
  L.formData = f => {
    const o = {};
    for (const el of f.elements) {
      if (!el.name || el.disabled) continue;
      if (el.type === "checkbox") {
        if (el.dataset.multi !== undefined) { o[el.name] = o[el.name] || []; if (el.checked) o[el.name].push(el.value); }
        else o[el.name] = el.checked;
      } else if (el.type === "radio") { if (el.checked) o[el.name] = el.value; }
      else o[el.name] = el.value;
    }
    return o;
  };
  // Campo de formulario
  L.fld = (name, label, value, o = {}) => {
    const id = "f_" + name + "_" + Math.random().toString(36).slice(2, 7);
    const req = o.required ? "required" : ""; const cls = `fld ${o.full ? "full" : ""} ${o.cls || ""}`;
    const hint = o.hint ? `<small>${o.hint}</small>` : "";
    if (o.type === "select") {
      const opts = (o.options || []).map(op => { const [v, l] = Array.isArray(op) ? op : [op, op]; return `<option value="${x(v)}" ${String(v) === String(value ?? "") ? "selected" : ""}>${x(l)}</option>`; }).join("");
      return `<label class="${cls}" for="${id}">${x(label)}${o.required ? " *" : ""}<select id="${id}" name="${name}" ${req} ${o.attrs || ""}>${o.empty !== false ? `<option value="">${x(o.empty || "—")}</option>` : ""}${opts}</select>${hint}</label>`;
    }
    if (o.type === "textarea") return `<label class="${cls}" for="${id}">${x(label)}${o.required ? " *" : ""}<textarea id="${id}" name="${name}" rows="${o.rows || 3}" ${req} maxlength="${o.max || 5000}" ${o.attrs || ""}>${x(value)}</textarea>${hint}</label>`;
    if (o.type === "checkbox") return `<label class="chk ${o.full ? "full" : ""}"><input type="checkbox" name="${name}" ${value ? "checked" : ""} ${o.attrs || ""}> ${x(label)}</label>`;
    const type = o.type || "text";
    const extra = type === "number" ? `step="${o.step || "any"}" inputmode="decimal" ${o.min !== undefined ? `min="${o.min}"` : ""}` : "";
    return `<label class="${cls}" for="${id}">${x(label)}${o.required ? " *" : ""}<input id="${id}" type="${type}" name="${name}" value="${x(value ?? "")}" ${req} ${extra} ${o.list ? `list="${o.list}"` : ""} placeholder="${x(o.ph || "")}" ${o.attrs || ""} autocomplete="${o.ac || "off"}">${hint}</label>`;
  };
  L.userOptions = (roles) => (L.meta.users || []).filter(u => !roles || roles.includes(u.role)).map(u => [u.id, u.name]);
  L.accountOptions = cur => (L.meta.accounts || []).filter(a => !cur || a.currency === cur).map(a => [a.id, `${a.name} (${a.currency})`]);
  L.methodOptions = () => L.meta.settings.lists.payment_methods;

  // Selector de cliente con búsqueda
  L.customerPicker = (name = "customer_id", label = "Cliente", value = null, valueLabel = "") => `
    <div class="fld full picker" data-picker="${name}"><span>${x(label)} *</span>
      <input type="hidden" name="${name}" value="${x(value || "")}">
      <input type="search" class="picker-q" placeholder="Buscar por nombre, teléfono o DNI…" value="${x(valueLabel)}" autocomplete="off" aria-label="${x(label)}">
      <div class="picker-res" role="listbox"></div>
      <button type="button" class="link small" data-new-customer>+ Cliente nuevo</button>
      <div class="picker-new hidden">
        <div class="grid2">${L.fld("nc_name", "Nombre y apellido")}${L.fld("nc_phone", "Teléfono", "", { type: "tel" })}${L.fld("nc_email", "Email", "", { type: "email" })}${L.fld("nc_doc_number", "DNI / CUIT")}</div>
      </div>
    </div>`;
  L.bindPickers = root => {
    $$("[data-picker]", root).forEach(p => {
      const hid = p.querySelector("input[type=hidden]"), q = p.querySelector(".picker-q"), res = p.querySelector(".picker-res");
      let t;
      q.addEventListener("input", () => {
        hid.value = ""; clearTimeout(t);
        if (q.value.trim().length < 2) { res.innerHTML = ""; return; }
        t = setTimeout(async () => {
          const r = await L.get("/api/customers" + L.qs({ q: q.value.trim() })).catch(() => ({ rows: [] }));
          res.innerHTML = r.rows.slice(0, 8).map(c => `<button type="button" role="option" data-id="${c.id}" data-name="${x(c.name)}">${x(c.name)} <small>${x(c.phone || c.email || "")}</small></button>`).join("") || `<p class="muted small">Sin resultados. Podés crear uno nuevo.</p>`;
        }, 220);
      });
      res.addEventListener("click", e => { const b = e.target.closest("button[data-id]"); if (!b) return; hid.value = b.dataset.id; q.value = b.dataset.name; res.innerHTML = ""; p.querySelector(".picker-new").classList.add("hidden"); });
      p.querySelector("[data-new-customer]").addEventListener("click", () => { p.querySelector(".picker-new").classList.toggle("hidden"); hid.value = ""; });
    });
  };
  // Devuelve {customer_id} o {customer:{...}} según lo elegido en el picker
  L.pickerValue = (d, name = "customer_id") => {
    if (d[name]) return { [name]: Number(d[name]) };
    if (d.nc_name) return { customer: { name: d.nc_name, phone: d.nc_phone, email: d.nc_email, doc_number: d.nc_doc_number, doc_type: d.nc_doc_number ? "DNI" : "" } };
    return {};
  };

  // ---------- Tablas ----------
  // cols: [{k, l, f:(row)=>html, cls, sort}]
  L.table = (rows, cols, { empty = "Sin registros.", onRow, rowCls } = {}) => {
    if (!rows.length) return `<div class="empty">${empty}</div>`;
    return `<div class="tbl-wrap" tabindex="0" role="region" aria-label="Tabla"><table class="tbl"><thead><tr>${cols.map(c => `<th class="${c.cls || ""}">${x(c.l)}</th>`).join("")}</tr></thead><tbody>
      ${rows.map((r, i) => `<tr ${onRow ? `data-href="${x(onRow(r))}" tabindex="0"` : ""} class="${rowCls ? rowCls(r) : ""}">${cols.map(c => `<td class="${c.cls || ""}" data-label="${x(c.l)}">${c.f ? c.f(r, i) : x(r[c.k] ?? "")}</td>`).join("")}</tr>`).join("")}
    </tbody></table></div>`;
  };
  L.badge = (text, kind = "") => `<span class="badge ${kind}">${x(text)}</span>`;
  const VST = { ingresado: "gray", revision: "amber", preparacion: "amber", listo: "blue", publicado: "green", reservado: "purple", vendido: "dark", entregado: "dark", retirado: "gray" };
  L.vstatus = v => L.badge(L.meta.enums.vehicle_statuses[v] || v, VST[v]);
  const LST = { nueva: "red", contactado: "amber", interesado: "blue", visita: "blue", negociacion: "purple", reservado: "purple", vendido: "green", descartado: "gray" };
  L.lstatus = s => L.badge(L.meta.enums.lead_statuses[s] || s, LST[s]);
  L.demo = r => r && r.is_demo ? ` <span class="badge demo" title="Dato de demostración">DEMO</span>` : "";

  // ---------- Router ----------
  L.route = () => {
    const h = location.hash || "#/";
    const [path, query] = h.slice(1).split("?");
    const parts = path.split("/").filter(Boolean);
    return { name: parts[0] || "inicio", id: parts[1], sub: parts[2], q: Object.fromEntries(new URLSearchParams(query || "")) };
  };
  L.go = h => { if (location.hash === h) L.render(); else location.hash = h; };
  L.setQuery = (patch) => {
    const r = L.route(); const q = { ...r.q, ...patch };
    Object.keys(q).forEach(k => (q[k] === "" || q[k] === undefined || q[k] === null) && delete q[k]);
    const base = "#/" + [r.name, r.id, r.sub].filter(Boolean).join("/");
    history.replaceState(null, "", base + L.qs(q)); L.render();
  };
  let renderSeq = 0;
  L.render = async () => {
    const r = L.route();
    if (!L.user && r.name !== "login") return L.go("#/login");
    if (r.name === "login") return L.views.login();
    if (L.user.must_change_password && r.name !== "clave") return L.go("#/clave");
    renderShell(r);
    const view = L.views[r.name];
    const main = $("#main");
    const seq = ++renderSeq;
    if (!view) { main.innerHTML = `<div class="empty">Sección inexistente. <a href="#/">Volver al inicio</a></div>`; return; }
    const navPerm = (NAV.find(n => n[0] === r.name) || [])[3];
    if (navPerm && !L.can(navPerm)) { main.innerHTML = `<div class="empty">Esta sección no está disponible para tu rol. <a href="#/">Volver al inicio</a></div>`; return; }
    main.innerHTML = `<div class="loading-block" aria-busy="true">Cargando…</div>`;
    try {
      const html = await view(r);
      if (seq !== renderSeq) return;
      if (typeof html === "string") main.innerHTML = html;
      view.after?.(main, r);
      $$("tr[data-href]", main).forEach(tr => {
        tr.addEventListener("click", e => { if (!e.target.closest("a,button,input,select")) location.hash = tr.dataset.href; });
        tr.addEventListener("keydown", e => { if (e.key === "Enter") location.hash = tr.dataset.href; });
      });
      main.focus({ preventScroll: true });
    } catch (e) {
      if (seq !== renderSeq) return;
      main.innerHTML = e.status === 403 ? `<div class="empty">No tenés permiso para ver esto. <a href="#/">Volver al inicio</a></div>` : e.status === 404 ? `<div class="empty">No encontramos lo que buscabas (puede haber sido eliminado). <a href="#/">Volver al inicio</a></div>` : `<div class="empty err">No se pudo cargar: ${x(e.message)} <button class="btn small" data-retry>Reintentar</button></div>`;
    }
  };
  L.refresh = () => L.render();

  const NAV = [
    ["inicio", "Inicio", "M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"],
    ["stock", "Stock", "M5 16l1.5-5A2 2 0 0 1 8.4 9.5h7.2a2 2 0 0 1 1.9 1.5L19 16M3 16h18v3a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H6v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z", "vehicles.read"],
    ["taller", "Taller", "M4 20l6-6M14 10l6-6M11 5a5 5 0 0 0 7 7l-9 9-5-5 9-9a5 5 0 0 0-2-2z", "vehicles.read"],
    ["mercado-libre", "Mercado Libre", "M4 4h16v16H4zM4 9h16M8 13h8M8 17h5", "settings"],
    ["consultas", "Consultas", "M4 4h16v12H7l-3 3z", "leads.read"],
    ["clientes", "Clientes", "M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM4 21a8 8 0 0 1 16 0", "customers.read"],
    ["operaciones", "Reservas y ventas", "M4 7h16M4 12h16M4 17h10", "deals.read"],
    ["cuotas", "Cuotas y cobranzas", "M3 6h18v12H3zM3 10h18M7 15h4", "installments.read"],
    ["caja", "Caja y pagos", "M4 7h16v12H4zM8 7V5h8v2M12 11v4M10 13h4", "cash.read"],
    ["agenda", "Agenda y tareas", "M5 5h14v15H5zM5 9h14M9 3v4M15 3v4"],
    ["tasaciones", "Tasaciones", "M4 19h16M6 16l4-8 4 5 4-9", "appraisals.write"],
    ["reportes", "Reportes", "M5 20V10M12 20V4M19 20v-7", "reports.read"],
    ["actividad", "Actividad", "M12 8v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "audit.read"],
    ["config", "Configuración", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .3-1.5-1.5.3-2-3-1-1 2h-2l-1-2-3 1 .3 2L6.6 8.3 4.6 8l-1 3 2 1v2l-2 1 1 3 2-.3 1.4 1.4-.3 2 3 1 1-2h2l1 2 3-1-.3-2 1.5-1.4 2 .3 1-3-2-1z", "settings"],
    ["ayuda", "Ayuda", "M4 5h7a4 4 0 0 1 4 4v11H8a4 4 0 0 0-4 1zM20 5h-3a4 4 0 0 0-4 4v11h3a4 4 0 0 1 4 1z"]
  ];
  function renderShell(r) {
    if (!$("#shell")) {
      const b = L.meta.settings.business;
      document.body.innerHTML = `
<div id="shell">
  <aside id="side" aria-label="Menú">
    <div class="side-brand"><img src="${x(b.logo_url || "/assets/logo-web.png")}" alt=""><div><strong>${x(b.name)}</strong><small>Panel interno</small></div></div>
    <nav id="nav"></nav>
    <div class="side-foot"><a href="/" target="_blank" rel="noopener">Ver sitio público ↗</a></div>
  </aside>
  <div id="side-bg"></div>
  <div id="content">
    <header id="topbar">
      <button class="icon-btn" id="menu-btn" aria-label="Abrir menú">☰</button>
      <div class="gsearch"><input type="search" id="gq" placeholder="Buscar unidad, dominio, VIN, cliente u operación…" aria-label="Búsqueda global" autocomplete="off"><div id="gres" class="gres hidden"></div></div>
      <button class="btn small hide-sm" id="quick-new">+ Nuevo</button>
      <div class="umenu"><button class="icon-btn user-btn" id="ubtn" aria-haspopup="true">${x(L.user.name.split(" ")[0])} ▾</button>
        <div class="udrop hidden" id="udrop"><p><strong>${x(L.user.name)}</strong><br><small>${x(L.user.role_label)}</small></p><a href="#/ayuda">Ayuda</a><a href="#/clave">Cambiar contraseña</a><button id="logout">Cerrar sesión</button></div></div>
    </header>
    ${L.meta.settings.demo?.loaded ? `<div class="demo-strip">Modo demostración: hay datos ficticios cargados (marcados DEMO). Podés eliminarlos en Configuración → Datos de demostración.</div>` : ""}
    <main id="main" tabindex="-1"></main>
    <button class="fab" id="fab-new" aria-label="Crear nuevo">+</button>
  </div>
</div><div id="toasts" aria-live="polite"></div>`;
      bindShell();
    }
    $("#nav").innerHTML = NAV.filter(n => !n[3] || L.can(n[3])).map(n => `<a href="#/${n[0]}" class="${r.name === n[0] || (n[0] === "stock" && ["vehiculo", "ingreso"].includes(r.name)) || (n[0] === "operaciones" && r.name === "venta") || (n[0] === "clientes" && r.name === "cliente") ? "active" : ""}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${n[2]}"/></svg>${n[1]}<span class="nav-count" data-count="${n[0]}"></span></a>`).join("");
    document.body.classList.remove("menu-open");
    updateCounts();
  }
  let countsAt = 0;
  async function updateCounts() {
    if (Date.now() - countsAt < 60000) return paintCounts();
    countsAt = Date.now();
    try { L._counts = await L.get("/api/dashboard"); } catch { return; }
    paintCounts();
  }
  function paintCounts() {
    const d = L._counts; if (!d) return;
    const set = (k, n) => { const el = $(`[data-count="${k}"]`); if (el) el.textContent = n ? n : ""; };
    set("consultas", d.leads.unanswered); set("cuotas", d.installments?.overdue.count || 0); set("agenda", d.tasks.overdue + d.tasks.today);
  }
  L.invalidateCounts = () => { countsAt = 0; };
  function bindShell() {
    $("#menu-btn").addEventListener("click", () => document.body.classList.toggle("menu-open"));
    $("#side-bg").addEventListener("click", () => document.body.classList.remove("menu-open"));
    $("#ubtn").addEventListener("click", () => $("#udrop").classList.toggle("hidden"));
    document.addEventListener("click", e => { if (!e.target.closest(".umenu")) $("#udrop")?.classList.add("hidden"); if (!e.target.closest(".gsearch")) $("#gres")?.classList.add("hidden"); });
    $("#logout").addEventListener("click", async () => { await L.post("/api/auth/logout").catch(() => {}); L.user = null; location.hash = "#/login"; location.reload(); });
    $("#quick-new").addEventListener("click", () => L.quickNew());
    $("#fab-new").addEventListener("click", () => L.quickNew());
    const gq = $("#gq"), gres = $("#gres"); let t;
    gq.addEventListener("input", () => {
      clearTimeout(t);
      if (gq.value.trim().length < 2) { gres.classList.add("hidden"); return; }
      t = setTimeout(async () => {
        const r = await L.get("/api/search?q=" + encodeURIComponent(gq.value.trim())).catch(() => null);
        if (!r) return;
        const items = [
          ...r.vehicles.map(v => `<a href="#/vehiculo/${v.id}"><b>${x(v.brand)} ${x(v.model)}</b> ${x(v.version || "")} ${v.year || ""} <small>${x(v.code)} · ${x(v.plate || "s/dominio")} · ${x(v.status_label)}</small></a>`),
          ...r.customers.map(c => `<a href="#/cliente/${c.id}"><b>${x(c.name)}</b> <small>Cliente · ${x(c.phone || c.email || "")}</small></a>`),
          ...r.sales.map(s => `<a href="#/venta/${s.id}"><b>${x(s.number)}</b> <small>${x(s.customer)} · ${x(s.vehicle)}</small></a>`),
          ...(r.receipts || []).map(k => `<a href="${k.sale_id ? "#/venta/" + k.sale_id : k.customer_id ? "#/cliente/" + k.customer_id : "#/caja"}"><b>Recibo N° ${String(k.number).padStart(6, "0")}</b> <small>${x(k.customer || "")} · ${L.money(k.amount, k.currency)} · ${L.date(k.date)}</small></a>`)
        ];
        gres.innerHTML = items.join("") || `<p class="muted">Sin resultados para "${x(gq.value)}"</p>`;
        gres.classList.remove("hidden");
      }, 200);
    });
    gres.addEventListener("click", e => { if (e.target.closest("a")) { gres.classList.add("hidden"); gq.value = ""; } });
    gq.addEventListener("keydown", e => { if (e.key === "Enter") { const a = gres.querySelector("a"); if (a) { location.hash = a.getAttribute("href"); gres.classList.add("hidden"); gq.value = ""; } } });
  }
  L.quickNew = () => L.modal({ title: "Crear nuevo", body: `<div class="quick">
      ${L.can("vehicles.write") ? `<a class="qbtn" href="#/ingreso" data-close>🚗<span>Ingresar unidad</span></a>` : ""}
      ${L.can("leads.write") ? `<button class="qbtn" data-q="lead">💬<span>Consulta / oportunidad</span></button>` : ""}
      ${L.can("customers.write") ? `<button class="qbtn" data-q="cliente">👤<span>Cliente</span></button>` : ""}
      ${L.can("deals.write") ? `<button class="qbtn" data-q="reserva">📌<span>Reserva</span></button><button class="qbtn" data-q="venta">🤝<span>Venta</span></button>` : ""}
      ${L.can("cash.write") ? `<button class="qbtn" data-q="mov">💵<span>Movimiento de caja</span></button>` : ""}
      ${L.can("expenses.write") ? `<button class="qbtn" data-q="gasto">🧾<span>Gasto / cuenta a pagar</span></button>` : ""}
      <button class="qbtn" data-q="tarea">✅<span>Tarea o cita</span></button>
    </div>`, onOpen: (m, close) => m.addEventListener("click", e => {
      const b = e.target.closest("[data-q]"); if (!b) return; close();
      ({ lead: () => L.actions.newLead(), cliente: () => L.actions.newCustomer(), reserva: () => L.actions.newReservation(), venta: () => L.actions.newSale(), mov: () => L.actions.newMovement(), gasto: () => L.actions.newExpense(), tarea: () => L.actions.newTask() })[b.dataset.q]();
    }) });
  L.actions = {};
  // Plantillas de mensajes (Configuración → Mensajes). Variables: {nombre} {agencia} {vehiculo} {link} {detalle} {total}
  L.tpl = (key, vars = {}) => {
    const t = (L.meta.settings.messages || {})[key] || "";
    const all = { agencia: L.meta.settings.business.name, ...vars };
    return t.replace(/\{(\w+)\}/g, (m, k) => all[k] !== undefined && all[k] !== null ? String(all[k]) : "").replace(/\s+([.,!?])/g, "$1").replace(/ {2,}/g, " ").trim();
  };
  L.first = name => String(name || "").split(" ")[0];

  // ---------- Imágenes: redimensión en el navegador ----------
  L.resizeImage = (file, max = 1600, quality = 0.82) => new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) return reject(new Error(`"${file.name}": formato no admitido (usá JPG, PNG o WEBP)`));
    if (file.size > 25 * 1048576) return reject(new Error(`"${file.name}" supera 25 MB`));
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => {
      const make = m => {
        const s = Math.min(1, m / Math.max(img.width, img.height));
        const c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        let d = c.toDataURL("image/webp", quality);
        if (!d.startsWith("data:image/webp")) d = c.toDataURL("image/jpeg", quality);
        return { data: d, w: c.width, h: c.height };
      };
      const big = make(max), th = make(480);
      URL.revokeObjectURL(url);
      resolve({ data: big.data, thumb: th.data, width: big.w, height: big.h, name: file.name });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`No se pudo leer "${file.name}". Si es HEIC, exportala como JPG.`)); };
    img.src = url;
  });
  L.fileToDataUrl = file => new Promise((resolve, reject) => {
    if (file.size > 10 * 1048576) return reject(new Error(`"${file.name}" supera 10 MB`));
    if (!/^(application\/pdf|image\/(jpeg|png|webp))$/.test(file.type)) return reject(new Error(`"${file.name}": solo PDF, JPG, PNG o WEBP`));
    const fr = new FileReader(); fr.onload = () => resolve(fr.result); fr.onerror = () => reject(new Error("No se pudo leer el archivo")); fr.readAsDataURL(file);
  });
  // Subir documento privado
  L.uploadDocs = async (owner_type, owner_id, files, category) => {
    let ok = 0;
    for (const f of files) {
      try {
        const data = f.type.startsWith("image/") ? (await L.resizeImage(f, 2000, 0.85)).data : await L.fileToDataUrl(f);
        await L.post("/api/files", { owner_type, owner_id, data, name: f.name, category }); ok++;
      } catch (e) { L.fail(e); }
    }
    if (ok) L.toast(`${ok} archivo(s) adjuntado(s)`);
    return ok;
  };
  L.docsBlock = (owner_type, owner_id, docs, { title = "Documentos", categories } = {}) => `
    <div class="card"><div class="card-head"><h3>${x(title)}</h3>
      ${L.can("files.private") ? `<label class="btn small ghost upl">Adjuntar<input type="file" multiple accept="application/pdf,image/*" data-docs="${owner_type}:${owner_id}" hidden></label>` : ""}</div>
      ${categories ? `<label class="fld inline-sm">Tipo de documento<select data-doc-cat>${categories.map(c => `<option>${x(c)}</option>`).join("")}</select></label>` : ""}
      ${docs.length ? `<ul class="docs">${docs.map(d => `<li><a href="${x(d.url)}" target="_blank" rel="noopener">${d.mime === "application/pdf" ? "📄" : "🖼️"} ${x(d.original_name || d.category || "archivo")}</a> <small>${x(d.category || "")} · ${L.date(d.created_at)} · ${Math.round(d.size / 1024)} KB</small> <button class="link danger small" data-del-file="${d.id}">Quitar</button></li>`).join("")}</ul>` : `<p class="muted">Sin documentos adjuntos.</p>`}
      <p class="muted small">Archivos privados: solo los ve el personal autorizado. PDF, JPG, PNG o WEBP hasta 10 MB.</p></div>`;
  L.bindDocs = root => {
    $$("[data-docs]", root).forEach(inp => inp.addEventListener("change", async () => {
      const [t, id] = inp.dataset.docs.split(":");
      const cat = inp.closest(".card")?.querySelector("[data-doc-cat]")?.value;
      if (await L.uploadDocs(t, Number(id), Array.from(inp.files), cat)) L.render();
    }));
    $$("[data-del-file]", root).forEach(b => b.addEventListener("click", async () => {
      if (!await L.confirm("¿Quitar este archivo? Queda registrado en el historial.", { danger: true, ok: "Quitar" })) return;
      try { await L.del("/api/files/" + b.dataset.delFile); L.toast("Archivo quitado"); L.render(); } catch (e) { L.fail(e); }
    }));
  };

  // ---------- Impresión ----------
  L.print = (title, html, opts = {}) => {
    const b = L.meta.settings.business;
    const w = window.open("", "_blank");
    if (!w) return L.toast("Permití las ventanas emergentes para imprimir", "err");
    w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${x(title)}</title><style>
      body{font:13px/1.45 Arial,sans-serif;color:#111;margin:28px}h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:18px 0 6px;border-bottom:1px solid #ccc;padding-bottom:3px}
      .hd{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #d3202a;padding-bottom:10px;margin-bottom:14px}.hd img{height:64px}
      table{width:100%;border-collapse:collapse;margin:6px 0}th,td{border:1px solid #bbb;padding:5px 7px;text-align:left;vertical-align:top}th{background:#f1f1f1}
      .r{text-align:right}.muted{color:#666}.sig{display:flex;gap:40px;margin-top:60px}.sig div{flex:1;border-top:1px solid #333;padding-top:4px;text-align:center}
      .note{font-size:11px;color:#555;margin-top:24px;border-top:1px solid #ddd;padding-top:6px}@media print{body{margin:12mm}button{display:none}}
    </style></head><body><div class="hd"><div><h1>${x(b.name)}</h1><div class="muted">${x([b.address, b.city].filter(Boolean).join(", "))} ${b.phone ? "· Tel " + x(b.phone) : ""} ${b.email ? "· " + x(b.email) : ""}</div></div><img src="${location.origin}${x(b.logo_url || "/assets/logo-web.png")}" alt=""></div>
    ${html}<p class="note">${opts.note ? x(opts.note) : `Documento interno generado el ${new Date().toLocaleString("es-AR")} por ${x(L.user.name)}. No válido como factura.`}</p></body></html>`);
    w.document.close(); setTimeout(() => w.print(), 400);
  };

  // ---------- Arranque ----------
  L.boot = async () => {
    try {
      L.meta = await L.get("/api/meta");
      L.user = L.meta.user;
    } catch { L.user = null; }
    window.addEventListener("hashchange", L.render);
    document.addEventListener("click", e => { if (e.target.closest("[data-retry]")) L.render(); });
    L.render();
  };
  L.reloadMeta = async () => { L.meta = await L.get("/api/meta"); L.user = L.meta.user; };
  return L;
})();
