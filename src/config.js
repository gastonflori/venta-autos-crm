"use strict";
// Configuración del negocio (editable desde el panel) y permisos por rol.
const { nowIso } = require("./util");

const ROLES = {
  admin: "Propietario / Administrador",
  administrativo: "Personal administrativo",
  vendedor: "Vendedor"
};

// Permisos aplicados en el servidor. "admin" tiene todos.
const PERMS = {
  administrativo: [
    "vehicles.read", "vehicles.write", "vehicles.costs", "vehicles.minprice", "vehicles.status",
    "inspections.write", "expenses.read", "expenses.write",
    "customers.read", "customers.write", "customers.private",
    "leads.read", "leads.write", "leads.all",
    "deals.read", "deals.write", "deals.cancel",
    "cash.read", "cash.write", "installments.read", "installments.write",
    "providers.read", "providers.write", "reports.read", "reports.financial",
    "tasks.write", "files.private", "appraisals.write", "audit.read", "data.export"
  ],
  vendedor: [
    "vehicles.read", "vehicles.write", "inspections.write",
    "customers.read", "customers.write", "customers.private",
    "leads.read", "leads.write",
    "deals.read", "deals.write",
    "installments.read", "tasks.write", "files.private", "appraisals.write"
  ]
};
function can(user, perm) {
  if (!user) return false;
  if (user.role === "admin") return true;
  return (PERMS[user.role] || []).includes(perm);
}
function permsFor(user) {
  if (!user) return [];
  if (user.role === "admin") return ["*"];
  return PERMS[user.role] || [];
}

const VEHICLE_STATUSES = {
  ingresado: "Ingresado",
  revision: "Pendiente de revisión",
  preparacion: "En preparación",
  listo: "Listo para publicar",
  publicado: "Publicado",
  reservado: "Reservado",
  vendido: "Vendido",
  entregado: "Entregado",
  retirado: "Retirado"
};
// Transiciones manuales permitidas. Reservado / vendido / entregado solo se alcanzan por operaciones.
const MANUAL_TRANSITIONS = {
  ingresado: ["revision", "preparacion", "listo", "retirado"],
  revision: ["preparacion", "listo", "ingresado", "retirado"],
  preparacion: ["revision", "listo", "retirado"],
  listo: ["publicado", "preparacion", "revision", "retirado"],
  publicado: ["listo", "preparacion", "retirado"],
  reservado: [],
  vendido: [],
  entregado: [],
  retirado: ["ingresado", "revision"]
};
const PUBLIC_STATUSES = ["publicado", "reservado"];
const STOCK_STATUSES = ["ingresado", "revision", "preparacion", "listo", "publicado", "reservado"];

const LEAD_STATUSES = {
  nueva: "Consulta nueva",
  contactado: "Contactado",
  interesado: "Interesado",
  visita: "Visita / prueba agendada",
  negociacion: "Negociación",
  reservado: "Reservado",
  vendido: "Vendido",
  descartado: "Descartado"
};
const LEAD_OPEN = ["nueva", "contactado", "interesado", "visita", "negociacion", "reservado"];

const ORIGINS = {
  compra: "Compra propia",
  consignacion: "Consignación",
  parte_pago: "Parte de pago",
  cero_km: "0 km (concesionario)",
  otro: "Otro"
};

const DEFAULT_CHECKLIST = [
  // [sección, ítem, fuente]  fuente: manual = dato cargado, interna = revisión de la agencia, oficial = organismo externo (requiere comprobante)
  ["Documentación", "Título del automotor", "manual"],
  ["Documentación", "Cédula de identificación (verde/azul o digital)", "manual"],
  ["Documentación", "Coincidencia de dominio con la documentación", "interna"],
  ["Documentación", "Coincidencia de VIN/chasis y motor con la documentación", "interna"],
  ["Documentación", "Formulario 08 firmado / a firmar", "manual"],
  ["Documentación", "Informe de dominio (DNRPA)", "oficial"],
  ["Documentación", "Verificación policial", "oficial"],
  ["Documentación", "Informe de multas / infracciones", "oficial"],
  ["Documentación", "VTV / RTO vigente", "oficial"],
  ["Recepción", "Kilometraje coincide con lo declarado", "interna"],
  ["Recepción", "Llaves y duplicados", "interna"],
  ["Recepción", "Manual y libreta de service", "manual"],
  ["Recepción", "Accesorios (rueda de auxilio, gato, llave de rueda, matafuego, balizas)", "interna"],
  ["Exterior", "Carrocería y pintura", "interna"],
  ["Exterior", "Vidrios y espejos", "interna"],
  ["Exterior", "Luces delanteras, traseras y de giro", "interna"],
  ["Exterior", "Neumáticos (estado y desgaste)", "interna"],
  ["Interior", "Tapizados y alfombras", "interna"],
  ["Interior", "Tablero: testigos encendidos", "interna"],
  ["Interior", "Aire acondicionado / calefacción", "interna"],
  ["Interior", "Equipamiento eléctrico (levantavidrios, cierre, multimedia)", "interna"],
  ["Mecánica", "Motor (arranque, ruidos, pérdidas)", "interna"],
  ["Mecánica", "Caja y embrague / transmisión", "interna"],
  ["Mecánica", "Frenos", "interna"],
  ["Mecánica", "Suspensión y dirección", "interna"],
  ["Mecánica", "Prueba de manejo", "interna"]
];

const DEFAULT_SETTINGS = {
  business: {
    name: "Lake Motors",
    legal_name: "",
    tagline: "Autos seleccionados, financiación y atención personalizada",
    address: "", city: "", phone: "", whatsapp: "", email: "",
    hours: "", instagram: "", facebook: "", maps_url: "",
    about: "Somos una agencia de autos dedicada a ofrecer unidades revisadas, con documentación en regla y atención personalizada en cada etapa de la compra.",
    logo_url: "/assets/logo-web.png",
    site_url: ""
  },
  site: {
    hero_title: "Encontrá tu próximo auto",
    hero_subtitle: "Unidades revisadas, con fotos reales y precios claros.",
    show_prices: true,
    whatsapp_message: "Hola, quiero consultar por el {vehiculo} ({link})",
    show_reserved: true,
    show_vtv: true,
    show_price_drop: true,
    show_tradein: true,
    price_drop_days: 30,
    footer_note: "Las imágenes y datos son orientativos. Precios sujetos a confirmación."
  },
  commercial: {
    financing_plans: [],
    financing_note: "Valores orientativos sujetos a aprobación crediticia y a las condiciones vigentes al momento de la operación.",
    default_currency: "ARS",
    reservation_days: 3,
    stale_days: 60,
    lead_response_hours: 24,
    installment_alert_days: 7,
    late_fee_pct_monthly: 0,
    commission_base: "margen",
    commission_default_pct: 0,
    postsale_days: [7, 30],
    consignment_conditions: "",
    sale_contract_clauses: "",
    lead_assignment: "manual",
    doc_alert_days: 30,
    consignment_default_commission_pct: 0,
    locations: ["Salón", "Depósito", "Taller"]
  },
  lists: {
    expense_categories: ["Taller y mecánica", "Repuestos", "Lavado y estética", "Neumáticos", "Traslado", "Gestoría", "Publicidad", "Chapa y pintura", "Otros"],
    general_categories: ["Alquiler", "Servicios", "Sueldos", "Impuestos y tasas", "Publicidad", "Honorarios", "Retiro de socios", "Aporte de socios", "Otros"],
    payment_methods: ["Efectivo", "Transferencia", "Cheque", "Tarjeta de débito", "Tarjeta de crédito", "Mercado Pago", "Otro"],
    lead_sources: ["Sitio web", "WhatsApp", "Instagram", "Facebook", "MercadoLibre", "Salón", "Referido", "Teléfono", "Otro"],
    lost_reasons: ["Precio", "Compró en otro lado", "Sin financiación", "No responde", "Cambió de idea", "Otro"],
    features: ["Aire acondicionado", "Dirección asistida", "Levantavidrios eléctricos", "Cierre centralizado", "ABS", "Airbags frontales", "Airbags laterales", "Control de estabilidad", "Cámara de retroceso", "Sensores de estacionamiento", "Pantalla multimedia", "Apple CarPlay / Android Auto", "Bluetooth", "Llantas de aleación", "Techo solar", "Tapizado de cuero", "Climatizador automático", "Control crucero", "Faros LED", "4x4"],
    transfer_steps: ["Informe de dominio", "Libre deuda de patentes", "Libre deuda de infracciones", "Verificación policial", "Formulario 08 firmado y certificado", "Presentación en el registro", "Título y cédula a nombre del comprador"],
    delivery_checklist: ["Saldo cancelado o plan de pagos firmado", "Documentación de transferencia preparada", "Unidad lavada y revisada", "Entrega de llaves y duplicados", "Entrega de manual y documentación", "Constancia de entrega firmada"]
  },
  messages: {
    saludo: "Hola {nombre}, te escribo de {agencia}.",
    consulta: "Hola {nombre}! Te escribo de {agencia} por tu consulta sobre el {vehiculo}. ¿Seguís interesado/a?",
    baja_precio: "Hola {nombre}! Te escribo de {agencia}: el {vehiculo} que te interesaba bajó de precio, ahora está {precio}. Mirá fotos y datos acá: {link}",
    encuesta: "Hola {nombre}! Gracias por tu compra en {agencia}. ¿Nos ayudás con una pregunta rápida sobre tu experiencia? {link}",
    unidad_nueva: "Hola {nombre}! Te escribo de {agencia}: ingresó un {vehiculo} que puede interesarte. Mirá fotos y datos acá: {link}",
    recordatorio_cuota: "Hola {nombre}, te recordamos desde {agencia}: {detalle}. Total {total}. Cualquier consulta, escribinos. ¡Gracias!",
    reserva: "Hola {nombre}, te recordamos que la reserva del {vehiculo} vence el {detalle}. ¿Avanzamos con la operación o necesitás más tiempo?",
    portal: "Hola {nombre}! Te habilitamos el acceso a tu cuenta en {agencia}. Creá tu contraseña acá: {link}"
  },
  checklist: DEFAULT_CHECKLIST,
  demo: { loaded: false }
};

function getSettings(db) {
  const rows = db.prepare("SELECT key, value FROM settings").all();
  const out = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  for (const r of rows) {
    try {
      const v = JSON.parse(r.value);
      out[r.key] = (v && typeof v === "object" && !Array.isArray(v) && out[r.key] && !Array.isArray(out[r.key])) ? { ...out[r.key], ...v } : v;
    } catch {}
  }
  return out;
}
function setSetting(db, key, value) {
  db.prepare("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .run(key, JSON.stringify(value), nowIso());
}

module.exports = {
  ROLES, PERMS, can, permsFor, VEHICLE_STATUSES, MANUAL_TRANSITIONS, PUBLIC_STATUSES, STOCK_STATUSES,
  LEAD_STATUSES, LEAD_OPEN, ORIGINS, DEFAULT_SETTINGS, DEFAULT_CHECKLIST, getSettings, setSetting
};
