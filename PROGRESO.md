# PROGRESO: Lake Motors

Archivo de seguimiento entre sesiones. **Leerlo primero al retomar** y continuar desde la "Próxima tarea".

## Estado actual

- **Producción:** https://venta-autos-crm-production.up.railway.app (sitio), `/panel` (panel interno) y `/mi-cuenta` (portal de clientes).
- **Railway:** proyecto `ef1e4472-…`, servicio `venta-autos-crm` (`d919265e-…`), entorno production (`1c7a8a3e-…`) y volumen `/data` de 500 MB.
  - La fuente es GitHub `gastonflori/venta-autos-crm@main`: cada push despliega.
  - Builder: Dockerfile.
- **Datos de producción:** sin unidades reales cargadas. La versión 1 tenía solo datos de prueba; se conservan en la tabla `app_state`.

## Cómo trabajar

- Desarrollo: `npm start` (puerto 4174) y `npm test` (pruebas E2E, todas deben pasar).
- Publicar desde el PC de Gastón: doble clic en `scripts\publicar.cmd`.
  - Toma el mensaje de `scripts\.mensaje-commit.txt` y borra lo listado en `scripts\.borrar.txt`.
  - Hace commit y push, y escribe el resultado en `publicar.log`.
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

## Tareas priorizadas

1. Interesados compatibles con cada unidad (clientes con intereses o consultas sobre la misma marca o modelo), con contacto por WhatsApp.
2. Texto listo para publicar en otros canales (Marketplace, Instagram, portales), copiable, con las fotos descargables.
3. Fotos desde la cámara del celular en ingreso e inspección.
4. Paginación del catálogo público para muchos autos.
5. Recordatorio de cuotas: mensaje masivo armado (enlaces wa.me) para las cuotas vencidas.
6. Plantillas de mensajes de WhatsApp configurables.
7. Integraciones que requieren credenciales (documentadas en el README): WhatsApp API, SMTP, Mercado Libre, ARCA.

## Próxima tarea exacta

Ciclo 2, tarea 1: "Interesados compatibles" en la ficha del vehículo.
