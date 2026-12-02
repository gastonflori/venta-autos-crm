// Medición de rendimiento con datos sintéticos en una base temporal (no toca datos reales).
// Volumen: 2.000 unidades, 5.000 clientes, ~600 ventas con planes de cuotas y ~20.000 movimientos de caja.
// Uso: node scripts/benchmark.js
const http = require("http");
const { createApp } = require("../server.js");
const U = require("../src/util");
process.env.BOOTSTRAP_ADMIN_PASSWORD = "Admin12345!";
const app = createApp({ dataDir: require("fs").mkdtempSync(require("path").join(require("os").tmpdir(), "lake-bench-")), quiet: true });
const db = app.db;
const brands = [["Toyota", "Corolla"], ["Ford", "Ka"], ["Fiat", "Cronos"], ["VW", "Gol"], ["Chevrolet", "Onix"], ["Renault", "Sandero"], ["Peugeot", "208"], ["Toyota", "Hilux"]];
const st = ["publicado", "listo", "preparacion", "publicado", "vendido", "entregado"];
const now = U.nowIso();
const t0 = Date.now();
db.exec("BEGIN");
const acc = db.prepare("INSERT INTO accounts (name, currency, type, created_at) VALUES ('Caja bench', 'ARS', 'caja', ?)").run(now).lastInsertRowid;
const insC = db.prepare("INSERT INTO customers (name, phone, interests, created_at, updated_at) VALUES (?,?,?,?,?)");
for (let i = 1; i <= 5000; i++) insC.run("Cliente " + i, "+54 9 342 " + (1000000 + i), brands[i % 8].join(" "), now, now);
const insV = db.prepare("INSERT INTO vehicles (code,slug,brand,model,year,km,currency,purchase_price,list_price,status,intake_date,description,fuel,transmission,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
const insE = db.prepare("INSERT INTO expenses (kind,vehicle_id,category,date,amount,currency,created_at,updated_at) VALUES ('costo_unidad',?,?,?,?,?,?,?)");
const insL = db.prepare("INSERT INTO leads (customer_id,vehicle_id,source,status,created_at,updated_at) VALUES (?,?,?,?,?,?)");
const insS = db.prepare("INSERT INTO sales (number,vehicle_id,customer_id,date,currency,final_price,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)");
const insP = db.prepare("INSERT INTO installment_plans (sale_id,customer_id,currency,principal,count,first_due,created_at) VALUES (?,?,?,?,?,?,?)");
const insI = db.prepare("INSERT INTO installments (plan_id,number,due_date,amount) VALUES (?,?,?,?)");
const insM = db.prepare("INSERT INTO movements (date,type,category,concept,amount,currency,account_id,customer_id,sale_id,installment_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
let sales = 0, movs = 0;
for (let i = 1; i <= 2000; i++) {
  const [b, m] = brands[i % 8]; const code = "LM-" + String(i).padStart(4, "0"); const status = st[i % 6];
  const id = insV.run(code, code.toLowerCase(), b, m, 2015 + i % 9, 10000 * i % 200000, "ARS", 8e6 + i * 1000, 1e7 + i * 1000, status, U.todayAR(-(i % 300)), "Descripción de prueba de rendimiento con más de cuarenta caracteres.", "Nafta", "Manual", now, now).lastInsertRowid;
  if (i % 3 === 0) insE.run(id, "Taller", U.todayAR(-(i % 200)), 100000, "ARS", now, now);
  if (i % 2 === 0) insL.run(1 + i % 5000, id, "Sitio web", "nueva", now, now);
  if (status === "vendido" || status === "entregado") {
    const cust = 1 + (i * 7) % 5000; const date = U.todayAR(-(i % 360)); const price = 1e7 + i * 1000;
    const sid = insS.run("V-B" + i, id, cust, date, "ARS", price, status === "entregado" ? "entregada" : "confirmada", now, now).lastInsertRowid; sales++;
    insM.run(date, "ingreso", "Cobro de venta", "Anticipo", price * 0.4, "ARS", acc, cust, sid, null, now); movs++;
    const pid = insP.run(sid, cust, "ARS", price * 0.6, 12, date, now).lastInsertRowid;
    for (let n = 1; n <= 12; n++) {
      const due = U.addMonths(date, n - 1); const iid = insI.run(pid, n, due, price * 0.05).lastInsertRowid;
      if (due < U.todayAR()) { insM.run(due, "ingreso", "Cobro de cuota", "Cuota " + n, price * 0.05, "ARS", acc, cust, sid, iid, now); movs++; }
    }
  }
}
while (movs < 20000) { insM.run(U.todayAR(-(movs % 365)), movs % 2 ? "egreso" : "ingreso", movs % 2 ? "Servicios" : "Otros ingresos", "Movimiento " + movs, 1000 + movs, "ARS", acc, null, null, null, now); movs++; }
db.exec("COMMIT");
console.log(`Datos: 2000 unidades, 5000 clientes, ${sales} ventas, ${movs} movimientos (${Date.now() - t0} ms)`);
const srv = http.createServer(app.handler).listen(0, async () => {
  const base = "http://127.0.0.1:" + srv.address().port;
  const r = await fetch(base + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "lake-panel" }, body: JSON.stringify({ email: "admin@autos.app", password: "Admin12345!" }) });
  const cookie = r.headers.get("set-cookie").split(";")[0];
  const y = U.todayAR().slice(0, 4);
  for (const p of ["/api/dashboard", "/api/vehicles", "/api/vehicles?status=stock", "/api/vehicles?status=stock&paginate=1&page=1", "/api/customers", "/api/customers/8", "/api/leads", "/api/sales", "/api/sales/1", "/api/receivables", "/api/installments",
    `/api/movements?from=${y}-01-01&to=${y}-12-31`, "/api/accounts", `/api/reports/ventas?from=${y}-01-01&to=${y}-12-31`, `/api/reports/resultado?from=${y}-01-01&to=${y}-12-31`, "/api/reports/stock",
    "/autos", "/autos?marca=Toyota", "/api/vehicles/1/matches", "/sitemap.xml"]) {
    const t = Date.now(); const res = await fetch(base + p, { headers: { cookie } }); await res.text();
    console.log(String(Date.now() - t).padStart(6) + " ms  " + res.status + "  " + p);
  }
  srv.close();
});
