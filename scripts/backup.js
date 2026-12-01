"use strict";
// Crea una copia consistente de la base en DATA_DIR/backups (uso: npm run backup).
const path = require("path"); const fs = require("fs");
const { DatabaseSync } = require("node:sqlite");
const dir = process.env.DATA_DIR || path.join(__dirname, "..", "data-local");
const db = new DatabaseSync(path.join(dir, "autos-crm.db"));
fs.mkdirSync(path.join(dir, "backups"), { recursive: true });
const out = path.join(dir, "backups", `manual-${new Date().toISOString().replace(/[:.]/g, "-")}.db`);
db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
console.log("Respaldo creado:", out);
