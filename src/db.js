"use strict";
// Base de datos SQLite (node:sqlite) con migraciones versionadas.
// Regla: nunca borrar tablas ni datos existentes; solo agregar.
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

function openDatabase(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, "autos-crm.db");
  const existed = fs.existsSync(file);
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.file = file;
  db.existed = existed;
  return db;
}

const migrations = [
  {
    id: 1,
    name: "base_legacy",
    // Tablas que ya existían en la versión anterior (se respetan tal cual).
    sql: `
      CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'jefe', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE);
    `
  },
  {
    id: 2,
    name: "modelo_relacional_v2",
    sql: `
      ALTER TABLE users ADD COLUMN phone TEXT;
      ALTER TABLE users ADD COLUMN commission_pct REAL;
      ALTER TABLE users ADD COLUMN last_login_at TEXT;
      ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
      UPDATE users SET role = 'admin' WHERE role IN ('jefe', 'owner', 'propietario');

      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);

      CREATE TABLE customers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL DEFAULT 'persona' CHECK (kind IN ('persona','empresa')),
        name TEXT NOT NULL, doc_type TEXT, doc_number TEXT, phone TEXT, email TEXT, city TEXT, address TEXT,
        source TEXT, interests TEXT, notes TEXT,
        assigned_user_id INTEGER REFERENCES users(id),
        next_action TEXT, next_action_at TEXT,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT);
      CREATE INDEX idx_customers_name ON customers(name);
      CREATE INDEX idx_customers_phone ON customers(phone);

      CREATE TABLE providers (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT, cuit TEXT, phone TEXT, email TEXT, notes TEXT,
        is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT);

      CREATE TABLE vehicles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        slug TEXT NOT NULL UNIQUE,
        origin TEXT NOT NULL DEFAULT 'compra' CHECK (origin IN ('compra','consignacion','parte_pago','cero_km','otro')),
        condition TEXT NOT NULL DEFAULT 'usado' CHECK (condition IN ('usado','0km')),
        owner_customer_id INTEGER REFERENCES customers(id),
        vehicle_type TEXT, body_type TEXT,
        brand TEXT NOT NULL, model TEXT NOT NULL, version TEXT, year INTEGER, km INTEGER,
        fuel TEXT, transmission TEXT, engine TEXT, color TEXT, doors INTEGER, traction TEXT,
        plate TEXT, vin TEXT, engine_number TEXT,
        location TEXT, intake_date TEXT,
        status TEXT NOT NULL DEFAULT 'ingresado',
        featured INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'ARS' CHECK (currency IN ('ARS','USD')),
        purchase_price REAL NOT NULL DEFAULT 0,
        list_price REAL, min_price REAL,
        consignment_owner_price REAL, consignment_commission_type TEXT, consignment_commission_value REAL,
        consignment_until TEXT, consignment_terms TEXT,
        trade_in_sale_id INTEGER,
        description TEXT, features TEXT NOT NULL DEFAULT '[]', internal_notes TEXT,
        warranty_info TEXT,
        assigned_user_id INTEGER REFERENCES users(id),
        published_at TEXT, reserved_at TEXT, sold_at TEXT, delivered_at TEXT,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT);
      CREATE UNIQUE INDEX ux_vehicles_plate ON vehicles(plate) WHERE plate IS NOT NULL AND plate <> '' AND deleted_at IS NULL;
      CREATE UNIQUE INDEX ux_vehicles_vin ON vehicles(vin) WHERE vin IS NOT NULL AND vin <> '' AND deleted_at IS NULL;
      CREATE INDEX idx_vehicles_status ON vehicles(status);

      CREATE TABLE price_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT, vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
        field TEXT NOT NULL, old_value REAL, new_value REAL, currency TEXT, user_id INTEGER REFERENCES users(id), at TEXT NOT NULL);

      CREATE TABLE market_refs (
        id INTEGER PRIMARY KEY AUTOINCREMENT, vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
        source TEXT, url TEXT, price REAL NOT NULL, currency TEXT NOT NULL DEFAULT 'ARS', year INTEGER, km INTEGER, notes TEXT,
        user_id INTEGER REFERENCES users(id), at TEXT NOT NULL, deleted_at TEXT);

      CREATE TABLE files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_type TEXT NOT NULL, owner_id INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('photo','document')),
        category TEXT, visibility TEXT NOT NULL CHECK (visibility IN ('public','private')),
        stored_name TEXT NOT NULL, thumb_name TEXT, original_name TEXT, mime TEXT NOT NULL, size INTEGER NOT NULL,
        width INTEGER, height INTEGER, position INTEGER NOT NULL DEFAULT 0, is_main INTEGER NOT NULL DEFAULT 0, caption TEXT,
        uploaded_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, deleted_at TEXT);
      CREATE INDEX idx_files_owner ON files(owner_type, owner_id);

      CREATE TABLE inspections (
        id INTEGER PRIMARY KEY AUTOINCREMENT, vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
        kind TEXT NOT NULL DEFAULT 'ingreso' CHECK (kind IN ('ingreso','periodica','entrega')),
        performed_at TEXT NOT NULL, performed_by INTEGER REFERENCES users(id),
        delivered_by_name TEXT, delivered_by_doc TEXT, delivered_by_phone TEXT,
        km_observed INTEGER, keys_count INTEGER, fuel_level TEXT,
        result TEXT NOT NULL DEFAULT 'pendiente' CHECK (result IN ('pendiente','aprobado','con_observaciones','rechazado')),
        notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);

      CREATE TABLE inspection_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT, inspection_id INTEGER NOT NULL REFERENCES inspections(id) ON DELETE CASCADE,
        section TEXT NOT NULL, label TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('manual','interna','oficial')),
        status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente','ok','observado','mal','na')),
        note TEXT, reference TEXT, position INTEGER NOT NULL DEFAULT 0);

      CREATE TABLE leads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_id INTEGER NOT NULL REFERENCES customers(id), vehicle_id INTEGER REFERENCES vehicles(id),
        source TEXT NOT NULL DEFAULT 'otro', status TEXT NOT NULL DEFAULT 'nueva',
        message TEXT, assigned_user_id INTEGER REFERENCES users(id),
        next_action_at TEXT, lost_reason TEXT, first_response_at TEXT,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, closed_at TEXT);
      CREATE INDEX idx_leads_status ON leads(status);

      CREATE TABLE activities (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_id INTEGER REFERENCES customers(id), lead_id INTEGER REFERENCES leads(id), vehicle_id INTEGER REFERENCES vehicles(id),
        type TEXT NOT NULL, note TEXT, at TEXT NOT NULL, user_id INTEGER REFERENCES users(id));

      CREATE TABLE tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'tarea', priority TEXT NOT NULL DEFAULT 'media',
        status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente','en_curso','hecha','cancelada')),
        due_at TEXT, assigned_user_id INTEGER REFERENCES users(id),
        vehicle_id INTEGER REFERENCES vehicles(id), customer_id INTEGER REFERENCES customers(id),
        lead_id INTEGER REFERENCES leads(id), sale_id INTEGER, notes TEXT,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL, done_at TEXT);
      CREATE INDEX idx_tasks_due ON tasks(status, due_at);

      CREATE TABLE reservations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        vehicle_id INTEGER NOT NULL REFERENCES vehicles(id), customer_id INTEGER NOT NULL REFERENCES customers(id),
        seller_id INTEGER REFERENCES users(id), lead_id INTEGER REFERENCES leads(id),
        date TEXT NOT NULL, expires_at TEXT NOT NULL,
        deposit_amount REAL NOT NULL DEFAULT 0, currency TEXT NOT NULL,
        agreed_price REAL, conditions TEXT,
        status TEXT NOT NULL DEFAULT 'activa' CHECK (status IN ('activa','vencida','cancelada','aplicada')),
        cancel_reason TEXT, deposit_outcome TEXT, sale_id INTEGER,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE UNIQUE INDEX ux_reservation_active ON reservations(vehicle_id) WHERE status = 'activa';

      CREATE TABLE sales (
        id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT NOT NULL UNIQUE,
        vehicle_id INTEGER NOT NULL REFERENCES vehicles(id), customer_id INTEGER NOT NULL REFERENCES customers(id),
        seller_id INTEGER REFERENCES users(id), reservation_id INTEGER REFERENCES reservations(id), lead_id INTEGER REFERENCES leads(id),
        date TEXT NOT NULL, currency TEXT NOT NULL,
        list_price REAL, discount REAL NOT NULL DEFAULT 0, final_price REAL NOT NULL,
        trade_in_vehicle_id INTEGER REFERENCES vehicles(id), trade_in_value REAL NOT NULL DEFAULT 0,
        commission_pct REAL, commission_amount REAL NOT NULL DEFAULT 0,
        consignment_payout REAL NOT NULL DEFAULT 0,
        payment_terms TEXT,
        delivery_planned_at TEXT, delivered_at TEXT,
        warranty_until TEXT, warranty_notes TEXT,
        status TEXT NOT NULL DEFAULT 'confirmada' CHECK (status IN ('confirmada','entregada','anulada')),
        cancel_reason TEXT, notes TEXT,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE UNIQUE INDEX ux_sale_active_vehicle ON sales(vehicle_id) WHERE status <> 'anulada';

      CREATE TABLE installment_plans (
        id INTEGER PRIMARY KEY AUTOINCREMENT, sale_id INTEGER NOT NULL REFERENCES sales(id), customer_id INTEGER NOT NULL REFERENCES customers(id),
        currency TEXT NOT NULL, principal REAL NOT NULL, interest_total REAL NOT NULL DEFAULT 0,
        count INTEGER NOT NULL, first_due TEXT NOT NULL, frequency_months INTEGER NOT NULL DEFAULT 1,
        late_fee_pct_monthly REAL NOT NULL DEFAULT 0, terms TEXT,
        status TEXT NOT NULL DEFAULT 'activo' CHECK (status IN ('activo','cancelado','anulado')),
        created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL);
      CREATE UNIQUE INDEX ux_plan_sale ON installment_plans(sale_id) WHERE status = 'activo';

      CREATE TABLE installments (
        id INTEGER PRIMARY KEY AUTOINCREMENT, plan_id INTEGER NOT NULL REFERENCES installment_plans(id),
        number INTEGER NOT NULL, due_date TEXT NOT NULL, amount REAL NOT NULL, notes TEXT,
        UNIQUE (plan_id, number));

      CREATE TABLE accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, currency TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'caja',
        opening_balance REAL NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);

      CREATE TABLE expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL CHECK (kind IN ('costo_unidad','adquisicion','liquidacion_consignacion','comision','gasto_operacion','general')),
        vehicle_id INTEGER REFERENCES vehicles(id), sale_id INTEGER REFERENCES sales(id),
        provider_id INTEGER REFERENCES providers(id), payee_customer_id INTEGER REFERENCES customers(id), payee_user_id INTEGER REFERENCES users(id),
        category TEXT NOT NULL, description TEXT, date TEXT NOT NULL, due_date TEXT,
        amount REAL NOT NULL, currency TEXT NOT NULL, fx_rate REAL,
        receipt_file_id INTEGER REFERENCES files(id),
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        voided_at TEXT, void_reason TEXT);
      CREATE INDEX idx_expenses_vehicle ON expenses(vehicle_id);

      CREATE TABLE movements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('ingreso','egreso')),
        category TEXT NOT NULL, concept TEXT NOT NULL,
        amount REAL NOT NULL CHECK (amount > 0), currency TEXT NOT NULL,
        method TEXT, account_id INTEGER REFERENCES accounts(id),
        customer_id INTEGER REFERENCES customers(id), provider_id INTEGER REFERENCES providers(id),
        vehicle_id INTEGER REFERENCES vehicles(id), sale_id INTEGER REFERENCES sales(id),
        reservation_id INTEGER REFERENCES reservations(id), installment_id INTEGER REFERENCES installments(id),
        expense_id INTEGER REFERENCES expenses(id), transfer_group TEXT,
        receipt_file_id INTEGER REFERENCES files(id), reference TEXT,
        reconciled INTEGER NOT NULL DEFAULT 0,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL,
        voided_at TEXT, voided_by INTEGER REFERENCES users(id), void_reason TEXT);
      CREATE INDEX idx_movements_date ON movements(date);
      CREATE INDEX idx_movements_sale ON movements(sale_id);

      CREATE TABLE appraisals (
        id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER REFERENCES customers(id),
        brand TEXT NOT NULL, model TEXT NOT NULL, version TEXT, year INTEGER, km INTEGER, plate TEXT,
        condition_notes TEXT, currency TEXT NOT NULL DEFAULT 'ARS',
        market_value REAL, offered_value REAL, expected_list_price REAL, estimated_costs REAL,
        status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente','ofertada','aceptada','rechazada','convertida')),
        vehicle_id INTEGER REFERENCES vehicles(id), user_id INTEGER REFERENCES users(id),
        is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);

      CREATE TABLE audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, user_id INTEGER, user_name TEXT,
        entity TEXT NOT NULL, entity_id INTEGER, action TEXT NOT NULL, summary TEXT, changes TEXT);
      CREATE INDEX idx_audit_entity ON audit_log(entity, entity_id);
      CREATE INDEX idx_audit_at ON audit_log(at);

      CREATE TABLE login_attempts (key TEXT PRIMARY KEY, count INTEGER NOT NULL, first_at TEXT NOT NULL);
    `
  },
  {
    id: 3,
    name: "portal_clientes_y_reservas",
    sql: `
      ALTER TABLE reservations ADD COLUMN prev_vehicle_status TEXT;
      CREATE TABLE customer_portal (
        customer_id INTEGER PRIMARY KEY REFERENCES customers(id),
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT,
        invite_token_hash TEXT, invite_expires_at TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, last_login_at TEXT);
      CREATE TABLE portal_sessions (
        token_hash TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id),
        expires_at TEXT NOT NULL, created_at TEXT NOT NULL);
    `
  },
  {
    id: 4,
    name: "vencimientos_documentacion",
    sql: `
      ALTER TABLE vehicles ADD COLUMN vtv_until TEXT;
      ALTER TABLE vehicles ADD COLUMN docs_pending TEXT;
    `
  },
  {
    id: 5,
    name: "pruebas_de_manejo",
    sql: `
      CREATE TABLE test_drives (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        vehicle_id INTEGER NOT NULL REFERENCES vehicles(id), customer_id INTEGER NOT NULL REFERENCES customers(id), lead_id INTEGER REFERENCES leads(id),
        driver_name TEXT NOT NULL, driver_doc TEXT NOT NULL, license_number TEXT NOT NULL, license_expiry TEXT NOT NULL,
        companion_user_id INTEGER REFERENCES users(id),
        out_at TEXT NOT NULL, km_out INTEGER, back_at TEXT, km_back INTEGER,
        notes TEXT, return_notes TEXT, damage INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'en_curso' CHECK (status IN ('en_curso','finalizada','cancelada')),
        created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL);
      CREATE UNIQUE INDEX ux_test_drive_active ON test_drives(vehicle_id) WHERE status = 'en_curso';
    `
  },
  {
    id: 6,
    name: "arqueos_de_caja",
    sql: `
      CREATE TABLE cash_counts (
        id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL REFERENCES accounts(id),
        counted_at TEXT NOT NULL, counted_amount REAL NOT NULL, system_balance REAL NOT NULL, difference REAL NOT NULL,
        adjustment_movement_id INTEGER REFERENCES movements(id), notes TEXT,
        user_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL);
    `
  },
  {
    id: 7,
    name: "recibos_numerados",
    // Tabla nueva: no modifica datos existentes. El id es el número correlativo del recibo.
    sql: `
      CREATE TABLE receipts (
        id INTEGER PRIMARY KEY AUTOINCREMENT, movement_id INTEGER NOT NULL UNIQUE REFERENCES movements(id),
        issued_at TEXT NOT NULL, issued_by INTEGER REFERENCES users(id),
        print_count INTEGER NOT NULL DEFAULT 1, last_printed_at TEXT NOT NULL);
    `
  },
  {
    id: 8,
    name: "tramite_de_transferencia",
    // Tabla nueva, sin cambios en datos existentes.
    sql: `
      CREATE TABLE transfer_steps (
        id INTEGER PRIMARY KEY AUTOINCREMENT, sale_id INTEGER NOT NULL REFERENCES sales(id),
        position INTEGER NOT NULL, title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente','en_tramite','listo','no_aplica')),
        due_date TEXT, done_at TEXT, notes TEXT, updated_by INTEGER REFERENCES users(id), updated_at TEXT NOT NULL);
      CREATE INDEX idx_transfer_steps_sale ON transfer_steps(sale_id);
    `
  },
  {
    id: 9,
    name: "indices_de_rendimiento",
    // Solo índices: no cambia datos. Detectados con scripts/benchmark.js (2.000 unidades, 5.000 clientes, 20.000 movimientos).
    sql: `
      CREATE INDEX IF NOT EXISTS idx_installments_plan ON installments(plan_id);
      CREATE INDEX IF NOT EXISTS idx_movements_installment ON movements(installment_id);
      CREATE INDEX IF NOT EXISTS idx_movements_customer ON movements(customer_id);
      CREATE INDEX IF NOT EXISTS idx_movements_reservation ON movements(reservation_id);
      CREATE INDEX IF NOT EXISTS idx_movements_expense ON movements(expense_id);
      CREATE INDEX IF NOT EXISTS idx_movements_vehicle ON movements(vehicle_id);
      CREATE INDEX IF NOT EXISTS idx_movements_account ON movements(account_id);
      CREATE INDEX IF NOT EXISTS idx_expenses_sale ON expenses(sale_id);
      CREATE INDEX IF NOT EXISTS idx_expenses_kind_date ON expenses(kind, date);
      CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);
      CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(date);
      CREATE INDEX IF NOT EXISTS idx_plans_sale ON installment_plans(sale_id);
      CREATE INDEX IF NOT EXISTS idx_leads_customer ON leads(customer_id);
      CREATE INDEX IF NOT EXISTS idx_leads_vehicle ON leads(vehicle_id);
      CREATE INDEX IF NOT EXISTS idx_tasks_sale ON tasks(sale_id);
      CREATE INDEX IF NOT EXISTS idx_tasks_customer ON tasks(customer_id);
      CREATE INDEX IF NOT EXISTS idx_tasks_vehicle ON tasks(vehicle_id);
      CREATE INDEX IF NOT EXISTS idx_reservations_customer ON reservations(customer_id);
      CREATE INDEX IF NOT EXISTS idx_activities_customer ON activities(customer_id);
      CREATE INDEX IF NOT EXISTS idx_price_history_vehicle ON price_history(vehicle_id, field, at);
      CREATE INDEX IF NOT EXISTS idx_receipts_movement ON receipts(movement_id);
      CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action, at);
    `
  },
  {
    id: 10,
    name: "encuestas_de_satisfaccion",
    // Tabla nueva, sin cambios en datos existentes.
    sql: `
      CREATE TABLE surveys (
        id INTEGER PRIMARY KEY AUTOINCREMENT, sale_id INTEGER NOT NULL REFERENCES sales(id), customer_id INTEGER NOT NULL REFERENCES customers(id),
        token_hash TEXT NOT NULL UNIQUE, created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
        answered_at TEXT, score INTEGER CHECK (score BETWEEN 0 AND 10), comment TEXT);
      CREATE INDEX idx_surveys_sale ON surveys(sale_id);
    `
  },
  {
    id: 11,
    name: "calendario_ics",
    // Tabla nueva: enlace privado de calendario por usuario.
    sql: `
      CREATE TABLE calendar_tokens (user_id INTEGER PRIMARY KEY REFERENCES users(id), token_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
    `
  },
  {
    id: 12,
    name: "indices_inspecciones",
    sql: `
      CREATE INDEX IF NOT EXISTS idx_inspection_items_insp ON inspection_items(inspection_id);
      CREATE INDEX IF NOT EXISTS idx_inspections_vehicle ON inspections(vehicle_id);
    `
  },
  {
    id: 13,
    name: "ordenes_de_taller",
    sql: `
      CREATE TABLE work_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT, vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
        provider_id INTEGER REFERENCES providers(id), title TEXT NOT NULL, notes TEXT,
        status TEXT NOT NULL DEFAULT 'pendiente' CHECK(status IN ('pendiente','en_curso','en_espera','terminada','cancelada')),
        opened_at TEXT NOT NULL, due_at TEXT, completed_at TEXT, budget REAL,
        created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE INDEX idx_work_orders_vehicle ON work_orders(vehicle_id, status);
      CREATE TABLE work_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES work_orders(id),
        title TEXT NOT NULL, notes TEXT,
        status TEXT NOT NULL DEFAULT 'pendiente' CHECK(status IN ('pendiente','en_curso','en_espera','hecho','cancelado')),
        estimate REAL, actual REAL, expense_id INTEGER REFERENCES expenses(id),
        due_at TEXT, completed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE INDEX idx_work_items_order ON work_items(order_id);
      CREATE TABLE work_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES work_orders(id),
        item_id INTEGER REFERENCES work_items(id), user_id INTEGER REFERENCES users(id),
        at TEXT NOT NULL, summary TEXT NOT NULL);
      CREATE INDEX idx_work_events_order ON work_events(order_id, id);
    `
  },
  {
    id: 14,
    name: "mercado_libre_vehiculos",
    sql: `
      CREATE TABLE marketplace_auth (id INTEGER PRIMARY KEY CHECK(id=1), seller_id TEXT NOT NULL, token_cipher TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE marketplace_states (state_hash TEXT PRIMARY KEY, verifier TEXT NOT NULL, expires_at TEXT NOT NULL);
      CREATE TABLE marketplace_listings (
        vehicle_id INTEGER PRIMARY KEY REFERENCES vehicles(id), item_id TEXT NOT NULL UNIQUE,
        permalink TEXT, status TEXT NOT NULL, desired_status TEXT, manual_pause INTEGER NOT NULL DEFAULT 0,
        last_error TEXT, last_sync_at TEXT, synced_fingerprint TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    `
  }
];

function migrate(db, { backupDir, log = console.log } = {}) {
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)");
  const applied = new Set(db.prepare("SELECT id FROM schema_migrations").all().map(r => r.id));
  const pending = migrations.filter(m => !applied.has(m.id));
  if (!pending.length) return [];
  // Respaldo automático antes de migrar una base existente con datos.
  const hasUsers = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").get();
  if (backupDir && hasUsers) {
    fs.mkdirSync(backupDir, { recursive: true });
    const target = path.join(backupDir, `pre-migracion-${pending[0].id}-${Date.now()}.db`);
    db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    log(`[db] Respaldo previo a migración: ${path.basename(target)}`);
  }
  for (const m of pending) {
    db.exec("BEGIN");
    try {
      // Tolerar columnas ya existentes (ALTER TABLE ... ADD COLUMN) al re-ejecutar.
      for (const stmt of splitSql(m.sql)) {
        try { db.exec(stmt); } catch (e) {
          if (/duplicate column name/i.test(e.message)) continue;
          throw e;
        }
      }
      db.prepare("INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)").run(m.id, m.name, new Date().toISOString());
      db.exec("COMMIT");
      log(`[db] Migración aplicada: ${m.id} ${m.name}`);
    } catch (e) {
      db.exec("ROLLBACK");
      throw new Error(`Falló la migración ${m.id} (${m.name}): ${e.message}`);
    }
  }
  return pending.map(m => m.id);
}

function splitSql(sql) {
  return sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean);
}

function tx(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch {}
    throw e;
  }
}

module.exports = { openDatabase, migrate, tx, migrations };
