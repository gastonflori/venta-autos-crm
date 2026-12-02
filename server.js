"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { openDatabase, migrate } = require("./src/db");
const U = require("./src/util");
const { can, permsFor } = require("./src/config");

const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data-local");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const BACKUP_DIR = path.join(DATA_DIR, "backups");
const PORT = Number(process.env.PORT || 4174);
const PROD = process.env.NODE_ENV === "production";
const SESSION_DAYS = 14;

function createApp({ dataDir = DATA_DIR, quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const db = openDatabase(dataDir);
  migrate(db, { backupDir: path.join(dataDir, "backups"), log });
  const uploadDir = path.join(dataDir, "uploads");
  fs.mkdirSync(path.join(uploadDir, "public"), { recursive: true });
  fs.mkdirSync(path.join(uploadDir, "private"), { recursive: true });

  // Admin inicial (solo si no existe ningún usuario). La contraseña no se imprime en logs.
  if (!db.prepare("SELECT id FROM users LIMIT 1").get()) {
    const email = (process.env.BOOTSTRAP_ADMIN_EMAIL || "admin@autos.app").trim().toLowerCase();
    const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || "admin1234";
    db.prepare("INSERT INTO users (name, email, password_hash, role, active, created_at, must_change_password) VALUES (?, ?, ?, 'admin', 1, ?, ?)")
      .run(process.env.BOOTSTRAP_ADMIN_NAME || "Administrador", email, U.hashPassword(password), U.nowIso(), process.env.BOOTSTRAP_ADMIN_PASSWORD ? 0 : 1);
    log(`[auth] Usuario administrador inicial creado: ${email}`);
  }

  // Recuperación de acceso sin email: con ADMIN_PASSWORD_RESET=1 en Railway se restablece el usuario
  // BOOTSTRAP_ADMIN_EMAIL con BOOTSTRAP_ADMIN_PASSWORD (una sola vez por cada combinación). No se imprime la clave.
  if (process.env.ADMIN_PASSWORD_RESET === "1" && process.env.BOOTSTRAP_ADMIN_EMAIL && process.env.BOOTSTRAP_ADMIN_PASSWORD) {
    const email = process.env.BOOTSTRAP_ADMIN_EMAIL.trim().toLowerCase();
    const marker = require("crypto").createHash("sha256").update(email + "\n" + process.env.BOOTSTRAP_ADMIN_PASSWORD).digest("hex");
    db.exec("CREATE TABLE IF NOT EXISTS admin_resets (marker TEXT PRIMARY KEY, at TEXT NOT NULL)");
    if (!db.prepare("SELECT 1 FROM admin_resets WHERE marker = ?").get(marker)) {
      const u = db.prepare("SELECT id FROM users WHERE email = ? COLLATE NOCASE").get(email);
      if (u) db.prepare("UPDATE users SET password_hash = ?, role = 'admin', active = 1, must_change_password = 1 WHERE id = ?").run(U.hashPassword(process.env.BOOTSTRAP_ADMIN_PASSWORD), u.id);
      else db.prepare("INSERT INTO users (name, email, password_hash, role, active, must_change_password, created_at) VALUES (?, ?, ?, 'admin', 1, 1, ?)").run(process.env.BOOTSTRAP_ADMIN_NAME || "Administrador", email, U.hashPassword(process.env.BOOTSTRAP_ADMIN_PASSWORD), U.nowIso());
      db.prepare("INSERT INTO admin_resets (marker, at) VALUES (?, ?)").run(marker, U.nowIso());
      db.prepare("INSERT INTO audit_log (at, user_name, entity, action, summary) VALUES (?, 'Sistema', 'user', 'reset', ?)").run(U.nowIso(), `Acceso de administrador restablecido para ${email} (variable ADMIN_PASSWORD_RESET)`);
      log(`[auth] Acceso de administrador restablecido para ${email}. Quitá ADMIN_PASSWORD_RESET cuando ingreses.`);
    }
  }

  const app = { db, dataDir, uploadDir, routes: [], log, assetVersion: ASSET_VERSION };
  app.route = (method, pattern, opts, handler) => {
    if (typeof opts === "function") { handler = opts; opts = {}; }
    const keys = [];
    const re = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return "([^/]+)"; }) + "$");
    app.routes.push({ method, re, keys, opts, handler });
  };

  require("./src/api")(app);
  require("./src/api-ops")(app);
  require("./src/api-workshop")(app);
  require("./src/api-marketplace")(app);
  const site = require("./src/site")(app);

  app.handler = async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const pathname = decodeURIComponent(url.pathname);
    securityHeaders(res, pathname);
    try {
      if (pathname.startsWith("/api/")) return await handleApi(app, req, res, pathname, url);
      if (pathname.startsWith("/media/")) return serveMedia(app, res, pathname);
      if (pathname === "/panel" || pathname.startsWith("/panel/")) return serveStatic(res, pathname === "/panel" || pathname === "/panel/" ? "/panel/index.html" : pathname, "panel");
      if (pathname.startsWith("/assets/")) return serveStatic(res, pathname, "assets");
      if (pathname === "/data/vehiculos-ar.json") return serveStatic(res, pathname, "data");
      return await site.handle(req, res, pathname, url);
    } catch (e) {
      if (!(e instanceof U.HttpError)) console.error("[error]", req.method, pathname, e);
      if (!res.headersSent) {
        res.writeHead(e.status || 500, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(e.status ? e.message : "Error interno");
      }
    }
  };
  return app;
}

function securityHeaders(res, pathname) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Permissions-Policy", "camera=(self), geolocation=()");
  if (PROD) res.setHeader("Strict-Transport-Security", "max-age=31536000");
  if (pathname.startsWith("/panel")) {
    res.setHeader("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  }
}

// ---------- Sesiones ----------
function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1)); } catch {}
  }
  return out;
}
function currentUser(db, req) {
  const token = parseCookies(req).autos_session;
  if (!token) return null;
  return db.prepare(`SELECT users.id, users.name, users.email, users.role, users.phone, users.commission_pct, users.must_change_password
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ? AND users.active = 1`).get(U.tokenHash(token), U.nowIso()) || null;
}
function sessionCookie(token, expiresAt) {
  return `autos_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${new Date(expiresAt).toUTCString()}${PROD ? "; Secure" : ""}`;
}

function readBody(req, limit = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on("data", c => {
      size += c.length;
      if (size > limit) { reject(new U.HttpError(413, "El envío supera el tamaño máximo permitido")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const loginHits = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const e = loginHits.get(key) || { n: 0, t: now };
  if (now - e.t > windowMs) { e.n = 0; e.t = now; }
  e.n++; loginHits.set(key, e);
  if (loginHits.size > 5000) loginHits.clear();
  return e.n <= max;
}
const clientIp = req => String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();

async function handleApi(app, req, res, pathname, url) {
  const { db } = app;
  const send = (status, data, headers = {}) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
    res.end(JSON.stringify(data));
  };
  const method = req.method;
  // Protección CSRF: las mutaciones del panel deben venir con JSON y cabecera propia.
  const mutating = !["GET", "HEAD"].includes(method);
  if (mutating && !pathname.startsWith("/api/public/") && req.headers["x-requested-with"] !== "lake-panel") {
    return send(403, { error: "Solicitud rechazada" });
  }

  try {
    if (pathname === "/api/health") {
      let dbOk = true; try { db.prepare("SELECT 1").get(); } catch { dbOk = false; }
      return send(dbOk ? 200 : 500, { ok: dbOk, app: "lake-motors", version: 2 });
    }
    if (pathname === "/api/auth/login" && method === "POST") {
      const ip = clientIp(req);
      if (!rateLimit("ip:" + ip, 20, 15 * 60000)) return send(429, { error: "Demasiados intentos. Probá de nuevo en unos minutos." });
      const body = JSON.parse(await readBody(req, 10000) || "{}");
      const email = String(body.email || "").trim().toLowerCase();
      if (!rateLimit("u:" + email, 8, 15 * 60000)) return send(429, { error: "Demasiados intentos para este usuario. Esperá 15 minutos." });
      const user = db.prepare("SELECT * FROM users WHERE email = ? COLLATE NOCASE AND active = 1").get(email);
      if (!user || !U.verifyPassword(String(body.password || ""), user.password_hash)) return send(401, { error: "Email o contraseña incorrectos" });
      const token = crypto.randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
      db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(U.nowIso());
      db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").run(U.tokenHash(token), user.id, expiresAt, U.nowIso());
      db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(U.nowIso(), user.id);
      db.prepare("INSERT INTO audit_log (at, user_id, user_name, entity, entity_id, action, summary) VALUES (?, ?, ?, 'user', ?, 'login', 'Inicio de sesión')").run(U.nowIso(), user.id, user.name, user.id);
      return send(200, { user: { id: user.id, name: user.name, email: user.email, role: user.role, must_change_password: !!user.must_change_password, perms: permsFor(user) } }, { "Set-Cookie": sessionCookie(token, expiresAt) });
    }
    if (pathname === "/api/auth/logout" && method === "POST") {
      const token = parseCookies(req).autos_session;
      if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(U.tokenHash(token));
      return send(200, { ok: true }, { "Set-Cookie": "autos_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" });
    }

    for (const r of app.routes) {
      if (r.method !== method) continue;
      const m = pathname.match(r.re);
      if (!m) continue;
      const params = Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]]));
      const user = currentUser(db, req);
      if (!r.opts.public) {
        if (!user) return send(401, { error: "Tu sesión expiró. Volvé a iniciar sesión." });
        if (r.opts.perm && !can(user, r.opts.perm)) return send(403, { error: "No tenés permiso para esta acción" });
      }
      if (r.opts.public && r.opts.rate && !rateLimit(`${pathname}:${clientIp(req)}`, r.opts.rate, 3600000)) {
        return send(429, { error: "Demasiadas solicitudes. Probá más tarde." });
      }
      let body = {};
      if (mutating) {
        const raw = await readBody(req, r.opts.bodyLimit || 1024 * 1024);
        if (raw) { try { body = JSON.parse(raw); } catch { return send(400, { error: "Datos inválidos" }); } }
      }
      const query = Object.fromEntries(url.searchParams);
      const ctx = { app, db, req, res, user, params, query, body, ip: clientIp(req), can: p => can(user, p) };
      const out = await r.handler(ctx);
      if (res.headersSent) return;
      return send(out && out.__status ? out.__status : 200, out === undefined ? { ok: true } : out);
    }
    return send(404, { error: "Ruta de API no encontrada" });
  } catch (e) {
    if (e instanceof U.HttpError) return send(e.status, { error: e.message, details: e.details });
    if (/UNIQUE constraint failed: vehicles\.plate|ux_vehicles_plate/.test(e.message)) return send(409, { error: "Ya existe un vehículo activo con ese dominio" });
    if (/ux_vehicles_vin/.test(e.message)) return send(409, { error: "Ya existe un vehículo activo con ese VIN / chasis" });
    if (/ux_sale_active_vehicle/.test(e.message)) return send(409, { error: "Este vehículo ya tiene una venta activa" });
    if (/ux_test_drive_active/.test(e.message)) return send(409, { error: "Esta unidad ya está en una prueba de manejo" });
    if (/ux_reservation_active/.test(e.message)) return send(409, { error: "Este vehículo ya tiene una reserva activa" });
    console.error("[api error]", method, pathname, e);
    return send(500, { error: "Error interno del servidor. El problema quedó registrado." });
  }
}

// Versión de los archivos estáticos: cambia con cada deploy que los modifica, para que el navegador no use JS/CSS viejos.
const ASSET_VERSION = (() => {
  const h = crypto.createHash("sha1");
  for (const dir of ["panel", "assets"]) {
    try { for (const f of fs.readdirSync(path.join(ROOT, dir)).sort()) if (/\.(js|css)$/.test(f)) h.update(f).update(fs.readFileSync(path.join(ROOT, dir, f))); } catch {}
  }
  return h.digest("hex").slice(0, 10);
})();
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
function serveStatic(res, pathname, dir) {
  const base = path.join(ROOT, dir);
  const file = path.resolve(ROOT, "." + pathname);
  if (!file.startsWith(base + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) {
      if (dir === "panel") return serveStatic(res, "/panel/index.html", "panel");
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("No encontrado");
    }
    const ext = path.extname(file);
    if (ext === ".html") data = Buffer.from(String(data).replace(/\?v=\w+/g, "?v=" + ASSET_VERSION));
    res.writeHead(200, { "Content-Type": TYPES[ext] || "application/octet-stream", "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600" });
    res.end(data);
  });
}

// Fotos públicas: solo archivos marcados como públicos y no eliminados.
function serveMedia(app, res, pathname) {
  const name = pathname.slice("/media/".length);
  if (!/^[a-f0-9]{32}(_t)?\.(webp|jpg|png)$/.test(name)) { res.writeHead(404); return res.end(); }
  const row = app.db.prepare("SELECT id FROM files WHERE (stored_name = ? OR thumb_name = ?) AND visibility = 'public' AND deleted_at IS NULL").get(name, name);
  if (!row) { res.writeHead(404); return res.end(); }
  fs.readFile(path.join(app.uploadDir, "public", name), (err, data) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(name)], "Cache-Control": "public, max-age=2592000, immutable" });
    res.end(data);
  });
}

if (require.main === module) {
  const app = createApp();
  http.createServer(app.handler).listen(PORT, "0.0.0.0", () => {
    console.log(`Lake Motors escuchando en http://localhost:${PORT} (sitio público) y /panel (panel interno)`);
  });
  // Respaldo automático diario de la base (en el volumen, con rotación).
  const runBackup = () => { try { const n = app.autoBackup(); if (n) console.log("Respaldo automático creado: " + n); } catch (e) { console.error("[respaldo automático]", e.message); } };
  setTimeout(runBackup, 60 * 1000).unref();
  setInterval(runBackup, 60 * 60 * 1000).unref();
  // La sincronización revisa los estados reales de las unidades y pausa los anuncios que ya no están disponibles.
  let syncing=false;
  const syncMarket=async()=>{if(syncing)return;syncing=true;try{await app.syncMarketplace();}catch(e){console.error("[Mercado Libre]",e.message)}finally{syncing=false}};
  setTimeout(syncMarket,20000).unref();
  setInterval(syncMarket,60000).unref();
}

module.exports = { createApp };
