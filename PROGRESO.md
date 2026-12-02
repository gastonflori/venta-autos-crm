# PROGRESO: Lake Motors

Archivo de seguimiento entre sesiones. **Leerlo primero al retomar** y continuar desde la "Próxima tarea".

## Estado actual (código hasta ciclo 53; verificar último deploy con Railway)

- **Producción:** https://venta-autos-crm-production.up.railway.app (sitio), `/panel` (panel interno) y `/mi-cuenta` (portal de clientes).
- **Railway:** proyecto `ef1e4472-…`, servicio `venta-autos-crm` (`d919265e-…`), entorno production (`1c7a8a3e-…`) y volumen `/data` de 500 MB.
  - La fuente es GitHub `gastonflori/venta-autos-crm@main`. El webhook no dispara deploy automáticamente: después del push ejecutar `connect-service-source` en Railway.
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

### Ciclo 53 (02/12/2026): investigación y experiencia pública
- Investigación comparativa documentada en `INVESTIGACION_CRM.md`: DealerCenter, Cars.com, Autotrader, Kavak, Autocosmos y Mercado Libre; prioridades de calidad editorial, seguimiento y medición sin inventar garantías ni financiación.
- Portada renovada con imagen de una unidad publicada cuando tiene foto pública; si no hay fotos, composición gráfica con el nombre configurado. Búsqueda, catálogo y tasación más visibles.
- Tarjetas, ficha, filtros, encabezado y navegación móvil con presentación más clara. Los filtros activos se pueden retirar uno por uno conservando los otros, y el orden responde al cambio del selector.
- Prueba E2E de portada, enlace a ficha, filtros conservados y nuevo CSS; benchmark de catálogo sintético. Revisar visualmente en navegador real antes del cierre del despliegue.

### Ciclo 54 (02/12/2026): revisión de contenido en producción
- La portada real tenía una unidad publicada sin foto pública ni precio, pero el texto predeterminado afirmaba que había fotos, precios y documentación en regla. Se cambiaron los textos predeterminados por afirmaciones verificables; las instalaciones anteriores con esos textos exactos reciben una versión neutral sin sobrescribir personalizaciones del administrador.
- Los chips de filtro ya no arrastran parámetros vacíos al quitar un filtro. Pruebas E2E y revisión de sitio en navegador.

### Ciclo 55 (02/12/2026): respaldo antes de cargar datos reales
- Confirmado con Railway: el servicio usa volumen persistente `/data` de 500 MB; no tiene snapshots ni programación de copias nativas. La creación de una copia nativa respondió que requiere un workspace Pro. Las copias diarias de la base se guardan dentro del mismo volumen, por lo que no son una copia separada.
- La sección Configuración → Respaldo explica rutas, alcance y riesgo, muestra cuándo se solicitó la última descarga completa y pide verificar el archivo fuera de Railway. El tablero recuerda descargarlo cada 7 días cuando hay datos reales.
- El `.tar.gz` completo incluye SQLite, fotos y documentos; la prueba E2E lo extrae y compara una foto byte a byte. Para automatizar una copia externa haría falta configurar almacenamiento adicional (por ejemplo S3), con credenciales y costo de almacenamiento.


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

### Ciclo 15 (02/12/2026): recibos desde Caja
- **Recibo reimprimible** en cada ingreso de Caja vinculado a un cliente, una venta o una reserva (seña, cobro, cuota), además de la ficha de la venta.
- Nueva ruta `GET /api/movements/:id/receipt` (permiso `deals.read`; los ingresos sin operación requieren `cash.read`). Calcula el **saldo de la operación a la fecha del cobro** (cobros hasta ese movimiento inclusive, menos devoluciones) y lo muestra junto al saldo actual si cambió después. Incluye cuota, reserva, unidad, DNI del cliente y aviso si el pago fue en otra moneda. Rechaza egresos.
- **Probado:** prueba E2E nueva (saldo del primer y del último cobro, cuota, egreso rechazado, 404) y prueba en navegador desde Caja (seña) y desde la venta (saldo a la fecha distinto del actual).

### Ciclo 16 (02/12/2026): bajas de precio
- **Investigación:** los portales y sitios de concesionarias destacan las rebajas ("price drop") con el precio anterior tachado, y los CRM avisan a los interesados cuando baja el precio de la unidad que consultaron.
- **Sitio público:** etiqueta "Bajó de precio" y precio anterior tachado en la tarjeta y en la ficha cuando el precio bajó dentro de los últimos N días (por defecto 30). Se toma el precio anterior más alto del historial en la misma moneda y solo si supera al actual. Filtro "Solo los que bajaron de precio" (`rebajados=1`), visible solo si hay alguna rebaja. Se puede desactivar y ajustar los días (1 a 180) en Configuración → Sitio público. Respeta "Mostrar precios".
- **Panel:** al bajar el precio desde la ficha se abre la lista de interesados (consultas abiertas por la unidad más clientes con intereses compatibles) con botón de WhatsApp por cliente. El mensaje usa la nueva plantilla configurable `baja_precio` (con `{precio}`) y queda registrada una actividad en el cliente.
- **Probado:** prueba E2E nueva (rebaja visible, filtro, una suba la quita, desactivar, validación de días, plantilla) y prueba en navegador: cambio de precio, modal con 2 interesados, botón marcado como enviado, catálogo filtrado y ficha en celular.
- **Bloqueo:** la PC quedó desconectada del puente, así que el ciclo 14 (ya extraído en la carpeta del repo) y los ciclos 15 y 16 todavía no se publicaron. No hay otra vía de push: la cuenta de GitHub no está vinculada a esta sesión.

### Ciclo 17 (02/12/2026): recibos numerados e historial de pagos
- **Migración 7 (`recibos_numerados`):** tabla nueva `receipts`, sin tocar datos existentes. Respaldo automático previo como en todas las migraciones.
- **Numeración correlativa propia:** al emitir un recibo por primera vez se le asigna el próximo número (N° 000001, 000002…) y queda en la auditoría. Al reimprimirlo conserva el número y sale marcado como **DUPLICADO** con la fecha de emisión original; se cuenta cada impresión. Un movimiento anulado no emite recibo. Se borra junto con la demo.
- **Historial de pagos en la ficha del cliente:** señas, cobros, cuotas y devoluciones de todas sus operaciones, con el número de recibo o el botón "Emitir".
- **Probado:** prueba E2E nueva (correlatividad entre usuarios, duplicado, conteo, auditoría, historial) y prueba en navegador: emitir original, reimprimir duplicado, el botón pasa a mostrar el número, borrar la demo con recibos emitidos.

### Ciclo 18 (02/12/2026): "Vendé tu auto" (pedido de tasación online)
- **Investigación:** los sitios de concesionarias suelen tener un formulario de "tomamos tu usado / cotizá tu auto" con fotos, que alimenta las tasaciones y genera oportunidades de venta con parte de pago.
- **Sitio público:** página `/vende-tu-auto` (en el menú, el pie, el inicio y como enlace en cada ficha publicada, que precarga "parte de pago" de esa unidad). Marca con sugerencias del catálogo de marcas, modelo, versión, año, km, dominio opcional, intención (vender o parte de pago), comentarios y hasta 6 fotos que el navegador achica antes de enviar. Incluida en el sitemap; anti-spam con campo trampa y límite de envíos por IP. Se puede desactivar en Configuración → Sitio público.
- **Panel:** cada pedido crea (o reutiliza) el cliente, una tasación "pendiente" con la etiqueta "Pedido web", las fotos como archivos privados, una oportunidad nueva con origen "Tasación web" (vinculada a la unidad si vino desde una ficha), una actividad y una tarea de prioridad alta para responder. La lista de tasaciones muestra las fotos, los comentarios del cliente y un botón de WhatsApp.
- **Corrección preventiva (caché):** el panel y el sitio pedían los JS/CSS con `?v=2` fijo y caché de 1 hora, así que después de un deploy el navegador podía seguir usando archivos viejos contra una API nueva. Ahora la versión es un hash del contenido calculado al arrancar.
- **Menú del sitio en celular:** entra en una sola línea con el nuevo enlace.
- **Probado:** 2 pruebas E2E nuevas (validaciones, fotos privadas, oportunidad, tarea, honeypot, desactivación, versión de estáticos) y prueba en navegador de celular: carga de 3 fotos con vista previa, validación de nombre, envío y visualización en Tasaciones y Consultas del panel.

### Ciclo 19 (02/12/2026): seguimiento de pedidos de tasación
- **Alerta en el inicio** (prioridad alta) con la cantidad de pedidos de tasación web pendientes; lleva a Tasaciones filtrado por "Pedidos web sin responder". La alerta desaparece cuando la tasación cambia de estado.
- **Ingreso a stock:** al convertir una tasación, las fotos que mandó el cliente pasan a la unidad como **fotos internas** (no se publican solas) y queda registrado en la auditoría.
- **Probado:** prueba E2E nueva (alerta, conversión con 2 fotos internas, ninguna pública, acceso anónimo rechazado, alerta resuelta) y recorrido en navegador desde la alerta del inicio hasta la lista filtrada.

### Ciclo 20 (02/12/2026): recorrido de vendedor y administrativo en celular
- **Auditoría:** con los usuarios demo se recorrieron 21 pantallas por rol en 390 px buscando errores de JavaScript, respuestas de error de la API y desbordes horizontales. Sin errores de JS ni desbordes.
- **Botón flotante "+" en celular:** el botón "+ Nuevo" estaba oculto en pantallas chicas, así que un vendedor no tenía acceso rápido a crear consulta, cliente, reserva, venta o tarea. Ahora hay un botón flotante con las mismas opciones según permisos.
- **Mensajes claros:** una sección fuera del rol muestra "Esta sección no está disponible para tu rol" (antes, "No se pudo cargar" con un botón Reintentar inútil). Un registro inexistente muestra "No encontramos lo que buscabas".
- **Probado:** recorrido en navegador de celular como vendedor (botón flotante, opciones según permisos, formulario de consulta con botón Guardar visible, mensajes de rol y de registro inexistente) y 33 pruebas E2E.

### Ciclo 21 (02/12/2026): resultado mensual
- **Reporte "Resultado mensual"** (solo usuarios con permiso financiero): por mes y moneda, unidades vendidas, ventas, ganancia de las ventas (precio − costo de la unidad, preparación, comisión y gastos de la operación), margen %, gastos generales y resultado. Totales, gráfico de gastos generales por categoría y exportación CSV.
- **Sin doble conteo:** los gastos generales salen de las cuentas a pagar de tipo general (por fecha del gasto) más los egresos de caja sueltos. Lo pagado por unidades u operaciones ya está dentro de la ganancia de cada venta. No cuentan como gasto las transferencias internas, retiros y aportes de socios ni las devoluciones a clientes; la pantalla lo aclara. Las ventas sin costo comparable (otra moneda) se informan aparte.
- **Probado:** prueba E2E nueva (permiso, coincidencia con el reporte de ventas, exclusión de retiros, cálculo del resultado, CSV) y vista en navegador con la demo.

### Ciclo 22 (02/12/2026): próximos 7 días y checklist de entrega
- **"Próximos 7 días" en el inicio** (reemplaza "Agenda próxima"): en una sola lista agrupada por día (Atrasado, Hoy, Mañana, día de la semana) muestra tareas y entregas con hora, vencimientos de reservas, cuotas a cobrar con su saldo, VTV y consignaciones que vencen. Cada ítem lleva a su ficha. El vendedor ve sus tareas y las sin asignar; cuotas y reservas según permisos.
- **Bug corregido (checklist de entrega):** al registrar la entrega, las tareas del checklist quedaban pendientes para siempre y aparecían como atrasadas en la agenda y en las alertas. Ahora el formulario de entrega muestra el checklist tildado; lo que se destilda queda pendiente y el resto se marca como hecho. La demo también las cierra.
- **Probado:** prueba E2E nueva (ventana de 7 días, hora, orden) y ampliada (entrega con un ítem destildado, sin tocar tareas de otra venta), y en navegador: venta nueva, entrega con 6 ítems y uno destildado.

### Ciclo 23 (02/12/2026): carga de una unidad desde el celular
- **Recorrido real en 390 px:** ingreso de una Amarok (origen, datos, dominio escrito "ad 123 bc" que se normaliza a AD123BC, costo y precio), guardado, 4 fotos subidas desde la galería, botón de cámara visible y ficha resumen. Sin errores de JavaScript ni de la API; el recorrido completo lleva unos 9 segundos automatizado.
- **Fricción detectada:** la publicación quedaba bloqueada por "Descripción comercial muy corta". Se agregó el botón **"Armar descripción con los datos"** en el formulario de la unidad: arma un borrador solo con lo cargado (versión, año, km, motor, combustible, transmisión, tracción, carrocería, color, equipamiento y garantía) sin agregar afirmaciones que el sistema no puede verificar. Pide confirmación antes de reemplazar un texto existente.
- **Probado:** recorrido completo en navegador de celular con el borrador generado; la ficha deja de marcar la publicación como incompleta. 35 pruebas E2E.

### Ciclo 24 (02/12/2026): trámite de transferencia
- **Investigación:** los sistemas de concesionarias argentinas siguen la transferencia como un circuito propio (informe de dominio, libres deuda, verificación policial, 08, registro, título y cédula) y es una de las consultas más frecuentes del comprador.
- **Migración 8 (`tramite_de_transferencia`):** tabla nueva `transfer_steps`, sin tocar datos existentes.
- **Checklist por venta:** cada venta nueva crea los pasos configurados en Configuración → Listas (editables). Las ventas anteriores tienen el botón "Iniciar checklist". Cada paso tiene estado (pendiente, en trámite, listo, no aplica), vencimiento o turno y nota; el cambio de estado queda en la auditoría. La tarjeta muestra el avance y aclara que es un registro interno, no una verificación oficial.
- **Seguimiento:** filtro "Transferencia sin terminar" en Ventas, avance x/y en la lista y alerta en el inicio para ventas de hace más de 30 días con pasos pendientes.
- **Portal del cliente:** el comprador ve el avance del trámite paso a paso (sin las notas internas).
- **Probado:** prueba E2E nueva (creación automática, sin duplicados, validación de estado, filtro, alerta, portal sin notas, auditoría) y en navegador: cambio de estado en la venta, nota y fecha, y vista del portal en celular. 36 pruebas E2E.

### Ciclo 25 (02/12/2026): rendimiento con volumen
- **Benchmark ampliado** (`scripts/benchmark.js`, base temporal): 2.000 unidades, 5.000 clientes, 666 ventas con planes de 12 cuotas y 20.000 movimientos.
- **Problema grave detectado:** con ese volumen el inicio tardaba **26 s**, Clientes 12 s, Cobranzas 12 s, Ventas 8,7 s y los reportes de ventas y resultado 11 s. Faltaban índices en las columnas que usan los cálculos de saldo (cuotas por plan, cobros por cuota, gastos por venta, movimientos por cliente, etc.).
- **Migración 9 (`indices_de_rendimiento`):** solo agrega 21 índices (`CREATE INDEX IF NOT EXISTS`), sin cambiar datos. Resultado: inicio 0,59 s (44 veces más rápido), Clientes 0,42 s, Cobranzas 0,24 s, Ventas 0,18 s, Cuotas 0,07 s, reportes 0,22 s. Sitio público y fichas por debajo de 45 ms.
- **Probado:** benchmark antes y después, perfil de CPU (el tiempo restante está en los cálculos de saldo por venta, aceptable a este volumen) y 36 pruebas E2E.

### Ciclo 26 (02/12/2026): respaldos
- **Motivo:** los respaldos del volumen de Railway requieren plan Pro y la descarga existente solo incluía la base, sin fotos ni documentos.
- **Respaldo completo descargable** (`/api/backup/full`, solo administrador): `.tar.gz` estándar con `autos-crm.db` (copia consistente con `VACUUM INTO`) y `uploads/` (fotos públicas, documentos y fotos privadas). Se genera en streaming, sin cargar todo en memoria. Queda en la auditoría.
- **Recordatorio:** el inicio avisa al administrador si nunca descargó un respaldo completo o si el último tiene más de 30 días (solo cuando hay datos reales cargados).
- **Respaldo automático diario** de la base en el volumen (`auto-AAAA-MM-DD.db`), una vez por día, con rotación de 14. No toca los respaldos previos a migraciones ni los manuales.
- Instrucciones de restauración actualizadas en la pantalla de Respaldo y en el README. Índice nuevo para la consulta del recordatorio (dentro de la migración 9, que todavía no se aplicó en producción).
- **Probado:** prueba E2E nueva (permiso, extracción con `tar`, la base del respaldo abre y coincide, fotos y documentos idénticos byte a byte, recordatorio que desaparece, rotación y no repetición en el día) y arranque real del servidor con las 9 migraciones y chequeo de salud.

### Ciclo 27 (02/12/2026): simulador de cuotas en la ficha
- **Revisión previa:** la recuperación de acceso del personal ya estaba resuelta (el administrador asigna una clave temporal que obliga a cambiarla y cierra las sesiones; un usuario desactivado no puede usar sesiones abiertas), así que se eligió otra mejora.
- **Investigación:** los sitios de concesionarias argentinas muestran "Calculá tu cuota" con los coeficientes que informa el banco o la financiera con la que trabajan.
- **Simulador configurable:** en Configuración → Parámetros se cargan los planes (nombre; cuotas; coeficiente; anticipo mínimo %) y la aclaración. **Sin planes cargados no se muestra**: el sistema no trae tasas propias. Solo aparece en unidades publicadas en pesos y con precios visibles.
- En la ficha: anticipo editable, elección del plan, cuota calculada (monto financiado × coeficiente), aviso de anticipo mínimo y botón "Consultar con este plan" que agrega el detalle al mensaje de consulta.
- **Probado:** prueba E2E nueva (oculto sin planes, validación de cuotas y coeficiente con coma decimal, guardado, visible con planes, se oculta al vaciarlos) y en celular: guardado desde el panel, cálculo, anticipo mínimo, cambio de plan y mensaje de consulta.

### Ciclo 28 (02/12/2026): páginas de marca para SEO local
- **Páginas `/autos/marca/<marca>`** (por ejemplo `/autos/marca/toyota`): catálogo filtrado con título "Toyota usados en {ciudad} | {agencia}", descripción propia y URL canónica; la primera página se indexa, las siguientes y las combinaciones con otros filtros no. Paginación dentro de la marca y 404 si la marca no tiene unidades publicadas.
- **Enlaces internos:** el catálogo muestra las marcas disponibles con su cantidad, la ruta de migas de cada ficha apunta a la página de la marca y el sitemap incluye todas las marcas con stock.
- **Probado:** prueba E2E nueva (título, canónica, indexación, paginación, 404, enlaces, sitemap, migas) y recorrido en celular desde el catálogo a la página de marca.

### Ciclo 29: favoritos y comparador en el sitio
- **Favoritos sin cuenta:** botón ♡ en cada tarjeta y "♡ Guardar" en la ficha. La lista (hasta 12) se guarda solo en el navegador del visitante; aparece un acceso flotante "♡ N guardados".
- **`/favoritos`:** muestra las unidades guardadas que siguen publicadas (descarta las que ya no existen) y permite elegir 2 o 3 para comparar.
- **`/comparar`:** tabla lado a lado con foto, precio, año, km, combustible, transmisión, motor, carrocería, puertas, tracción, color y equipamiento (✓ por ítem), con botón "Consultar" por unidad. Primera columna fija para celular. Nunca muestra datos internos.
- Ambas páginas son `noindex` y están excluidas en robots.txt.
- **Probado:** prueba E2E nueva (solo unidades públicas, máximo 3 columnas, mínimo 2, sin datos internos, robots) y recorrido en celular: guardar 3, abrir favoritos, comparar y quitar uno.

### Ciclo 30: accesibilidad
- **Auditoría automática con axe-core** (reglas WCAG 2 A y AA, herramienta usada solo para probar, no se agregó al proyecto) sobre 13 pantallas del panel con la demo y 7 páginas del sitio en celular.
- **Hallazgos corregidos:** botones de WhatsApp verdes con contraste insuficiente (texto blanco sobre #1fa855, 2,9:1) → verde #15803d (5:1) en panel y sitio; texto "Sin foto" de las miniaturas con poco contraste; enlaces dentro de texto y tablas que se distinguían solo por el color (ahora subrayados, salvo menús y pestañas); tablas con desplazamiento horizontal que no se podían recorrer con teclado (ahora enfocables y con nombre).
- **Foco visible:** contorno rojo de 3 px en enlaces, botones y campos del sitio (antes no había estilo propio) y del panel, incluidas las filas de tabla navegables con Enter.
- **Resultado:** 0 infracciones en la segunda pasada. Navegación con Tab verificada en "Vendé tu auto" (enlace "Saltar al contenido" primero y foco visible en cada paso). 40 pruebas E2E.

### Ciclo 31: cuenta corriente de proveedores
- **Ficha del proveedor** (`#/proveedor/:id`, desde Caja → Proveedores, para administrativo y administrador): gastos (debe) y pagos (haber) con saldo acumulado por moneda, vencimientos, unidad y venta vinculadas, totales, WhatsApp, impresión y exportación CSV.
- Los datos salen de los gastos y pagos ya registrados (no hay carga nueva) y el saldo coincide con el de la lista de proveedores.
- **Probado:** prueba E2E nueva (permisos, debe/haber/saldo, orden, coincidencia con la lista, CSV) y recorrido en navegador con la demo.

### Ciclo 32: consignación de punta a punta
- **Recorrido completo** con datos nuevos: alta en consignación con dueño, vencimiento y comisión del 10 %, publicación, venta, liquidación automática (precio − comisión) y pago parcial al consignante. Los cálculos ya estaban bien; faltaba visibilidad para el dueño.
- **Ficha del cliente consignante:** sus unidades con estado, vencimiento de la consignación (mientras está a la venta), monto de la liquidación, cuánto falta pagarle y botón "Pagar" que registra el egreso en caja y ofrece imprimir el comprobante de liquidación.
- **Portal del consignante:** sección "Mis unidades en consignación" con el estado (en preparación, publicada con su precio, reservada, vendida), la liquidación, lo cobrado y lo que le falta cobrar. No muestra comisión, costos ni datos internos. Si no compró nada, el portal no dice "no tenés operaciones" sino "no tenés compras registradas".
- **Probado:** prueba E2E nueva (estados en el portal, liquidación 10.800.000 con pago parcial, sin datos internos) y recorrido en navegador: ficha del cliente, modal de pago y portal en celular.

### Ciclo 33: recordatorios de cuotas con registro
- **Botón "Recordar por WhatsApp (N)"** en el plan de cuotas de la venta, con todas las cuotas vencidas o por vencer (según los días de aviso configurados) en un solo mensaje con la plantilla `recordatorio_cuota`.
- **Registro automático:** cada recordatorio abierto (desde la venta, desde Cuotas o desde el envío masivo) queda como actividad "whatsapp" en el historial del cliente.
- **"Avisado dd/mm hh:mm"** en la lista de cuotas impagas, para no repetir avisos el mismo día ni olvidarse de alguien.
- **Probado:** prueba E2E nueva (último aviso por cliente e historial) y en navegador: botón en la venta, apertura de WhatsApp y marca "Avisado" en Cuotas.

### Ciclo 34: búsqueda global más tolerante
- **Antes:** "ana ferreyra" no encontraba a "Ana Demo Ferreyra", "gomez" no encontraba "Gómez", y un teléfono escrito sin formato o con 0342 15 no encontraba al cliente.
- **Ahora** los clientes se buscan sin acentos, por palabras sueltas en cualquier orden, por teléfono comparando los últimos 7 dígitos (sirve con +54 9, 0342 15, guiones o espacios) y por DNI sin puntos. El DNI solo se devuelve a quien tiene permiso para verlo.
- **Recibos:** escribir "12", "000012" o "recibo 12" muestra el recibo N° 000012 con cliente, importe y fecha, y lleva a la venta o al cliente.
- **Probado:** prueba E2E nueva (acentos, palabras, teléfono con y sin prefijos, DNI, falsos positivos, recibos) y en celular: el buscador es visible, muestra resultados y al tocar uno navega y se cierra.

### Ciclo 35: clientes duplicados y fusión
- **Detección** (Clientes → "Posibles duplicados", administrativo y administrador): agrupa fichas con el mismo teléfono (últimos 7 dígitos, tolera +54 9 y 0342 15), el mismo DNI/CUIT (solo dígitos, reconoce el DNI dentro de un CUIT) o el mismo email. Muestra ventas, reservas y consultas de cada ficha y sugiere conservar la que tiene más historia.
- **Fusión segura** en una transacción: mueve consultas, actividades, tareas, reservas, ventas, planes, movimientos, liquidaciones, tasaciones, pruebas de manejo, documentos y acceso al portal a la ficha elegida; completa sus datos vacíos y suma notas e intereses. El duplicado **queda dado de baja, no se borra**, con una nota que indica a qué ficha se fusionó. La auditoría guarda la ficha original completa y los ids movidos de cada tabla, para poder revertir a mano si hiciera falta.
- **Probado:** prueba E2E nueva (permiso, detección con distinto formato de teléfono, rechazo de fusión consigo mismo y doble fusión, datos completados, registros movidos, baja lógica, auditoría) y en navegador: modal, confirmación y lista resultante.

### Ciclo 36: evitar duplicados desde el origen
- Al crear un cliente (panel, consulta web, tasación web, importación) y al editar su teléfono, email o documento, se usa el mismo criterio que la detección: últimos 7 dígitos del teléfono, DNI/CUIT solo dígitos y email sin mayúsculas. Al editar se avisa y se puede confirmar igual.
- **Probado:** prueba E2E nueva (teléfono con 0342 15, DNI con puntos, edición con confirmación, edición sin cambios de contacto).

### Ciclo 37: tablero de preparación
- **Investigación:** herramientas como Rapid Recon miden cuánto tarda cada unidad desde que entra hasta que está a la venta, porque cada día parada es costo.
- **Tablero** (`#/preparacion`, botón en Stock): columnas Ingresadas → En revisión → En preparación → Listas para publicar. Cada tarjeta muestra días en el estado actual (en rojo si pasa de 7), días desde el ingreso, tareas abiertas y atrasadas, fotos públicas, resultado de la inspección, costo de preparación (solo a quien ve costos) y lo que falta para publicar; un botón la pasa al estado siguiente (con la misma validación de publicación). Arriba, el promedio de días del ingreso a la publicación de los últimos 90 días. En celular las columnas se deslizan.
- **Probado:** prueba E2E nueva y recorrido en navegador (avance de estado desde el tablero).

### Regresión completa (02/12/2026)
- Recorrido automatizado de 58 pantallas del panel en escritorio y en celular (116 visitas, incluidas todas las pestañas de la ficha, reportes y configuración), las 7 acciones rápidas de "Nuevo" en ambos tamaños y 18 páginas del sitio. **Sin errores de JavaScript ni respuestas de error.** 47 pruebas E2E pasando.
- Nota: el primer intento colgaba por un error del script de prueba (esperaba que se cerrara el modal), no de la aplicación.

### Ciclo 38: encuesta de satisfacción posventa
- **Investigación:** plataformas para concesionarias argentinas (por ejemplo Redoo) automatizan encuestas de satisfacción por WhatsApp después de la compra.
- **Migración 10 (`encuestas_de_satisfaccion`):** tabla nueva `surveys`.
- En la venta entregada, "Enviar encuesta por WhatsApp" genera un enlace único (vence en 30 días) y abre WhatsApp con la plantilla configurable `encuesta`. El cliente responde sin cuenta en `/encuesta` (0 a 10 + comentario, una sola vez, apto celular). La respuesta queda en la venta y en el historial del cliente; **un 6 o menos crea una tarea de prioridad alta** para el vendedor. El reporte de Ventas muestra el NPS, el promedio y la cantidad de respuestas.
- **Probado:** prueba E2E nueva (enlace inválido, puntaje fuera de rango, una sola respuesta, tarea por puntaje bajo, NPS) y recorrido real: botón en la venta → WhatsApp con el enlace → respuesta en celular → resultado en la venta.

### Ciclo 39: imagen para redes
- En la ficha de una unidad publicada o reservada con fotos, "Imagen para redes" arma en el navegador una imagen 1080 × 1350 (formato de estados de WhatsApp, Instagram y Marketplace) con la foto principal, marca, modelo, versión, año, km, combustible, transmisión, precio (o "Consultá el precio" si el sitio no muestra precios), etiqueta RESERVADO si corresponde, QR a la ficha pública, logo, nombre, WhatsApp y ciudad. Se descarga como JPG o se comparte directo desde el celular.
- **Probado:** generación y descarga en navegador (JPG de 1080 × 1350, 131 KB) y revisión visual del resultado.

### Ciclo 40: revisión de seguridad de lo agregado
- **Prueba automática sobre todas las rutas** de la API (las nuevas incluidas): sin sesión, todas las privadas devuelven 401. Las públicas son solo consulta web, tasación web, encuesta y portal, todas con límite de envíos por IP.
- **Pruebas negativas por rol:** el vendedor recibe 403 en respaldos, duplicados y fusión, resultado mensual, cuenta de proveedores, caja, auditoría, configuración, arqueos, demo y usuarios. Una escritura con cookie válida pero sin la cabecera del panel se rechaza (CSRF).
- **Revisión manual:** los textos que escriben los visitantes (comentarios de encuestas, notas de tasaciones, favoritos) se escapan al mostrarse; las fotos de tasación y los documentos son privados; el portal no muestra notas internas, comisiones ni costos.
- **Probado:** 49 pruebas E2E.

### Ciclo 41: ayuda dentro del panel
- Sección **Ayuda** (`#/ayuda`, desde el menú del usuario y el pie del menú lateral) con 10 circuitos explicados en pasos: ingreso, publicación y promoción, consultas, reserva, venta/entrega/transferencia, cuotas, consignaciones, caja y proveedores, reportes, usuarios y respaldo. Aclara qué no hace el sistema (tasas, condiciones legales, verificaciones oficiales).
- **Probado:** apertura desde el menú en celular y despliegue de temas; 49 pruebas E2E.

### Ciclo 42: agenda en el calendario del celular
- **Migración 11 (`calendario_ics`):** tabla nueva `calendar_tokens`.
- En Agenda, "📅 Ver en mi calendario" genera un enlace privado `.ics` por usuario para suscribirse desde Google Calendar, iPhone u Outlook. Incluye tareas, entregas, visitas y pruebas de manejo (con hora de Argentina) y vencimientos de reservas, de 30 días atrás a 120 adelante. El vendedor ve lo suyo y lo sin asignar; administrativo y administrador, todo. Generar uno nuevo invalida el anterior; un usuario desactivado deja de tener calendario.
- **Bug encontrado y corregido en el mismo ciclo:** el calendario del administrador daba error 500 (parámetro de consulta sobrante); la primera prueba solo cubría al vendedor. Se agregó una prueba para el administrador.
- **Probado:** 2 pruebas E2E nuevas (escapado de texto, zona horaria, líneas plegadas a 75 bytes, invalidación del enlace anterior, 404) y validación del archivo con la librería `icalendar` de Python (6 eventos con la demo, horas correctas en UTC−3).

### Ciclo 43: rendimiento propio en el inicio
- Cada usuario con consultas, ventas o comisiones (y siempre el vendedor) ve "Mi rendimiento" en el período elegido: consultas asignadas y respondidas, porcentaje respondido dentro del plazo configurado (en amarillo si baja del 70 %), sus ventas con el total por moneda y las comisiones que tiene pendientes de cobro.
- **Probado:** prueba E2E nueva (coincide con ventas y cuentas por pagar) y vista del vendedor demo en celular.

### Ciclo 44: unidades publicadas que no generan consultas
- Alerta en el inicio y filtro "Sin consultas (15 d)" en Stock: unidades publicadas hace 15 días o más que no recibieron ninguna consulta en los últimos 15 días. Es la señal temprana de precio alto o publicación floja, antes de que pase a "baja rotación". La pestaña Precio ya compara el precio con el promedio de las referencias de mercado cargadas.
- **Probado:** prueba E2E nueva (una unidad con consulta reciente queda afuera, la otra entra; alerta en el inicio).

### Ciclo 45: boleto de compraventa
- Desde Imprimir en la venta: **Boleto de compraventa** con las partes (agencia y comprador con documento y domicilio, con líneas para completar si faltan), la unidad (dominio, VIN, motor, km), precio y forma de pago armada con los datos reales (usado en parte de pago, pagos a la fecha de la venta, plan de cuotas con fechas o saldo), condiciones y garantía cargadas y firmas.
- **Cláusulas configurables** en Configuración → Parámetros, vacías por defecto: el sistema no agrega texto legal propio. Si no hay cláusulas, el panel lo avisa al imprimir.
- **Probado:** impresión en navegador con la venta demo y dos cláusulas de prueba.

### Ciclo 46: segunda regresión completa
- 61 pantallas del panel (incluidas Preparación, Ayuda y el filtro nuevo de Stock) en escritorio y celular, las 7 acciones rápidas en ambos tamaños y las páginas del sitio: **sin errores de JavaScript ni respuestas de error**. 53 pruebas E2E.

### Ciclo 47: reparto automático de consultas web
- Nuevo parámetro "Consultas del sitio sin vendedor": **manual** (por defecto, como hasta ahora) o **rotación automática**. Orden de asignación para consultas web y pedidos de tasación: 1) el vendedor asignado a la unidad, 2) el vendedor que ya atiende a ese cliente, 3) con rotación, el vendedor activo que hace más tiempo no recibe una consulta. La tarea de "responder pedido de tasación" queda a nombre del mismo vendedor.
- **Probado:** prueba E2E nueva (4 consultas repartidas entre 2 vendedores, todas asignadas, valor inválido rechazado).

### Ciclo 48: documentación pendiente según la inspección
- Revisión previa: el checklist de inspección ya incluía la documentación (título, cédula, 08, coincidencia de dominio y VIN, informes oficiales con comprobante), pero esos faltantes no se veían fuera de la inspección.
- Ahora los ítems de "Documentación" de la **última inspección** que no están OK ni "no aplica" aparecen en Stock ("📄 Documentación pendiente (n)" con el detalle al pasar el mouse), entran al filtro de documentación y generan una alerta en el inicio. Se suman al campo de texto "Documentación pendiente" que ya existía.
- **Migración 12 (`indices_inspecciones`):** solo índices. Rendimiento con 2.000 unidades sin cambios (Stock 0,33 s, inicio 0,54 s).
- **Probado:** prueba E2E nueva (todo pendiente al comenzar, un ítem mal, resuelto y fuera de la lista, alerta).

### Ciclo 49: mensajes de error comprensibles
- Validaciones que mostraban nombres internos de campos ("reservation_days", "body_type", "instagram"…) ahora muestran el nombre que ve el usuario.
- **Sin conexión:** el panel mostraba el error del navegador en inglés ("Failed to fetch"); ahora dice "No hay conexión con el servidor. Revisá internet y probá de nuevo." con botón Reintentar.
- **Servidor caído o actualizándose (502/503 de Railway):** antes se podía mostrar el HTML de la página de error; ahora "El sistema no está disponible en este momento (puede estar actualizándose)". En el sitio público, mensajes claros para envíos sin conexión, fotos demasiado pesadas y demasiados envíos seguidos.
- **Probado:** simulación en navegador de corte de red y de un 502 con HTML; 55 pruebas E2E.

### Ciclo 50: panel instalable en el celular
- Decisión: no se guardan datos de la agencia sin conexión (en un celular compartido o perdido quedarían clientes y precios expuestos, y además podrían mostrarse datos viejos). En su lugar:
- **Panel instalable como app** ("Agregar a pantalla de inicio"): manifiesto con nombre, íconos 192/512 generados del logo y pantalla completa.
- Service worker mínimo: la API siempre va a la red y no se guarda nada; si se abre el panel sin internet muestra una pantalla "Sin conexión" con botón Reintentar en lugar del error del navegador.
- **Probado:** registro del service worker, manifiesto, inicio de sesión normal y pantalla sin conexión simulada en navegador; 55 pruebas E2E.

### Ciclo 51: tercera regresión y documentación
- Regresión completa (62 pantallas del panel en escritorio y celular, acciones rápidas y sitio): sin errores de JavaScript ni respuestas de error. README actualizado con las funciones nuevas. 55 pruebas E2E.

### Ciclo 52 (02/12/2026): stock rápido y recorrido unidad → consultas
- **Investigación:** DealerCenter y AutoManager destacan que el inventario, las consultas web y la ficha del cliente deben mantener el contexto entre áreas. Referencias: https://get.dealercenter.com/crm2024/ y https://www.automanager.com/automotive-crm/ .
- El panel de Stock pide 50 unidades por página, con total y navegación. Búsquedas y filtros vuelven a la primera página; si una página deja de existir se ajusta a la última. Los selectores existentes de otras secciones conservan la respuesta completa de la API.
- Para los filtros habituales, la API cuenta y pagina en SQL antes de calcular costos, fotos e inspecciones por unidad. Los filtros calculados (documentación, baja rotación, incompletas y sin consultas) mantienen su semántica y se paginan después de filtrar.
- Desde las acciones rápidas de una unidad se abre Consultas filtrada por ese vehículo, con enlace de vuelta a su ficha y opción de ver todas. El acceso respeta el permiso de lectura de consultas y las reglas de visibilidad del vendedor.
- **Probado:** 56 pruebas E2E, incluida navegación por 105 unidades sin omisiones, filtros, permisos y compatibilidad con los selectores anteriores. Benchmark sintético con 2.000 autos: Stock sin paginar 252 ms, primera página 15 ms en la misma ejecución (medición local, no producción).

## Tareas priorizadas

### Ciclos 56–57 (02/12/2026): integraciones explicadas y ayuda operativa
- Configuración → Integraciones: cada servicio abre una ventana con estado real, funciones actuales, posibilidades, requisitos, guía de puesta en marcha y enlace oficial cuando corresponde. El número público de WhatsApp se puede editar y guardar desde su ventana; las API externas pendientes no muestran falsos formularios de credenciales ni simulan una conexión.
- Ayuda aparece debajo de Configuración en el menú. Incluye búsqueda local de respuestas, 17 guías paso a paso y 20 preguntas frecuentes sobre el recorrido de stock, inspección, fotos, consultas, operaciones, cuotas, caja, integraciones y respaldo. Los enlaces abren el módulo correspondiente y la guía distingue lo manual de lo automático.
- Verificación: sintaxis de ambos módulos, revisión de rutas/controles contra el código y 56 pruebas E2E satisfactorias. Recorrido local en Chrome de escritorio y móvil: menú, 17 guías, búsqueda y navegación, siete ventanas de Integraciones y persistencia del WhatsApp en una base de prueba aislada; sin errores de JavaScript. Publicado y verificado en Railway (f755670).

### Ciclos 58–61 (02/12/2026): taller, ubicaciones, tasación móvil y Mercado Libre
- **Taller:** órdenes por unidad con proveedor, ubicación, presupuesto, vencimiento y trabajos individuales. Cada trabajo registra estado, diagnóstico, estimación y costo real. El costo real crea un gasto de unidad y aparece en Caja, costo total y margen; no se cierra una orden con trabajos pendientes. Al abrir para un auto publicado vuelve a Preparación y sale del catálogo; al terminar no se publica solo. Historial y permisos por rol.
- **Ubicaciones:** nueva pestaña Configuración → Ubicaciones. Lista editable de Agencia, Galpón, Depósito y otros lugares; selector en el alta y la edición del vehículo. La orden de taller puede mover la ubicación. Los registros anteriores no cambian al renombrar una opción.
- **Tasaciones:** Sacar foto y Elegir fotos en el formulario, vista previa y carga privada después de guardar; se ven en la lista y se conservan al convertir la tasación en una unidad.
- **Mercado Libre:** nueva sección con conexión OAuth PKCE, tokens cifrados en el volumen con una clave de Railway, requisitos por vehículo, publicación con confirmación de ID, vinculación de avisos existentes del mismo vendedor, pausa/reactivación manual y chequeo. Un proceso cada minuto compara el estado del auto, pausa los anuncios indisponibles y actualiza precio/fotos/título de los publicados. Muestra errores y estado real; requiere APP ID, Secret, URL de retorno, clave de cifrado y paquete de avisos de vehículos de la agencia. Sin esas credenciales no se afirma que esté conectado. Migraciones 13–14 agregan tablas, respaldo previo automático.
- **Pruebas:** 59 E2E; incluye orden → gasto → margen → Caja → cierre, permisos, ubicaciones, foto privada, OAuth y sincronización simulada con respuesta de Mercado Libre. Recorrido en Chrome móvil de orden, trabajo, costo, cierre, edición de ubicaciones, foto de tasación y estado de Mercado Libre sin configurar, sin errores JS. Pendiente prueba real con cuenta autorizada.

1. Medir y optimizar las listas de clientes y consultas si el volumen real crece, sin romper los selectores de operaciones.
2. Integraciones que requieren credenciales: WhatsApp Business API, SMTP, Mercado Libre y ARCA.

## Próxima tarea exacta

1. **Ciclo 53:** recorrer producción con un usuario real (sin cargar demo) y revisar que la configuración inicial (datos de la agencia, WhatsApp, ciudad) esté completa; avisar qué falta cargar. No registrar contraseñas ni claves en PROGRESO.md.
2. Medir las listas de clientes y consultas con datos sintéticos y optimizar las que lo necesiten.
