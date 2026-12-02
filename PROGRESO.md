# PROGRESO: Lake Motors

Archivo de seguimiento entre sesiones. **Leerlo primero al retomar** y continuar desde la "Próxima tarea".

## Estado actual (último deploy: ciclo 14, verificar con list-deployments)

- **Producción:** https://venta-autos-crm-production.up.railway.app (sitio), `/panel` (panel interno) y `/mi-cuenta` (portal de clientes).
- **Railway:** proyecto `ef1e4472-…`, servicio `venta-autos-crm` (`d919265e-…`), entorno production (`1c7a8a3e-…`) y volumen `/data` de 500 MB.
  - La fuente es GitHub `gastonflori/venta-autos-crm@main`: cada push despliega.
  - Builder: Dockerfile.
- **Datos de producción:** sin unidades reales cargadas. La versión 1 tenía solo datos de prueba; se conservan en la tabla `app_state`.

## Cómo trabajar

- Desarrollo: `npm start` (puerto 4174) y `npm test` (pruebas E2E, todas deben pasar).
- Publicar desde el PC de Gastón: copiar el paquete a la carpeta del proyecto (`device_commit_files` + `tar --overwrite -xzf`) y hacer doble clic en `scripts\publicar.cmd`.
  - Toma el mensaje de `scripts\.mensaje-commit.txt` y borra lo listado en `scripts\.borrar.txt`.
  - Hace commit y push, y escribe el resultado en `publicar.log`.
- **Importante:** el push NO dispara el deploy solo (el webhook de GitHub hacia Railway no está activo). Después de cada push hay que ejecutar `connect-service-source` (repo `gastonflori/venta-autos-crm`, rama `main`) con el MCP de Railway, que despliega el último commit.
- Verificar el deploy con el MCP de Railway (`list-deployments` y `get-logs`) y abrir el sitio.
- Sin credenciales en el entorno de Claude:
  - No hay push directo a GitHub; se publica desde el PC.
  - Los respaldos de volumen de Railway requieren plan Pro.
  - No se usa la contraseña del administrador.

## Funciones terminadas y probadas (versión 2, 01/12/2026)

- Modelo relacional, migraciones versionadas con respaldo automático previo, roles admin, administrativo y vendedor con permisos aplicados en el servidor, y auditoría.
- Stock, ingreso con inspección configurable (separa dato manual, revisión interna y verificación oficial), fotos públicas y privadas ordenables con foto principal, documentos privados, gastos y rentabilidad, historial de precios, referencias de mercado, baja lógica e importación/exportación CSV.
- Sitio público con SEO, filtros, ficha, WhatsApp, consultas que llegan al panel, sitemap y robots.
- Consultas en tablero por etapas, clientes, tareas y agenda, y tasaciones.
- Reservas con seña, ventas (parte de pago, consignación, comisiones, gastos de la operación), bloqueo de doble venta, entrega con checklist y anulación.
- Cuotas con pagos parciales, cuentas por cobrar y pagar, caja con varias cuentas, transferencias, conciliación y proveedores.
- Tablero con alertas, reportes con CSV, documentos imprimibles, portal de clientes y datos de demostración que se eliminan con un clic.
- 18 pruebas E2E (`test/e2e.test.js`).

## Registro de ciclos

### Ciclo 1 (01/12/2026): acceso
- **Problema:** Gastón intentó entrar con su usuario del personal en "Mi cuenta", que es el portal de clientes.
- **Cambios:**
  - Enlace al panel desde "Mi cuenta".
  - Aclaración en el login del panel.
  - Recuperación de administrador por variable de entorno `ADMIN_PASSWORD_RESET=1`: restablece `BOOTSTRAP_ADMIN_EMAIL` con `BOOTSTRAP_ADMIN_PASSWORD`, una sola vez por combinación, y obliga a cambiar la clave.
  - Script de publicación reutilizable.
- **Probado:** reseteo (aplica una vez y no se repite) y las 18 pruebas E2E.

### Ciclo 2 (01/12/2026): ventas
- **Clientes que podrían estar interesados:** en Ficha → Consultas, coincidencias por consultas de la misma marca o modelo en los últimos 180 días y por intereses del cliente, con WhatsApp prearmado y botón "Crear oportunidad". Endpoint `/api/vehicles/:id/matches`; el vendedor solo ve sus clientes o los no asignados.
- **Texto para publicar:** versiones para Marketplace/portales e Instagram, con hashtags, botón de copiar y fotos descargables.
- **Fotos con la cámara:** botón "📷 Sacar foto" en fotos públicas, internas e inspección; aparece solo en pantallas táctiles.
- **Catálogo:** paginado de 24 unidades por página; las páginas 2 en adelante llevan noindex.
- **Cuotas:** "Recordar a todos por WhatsApp", un mensaje por cliente que agrupa sus cuotas vencidas o próximas.
- **Probado:** 19 pruebas E2E (nueva: coincidencias y paginación con 30 unidades) y prueba en navegador de escritorio y celular, sin errores de JavaScript.

### Ciclo 3 (01/12/2026): mensajes y control de dinero
- **Plantillas de WhatsApp configurables:** se editan en Configuración → Mensajes (saludo, respuesta a consulta, unidad nueva, recordatorio de cuota, invitación al portal), con variables `{nombre}`, `{agencia}`, `{vehiculo}`, `{link}`, `{detalle}` y `{total}`. Las usan todos los botones de WhatsApp del panel.
- **Comprobante de liquidación de consignación:** se imprime al pagarle al consignante (precio, retención, neto, pagado y saldo).
- **Portal del cliente:** botón "Imprimir / guardar PDF" del estado de cuenta, con estilos de impresión.
- **Tablero:** alerta de unidades disponibles con clientes que podrían estar interesados.
- **Probado:** 20 pruebas E2E (nueva: plantillas y permisos), prueba en navegador de plantillas y del comprobante de liquidación con importes verificados, y alerta en el tablero.

### Ciclo 4 (01/12/2026): posventa y documentación
- **Posventa automática:** al registrar la entrega se crean tareas "Seguimiento posventa N días", asignadas al vendedor. N se configura en Parámetros (por defecto 7 y 30).
- **Vencimientos:** migración 4 con los campos `vtv_until` y `docs_pending` en vehicles. Alertas en el tablero: VTV vencida o por vencer (días configurables) y documentación pendiente en unidades a la venta o vendidas. Nuevo filtro "Documentación / VTV" en Stock.
- **Probado:** 21 pruebas E2E (nueva: posventa con fechas exactas, alertas y filtro). Migración sobre una base existente con respaldo previo automático. Prueba en navegador: edición, ficha, filtro, alertas y configuración.

### Ciclo 5 (01/12/2026): datos de clientes
- **Importación de clientes por CSV:** detecta columnas en español, no duplica (por teléfono, email o documento) y muestra el detalle de filas omitidas o con error.
- **Exportación CSV de clientes:** solo admin y administrativo (permiso `data.export`); el vendedor no puede bajar la base.
- **Bug corregido:** los modales de resultado se abrían encima del formulario y Escape cerraba el de abajo. Ahora el resultado se muestra después de cerrar el formulario y Escape cierra solo el modal superior (también en la importación de unidades).
- **Probado:** 22 pruebas E2E (nueva: importación con duplicados y errores, exportación y permiso) y prueba en el navegador del celular. Regresión completa del flujo ingreso → inspección → fotos → publicación → consulta, sin errores.

### Ciclo 6 (01/12/2026): gestión comercial
- **Reporte de consultas:** rendimiento por vendedor (consultas, ventas, conversión y tiempo promedio de respuesta) y días promedio hasta la venta y hasta el descarte. La suma por vendedor se verifica contra el total.
- **Reservas:** botón "Avisar" con WhatsApp de vencimiento (plantilla nueva "reserva", editable).
- **Bugs corregidos en reportes:** los conteos se mostraban con formato de dinero ("$ 2" en Consultas); ahora el formato de dinero se aplica solo a filas con moneda y la conversión se muestra en %. El origen en el reporte de ventas aparecía como código interno; ahora se muestra con su etiqueta.
- **Probado:** 23 pruebas E2E y revisión en el navegador de los 6 reportes.

### Ciclo 7 (01/12/2026): reservas y celular
- **Comprobante de seña imprimible:** se ofrece al crear una reserva con seña y queda disponible en la lista de reservas.
- **Celular:** el botón de guardar queda fijo abajo en los formularios de los modales y en el formulario de ingreso, así no hace falta bajar hasta el final.
- **Probado:** reserva completa desde un celular de 390 px (botón visible sin scrollear, selector de cliente, seña y comprobante generado) y 23 pruebas E2E.

### Ciclo 8 (01/12/2026): rendimiento
- Medición con 500 unidades y 2.000 clientes (`node scripts/benchmark.js`). El tablero tardaba 778 ms porque recalculaba las coincidencias recorriendo todos los clientes por cada unidad.
- Se creó `buildMatchIndex`: un índice que se arma una vez por pedido y se reutiliza en el tablero y en la ficha.
- **Resultado:** tablero 78 ms; stock, clientes, catálogo y reportes por debajo de 110 ms.
- **Probado:** 23 pruebas E2E y benchmark.

### Ciclo 9 (01/12/2026): catálogo
- **Bug encontrado en producción:** parámetros desconocidos en la URL (`utm_source`, `fbclid` de campañas de Meta) contaban como filtros. El catálogo mostraba "Filtros (1)" y marcaba la página como noindex. Ahora solo cuentan los filtros reales y la paginación conserva solo parámetros válidos.
- **Probado:** 24 pruebas E2E (nueva: parámetros de campaña). En producción, los 4 deploys del ciclo arrancaron sin errores en los logs.

### Ciclo 10 (01/12/2026): confianza y control en el salón
- **Investigación:** sistemas como MotorDesk registran quién manejó cada unidad y cuándo, y otros ofrecen fichas imprimibles para el parabrisas ("window stickers").
- **Registro de pruebas de manejo:** migración 5, tabla `test_drives`, índice único de una prueba en curso por unidad.
  - Conductor, DNI, licencia y vencimiento; rechaza licencias vencidas.
  - Km de salida y regreso: valida que el regreso no sea menor y que no haya más de 300 km de diferencia; actualiza el km de la unidad.
  - Novedades al regreso: exigen descripción y crean una tarea de revisión.
  - La oportunidad pasa a "visita", la actividad queda en el cliente y se cierra la tarea de prueba pendiente.
  - Alerta en el tablero (alta si la unidad está afuera hace más de 2 h), pestaña Agenda → Pruebas de manejo, botón en la ficha y constancia imprimible para firmar.
- **Ficha de parabrisas imprimible (A4):** precio grande, datos clave, VTV, garantía y dirección web de la unidad.
- **VTV en la ficha pública:** solo si está vigente; se puede desactivar en Sitio público.
- **Bugs corregidos (horario):**
  - Las horas por defecto (entrega, salida de prueba, inspección) se guardaban en UTC; ahora se usa la hora local de Argentina (`U.nowLocal()`).
  - El panel mostraba las marcas de tiempo del sistema (UTC) 3 horas adelantadas; ahora `L.dt` y `L.date` las convierten.
- **Bloqueo:** no se pudo incorporar una librería de QR descargada; el sistema de permisos bloqueó el agregado de código de terceros. La ficha muestra la dirección web en texto.
- **Probado:** 25 pruebas E2E (nueva: VTV pública sin datos internos y ciclo completo de prueba de manejo con validaciones), prueba en celular de salida y regreso y en escritorio de la ficha de parabrisas, y regresión de las 37 pantallas sin errores.

### Ciclos 11 a 13 (01/12/2026)
- **QR en la ficha de parabrisas:** dependencia `qrcode-generator` (MIT) declarada en package.json, con `npm ci` en el Dockerfile. Ruta `/qr.svg?p=/autos/<slug>`, que solo acepta rutas de fichas para evitar abusos.
- **Acciones rápidas en Stock (menú ⋯ por fila):** abrir ficha, fotos, copiar enlace público, compartir por WhatsApp y cambiar estado (con la confirmación de publicación incompleta). Probado en celular de 390 px.
- **Arqueo de caja:** migración 6, tabla `cash_counts`. Botón "Arqueo" por cuenta: compara lo contado con el saldo del sistema y muestra la diferencia en vivo. Ajuste opcional con movimiento "Ajuste de arqueo", que exige motivo. Historial de arqueos. Solo usuarios con `cash.write`.
- **Aviso de saldo insuficiente:** un egreso que dejaría una cuenta en negativo (pago de gasto o liquidación, egreso general, transferencia, devolución de seña) pide confirmación explícita. Lo descubrió la prueba del arqueo: la cuenta Banco demo había quedado en −16,7 M sin aviso.
- **Bug corregido:** el atributo `data-count` del botón Arqueo chocaba con los contadores del menú lateral; se renombró a `data-arqueo`.
- **Probado:** 27 pruebas E2E (nuevas: QR, arqueo y confirmación de fondos sin gastos a medias), prueba en navegador del arqueo y del aviso de fondos, y regresión de las 37 pantallas.

### Ciclo 14 (01/12/2026): consignaciones
- **Acuerdo de consignación imprimible** desde la ficha (solo usuarios que ven costos). Incluye los datos del consignante, la unidad (dominio, VIN, motor, km), el precio de publicación, el neto o la comisión, la vigencia, las condiciones particulares y las condiciones generales configurables en Parámetros. Por defecto van vacías: el sistema no agrega cláusulas propias.
- **Bug corregido:** el chip "En preparación" de Stock no se resaltaba al llegar con `status=preparacion`.
- **Deploy de los ciclos 11 a 13 verificado:** build con `npm ci` OK, chequeo de salud OK y migración 6 aplicada con respaldo previo.
- **Bloqueo:** el control de permisos de la sesión rechazó la creación de una tarea programada que continuara los ciclos cada 4 horas. Se sigue trabajando dentro de la sesión.
- **Probado:** 27 pruebas E2E e impresión del acuerdo con condiciones configuradas en el navegador.

## Tareas priorizadas

1. Recibos con numeración correlativa propia (hoy usan el id del movimiento) y reimpresión desde Caja.
2. Paginar `/api/vehicles` en el panel si el stock supera las 2.000 unidades.
3. Integraciones que requieren credenciales (bloqueadas): WhatsApp Business API, SMTP, Mercado Libre, ARCA y respaldo del volumen de Railway (plan Pro).

## Próxima tarea exacta

Ciclo 15: botón "Recibo" en cada ingreso de Caja vinculado a un cliente (seña, cobro de venta, cuota), que reimprima el recibo interno con el saldo de la operación a esa fecha. Hoy solo se imprime desde la ficha de la venta.
