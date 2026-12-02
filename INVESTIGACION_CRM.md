# Investigación de CRM y sitios de venta de autos — 02/12/2026

Objetivo: usar patrones publicados por productos del sector para priorizar mejoras de Lake Motors. Las funciones y la presentación se implementan con código propio; los servicios externos requieren sus credenciales y condiciones comerciales. No se supone que una unidad tenga garantía, certificación o financiación si la agencia no configuró y documentó esa oferta.

## Fuentes oficiales consultadas

| Producto | Patrón documentado | Aplicación para Lake Motors |
| --- | --- | --- |
| [DealerCenter CRM](https://get.dealercenter.com/crm-new/) | Inventario, prospectos, mensajes y analítica en un mismo flujo. | Mantener el vehículo y el cliente enlazados desde la consulta hasta venta y posventa; medir origen y tiempo de respuesta. |
| [DealerCenter, ficha del cliente](https://get.dealercenter.com/crm2024/) | Vehículos de interés visibles en el contexto del cliente. | Mostrar consultas por unidad y oportunidades relacionadas en el CRM. |
| [Cars.com, herramientas para concesionarios](https://business.cars.com/dealer-listings/marketplace-packages/) | Fotos, calidad de publicaciones, ficha detallada, señales de comprador y atribución de consultas. | Mejorar la calidad de cada anuncio y detectar los incompletos antes de publicar. |
| [Cars.com, diagnóstico de anuncios](https://business.cars.com/video/fix-incomplete-listings-dealer-app/) | Un dato ausente puede excluir un auto de los filtros relevantes. | Reglas visibles para foto principal, año, km, precio y características; permitir excepciones justificadas. |
| [Autotrader, búsqueda](https://www.autotrader.com/help/shopping-for-cars) | Filtros progresivos, favoritos, nuevos ingresos y bajas de precio. | Conservar favoritos y comparador; hacer visibles los filtros activos y facilitar retirarlos. |
| [Autotrader, inventario del concesionario](https://dealers.autotrader.com/dc/cms/dc/help/viewing_your_inventory.htm) | Filtrar, ordenar y controlar fotos, estado y prospectos desde el inventario. | Stock paginado y acceso contextual a consultas por unidad. |
| [Kavak Argentina](https://www.kavak.com/ar/usados) | Búsqueda por atributos y explicación del estado del auto. | Presentar fotos reales y datos verificables. No usar la palabra «certificado» sin respaldo. |
| [Autocosmos Argentina](https://www.autocosmos.com.ar/) | Catálogo, comparador y publicación del usado por parte del cliente. | Comparador público y tasación del usado conectada al panel. |
| [Mercado Libre, contactos de vehículos](https://developers.mercadolibre.com.ar/vehiculos-gestiona-preguntas-y-contactos) | Preguntas, formularios, llamadas y WhatsApp como fuentes distintas. | Si se integra la API, registrar fuente y publicación en cada lead, deduplicar y conservar historial. Requiere autorización OAuth de la cuenta. |

## Diagnóstico de Lake Motors

**Existe y está conectado:** stock con estados, fotos públicas y privadas, inspección, gastos, historial de precio, consultas ligadas a unidad y cliente, embudo comercial, reservas, venta, entrega, cobranzas, portal, sitio con filtros, favoritos, comparador y tasación. La baja de stock al reservar o vender está sujeta a las reglas del servidor. El catálogo público solo usa datos autorizados.

**Brechas prioritarias:**

1. **Calidad de publicación.** El sistema controla datos requeridos, pero debería presentar un puntaje de completitud con acciones específicas (foto principal, exterior/interior, año, km, precio visible, descripción, documentación). El indicador debe distinguir validación interna de verificación oficial.
2. **Experiencia pública.** La versión anterior presentaba portada y tarjetas demasiado genéricas, filtros poco visibles después de aplicar y menú móvil comprimido. El ciclo 53 renueva la portada, las tarjetas, la ficha y los filtros activos; usa imágenes ya autorizadas y datos reales de stock, sin promesas comerciales ficticias.
3. **Medición comercial.** Añadir eventos de impresión de ficha, clic de WhatsApp y envío de formulario con consentimiento/privacidad adecuados. Evitar identificar clientes mediante rastreo oculto. El tablero debería permitir comparar visitas a ficha, consultas y cierres por unidad y origen.
4. **Seguimiento de consultas.** Ya existe la relación vehículo → lead. Faltan una línea de tiempo comercial más compacta y acciones sugeridas cuando una unidad acumula visitas sin consultas o una consulta queda sin respuesta.
5. **Integración con portales.** Mercado Libre exige autenticación y reglas de publicación propias. Preparar mapeo de campos y vista previa antes de enviar; no activar publicación ni importación de mensajes sin credenciales y autorización de la cuenta.
6. **Rendimiento de catálogo grande.** Stock interno ahora pagina en SQL. El sitio público carga todas las unidades visibles para filtrar y luego página en memoria. La medición sintética de 2.000 unidades da aproximadamente 35–40 ms en el entorno local; si el volumen crece, mover filtros y paginación públicos a SQL y medir consultas de fotos/precios.

## Criterios de diseño y operación

- Mostrar siempre precio y moneda solo si están configurados. Las cuotas aparecen únicamente con planes reales cargados; no inventar financiación.
- Usar fotos de la unidad concreta. Si no hay imagen autorizada, mostrar un estado «Sin foto» honesto.
- Mantener acciones claras para **ver ficha → consultar por esa unidad → oportunidad en CRM → reserva/venta**; y **vender mi auto → tasación → ingreso a stock**.
- Asegurar que el cambio de estado de la unidad se refleje en catálogo, favoritos, comparador y enlaces directos. Las fichas vendidas no deben seguir ofreciendo la misma unidad.
- Verificar escritorio, teléfono, teclado, permisos por rol y respuesta de la aplicación después de cada publicación.

## Siguiente ciclo recomendado

Crear un control de calidad editorial por unidad con recomendaciones concretas en Stock, sin bloquear publicaciones existentes de forma retroactiva. Después medir la consulta de catálogo y el embudo público con datos reales y configurar las integraciones externas cuando la agencia aporte credenciales.
