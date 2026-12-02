"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const U = require("./util");
const C = require("./config");
const F = require("./finance");
const { tx } = require("./db");

// ---------- Helpers compartidos ----------
function audit(ctx, entity, entityId, action, summary, changes) {
  ctx.db.prepare("INSERT INTO audit_log (at, user_id, user_name, entity, entity_id, action, summary, changes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(U.nowIso(), ctx.user?.id || null, ctx.user?.name || "Sistema", entity, entityId ?? null, action, summary || null, changes ? JSON.stringify(changes) : null);
}
function diff(before, after, fields) {
  const ch = {};
  for (const f of fields) {
    const a = before[f] ?? null, b = after[f] ?? null;
    if (String(a) !== String(b)) ch[f] = [a, b];
  }
  return ch;
}
function getOr404(db, table, id, msg) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(Number(id));
  if (!row) throw U.notFound(msg || "Registro no encontrado");
  return row;
}
function userName(db, id) { return id ? db.prepare("SELECT name FROM users WHERE id = ?").get(id)?.name || null : null; }

const IMG_SIG = { "image/jpeg": [0xff, 0xd8, 0xff], "image/png": [0x89, 0x50, 0x4e, 0x47], "image/webp": [0x52, 0x49, 0x46, 0x46] };
const DOC_TYPES = { "application/pdf": [0x25, 0x50, 0x44, 0x46], ...IMG_SIG };
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

function decodeDataUrl(dataUrl, allowed, maxBytes, label) {
  const m = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!m) throw U.bad(`${label}: archivo inválido`);
  const mime = m[1];
  if (!allowed[mime]) throw U.bad(`${label}: formato no admitido (${Object.values(EXT).filter((e, i) => allowed[Object.keys(EXT)[i]]).join(", ")})`);
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > maxBytes) throw U.bad(`${label}: supera ${Math.round(maxBytes / 1048576)} MB`);
  const sig = allowed[mime];
  if (!sig.every((b, i) => buf[i] === b)) throw U.bad(`${label}: el contenido no coincide con el tipo de archivo`);
  if (mime === "image/webp" && buf.slice(8, 12).toString() !== "WEBP") throw U.bad(`${label}: WEBP inválido`);
  return { mime, buf };
}
function storeFile(ctx, { owner_type, owner_id, kind, category, visibility, dataUrl, thumbUrl, original_name, caption, width, height }) {
  const allowed = kind === "photo" ? IMG_SIG : DOC_TYPES;
  const max = kind === "photo" ? 6 * 1048576 : 10 * 1048576;
  const { mime, buf } = decodeDataUrl(dataUrl, allowed, max, original_name || "Archivo");
  const id = crypto.randomBytes(16).toString("hex");
  const ext = EXT[mime];
  const dir = path.join(ctx.app.uploadDir, visibility);
  const stored = `${id}.${ext}`;
  fs.writeFileSync(path.join(dir, stored), buf);
  let thumb = null;
  if (thumbUrl) {
    const t = decodeDataUrl(thumbUrl, IMG_SIG, 2 * 1048576, "Miniatura");
    thumb = `${id}_t.${EXT[t.mime]}`;
    fs.writeFileSync(path.join(dir, thumb), t.buf);
  }
  const pos = ctx.db.prepare("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM files WHERE owner_type = ? AND owner_id = ? AND kind = ? AND deleted_at IS NULL").get(owner_type, owner_id, kind).p;
  const info = ctx.db.prepare(`INSERT INTO files (owner_type, owner_id, kind, category, visibility, stored_name, thumb_name, original_name, mime, size, width, height, position, is_main, caption, uploaded_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`).run(owner_type, owner_id, kind, category || null, visibility, stored, thumb,
    U.str(original_name, { max: 200 }), mime, buf.length, U.num(width, { int: true }), U.num(height, { int: true }), pos, U.str(caption, { max: 200 }), ctx.user?.id || null, U.nowIso());
  return Number(info.lastInsertRowid);
}
function fileOut(f) {
  const url = f.visibility === "public" ? `/media/${f.stored_name}` : `/api/files/${f.id}/download`;
  const thumb = f.visibility === "public" ? (f.thumb_name ? `/media/${f.thumb_name}` : url) : (f.thumb_name ? `/api/files/${f.id}/download?thumb=1` : url);
  return { id: f.id, owner_type: f.owner_type, owner_id: f.owner_id, kind: f.kind, category: f.category, visibility: f.visibility, url, thumb, original_name: f.original_name,
    mime: f.mime, size: f.size, position: f.position, is_main: !!f.is_main, caption: f.caption, created_at: f.created_at, uploaded_by: f.uploaded_by };
}
function filesFor(db, owner_type, owner_id, kind) {
  return db.prepare(`SELECT * FROM files WHERE owner_type = ? AND owner_id = ? ${kind ? "AND kind = ?" : ""} AND deleted_at IS NULL ORDER BY is_main DESC, position, id`)
    .all(...[owner_type, owner_id, ...(kind ? [kind] : [])]).map(fileOut);
}
function ensureMainPhoto(db, vehicleId) {
  const main = db.prepare("SELECT id FROM files WHERE owner_type='vehicle' AND owner_id=? AND kind='photo' AND visibility='public' AND is_main=1 AND deleted_at IS NULL").get(vehicleId);
  if (!main) {
    const first = db.prepare("SELECT id FROM files WHERE owner_type='vehicle' AND owner_id=? AND kind='photo' AND visibility='public' AND deleted_at IS NULL ORDER BY position, id LIMIT 1").get(vehicleId);
    if (first) db.prepare("UPDATE files SET is_main = 1 WHERE id = ?").run(first.id);
  }
}

// Completitud de la publicación (sitio público).
function publicationIssues(db, v) {
  const issues = [];
  const photos = db.prepare("SELECT COUNT(*) n FROM files WHERE owner_type='vehicle' AND owner_id=? AND kind='photo' AND visibility='public' AND deleted_at IS NULL").get(v.id).n;
  if (photos < 3) issues.push(`Faltan fotos públicas (${photos}/3 mínimo)`);
  if (!v.list_price) issues.push("Falta precio de publicación");
  if (!v.year) issues.push("Falta año");
  if (v.km === null || v.km === undefined) issues.push("Falta kilometraje");
  if (!v.description || v.description.length < 40) issues.push("Descripción comercial muy corta");
  if (!v.fuel || !v.transmission) issues.push("Falta combustible o transmisión");
  return issues;
}

function vehicleTitle(v) { return [v.brand, v.model, v.version].filter(Boolean).join(" "); }

function vehicleOut(ctx, v, { full = false } = {}) {
  const o = { ...v, features: safeJson(v.features, []), title: vehicleTitle(v), status_label: C.VEHICLE_STATUSES[v.status] || v.status,
    origin_label: C.ORIGINS[v.origin], days_in_stock: v.intake_date ? U.daysBetween(v.intake_date, v.sold_at ? v.sold_at.slice(0, 10) : U.todayAR()) : null,
    assigned_user_name: userName(ctx.db, v.assigned_user_id) };
  const main = ctx.db.prepare("SELECT * FROM files WHERE owner_type='vehicle' AND owner_id=? AND kind='photo' AND visibility='public' AND deleted_at IS NULL ORDER BY is_main DESC, position, id LIMIT 1").get(v.id);
  o.main_photo = main ? fileOut(main).thumb : null;
  o.photo_count = ctx.db.prepare("SELECT COUNT(*) n FROM files WHERE owner_type='vehicle' AND owner_id=? AND kind='photo' AND visibility='public' AND deleted_at IS NULL").get(v.id).n;
  o.publication_issues = publicationIssues(ctx.db, v);
  if (ctx.can("vehicles.costs")) o.economics = F.vehicleEconomics(ctx.db, v);
  else {
    delete o.purchase_price; delete o.consignment_owner_price; delete o.consignment_commission_value; delete o.consignment_commission_type;
  }
  if (!ctx.can("vehicles.minprice")) delete o.min_price;
  if (v.owner_customer_id) o.owner = ctx.db.prepare("SELECT id, name, phone FROM customers WHERE id = ?").get(v.owner_customer_id) || null;
  return o;
}
const safeJson = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

function nextCode(db) {
  const last = db.prepare("SELECT code FROM vehicles WHERE code LIKE 'LM-%' ORDER BY id DESC LIMIT 1").get();
  const n = last ? parseInt(last.code.slice(3), 10) + 1 : 1;
  return "LM-" + String(n).padStart(4, "0");
}

function readVehicleInput(ctx, b, existing = {}) {
  const v = {};
  const has = k => Object.prototype.hasOwnProperty.call(b, k);
  const set = (k, fn) => { if (has(k) || !existing.id) v[k] = fn(b[k]); };
  set("origin", x => U.oneOf(x, Object.keys(C.ORIGINS), { label: "Origen", fallback: existing.origin || "compra" }));
  set("condition", x => U.oneOf(x, ["usado", "0km"], { label: "Condición", fallback: existing.condition || "usado" }));
  set("brand", x => U.str(x, { max: 60, required: true, label: "Marca" }));
  set("model", x => U.str(x, { max: 80, required: true, label: "Modelo" }));
  set("version", x => U.str(x, { max: 120, label: "Versión" }));
  set("year", x => U.num(x, { min: 1950, max: new Date().getFullYear() + 1, int: true, label: "Año" }));
  set("km", x => U.num(x, { min: 0, max: 2000000, int: true, label: "Kilometraje" }));
  for (const [k, max] of [["vehicle_type", 40], ["body_type", 40], ["fuel", 30], ["transmission", 30], ["engine", 60], ["color", 40], ["traction", 30], ["engine_number", 40], ["location", 60], ["warranty_info", 300], ["consignment_terms", 1000]]) set(k, x => U.str(x, { max, label: FIELD_LABELS[k] || k }));
  set("doors", x => U.num(x, { min: 1, max: 6, int: true, label: "Puertas" }));
  set("plate", x => U.plate(x));
  set("vin", x => { const s = U.str(x, { max: 30, label: "VIN / chasis" }); return s ? s.toUpperCase().replace(/\s/g, "") : null; });
  set("vtv_until", x => U.date(x, { label: "VTV vigente hasta" }));
  set("docs_pending", x => U.str(x, { max: 500, label: "Documentación pendiente" }));
  set("intake_date", x => U.date(x, { label: "Fecha de ingreso" }) || existing.intake_date || U.todayAR());
  set("currency", x => U.currency(x || existing.currency));
  set("list_price", x => U.num(x, { min: 0, label: "Precio de publicación" }));
  set("description", x => U.str(x, { max: 5000, label: "Descripción" }));
  set("internal_notes", x => U.str(x, { max: 5000, label: "Observaciones internas" }));
  set("featured", x => U.bool(x));
  set("features", x => JSON.stringify(Array.isArray(x) ? x.map(f => String(f).slice(0, 80)).slice(0, 60) : safeJson(existing.features, [])));
  set("assigned_user_id", x => U.idOrNull(x));
  set("owner_customer_id", x => U.idOrNull(x));
  if (ctx.can("vehicles.costs")) {
    set("purchase_price", x => U.num(x, { min: 0, label: "Precio de compra / valor de ingreso" }) ?? 0);
    set("consignment_owner_price", x => U.num(x, { min: 0, label: "Importe para el consignante" }));
    set("consignment_commission_type", x => U.oneOf(x, ["porcentaje", "fijo"], { required: false, label: "Tipo de comisión" }));
    set("consignment_commission_value", x => U.num(x, { min: 0, label: "Comisión" }));
    set("consignment_until", x => U.date(x, { label: "Vencimiento de la consignación" }));
  }
  if (ctx.can("vehicles.minprice")) set("min_price", x => U.num(x, { min: 0, label: "Precio mínimo" }));
  const merged = { ...existing, ...v };
  if (merged.origin === "consignacion" && !merged.owner_customer_id) throw U.bad("Para una consignación indicá el consignante (propietario)");
  if (merged.min_price && merged.list_price && merged.min_price > merged.list_price) throw U.bad("El precio mínimo no puede superar el precio de publicación");
  if (merged.condition === "0km" && merged.km > 1000) throw U.bad("Una unidad 0 km no puede tener más de 1.000 km");
  return v;
}

function setVehicleStatus(ctx, v, status, note) {
  const now = U.nowIso();
  const extra = status === "publicado" && !v.published_at ? ", published_at = @now" : "";
  ctx.db.prepare(`UPDATE vehicles SET status = @status, updated_at = @now${extra} WHERE id = @id`).run({ status, now, id: v.id });
  audit(ctx, "vehicle", v.id, "status", `${v.code}: ${C.VEHICLE_STATUSES[v.status] || v.status} → ${C.VEHICLE_STATUSES[status]}${note ? " (" + note + ")" : ""}`, { status: [v.status, status] });
}

function upsertCustomer(ctx, b, { allowDuplicate = false } = {}) {
  const c = {
    kind: U.oneOf(b.kind, ["persona", "empresa"], { fallback: "persona", label: "Tipo" }),
    name: U.str(b.name, { max: 120, required: true, label: "Nombre" }),
    doc_type: U.str(b.doc_type, { max: 10, label: "Tipo de documento" }),
    doc_number: U.str(b.doc_number, { max: 20, label: "Documento" }),
    phone: U.phone(b.phone), email: U.email(b.email),
    city: U.str(b.city, { max: 80, label: "Localidad" }), address: U.str(b.address, { max: 160, label: "Dirección" }),
    source: U.str(b.source, { max: 40, label: "Origen" }), interests: U.str(b.interests, { max: 500, label: "Intereses" }),
    notes: U.str(b.notes, { max: 3000, label: "Notas" }), assigned_user_id: U.idOrNull(b.assigned_user_id),
    next_action: U.str(b.next_action, { max: 200, label: "Próxima acción" }), next_action_at: U.datetime(b.next_action_at, { label: "Fecha de próxima acción" })
  };
  if (!allowDuplicate) {
    const dup = findDuplicateCustomer(ctx.db, c);
    if (dup) throw Object.assign(U.conflict(`Ya existe un cliente con esos datos: ${dup.name}`), { details: { duplicate_id: dup.id } });
  }
  const now = U.nowIso();
  const info = ctx.db.prepare(`INSERT INTO customers (kind, name, doc_type, doc_number, phone, email, city, address, source, interests, notes, assigned_user_id, next_action, next_action_at, created_by, created_at, updated_at)
    VALUES (@kind, @name, @doc_type, @doc_number, @phone, @email, @city, @address, @source, @interests, @notes, @assigned_user_id, @next_action, @next_action_at, @uid, @now, @now)`).run({ ...c, uid: ctx.user?.id || null, now });
  const id = Number(info.lastInsertRowid);
  audit(ctx, "customer", id, "create", `Alta de cliente: ${c.name}`);
  return id;
}
// Unidades publicadas hace 15 días o más que no recibieron consultas en los últimos 15 días (posible precio alto o mala publicación).
function coldVehicleIds(db, days = 15) {
  const lim = new Date(Date.now() - days * 86400000).toISOString();
  return db.prepare(`SELECT v.id FROM vehicles v WHERE v.deleted_at IS NULL AND v.status = 'publicado' AND v.published_at IS NOT NULL AND v.published_at <= ?
    AND NOT EXISTS (SELECT 1 FROM leads l WHERE l.vehicle_id = v.id AND l.created_at >= ?)`).all(lim, lim).map(r => r.id);
}
// Documentación faltante según la última inspección de cada unidad (sección "Documentación", ítems sin OK ni "no aplica").
function docIssuesByVehicle(db, vehicleIds) {
  if (vehicleIds && !vehicleIds.length) return new Map();
  const only = vehicleIds ? `AND i.vehicle_id IN (${vehicleIds.map(() => "?").join(",")})` : "";
  const rows = db.prepare(`SELECT i.vehicle_id, it.label FROM inspection_items it JOIN inspections i ON i.id = it.inspection_id
    WHERE i.id = (SELECT MAX(i2.id) FROM inspections i2 WHERE i2.vehicle_id = i.vehicle_id) AND it.section = 'Documentación' AND it.status IN ('pendiente','observado','mal') ${only} ORDER BY it.position`).all(...(vehicleIds || []));
  const m = new Map(); for (const r of rows) { if (!m.has(r.vehicle_id)) m.set(r.vehicle_id, []); m.get(r.vehicle_id).push(r.label); }
  return m;
}
const FIELD_LABELS = { vehicle_type: "Tipo de vehículo", body_type: "Carrocería", fuel: "Combustible", transmission: "Transmisión", engine: "Motor", color: "Color", traction: "Tracción",
  engine_number: "Número de motor", location: "Ubicación", warranty_info: "Garantía", consignment_terms: "Condiciones de la consignación" };
function findDuplicateCustomer(db, c, excludeId = 0) {
  // Mismo criterio que la detección de duplicados: email, DNI/CUIT (solo dígitos) o últimos 7 dígitos del teléfono.
  const dig = v => String(v || "").replace(/\D/g, "");
  const ph = dig(c.phone); const tail = ph.length >= 8 ? ph.slice(-7) : null;
  const doc = dig(c.doc_number); const em = c.email ? String(c.email).trim().toLowerCase() : null;
  if (!tail && doc.length < 6 && !em) return null;
  const rows = db.prepare("SELECT id, name, phone, email, doc_number FROM customers WHERE deleted_at IS NULL AND id <> ?").all(excludeId);
  return rows.find(r => (em && String(r.email || "").toLowerCase() === em) || (doc.length >= 6 && dig(r.doc_number) === doc) || (tail && dig(r.phone).length >= 8 && dig(r.phone).slice(-7) === tail)) || null;
}

// Índice de coincidencias cliente ↔ unidad: se arma una vez (clientes y consultas recientes) y se consulta por unidad.
const normTxt = x => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function buildMatchIndex(db) {
  const since = new Date(Date.now() - 180 * 86400000).toISOString();
  const leads = db.prepare(`SELECT l.customer_id, l.vehicle_id, l.status, l.lost_reason, x.brand, x.model, x.code FROM leads l JOIN vehicles x ON x.id = l.vehicle_id WHERE l.created_at >= ? AND l.status <> 'vendido'`).all(since)
    .map(l => ({ ...l, nb: normTxt(l.brand), nm: normTxt(l.model) }));
  const customers = db.prepare("SELECT id, interests FROM customers WHERE deleted_at IS NULL AND interests IS NOT NULL AND interests <> ''").all().map(c => ({ ...c, t: normTxt(c.interests) }));
  const leadsByVehicle = new Map();
  for (const l of db.prepare("SELECT customer_id, vehicle_id FROM leads").all()) { if (!leadsByVehicle.has(l.vehicle_id)) leadsByVehicle.set(l.vehicle_id, new Set()); leadsByVehicle.get(l.vehicle_id).add(l.customer_id); }
  const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  function scoresFor(v) {
    const brand = normTxt(v.brand), model = normTxt(v.model), body = normTxt(v.body_type).replace("-", "");
    const scores = new Map();
    const add = (cid, pts, reason) => { const e = scores.get(cid) || { score: 0, reasons: [] }; e.score += pts; if (!e.reasons.includes(reason)) e.reasons.push(reason); scores.set(cid, e); };
    for (const l of leads) {
      if (l.vehicle_id === v.id) continue;
      if (l.nm === model && l.nb === brand) add(l.customer_id, 5, `Consultó por otro ${l.brand} ${l.model} (${l.code})${l.status === "descartado" ? ", descartado" + (l.lost_reason ? ": " + l.lost_reason : "") : ""}`);
      else if (l.nb === brand) add(l.customer_id, 2, `Consultó por un ${l.brand} ${l.model}`);
    }
    const re = model.length > 1 ? new RegExp("\\b" + esc(model) + "\\b") : null;
    for (const c of customers) {
      if (re && re.test(c.t)) add(c.id, 4, `Interés: "${c.interests.slice(0, 60)}"`);
      else if (brand && c.t.includes(brand)) add(c.id, 2, `Interés: "${c.interests.slice(0, 60)}"`);
      else if (body && c.t.includes(body)) add(c.id, 1, `Interés: "${c.interests.slice(0, 60)}"`);
    }
    const exclude = new Set(leadsByVehicle.get(v.id) || []);
    if (v.owner_customer_id) exclude.add(v.owner_customer_id);
    for (const r of db.prepare("SELECT customer_id FROM sales WHERE vehicle_id = ? AND status <> 'anulada'").all(v.id)) exclude.add(r.customer_id);
    for (const k of exclude) scores.delete(k);
    return scores;
  }
  return {
    count: v => scoresFor(v).size,
    match(ctx, v) {
      const rows = [];
      const q = db.prepare("SELECT c.id, c.name, c.phone, c.email, c.assigned_user_id, c.is_demo, u.name AS assigned_name FROM customers c LEFT JOIN users u ON u.id = c.assigned_user_id WHERE c.id = ? AND c.deleted_at IS NULL");
      for (const [cid, e] of scoresFor(v)) {
        const c = q.get(cid); if (!c) continue;
        if (ctx.user.role === "vendedor" && !ctx.can("leads.all") && c.assigned_user_id && c.assigned_user_id !== ctx.user.id) continue;
        rows.push({ ...c, score: e.score, reasons: e.reasons });
      }
      return rows.sort((a, b) => b.score - a.score);
    }
  };
}

function leadVisibilityClause(ctx) {
  return ctx.can("leads.all") ? { sql: "", params: [] } : { sql: " AND (l.assigned_user_id = ? OR l.assigned_user_id IS NULL)", params: [ctx.user.id] };
}

module.exports = function register(app) {
  const r = app.route;
  app.helpers = { docIssuesByVehicle, coldVehicleIds, buildMatchIndex, audit, diff, getOr404, vehicleOut, storeFile, filesFor, fileOut, publicationIssues, setVehicleStatus, upsertCustomer, findDuplicateCustomer, vehicleTitle, nextCode, readVehicleInput, ensureMainPhoto, userName, safeJson };

  // ---------- Sesión / meta ----------
  r("GET", "/api/auth/me", ctx => ({ user: { ...ctx.user, perms: C.permsFor(ctx.user), role_label: C.ROLES[ctx.user.role] } }));
  r("POST", "/api/auth/password", ctx => {
    const u = ctx.db.prepare("SELECT * FROM users WHERE id = ?").get(ctx.user.id);
    if (!U.verifyPassword(String(ctx.body.current || ""), u.password_hash)) throw U.bad("La contraseña actual no es correcta");
    const p = String(ctx.body.password || "");
    if (p.length < 8) throw U.bad("La nueva contraseña debe tener al menos 8 caracteres");
    ctx.db.prepare("UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?").run(U.hashPassword(p), u.id);
    audit(ctx, "user", u.id, "password", "Cambio de contraseña");
    return { ok: true };
  });
  r("GET", "/api/meta", ctx => {
    const s = C.getSettings(ctx.db);
    return {
      settings: s,
      enums: { vehicle_statuses: C.VEHICLE_STATUSES, manual_transitions: C.MANUAL_TRANSITIONS, lead_statuses: C.LEAD_STATUSES, origins: C.ORIGINS, roles: C.ROLES },
      users: ctx.db.prepare("SELECT id, name, role, commission_pct FROM users WHERE active = 1 ORDER BY name").all(),
      accounts: ctx.can("cash.read") || ctx.can("deals.write") ? ctx.db.prepare("SELECT id, name, currency, type FROM accounts WHERE active = 1 ORDER BY name").all() : [],
      user: { ...ctx.user, perms: C.permsFor(ctx.user), role_label: C.ROLES[ctx.user.role] },
      today: U.todayAR()
    };
  });

  // ---------- Búsqueda global ----------
  r("GET", "/api/search", ctx => {
    const q = String(ctx.query.q || "").trim();
    if (q.length < 2) return { vehicles: [], customers: [], sales: [], receipts: [] };
    const like = `%${q}%`;
    const qn = q.toUpperCase().replace(/[\s-]/g, "");
    const vehicles = ctx.db.prepare(`SELECT id, code, brand, model, version, year, plate, status FROM vehicles WHERE deleted_at IS NULL AND
      (brand LIKE ? OR model LIKE ? OR version LIKE ? OR code LIKE ? OR REPLACE(plate,' ','') LIKE ? OR vin LIKE ? OR (brand || ' ' || model) LIKE ?) ORDER BY id DESC LIMIT 8`)
      .all(like, like, like, like, `%${qn}%`, `%${qn}%`, like);
    // Clientes: sin acentos, por palabras sueltas y por teléfono o DNI escritos con o sin espacios, guiones o prefijos.
    const norm = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const words = norm(q).split(/\s+/).filter(Boolean); const digits = q.replace(/\D/g, "");
    const tail = digits.length >= 6 ? digits.slice(-7) : null;
    const customers = ctx.db.prepare("SELECT id, name, phone, email, doc_number FROM customers WHERE deleted_at IS NULL").all().filter(c => {
      const hay = norm(`${c.name} ${c.email || ""}`);
      if (words.every(w => hay.includes(w))) return true;
      if (tail) { const ph = String(c.phone || "").replace(/\D/g, ""), dn = String(c.doc_number || "").replace(/\D/g, ""); return ph.includes(tail) || (digits.length >= 6 && dn.includes(digits)); }
      return false;
    }).sort((a, b) => a.name.localeCompare(b.name, "es")).slice(0, 8).map(({ doc_number, ...c }) => ctx.can("customers.private") ? { ...c, doc_number } : c);
    const sales = ctx.can("deals.read") ? ctx.db.prepare(`SELECT s.id, s.number, c.name AS customer, v.brand || ' ' || v.model AS vehicle FROM sales s JOIN customers c ON c.id = s.customer_id JOIN vehicles v ON v.id = s.vehicle_id
      WHERE s.number LIKE ? OR c.name LIKE ? OR v.plate LIKE ? ORDER BY s.id DESC LIMIT 5`).all(like, like, `%${qn}%`) : [];
    // Recibos por número (ej. "12", "000012" o "recibo 12").
    const rn = /^(recibo\s*)?n?°?\s*0*(\d{1,9})$/i.exec(q);
    const receipts = rn && ctx.can("deals.read") ? ctx.db.prepare(`SELECT r.id AS number, m.id AS movement_id, m.amount, m.currency, m.date, m.sale_id, m.customer_id, COALESCE(c.name, c2.name) AS customer FROM receipts r JOIN movements m ON m.id = r.movement_id
      LEFT JOIN customers c ON c.id = m.customer_id LEFT JOIN sales s ON s.id = m.sale_id LEFT JOIN customers c2 ON c2.id = s.customer_id WHERE r.id = ?`).all(Number(rn[2])) : [];
    return { vehicles: vehicles.map(v => ({ ...v, status_label: C.VEHICLE_STATUSES[v.status] })), customers, sales, receipts };
  });

  // Tablero de preparación: unidades que todavía no están a la venta, con días en el estado actual, tareas y costos.
  r("GET", "/api/recon", { perm: "vehicles.read" }, ctx => {
    const db = ctx.db; const today = U.todayAR(); const costs = ctx.can("vehicles.costs");
    const lastStatus = db.prepare("SELECT at FROM audit_log WHERE entity = 'vehicle' AND entity_id = ? AND action = 'status' ORDER BY id DESC LIMIT 1");
    const tasks = db.prepare("SELECT COUNT(*) AS open, SUM(CASE WHEN due_at IS NOT NULL AND substr(due_at,1,10) < ? THEN 1 ELSE 0 END) AS late FROM tasks WHERE vehicle_id = ? AND status IN ('pendiente','en_curso')");
    const insp = db.prepare("SELECT result FROM inspections WHERE vehicle_id = ? ORDER BY id DESC LIMIT 1");
    const photos = db.prepare("SELECT COUNT(*) n FROM files WHERE owner_type = 'vehicle' AND owner_id = ? AND kind = 'photo' AND visibility = 'public' AND deleted_at IS NULL");
    const rows = db.prepare("SELECT * FROM vehicles WHERE deleted_at IS NULL AND status IN ('ingresado','revision','preparacion','listo') ORDER BY intake_date, id").all().map(v => {
      const since = (lastStatus.get(v.id)?.at || v.created_at).slice(0, 10);
      const t = tasks.get(today, v.id);
      const out = { id: v.id, code: v.code, currency: v.currency, title: [v.brand, v.model, v.version].filter(Boolean).join(" "), year: v.year, plate: v.plate, status: v.status, location: v.location,
        days_in_status: U.daysBetween(since, today), days_in_stock: v.intake_date ? U.daysBetween(v.intake_date, today) : null, open_tasks: t.open || 0, late_tasks: t.late || 0,
        inspection: insp.get(v.id)?.result || null, public_photos: photos.get(v.id).n, issues: publicationIssues(db, v) };
      if (costs) out.prep_costs = F.vehicleEconomics(db, v).preparation_costs;
      return out;
    });
    // Tiempo promedio de preparación: del ingreso a la primera publicación, unidades publicadas en los últimos 90 días.
    const pub = db.prepare("SELECT intake_date, published_at FROM vehicles WHERE deleted_at IS NULL AND published_at IS NOT NULL AND intake_date IS NOT NULL AND published_at >= ?").all(new Date(Date.now() - 90 * 86400000).toISOString());
    const avg = pub.length ? Math.round(pub.reduce((a, v) => a + Math.max(0, U.daysBetween(v.intake_date, v.published_at.slice(0, 10))), 0) / pub.length) : null;
    return { rows, avg_days_to_publish: avg, published_last_90: pub.length };
  });

  // ---------- Vehículos ----------
  r("GET", "/api/vehicles", { perm: "vehicles.read" }, ctx => {
    const q = ctx.query; const where = ["v.deleted_at IS NULL"]; const p = [];
    if (q.deleted === "1") where[0] = "v.deleted_at IS NOT NULL";
    if (q.status === "stock") where.push(`v.status IN (${C.STOCK_STATUSES.map(() => "?").join(",")})`), p.push(...C.STOCK_STATUSES);
    else if (q.status) { const list = q.status.split(","); where.push(`v.status IN (${list.map(() => "?").join(",")})`); p.push(...list); }
    if (q.origin) where.push("v.origin = ?"), p.push(q.origin);
    if (q.brand) where.push("v.brand = ?"), p.push(q.brand);
    if (q.location) where.push("v.location = ?"), p.push(q.location);
    if (q.q) {
      const like = `%${q.q}%`;
      where.push("(v.brand LIKE ? OR v.model LIKE ? OR v.version LIKE ? OR v.code LIKE ? OR v.plate LIKE ? OR v.vin LIKE ? OR (v.brand || ' ' || v.model) LIKE ? OR EXISTS (SELECT 1 FROM customers c WHERE c.id = v.owner_customer_id AND c.name LIKE ?))");
      p.push(like, like, like, like, `%${q.q.toUpperCase().replace(/[\s-]/g, "")}%`, `%${q.q.toUpperCase()}%`, like, like);
    }
    const paginated = q.paginate === "1";
    const pageSize = q.page_size === undefined ? 50 : Number(q.page_size);
    const requestedPage = q.page === undefined ? 1 : Number(q.page);
    if (paginated && (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100 || !Number.isInteger(requestedPage) || requestedPage < 1)) throw U.bad("Página o tamaño de página inválido");
    const derived = q.incomplete === "1" || q.cold === "1" || q.stale === "1" || q.docs === "1";
    const clause = where.join(" AND ");
    let total, page = requestedPage;
    if (paginated && !derived) {
      total = ctx.db.prepare(`SELECT COUNT(*) n FROM vehicles v WHERE ${clause}`).get(...p).n;
      page = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
    }
    const raw = paginated && !derived
      ? ctx.db.prepare(`SELECT v.* FROM vehicles v WHERE ${clause} ORDER BY v.id DESC LIMIT ? OFFSET ?`).all(...p, pageSize, (page - 1) * pageSize)
      : ctx.db.prepare(`SELECT v.* FROM vehicles v WHERE ${clause} ORDER BY v.id DESC`).all(...p);
    let rows = raw.map(v => vehicleOut(ctx, v));
    const s = C.getSettings(ctx.db);
    const docIss = docIssuesByVehicle(ctx.db, paginated && !derived ? rows.map(v => v.id) : undefined);
    rows.forEach(v => { v.doc_issues = docIss.get(v.id) || []; });
    if (q.incomplete === "1") rows = rows.filter(v => ["listo", "publicado", "reservado"].includes(v.status) && v.publication_issues.length);
    if (q.cold === "1") { const ids = new Set(coldVehicleIds(ctx.db)); rows = rows.filter(v => ids.has(v.id)); }
    if (q.stale === "1") rows = rows.filter(v => C.STOCK_STATUSES.includes(v.status) && v.days_in_stock >= s.commercial.stale_days);
    if (q.docs === "1") { const lim = U.todayAR(s.commercial.doc_alert_days || 30); rows = rows.filter(v => (v.doc_issues.length && C.STOCK_STATUSES.includes(v.status)) || (v.docs_pending && !["entregado", "retirado"].includes(v.status)) || (v.vtv_until && v.vtv_until <= lim && C.STOCK_STATUSES.includes(v.status))); }
    if (!paginated) return { rows };
    if (derived) {
      total = rows.length;
      page = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
      rows = rows.slice((page - 1) * pageSize, page * pageSize);
    }
    return { rows, total, page, page_size: pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
  });

  r("POST", "/api/vehicles", { perm: "vehicles.write" }, ctx => {
    const b = ctx.body;
    return tx(ctx.db, () => {
      if (b.new_owner && !b.owner_customer_id) b.owner_customer_id = upsertCustomer(ctx, b.new_owner, { allowDuplicate: !!b.new_owner.force });
      const v = readVehicleInput(ctx, b);
      const now = U.nowIso();
      v.code = nextCode(ctx.db);
      v.slug = `${U.slugify([v.brand, v.model, v.version, v.year].filter(Boolean).join(" "))}-${v.code.toLowerCase()}`;
      v.status = "ingresado";
      v.created_by = ctx.user.id; v.created_at = now; v.updated_at = now;
      if (!ctx.can("vehicles.costs")) v.purchase_price = 0;
      const cols = Object.keys(v);
      const info = ctx.db.prepare(`INSERT INTO vehicles (${cols.join(",")}) VALUES (${cols.map(c => "@" + c).join(",")})`).run(v);
      const id = Number(info.lastInsertRowid);
      audit(ctx, "vehicle", id, "create", `Alta de unidad ${v.code}: ${vehicleTitle(v)} (${C.ORIGINS[v.origin]})`);
      if (v.list_price) ctx.db.prepare("INSERT INTO price_history (vehicle_id, field, old_value, new_value, currency, user_id, at) VALUES (?, 'list_price', NULL, ?, ?, ?, ?)").run(id, v.list_price, v.currency, ctx.user.id, now);
      // Pago de adquisición pendiente (compra propia): queda como cuenta por pagar.
      if (b.register_acquisition_payable && v.origin === "compra" && v.purchase_price > 0 && ctx.can("expenses.write")) {
        ctx.db.prepare(`INSERT INTO expenses (kind, vehicle_id, payee_customer_id, category, description, date, due_date, amount, currency, created_by, created_at, updated_at)
          VALUES ('adquisicion', ?, ?, 'Compra de unidad', ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, v.owner_customer_id || null, `Compra ${v.code}`, v.intake_date, U.date(b.acquisition_due) || v.intake_date, v.purchase_price, v.currency, ctx.user.id, now, now);
      }
      return { id };
    });
  });

  r("GET", "/api/vehicles/:id", { perm: "vehicles.read" }, ctx => {
    const v = getOr404(ctx.db, "vehicles", ctx.params.id, "Vehículo no encontrado");
    const out = vehicleOut(ctx, v, { full: true });
    out.photos = filesFor(ctx.db, "vehicle", v.id, "photo");
    out.documents = ctx.can("files.private") ? filesFor(ctx.db, "vehicle", v.id, "document") : [];
    out.inspections = ctx.db.prepare("SELECT i.*, u.name AS performed_by_name, (SELECT COUNT(*) FROM inspection_items x WHERE x.inspection_id = i.id AND x.status IN ('observado','mal')) AS issues FROM inspections i LEFT JOIN users u ON u.id = i.performed_by WHERE i.vehicle_id = ? ORDER BY i.performed_at DESC").all(v.id);
    out.tasks = ctx.db.prepare("SELECT t.*, u.name AS assigned_name FROM tasks t LEFT JOIN users u ON u.id = t.assigned_user_id WHERE t.vehicle_id = ? ORDER BY t.status = 'hecha', t.due_at").all(v.id);
    out.leads = ctx.db.prepare("SELECT l.*, c.name AS customer_name, c.phone AS customer_phone FROM leads l JOIN customers c ON c.id = l.customer_id WHERE l.vehicle_id = ? ORDER BY l.id DESC").all(v.id);
    out.reservations = ctx.db.prepare("SELECT r.*, c.name AS customer_name FROM reservations r JOIN customers c ON c.id = r.customer_id WHERE r.vehicle_id = ? ORDER BY r.id DESC").all(v.id);
    out.sales = ctx.db.prepare("SELECT s.id, s.number, s.status, s.date, s.final_price, s.currency, c.name AS customer_name FROM sales s JOIN customers c ON c.id = s.customer_id WHERE s.vehicle_id = ? ORDER BY s.id DESC").all(v.id);
    out.price_history = ctx.db.prepare("SELECT p.*, u.name AS user_name FROM price_history p LEFT JOIN users u ON u.id = p.user_id WHERE p.vehicle_id = ? AND (field = 'list_price' OR ?) ORDER BY at DESC").all(v.id, ctx.can("vehicles.minprice") ? 1 : 0);
    out.history = ctx.db.prepare("SELECT at, user_name, action, summary FROM audit_log WHERE entity = 'vehicle' AND entity_id = ? ORDER BY id DESC LIMIT 200").all(v.id);
    out.market_refs = ctx.db.prepare("SELECT * FROM market_refs WHERE vehicle_id = ? AND deleted_at IS NULL ORDER BY at DESC").all(v.id);
    out.test_drives = ctx.can("leads.read") ? ctx.db.prepare(`SELECT t.*, c.name AS customer_name, u.name AS companion_name, v.code AS vehicle_code, v.brand || ' ' || v.model || COALESCE(' ' || v.year, '') AS vehicle_title, v.plate
      FROM test_drives t JOIN customers c ON c.id = t.customer_id JOIN vehicles v ON v.id = t.vehicle_id LEFT JOIN users u ON u.id = t.companion_user_id WHERE t.vehicle_id = ? ORDER BY t.id DESC LIMIT 50`).all(v.id) : [];
    if (ctx.can("expenses.read")) out.expenses = F.expenseRows(ctx.db, "e.vehicle_id = ?", [v.id]).map(e => ({ ...e, status: F.expenseStatus(e), provider_name: e.provider_id ? ctx.db.prepare("SELECT name FROM providers WHERE id=?").get(e.provider_id)?.name : null }));
    out.allowed_transitions = C.MANUAL_TRANSITIONS[v.status] || [];
    if (v.trade_in_sale_id) out.trade_in_sale = ctx.db.prepare("SELECT id, number FROM sales WHERE id = ?").get(v.trade_in_sale_id);
    return out;
  });

  r("PUT", "/api/vehicles/:id", { perm: "vehicles.write" }, ctx => {
    const v = getOr404(ctx.db, "vehicles", ctx.params.id, "Vehículo no encontrado");
    if (v.deleted_at) throw U.bad("La unidad está dada de baja. Restaurala para editarla.");
    const upd = readVehicleInput(ctx, ctx.body, v);
    if (["vendido", "entregado"].includes(v.status)) {
      for (const k of ["list_price", "currency", "purchase_price", "origin"]) if (k in upd && String(upd[k]) !== String(v[k])) throw U.bad("No se pueden cambiar precio, moneda u origen de una unidad vendida");
    }
    const changes = diff(v, { ...v, ...upd }, Object.keys(upd));
    if (!Object.keys(changes).length) return { id: v.id, changed: false };
    upd.updated_at = U.nowIso();
    ctx.db.prepare(`UPDATE vehicles SET ${Object.keys(upd).map(k => `${k} = @${k}`).join(", ")} WHERE id = @id`).run({ ...upd, id: v.id });
    for (const f of ["list_price", "min_price", "purchase_price"]) {
      if (changes[f]) ctx.db.prepare("INSERT INTO price_history (vehicle_id, field, old_value, new_value, currency, user_id, at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(v.id, f, changes[f][0], changes[f][1], upd.currency || v.currency, ctx.user.id, U.nowIso());
    }
    const labels = { list_price: "precio", min_price: "precio mínimo", purchase_price: "costo", km: "km", status: "estado" };
    const visibleChanges = { ...changes };
    if (!ctx.can("vehicles.costs")) delete visibleChanges.purchase_price;
    audit(ctx, "vehicle", v.id, "update", `Edición ${v.code}: ${Object.keys(changes).map(k => labels[k] || k).join(", ")}`, visibleChanges);
    return { id: v.id, changed: true };
  });

  r("POST", "/api/vehicles/:id/status", { perm: "vehicles.write" }, ctx => {
    const v = getOr404(ctx.db, "vehicles", ctx.params.id, "Vehículo no encontrado");
    const to = String(ctx.body.status || "");
    if (!(C.MANUAL_TRANSITIONS[v.status] || []).includes(to)) {
      if (["reservado", "vendido", "entregado"].includes(to)) throw U.bad("Ese estado se asigna automáticamente al registrar la reserva, la venta o la entrega");
      throw U.bad(`No se puede pasar de "${C.VEHICLE_STATUSES[v.status]}" a "${C.VEHICLE_STATUSES[to] || to}"`);
    }
    if (to === "publicado") {
      const issues = publicationIssues(ctx.db, v);
      if (issues.length && !ctx.body.force) throw Object.assign(U.bad("La publicación está incompleta: " + issues.join("; ")), { details: { issues, can_force: true } });
    }
    setVehicleStatus(ctx, v, to, ctx.body.note);
    if (to === "publicado") ensureMainPhoto(ctx.db, v.id);
    return { ok: true, status: to };
  });

  r("DELETE", "/api/vehicles/:id", { perm: "vehicles.status" }, ctx => {
    const v = getOr404(ctx.db, "vehicles", ctx.params.id, "Vehículo no encontrado");
    if (["reservado", "vendido", "entregado"].includes(v.status)) throw U.bad("No se puede dar de baja una unidad reservada o vendida. Anulá primero la operación.");
    const reason = U.str(ctx.body.reason, { max: 300, required: true, label: "Motivo de la baja" });
    ctx.db.prepare("UPDATE vehicles SET deleted_at = ?, status = 'retirado', updated_at = ? WHERE id = ?").run(U.nowIso(), U.nowIso(), v.id);
    audit(ctx, "vehicle", v.id, "delete", `Baja lógica ${v.code}: ${reason}`);
    return { ok: true };
  });
  r("POST", "/api/vehicles/:id/restore", { perm: "vehicles.status" }, ctx => {
    const v = getOr404(ctx.db, "vehicles", ctx.params.id);
    ctx.db.prepare("UPDATE vehicles SET deleted_at = NULL, status = 'ingresado', updated_at = ? WHERE id = ?").run(U.nowIso(), v.id);
    audit(ctx, "vehicle", v.id, "restore", `Restauración ${v.code}`);
    return { ok: true };
  });

  // Fotos
  r("POST", "/api/vehicles/:id/photos", { perm: "vehicles.write", bodyLimit: 12 * 1048576 }, ctx => {
    const v = getOr404(ctx.db, "vehicles", ctx.params.id, "Vehículo no encontrado");
    const visibility = ctx.body.visibility === "private" ? "private" : "public";
    const id = storeFile(ctx, { owner_type: "vehicle", owner_id: v.id, kind: "photo", category: U.str(ctx.body.category, { max: 40 }), visibility,
      dataUrl: ctx.body.data, thumbUrl: ctx.body.thumb, original_name: ctx.body.name, caption: ctx.body.caption, width: ctx.body.width, height: ctx.body.height });
    if (visibility === "public") ensureMainPhoto(ctx.db, v.id);
    audit(ctx, "vehicle", v.id, "photo", `Foto ${visibility === "public" ? "pública" : "interna"} agregada`);
    return { id };
  });
  r("PUT", "/api/vehicles/:id/photos/order", { perm: "vehicles.write" }, ctx => {
    const v = getOr404(ctx.db, "vehicles", ctx.params.id);
    const ids = (ctx.body.ids || []).map(Number);
    tx(ctx.db, () => ids.forEach((fid, i) => ctx.db.prepare("UPDATE files SET position = ? WHERE id = ? AND owner_type = 'vehicle' AND owner_id = ?").run(i, fid, v.id)));
    audit(ctx, "vehicle", v.id, "photo", "Orden de fotos actualizado");
    return { ok: true };
  });
  r("POST", "/api/files/:id/main", { perm: "vehicles.write" }, ctx => {
    const f = getOr404(ctx.db, "files", ctx.params.id, "Archivo no encontrado");
    if (f.owner_type !== "vehicle" || f.kind !== "photo" || f.visibility !== "public") throw U.bad("Solo una foto pública puede ser la principal");
    tx(ctx.db, () => {
      ctx.db.prepare("UPDATE files SET is_main = 0 WHERE owner_type = 'vehicle' AND owner_id = ?").run(f.owner_id);
      ctx.db.prepare("UPDATE files SET is_main = 1 WHERE id = ?").run(f.id);
    });
    audit(ctx, "vehicle", f.owner_id, "photo", "Foto principal cambiada");
    return { ok: true };
  });
  r("PUT", "/api/files/:id", { perm: "vehicles.write" }, ctx => {
    const f = getOr404(ctx.db, "files", ctx.params.id, "Archivo no encontrado");
    const caption = U.str(ctx.body.caption, { max: 200 }); const category = U.str(ctx.body.category, { max: 40 });
    ctx.db.prepare("UPDATE files SET caption = ?, category = ? WHERE id = ?").run(caption, category, f.id);
    return { ok: true };
  });
  r("DELETE", "/api/files/:id", { perm: "vehicles.write" }, ctx => {
    const f = getOr404(ctx.db, "files", ctx.params.id, "Archivo no encontrado");
    if (f.visibility === "private" && !ctx.can("files.private")) throw U.forbidden();
    ctx.db.prepare("UPDATE files SET deleted_at = ?, is_main = 0 WHERE id = ?").run(U.nowIso(), f.id);
    // Referencias: comprobantes que apuntaban a este archivo quedan sin archivo, no rotos.
    ctx.db.prepare("UPDATE expenses SET receipt_file_id = NULL WHERE receipt_file_id = ?").run(f.id);
    ctx.db.prepare("UPDATE movements SET receipt_file_id = NULL WHERE receipt_file_id = ?").run(f.id);
    if (f.owner_type === "vehicle") ensureMainPhoto(ctx.db, f.owner_id);
    audit(ctx, f.owner_type, f.owner_id, "file_delete", `Archivo quitado: ${f.original_name || f.category || f.kind}`);
    return { ok: true };
  });
  // Documentos privados (vehículo, cliente, venta, inspección, gasto, movimiento)
  const OWNER_TABLE = { vehicle: "vehicles", customer: "customers", sale: "sales", inspection: "inspections", expense: "expenses", movement: "movements", reservation: "reservations", provider: "providers", appraisal: "appraisals" };
  r("POST", "/api/files", { perm: "files.private", bodyLimit: 15 * 1048576 }, ctx => {
    const t = OWNER_TABLE[ctx.body.owner_type];
    if (!t) throw U.bad("Tipo de vínculo inválido");
    getOr404(ctx.db, t, ctx.body.owner_id, "Registro vinculado no encontrado");
    if (["sale", "movement", "expense"].includes(ctx.body.owner_type) && !ctx.can("deals.read") && !ctx.can("cash.read")) throw U.forbidden();
    const kind = ctx.body.kind === "photo" ? "photo" : "document";
    const id = storeFile(ctx, { owner_type: ctx.body.owner_type, owner_id: Number(ctx.body.owner_id), kind, category: U.str(ctx.body.category, { max: 60 }), visibility: "private",
      dataUrl: ctx.body.data, thumbUrl: ctx.body.thumb, original_name: ctx.body.name, caption: ctx.body.caption });
    audit(ctx, ctx.body.owner_type, Number(ctx.body.owner_id), "file", `Documento adjunto: ${ctx.body.name || ctx.body.category || "archivo"}`);
    return { id, file: fileOut(ctx.db.prepare("SELECT * FROM files WHERE id = ?").get(id)) };
  });
  r("GET", "/api/files", { perm: "files.private" }, ctx => ({ rows: filesFor(ctx.db, String(ctx.query.owner_type), Number(ctx.query.owner_id)) }));
  r("GET", "/api/files/:id/download", ctx => {
    const f = getOr404(ctx.db, "files", ctx.params.id, "Archivo no encontrado");
    if (f.deleted_at) throw U.notFound("El archivo fue eliminado");
    if (f.visibility === "private" && !ctx.can("files.private")) throw U.forbidden();
    const name = ctx.query.thumb && f.thumb_name ? f.thumb_name : f.stored_name;
    const data = fs.readFileSync(path.join(ctx.app.uploadDir, f.visibility, name));
    ctx.res.writeHead(200, { "Content-Type": f.mime, "Cache-Control": "private, max-age=600",
      "Content-Disposition": `${ctx.query.dl ? "attachment" : "inline"}; filename="${encodeURIComponent(f.original_name || name)}"` });
    ctx.res.end(data);
  });

  // Interesados compatibles: clientes con consultas o intereses que coinciden con la unidad
  r("GET", "/api/vehicles/:id/matches", { perm: "customers.read" }, ctx => {
    const v = getOr404(ctx.db, "vehicles", ctx.params.id, "Vehículo no encontrado");
    return { rows: buildMatchIndex(ctx.db).match(ctx, v).slice(0, 30) };
  });

  // Referencias de mercado (comparación de precios cargada manualmente)
  r("POST", "/api/vehicles/:id/market-refs", { perm: "vehicles.write" }, ctx => {
    const v = getOr404(ctx.db, "vehicles", ctx.params.id);
    const b = ctx.body;
    let url = U.str(b.url, { max: 500, label: "Enlace" });
    if (url && !/^https?:\/\//i.test(url)) throw U.bad("Enlace: debe comenzar con http:// o https://");
    ctx.db.prepare("INSERT INTO market_refs (vehicle_id, source, url, price, currency, year, km, notes, user_id, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(v.id, U.str(b.source, { max: 60, label: "Fuente" }), url, U.num(b.price, { min: 1, required: true, label: "Precio" }), U.currency(b.currency),
        U.num(b.year, { int: true, min: 1950, max: 2100, label: "Año" }), U.num(b.km, { int: true, min: 0, label: "Km" }), U.str(b.notes, { max: 300 }), ctx.user.id, U.nowIso());
    return { ok: true };
  });
  r("DELETE", "/api/market-refs/:id", { perm: "vehicles.write" }, ctx => {
    ctx.db.prepare("UPDATE market_refs SET deleted_at = ? WHERE id = ?").run(U.nowIso(), Number(ctx.params.id));
    return { ok: true };
  });

  // Exportación / importación CSV
  r("GET", "/api/vehicles/export", { perm: "vehicles.read" }, ctx => {
    const rows = ctx.db.prepare("SELECT * FROM vehicles WHERE deleted_at IS NULL ORDER BY id").all().map(v => vehicleOut(ctx, v));
    const cols = [["code", "Código"], ["status_label", "Estado"], ["origin_label", "Origen"], ["brand", "Marca"], ["model", "Modelo"], ["version", "Versión"], ["year", "Año"], ["km", "Km"],
      ["fuel", "Combustible"], ["transmission", "Transmisión"], ["color", "Color"], ["plate", "Dominio"], ["vin", "VIN"], ["location", "Ubicación"], ["intake_date", "Ingreso"],
      ["days_in_stock", "Días en stock"], ["currency", "Moneda"], ["list_price", "Precio publicación"]];
    if (ctx.can("vehicles.minprice")) cols.push(["min_price", "Precio mínimo"]);
    if (ctx.can("vehicles.costs")) cols.push([v => v.economics.acquisition, "Costo adquisición"], [v => v.economics.preparation_costs, "Costos preparación"], [v => v.economics.estimated_margin, "Margen estimado"]);
    ctx.res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="stock-${U.todayAR()}.csv"` });
    ctx.res.end(U.toCsv(rows, cols));
  });
  r("POST", "/api/vehicles/import", { perm: "vehicles.write", bodyLimit: 3 * 1048576 }, ctx => {
    const rows = U.parseCsv(ctx.body.csv);
    if (!rows.length) throw U.bad("El archivo no tiene filas");
    const pick = (row, ...keys) => { for (const k of keys) { const f = Object.keys(row).find(h => h.toLowerCase() === k.toLowerCase()); if (f && row[f]) return row[f]; } return null; };
    const created = []; const errors = [];
    rows.forEach((row, i) => {
      try {
        const b = { brand: pick(row, "Marca", "brand"), model: pick(row, "Modelo", "model"), version: pick(row, "Versión", "Version", "version"),
          year: pick(row, "Año", "Anio", "year"), km: pick(row, "Km", "Kilometraje", "km"), fuel: pick(row, "Combustible", "fuel"), transmission: pick(row, "Transmisión", "Transmision", "transmission"),
          color: pick(row, "Color", "color"), plate: pick(row, "Dominio", "Patente", "plate"), vin: pick(row, "VIN", "Chasis", "vin"), location: pick(row, "Ubicación", "Ubicacion"),
          currency: (pick(row, "Moneda", "currency") || "ARS").toUpperCase(), list_price: pick(row, "Precio publicación", "Precio", "list_price"),
          purchase_price: pick(row, "Costo adquisición", "Precio compra", "purchase_price"), description: pick(row, "Descripción", "Descripcion") };
        for (const k of ["year", "km", "list_price", "purchase_price"]) if (b[k]) b[k] = String(b[k]).replace(/\./g, "").replace(",", ".").replace(/[^\d.]/g, "");
        tx(ctx.db, () => {
          const v = readVehicleInput(ctx, b);
          const now = U.nowIso();
          Object.assign(v, { code: nextCode(ctx.db), status: "ingresado", created_by: ctx.user.id, created_at: now, updated_at: now });
          v.slug = `${U.slugify([v.brand, v.model, v.version, v.year].filter(Boolean).join(" "))}-${v.code.toLowerCase()}`;
          const cols = Object.keys(v);
          const id = Number(ctx.db.prepare(`INSERT INTO vehicles (${cols.join(",")}) VALUES (${cols.map(c => "@" + c).join(",")})`).run(v).lastInsertRowid);
          audit(ctx, "vehicle", id, "create", `Alta por importación ${v.code}`);
          created.push(v.code);
        });
      } catch (e) { errors.push({ row: i + 2, error: /UNIQUE|ux_/.test(e.message) ? "Dominio o VIN duplicado" : e.message }); }
    });
    return { created: created.length, codes: created, errors };
  });

  // ---------- Inspecciones ----------
  r("POST", "/api/vehicles/:id/inspections", { perm: "inspections.write" }, ctx => {
    const v = getOr404(ctx.db, "vehicles", ctx.params.id, "Vehículo no encontrado");
    const s = C.getSettings(ctx.db);
    const kind = U.oneOf(ctx.body.kind, ["ingreso", "periodica", "entrega"], { fallback: "ingreso", label: "Tipo" });
    return tx(ctx.db, () => {
      const now = U.nowIso();
      const id = Number(ctx.db.prepare(`INSERT INTO inspections (vehicle_id, kind, performed_at, performed_by, km_observed, result, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'pendiente', ?, ?)`)
        .run(v.id, kind, U.datetime(ctx.body.performed_at) || U.nowLocal(), ctx.user.id, v.km, now, now).lastInsertRowid);
      const ins = ctx.db.prepare("INSERT INTO inspection_items (inspection_id, section, label, source, position) VALUES (?, ?, ?, ?, ?)");
      (s.checklist || C.DEFAULT_CHECKLIST).forEach((it, i) => ins.run(id, it[0], it[1], ["manual", "interna", "oficial"].includes(it[2]) ? it[2] : "interna", i));
      if (kind === "ingreso" && ["ingresado"].includes(v.status)) setVehicleStatus(ctx, v, "revision", "inspección iniciada");
      audit(ctx, "vehicle", v.id, "inspection", `Inspección de ${kind} iniciada`);
      return { id };
    });
  });
  r("GET", "/api/inspections/:id", { perm: "vehicles.read" }, ctx => {
    const i = getOr404(ctx.db, "inspections", ctx.params.id, "Inspección no encontrada");
    return { ...i, performed_by_name: userName(ctx.db, i.performed_by),
      vehicle: ctx.db.prepare("SELECT id, code, brand, model, version, year, plate, vin, km FROM vehicles WHERE id = ?").get(i.vehicle_id),
      items: ctx.db.prepare("SELECT * FROM inspection_items WHERE inspection_id = ? ORDER BY position").all(i.id),
      files: ctx.can("files.private") ? filesFor(ctx.db, "inspection", i.id) : [] };
  });
  r("PUT", "/api/inspections/:id", { perm: "inspections.write" }, ctx => {
    const i = getOr404(ctx.db, "inspections", ctx.params.id, "Inspección no encontrada");
    const b = ctx.body;
    return tx(ctx.db, () => {
      const h = {
        delivered_by_name: U.str(b.delivered_by_name, { max: 120, label: "Entregado por" }), delivered_by_doc: U.str(b.delivered_by_doc, { max: 20, label: "Documento" }),
        delivered_by_phone: U.phone(b.delivered_by_phone), km_observed: U.num(b.km_observed, { min: 0, int: true, label: "Km observado" }),
        keys_count: U.num(b.keys_count, { min: 0, max: 10, int: true, label: "Llaves" }), fuel_level: U.str(b.fuel_level, { max: 20 }),
        result: U.oneOf(b.result, ["pendiente", "aprobado", "con_observaciones", "rechazado"], { fallback: i.result, label: "Resultado" }),
        notes: U.str(b.notes, { max: 5000, label: "Observaciones" }), performed_at: U.datetime(b.performed_at) || i.performed_at
      };
      const items = Array.isArray(b.items) ? b.items : [];
      const upd = ctx.db.prepare("UPDATE inspection_items SET status = ?, note = ?, reference = ? WHERE id = ? AND inspection_id = ?");
      const errors = [];
      for (const it of items) {
        const row = ctx.db.prepare("SELECT * FROM inspection_items WHERE id = ? AND inspection_id = ?").get(Number(it.id), i.id);
        if (!row) continue;
        const status = U.oneOf(it.status, ["pendiente", "ok", "observado", "mal", "na"], { fallback: "pendiente", label: "Estado del ítem" });
        const reference = U.str(it.reference, { max: 200, label: "Referencia" });
        // Una verificación oficial no puede darse por buena sin número de informe/comprobante.
        if (row.source === "oficial" && status === "ok" && !reference) errors.push(`"${row.label}": para marcarla como verificada indicá el N° de informe o comprobante (y adjuntalo)`);
        upd.run(status, U.str(it.note, { max: 500 }), reference, row.id, i.id);
      }
      if (Array.isArray(b.new_items)) {
        const ins = ctx.db.prepare("INSERT INTO inspection_items (inspection_id, section, label, source, status, note, position) VALUES (?, ?, ?, ?, ?, ?, 999)");
        for (const n of b.new_items) if (n.label) ins.run(i.id, U.str(n.section, { max: 60 }) || "Otros", U.str(n.label, { max: 160 }), ["manual", "interna"].includes(n.source) ? n.source : "interna", U.oneOf(n.status, ["pendiente", "ok", "observado", "mal", "na"], { fallback: "pendiente" }), U.str(n.note, { max: 500 }));
      }
      if (errors.length) throw U.bad(errors.join(" · "));
      if (h.result !== "pendiente") {
        const pend = ctx.db.prepare("SELECT COUNT(*) n FROM inspection_items WHERE inspection_id = ? AND status = 'pendiente' AND source <> 'oficial'").get(i.id).n;
        if (pend && h.result === "aprobado") throw U.bad(`Quedan ${pend} ítems internos sin revisar. Completalos o marcá "No aplica".`);
      }
      ctx.db.prepare(`UPDATE inspections SET delivered_by_name=@delivered_by_name, delivered_by_doc=@delivered_by_doc, delivered_by_phone=@delivered_by_phone, km_observed=@km_observed,
        keys_count=@keys_count, fuel_level=@fuel_level, result=@result, notes=@notes, performed_at=@performed_at, updated_at=@now WHERE id=@id`).run({ ...h, now: U.nowIso(), id: i.id });
      // Tareas de preparación surgidas de la inspección
      if (Array.isArray(b.tasks)) {
        for (const t of b.tasks) if (t.title) ctx.db.prepare("INSERT INTO tasks (title, type, priority, due_at, assigned_user_id, vehicle_id, created_by, created_at, updated_at) VALUES (?, 'preparacion', ?, ?, ?, ?, ?, ?, ?)")
          .run(U.str(t.title, { max: 200 }), U.oneOf(t.priority, ["baja", "media", "alta"], { fallback: "media" }), U.datetime(t.due_at), U.idOrNull(t.assigned_user_id), i.vehicle_id, ctx.user.id, U.nowIso(), U.nowIso());
      }
      if (h.km_observed !== null && i.kind === "ingreso") {
        const v = ctx.db.prepare("SELECT km FROM vehicles WHERE id = ?").get(i.vehicle_id);
        if (v.km === null) ctx.db.prepare("UPDATE vehicles SET km = ? WHERE id = ?").run(h.km_observed, i.vehicle_id);
      }
      if (h.result !== i.result) audit(ctx, "vehicle", i.vehicle_id, "inspection", `Inspección #${i.id}: resultado ${h.result.replace("_", " ")}`);
      return { ok: true };
    });
  });

  // ---------- Gastos / cuentas por pagar ----------
  r("GET", "/api/expenses", { perm: "expenses.read" }, ctx => {
    const q = ctx.query; const w = ["1=1"]; const p = [];
    if (q.vehicle_id) w.push("e.vehicle_id = ?"), p.push(Number(q.vehicle_id));
    if (q.provider_id) w.push("e.provider_id = ?"), p.push(Number(q.provider_id));
    if (q.kind) w.push("e.kind = ?"), p.push(q.kind);
    if (q.from) w.push("e.date >= ?"), p.push(q.from);
    if (q.to) w.push("e.date <= ?"), p.push(q.to);
    let rows = F.expenseRows(ctx.db, w.join(" AND "), p).map(e => ({ ...e, status: F.expenseStatus(e), balance: U.r2(e.amount - e.paid) }));
    if (q.status) rows = rows.filter(e => q.status === "pendientes" ? e.status !== "pagado" : e.status === q.status);
    const names = { prov: ctx.db.prepare("SELECT name FROM providers WHERE id = ?"), cust: ctx.db.prepare("SELECT name FROM customers WHERE id = ?"), veh: ctx.db.prepare("SELECT code, brand, model FROM vehicles WHERE id = ?") };
    rows = rows.map(e => ({ ...e, payee: e.provider_id ? names.prov.get(e.provider_id)?.name : e.payee_customer_id ? names.cust.get(e.payee_customer_id)?.name : e.payee_user_id ? userName(ctx.db, e.payee_user_id) : null,
      vehicle: e.vehicle_id ? names.veh.get(e.vehicle_id) : null }));
    return { rows: rows.sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.id - a.id) };
  });
  function readExpense(ctx, b) {
    const s = C.getSettings(ctx.db);
    const e = {
      kind: U.oneOf(b.kind, ["costo_unidad", "gasto_operacion", "general", "adquisicion"], { fallback: b.vehicle_id ? "costo_unidad" : "general", label: "Tipo de gasto" }),
      vehicle_id: U.idOrNull(b.vehicle_id), sale_id: U.idOrNull(b.sale_id), provider_id: U.idOrNull(b.provider_id),
      category: U.str(b.category, { max: 60, required: true, label: "Categoría" }), description: U.str(b.description, { max: 300, label: "Descripción" }),
      date: U.date(b.date, { required: true }), due_date: U.date(b.due_date, { label: "Vencimiento" }),
      amount: U.num(b.amount, { min: 0.01, required: true, label: "Importe" }), currency: U.currency(b.currency),
      fx_rate: U.num(b.fx_rate, { min: 0.0001, label: "Tipo de cambio" })
    };
    if (e.kind === "costo_unidad" && !e.vehicle_id) throw U.bad("Un costo de unidad debe estar vinculado a un vehículo");
    if (e.vehicle_id) {
      const v = getOr404(ctx.db, "vehicles", e.vehicle_id, "Vehículo no encontrado");
      if (v.currency !== e.currency && !e.fx_rate) throw U.bad(`El vehículo está en ${v.currency} y el gasto en ${e.currency}: indicá el tipo de cambio (ARS por USD) para calcular el costo`);
    }
    void s;
    return e;
  }
  r("POST", "/api/expenses", { perm: "expenses.write" }, ctx => tx(ctx.db, () => {
    const e = readExpense(ctx, ctx.body); const now = U.nowIso();
    const id = Number(ctx.db.prepare(`INSERT INTO expenses (kind, vehicle_id, sale_id, provider_id, category, description, date, due_date, amount, currency, fx_rate, created_by, created_at, updated_at)
      VALUES (@kind, @vehicle_id, @sale_id, @provider_id, @category, @description, @date, @due_date, @amount, @currency, @fx_rate, @uid, @now, @now)`).run({ ...e, uid: ctx.user.id, now }).lastInsertRowid);
    audit(ctx, e.vehicle_id ? "vehicle" : "expense", e.vehicle_id || id, "expense", `Gasto ${e.category}: ${U.fmtMoney(e.amount, e.currency)}${e.description ? " — " + e.description : ""}`);
    if (ctx.body.pay_now && ctx.can("cash.write")) payExpense(ctx, id, { amount: e.amount, date: e.date, method: ctx.body.method, account_id: ctx.body.account_id, force: ctx.body.force });
    return { id };
  }));
  r("PUT", "/api/expenses/:id", { perm: "expenses.write" }, ctx => {
    const old = getOr404(ctx.db, "expenses", ctx.params.id, "Gasto no encontrado");
    if (old.voided_at) throw U.bad("El gasto está anulado");
    const e = readExpense(ctx, { ...old, ...ctx.body, kind: old.kind });
    const paid = ctx.db.prepare("SELECT COALESCE(SUM(amount),0) s FROM movements WHERE expense_id = ? AND voided_at IS NULL").get(old.id).s;
    if (e.amount < paid - 0.009) throw U.bad("El importe no puede ser menor a lo ya pagado");
    ctx.db.prepare(`UPDATE expenses SET vehicle_id=@vehicle_id, provider_id=@provider_id, category=@category, description=@description, date=@date, due_date=@due_date, amount=@amount, currency=@currency, fx_rate=@fx_rate, updated_at=@now WHERE id=@id`)
      .run({ ...e, now: U.nowIso(), id: old.id });
    audit(ctx, old.vehicle_id ? "vehicle" : "expense", old.vehicle_id || old.id, "expense_update", `Gasto #${old.id} editado`, diff(old, e, ["amount", "category", "date", "currency"]));
    return { ok: true };
  });
  r("POST", "/api/expenses/:id/void", { perm: "expenses.write" }, ctx => {
    const e = getOr404(ctx.db, "expenses", ctx.params.id, "Gasto no encontrado");
    const paid = ctx.db.prepare("SELECT COUNT(*) n FROM movements WHERE expense_id = ? AND voided_at IS NULL").get(e.id).n;
    if (paid) throw U.bad("El gasto tiene pagos registrados. Anulá primero los pagos en Caja.");
    const reason = U.str(ctx.body.reason, { max: 300, required: true, label: "Motivo" });
    ctx.db.prepare("UPDATE expenses SET voided_at = ?, void_reason = ? WHERE id = ?").run(U.nowIso(), reason, e.id);
    audit(ctx, e.vehicle_id ? "vehicle" : "expense", e.vehicle_id || e.id, "expense_void", `Gasto #${e.id} anulado: ${reason}`);
    return { ok: true };
  });
  function payExpense(ctx, id, b) {
    const e = getOr404(ctx.db, "expenses", id, "Gasto no encontrado");
    if (e.voided_at) throw U.bad("El gasto está anulado");
    const paid = ctx.db.prepare("SELECT COALESCE(SUM(amount),0) s FROM movements WHERE expense_id = ? AND voided_at IS NULL AND type='egreso'").get(e.id).s;
    const bal = U.r2(e.amount - paid);
    const amount = U.num(b.amount, { min: 0.01, required: true, label: "Importe" });
    if (amount > bal + 0.009) throw U.bad(`El pago supera el saldo pendiente (${U.fmtMoney(bal, e.currency)})`);
    const account = b.account_id ? getOr404(ctx.db, "accounts", b.account_id, "Cuenta no encontrada") : null;
    if (account && account.currency !== e.currency) throw U.bad(`La cuenta ${account.name} es en ${account.currency} y el gasto en ${e.currency}`);
    if (account && ctx.app.checkFunds) ctx.app.checkFunds(ctx, account.id, amount, b.force);
    const concept = `Pago: ${e.category}${e.description ? " — " + e.description : ""}`;
    const cat = { adquisicion: "Compra de unidades", costo_unidad: "Preparación de unidades", comision: "Comisiones", liquidacion_consignacion: "Liquidación consignación", gasto_operacion: "Gastos de operación", general: e.category }[e.kind];
    const mid = Number(ctx.db.prepare(`INSERT INTO movements (date, type, category, concept, amount, currency, method, account_id, provider_id, customer_id, vehicle_id, sale_id, expense_id, created_by, created_at)
      VALUES (?, 'egreso', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(U.date(b.date) || U.todayAR(), cat, concept.slice(0, 200), amount, e.currency, U.str(b.method, { max: 40 }), account?.id || null,
      e.provider_id, e.payee_customer_id, e.vehicle_id, e.sale_id, e.id, ctx.user.id, U.nowIso()).lastInsertRowid);
    audit(ctx, "movement", mid, "create", `Pago de ${concept}: ${U.fmtMoney(amount, e.currency)}`);
    return mid;
  }
  app.helpers.payExpense = payExpense;
  r("POST", "/api/expenses/:id/pay", { perm: "cash.write" }, ctx => tx(ctx.db, () => ({ movement_id: payExpense(ctx, Number(ctx.params.id), ctx.body) })));

  // ---------- Proveedores ----------
  r("GET", "/api/providers", { perm: "providers.read" }, ctx => {
    const rows = ctx.db.prepare("SELECT * FROM providers WHERE deleted_at IS NULL ORDER BY name").all();
    const pay = F.payablesList(ctx.db);
    return { rows: rows.map(p => ({ ...p, balance: pay.filter(e => e.provider_id === p.id).reduce((a, e) => { a[e.currency] = U.r2((a[e.currency] || 0) + e.balance); return a; }, {}) })) };
  });
  // Cuenta corriente del proveedor: gastos (debe) y pagos (haber) con saldo acumulado por moneda.
  r("GET", "/api/providers/:id", { perm: "providers.read" }, ctx => {
    const p = getOr404(ctx.db, "providers", ctx.params.id, "Proveedor no encontrado");
    const exps = ctx.db.prepare(`SELECT e.id, e.date, e.due_date, e.category, e.description, e.amount, e.currency, e.kind, v.code AS vehicle_code, s.number AS sale_number FROM expenses e
      LEFT JOIN vehicles v ON v.id = e.vehicle_id LEFT JOIN sales s ON s.id = e.sale_id WHERE e.provider_id = ? AND e.voided_at IS NULL`).all(p.id);
    const pays = ctx.db.prepare(`SELECT m.id, m.date, m.concept, m.amount, m.currency, m.method, m.expense_id, m.reference FROM movements m
      WHERE m.voided_at IS NULL AND m.type = 'egreso' AND (m.expense_id IN (SELECT id FROM expenses WHERE provider_id = ? AND voided_at IS NULL) OR (m.provider_id = ? AND m.expense_id IS NULL))`).all(p.id, p.id);
    const lines = [
      ...exps.map(e => ({ date: e.date, kind: "gasto", ref_id: e.id, concept: [e.category, e.description].filter(Boolean).join(" — ") + (e.vehicle_code ? ` (unidad ${e.vehicle_code})` : "") + (e.sale_number ? ` (venta ${e.sale_number})` : ""), currency: e.currency, debit: U.r2(e.amount), credit: 0, due_date: e.due_date })),
      ...pays.map(m => ({ date: m.date, kind: "pago", ref_id: m.id, concept: m.concept + (m.method ? ` · ${m.method}` : "") + (m.reference ? ` · ref. ${m.reference}` : ""), currency: m.currency, debit: 0, credit: U.r2(m.amount) }))
    ].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === "gasto" ? -1 : 1));
    const run = {}; const totals = {};
    for (const l of lines) {
      run[l.currency] = U.r2((run[l.currency] || 0) + l.debit - l.credit); l.balance = run[l.currency];
      const t = totals[l.currency] = totals[l.currency] || { debit: 0, credit: 0, balance: 0 }; t.debit = U.r2(t.debit + l.debit); t.credit = U.r2(t.credit + l.credit); t.balance = run[l.currency];
    }
    if (ctx.query.format === "csv") {
      ctx.res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="cuenta-${U.slugify(p.name)}-${U.todayAR()}.csv"` });
      return void ctx.res.end(U.toCsv(lines, [["date", "Fecha"], [l => l.kind === "gasto" ? "Gasto" : "Pago", "Tipo"], ["concept", "Concepto"], ["currency", "Moneda"], ["debit", "Debe"], ["credit", "Haber"], ["balance", "Saldo"]]));
    }
    return { ...p, lines: lines.reverse(), totals };
  });
  function readProvider(b) {
    return { name: U.str(b.name, { max: 120, required: true, label: "Nombre" }), category: U.str(b.category, { max: 60 }), cuit: U.str(b.cuit, { max: 20, label: "CUIT" }),
      phone: U.phone(b.phone), email: U.email(b.email), notes: U.str(b.notes, { max: 1000 }) };
  }
  r("POST", "/api/providers", { perm: "providers.write" }, ctx => {
    const p = readProvider(ctx.body); const now = U.nowIso();
    const id = Number(ctx.db.prepare("INSERT INTO providers (name, category, cuit, phone, email, notes, created_at, updated_at) VALUES (@name, @category, @cuit, @phone, @email, @notes, @now, @now)").run({ ...p, now }).lastInsertRowid);
    audit(ctx, "provider", id, "create", `Alta de proveedor ${p.name}`);
    return { id };
  });
  r("PUT", "/api/providers/:id", { perm: "providers.write" }, ctx => {
    const old = getOr404(ctx.db, "providers", ctx.params.id); const p = readProvider(ctx.body);
    ctx.db.prepare("UPDATE providers SET name=@name, category=@category, cuit=@cuit, phone=@phone, email=@email, notes=@notes, updated_at=@now WHERE id=@id").run({ ...p, now: U.nowIso(), id: old.id });
    audit(ctx, "provider", old.id, "update", `Proveedor ${p.name} editado`);
    return { ok: true };
  });
  r("DELETE", "/api/providers/:id", { perm: "providers.write" }, ctx => {
    const p = getOr404(ctx.db, "providers", ctx.params.id);
    ctx.db.prepare("UPDATE providers SET deleted_at = ? WHERE id = ?").run(U.nowIso(), p.id);
    audit(ctx, "provider", p.id, "delete", `Proveedor ${p.name} dado de baja`);
    return { ok: true };
  });

  // ---------- Clientes ----------
  r("GET", "/api/customers", { perm: "customers.read" }, ctx => {
    const q = ctx.query; const w = ["c.deleted_at IS NULL"]; const p = [];
    if (q.q) { const like = `%${q.q}%`; w.push("(c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ? OR c.doc_number LIKE ? OR c.interests LIKE ?)"); p.push(like, like, like, like, like); }
    if (q.assigned === "me") w.push("c.assigned_user_id = ?"), p.push(ctx.user.id);
    if (q.followup === "1") w.push("c.next_action_at IS NOT NULL AND c.next_action_at <= ?"), p.push(U.todayAR(1));
    const rows = ctx.db.prepare(`SELECT c.*, u.name AS assigned_name,
      (SELECT COUNT(*) FROM leads l WHERE l.customer_id = c.id AND l.status IN ('nueva','contactado','interesado','visita','negociacion','reservado')) AS open_leads,
      (SELECT COUNT(*) FROM sales s WHERE s.customer_id = c.id AND s.status <> 'anulada') AS purchases
      FROM customers c LEFT JOIN users u ON u.id = c.assigned_user_id WHERE ${w.join(" AND ")} ORDER BY c.updated_at DESC LIMIT 500`).all(...p);
    if (ctx.can("installments.read")) {
      const receivables = app.helpers.receivablesByCustomer(ctx);
      rows.forEach(c => { c.debt = receivables[c.id] || null; });
    }
    if (!ctx.can("customers.private")) rows.forEach(c => { delete c.doc_number; delete c.address; });
    return { rows };
  });
  r("POST", "/api/customers/import", { perm: "customers.write", bodyLimit: 3 * 1048576 }, ctx => {
    const rows = U.parseCsv(ctx.body.csv);
    if (!rows.length) throw U.bad("El archivo no tiene filas");
    if (rows.length > 5000) throw U.bad("Máximo 5.000 filas por importación");
    const pick = (row, ...keys) => { for (const k of keys) { const f = Object.keys(row).find(h => h.trim().toLowerCase() === k.toLowerCase()); if (f && row[f]) return row[f]; } return null; };
    let created = 0; const skipped = []; const errors = [];
    rows.forEach((row, i) => {
      const b = { name: pick(row, "Nombre", "Nombre y apellido", "Razón social", "Cliente", "name"), phone: pick(row, "Teléfono", "Telefono", "Celular", "WhatsApp", "phone"),
        email: pick(row, "Email", "Correo", "Mail", "email"), doc_number: pick(row, "DNI", "CUIT", "Documento", "DNI/CUIT"), city: pick(row, "Localidad", "Ciudad"),
        address: pick(row, "Dirección", "Direccion", "Domicilio"), interests: pick(row, "Intereses", "Interés", "Busca"), source: pick(row, "Origen", "Fuente") || "Importación", notes: pick(row, "Notas", "Observaciones") };
      if (b.doc_number) b.doc_type = String(b.doc_number).replace(/\D/g, "").length >= 11 ? "CUIT" : "DNI";
      try {
        const dup = findDuplicateCustomer(ctx.db, { phone: b.phone, email: b.email ? b.email.toLowerCase() : null, doc_number: b.doc_number });
        if (dup) { skipped.push({ row: i + 2, name: b.name, existing: dup.name }); return; }
        tx(ctx.db, () => upsertCustomer(ctx, b, { allowDuplicate: true }));
        created++;
      } catch (e) { errors.push({ row: i + 2, error: e.message }); }
    });
    audit(ctx, "customer", null, "import", `Importación de clientes: ${created} creados, ${skipped.length} ya existían, ${errors.length} con error`);
    return { created, skipped, errors };
  });
  r("GET", "/api/customers/export", { perm: "data.export" }, ctx => {
    const rows = ctx.db.prepare("SELECT c.*, u.name AS assigned_name FROM customers c LEFT JOIN users u ON u.id = c.assigned_user_id WHERE c.deleted_at IS NULL ORDER BY c.name").all();
    ctx.res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="clientes-${U.todayAR()}.csv"` });
    ctx.res.end(U.toCsv(rows, [["name", "Nombre"], ["phone", "Teléfono"], ["email", "Email"], ["doc_type", "Tipo doc"], ["doc_number", "DNI/CUIT"], ["city", "Localidad"], ["address", "Dirección"],
      ["interests", "Intereses"], ["source", "Origen"], ["assigned_name", "Vendedor"], ["notes", "Notas"], ["created_at", "Alta"]]));
  });
  r("POST", "/api/customers", { perm: "customers.write" }, ctx => tx(ctx.db, () => ({ id: upsertCustomer(ctx, ctx.body, { allowDuplicate: !!ctx.body.force }) })));
  // Posibles duplicados: mismo teléfono (últimos 7 dígitos, tolera 0342 15 y +54 9), DNI/CUIT (solo dígitos) o email.
  r("GET", "/api/customers/duplicates", { perm: "audit.read" }, ctx => {
    const rows = ctx.db.prepare("SELECT id, name, phone, email, doc_number, city, created_at, is_demo FROM customers WHERE deleted_at IS NULL").all();
    const keyOf = { phone: c => { const d = String(c.phone || "").replace(/\D/g, ""); return d.length >= 8 ? d.slice(-7) : null; },
      doc: c => { const d = String(c.doc_number || "").replace(/\D/g, ""); return d.length >= 6 ? d.replace(/^(20|23|24|27|30|33|34)(\d{8})\d$/, "$2") : null; },
      email: c => c.email ? String(c.email).trim().toLowerCase() : null };
    const parent = new Map(rows.map(c => [c.id, c.id])); const find = i => parent.get(i) === i ? i : (parent.set(i, find(parent.get(i))), parent.get(i));
    const reasons = new Map();
    for (const [k, fn] of Object.entries(keyOf)) {
      const seen = new Map();
      for (const c of rows) { const v = fn(c); if (!v) continue; if (seen.has(v)) { parent.set(find(c.id), find(seen.get(v))); const r0 = reasons.get(c.id) || new Set(); r0.add(k); reasons.set(c.id, r0); const r1 = reasons.get(seen.get(v)) || new Set(); r1.add(k); reasons.set(seen.get(v), r1); } else seen.set(v, c.id); }
    }
    const groups = new Map();
    for (const c of rows) { const g = find(c.id); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(c); }
    const count = (t, col, id) => ctx.db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE ${col} = ?`).get(id).n;
    const out = [...groups.values()].filter(g => g.length > 1).map(g => ({ reasons: [...new Set(g.flatMap(c => [...(reasons.get(c.id) || [])]))],
      customers: g.map(c => ({ ...c, sales: count("sales", "customer_id", c.id), leads: count("leads", "customer_id", c.id), reservations: count("reservations", "customer_id", c.id) })).sort((a, b) => (b.sales - a.sales) || (b.leads - a.leads) || (a.id - b.id)) }));
    return { groups: out };
  });
  // Fusión: mueve todo lo vinculado del cliente "from_id" al cliente :id y da de baja al duplicado (sin borrarlo). Queda auditado con el detalle para poder revertir a mano.
  r("POST", "/api/customers/:id/merge", { perm: "audit.read" }, ctx => tx(ctx.db, () => {
    const db = ctx.db;
    const target = getOr404(db, "customers", ctx.params.id, "Cliente no encontrado");
    const src = getOr404(db, "customers", ctx.body.from_id, "Cliente a fusionar no encontrado");
    if (target.id === src.id) throw U.bad("Elegí dos clientes distintos");
    if (target.deleted_at || src.deleted_at) throw U.bad("Uno de los clientes ya fue dado de baja");
    const moves = [["vehicles", "owner_customer_id"], ["leads", "customer_id"], ["activities", "customer_id"], ["tasks", "customer_id"], ["reservations", "customer_id"], ["sales", "customer_id"],
      ["installment_plans", "customer_id"], ["movements", "customer_id"], ["expenses", "payee_customer_id"], ["appraisals", "customer_id"], ["test_drives", "customer_id"]];
    const moved = {};
    for (const [t, col] of moves) {
      const ids = db.prepare(`SELECT id FROM ${t} WHERE ${col} = ?`).all(src.id).map(r0 => r0.id);
      if (ids.length) { db.prepare(`UPDATE ${t} SET ${col} = ? WHERE ${col} = ?`).run(target.id, src.id); moved[t] = ids; }
    }
    const files = db.prepare("SELECT id FROM files WHERE owner_type = 'customer' AND owner_id = ?").all(src.id).map(f => f.id);
    if (files.length) { db.prepare("UPDATE files SET owner_id = ? WHERE owner_type = 'customer' AND owner_id = ?").run(target.id, src.id); moved.files = files; }
    // Portal: se conserva el acceso del cliente que queda; si solo el duplicado lo tenía, pasa al que queda.
    const pT = db.prepare("SELECT 1 FROM customer_portal WHERE customer_id = ?").get(target.id);
    db.prepare("DELETE FROM portal_sessions WHERE customer_id = ?").run(src.id);
    if (!pT && db.prepare("SELECT 1 FROM customer_portal WHERE customer_id = ?").get(src.id)) { db.prepare("UPDATE customer_portal SET customer_id = ? WHERE customer_id = ?").run(target.id, src.id); moved.customer_portal = [src.id]; }
    else db.prepare("UPDATE customer_portal SET active = 0 WHERE customer_id = ?").run(src.id);
    // Completa datos vacíos del que queda con los del duplicado.
    const fill = {}; for (const k of ["phone", "email", "doc_type", "doc_number", "city", "address", "source", "assigned_user_id"]) if (!target[k] && src[k]) fill[k] = src[k];
    const join = (a, b) => [a, b].filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join(" · ") || null;
    fill.interests = join(target.interests, src.interests);
    fill.notes = join(target.notes, src.notes ? `[de ${src.name}] ${src.notes}` : null);
    const cols = Object.keys(fill);
    db.prepare(`UPDATE customers SET ${cols.map(c => c + " = @" + c).join(", ")}, updated_at = @now WHERE id = @id`).run({ ...fill, now: U.nowIso(), id: target.id });
    db.prepare("UPDATE customers SET deleted_at = ?, notes = COALESCE(notes || ' · ', '') || ? WHERE id = ?").run(U.nowIso(), `Fusionado en el cliente #${target.id} (${target.name})`, src.id);
    audit(ctx, "customer", target.id, "merge", `Cliente #${src.id} (${src.name}) fusionado en #${target.id} (${target.name})`, { merged_customer: src, moved, filled: cols });
    return { ok: true, moved: Object.fromEntries(Object.entries(moved).map(([k, v]) => [k, v.length])) };
  }));
  r("GET", "/api/customers/:id", { perm: "customers.read" }, ctx => {
    const c = getOr404(ctx.db, "customers", ctx.params.id, "Cliente no encontrado");
    const lv = leadVisibilityClause(ctx);
    const out = { ...c, assigned_name: userName(ctx.db, c.assigned_user_id),
      leads: ctx.db.prepare(`SELECT l.*, v.brand || ' ' || v.model AS vehicle_title, v.code AS vehicle_code, u.name AS assigned_name FROM leads l LEFT JOIN vehicles v ON v.id = l.vehicle_id LEFT JOIN users u ON u.id = l.assigned_user_id WHERE l.customer_id = ?${lv.sql} ORDER BY l.id DESC`).all(c.id, ...lv.params),
      activities: ctx.db.prepare("SELECT a.*, u.name AS user_name FROM activities a LEFT JOIN users u ON u.id = a.user_id WHERE a.customer_id = ? ORDER BY a.at DESC LIMIT 200").all(c.id),
      tasks: ctx.db.prepare("SELECT * FROM tasks WHERE customer_id = ? ORDER BY status = 'hecha', due_at").all(c.id),
      consigned_vehicles: ctx.db.prepare("SELECT id, code, brand, model, year, status, origin, currency, list_price, consignment_until FROM vehicles WHERE owner_customer_id = ? AND deleted_at IS NULL ORDER BY id DESC").all(c.id).map(v => {
        const liq = F.expenseRows(ctx.db, "e.kind = 'liquidacion_consignacion' AND e.vehicle_id = ? AND e.payee_customer_id = ?", [v.id, c.id])
          .map(e => ({ ...e, paid: U.r2(e.paid), balance: U.r2(e.amount - e.paid) }))[0] || null;
        return { ...v, status_label: C.VEHICLE_STATUSES[v.status], liquidation: liq };
      }),
      appraisals: ctx.db.prepare("SELECT * FROM appraisals WHERE customer_id = ? ORDER BY id DESC").all(c.id),
      documents: ctx.can("files.private") ? filesFor(ctx.db, "customer", c.id) : [] };
    if (ctx.can("deals.read")) {
      out.reservations = ctx.db.prepare("SELECT r.*, v.code, v.brand || ' ' || v.model AS vehicle_title FROM reservations r JOIN vehicles v ON v.id = r.vehicle_id WHERE r.customer_id = ? ORDER BY r.id DESC").all(c.id);
      out.sales = ctx.db.prepare("SELECT s.*, v.code, v.brand || ' ' || v.model AS vehicle_title FROM sales s JOIN vehicles v ON v.id = s.vehicle_id WHERE s.customer_id = ? ORDER BY s.id DESC").all(c.id)
        .map(s => { const sum = F.saleSummary(ctx.db, s); return { ...s, balance: sum.balance, collected: sum.collected, plan: sum.plan ? { count: sum.plan.count, overdue: sum.plan.overdue, balance: sum.plan.balance } : null }; });
      // Historial de pagos del cliente: señas, cobros, cuotas y devoluciones.
      out.payments = ctx.db.prepare(`SELECT m.id, m.date, m.type, m.category, m.concept, m.amount, m.currency, m.method, s.number AS sale_number, r.id AS receipt_number
        FROM movements m LEFT JOIN sales s ON s.id = m.sale_id LEFT JOIN receipts r ON r.movement_id = m.id
        WHERE m.voided_at IS NULL AND (m.customer_id = ? OR m.sale_id IN (SELECT id FROM sales WHERE customer_id = ?) OR m.reservation_id IN (SELECT id FROM reservations WHERE customer_id = ?))
          AND (m.type = 'ingreso' OR m.category = 'Devolución a cliente')
        ORDER BY m.date DESC, m.id DESC LIMIT 300`).all(c.id, c.id, c.id);
    }
    if (!ctx.can("customers.private")) { delete out.doc_number; delete out.address; }
    return out;
  });
  r("PUT", "/api/customers/:id", { perm: "customers.write" }, ctx => {
    const old = getOr404(ctx.db, "customers", ctx.params.id, "Cliente no encontrado");
    const b = { ...old, ...ctx.body };
    const c = {
      kind: U.oneOf(b.kind, ["persona", "empresa"], { fallback: "persona" }), name: U.str(b.name, { max: 120, required: true, label: "Nombre" }),
      doc_type: U.str(b.doc_type, { max: 10 }), doc_number: U.str(b.doc_number, { max: 20, label: "Documento" }), phone: U.phone(b.phone), email: U.email(b.email),
      city: U.str(b.city, { max: 80 }), address: U.str(b.address, { max: 160 }), source: U.str(b.source, { max: 40 }), interests: U.str(b.interests, { max: 500 }),
      notes: U.str(b.notes, { max: 3000 }), assigned_user_id: U.idOrNull(b.assigned_user_id), next_action: U.str(b.next_action, { max: 200 }), next_action_at: U.datetime(b.next_action_at)
    };
    if (!ctx.body.force && (c.phone !== old.phone || c.email !== old.email || c.doc_number !== old.doc_number)) {
      const dup = findDuplicateCustomer(ctx.db, c, old.id);
      if (dup) throw Object.assign(U.conflict(`Ya existe otro cliente con ese teléfono, email o documento: ${dup.name}`), { details: { duplicate_id: dup.id, can_force: true } });
    }
    ctx.db.prepare(`UPDATE customers SET kind=@kind, name=@name, doc_type=@doc_type, doc_number=@doc_number, phone=@phone, email=@email, city=@city, address=@address, source=@source,
      interests=@interests, notes=@notes, assigned_user_id=@assigned_user_id, next_action=@next_action, next_action_at=@next_action_at, updated_at=@now WHERE id=@id`).run({ ...c, now: U.nowIso(), id: old.id });
    const ch = diff(old, c, ["name", "phone", "email", "doc_number", "assigned_user_id"]);
    if (Object.keys(ch).length) audit(ctx, "customer", old.id, "update", `Cliente ${c.name} editado`, ch);
    return { ok: true };
  });
  r("DELETE", "/api/customers/:id", { perm: "customers.write" }, ctx => {
    const c = getOr404(ctx.db, "customers", ctx.params.id);
    const active = ctx.db.prepare("SELECT COUNT(*) n FROM sales WHERE customer_id = ? AND status <> 'anulada'").get(c.id).n + ctx.db.prepare("SELECT COUNT(*) n FROM reservations WHERE customer_id = ? AND status = 'activa'").get(c.id).n;
    if (active) throw U.bad("El cliente tiene operaciones. No se puede dar de baja.");
    ctx.db.prepare("UPDATE customers SET deleted_at = ? WHERE id = ?").run(U.nowIso(), c.id);
    audit(ctx, "customer", c.id, "delete", `Cliente ${c.name} dado de baja`);
    return { ok: true };
  });

  // ---------- Oportunidades / consultas ----------
  r("GET", "/api/leads", { perm: "leads.read" }, ctx => {
    const q = ctx.query; const lv = leadVisibilityClause(ctx); const w = ["1=1" + lv.sql]; const p = [...lv.params];
    if (q.status === "abiertas") w.push(`l.status IN (${C.LEAD_OPEN.map(() => "?").join(",")})`), p.push(...C.LEAD_OPEN);
    else if (q.status) w.push("l.status = ?"), p.push(q.status);
    if (q.assigned === "me") w.push("l.assigned_user_id = ?"), p.push(ctx.user.id);
    if (q.source) w.push("l.source = ?"), p.push(q.source);
    if (q.vehicle_id) w.push("l.vehicle_id = ?"), p.push(Number(q.vehicle_id));
    if (q.q) { const like = `%${q.q}%`; w.push("(c.name LIKE ? OR c.phone LIKE ? OR l.message LIKE ? OR v.model LIKE ?)"); p.push(like, like, like, like); }
    if (q.unanswered === "1") w.push("l.status = 'nueva' AND l.first_response_at IS NULL");
    if (q.followup === "1") w.push("l.next_action_at IS NOT NULL AND l.next_action_at <= ?"), p.push(U.todayAR() + "T23:59");
    const rows = ctx.db.prepare(`SELECT l.*, c.name AS customer_name, c.phone AS customer_phone, c.email AS customer_email, u.name AS assigned_name,
      v.code AS vehicle_code, v.brand || ' ' || v.model || COALESCE(' ' || v.year, '') AS vehicle_title, v.status AS vehicle_status
      FROM leads l JOIN customers c ON c.id = l.customer_id LEFT JOIN users u ON u.id = l.assigned_user_id LEFT JOIN vehicles v ON v.id = l.vehicle_id
      WHERE ${w.join(" AND ")} ORDER BY CASE WHEN l.status = 'nueva' THEN 0 ELSE 1 END, l.updated_at DESC LIMIT 500`).all(...p);
    return { rows: rows.map(l => ({ ...l, status_label: C.LEAD_STATUSES[l.status] })) };
  });
  r("POST", "/api/leads", { perm: "leads.write" }, ctx => tx(ctx.db, () => {
    const b = ctx.body;
    let customerId = U.idOrNull(b.customer_id);
    if (!customerId) customerId = upsertCustomer(ctx, b.customer || {}, { allowDuplicate: !!b.force });
    getOr404(ctx.db, "customers", customerId, "Cliente no encontrado");
    const vehicleId = U.idOrNull(b.vehicle_id);
    if (vehicleId) getOr404(ctx.db, "vehicles", vehicleId, "Vehículo no encontrado");
    const now = U.nowIso();
    const id = Number(ctx.db.prepare(`INSERT INTO leads (customer_id, vehicle_id, source, status, message, assigned_user_id, next_action_at, created_at, updated_at) VALUES (?, ?, ?, 'nueva', ?, ?, ?, ?, ?)`)
      .run(customerId, vehicleId, U.str(b.source, { max: 40 }) || "Salón", U.str(b.message, { max: 2000 }), U.idOrNull(b.assigned_user_id) || (ctx.user.role === "vendedor" ? ctx.user.id : null), U.datetime(b.next_action_at), now, now).lastInsertRowid);
    audit(ctx, "lead", id, "create", "Nueva oportunidad");
    return { id, customer_id: customerId };
  }));
  r("PUT", "/api/leads/:id", { perm: "leads.write" }, ctx => {
    const l = getOr404(ctx.db, "leads", ctx.params.id, "Oportunidad no encontrada");
    if (!ctx.can("leads.all") && l.assigned_user_id && l.assigned_user_id !== ctx.user.id) throw U.forbidden("Esta oportunidad está asignada a otro vendedor");
    const b = ctx.body;
    const status = U.oneOf(b.status ?? l.status, Object.keys(C.LEAD_STATUSES), { label: "Estado" });
    if (["reservado", "vendido"].includes(status) && status !== l.status) throw U.bad("Ese estado se asigna al registrar la reserva o la venta");
    const lost = status === "descartado" ? U.str(b.lost_reason ?? l.lost_reason, { max: 200, required: true, label: "Motivo de descarte" }) : null;
    const upd = { status, assigned_user_id: "assigned_user_id" in b ? U.idOrNull(b.assigned_user_id) : l.assigned_user_id,
      next_action_at: "next_action_at" in b ? U.datetime(b.next_action_at) : l.next_action_at, vehicle_id: "vehicle_id" in b ? U.idOrNull(b.vehicle_id) : l.vehicle_id,
      lost_reason: lost, now: U.nowIso(), id: l.id,
      first_response_at: l.first_response_at || (status !== "nueva" ? U.nowIso() : null),
      closed_at: ["vendido", "descartado"].includes(status) ? (l.closed_at || U.nowIso()) : null };
    ctx.db.prepare(`UPDATE leads SET status=@status, assigned_user_id=@assigned_user_id, next_action_at=@next_action_at, vehicle_id=@vehicle_id, lost_reason=@lost_reason,
      first_response_at=@first_response_at, closed_at=@closed_at, updated_at=@now WHERE id=@id`).run(upd);
    if (status !== l.status) {
      ctx.db.prepare("INSERT INTO activities (customer_id, lead_id, vehicle_id, type, note, at, user_id) VALUES (?, ?, ?, 'estado', ?, ?, ?)")
        .run(l.customer_id, l.id, upd.vehicle_id, `${C.LEAD_STATUSES[l.status]} → ${C.LEAD_STATUSES[status]}${lost ? " (" + lost + ")" : ""}`, U.nowIso(), ctx.user.id);
      audit(ctx, "lead", l.id, "status", `Oportunidad #${l.id}: ${C.LEAD_STATUSES[status]}`);
    }
    return { ok: true };
  });
  r("POST", "/api/activities", { perm: "leads.write" }, ctx => {
    const b = ctx.body;
    const type = U.oneOf(b.type, ["nota", "llamada", "whatsapp", "email", "visita", "prueba_manejo", "otro"], { label: "Tipo" });
    const note = U.str(b.note, { max: 3000, required: true, label: "Detalle" });
    const leadId = U.idOrNull(b.lead_id);
    let customerId = U.idOrNull(b.customer_id);
    const lead = leadId ? getOr404(ctx.db, "leads", leadId) : null;
    if (lead) customerId = lead.customer_id;
    if (!customerId) throw U.bad("Indicá el cliente");
    return tx(ctx.db, () => {
      ctx.db.prepare("INSERT INTO activities (customer_id, lead_id, vehicle_id, type, note, at, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(customerId, leadId, U.idOrNull(b.vehicle_id) || lead?.vehicle_id || null, type, note, U.datetime(b.at) ? U.datetime(b.at) + ":00" : U.nowIso(), ctx.user.id);
      if (lead && lead.status === "nueva" && ["llamada", "whatsapp", "email", "visita"].includes(type)) {
        ctx.db.prepare("UPDATE leads SET status = 'contactado', first_response_at = COALESCE(first_response_at, ?), updated_at = ? WHERE id = ?").run(U.nowIso(), U.nowIso(), lead.id);
      } else if (lead) ctx.db.prepare("UPDATE leads SET updated_at = ? WHERE id = ?").run(U.nowIso(), lead.id);
      if (b.next_action_at !== undefined) {
        const next = U.datetime(b.next_action_at);
        if (lead) ctx.db.prepare("UPDATE leads SET next_action_at = ? WHERE id = ?").run(next, lead.id);
        ctx.db.prepare("UPDATE customers SET next_action_at = ?, next_action = ?, updated_at = ? WHERE id = ?").run(next, U.str(b.next_action, { max: 200 }), U.nowIso(), customerId);
      }
      return { ok: true };
    });
  });

  // ---------- Tareas / agenda ----------
  r("GET", "/api/tasks", ctx => {
    const q = ctx.query; const w = ["1=1"]; const p = [];
    if (q.status === "abiertas" || !q.status) w.push("t.status IN ('pendiente','en_curso')");
    else if (q.status !== "todas") w.push("t.status = ?"), p.push(q.status);
    if (q.mine === "1" || ctx.user.role === "vendedor") { w.push("(t.assigned_user_id = ? OR t.assigned_user_id IS NULL OR t.created_by = ?)"); p.push(ctx.user.id, ctx.user.id); }
    if (q.type) w.push("t.type = ?"), p.push(q.type);
    if (q.vehicle_id) w.push("t.vehicle_id = ?"), p.push(Number(q.vehicle_id));
    if (q.from) w.push("t.due_at >= ?"), p.push(q.from);
    if (q.to) w.push("t.due_at <= ?"), p.push(q.to + "T23:59");
    const rows = ctx.db.prepare(`SELECT t.*, u.name AS assigned_name, v.code AS vehicle_code, v.brand || ' ' || v.model AS vehicle_title, c.name AS customer_name, s.number AS sale_number
      FROM tasks t LEFT JOIN users u ON u.id = t.assigned_user_id LEFT JOIN vehicles v ON v.id = t.vehicle_id LEFT JOIN customers c ON c.id = t.customer_id LEFT JOIN sales s ON s.id = t.sale_id
      WHERE ${w.join(" AND ")} ORDER BY t.due_at IS NULL, t.due_at, t.id LIMIT 500`).all(...p);
    return { rows };
  });
  function readTask(b) {
    return { title: U.str(b.title, { max: 200, required: true, label: "Título" }),
      type: U.oneOf(b.type, ["tarea", "preparacion", "visita", "prueba_manejo", "llamada", "entrega", "documentacion", "posventa"], { fallback: "tarea", label: "Tipo" }),
      priority: U.oneOf(b.priority, ["baja", "media", "alta"], { fallback: "media" }), due_at: U.datetime(b.due_at, { label: "Vencimiento" }),
      assigned_user_id: U.idOrNull(b.assigned_user_id), vehicle_id: U.idOrNull(b.vehicle_id), customer_id: U.idOrNull(b.customer_id), lead_id: U.idOrNull(b.lead_id), sale_id: U.idOrNull(b.sale_id),
      notes: U.str(b.notes, { max: 2000 }) };
  }
  r("POST", "/api/tasks", { perm: "tasks.write" }, ctx => {
    const t = readTask(ctx.body); const now = U.nowIso();
    const id = Number(ctx.db.prepare(`INSERT INTO tasks (title, type, priority, due_at, assigned_user_id, vehicle_id, customer_id, lead_id, sale_id, notes, created_by, created_at, updated_at)
      VALUES (@title, @type, @priority, @due_at, @assigned_user_id, @vehicle_id, @customer_id, @lead_id, @sale_id, @notes, @uid, @now, @now)`).run({ ...t, uid: ctx.user.id, now }).lastInsertRowid);
    if (t.vehicle_id) audit(ctx, "vehicle", t.vehicle_id, "task", `Tarea: ${t.title}`);
    if (t.lead_id && t.type === "visita" || t.type === "prueba_manejo") {
      if (t.lead_id) ctx.db.prepare("UPDATE leads SET status = 'visita', updated_at = ?, first_response_at = COALESCE(first_response_at, ?) WHERE id = ? AND status IN ('nueva','contactado','interesado')").run(now, now, t.lead_id);
    }
    return { id };
  });
  r("PUT", "/api/tasks/:id", { perm: "tasks.write" }, ctx => {
    const old = getOr404(ctx.db, "tasks", ctx.params.id, "Tarea no encontrada");
    const t = readTask({ ...old, ...ctx.body });
    const status = U.oneOf(ctx.body.status ?? old.status, ["pendiente", "en_curso", "hecha", "cancelada"], { label: "Estado" });
    ctx.db.prepare(`UPDATE tasks SET title=@title, type=@type, priority=@priority, due_at=@due_at, assigned_user_id=@assigned_user_id, notes=@notes, status=@status,
      done_at=@done_at, updated_at=@now WHERE id=@id`).run({ ...t, status, done_at: status === "hecha" ? (old.done_at || U.nowIso()) : null, now: U.nowIso(), id: old.id });
    if (status !== old.status && old.vehicle_id) audit(ctx, "vehicle", old.vehicle_id, "task", `Tarea "${t.title}": ${status}`);
    return { ok: true };
  });

  // ---------- Tasaciones ----------
  r("GET", "/api/appraisals", { perm: "appraisals.write" }, ctx => {
    const rows = ctx.db.prepare("SELECT a.*, c.name AS customer_name, c.phone AS customer_phone, u.name AS user_name, v.code AS vehicle_code FROM appraisals a LEFT JOIN customers c ON c.id = a.customer_id LEFT JOIN users u ON u.id = a.user_id LEFT JOIN vehicles v ON v.id = a.vehicle_id ORDER BY a.id DESC").all();
    const canFiles = ctx.can("files.private");
    return { rows: rows.map(a => ({ ...a, from_web: !a.user_id && !a.is_demo, photos: canFiles ? filesFor(ctx.db, "appraisal", a.id, "photo") : [] })) };
  });
  function readAppraisal(b) {
    return { customer_id: U.idOrNull(b.customer_id), brand: U.str(b.brand, { max: 60, required: true, label: "Marca" }), model: U.str(b.model, { max: 80, required: true, label: "Modelo" }),
      version: U.str(b.version, { max: 120 }), year: U.num(b.year, { int: true, min: 1950, max: 2100, label: "Año" }), km: U.num(b.km, { int: true, min: 0, label: "Km" }), plate: U.plate(b.plate),
      condition_notes: U.str(b.condition_notes, { max: 2000 }), currency: U.currency(b.currency), market_value: U.num(b.market_value, { min: 0, label: "Valor de mercado" }),
      offered_value: U.num(b.offered_value, { min: 0, label: "Valor ofrecido" }), expected_list_price: U.num(b.expected_list_price, { min: 0, label: "Precio de venta esperado" }),
      estimated_costs: U.num(b.estimated_costs, { min: 0, label: "Costos estimados" }),
      status: U.oneOf(b.status, ["pendiente", "ofertada", "aceptada", "rechazada"], { fallback: "pendiente" }) };
  }
  r("POST", "/api/appraisals", { perm: "appraisals.write" }, ctx => {
    const a = readAppraisal(ctx.body); const now = U.nowIso();
    const id = Number(ctx.db.prepare(`INSERT INTO appraisals (customer_id, brand, model, version, year, km, plate, condition_notes, currency, market_value, offered_value, expected_list_price, estimated_costs, status, user_id, created_at, updated_at)
      VALUES (@customer_id, @brand, @model, @version, @year, @km, @plate, @condition_notes, @currency, @market_value, @offered_value, @expected_list_price, @estimated_costs, @status, @uid, @now, @now)`).run({ ...a, uid: ctx.user.id, now }).lastInsertRowid);
    audit(ctx, "appraisal", id, "create", `Tasación ${a.brand} ${a.model}`);
    return { id };
  });
  r("PUT", "/api/appraisals/:id", { perm: "appraisals.write" }, ctx => {
    const old = getOr404(ctx.db, "appraisals", ctx.params.id);
    if (old.status === "convertida") throw U.bad("La tasación ya fue convertida en unidad");
    const a = readAppraisal({ ...old, ...ctx.body });
    ctx.db.prepare(`UPDATE appraisals SET customer_id=@customer_id, brand=@brand, model=@model, version=@version, year=@year, km=@km, plate=@plate, condition_notes=@condition_notes, currency=@currency,
      market_value=@market_value, offered_value=@offered_value, expected_list_price=@expected_list_price, estimated_costs=@estimated_costs, status=@status, updated_at=@now WHERE id=@id`).run({ ...a, now: U.nowIso(), id: old.id });
    return { ok: true };
  });
  r("POST", "/api/appraisals/:id/convert", { perm: "vehicles.write" }, ctx => {
    const a = getOr404(ctx.db, "appraisals", ctx.params.id);
    if (a.status === "convertida") throw U.bad("Ya fue convertida");
    if (!a.offered_value) throw U.bad("Cargá el valor ofrecido antes de ingresar la unidad");
    return tx(ctx.db, () => {
      const now = U.nowIso();
      const v = readVehicleInput(ctx, { origin: "compra", brand: a.brand, model: a.model, version: a.version, year: a.year, km: a.km, plate: a.plate, currency: a.currency,
        purchase_price: a.offered_value, list_price: a.expected_list_price, owner_customer_id: a.customer_id, internal_notes: a.condition_notes });
      Object.assign(v, { code: nextCode(ctx.db), status: "ingresado", created_by: ctx.user.id, created_at: now, updated_at: now });
      v.slug = `${U.slugify([v.brand, v.model, v.version, v.year].filter(Boolean).join(" "))}-${v.code.toLowerCase()}`;
      const cols = Object.keys(v);
      const id = Number(ctx.db.prepare(`INSERT INTO vehicles (${cols.join(",")}) VALUES (${cols.map(c => "@" + c).join(",")})`).run(v).lastInsertRowid);
      ctx.db.prepare("UPDATE appraisals SET status = 'convertida', vehicle_id = ?, updated_at = ? WHERE id = ?").run(id, now, a.id);
      // Las fotos que mandó el cliente pasan a la unidad como fotos internas (no se publican solas).
      const moved = ctx.db.prepare("UPDATE files SET owner_type = 'vehicle', owner_id = ?, visibility = 'private', category = 'Tasación' WHERE owner_type = 'appraisal' AND owner_id = ? AND deleted_at IS NULL").run(id, a.id).changes;
      if (moved) audit(ctx, "vehicle", id, "photo", `${moved} foto(s) interna(s) traídas de la tasación #${a.id}`);
      audit(ctx, "vehicle", id, "create", `Alta de ${v.code} desde tasación #${a.id}`);
      return { vehicle_id: id };
    });
  });
};

module.exports.helpers = { audit, vehicleTitle, fileOut, publicationIssues, safeJson };
