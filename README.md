# Lake Motors: gestión de agencia de autos

Sistema completo para una agencia de autos en Argentina. Tiene tres partes:

- **Sitio público** (`/`): catálogo con filtros y páginas por marca, ficha de cada unidad (bajas de precio, simulador de cuotas configurable, VTV), favoritos y comparador, consultas por formulario y WhatsApp, "Vendé tu auto" con fotos, encuesta posventa y SEO.
- **Portal de clientes** (`/mi-cuenta`): cada cliente ve su cuenta corriente, cuotas, historial de pagos, avance del trámite de transferencia y, si es consignante, el estado y la liquidación de su unidad.
- **Panel interno** (`/panel`, instalable en el celular): stock y tablero de preparación, ingreso e inspección, fotos y documentos, gastos, consultas con reparto automático, clientes con detección de duplicados, reservas, ventas, boleto, transferencia, entregas, cuotas con recordatorios, recibos numerados, caja y arqueos, proveedores con cuenta corriente, tasaciones, reportes (incluido resultado mensual y NPS), agenda con calendario .ics, auditoría, ayuda y configuración.

Stack: Node.js 22 con una sola dependencia (`qrcode-generator`), SQLite (`node:sqlite`) y archivos en disco. Se despliega en Railway con un volumen persistente.

## Uso local

```bash
npm start            # http://localhost:4174  (sitio) y http://localhost:4174/panel
npm test             # pruebas de punta a punta (18 recorridos)
npm run backup       # copia de la base en DATA_DIR/backups
```

Usuario inicial, que se crea solo si la base no tiene usuarios: `admin@autos.app` / `admin1234`. Al primer ingreso, el sistema obliga a cambiar la contraseña. En producción se definen con `BOOTSTRAP_ADMIN_EMAIL` y `BOOTSTRAP_ADMIN_PASSWORD`.

Para cargar datos de prueba: **Configuración → Datos de demostración**. Todo lo que se carga queda marcado como DEMO y se elimina con un clic. También se crean `vendedor@demo.lake` y `administrativo@demo.lake`, con contraseña `demo1234`, para probar los roles.

## Railway

- El deploy es automático: cada push a `main` dispara un build con `Dockerfile` y `railway.toml`, que incluye el healthcheck `/api/health`.
- Variables: `DATA_DIR=/data`, `NODE_ENV=production`, `BOOTSTRAP_ADMIN_*`.
- Para conectar Mercado Libre: `MELI_APP_ID`, `MELI_APP_SECRET`, `MELI_REDIRECT_URI` (URL exacta `https://venta-autos-crm-production.up.railway.app/api/marketplace/callback`) y `MELI_ENCRYPTION_KEY` (cadena aleatoria larga y estable). Configurar la misma URL de retorno en la aplicación aprobada de Mercado Libre. La cuenta necesita paquete de publicaciones para vehículos. Nunca guardar credenciales en el repositorio. Opcional: `MELI_PUBLIC_URL` si las fotos públicas se sirven desde otro dominio HTTPS. Revisar estado y errores desde Panel → Mercado Libre antes de asumir que un anuncio fue pausado o publicado.
- Volumen montado en `/data`. Ahí viven `autos-crm.db`, `uploads/public` (fotos del sitio), `uploads/private` (documentos) y `backups/`.

## Roles y permisos (se aplican en el servidor)

| Rol | Puede | No puede |
|---|---|---|
| Propietario / Administrador | Todo | — |
| Personal administrativo | Stock con costos y precio mínimo, gastos, caja, cuotas, proveedores, reportes financieros y auditoría | Usuarios, configuración y respaldos |
| Vendedor | Stock (sin costo ni mínimo), clientes, sus consultas, reservas y ventas | Caja, márgenes, anular operaciones y configuración |

## Reglas de dinero

- La **venta acordada** (`sales.final_price`) no es dinero cobrado.
- El **dinero cobrado o pagado** existe solo en `movements` (caja). Una seña, un cobro de contado y una cuota son movimientos distintos vinculados a la misma venta. Se cuentan una sola vez en caja y se descuentan del saldo.
- **Saldo de una venta** = precio final + interés del plan − valor del usado − cobros + devoluciones.
- **Ganancia (resultado de gestión)** = precio final − costo de adquisición − preparación − costos de la operación (comisión, gestoría, liquidación al consignante). No es contabilidad oficial.
- En una **consignación**, el costo propio es 0: lo que se le debe al dueño es una cuenta por pagar que se genera al vender.
- Un **usado en parte de pago** entra al stock con costo igual al valor reconocido al cliente.
- No se inventan tasas, recargos ni condiciones legales. Se configuran en *Configuración → Parámetros* o en cada plan de cuotas.

## Respaldo y recuperación

1. Respaldos automáticos antes de cada migración, en `/data/backups/pre-migracion-*.db`.
2. Respaldo automático diario de la base en `/data/backups/auto-AAAA-MM-DD.db` (se conservan los últimos 14).
3. Respaldo completo descargable: *Configuración → Respaldo → Descargar respaldo completo* (`.tar.gz` con `autos-crm.db` y `uploads/` con fotos y documentos). El inicio avisa si pasaron más de 30 días sin descargarlo. Es la copia fuera de Railway.
4. También: solo la base (`.db`), copia en el servidor o `npm run backup`.
5. Para restaurar: detener el servicio, reemplazar `/data/autos-crm.db` y `/data/uploads` por los del respaldo y volver a iniciarlo.
6. Los datos de la versión anterior (JSON único) quedan intactos en la tabla `app_state` y se descargan desde *Configuración → Respaldo*.

## Estado de las integraciones

- **Operativas:** WhatsApp por enlaces wa.me (botón del sitio, contacto y recordatorios de cuotas), exportación e importación CSV, e impresión de documentos internos (ficha, inspección, resumen de venta, estado de cuenta, recibo y constancia de entrega).
- **Requieren credenciales (no implementadas):** WhatsApp Business API, correo SMTP (avisos y recuperación de contraseña por email), Mercado Libre y portales, facturación electrónica ARCA y pagos online.
- **Manuales por diseño:** informes de dominio, verificación policial, multas y VTV. Se registran con el número de comprobante; el sistema nunca los marca como verificados sin ese número.

## Estructura

```
server.js          HTTP, sesiones, seguridad, ruteo
src/db.js          migraciones versionadas (no borran datos)
src/config.js      roles, permisos, estados y configuración por defecto
src/finance.js     cálculos de costos, saldos, cuotas y rentabilidad
src/api.js         vehículos, fotos, inspecciones, gastos, clientes, consultas, tareas, tasaciones
src/api-ops.js     reservas, ventas, cuotas, caja, tablero, reportes, usuarios, respaldo, portal
src/site.js        sitio público y portal de clientes (render en el servidor)
src/demo.js        datos de demostración
panel/             panel interno (JavaScript sin frameworks)
assets/            estilos y scripts del sitio, logo e imágenes de demostración
test/e2e.test.js   pruebas de punta a punta
```
