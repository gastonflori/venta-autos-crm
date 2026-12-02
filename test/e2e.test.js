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
  await ok("admin", "POST", `/api/sales/${s.id}/deliver`, { delivered_at: "2026-11-01T10:00" });
  const sale = await ok("admin", "GET", `/api/sales/${s.id}`);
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
