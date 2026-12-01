"use strict";
const crypto = require("crypto");

class HttpError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}
const bad = (msg, details) => new HttpError(400, msg, details);
const notFound = (msg = "No encontrado") => new HttpError(404, msg);
const forbidden = (msg = "No tenés permiso para esta acción") => new HttpError(403, msg);
const conflict = msg => new HttpError(409, msg);

const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const nowIso = () => new Date().toISOString();

// Fecha local Argentina (UTC-3, sin horario de verano vigente).
function todayAR(offsetDays = 0) {
  const d = new Date(Date.now() - 3 * 3600 * 1000 + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
}
// Fecha y hora local de Argentina en formato de <input type="datetime-local"> (AAAA-MM-DDTHH:MM).
function nowLocal() { return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 16); }
function addMonths(dateStr, months) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  base.setUTCDate(Math.min(d, last));
  return base.toISOString().slice(0, 10);
}
function daysBetween(a, b) {
  return Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000);
}

function slugify(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${hash}`;
}
function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || "").split(":");
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hash, "hex");
  return expected.length === candidate.length && crypto.timingSafeEqual(expected, candidate);
}
const tokenHash = token => crypto.createHash("sha256").update(token).digest("hex");

// ---------- Validación ----------
function str(v, { max = 500, required = false, label = "Campo" } = {}) {
  if (v === undefined || v === null) v = "";
  v = String(v).trim();
  if (required && !v) throw bad(`${label}: es obligatorio`);
  if (v.length > max) throw bad(`${label}: máximo ${max} caracteres`);
  return v || null;
}
function num(v, { min = -Infinity, max = Infinity, required = false, label = "Campo", int = false } = {}) {
  if (v === undefined || v === null || v === "") {
    if (required) throw bad(`${label}: es obligatorio`);
    return null;
  }
  const n = Number(String(v).replace(/\s/g, ""));
  if (!Number.isFinite(n)) throw bad(`${label}: debe ser un número`);
  if (int && !Number.isInteger(n)) throw bad(`${label}: debe ser un número entero`);
  if (n < min) throw bad(`${label}: debe ser mayor o igual a ${min}`);
  if (n > max) throw bad(`${label}: debe ser menor o igual a ${max}`);
  return int ? n : r2(n);
}
function date(v, { required = false, label = "Fecha" } = {}) {
  if (!v) { if (required) throw bad(`${label}: es obligatoria`); return null; }
  v = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw bad(`${label}: formato inválido (AAAA-MM-DD)`);
  return v;
}
function datetime(v, { required = false, label = "Fecha y hora" } = {}) {
  if (!v) { if (required) throw bad(`${label}: es obligatoria`); return null; }
  v = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v + "T00:00";
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) throw bad(`${label}: formato inválido`);
  return v.slice(0, 16);
}
function oneOf(v, list, { label = "Campo", required = true, fallback } = {}) {
  if ((v === undefined || v === null || v === "") && fallback !== undefined) return fallback;
  if (!list.includes(v)) {
    if (!required && (v === undefined || v === null || v === "")) return null;
    throw bad(`${label}: valor no permitido`);
  }
  return v;
}
const currency = (v, label = "Moneda") => oneOf(v || "ARS", ["ARS", "USD"], { label });
const bool = v => (v === true || v === 1 || v === "1" || v === "true" || v === "on") ? 1 : 0;
function idOrNull(v) { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; }
function email(v, label = "Email") {
  v = str(v, { max: 160, label });
  if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw bad(`${label}: formato inválido`);
  return v ? v.toLowerCase() : null;
}
function phone(v, label = "Teléfono") {
  v = str(v, { max: 40, label });
  if (v && !/^[+\d\s()\-.]{6,}$/.test(v)) throw bad(`${label}: formato inválido`);
  return v;
}
const normPhone = v => String(v || "").replace(/\D/g, "").replace(/^54?9?/, "").slice(-10);
function plate(v) {
  v = str(v, { max: 12, label: "Dominio" });
  if (!v) return null;
  v = v.toUpperCase().replace(/[\s-]/g, "");
  if (!/^([A-Z]{3}\d{3}|[A-Z]{2}\d{3}[A-Z]{2}|[A-Z0-9]{5,10})$/.test(v)) throw bad("Dominio: formato inválido");
  return v;
}

function escapeHtml(v) {
  return String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function fmtMoney(n, cur = "ARS") {
  if (n === null || n === undefined || n === "") return "";
  const s = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }).format(Number(n));
  return (cur === "USD" ? "US$ " : "$ ") + s;
}
const fmtKm = n => new Intl.NumberFormat("es-AR").format(Number(n || 0)) + " km";

function toCsv(rows, columns) {
  const esc = v => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = columns.map(c => esc(c[1])).join(";");
  const body = rows.map(r => columns.map(c => esc(typeof c[0] === "function" ? c[0](r) : r[c[0]])).join(";")).join("\r\n");
  return "﻿" + head + "\r\n" + body + "\r\n"; // BOM + ';' para Excel en español
}
function parseCsv(text) {
  text = String(text || "").replace(/^﻿/, "");
  const sep = (text.split(/\r?\n/)[0].match(/;/g) || []).length >= (text.split(/\r?\n/)[0].match(/,/g) || []).length ? ";" : ",";
  const rows = []; let row = []; let cur = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cur); cur = ""; }
    else if (c === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
    else if (c !== "\r") cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const [head, ...rest] = rows.filter(r => r.some(x => x.trim()));
  if (!head) return [];
  return rest.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] || "").trim()])));
}

module.exports = {
  HttpError, bad, notFound, forbidden, conflict, r2, nowIso, nowLocal, todayAR, addMonths, daysBetween, slugify,
  hashPassword, verifyPassword, tokenHash, str, num, date, datetime, oneOf, currency, bool, idOrNull, email, phone,
  normPhone, plate, escapeHtml, fmtMoney, fmtKm, toCsv, parseCsv
};
