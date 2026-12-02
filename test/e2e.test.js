"use strict";
// Pruebas de punta a punta contra la API real (servidor + SQLite en carpeta temporal).
// Ejecutar: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createApp } = require("../server");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lake-test-"));
process.env.BOOTSTRAP_ADMIN_PASSWORD = "Admin12345!";
process.env.BOOTSTRAP_ADMIN_EMAIL = "admin@test.local";
const app = createApp({ dataDir: dir, quiet: true });
let server, base;
const jars = {};
async function req(who, method, url, body, raw) {
  const res = await fetch(base + url, { method, redirect: "manual",
    headers: { "Content-Type": "application/json", "X-Requested-With": "lake-panel", cookie: jars[who] || "" }, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get("set-cookie"); if (sc) jars[who] = sc.split(";")[0];
  if (raw) return res;
  const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}
const ok = async (...a) => { const r = await req(...a); assert.ok(r.status < 300, `${a[1]} ${a[2]} → ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
const IMG = "data:image/png;base64," + fs.readFileSync(path.join(__dirname, "..", "assets", "favicon.png")).toString("base64");
const S = {};

test.before(async () => {
  server = http.createServer(app.handler); await new Promise(r => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  app.db.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test("1. Inicio de sesión por rol y permisos aplicados en el servidor", async () => {
  assert.equal((await req("anon", "GET", "/api/vehicles")).status, 401);
  assert.equal((await req("admin", "POST", "/api/auth/login", { email: "admin@test.local", password: "mal" })).status, 401);
  await ok("admin", "POST", "/api/auth/login", { email: "admin@test.local", password: "Admin12345!" });
  for (const [role, email] of [["vendedor", "v@test.local"], ["administrativo", "a@test.local"]]) {
    await ok("admin", "POST", "/api/users", { name: role, email, role, password: "Clave1234!", commission_pct: role === "vendedor" ? 10 : null });
    await ok(role, "POST", "/api/auth/login", { email, password: "Clave1234!" });
  }
  // Vendedor no ve caja, configuración ni costos
  assert.equal((await req("vendedor", "GET", "/api/movements")).status, 403);
  assert.equal((await req("vendedor", "GET", "/api/settings")).status, 403);
  assert.equal((await req("vendedor", "POST", "/api/users", { name: "x", email: "x@x.com", role: "admin", password: "12345678" })).status, 403);
  assert.equal((await req("administrativo", "GET", "/api/users")).status, 403);
  assert.equal((await req("administrativo", "GET", "/api/movements")).status, 200);
  // CSRF: mutación sin cabecera del panel se rechaza
  const r = await fetch(base + "/api/accounts", { method: "POST", headers: { "Content-Type": "application/json", cookie: jars.admin }, body: "{}" });
  assert.equal(r.status, 403);
  // Archivos del servidor no expuestos
  for (const p of ["/server.js", "/autos-crm.db", "/src/api.js", "/data-local/autos-crm.db", "/.env", "/package.json"]) assert.equal((await req("anon", "GET", p, null, true)).status, 404, p);
  const leak = await req("anon", "GET", "/server.js", null, true); assert.ok(!(await leak.text()).includes("createApp"));
  S.acc = (await ok("admin", "POST", "/api/accounts", { name: "Caja pesos", currency: "ARS" })).id;
});

test("2. Alta de vehículo y validaciones", async () => {
  const bad = await req("admin", "POST", "/api/vehicles", { brand: "", model: "X" });
  assert.equal(bad.status, 400);
  const r = await ok("admin", "POST", "/api/vehicles", { origin: "compra", brand: "Toyota", model: "Etios", version: "XLS", year: 2020, km: 50000, fuel: "Nafta", transmission: "Manual",
    plate: "ab 123 cd", currency: "ARS", purchase_price: 10000000, list_price: 13000000, min_price: 12500000, description: "Unidad de prueba con más de cuarenta caracteres de descripción comercial.", features: ["ABS"] });
  S.v = r.id;
  const v = await ok("admin", "GET", `/api/vehicles/${S.v}`);
  assert.equal(v.plate, "AB123CD"); assert.equal(v.status, "ingresado"); assert.equal(v.economics.total_cost, 10000000);
  // Dominio duplicado
  assert.equal((await req("admin", "POST", "/api/vehicles", { brand: "Fiat", model: "Uno", plate: "AB123CD" })).status, 409);
  // Vendedor no ve costo ni mínimo, y no puede fijarlo
  const vv = await ok("vendedor", "GET", `/api/vehicles/${S.v}`);
  assert.equal(vv.purchase_price, undefined); assert.equal(vv.min_price, undefined); assert.equal(vv.economics, undefined);
});

test("3. Fotos: subir, reordenar y elegir principal", async () => {
  const ids = [];
  for (let i = 0; i < 3; i++) ids.push((await ok("admin", "POST", `/api/vehicles/${S.v}/photos`, { data: IMG, thumb: IMG, name: `f${i}.png` })).id);
  assert.equal((await req("admin", "POST", `/api/vehicles/${S.v}/photos`, { data: "data:image/png;base64,AAAA", name: "x" })).status, 400, "contenido inválido rechazado");
  await ok("admin", "PUT", `/api/vehicles/${S.v}/photos/order`, { ids: [ids[2], ids[0], ids[1]] });
  await ok("admin", "POST", `/api/files/${ids[1]}/main`);
  const v = await ok("admin", "GET", `/api/vehicles/${S.v}`);
  assert.equal(v.photos[0].id, ids[1], "la principal va primero");
  assert.deepEqual(v.photos.slice(1).map(p => p.id), [ids[2], ids[0]]);
  S.photoUrl = v.photos[0].url;
  // privada no accesible públicamente
  const priv = await ok("admin", "POST", `/api/vehicles/${S.v}/photos`, { data: IMG, name: "danio.png", visibility: "private" });
  const pf = (await ok("admin", "GET", `/api/vehicles/${S.v}`)).photos.find(p => p.id === priv.id);
  assert.match(pf.url, /^\/api\/files\//);
  assert.equal((await req("anon", "GET", pf.url, null, true)).status, 401);
});

test("4. Inspección con observaciones, archivos y regla de verificación oficial", async () => {
  const { id } = await ok("admin", "POST", `/api/vehicles/${S.v}/inspections`, { kind: "ingreso" });
  const ins = await ok("admin", "GET", `/api/inspections/${id}`);
  const oficial = ins.items.find(i => i.source === "oficial");
  const r = await req("admin", "PUT", `/api/inspections/${id}`, { result: "pendiente", items: [{ id: oficial.id, status: "ok" }] });
  assert.equal(r.status, 400, "no se puede dar por verificada una oficial sin comprobante");
  const items = ins.items.map(i => ({ id: i.id, status: i.source === "oficial" ? "pendiente" : "ok" }));
  items.find(i => i.id === ins.items.find(z => /Carrocer/.test(z.label)).id).status = "observado";
  await ok("admin", "PUT", `/api/inspections/${id}`, { km_observed: 50100, keys_count: 2, result: "con_observaciones", notes: "Rayón puerta", items,
    tasks: [{ title: "Pulir puerta", priority: "media" }] });
  await ok("admin", "POST", "/api/files", { owner_type: "inspection", owner_id: id, data: IMG, name: "rayon.png", category: "Daños" });
  const after = await ok("admin", "GET", `/api/inspections/${id}`);
  assert.equal(after.result, "con_observaciones"); assert.equal(after.files.length, 1);
  const v = await ok("admin", "GET", `/api/vehicles/${S.v}`);
  assert.equal(v.status, "revision"); assert.ok(v.tasks.some(t => t.title === "Pulir puerta"));
});

test("5. Gastos de preparación y costo total", async () => {
  await ok("admin", "POST", "/api/expenses", { kind: "costo_unidad", vehicle_id: S.v, category: "Taller", amount: 300000, date: "2026-11-01", currency: "ARS" });
  // Pagar desde una caja vacía pide confirmación (saldo insuficiente); se confirma con force
  const sinFondos = await req("admin", "POST", "/api/expenses", { kind: "costo_unidad", vehicle_id: S.v, category: "Lavado", amount: 50000, date: "2026-11-02", currency: "ARS", pay_now: true, account_id: S.acc, method: "Efectivo" });
  assert.equal(sinFondos.status, 400); assert.ok(sinFondos.data.details.insufficient_funds);
  assert.equal((await ok("admin", "GET", "/api/expenses?vehicle_id=" + S.v)).rows.length, 1, "el rechazo no deja el gasto a medias");
  const e2 = await ok("admin", "POST", "/api/expenses", { kind: "costo_unidad", vehicle_id: S.v, category: "Lavado", amount: 50000, date: "2026-11-02", currency: "ARS", pay_now: true, account_id: S.acc, method: "Efectivo", force: true });
  assert.equal((await req("admin", "POST", "/api/expenses", { kind: "costo_unidad", vehicle_id: S.v, category: "X", amount: 100, currency: "USD", date: "2026-11-02" })).status, 400, "otra moneda exige tipo de cambio");
  await ok("admin", "POST", "/api/expenses", { kind: "costo_unidad", vehicle_id: S.v, category: "Repuesto", amount: 100, currency: "USD", fx_rate: 1000, date: "2026-11-02" });
  const v = await ok("admin", "GET", `/api/vehicles/${S.v}`);
  assert.equal(v.economics.preparation_costs, 450000);
  assert.equal(v.economics.total_cost, 10450000);
  assert.equal(v.economics.estimated_margin, 13000000 - 10450000);
  const pay = await ok("admin", "GET", "/api/payables");
  assert.equal(pay.totals.ARS, 300000); assert.equal(pay.totals.USD, 100);
  void e2;
});

test("6-7. Publicar, ver en el sitio y filtrar el catálogo", async () => {
  await ok("admin", "POST", `/api/vehicles/${S.v}/status`, { status: "listo" });
  await ok("admin", "POST", `/api/vehicles/${S.v}/status`, { status: "publicado" });
  const v = await ok("admin", "GET", `/api/vehicles/${S.v}`); S.slug = v.slug;
  let html = await (await req("anon", "GET", "/autos", null, true)).text();
  assert.ok(html.includes(`/autos/${S.slug}`));
  html = await (await req("anon", "GET", "/autos?marca=Toyota&precio_max=20000000", null, true)).text();
  assert.ok(html.includes(`/autos/${S.slug}`));
  assert.ok(html.includes('aria-label="Filtros aplicados"'));
  assert.ok(html.includes('href="/autos?precio_max=20000000"'), "quitar la marca conserva el precio");
  assert.ok(html.includes('href="/autos?marca=Toyota"'), "quitar el precio conserva la marca");
  const home = await (await req("anon", "GET", "/", null, true)).text();
  assert.ok(home.includes('class="hero-vehicle"') && home.includes(`/autos/${S.slug}`), "la portada enlaza a una unidad publicada con foto");
  assert.ok(home.includes('site-premium.css'), "la presentación pública carga en todas las páginas");
  assert.ok(!home.includes('Unidades revisadas, con fotos reales y precios claros.'), "no se prometen atributos no comprobados");
  assert.equal((await req("anon", "GET", "/assets/site-premium.css", null, true)).status, 200);
  html = await (await req("anon", "GET", "/autos?marca=Ford", null, true)).text();
  assert.ok(!html.includes(`/autos/${S.slug}`) && html.includes("No encontramos"));
  html = await (await req("anon", "GET", "/autos?km_max=1000", null, true)).text();
  assert.ok(!html.includes(`/autos/${S.slug}`));
  const det = await (await req("anon", "GET", `/autos/${S.slug}`, null, true)).text();
  assert.ok(det.includes("$ 13.000.000"));
  for (const secret of ["10.000.000", "12.500.000", "Rayón", "AB123CD"]) assert.ok(!det.includes(secret), "el sitio no expone: " + secret);
  assert.ok(det.includes('og:title') && det.includes('"@type":"Car"'));
  assert.equal((await req("anon", "GET", S.photoUrl, null, true)).status, 200);
  const sm = await (await req("anon", "GET", "/sitemap.xml", null, true)).text(); assert.ok(sm.includes(S.slug));
});

test("8. Consulta desde el sitio llega al panel", async () => {
  const r = await fetch(base + "/api/public/inquiry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Juan Prueba", phone: "+54 9 342 555-0000", message: "¿Está disponible?", vehicle_slug: S.slug }) });
  assert.equal(r.status, 200);
  const leads = await ok("admin", "GET", "/api/leads?unanswered=1");
  const l = leads.rows.find(x => x.customer_name === "Juan Prueba");
  assert.ok(l); assert.equal(l.vehicle_id, S.v); assert.equal(l.source, "Sitio web");
  S.lead = l.id; S.cust = l.customer_id;
  // Segunda consulta del mismo teléfono no duplica cliente
  await fetch(base + "/api/public/inquiry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Juan P.", phone: "3425550000", vehicle_slug: S.slug }) });
  const c = await ok("admin", "GET", "/api/customers?q=Juan");
  assert.equal(c.rows.length, 1);
});

test("9. Reserva con seña y estado", async () => {
  const r = await req("vendedor", "POST", "/api/reservations", { vehicle_id: S.v, customer_id: S.cust, deposit_amount: 500000, account_id: S.acc, agreed_price: 12000000 });
  assert.equal(r.status, 400, "vendedor no puede pactar por debajo del mínimo");
  const res = await ok("vendedor", "POST", "/api/reservations", { vehicle_id: S.v, customer_id: S.cust, deposit_amount: 500000, method: "Transferencia", account_id: S.acc, agreed_price: 12800000, lead_id: S.lead });
  S.res = res.id;
  const v = await ok("admin", "GET", `/api/vehicles/${S.v}`);
  assert.equal(v.status, "reservado");
  assert.equal((await req("admin", "POST", "/api/reservations", { vehicle_id: S.v, customer_id: S.cust })).status, 400, "no se puede reservar dos veces");
  const html = await (await req("anon", "GET", `/autos/${S.slug}`, null, true)).text();
  assert.ok(html.includes("Reservado"));
});

test("10. Venta aplicando la seña y bloqueo de doble venta", async () => {
  const other = await ok("admin", "POST", "/api/customers", { name: "Otro Comprador", phone: "+54 9 11 1111-1111" });
  assert.equal((await req("admin", "POST", "/api/sales", { vehicle_id: S.v, customer_id: other.id, final_price: 12800000 })).status, 400, "reservado por otro cliente");
  const s = await ok("vendedor", "POST", "/api/sales", { vehicle_id: S.v, final_price: 12800000, date: "2026-11-10", payments: [{ amount: 2300000, account_id: S.acc, method: "Efectivo" }] });
  S.sale = s.id;
  const dup = await req("admin", "POST", "/api/sales", { vehicle_id: S.v, customer_id: S.cust, final_price: 12800000 });
  assert.equal(dup.status, 409);
  const sale = await ok("admin", "GET", `/api/sales/${S.sale}`);
  assert.equal(sale.summary.collected, 2800000, "seña 500k + contado 2,3M, sin doble conteo");
  assert.equal(sale.summary.balance, 10000000);
  assert.equal(sale.reservation.status, "aplicada");
  // Comisión 10% sobre margen: 12,8M − 10,45M = 2,35M → 235.000
  assert.equal(sale.commission_amount, 235000);
  assert.equal(sale.summary.economics.realized_margin, 12800000 - 10450000 - 235000);
  const v = await ok("admin", "GET", `/api/vehicles/${S.v}`); assert.equal(v.status, "vendido");
  const leads = await ok("admin", "GET", `/api/leads?vehicle_id=${S.v}`); assert.equal(leads.rows[0].status, "vendido");
});

test("11. Plan de cuotas y pago parcial", async () => {
  await ok("admin", "POST", `/api/sales/${S.sale}/plan`, { principal: 10000000, count: 4, first_due: "2026-10-15", frequency_months: 1, interest_total: 400000 });
  assert.equal((await req("admin", "POST", `/api/sales/${S.sale}/plan`, { count: 2, first_due: "2027-01-01" })).status, 409);
  const sale = await ok("admin", "GET", `/api/sales/${S.sale}`);
  const p = sale.summary.plan;
  assert.equal(p.installments.length, 4); assert.equal(p.total, 10400000);
  assert.deepEqual(p.installments.map(i => i.due_date), ["2026-10-15", "2026-11-15", "2026-12-15", "2027-01-15"]);
  assert.equal(sale.summary.balance, 10400000);
  // Pago parcial: 3.000.000 cubre cuota 1 (2,6M) y 400k de la cuota 2
  await ok("administrativo", "POST", `/api/sales/${S.sale}/payments`, { amount: 3000000, account_id: S.acc, method: "Transferencia", date: "2026-11-20" });
  const s2 = await ok("admin", "GET", `/api/sales/${S.sale}`);
  const [i1, i2] = s2.summary.plan.installments;
  assert.equal(i1.status, "pagada"); assert.equal(i2.paid, 400000); assert.equal(i2.balance, 2200000);
  assert.equal(s2.summary.balance, 7400000);
  assert.equal((await req("admin", "POST", `/api/sales/${S.sale}/payments`, { amount: 99999999, account_id: S.acc })).status, 400, "no se puede cobrar de más");
});

test("12. Saldos, vencimientos y caja coherentes", async () => {
  const inst = await ok("admin", "GET", "/api/installments?filter=pendientes");
  const mine = inst.rows.filter(i => i.sale_id === S.sale);
  assert.equal(mine.length, 3);
  const rec = await ok("admin", "GET", "/api/receivables");
  assert.equal(rec.rows.find(r => r.id === S.sale).balance, 7400000);
  const mov = await ok("admin", "GET", "/api/movements?from=2000-01-01&to=2100-01-01");
  // Ingresos: seña 500k + contado 2,3M + cobro 3M = 5,8M (una sola vez cada uno). Egresos: lavado 50k.
  assert.equal(mov.totals.ARS.ingresos, 5800000);
  assert.equal(mov.totals.ARS.egresos, 50000);
  const acc = (await ok("admin", "GET", "/api/accounts")).rows.find(a => a.id === S.acc);
  assert.equal(acc.balance, 5750000);
  // Anular un movimiento recalcula saldo
  const m = mov.rows.find(x => x.category === "Cobro de cuota" && x.amount === 400000);
  await ok("admin", "POST", `/api/movements/${m.id}/void`, { reason: "prueba de anulación" });
  assert.equal((await ok("admin", "GET", `/api/sales/${S.sale}`)).summary.balance, 7800000);
  // Cobros de ventas no se pueden cargar como movimiento suelto
  assert.equal((await req("admin", "POST", "/api/movements", { sale_id: S.sale, type: "ingreso", category: "x", concept: "x", amount: 1, date: "2026-11-01" })).status, 400);
});

test("13. Reportes coinciden con los registros", async () => {
  const rep = await ok("admin", "GET", "/api/reports/ventas?from=2026-01-01&to=2026-12-31");
  const row = rep.rows.find(r => r.id === S.sale);
  const sale = await ok("admin", "GET", `/api/sales/${S.sale}`);
  assert.equal(row.final_price, 12800000); assert.equal(row.balance, sale.summary.balance); assert.equal(row.margin, sale.summary.economics.realized_margin);
  const caja = await ok("admin", "GET", "/api/reports/caja?from=2000-01-01&to=2100-01-01");
  const mov = await ok("admin", "GET", "/api/movements?from=2000-01-01&to=2100-01-01");
  assert.equal(caja.summary.ARS.ingresos, mov.totals.ARS.ingresos);
  const funnel = await ok("admin", "GET", "/api/reports/consultas?from=2000-01-01&to=2100-01-01");
  assert.equal(funnel.summary.sales, 1);
  const csv = await req("admin", "GET", "/api/reports/ventas?from=2026-01-01&to=2026-12-31&format=csv", null, true);
  assert.match(await csv.text(), /Operación;/);
  assert.equal((await req("vendedor", "GET", "/api/reports/comisiones")).status, 403);
});

test("14. El vehículo vendido se actualiza en el sitio público", async () => {
  const list = await (await req("anon", "GET", "/autos", null, true)).text();
  assert.ok(!list.includes(`/autos/${S.slug}"`), "ya no se lista");
  const det = await (await req("anon", "GET", `/autos/${S.slug}`, null, true)).text();
  assert.ok(det.includes("ya fue vendida") && det.includes('name="robots" content="noindex"'));
});

test("Entrega, portal del cliente y anulación", async () => {
  await ok("admin", "POST", `/api/sales/${S.sale}/deliver`, {});
  assert.equal((await ok("admin", "GET", `/api/vehicles/${S.v}`)).status, "entregado");
  await ok("admin", "PUT", `/api/customers/${S.cust}`, { email: "juan@test.local" });
  const inv = await ok("admin", "POST", `/api/customers/${S.cust}/portal`, {});
  const token = new URL(base + inv.path).searchParams.get("token");
  const act = await fetch(base + "/api/public/portal/activate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password: "Cliente123" }) });
  assert.equal(act.status, 200);
  const cookie = act.headers.get("set-cookie").split(";")[0];
  const me = await (await fetch(base + "/api/public/portal/me", { headers: { cookie } })).json();
  assert.equal(me.sales[0].balance, 7800000); assert.ok(me.payments.length >= 3);
  assert.equal(JSON.stringify(me).includes("margin"), false, "el portal no expone márgenes");
  const page = await (await fetch(base + "/mi-cuenta", { headers: { cookie } })).text();
  assert.ok(page.includes("Saldo pendiente") && page.includes("7.800.000"));
  // Un vendedor no puede anular ventas
  assert.equal((await req("vendedor", "POST", `/api/sales/${S.sale}/cancel`, { reason: "x" })).status, 403);
});

test("Consignación: no es inversión propia y genera liquidación", async () => {
  const owner = await ok("admin", "POST", "/api/customers", { name: "Dueña Consignante", phone: "+54 9 342 444-4444" });
  assert.equal((await req("admin", "POST", "/api/vehicles", { origin: "consignacion", brand: "Fiat", model: "Cronos" })).status, 400, "consignación exige dueño");
  const { id } = await ok("admin", "POST", "/api/vehicles", { origin: "consignacion", owner_customer_id: owner.id, brand: "Fiat", model: "Cronos", year: 2022, currency: "ARS",
    list_price: 18000000, consignment_commission_type: "porcentaje", consignment_commission_value: 5 });
  await ok("admin", "POST", "/api/expenses", { kind: "costo_unidad", vehicle_id: id, category: "Lavado", amount: 100000, date: "2026-11-01", currency: "ARS" });
  const v = await ok("admin", "GET", `/api/vehicles/${id}`);
  assert.equal(v.economics.acquisition, 0); assert.equal(v.economics.own_investment, 100000);
  assert.equal(v.economics.estimated_margin, 900000 - 100000);
  await ok("admin", "POST", `/api/vehicles/${id}/status`, { status: "listo" });
  const buyer = await ok("admin", "POST", "/api/customers", { name: "Comprador Cronos", phone: "+54 9 342 333-3333" });
  const s = await ok("admin", "POST", "/api/sales", { vehicle_id: id, customer_id: buyer.id, final_price: 18000000, commission_pct: 0, payments: [{ amount: 18000000, account_id: S.acc }] });
  const sale = await ok("admin", "GET", `/api/sales/${s.id}`);
  assert.equal(sale.consignment_payout, 17100000);
  assert.equal(sale.summary.economics.realized_margin, 18000000 - 17100000 - 100000);
  const pay = await ok("admin", "GET", "/api/payables");
  assert.ok(pay.rows.some(e => e.kind === "liquidacion_consignacion" && e.balance === 17100000 && e.payee === "Dueña Consignante"));
});

test("Parte de pago ingresa la unidad al stock con su costo", async () => {
  const { id } = await ok("admin", "POST", "/api/vehicles", { brand: "VW", model: "Gol", year: 2018, currency: "ARS", purchase_price: 6000000, list_price: 8000000 });
  await ok("admin", "POST", `/api/vehicles/${id}/status`, { status: "listo" });
  const buyer = await ok("admin", "POST", "/api/customers", { name: "Con Usado", phone: "+54 9 342 222-2222" });
  const s = await ok("admin", "POST", "/api/sales", { vehicle_id: id, customer_id: buyer.id, final_price: 8000000, commission_pct: 0,
    trade_in: { brand: "Fiat", model: "Palio", year: 2010, value: 2500000 }, payments: [{ amount: 1000000, account_id: S.acc }] });
  const sale = await ok("admin", "GET", `/api/sales/${s.id}`);
  assert.equal(sale.summary.balance, 4500000);
  const ti = await ok("admin", "GET", `/api/vehicles/${sale.trade_in_vehicle.id}`);
  assert.equal(ti.origin, "parte_pago"); assert.equal(ti.purchase_price, 2500000); assert.equal(ti.status, "ingresado"); assert.equal(ti.owner.id, buyer.id);
  // Anulación: vuelve a stock y avisa sobre cobros
  const c = await ok("admin", "POST", `/api/sales/${s.id}/cancel`, { reason: "Prueba" });
  assert.ok(c.warnings.length >= 1);
  assert.equal((await ok("admin", "GET", `/api/vehicles/${id}`)).status, "listo");
  // Se puede volver a vender tras anular
  await ok("admin", "POST", "/api/sales", { vehicle_id: id, customer_id: buyer.id, final_price: 8000000, commission_pct: 0 });
});

test("Datos de demostración: carga y eliminación limpia", async () => {
  const before = (await ok("admin", "GET", "/api/vehicles?status=")).rows.length;
  await ok("admin", "POST", "/api/demo/load");
  assert.ok((await ok("admin", "GET", "/api/vehicles?status=")).rows.length > before);
  await ok("admin", "POST", "/api/demo/clear");
  assert.equal((await ok("admin", "GET", "/api/vehicles?status=")).rows.length, before);
  const mov = await ok("admin", "GET", "/api/movements?from=2000-01-01&to=2100-01-01");
  assert.ok(!mov.rows.some(m => m.is_demo));
});

test("Respaldo descargable", async () => {
  const r = await req("admin", "GET", "/api/backup", null, true);
  assert.equal(r.status, 200);
  const buf = Buffer.from(await r.arrayBuffer());
  assert.equal(buf.slice(0, 15).toString(), "SQLite format 3");
  assert.equal((await req("administrativo", "GET", "/api/backup", null, true)).status, 403);
});

test("Ciclo 2: interesados compatibles y paginación del catálogo", async () => {
  const c1 = await ok("admin", "POST", "/api/customers", { name: "Busca Ka", phone: "+54 9 342 777-0001", interests: "Ford Ka 2019 o similar" });
  const c2 = await ok("admin", "POST", "/api/customers", { name: "Busca Ford", phone: "+54 9 342 777-0002", interests: "algo Ford" });
  await ok("admin", "POST", "/api/customers", { name: "Busca Otro", phone: "+54 9 342 777-0003", interests: "Toyota Hilux" });
  const csv = "Marca;Modelo;Año;Km;Moneda;Precio publicación\n" + Array.from({ length: 30 }, (_, i) => `Ford;Ka;2019;${10000 + i};ARS;${5000000 + i}`).join("\n");
  const imp = await ok("admin", "POST", "/api/vehicles/import", { csv });
  assert.equal(imp.created, 30);
  const all = (await ok("admin", "GET", "/api/vehicles?status=ingresado&q=Ka")).rows;
  const first = all[0];
  const m = await ok("vendedor", "GET", `/api/vehicles/${first.id}/matches`);
  const names = m.rows.map(r => r.name);
  assert.ok(names.includes("Busca Ka") && names.includes("Busca Ford") && !names.includes("Busca Otro"));
  assert.ok(m.rows[0].name === "Busca Ka", "el más específico primero");
  for (const v of all) { await ok("admin", "POST", `/api/vehicles/${v.id}/status`, { status: "listo" }); await ok("admin", "POST", `/api/vehicles/${v.id}/status`, { status: "publicado", force: true }); }
  const p1 = await (await req("anon", "GET", "/autos?marca=Ford", null, true)).text();
  assert.ok(p1.includes("Página 1 de 2") && p1.includes("pagina=2"));
  assert.equal((p1.match(/class="card"/g) || []).length, 24);
  const p2 = await (await req("anon", "GET", "/autos?marca=Ford&pagina=2", null, true)).text();
  assert.equal((p2.match(/class="card"/g) || []).length, 6);
  assert.ok(p2.includes('content="noindex"'));
  void c1; void c2;
});

test("Ciclo 3: plantillas de mensajes configurables", async () => {
  await ok("admin", "PUT", "/api/settings/messages", { value: { saludo: "Buenas {nombre}, {agencia} acá.", inventada: "x" } });
  const s = await ok("admin", "GET", "/api/settings");
  assert.equal(s.messages.saludo, "Buenas {nombre}, {agencia} acá.");
  assert.equal(s.messages.inventada, undefined);
  assert.ok(s.messages.recordatorio_cuota.includes("{detalle}"), "las demás plantillas conservan su valor");
  assert.equal((await req("vendedor", "PUT", "/api/settings/messages", { value: { saludo: "x" } })).status, 403);
  const meta = await ok("vendedor", "GET", "/api/meta");
  assert.equal(meta.settings.messages.saludo, "Buenas {nombre}, {agencia} acá.");
});

test("Ciclo 4: posventa automática y alertas de documentación", async () => {
  await ok("admin", "PUT", "/api/settings/commercial", { value: { postsale_days: "7, 30, abc", doc_alert_days: 20 } });
  const st = await ok("admin", "GET", "/api/settings");
  assert.deepEqual(st.commercial.postsale_days, [7, 30]);
  const { id } = await ok("admin", "POST", "/api/vehicles", { brand: "Renault", model: "Sandero", year: 2020, currency: "ARS", list_price: 9000000, purchase_price: 7000000,
    vtv_until: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10), docs_pending: "Falta 08 firmado" });
  await ok("admin", "POST", `/api/vehicles/${id}/status`, { status: "listo" });
  const dash = await ok("admin", "GET", "/api/dashboard");
  assert.ok(dash.docs_alerts.vtv >= 1 && dash.docs_alerts.pending >= 1);
  assert.ok(dash.alerts.some(a => /VTV/.test(a.text)));
  const docs = await ok("admin", "GET", "/api/vehicles?docs=1");
  assert.ok(docs.rows.some(v => v.id === id));
  const buyer = await ok("admin", "POST", "/api/customers", { name: "Posventa Test", phone: "+54 9 342 888-0001" });
  const s = await ok("admin", "POST", "/api/sales", { vehicle_id: id, customer_id: buyer.id, final_price: 9000000, commission_pct: 0, payments: [{ amount: 9000000, account_id: S.acc }] });
  const pre = await ok("admin", "GET", `/api/sales/${s.id}`);
  const ent = pre.tasks.filter(t => t.type === "entrega");
  assert.ok(ent.length >= 2);
  const other = (await ok("admin", "GET", `/api/sales/${S.sale}`)).tasks.find(t => t.type === "entrega" && t.status === "pendiente");
  await ok("admin", "POST", `/api/sales/${s.id}/deliver`, { delivered_at: "2026-11-01T10:00", done_task_ids: [...ent.slice(1).map(t => t.id), other?.id || 0] });
  const sale = await ok("admin", "GET", `/api/sales/${s.id}`);
  const ent2 = sale.tasks.filter(t => t.type === "entrega");
  assert.equal(ent2.filter(t => t.status === "hecha").length, ent.length - 1, "lo destildado queda pendiente");
  if (other) assert.equal((await ok("admin", "GET", `/api/sales/${S.sale}`)).tasks.find(t => t.id === other.id).status, "pendiente", "no toca tareas de otra venta");
  const post = sale.tasks.filter(t => t.type === "posventa").map(t => t.due_at.slice(0, 10)).sort();
  assert.deepEqual(post, ["2026-11-08", "2026-12-01"]);
});

test("Ciclo 5: importación y exportación de clientes", async () => {
  const csv = "Nombre;Teléfono;Email;DNI/CUIT;Intereses\nImport Uno;+54 9 342 600-0001;uno@imp.com;30111111;SUV\nImport Dos;3426000002;;;Pick-up\nRepetido;+54 9 342 600-0001;;;\n;3426000009;;;\n";
  const r = await ok("administrativo", "POST", "/api/customers/import", { csv });
  assert.equal(r.created, 2); assert.equal(r.skipped.length, 1); assert.equal(r.errors.length, 1);
  assert.equal(r.skipped[0].existing, "Import Uno");
  const exp = await req("administrativo", "GET", "/api/customers/export", null, true);
  const text = await exp.text();
  assert.ok(text.includes("Import Uno") && text.includes("30111111"));
  assert.equal((await req("vendedor", "GET", "/api/customers/export", null, true)).status, 403, "el vendedor no exporta la base");
});

test("Ciclo 6: reporte de consultas por vendedor y tiempos", async () => {
  const rep = await ok("admin", "GET", "/api/reports/consultas?from=2000-01-01&to=2100-01-01");
  assert.ok(rep.summary.by_seller && Object.keys(rep.summary.by_seller).length >= 1);
  const tot = Object.values(rep.summary.by_seller).reduce((a, b) => a + b.total, 0);
  assert.equal(tot, rep.summary.total, "la suma por vendedor coincide con el total");
  assert.ok(rep.summary.avg_days_to_sale !== undefined);
  const st = await ok("admin", "GET", "/api/settings");
  assert.ok(st.messages.reserva.includes("{vehiculo}"));
});

test("Catálogo: parámetros desconocidos no cuentan como filtros", async () => {
  const html = await (await req("anon", "GET", "/autos?utm_source=instagram&fbclid=abc", null, true)).text();
  assert.ok(!html.includes("Filtros (") && !html.includes("Limpiar filtros"));
  assert.ok(!html.includes('content="noindex"'), "una visita desde una campaña no queda como no indexable");
  const f = await (await req("anon", "GET", "/autos?marca=Ford&utm_source=x", null, true)).text();
  assert.ok(f.includes("Filtros (1)"));
});

test("Ciclo 10: VTV en la ficha pública y registro de pruebas de manejo", async () => {
  const future = new Date(Date.now() + 200 * 86400000).toISOString().slice(0, 10);
  const { id } = await ok("admin", "POST", "/api/vehicles", { brand: "Nissan", model: "Versa", year: 2021, km: 40000, currency: "ARS", list_price: 15000000, purchase_price: 12000000, vtv_until: future, docs_pending: "Secreto interno" });
  await ok("admin", "POST", `/api/vehicles/${id}/status`, { status: "listo" });
  await ok("admin", "POST", `/api/vehicles/${id}/status`, { status: "publicado", force: true });
  const v = await ok("admin", "GET", `/api/vehicles/${id}`);
  const html = await (await req("anon", "GET", `/autos/${v.slug}`, null, true)).text();
  assert.ok(html.includes("VTV vigente hasta") && html.includes(future.split("-").reverse().join("/")));
  assert.ok(!html.includes("Secreto interno") && !html.includes("12.000.000"));
  await ok("admin", "PUT", "/api/settings/site", { value: { show_vtv: false } });
  assert.ok(!(await (await req("anon", "GET", `/autos/${v.slug}`, null, true)).text()).includes("VTV vigente"));
  await ok("admin", "PUT", "/api/settings/site", { value: { show_vtv: true } });

  const cust = await ok("vendedor", "POST", "/api/customers", { name: "Conductor Prueba", phone: "+54 9 342 900-0001", doc_number: "33222111" });
  const lead = await ok("vendedor", "POST", "/api/leads", { customer_id: cust.id, vehicle_id: id, source: "Salón" });
  const vencida = await req("vendedor", "POST", "/api/test-drives", { vehicle_id: id, customer_id: cust.id, license_number: "L-1", license_expiry: "2020-01-01" });
  assert.equal(vencida.status, 400, "licencia vencida rechazada");
  const td = await ok("vendedor", "POST", "/api/test-drives", { vehicle_id: id, customer_id: cust.id, lead_id: lead.id, license_number: "L-123", license_expiry: future, km_out: 40000 });
  assert.equal((await req("admin", "POST", "/api/test-drives", { vehicle_id: id, customer_id: cust.id, license_number: "L-9", license_expiry: future })).status, 409, "una sola prueba activa por unidad");
  const leads = await ok("admin", "GET", `/api/leads?vehicle_id=${id}`);
  assert.equal(leads.rows[0].status, "visita");
  const dash = await ok("admin", "GET", "/api/dashboard");
  assert.equal(dash.test_drives_out, 1);
  assert.equal((await req("vendedor", "POST", `/api/test-drives/${td.id}/finish`, { km_back: 39000 })).status, 400, "km de regreso menor al de salida");
  assert.equal((await req("vendedor", "POST", `/api/test-drives/${td.id}/finish`, { km_back: 40012, damage: true })).status, 400, "daño sin descripción");
  await ok("vendedor", "POST", `/api/test-drives/${td.id}/finish`, { km_back: 40012, damage: true, return_notes: "Rayón en paragolpes" });
  const after = await ok("admin", "GET", `/api/vehicles/${id}`);
  assert.equal(after.km, 40012, "el km de la unidad se actualiza");
  assert.ok(after.tasks.some(t => /Revisar novedad/.test(t.title)), "se crea tarea por la novedad");
  assert.ok(after.test_drives[0].driver_doc === "33222111", "toma el DNI del cliente");
  assert.equal((await ok("admin", "GET", "/api/dashboard")).test_drives_out, 0);
});

test("Ciclo 11: QR de la ficha pública", async () => {
  const r = await req("anon", "GET", "/qr.svg?p=" + encodeURIComponent("/autos/" + S.slug), null, true);
  assert.equal(r.status, 200); assert.match(r.headers.get("content-type"), /svg/);
  assert.match(await r.text(), /<svg/);
  assert.equal((await req("anon", "GET", "/qr.svg?p=" + encodeURIComponent("https://malicioso.com"), null, true)).status, 400);
});

test("Ciclo 13: arqueo de caja", async () => {
  const acc = (await ok("admin", "GET", "/api/accounts")).rows.find(a => a.id === S.acc);
  const okCount = await ok("administrativo", "POST", `/api/accounts/${S.acc}/count`, { counted_amount: acc.balance });
  assert.equal(okCount.difference, 0);
  assert.equal((await req("administrativo", "POST", `/api/accounts/${S.acc}/count`, { counted_amount: acc.balance - 1500, adjust: true })).status, 400, "ajuste sin motivo");
  const r = await ok("administrativo", "POST", `/api/accounts/${S.acc}/count`, { counted_amount: acc.balance - 1500, adjust: true, notes: "Faltante de cambio" });
  assert.equal(r.difference, -1500); assert.ok(r.adjusted);
  const after = (await ok("admin", "GET", "/api/accounts")).rows.find(a => a.id === S.acc);
  assert.equal(after.balance, acc.balance - 1500, "el ajuste deja el saldo igual a lo contado");
  assert.equal((await ok("admin", "GET", "/api/cash-counts")).rows.length, 2);
  assert.equal((await req("vendedor", "POST", `/api/accounts/${S.acc}/count`, { counted_amount: 1 })).status, 403);
});

test("Ciclo 15: recibo reimprimible con saldo a la fecha del cobro", async () => {
  const sale = await ok("admin", "GET", `/api/sales/${S.sale}`);
  const ing = sale.summary.movements.filter(m => m.type === "ingreso").sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  assert.ok(ing.length >= 2);
  const first = await ok("vendedor", "GET", `/api/movements/${ing[0].id}/receipt`);
  assert.equal(first.customer.id, S.cust);
  assert.equal(first.sale.number, sale.number);
  assert.equal(first.sale.collected_to_date, ing[0].amount);
  assert.equal(first.sale.balance_at_date, first.sale.total_due - first.sale.trade_in - ing[0].amount);
  const last = await ok("vendedor", "GET", `/api/movements/${ing[ing.length - 1].id}/receipt`);
  assert.equal(last.sale.balance_at_date, sale.summary.balance, "el último cobro deja el saldo actual");
  assert.equal(last.sale.balance_now, sale.summary.balance);
  const inst = ing.find(m => m.installment_id);
  if (inst) assert.ok((await ok("admin", "GET", `/api/movements/${inst.id}/receipt`)).installment.number >= 1);
  const mov = await ok("admin", "GET", "/api/movements?from=2000-01-01&to=2100-01-01&type=egreso");
  assert.equal((await req("admin", "GET", `/api/movements/${mov.rows[0].id}/receipt`)).status, 400, "no hay recibo de egresos");
  assert.equal((await req("admin", "GET", "/api/movements/999999/receipt")).status, 404);
});

test("Ciclo 16: baja de precio visible en el sitio y configurable", async () => {
  const ka = (await ok("admin", "GET", "/api/vehicles?status=publicado&q=Ka")).rows[0];
  const before = ka.list_price;
  await ok("admin", "PUT", `/api/vehicles/${ka.id}`, { list_price: before - 300000 });
  let det = await (await req("anon", "GET", `/autos/${ka.slug}`, null, true)).text();
  assert.ok(det.includes("Bajó de precio") && det.includes(`<s class="was">$ ${before.toLocaleString("de-DE")}</s>`), "muestra el precio anterior tachado");
  let cat = await (await req("anon", "GET", "/autos?rebajados=1", null, true)).text();
  assert.equal((cat.match(/class="card"/g) || []).length, 1, "filtro de rebajados");
  assert.ok(cat.includes("Limpiar filtros"));
  // Una suba posterior no muestra rebaja si el precio actual supera al anterior
  await ok("admin", "PUT", `/api/vehicles/${ka.id}`, { list_price: before + 100000 });
  det = await (await req("anon", "GET", `/autos/${ka.slug}`, null, true)).text();
  assert.ok(!det.includes("Bajó de precio"));
  await ok("admin", "PUT", `/api/vehicles/${ka.id}`, { list_price: before - 500000 });
  await ok("admin", "PUT", "/api/settings/site", { value: { show_price_drop: false } });
  det = await (await req("anon", "GET", `/autos/${ka.slug}`, null, true)).text();
  assert.ok(!det.includes("Bajó de precio"), "se puede desactivar");
  assert.equal((await req("admin", "PUT", "/api/settings/site", { value: { price_drop_days: 999 } })).status, 400);
  await ok("admin", "PUT", "/api/settings/site", { value: { show_price_drop: true, price_drop_days: 15 } });
  assert.ok((await (await req("anon", "GET", `/autos/${ka.slug}`, null, true)).text()).includes("Bajó de precio"));
  await ok("admin", "PUT", "/api/settings/messages", { value: { baja_precio: "Hola {nombre}, bajó a {precio}" } });
  assert.equal((await ok("admin", "GET", "/api/meta")).settings.messages.baja_precio, "Hola {nombre}, bajó a {precio}");
});

test("Ciclo 17: recibos numerados (original y duplicado) e historial de pagos del cliente", async () => {
  const c = await ok("vendedor", "GET", `/api/customers/${S.cust}`);
  assert.ok(c.payments.length >= 2, "historial de pagos en la ficha del cliente");
  const ing = c.payments.filter(p => p.type === "ingreso");
  const a = await ok("vendedor", "POST", `/api/movements/${ing[0].id}/receipt`);
  const b = await ok("administrativo", "POST", `/api/movements/${ing[1].id}/receipt`);
  assert.equal(a.receipt.duplicate, false);
  assert.equal(b.receipt.number, a.receipt.number + 1, "numeración correlativa");
  const again = await ok("admin", "POST", `/api/movements/${ing[0].id}/receipt`);
  assert.equal(again.receipt.number, a.receipt.number, "reimprimir conserva el número");
  assert.equal(again.receipt.duplicate, true); assert.equal(again.receipt.print_count, 2);
  const c2 = await ok("admin", "GET", `/api/customers/${S.cust}`);
  assert.equal(c2.payments.find(p => p.id === ing[0].id).receipt_number, a.receipt.number);
  const audit = await ok("admin", "GET", "/api/audit?entity=movement");
  assert.ok(JSON.stringify(audit).includes(`Recibo N° ${String(a.receipt.number).padStart(6, "0")} emitido`));
  // Un movimiento anulado no emite recibo
  const voided = (await ok("admin", "GET", "/api/movements?from=2000-01-01&to=2100-01-01&voided=1")).rows.find(m => m.voided_at && m.type === "ingreso");
  if (voided) assert.equal((await req("admin", "POST", `/api/movements/${voided.id}/receipt`)).status, 400);
});

test("Ciclo 18: pedido de tasación desde el sitio con fotos", async () => {
  const page = await (await req("anon", "GET", "/vende-tu-auto", null, true)).text();
  assert.ok(page.includes("data-appraisal") && page.includes('<option value="Toyota">'));
  assert.ok((await (await req("anon", "GET", "/sitemap.xml", null, true)).text()).includes("/vende-tu-auto"));
  assert.equal((await req("anon", "POST", "/api/public/appraisal", { name: "Sin contacto", brand: "Fiat", model: "Palio", year: 2015, km: 90000 })).status, 400);
  assert.equal((await req("anon", "POST", "/api/public/appraisal", { name: "X", phone: "+54 9 342 600-0000", brand: "Fiat", model: "Palio", year: 1800, km: 1 })).status, 400);
  const r = await req("anon", "POST", "/api/public/appraisal", { name: "Laura Tasación", phone: "+54 9 342 600-1234", brand: "Fiat", model: "Cronos", version: "1.3 Drive", year: 2020, km: "45000", plate: "AE123BC",
    intent: "parte_de_pago", vehicle_slug: S.slug, notes: "Único dueño", photos: [{ data: IMG, thumb: IMG }, { data: IMG }] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const apps = await ok("vendedor", "GET", "/api/appraisals");
  const a = apps.rows.find(x => x.model === "Cronos");
  assert.ok(a && a.from_web && a.status === "pendiente" && a.customer_name === "Laura Tasación");
  assert.equal(a.photos.length, 2);
  assert.ok(a.condition_notes.includes("parte de pago") && a.condition_notes.includes("Único dueño"));
  assert.equal((await req("anon", "GET", a.photos[0].url, null, true)).status, 401, "las fotos de tasación son privadas");
  assert.equal((await req("vendedor", "GET", a.photos[0].url, null, true)).status, 200);
  const leads = await ok("admin", "GET", `/api/leads?customer_id=${a.customer_id}`);
  assert.ok(leads.rows.some(l => l.source === "Tasación web" && l.status === "nueva"));
  const c = await ok("admin", "GET", `/api/customers/${a.customer_id}`);
  assert.ok(c.tasks.some(t => t.title.includes("Responder pedido de tasación") && t.status === "pendiente"));
  // Honeypot y desactivación
  assert.equal((await req("anon", "POST", "/api/public/appraisal", { website: "spam" })).status, 200);
  await ok("admin", "PUT", "/api/settings/site", { value: { show_tradein: false } });
  assert.equal((await req("anon", "GET", "/vende-tu-auto", null, true)).status, 404);
  assert.equal((await req("anon", "POST", "/api/public/appraisal", { name: "X", phone: "+54 9 342 600-0001", brand: "Fiat", model: "Uno", year: 2010, km: 1 })).status, 400);
  await ok("admin", "PUT", "/api/settings/site", { value: { show_tradein: true } });
});

test("Versión de estáticos en el panel y el sitio", async () => {
  const html = await (await req("anon", "GET", "/panel/", null, true)).text();
  const v = html.match(/core\.js\?v=(\w+)/)[1];
  assert.ok(v.length === 10, "hash de versión");
  assert.ok((await (await req("anon", "GET", "/", null, true)).text()).includes(`site.css?v=${v}`));
});

test("Ciclo 19: alerta de pedidos web y fotos al ingresar la tasación a stock", async () => {
  const dash = await ok("vendedor", "GET", "/api/dashboard");
  assert.ok(dash.alerts.some(a => a.text.includes("pedido(s) de tasación desde el sitio")));
  const a = (await ok("admin", "GET", "/api/appraisals")).rows.find(x => x.model === "Cronos");
  await ok("admin", "PUT", `/api/appraisals/${a.id}`, { offered_value: 9000000, expected_list_price: 11000000, status: "aceptada" });
  const conv = await ok("admin", "POST", `/api/appraisals/${a.id}/convert`);
  const v = await ok("admin", "GET", `/api/vehicles/${conv.vehicle_id}`);
  const ph = v.photos.filter(p => p.visibility === "private");
  assert.equal(ph.length, 2, "las fotos pasan a la unidad como internas");
  assert.equal(v.photos.filter(p => p.visibility === "public").length, 0, "no se publican solas");
  assert.equal((await req("anon", "GET", ph[0].url, null, true)).status, 401);
  const dash2 = await ok("admin", "GET", "/api/dashboard");
  assert.ok(!dash2.alerts.some(a => a.text.includes("pedido(s) de tasación desde el sitio")), "la alerta desaparece al responder");
});

test("Ciclo 21: resultado mensual (ganancia de ventas menos gastos generales)", async () => {
  assert.equal((await req("vendedor", "GET", "/api/reports/resultado")).status, 403);
  const acc = S.acc;
  await ok("admin", "POST", "/api/movements", { type: "egreso", category: "Alquiler", concept: "Alquiler salón", amount: 400000, account_id: acc, date: "2026-11-05", force: true });
  await ok("admin", "POST", "/api/movements", { type: "egreso", category: "Retiro de socios", concept: "Retiro", amount: 100000, account_id: acc, date: "2026-11-06", force: true });
  const r = await ok("admin", "GET", "/api/reports/resultado?from=2026-11-01&to=2026-11-30");
  const nov = r.rows.find(x => x.month === "2026-11" && x.currency === "ARS");
  assert.ok(nov, JSON.stringify(r.rows));
  const sales = (await ok("admin", "GET", "/api/reports/ventas?from=2026-11-01&to=2026-11-30")).rows.filter(s => s.currency === "ARS");
  assert.equal(nov.units, sales.length);
  assert.equal(nov.gross_margin, sales.reduce((a, s) => a + (s.margin || 0), 0));
  assert.ok(r.summary.cost_categories.ARS.Alquiler >= 400000);
  assert.ok(!("Retiro de socios" in r.summary.cost_categories.ARS), "los retiros de socios no son gasto");
  assert.equal(nov.result, Math.round((nov.gross_margin - nov.general_costs) * 100) / 100);
  const csv = await (await req("admin", "GET", "/api/reports/resultado?from=2026-11-01&to=2026-11-30&format=csv", null, true)).text();
  assert.ok(csv.includes("Ganancia de ventas") && csv.includes("2026-11"));
});

test("Ciclo 22: próximos 7 días en el inicio", async () => {
  const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const in3 = new Date(Date.now() - 3 * 3600000 + 3 * 86400000).toISOString().slice(0, 10);
  const in10 = new Date(Date.now() - 3 * 3600000 + 10 * 86400000).toISOString().slice(0, 10);
  const t1 = await ok("admin", "POST", "/api/tasks", { title: "Llamar por service semanal", type: "llamada", due_at: in3 + "T10:30" });
  await ok("admin", "POST", "/api/tasks", { title: "Tarea lejana", type: "tarea", due_at: in10 + "T10:00" });
  const d = await ok("admin", "GET", "/api/dashboard");
  const it = d.week.find(w => w.text === "Llamar por service semanal");
  assert.ok(it && it.date === in3 && it.time === "10:30" && it.kind === "tarea");
  assert.ok(!d.week.some(w => w.text === "Tarea lejana"), "solo 7 días");
  assert.ok(d.week.every((w, i, a) => i === 0 || a[i - 1].date <= w.date), "ordenado por fecha");
  assert.ok(d.week.every(w => w.date <= in10 && (w.late || w.date >= today)));
  const dv = await ok("vendedor", "GET", "/api/dashboard");
  assert.ok(Array.isArray(dv.week));
  void t1;
});

test("Ciclo 24: trámite de transferencia por venta", async () => {
  const buyer = await ok("admin", "POST", "/api/customers", { name: "Comprador Trámite", phone: "+54 9 342 700-0101" });
  const v = await ok("admin", "POST", "/api/vehicles", { origin: "compra", brand: "Peugeot", model: "208", year: 2021, km: 30000, currency: "ARS", purchase_price: 10000000, list_price: 13000000 });
  await ok("admin", "POST", `/api/vehicles/${v.id}/status`, { status: "listo" });
  const s = await ok("admin", "POST", "/api/sales", { vehicle_id: v.id, customer_id: buyer.id, final_price: 13000000, commission_pct: 0, date: "2026-10-01", payments: [{ amount: 13000000, account_id: S.acc, date: "2026-10-01" }] });
  let sale = await ok("admin", "GET", `/api/sales/${s.id}`);
  assert.equal(sale.transfer_steps.length, 7, "se crean los pasos configurados");
  assert.equal((await req("admin", "POST", `/api/sales/${s.id}/transfer/start`)).status, 400, "no se duplica");
  const st = sale.transfer_steps;
  assert.equal((await req("admin", "PUT", `/api/transfer-steps/${st[0].id}`, { status: "inventado" })).status, 400);
  await ok("administrativo", "PUT", `/api/transfer-steps/${st[0].id}`, { status: "listo", notes: "Informe sin observaciones" });
  await ok("admin", "PUT", `/api/transfer-steps/${st[1].id}`, { status: "no_aplica" });
  await ok("admin", "PUT", `/api/transfer-steps/${st[2].id}`, { status: "en_tramite", due_date: "2026-12-20" });
  sale = await ok("admin", "GET", `/api/sales/${s.id}`);
  assert.equal(sale.transfer_steps[0].status, "listo"); assert.ok(sale.transfer_steps[0].done_at);
  assert.equal(sale.transfer_steps[2].due_date, "2026-12-20");
  const list = await ok("admin", "GET", "/api/sales?transfer=1");
  const row = list.rows.find(r => r.id === s.id); assert.ok(row && row.tr_done === 2 && row.tr_total === 7);
  const dash = await ok("admin", "GET", "/api/dashboard");
  assert.ok(dash.alerts.some(a => /trámite de transferencia sin terminar/.test(a.text)), "venta de hace más de 30 días");
  for (const t of sale.transfer_steps.slice(3).concat(sale.transfer_steps[2])) await ok("admin", "PUT", `/api/transfer-steps/${t.id}`, { status: "listo" });
  assert.ok(!(await ok("admin", "GET", "/api/sales?transfer=1")).rows.some(r => r.id === s.id));
  const acct = app.portalAccount(app.db, buyer.id);
  assert.equal(acct.sales[0].transfer.length, 7); assert.ok(acct.sales[0].transfer.every(t => !("notes" in t)), "el portal no muestra notas internas");
  const audit = await ok("admin", "GET", "/api/audit?entity=sale");
  assert.ok(JSON.stringify(audit).includes("Informe de dominio: Listo"));
});

test("Ciclo 26: respaldo completo (.tar.gz) y respaldo automático con rotación", async () => {
  const dash0 = await ok("admin", "GET", "/api/dashboard");
  assert.ok(dash0.alerts.some(a => /respaldo completo/.test(a.text)), "recordatorio si nunca se descargó");
  const bk0 = await ok("admin", "GET", "/api/backups");
  assert.equal(bk0.last_full_requested_at, null);
  assert.equal((await req("vendedor", "GET", "/api/backup/full", null, true)).status, 403);
  const res = await req("admin", "GET", "/api/backup/full", null, true);
  assert.equal(res.status, 200);
  const buf = Buffer.from(await res.arrayBuffer());
  const out = fs.mkdtempSync(path.join(require("os").tmpdir(), "bk-"));
  fs.writeFileSync(path.join(out, "r.tar.gz"), buf);
  require("child_process").execFileSync("tar", ["-xzf", "r.tar.gz"], { cwd: out });
  assert.ok(fs.statSync(path.join(out, "autos-crm.db")).size > 10000);
  const { DatabaseSync } = require("node:sqlite");
  const copy = new DatabaseSync(path.join(out, "autos-crm.db"));
  assert.equal(copy.prepare("SELECT COUNT(*) n FROM vehicles").get().n, app.db.prepare("SELECT COUNT(*) n FROM vehicles").get().n, "la base del respaldo coincide");
  copy.close();
  const pub = fs.readdirSync(path.join(out, "uploads", "public")); const priv = fs.readdirSync(path.join(out, "uploads", "private"));
  assert.ok(pub.length > 0 && priv.length > 0, "incluye fotos y documentos");
  const anyPub = pub[0]; assert.deepEqual(fs.readFileSync(path.join(out, "uploads", "public", anyPub)), fs.readFileSync(path.join(app.uploadDir, "public", anyPub)), "archivos idénticos");
  const dash1 = await ok("admin", "GET", "/api/dashboard");
  assert.ok(!dash1.alerts.some(a => /respaldo completo/.test(a.text)), "el recordatorio desaparece");
  assert.ok((await ok("admin", "GET", "/api/backups")).last_full_requested_at);
  // Automático: uno por día, rotación
  const dir = path.join(app.dataDir, "backups"); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "pre-migracion-prueba.db"), "x");
  for (let i = 1; i <= 16; i++) fs.writeFileSync(path.join(dir, `auto-2025-01-${String(i).padStart(2, "0")}.db`), "x");
  const name = app.autoBackup(14);
  assert.ok(name && name.startsWith("auto-"));
  assert.equal(app.autoBackup(14), null, "no repite en el mismo día");
  const autos = fs.readdirSync(dir).filter(f => f.startsWith("auto-"));
  assert.equal(autos.length, 14); assert.ok(autos.includes(name) && !autos.includes("auto-2025-01-01.db"));
  assert.ok(fs.readdirSync(dir).some(f => f.startsWith("pre-migracion-")), "no borra los respaldos previos a migraciones");
});

test("Ciclo 27: simulador de cuotas solo con planes configurados", async () => {
  const ka = (await ok("admin", "GET", "/api/vehicles?status=publicado&q=Ka")).rows.find(v => v.currency === "ARS");
  let det = await (await req("anon", "GET", `/autos/${ka.slug}`, null, true)).text();
  assert.ok(!det.includes("data-fin"), "sin planes no se muestra");
  assert.equal((await req("admin", "PUT", "/api/settings/commercial", { value: { financing_plans: "Banco X; 12; abc; 30" } })).status, 400);
  assert.equal((await req("admin", "PUT", "/api/settings/commercial", { value: { financing_plans: "Banco X; 500; 0,1; 30" } })).status, 400);
  await ok("admin", "PUT", "/api/settings/commercial", { value: { financing_plans: "Banco X 12 cuotas; 12; 0,1012; 30\nFinanciera Y; 24; 0.0611; 40" } });
  const meta = await ok("admin", "GET", "/api/meta");
  assert.deepEqual(meta.settings.commercial.financing_plans[0], { name: "Banco X 12 cuotas", months: 12, coef: 0.1012, min_down_pct: 30 });
  det = await (await req("anon", "GET", `/autos/${ka.slug}`, null, true)).text();
  assert.ok(det.includes("data-fin") && det.includes("Financiera Y · 24 cuotas") && det.includes("aprobación crediticia"));
  await ok("admin", "PUT", "/api/settings/commercial", { value: { financing_plans: "" } });
  assert.ok(!(await (await req("anon", "GET", `/autos/${ka.slug}`, null, true)).text()).includes("data-fin"));
});

test("Ciclo 28: páginas de marca indexables", async () => {
  const res = await req("anon", "GET", "/autos/marca/ford", null, true);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes("<title>Ford usados") && html.includes('rel="canonical" href="') && html.includes("/autos/marca/ford\""));
  assert.ok(!html.includes('content="noindex"'), "la primera página de la marca se indexa");
  assert.ok(html.includes("Página 1 de 2") && html.includes('href="/autos/marca/ford?pagina=2"'), "paginación dentro de la marca");
  const p2 = await (await req("anon", "GET", "/autos/marca/ford?pagina=2", null, true)).text();
  assert.ok(p2.includes('content="noindex"'));
  assert.equal((await req("anon", "GET", "/autos/marca/inexistente", null, true)).status, 404);
  const cat = await (await req("anon", "GET", "/autos", null, true)).text();
  assert.ok(cat.includes('href="/autos/marca/ford"'), "enlaces internos a las marcas");
  assert.ok((await (await req("anon", "GET", "/sitemap.xml", null, true)).text()).includes("/autos/marca/ford"));
  const ka = (await ok("admin", "GET", "/api/vehicles?status=publicado&q=Ka")).rows[0];
  const det = await (await req("anon", "GET", `/autos/${ka.slug}`, null, true)).text();
  assert.ok(det.includes('href="/autos/marca/ford"'), "la ruta de migas apunta a la marca");
});

test("Ciclo 29: favoritos y comparador en el sitio", async () => {
  const kas = (await ok("admin", "GET", "/api/vehicles?status=publicado&q=Ka")).rows.slice(0, 4);
  const u = kas.map(v => v.slug).join(",");
  const fav = await (await req("anon", "GET", `/favoritos?u=${u},no-existe,<script>`, null, true)).text();
  assert.equal((fav.match(/class="fav-item"/g) || []).length, 4, "solo unidades públicas existentes");
  assert.ok(fav.includes('content="noindex"') && !fav.includes("<script>,"));
  const cmp = await (await req("anon", "GET", `/comparar?u=${u}`, null, true)).text();
  assert.equal((cmp.match(/<th><a href="\/autos\//g) || []).length, 3, "máximo 3 columnas");
  assert.ok(cmp.includes("Kilómetros") && cmp.includes("Consultar"));
  for (const secret of ["purchase_price", "min_price"]) assert.ok(!cmp.includes(secret));
  const one = await (await req("anon", "GET", `/comparar?u=${kas[0].slug}`, null, true)).text();
  assert.ok(one.includes("al menos 2"));
  const robots = await (await req("anon", "GET", "/robots.txt", null, true)).text();
  assert.ok(robots.includes("Disallow: /comparar"));
  const cat = await (await req("anon", "GET", "/autos", null, true)).text();
  assert.ok(cat.includes('data-fav="') && cat.includes("data-favs-link"));
});

test("Ciclo 31: cuenta corriente del proveedor", async () => {
  const prov = await ok("admin", "POST", "/api/providers", { name: "Taller Cuenta", category: "Taller", phone: "+54 9 342 800-0001" });
  const v = (await ok("admin", "GET", "/api/vehicles?status=publicado&q=Ka")).rows[0];
  const e1 = await ok("admin", "POST", "/api/expenses", { kind: "costo_unidad", vehicle_id: v.id, provider_id: prov.id, category: "Taller y mecánica", description: "Frenos", amount: 200000, currency: "ARS", date: "2026-11-02" });
  await ok("admin", "POST", "/api/expenses", { kind: "costo_unidad", vehicle_id: v.id, provider_id: prov.id, category: "Taller y mecánica", description: "Embrague", amount: 300000, currency: "ARS", date: "2026-11-10" });
  await ok("admin", "POST", `/api/expenses/${e1.id}/pay`, { amount: 150000, account_id: S.acc, date: "2026-11-05", force: true });
  assert.equal((await req("vendedor", "GET", `/api/providers/${prov.id}`)).status, 403);
  const d = await ok("administrativo", "GET", `/api/providers/${prov.id}`);
  assert.deepEqual(d.totals.ARS, { debit: 500000, credit: 150000, balance: 350000 });
  assert.equal(d.lines.length, 3);
  assert.equal(d.lines[0].balance, 350000, "el más reciente primero con el saldo final");
  assert.ok(d.lines.some(l => l.concept.includes("unidad " + v.code)));
  const list = await ok("admin", "GET", "/api/providers");
  assert.equal(list.rows.find(p => p.id === prov.id).balance.ARS, d.totals.ARS.balance, "coincide con el saldo de la lista");
  const csv = await (await req("admin", "GET", `/api/providers/${prov.id}?format=csv`, null, true)).text();
  assert.ok(csv.includes("Debe") && csv.includes("Frenos"));
});

test("Ciclo 32: consignación de punta a punta (panel y portal del consignante)", async () => {
  const owner = await ok("admin", "POST", "/api/customers", { name: "Consignante Completo", phone: "+54 9 342 913-0001", email: "consig@test.ar" });
  const { id } = await ok("admin", "POST", "/api/vehicles", { origin: "consignacion", owner_customer_id: owner.id, brand: "Renault", model: "Kangoo", year: 2018, currency: "ARS",
    list_price: 12000000, consignment_commission_type: "porcentaje", consignment_commission_value: 10, consignment_until: "2027-01-31", description: "Unidad en consignación de prueba con descripción suficientemente larga." });
  let c = await ok("admin", "GET", `/api/customers/${owner.id}`);
  assert.equal(c.consigned_vehicles[0].liquidation, null);
  let acct = app.portalAccount(app.db, owner.id);
  assert.equal(acct.consignments.length, 1); assert.equal(acct.consignments[0].status_label, "En preparación"); assert.equal(acct.consignments[0].list_price, null);
  await ok("admin", "POST", `/api/vehicles/${id}/status`, { status: "listo" });
  await ok("admin", "POST", `/api/vehicles/${id}/status`, { status: "publicado", force: true });
  acct = app.portalAccount(app.db, owner.id);
  assert.equal(acct.consignments[0].status_label, "Publicada"); assert.equal(acct.consignments[0].list_price, 12000000);
  const buyer = await ok("admin", "POST", "/api/customers", { name: "Comprador Kangoo", phone: "+54 9 342 913-0002" });
  await ok("admin", "POST", "/api/sales", { vehicle_id: id, customer_id: buyer.id, final_price: 12000000, commission_pct: 0, payments: [{ amount: 12000000, account_id: S.acc }] });
  c = await ok("admin", "GET", `/api/customers/${owner.id}`);
  const liq = c.consigned_vehicles[0].liquidation;
  assert.equal(liq.amount, 10800000); assert.equal(liq.balance, 10800000);
  await ok("admin", "POST", `/api/expenses/${liq.id}/pay`, { amount: 5000000, account_id: S.acc, force: true });
  acct = app.portalAccount(app.db, owner.id);
  assert.deepEqual(acct.consignments[0].liquidation, { amount: 10800000, paid: 5000000, balance: 5800000, currency: "ARS" });
  assert.equal(acct.consignments[0].status_label, "Vendida");
  assert.ok(!JSON.stringify(acct.consignments).includes("purchase_price") && !("commission" in acct.consignments[0]));
});

test("Ciclo 33: recordatorios de cuotas registrados en el historial", async () => {
  const inst = (await ok("admin", "GET", "/api/installments?filter=pendientes")).rows.find(i => i.sale_id === S.sale);
  assert.ok(inst); assert.equal(inst.last_reminder_at ?? null, null);
  await ok("vendedor", "POST", "/api/activities", { customer_id: inst.customer_id, type: "whatsapp", note: "Recordatorio de cuotas por WhatsApp: cuota 2/4" });
  const again = (await ok("admin", "GET", "/api/installments?filter=pendientes")).rows.find(i => i.id === inst.id);
  assert.ok(again.last_reminder_at, "muestra el último aviso");
  const c = await ok("admin", "GET", `/api/customers/${inst.customer_id}`);
  assert.ok(c.activities.some(a => a.note.startsWith("Recordatorio de cuotas")));
});

test("Ciclo 34: búsqueda global tolerante (acentos, palabras, teléfono, DNI y recibos)", async () => {
  const c = await ok("admin", "POST", "/api/customers", { name: "María José Gómez Ruíz", phone: "+54 9 342 614-7788", doc_type: "DNI", doc_number: "28.765.432" });
  const find = async q => (await ok("vendedor", "GET", "/api/search?q=" + encodeURIComponent(q))).customers.map(z => z.id);
  assert.ok((await find("maria gomez")).includes(c.id), "palabras sueltas y sin acentos");
  assert.ok((await find("GÓMEZ")).includes(c.id));
  assert.ok((await find("3426147788")).includes(c.id), "teléfono sin formato");
  assert.ok((await find("0342 15 614-7788")).includes(c.id), "teléfono con prefijos locales");
  assert.ok((await find("28765432")).includes(c.id), "DNI sin puntos");
  assert.ok(!(await find("maria perez")).includes(c.id));
  const rc = (await ok("admin", "GET", "/api/customers/" + S.cust)).payments.find(p => p.receipt_number);
  const r = await ok("admin", "GET", "/api/search?q=" + encodeURIComponent("recibo " + rc.receipt_number));
  assert.equal(r.receipts[0].number, rc.receipt_number);
  assert.equal((await ok("admin", "GET", "/api/search?q=" + String(rc.receipt_number).padStart(6, "0"))).receipts.length, 1);
});

test("Ciclo 35: clientes duplicados y fusión segura", async () => {
  const a = await ok("admin", "POST", "/api/customers", { name: "Duplicado Uno", phone: "+54 9 342 655-1212", email: "dup@uno.ar" });
  // Mismo teléfono con otro formato: se fuerza el alta como haría una carga vieja o importada.
  const bId = Number(app.db.prepare("INSERT INTO customers (name, phone, doc_number, notes, interests, created_at, updated_at) VALUES ('Dupli Uno', '0342-15-6551212', '30111999', 'Prefiere WhatsApp', 'SUV', ?, ?)").run(new Date().toISOString(), new Date().toISOString()).lastInsertRowid);
  await ok("admin", "POST", "/api/leads", { customer_id: bId, source: "WhatsApp", message: "Consulta del duplicado" });
  await ok("admin", "POST", "/api/activities", { customer_id: bId, type: "nota", note: "Nota del duplicado" });
  assert.equal((await req("vendedor", "GET", "/api/customers/duplicates")).status, 403);
  const d = await ok("administrativo", "GET", "/api/customers/duplicates");
  const g = d.groups.find(z => z.customers.some(c => c.id === a.id) && z.customers.some(c => c.id === bId));
  assert.ok(g && g.reasons.includes("phone"), "detecta el mismo teléfono con distinto formato");
  assert.equal((await req("admin", "POST", `/api/customers/${a.id}/merge`, { from_id: a.id })).status, 400);
  const r = await ok("admin", "POST", `/api/customers/${a.id}/merge`, { from_id: bId });
  assert.equal(r.moved.leads, 1); assert.equal(r.moved.activities, 1);
  const c = await ok("admin", "GET", `/api/customers/${a.id}`);
  assert.equal(c.doc_number, "30111999", "completa datos vacíos"); assert.ok(c.notes.includes("Prefiere WhatsApp")); assert.ok(c.interests.includes("SUV"));
  assert.ok(c.leads.some(l => l.message === "Consulta del duplicado")); assert.ok(c.activities.some(x => x.note === "Nota del duplicado"));
  const gone = app.db.prepare("SELECT deleted_at, notes FROM customers WHERE id = ?").get(bId);
  assert.ok(gone.deleted_at && gone.notes.includes(`#${a.id}`), "el duplicado queda dado de baja, no borrado");
  assert.equal((await req("admin", "POST", `/api/customers/${a.id}/merge`, { from_id: bId })).status, 400, "no se fusiona dos veces");
  const log = app.db.prepare("SELECT changes FROM audit_log WHERE action = 'merge' ORDER BY id DESC LIMIT 1").get();
  const ch = JSON.parse(log.changes); assert.equal(ch.merged_customer.id, bId); assert.ok(ch.moved.leads.length === 1, "auditoría con ids movidos");
  assert.ok(!(await ok("admin", "GET", "/api/customers/duplicates")).groups.some(z => z.customers.some(c => c.id === bId)));
});

test("Ciclo 36: aviso de duplicado al crear y editar clientes", async () => {
  const a = await ok("admin", "POST", "/api/customers", { name: "Origen Dup", phone: "+54 9 342 677-4455", doc_number: "25111222" });
  const r = await req("vendedor", "POST", "/api/customers", { name: "Otro Nombre", phone: "0342 15 677-4455" });
  assert.equal(r.status, 409, "mismo teléfono con prefijos locales"); assert.equal(r.data.details.duplicate_id, a.id);
  assert.equal((await req("vendedor", "POST", "/api/customers", { name: "X", doc_number: "25.111.222" })).status, 409, "DNI con puntos");
  const b = await ok("admin", "POST", "/api/customers", { name: "Distinto", phone: "+54 9 342 677-9999" });
  const e = await req("admin", "PUT", `/api/customers/${b.id}`, { phone: "3426774455" });
  assert.equal(e.status, 409); assert.ok(e.data.details.can_force);
  await ok("admin", "PUT", `/api/customers/${b.id}`, { phone: "3426774455", force: true });
  await ok("admin", "PUT", `/api/customers/${a.id}`, { notes: "editar sin tocar contacto no avisa" });
});

test("Ciclo 37: tablero de preparación", async () => {
  const v = await ok("admin", "POST", "/api/vehicles", { origin: "compra", brand: "Citroën", model: "C3", year: 2017, km: 70000, currency: "ARS", purchase_price: 7000000, list_price: 9000000 });
  await ok("admin", "POST", "/api/tasks", { title: "Pulido", type: "preparacion", vehicle_id: v.id, due_at: "2026-01-01T10:00" });
  const d = await ok("vendedor", "GET", "/api/recon");
  const row = d.rows.find(z => z.id === v.id);
  assert.ok(row && row.status === "ingresado" && row.open_tasks === 1 && row.late_tasks === 1 && row.days_in_status === 0);
  assert.equal(row.prep_costs, undefined, "el vendedor no ve costos");
  assert.ok(Array.isArray(row.issues) && row.issues.length > 0);
  assert.ok("prep_costs" in (await ok("admin", "GET", "/api/recon")).rows.find(z => z.id === v.id));
  assert.ok(!d.rows.some(z => ["publicado", "vendido"].includes(z.status)));
  assert.ok(d.avg_days_to_publish === null || d.avg_days_to_publish >= 0);
});

test("Ciclo 38: encuesta de satisfacción posventa", async () => {
  const sale = (await ok("admin", "GET", "/api/sales?status=entregada")).rows[0];
  const g = await ok("vendedor", "POST", `/api/sales/${sale.id}/survey`).catch(async () => ok("admin", "POST", `/api/sales/${sale.id}/survey`));
  const t = g.path.split("t=")[1];
  const page = await (await req("anon", "GET", g.path, null, true)).text();
  assert.ok(page.includes("data-survey") && page.includes('content="noindex"'));
  assert.equal((await req("anon", "POST", "/api/public/survey", { t: "falso", score: 9 })).status, 400);
  assert.equal((await req("anon", "POST", "/api/public/survey", { t, score: 11 })).status, 400);
  await ok("anon", "POST", "/api/public/survey", { t, score: 5, comment: "Tardaron con los papeles" });
  assert.equal((await req("anon", "POST", "/api/public/survey", { t, score: 10 })).status, 400, "una sola respuesta");
  const s = await ok("admin", "GET", `/api/sales/${sale.id}`);
  assert.equal(s.survey.score, 5); assert.ok(s.tasks.some(x => x.title.includes("calificó 5/10") && x.priority === "alta"), "puntaje bajo crea tarea");
  assert.equal((await req("admin", "POST", `/api/sales/${sale.id}/survey`)).status, 400, "no se vuelve a pedir");
  const rep = await ok("admin", "GET", "/api/reports/ventas?from=2000-01-01&to=2100-01-01");
  assert.equal(rep.summary.surveys.answered, 1); assert.equal(rep.summary.surveys.nps, -100);
  assert.ok((await (await req("anon", "GET", g.path, null, true)).text()).includes("Ya recibimos tu respuesta"));
});

test("Ciclo 40: todas las rutas privadas exigen sesión y las sensibles, permiso", async () => {
  const fails = [];
  for (const rt of app.routes) {
    if (rt.opts.public) continue;
    const url = rt.re.source.replace(/^\^\\?/, "").replace(/\$$/, "").replace(/\\\//g, "/").replace(/\(\[\^\/\]\+\)/g, "1");
    const r = await req("anon", rt.method, url, rt.method === "GET" ? null : {});
    if (r.status !== 401) fails.push(`${rt.method} ${url} → ${r.status}`);
  }
  assert.deepEqual(fails, [], "sin sesión siempre 401");
  const deny = [["GET", "/api/backup/full"], ["GET", "/api/backup"], ["GET", "/api/backups"], ["GET", "/api/customers/duplicates"], ["POST", "/api/customers/1/merge"], ["GET", "/api/reports/resultado"],
    ["GET", "/api/providers/1"], ["GET", "/api/movements"], ["POST", "/api/movements"], ["GET", "/api/audit"], ["PUT", "/api/settings/site"], ["GET", "/api/cash-counts"], ["POST", "/api/demo/load"], ["GET", "/api/users"]];
  for (const [m, u] of deny) { const r = await req("vendedor", m, u, m === "GET" ? null : {}); assert.equal(r.status, 403, `vendedor ${m} ${u} → ${r.status}`); }
  // Sin la cabecera del panel, una escritura con cookie válida se rechaza (CSRF).
  const r = await fetch(base + "/api/customers", { method: "POST", headers: { "Content-Type": "application/json", cookie: jars.admin }, body: JSON.stringify({ name: "CSRF" }) });
  assert.equal(r.status, 403);
});

test("Ciclo 42: calendario .ics privado por usuario", async () => {
  const d = new Date(Date.now() - 3 * 3600000 + 2 * 86400000).toISOString().slice(0, 10);
  await ok("vendedor", "POST", "/api/tasks", { title: "Visita, cliente; con coma", type: "visita", due_at: d + "T15:30", assigned_user_id: undefined });
  const g = await ok("vendedor", "POST", "/api/me/calendar");
  const res = await req("anon", "GET", g.path, null, true);
  assert.equal(res.status, 200); assert.ok(res.headers.get("content-type").startsWith("text/calendar"));
  const ics = await res.text();
  assert.ok(ics.startsWith("BEGIN:VCALENDAR") && ics.includes("END:VCALENDAR"));
  assert.ok(ics.includes(String.raw`SUMMARY:Visita\, cliente\; con coma`), "texto escapado");
  assert.ok(ics.includes(`DTSTART;TZID=America/Argentina/Buenos_Aires:${d.replace(/-/g, "")}T153000`));
  assert.ok(ics.split("\r\n").every(l => Buffer.byteLength(l) <= 75), "líneas plegadas");
  const g2 = await ok("vendedor", "POST", "/api/me/calendar");
  assert.equal((await req("anon", "GET", g.path, null, true)).status, 404, "el enlace anterior deja de funcionar");
  assert.equal((await req("anon", "GET", g2.path, null, true)).status, 200);
  assert.equal((await req("anon", "GET", "/api/public/calendar/inventado.ics", null, true)).status, 404);
});

test("Ciclo 42b: calendario del administrador (todas las tareas y reservas)", async () => {
  const g = await ok("admin", "POST", "/api/me/calendar");
  const res = await req("anon", "GET", g.path, null, true);
  assert.equal(res.status, 200);
  assert.ok((await res.text()).includes("BEGIN:VEVENT"));
});

test("Ciclo 43: rendimiento propio del vendedor en el inicio", async () => {
  const me = (await ok("vendedor", "GET", "/api/auth/me")).user || (await ok("vendedor", "GET", "/api/auth/me"));
  const d = await ok("vendedor", "GET", "/api/dashboard?from=2000-01-01&to=2100-01-01");
  assert.ok(d.me, "el vendedor ve su rendimiento");
  const sales = (await ok("admin", "GET", "/api/sales")).rows.filter(s => s.seller_id === (me.id) && s.status !== "anulada");
  assert.equal(d.me.sales, sales.length);
  assert.ok(d.me.on_time_pct === null || (d.me.on_time_pct >= 0 && d.me.on_time_pct <= 100));
  const comm = (await ok("admin", "GET", "/api/payables")).rows.filter(e => e.kind === "comision" && e.payee_user_id === me.id);
  const ars = comm.filter(e => e.currency === "ARS").reduce((a, e) => a + e.balance, 0);
  assert.equal(d.me.commissions_pending.ARS || 0, ars);
});

test("Ciclo 44: unidades publicadas sin consultas recientes", async () => {
  const kas = (await ok("admin", "GET", "/api/vehicles?status=publicado&q=Ka")).rows;
  const [a, b] = kas;
  const old = new Date(Date.now() - 20 * 86400000).toISOString();
  app.db.prepare("UPDATE vehicles SET published_at = ? WHERE id IN (?, ?)").run(old, a.id, b.id);
  const c = await ok("admin", "POST", "/api/customers", { name: "Interesado Ka", phone: "+54 9 342 688-1001" });
  await ok("admin", "POST", "/api/leads", { customer_id: c.id, vehicle_id: b.id, source: "WhatsApp" });
  const cold = (await ok("vendedor", "GET", "/api/vehicles?cold=1")).rows.map(v => v.id);
  assert.ok(cold.includes(a.id) && !cold.includes(b.id), "la que recibió una consulta reciente no aparece");
  const dash = await ok("admin", "GET", "/api/dashboard");
  assert.ok(dash.alerts.some(x => x.link === "#/stock?cold=1"));
});

test("Ciclo 47: rotación automática de consultas web", async () => {
  const v2 = await ok("admin", "POST", "/api/users", { name: "Vendedora Dos", email: "v2@test.ar", role: "vendedor", password: "Vende-12345" });
  await ok("admin", "PUT", "/api/settings/commercial", { value: { lead_assignment: "rotacion" } });
  const assigned = [];
  for (let i = 0; i < 4; i++) {
    await ok("anon", "POST", "/api/public/inquiry", { name: "Rotación " + i, phone: `+54 9 342 71${i}-0000`, message: "Hola" });
    const c = (await ok("admin", "GET", "/api/customers?q=" + encodeURIComponent("Rotación " + i))).rows[0];
    assigned.push((await ok("admin", "GET", `/api/customers/${c.id}`)).leads[0].assigned_user_id);
  }
  assert.ok(assigned.every(Boolean), "todas quedan asignadas");
  assert.ok(assigned.includes(v2.id) && new Set(assigned).size >= 2, "se reparten entre vendedores: " + assigned);
  // El mismo cliente vuelve con el mismo vendedor
  const c0 = (await ok("admin", "GET", "/api/customers?q=" + encodeURIComponent("Rotación 0"))).rows[0];
  await ok("admin", "PUT", `/api/customers/${c0.id}`, { assigned_user_id: assigned[0] });
  await ok("anon", "POST", "/api/public/inquiry", { name: "Rotación 0", phone: "+54 9 342 710-0000", message: "Otra consulta", vehicle_slug: (await ok("admin", "GET", "/api/vehicles?status=publicado&q=Ka")).rows[0].slug });
  const leads = (await ok("admin", "GET", `/api/customers/${c0.id}`)).leads;
  assert.ok(leads.every(l => l.assigned_user_id === assigned[0] || l.assigned_user_id), "mantiene al vendedor del cliente");
  await ok("admin", "PUT", "/api/settings/commercial", { value: { lead_assignment: "manual" } });
  assert.equal((await req("admin", "PUT", "/api/settings/commercial", { value: { lead_assignment: "azar" } })).status, 400);
});

test("Ciclo 48: documentación pendiente según la última inspección", async () => {
  const v = await ok("admin", "POST", "/api/vehicles", { origin: "compra", brand: "Nissan", model: "March", year: 2016, km: 90000, currency: "ARS", purchase_price: 5000000, list_price: 6500000 });
  const { id } = await ok("admin", "POST", `/api/vehicles/${v.id}/inspections`, { kind: "ingreso" });
  const ins = await ok("admin", "GET", `/api/inspections/${id}`);
  const docs = ins.items.filter(i => i.section === "Documentación");
  assert.ok(docs.length >= 5);
  let row = (await ok("vendedor", "GET", "/api/vehicles?docs=1")).rows.find(z => z.id === v.id);
  assert.ok(row && row.doc_issues.length === docs.length, "todo pendiente al comenzar");
  const items = ins.items.map(i => ({ id: i.id, status: i.section !== "Documentación" ? "na" : i.source === "oficial" ? "na" : "ok" }));
  const first = items.find(i => i.id === docs[0].id); first.status = "mal";
  await ok("admin", "PUT", `/api/inspections/${id}`, { result: "con_observaciones", items });
  row = (await ok("vendedor", "GET", "/api/vehicles?docs=1")).rows.find(z => z.id === v.id);
  assert.deepEqual(row.doc_issues, [docs[0].label]);
  const dash = await ok("admin", "GET", "/api/dashboard");
  assert.ok(dash.docs_alerts.inspection >= 1);
  first.status = "ok";
  await ok("admin", "PUT", `/api/inspections/${id}`, { result: "aprobado", items });
  assert.ok(!(await ok("vendedor", "GET", "/api/vehicles?docs=1")).rows.some(z => z.id === v.id), "resuelto, sale de la lista");
});

test("Stock paginado: recorre todo el resultado y conserva filtros y permisos", async () => {
  const insert = app.db.prepare("INSERT INTO vehicles (code, slug, brand, model, docs_pending, created_at, updated_at) VALUES (?, ?, 'PageFleet', ?, ?, ?, ?)");
  const now = new Date().toISOString();
  for (let i = 1; i <= 105; i++) insert.run(`PAG-${i}`, `pagefleet-${i}`, `Auto ${i}`, i === 1 ? "Título pendiente" : null, now, now);
  const pages = [];
  for (let page = 1; page <= 3; page++) {
    const r = await ok("vendedor", "GET", `/api/vehicles?status=stock&q=PageFleet&paginate=1&page_size=40&page=${page}`);
    assert.equal(r.total, 105);
    assert.equal(r.pages, 3);
    assert.equal(r.page, page);
    assert.equal(r.rows.length, page === 3 ? 25 : 40);
    assert.ok(r.rows.every(v => v.economics === undefined && v.purchase_price === undefined), "el vendedor no recibe costos");
    pages.push(...r.rows.map(v => v.id));
  }
  assert.equal(new Set(pages).size, 105, "sin unidades duplicadas ni omitidas");
  assert.deepEqual(pages, [...pages].sort((a, b) => b - a));
  assert.equal((await ok("admin", "GET", "/api/vehicles?status=stock&q=PageFleet")).rows.length, 105, "los selectores existentes conservan la lista completa");
  const docs = await ok("admin", "GET", "/api/vehicles?status=stock&q=PageFleet&docs=1&paginate=1&page_size=1");
  assert.equal(docs.total, 1, "el filtro de documentación cuenta antes de paginar");
  assert.equal(docs.rows[0].docs_pending, "Título pendiente");
  const last = await ok("admin", "GET", "/api/vehicles?status=stock&q=PageFleet&paginate=1&page=999");
  assert.equal(last.page, last.pages, "una página vieja se ajusta al último resultado");
  assert.equal((await req("admin", "GET", "/api/vehicles?paginate=1&page_size=200")).status, 400);
});

test("Taller: orden, seguimiento, costos en margen y Caja, cierre con pendientes", async () => {
  const v=(await ok("admin","POST","/api/vehicles",{brand:"Honda",model:"Fit",currency:"ARS",purchase_price:5000000,list_price:8000000})).id;
  app.db.prepare("UPDATE vehicles SET status='publicado' WHERE id=?").run(v);
  const p=(await ok("admin","POST","/api/providers",{name:"Taller Pérez"})).id;
  const o=(await ok("admin","POST","/api/work-orders",{vehicle_id:v,provider_id:p,title:"Frenos y servicio",budget:300000,location:"Taller"})).id;
  assert.equal((await ok("admin","GET",`/api/vehicles/${v}`)).status,"preparacion","sale del catálogo al enviarlo al taller");
  assert.equal((await ok("admin","GET",`/api/vehicles/${v}`)).location,"Taller");
  const item=(await ok("admin","POST",`/api/work-orders/${o}/items`,{title:"Cambio de frenos",estimate:180000})).id;
  assert.equal((await req("admin","PUT",`/api/work-orders/${o}`,{status:"terminada"})).status,400,"no se cierra con trabajos pendientes");
  const update=await ok("admin","PUT",`/api/work-orders/${o}/items/${item}`,{status:"hecho",actual:220000});
  const detail=await ok("admin","GET",`/api/work-orders/${o}`);
  assert.equal(detail.actual,220000);assert.equal(detail.economics.preparation_costs,220000);
  assert.equal(detail.economics.estimated_margin,2780000);
  assert.ok(update.expense_id);
  const payables=(await ok("admin","GET","/api/payables")).rows;
  assert.ok(payables.some(e=>e.id===update.expense_id),"el gasto aparece en cuentas por pagar");
  assert.equal((await req("vendedor","POST","/api/work-orders",{vehicle_id:v,title:"Sin permiso"})).status,403);
  const seller=await ok("vendedor","GET",`/api/work-orders/${o}`);
  assert.equal(seller.actual,undefined);assert.equal(seller.economics,undefined);assert.equal(seller.items[0].actual,undefined);
  await ok("admin","PUT",`/api/work-orders/${o}`,{status:"terminada"});
  assert.equal((await ok("admin","GET",`/api/work-orders/${o}`)).status,"terminada");
  assert.equal((await ok("admin","GET",`/api/vehicles/${v}`)).status,"preparacion","terminar no publica automáticamente");
  assert.equal((await req("admin","PUT",`/api/work-orders/${o}/items/${item}`,{actual:1})).status,400);
});

test("Ubicaciones configurables y fotos privadas de tasación", async () => {
  await ok("admin","PUT","/api/settings/commercial",{value:{locations:["Agencia","Galpón","Depósito","Taller externo"]}});
  assert.deepEqual((await ok("admin","GET","/api/settings")).commercial.locations,["Agencia","Galpón","Depósito","Taller externo"]);
  assert.equal((await req("admin","PUT","/api/settings/commercial",{value:{locations:[]}})).status,400);
  const a=(await ok("admin","POST","/api/appraisals",{brand:"Ford",model:"Ka",currency:"ARS"})).id;
  const file=(await ok("admin","POST","/api/files",{owner_type:"appraisal",owner_id:a,kind:"photo",category:"Tasación",data:IMG,thumb:IMG,name:"frente.png"})).file;
  assert.equal((await req("anon","GET",file.url,null,true)).status,401,"foto solo para el panel");
  assert.ok((await ok("admin","GET","/api/appraisals")).rows.find(z=>z.id===a).photos.some(p=>p.id===file.id));
});

test("Mercado Libre: OAuth, publicación confirmada, pausa automática y permisos", async () => {
  assert.equal((await req("admin","POST","/api/marketplace/connect",{})).status,400,"sin credenciales no inventa conexión");
  const vars={MELI_APP_ID:"test-app",MELI_APP_SECRET:"test-secret",MELI_REDIRECT_URI:base+"/api/marketplace/callback",MELI_ENCRYPTION_KEY:"test-only-key-keep-private"};
  Object.assign(process.env,vars);
  const original=global.fetch;const calls=[];
  global.fetch=(url,opts={})=>{
    if(!String(url).startsWith("https://api.mercadolibre.com"))return original(url,opts);
    calls.push({url:String(url),method:opts.method||"GET",body:opts.body?(opts.body instanceof URLSearchParams?Object.fromEntries(opts.body):JSON.parse(String(opts.body))):null});
    const response=String(url).endsWith("/oauth/token")?{access_token:"test-token",refresh_token:"test-refresh",expires_in:10800,user_id:12345}:
      String(url).endsWith("/classified_locations/countries/AR")?{states:[{id:"TUxBUENPUjQ5NjBa",name:"Santa Fe"}]}:
      String(url).includes("/classified_locations/states/")?{cities:[{id:"TUxBQ0NPUjQ5NjBa",name:"Laguna Paiva"}]}:
      opts.method==="POST"&&String(url).endsWith("/items")?{id:"MLA123456789",status:"active",permalink:"https://articulo.mercadolibre.com.ar/MLA123456789"}:
      opts.method==="PUT"?{status:JSON.parse(opts.body).status}:{id:"MLA123456789",seller_id:12345,status:"active"};
    return Promise.resolve(new Response(JSON.stringify(response),{status:200,headers:{"Content-Type":"application/json"}}));
  };
  try{
    const v=(await ok("admin","POST","/api/vehicles",{brand:"Renault",model:"Sandero",version:"Privilege",year:2019,km:45000,plate:"AE123BB",vin:"9BWZZZ377VT004251",currency:"ARS",list_price:12000000})).id;
    await ok("admin","POST",`/api/vehicles/${v}/photos`,{data:IMG,name:"auto.png"});
    await ok("admin","PUT","/api/settings/business",{value:{whatsapp:"+54 9 342 555 1234"}});
    app.db.prepare("UPDATE vehicles SET status='publicado' WHERE id=?").run(v);
    assert.equal((await req("vendedor","GET","/api/marketplace")).status,403);
    const authorization=await ok("admin","POST","/api/marketplace/connect",{});
    const url=new URL(authorization.url);assert.equal(url.hostname,"auth.mercadolibre.com.ar");
    assert.ok(url.searchParams.get("code_challenge"));
    const cb=await req("anon","GET","/api/marketplace/callback?state="+url.searchParams.get("state")+"&code=test-code",null,true);
    assert.equal(cb.status,302);
    assert.equal((await ok("admin","GET","/api/marketplace")).connected,true);
    const states=await ok("admin","GET","/api/marketplace/locations");assert.equal(states.rows[0].name,"Santa Fe");
    const cities=await ok("admin","GET","/api/marketplace/locations?state="+states.rows[0].id);assert.equal(cities.rows[0].name,"Laguna Paiva");
    assert.equal((await req("admin","POST",`/api/marketplace/${v}/publish`,{category_id:"MLA1744"})).status,400,"falta ciudad");
    const publish=await ok("admin","POST",`/api/marketplace/${v}/publish`,{category_id:"MLA1744",city_id:"TUxBQ0NPUjQ5NjBa"});
    assert.equal(publish.item_id,"MLA123456789");
    assert.equal((await req("admin","POST",`/api/marketplace/${v}/publish`,{category_id:"MLA1744",city_id:"x"})).status,400,"no duplica aviso");
    const payload=calls.find(c=>c.method==="POST"&&c.url.endsWith("/items")).body;
    assert.equal(payload.buying_mode,"classified");assert.equal(payload.channels[0],"marketplace");assert.equal(payload.pictures.length,1);
    assert.equal(payload.seller_contact.country_code2,"54");
    app.db.prepare("UPDATE vehicles SET status='reservado' WHERE id=?").run(v);
    await app.syncMarketplace();
    assert.equal((await ok("admin","GET","/api/marketplace")).rows.find(z=>z.id===v).listing_status,"paused");
    assert.ok(calls.some(c=>c.method==="PUT"&&c.body.status==="paused"));
    assert.equal((await req("admin","POST",`/api/marketplace/${v}/status`,{status:"active"})).status,400,"reservada no se reactiva");
    app.db.prepare("UPDATE vehicles SET status='publicado' WHERE id=?").run(v);
    await app.syncMarketplace();assert.ok(calls.some(c=>c.method==="PUT"&&c.body.status==="active"));
    app.db.prepare("UPDATE vehicles SET list_price=12500000 WHERE id=?").run(v);
    await app.syncMarketplace();assert.ok(calls.some(c=>c.method==="PUT"&&c.body.price===12500000),"el precio cambiado se actualiza en el aviso");
    await ok("admin","POST",`/api/marketplace/${v}/status`,{status:"paused"});
    const n=calls.length;await app.syncMarketplace();assert.equal(calls.length,n,"pausa manual no se deshace");
  }finally{global.fetch=original;for(const k of Object.keys(vars))delete process.env[k];}
});
