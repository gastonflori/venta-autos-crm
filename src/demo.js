"use strict";
// Datos de DEMOSTRACIÓN ficticios. Se cargan usando la misma lógica de negocio de la API
// y quedan marcados (is_demo = 1 / usuarios @demo.lake) para poder eliminarlos con un clic.
const fs = require("fs");
const path = require("path");
const U = require("./util");
const C = require("./config");

const DEMO_TABLES = ["customers", "providers", "vehicles", "leads", "tasks", "reservations", "sales", "expenses", "movements", "appraisals"];

function caller(ctx) {
  return (method, url, body = {}, user = ctx.user) => {
    const [pathname, qs] = url.split("?");
    for (const r of ctx.app.routes) {
      if (r.method !== method) continue;
      const m = pathname.match(r.re);
      if (!m) continue;
      const params = Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]]));
      const c = { ...ctx, user, params, body, query: Object.fromEntries(new URLSearchParams(qs || "")), can: p => C.can(user, p) };
      return r.handler(c);
    }
    throw new Error("Ruta demo inexistente " + url);
  };
}

function load(ctx) {
  const db = ctx.db;
  if (C.getSettings(db).demo.loaded) throw U.bad("Los datos de demostración ya están cargados. Eliminalos primero si querés recargarlos.");
  const before = Object.fromEntries(DEMO_TABLES.map(t => [t, db.prepare(`SELECT COALESCE(MAX(id),0) m FROM ${t}`).get().m]));
  try { return loadInner(ctx, before); }
  catch (e) {
    // Si algo falla a mitad de camino, lo creado se marca como demo y se elimina: no quedan datos sueltos.
    for (const t of DEMO_TABLES) db.prepare(`UPDATE ${t} SET is_demo = 1 WHERE id > ?`).run(before[t]);
    try { clear(ctx); } catch {}
    throw e;
  }
}
function loadInner(ctx, before) {
  const db = ctx.db;
  const call = caller(ctx);
  const d = n => U.todayAR(n);

  // Usuarios demo para probar roles
  const mkUser = (name, email, role, pct) => {
    const ex = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (ex) { db.prepare("UPDATE users SET active = 1 WHERE id = ?").run(ex.id); return ex.id; }
    return Number(db.prepare("INSERT INTO users (name, email, password_hash, role, commission_pct, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)")
      .run(name, email, U.hashPassword("demo1234"), role, pct, U.nowIso()).lastInsertRowid);
  };
  const vend = mkUser("Vendedor Demo", "vendedor@demo.lake", "vendedor", 10);
  const adm = mkUser("Administrativo Demo", "administrativo@demo.lake", "administrativo", null);
  const vendUser = db.prepare("SELECT * FROM users WHERE id = ?").get(vend);

  // Cuentas (se crean solo las que falten; son genéricas y quedan aunque se borre la demo)
  if (!db.prepare("SELECT id FROM accounts WHERE currency = 'ARS' AND active = 1").get()) {
    call("POST", "/api/accounts", { name: "Caja pesos", currency: "ARS", type: "caja" });
    call("POST", "/api/accounts", { name: "Banco (cuenta corriente)", currency: "ARS", type: "banco" });
  }
  if (!db.prepare("SELECT id FROM accounts WHERE currency = 'USD' AND active = 1").get()) call("POST", "/api/accounts", { name: "Caja dólares", currency: "USD", type: "caja" });
  const accARS = db.prepare("SELECT id FROM accounts WHERE currency = 'ARS' AND active = 1 ORDER BY id LIMIT 1").get().id;
  const accUSD = db.prepare("SELECT id FROM accounts WHERE currency = 'USD' AND active = 1 ORDER BY id LIMIT 1").get().id;

  const prov = {
    taller: call("POST", "/api/providers", { name: "Taller Mecánico El Pistón (DEMO)", category: "Taller", phone: "+54 9 342 400-0001" }).id,
    lavadero: call("POST", "/api/providers", { name: "Lavadero Brillo Total (DEMO)", category: "Lavado y estética", phone: "+54 9 342 400-0002" }).id,
    gestoria: call("POST", "/api/providers", { name: "Gestoría Del Litoral (DEMO)", category: "Gestoría", phone: "+54 9 342 400-0003" }).id
  };
  const cust = (name, phone, email, extra = {}) => call("POST", "/api/customers", { name, phone, email, force: true, city: "Santa Fe", ...extra }).id;
  const c = {
    ana: cust("Ana Demo Ferreyra", "+54 9 342 500-1001", "ana.demo@ejemplo.com", { doc_type: "DNI", doc_number: "30111222", source: "Instagram", interests: "SUV automática" }),
    bruno: cust("Bruno Demo Paredes", "+54 9 342 500-1002", "bruno.demo@ejemplo.com", { doc_type: "DNI", doc_number: "28333444", source: "Salón" }),
    carla: cust("Carla Demo Giménez", "+54 9 342 500-1003", "carla.demo@ejemplo.com", { source: "Sitio web", interests: "Hatchback económico" }),
    diego: cust("Diego Demo Romero", "+54 9 342 500-1004", "diego.demo@ejemplo.com", { doc_type: "DNI", doc_number: "25666777", source: "Referido" }),
    elena: cust("Elena Demo Sosa (consignante)", "+54 9 342 500-1005", "elena.demo@ejemplo.com", { doc_type: "DNI", doc_number: "22888999" }),
    fede: cust("Federico Demo Luna", "+54 9 342 500-1006", "fede.demo@ejemplo.com", { source: "WhatsApp", interests: "Pick-up 4x4" })
  };

  const photos = (vid, color) => {
    for (let i = 1; i <= 3; i++) {
      const buf = fs.readFileSync(path.join(__dirname, "..", "assets", "demo", `${color}-${i}.webp`));
      const data = "data:image/webp;base64," + buf.toString("base64");
      call("POST", `/api/vehicles/${vid}/photos`, { data, thumb: data, name: `${color}-${i}.webp`, category: i === 3 ? "interior" : "exterior" });
    }
  };
  const desc = t => `${t}. Unidad de DEMOSTRACIÓN cargada para probar el sistema: los datos son ficticios. Excelente estado general, service al día, papeles listos para transferir.`;
  const feats = ["Aire acondicionado", "Dirección asistida", "Levantavidrios eléctricos", "ABS", "Airbags frontales", "Bluetooth"];
  const mk = (data, color, status = "publicado") => {
    const id = call("POST", "/api/vehicles", { fuel: "Nafta", transmission: "Manual", currency: "ARS", location: "Salón", features: feats, ...data }).id;
    if (color) photos(id, color);
    const steps = { revision: ["revision"], preparacion: ["preparacion"], listo: ["listo"], publicado: ["listo", "publicado"] }[status] || [];
    for (const st of steps) call("POST", `/api/vehicles/${id}/status`, { status: st, force: true });
    return id;
  };
  const v = {
    corolla: mk({ brand: "Toyota", model: "Corolla", version: "XEI 2.0 CVT", year: 2021, km: 48000, transmission: "Automática", color: "Gris", body_type: "Sedán", plate: "AE111DM", intake_date: d(-40),
      purchase_price: 21000000, list_price: 25900000, min_price: 24800000, description: desc("Toyota Corolla XEI CVT, único dueño"), featured: true, assigned_user_id: vend }, "gris"),
    onix: mk({ brand: "Chevrolet", model: "Onix", version: "LT 1.2", year: 2020, km: 61000, color: "Rojo", body_type: "Hatchback", plate: "AD222DM", intake_date: d(-75),
      purchase_price: 12500000, list_price: 15400000, min_price: 14700000, description: desc("Chevrolet Onix LT, muy económico") }, "rojo"),
    hilux: mk({ brand: "Toyota", model: "Hilux", version: "SRV 2.8 4x4 AT", year: 2019, km: 98000, fuel: "Diésel", transmission: "Automática", traction: "4x4", color: "Blanco", body_type: "Pick-up", plate: "AC333DM",
      intake_date: d(-12), currency: "USD", purchase_price: 26000, list_price: 31500, min_price: 30000, description: desc("Toyota Hilux SRV 4x4 automática"), featured: true }, "blanco"),
    gol: mk({ brand: "Volkswagen", model: "Gol Trend", version: "Comfortline", year: 2017, km: 112000, color: "Plata", body_type: "Hatchback", plate: "AB444DM", intake_date: d(-95),
      purchase_price: 7600000, list_price: 9800000, description: desc("VW Gol Trend Comfortline") }, "plata"),
    cronos: mk({ brand: "Fiat", model: "Cronos", version: "Precision 1.8 AT", year: 2022, km: 30500, transmission: "Automática", color: "Azul", body_type: "Sedán", plate: "AF555DM", intake_date: d(-8),
      origin: "consignacion", owner_customer_id: c.elena, consignment_owner_price: 17000000, consignment_until: d(50), list_price: 18900000, description: desc("Fiat Cronos Precision automático, en consignación") }, "azul"),
    ranger: mk({ brand: "Ford", model: "Ranger", version: "XLT 3.2 4x4", year: 2018, km: 130000, fuel: "Diésel", color: "Negro", body_type: "Pick-up", plate: "AA666DM", intake_date: d(-3),
      purchase_price: 19500000, list_price: 24500000, description: null }, "negro", "preparacion"),
    kangoo: mk({ brand: "Renault", model: "Kangoo", version: "Express 1.6", year: 2016, km: 145000, color: "Blanco", body_type: "Utilitario", plate: "AA777DM", intake_date: d(-1),
      purchase_price: 6900000, list_price: null, description: null }, null, "ingresado")
  };

  // Gastos de preparación (y pago de algunos)
  const exp = (vid, category, amount, provider, pay, extra = {}) => call("POST", "/api/expenses", { kind: "costo_unidad", vehicle_id: vid, category, amount, date: d(-5), provider_id: provider, currency: "ARS", pay_now: pay, method: "Transferencia", account_id: accARS, force: true, ...extra });
  exp(v.corolla, "Taller y mecánica", 380000, prov.taller, true, { description: "Service completo y pastillas de freno" });
  exp(v.corolla, "Lavado y estética", 95000, prov.lavadero, true, { description: "Pulido y limpieza de tapizados" });
  exp(v.onix, "Neumáticos", 420000, prov.taller, false, { description: "4 cubiertas nuevas", due_date: d(10) });
  exp(v.hilux, "Taller y mecánica", 650000, prov.taller, false, { description: "Service 100.000 km", fx_rate: 1300, due_date: d(-2) });
  exp(v.ranger, "Chapa y pintura", 780000, prov.taller, false, { description: "Paragolpes trasero" });
  exp(v.gol, "Gestoría", 60000, prov.gestoria, true, { description: "Informe de dominio" });

  // Inspección de ingreso de la Ranger (en curso) con tareas
  const insp = call("POST", `/api/vehicles/${v.ranger}/inspections`, { kind: "ingreso" }).id;
  const items = db.prepare("SELECT id, source, label FROM inspection_items WHERE inspection_id = ?").all(insp);
  call("PUT", `/api/inspections/${insp}`, { delivered_by_name: "Diego Demo Romero", km_observed: 130000, keys_count: 2, fuel_level: "1/4", result: "con_observaciones",
    notes: "Golpe en paragolpes trasero. Cubiertas delanteras al 40%.",
    items: items.map(i => ({ id: i.id, status: i.source === "oficial" ? "pendiente" : (/Carrocer|Neum/.test(i.label) ? "observado" : "ok"), note: /Carrocer/.test(i.label) ? "Paragolpes trasero con golpe" : null })),
    tasks: [{ title: "Reparar paragolpes trasero", priority: "alta", due_at: d(4) + "T10:00" }, { title: "Cambiar cubiertas delanteras", priority: "media", due_at: d(6) + "T10:00" }] });
  // Una verificación oficial con comprobante (referencia), el resto pendientes
  const dom = db.prepare("SELECT id FROM inspection_items WHERE inspection_id = ? AND label LIKE 'Informe de dominio%'").get(insp);
  call("PUT", `/api/inspections/${insp}`, { result: "con_observaciones", items: [{ id: dom.id, status: "ok", reference: "Informe DEMO N° 0000-DEMO (ficticio)" }] });

  // Consultas / oportunidades
  const lead1 = call("POST", "/api/leads", { customer_id: c.carla, vehicle_id: v.onix, source: "Sitio web", message: "¿Lo financian? ¿Aceptan permuta?" }, vendUser).id;
  const lead2 = call("POST", "/api/leads", { customer_id: c.fede, vehicle_id: v.hilux, source: "WhatsApp", message: "Me interesa la Hilux, ¿cuándo la puedo ver?", assigned_user_id: vend }).id;
  call("POST", "/api/activities", { lead_id: lead2, type: "whatsapp", note: "Le pasé fotos y ficha. Quiere verla el sábado.", next_action_at: d(2) + "T11:00" });
  call("POST", "/api/tasks", { title: "Prueba de manejo Hilux con Federico", type: "prueba_manejo", lead_id: lead2, customer_id: c.fede, vehicle_id: v.hilux, due_at: d(2) + "T11:00", assigned_user_id: vend });
  call("POST", "/api/leads", { customer: { name: "Gonzalo Demo Paz", phone: "+54 9 342 500-1007" }, source: "Instagram", message: "Busco algo hasta 10 millones", force: true });
  void lead1;

  // Reserva con seña (Corolla)
  const lead3 = call("POST", "/api/leads", { customer_id: c.ana, vehicle_id: v.corolla, source: "Instagram", assigned_user_id: vend }).id;
  call("POST", "/api/reservations", { vehicle_id: v.corolla, customer_id: c.ana, seller_id: vend, lead_id: lead3, deposit_amount: 500000, method: "Transferencia", account_id: accARS,
    agreed_price: 25500000, conditions: "Seña DEMO. Saldo al retirar con transferencia." });

  // Venta con parte de pago y plan de cuotas (Gol Trend)
  const sale = call("POST", "/api/sales", { vehicle_id: v.gol, customer_id: c.bruno, seller_id: vend, final_price: 9500000, date: d(-20),
    trade_in: { brand: "Fiat", model: "Palio", version: "Fire 1.4", year: 2012, km: 160000, plate: "MNO123", value: 3000000, color: "Blanco" },
    payments: [{ amount: 2500000, method: "Efectivo", account_id: accARS, date: d(-20) }], operation_expenses: [{ category: "Gestoría", amount: 150000, provider_id: prov.gestoria, description: "Transferencia y 08" }],
    delivery_planned_at: d(-18) + "T17:00", payment_terms: "Usado en parte de pago + anticipo + 4 cuotas mensuales (DEMO)" });
  const s1 = db.prepare("SELECT * FROM sales WHERE id = ?").get(sale.id);
  call("POST", `/api/sales/${sale.id}/plan`, { count: 4, first_due: d(-10), frequency_months: 1, terms: "Cuotas fijas sin interés (DEMO)" });
  call("POST", `/api/sales/${sale.id}/payments`, { amount: 1000000, method: "Transferencia", account_id: accARS, date: d(-9) });
  call("POST", `/api/sales/${sale.id}/deliver`, { delivered_at: d(-18) + "T17:30",
    done_task_ids: db.prepare("SELECT id FROM tasks WHERE sale_id = ? AND type = 'entrega'").all(sale.id).map(t => t.id) });
  void s1;

  // Movimientos generales
  call("POST", "/api/movements", { force: true, date: d(-15), type: "egreso", category: "Alquiler", concept: "Alquiler del salón (DEMO)", amount: 900000, currency: "ARS", method: "Transferencia", account_id: accARS });
  call("POST", "/api/movements", { force: true, date: d(-6), type: "egreso", category: "Publicidad", concept: "Campaña redes sociales (DEMO)", amount: 120000, currency: "ARS", method: "Tarjeta de crédito", account_id: accARS });
  call("POST", "/api/movements", { date: d(-30), type: "ingreso", category: "Aporte de socios", concept: "Aporte inicial de caja (DEMO)", amount: 5000, currency: "USD", method: "Efectivo", account_id: accUSD });

  // Tasación
  call("POST", "/api/appraisals", { customer_id: c.diego, brand: "Peugeot", model: "208", version: "Active 1.6", year: 2019, km: 70000, currency: "ARS", market_value: 13500000, offered_value: 11500000, expected_list_price: 13900000, estimated_costs: 400000, status: "ofertada", condition_notes: "Detalles de pintura en capot (DEMO)" });
  call("POST", "/api/vehicles/" + v.corolla + "/market-refs", { source: "Portal de clasificados (referencia manual)", price: 26500000, currency: "ARS", year: 2021, km: 55000, notes: "Referencia DEMO" });

  // Marcar todo lo creado como demo
  for (const t of DEMO_TABLES) db.prepare(`UPDATE ${t} SET is_demo = 1 WHERE id > ?`).run(before[t]);
  const s = C.getSettings(db); C.setSetting(db, "demo", { ...s.demo, loaded: true, loaded_at: U.nowIso() });
  app_audit(ctx, "Datos de demostración cargados");
  return { ok: true, users: [{ email: "vendedor@demo.lake", password: "demo1234", role: "vendedor" }, { email: "administrativo@demo.lake", password: "demo1234", role: "administrativo" }] };
}

function app_audit(ctx, summary) {
  ctx.db.prepare("INSERT INTO audit_log (at, user_id, user_name, entity, action, summary) VALUES (?, ?, ?, 'settings', 'demo', ?)").run(U.nowIso(), ctx.user?.id || null, ctx.user?.name || "Sistema", summary);
}

function clear(ctx) {
  const db = ctx.db;
  const vids = db.prepare("SELECT id FROM vehicles WHERE is_demo = 1").all().map(r => r.id);
  const cids = db.prepare("SELECT id FROM customers WHERE is_demo = 1").all().map(r => r.id);
  const sids = db.prepare("SELECT id FROM sales WHERE is_demo = 1").all().map(r => r.id);
  const inList = a => a.length ? a.join(",") : "0";
  db.exec("BEGIN");
  try {
    // Si una venta/reserva real usa una unidad o cliente demo, no se borra nada.
    const real = db.prepare(`SELECT (SELECT COUNT(*) FROM sales WHERE is_demo = 0 AND (vehicle_id IN (${inList(vids)}) OR customer_id IN (${inList(cids)})))
      + (SELECT COUNT(*) FROM reservations WHERE is_demo = 0 AND (vehicle_id IN (${inList(vids)}) OR customer_id IN (${inList(cids)}))) AS n`).get().n;
    if (real) throw U.bad("Hay operaciones reales vinculadas a datos de demostración. Revisalas antes de eliminar la demo.");
    const files = db.prepare(`SELECT * FROM files WHERE (owner_type = 'vehicle' AND owner_id IN (${inList(vids)})) OR (owner_type = 'customer' AND owner_id IN (${inList(cids)})) OR (owner_type = 'sale' AND owner_id IN (${inList(sids)}))`).all();
    db.exec(`
      DELETE FROM receipts WHERE movement_id IN (SELECT id FROM movements WHERE is_demo = 1 OR sale_id IN (${inList(sids)}) OR vehicle_id IN (${inList(vids)}) OR customer_id IN (${inList(cids)}));
      DELETE FROM movements WHERE is_demo = 1 OR sale_id IN (${inList(sids)}) OR vehicle_id IN (${inList(vids)}) OR customer_id IN (${inList(cids)});
      DELETE FROM installments WHERE plan_id IN (SELECT id FROM installment_plans WHERE sale_id IN (${inList(sids)}));
      DELETE FROM installment_plans WHERE sale_id IN (${inList(sids)});
      DELETE FROM expenses WHERE is_demo = 1 OR vehicle_id IN (${inList(vids)}) OR sale_id IN (${inList(sids)});
      DELETE FROM tasks WHERE is_demo = 1 OR vehicle_id IN (${inList(vids)}) OR customer_id IN (${inList(cids)}) OR sale_id IN (${inList(sids)});
      DELETE FROM activities WHERE customer_id IN (${inList(cids)}) OR vehicle_id IN (${inList(vids)});
      UPDATE sales SET reservation_id = NULL, trade_in_vehicle_id = NULL WHERE id IN (${inList(sids)});
      DELETE FROM reservations WHERE is_demo = 1 OR vehicle_id IN (${inList(vids)});
      DELETE FROM transfer_steps WHERE sale_id IN (${inList(sids)});
      DELETE FROM surveys WHERE sale_id IN (${inList(sids)});
      DELETE FROM sales WHERE id IN (${inList(sids)});
      DELETE FROM activities WHERE lead_id IN (SELECT id FROM leads WHERE is_demo = 1 OR customer_id IN (${inList(cids)}));
      DELETE FROM leads WHERE is_demo = 1 OR customer_id IN (${inList(cids)});
      DELETE FROM inspection_items WHERE inspection_id IN (SELECT id FROM inspections WHERE vehicle_id IN (${inList(vids)}));
      DELETE FROM files WHERE owner_type = 'inspection' AND owner_id IN (SELECT id FROM inspections WHERE vehicle_id IN (${inList(vids)}));
      DELETE FROM inspections WHERE vehicle_id IN (${inList(vids)});
      DELETE FROM price_history WHERE vehicle_id IN (${inList(vids)});
      DELETE FROM market_refs WHERE vehicle_id IN (${inList(vids)});
      DELETE FROM files WHERE id IN (${inList(files.map(f => f.id))});
      UPDATE appraisals SET vehicle_id = NULL WHERE vehicle_id IN (${inList(vids)});
      DELETE FROM appraisals WHERE is_demo = 1;
      DELETE FROM vehicles WHERE id IN (${inList(vids)});
      DELETE FROM portal_sessions WHERE customer_id IN (${inList(cids)});
      DELETE FROM customer_portal WHERE customer_id IN (${inList(cids)});
      DELETE FROM customers WHERE id IN (${inList(cids)});
      DELETE FROM providers WHERE is_demo = 1;
      UPDATE users SET active = 0 WHERE email LIKE '%@demo.lake';
      DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@demo.lake');
    `);
    const s = C.getSettings(db); C.setSetting(db, "demo", { ...s.demo, loaded: false, cleared_at: U.nowIso() });
    app_audit(ctx, "Datos de demostración eliminados");
    db.exec("COMMIT");
    for (const f of files) for (const n of [f.stored_name, f.thumb_name]) if (n) try { fs.unlinkSync(path.join(ctx.app.uploadDir, f.visibility, n)); } catch {}
    return { ok: true, removed: { vehicles: vids.length, customers: cids.length, sales: sids.length } };
  } catch (e) { db.exec("ROLLBACK"); throw e; }
}

module.exports = { load, clear };
