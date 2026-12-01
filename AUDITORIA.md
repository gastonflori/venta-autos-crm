# Auditoría y decisiones (versión 2)

## Estado encontrado (versión 1, commit 69e9b8e)

- Servidor Node.js mínimo y una SPA de 280 KB (`app.js`). Toda la información se guardaba como **un único JSON** (`GET/PUT /api/state`).
- **Riesgos:**
  - Cualquier usuario logueado descargaba todo, incluidos costos y márgenes, y podía sobrescribirlo todo.
  - Si dos personas guardaban a la vez, se perdían cambios.
  - Había un solo rol y ningún permiso en el servidor.
- Las fotos se guardaban en base64 dentro del JSON.
- No había sitio público, formulario de consultas, pruebas ni historial de cambios por registro.
- El frontend inyectaba datos ficticios mezclados con los reales. Las relaciones eran por nombre de texto.
- Había dobles conteos posibles: se registraba "Venta precio total" como ingreso, además de la seña.
- El servidor publicaba sus propios archivos (`/server.js`) y `/api/health` mostraba la ruta de la base.
- Railway: un servicio vinculado a GitHub (`main`) y un volumen de 500 MB en `/data`. La base estaba bien ubicada en el volumen.
- El propietario confirmó que los datos eran de prueba.

## Qué se conservó

- El stack (Node + SQLite + Railway), las tablas `users` y `sessions`, con usuarios y contraseñas compatibles, y el formato de hash.
- La identidad Lake Motors: logo y colores rojo y negro.
- El catálogo de marcas y modelos (`data/vehiculos-ar.json`).
- Las ideas funcionales de la v1: peritaje, cuenta corriente, recibos, consignaciones y pedidos.
- La tabla `app_state` queda intacta como respaldo y se puede descargar.

## Funciones de referencia en sistemas de gestión de concesionarias, y qué se incorporó

| Función habitual en DMS | Estado |
|---|---|
| Inventario con estados y "días en stock" / alertas de rotación | ✅ |
| Reacondicionamiento: tareas, costos por unidad, impacto en el margen | ✅ |
| Checklist de recepción con fotos y documentos | ✅ (configurable; separa dato manual, revisión interna y verificación oficial) |
| Legajo del vehículo (documentos) y del cliente | ✅ (privado) |
| CRM: consultas web, tablero por etapas, seguimientos, tiempo de respuesta | ✅ |
| Agenda de visitas y pruebas de manejo | ✅ |
| Tasación de usados y conversión a stock | ✅ |
| Comparación de precios con referencias de mercado | ✅ (manual) |
| Historial de cambios de precio | ✅ |
| Reservas con seña, vencimiento y prórroga | ✅ |
| Venta con parte de pago, comisiones y liquidación de consignaciones | ✅ |
| Financiación propia: plan de cuotas, pagos parciales, mora | ✅ (tasas y recargos configurables, sin valores inventados) |
| Cuentas por cobrar y por pagar, proveedores, varias cajas, conciliación | ✅ |
| Checklist de entrega y constancia imprimible | ✅ |
| Garantía y compromisos posventa | ✅ (en la venta, con tareas de posventa) |
| Reportes: ventas, rotación, inversión inmovilizada, embudo, comisiones | ✅ con CSV |
| Portal de clientes con estado de cuenta | ✅ |
| Publicación multicanal (Mercado Libre, etc.) | ⏳ Requiere app y OAuth del portal |
| Mensajería automática (WhatsApp API, email) | ⏳ Requiere credenciales |
| Facturación electrónica | ⏳ Requiere integración con ARCA |
| Varias sucursales | ✅ Básico: ubicaciones configurables |
