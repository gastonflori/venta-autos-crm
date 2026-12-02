/* Ayuda del panel: instrucciones comprobables, preguntas frecuentes y búsqueda local. */
(L => {
  "use strict";
  const { x } = L;
  const G = [
    { id: "inicio", title: "Inicio y alertas", route: "#/", tags: "tablero indicadores alertas pendientes comenzar", steps: [
      "Abrí Inicio para ver el stock, las consultas, las tareas, las cuotas y las alertas según tu rol.",
      "Elegí Este mes, Últimos 30 días o Este año para cambiar el período de los indicadores que lo admiten.",
      "Tocá una tarjeta o alerta para abrir la sección relacionada. Revisá las consultas sin responder y las cuotas vencidas primero.",
      "Si una tarjeta dice Publicación incompleta, entrá a Stock y completá los datos de esas unidades antes de promocionarlas."
    ] },
    { id: "ingreso", title: "Ingresar un auto al stock", route: "#/ingreso", tags: "cargar alta ingresar vehículo unidad compra consignación parte de pago dominio vin", steps: [
      "Entrá a Stock → Ingresar unidad. Elegí el origen real: compra, consignación o parte de pago; esto afecta los costos y la liquidación posterior.",
      "Cargá marca, modelo, año, kilometraje y dominio si ya lo conocés. Revisá la moneda y el precio de publicación; los costos y el precio mínimo solo los ven los roles autorizados.",
      "Guardá para crear la ficha. Después completá ubicación, equipamiento, descripción comercial y observaciones internas en sus campos separados.",
      "No publiques datos privados de clientes ni documentos en la descripción comercial. La ficha del sitio muestra solo campos públicos."
    ] },
    { id: "inspeccion", title: "Inspección y documentación", route: "#/stock?docs=1", tags: "verificación policial informe dominio vtv papeles documento inspección checklist", steps: [
      "Abrí la ficha desde Stock y entrá a Inspección. Revisá cada ítem de ingreso; Configuración → Checklist de ingreso define los ítems de las inspecciones nuevas.",
      "Distinguí dato manual, revisión interna y verificación oficial. Para marcar un ítem oficial como verificado, registrá el número del comprobante correspondiente.",
      "Adjuntá documentación en Documentos; esos archivos son privados y no se publican en la web. Las fotos internas también quedan fuera del catálogo.",
      "El filtro Documentación / VTV y las alertas muestran pendientes. La carga manual no consulta por sí sola a DNRPA ni reemplaza el trámite oficial."
    ] },
    { id: "fotos", title: "Fotos y publicación en la web", route: "#/stock?incomplete=1", tags: "foto imagen portada publicar web descripción precio disponible vendido", steps: [
      "En la ficha → Fotos, subí fotos públicas de la unidad real. Elegí la principal y ordenalas: esa primera imagen aparece en tarjetas y portada.",
      "Las fotos privadas sirven para daños o documentación interna; verificá la visibilidad antes de subirlas. Se recomiendan varias vistas de exterior e interior.",
      "Completá descripción y datos faltantes. Pasá la unidad a Listo para publicar y luego a Publicado. El sistema advierte si la publicación está incompleta.",
      "Abrí Ver en el sitio desde la ficha y revisá foto, precio, año, km, características y botón de consulta. Si no hay foto pública o precio, la web lo indica sin inventarlos.",
      "Al reservar o vender, el estado cambia y el catálogo deja de ofrecer la unidad como disponible; la ficha vendida dirige a alternativas."
    ] },
    { id: "sitio", title: "Sitio público y tasación online", route: "#/config?tab=sitio", tags: "web catálogo filtros comparador favoritos vendé tu auto tasación sitio", steps: [
      "En Configuración → Sitio público editá títulos, textos, precios visibles y opciones del catálogo. Configuración → Agencia define logo, contacto, redes y WhatsApp.",
      "En /autos el cliente filtra por marca, modelo, año, precio y otros datos disponibles; puede guardar favoritos y comparar hasta tres unidades.",
      "Cada ficha tiene formulario de consulta asociado al vehículo. Vendé tu auto recibe pedidos de tasación con fotos y los deja en Tasaciones.",
      "El simulador de cuotas solo aparece cuando cargaste planes y coeficientes reales en Configuración → Parámetros; no uses condiciones estimadas como oferta firme."
    ] },
    { id: "consultas", title: "Consultas y seguimiento comercial", route: "#/consultas", tags: "lead oportunidad mensaje whatsapp seguimiento vendedor responder asignar", steps: [
      "Entrá a Consultas. Las recibidas desde una ficha pública quedan asociadas al vehículo; también podés registrar oportunidades manuales.",
      "Abrí cada consulta, asigná responsable, actualizá la etapa y registrá el próximo contacto. Las consultas sin respuesta y seguimientos vencidos aparecen en Inicio.",
      "El botón de WhatsApp prepara el texto; revisalo y envialo desde WhatsApp. Configuración → Mensajes cambia las plantillas. No hay envío automático por API.",
      "Desde Stock → acciones de la unidad podés ver todas sus consultas y desde una ficha buscar clientes interesados en esa marca o modelo."
    ] },
    { id: "clientes", title: "Clientes y cuenta corriente", route: "#/clientes", tags: "cliente duplicado contacto dni historial teléfono portal cuenta corriente", steps: [
      "Creá o buscá el cliente en Clientes. El buscador global también encuentra teléfono, DNI y recibos; el sistema avisa si detecta posibles duplicados.",
      "En la ficha reuní consultas, actividades, compras y pagos. Registrá llamadas y visitas para que el siguiente vendedor tenga contexto.",
      "Revisá Posibles duplicados antes de unir fichas; la fusión conserva las relaciones de las operaciones.",
      "Si corresponde, habilitá Mi cuenta al cliente desde su ficha. Es distinto del acceso del personal al panel."
    ] },
    { id: "agenda", title: "Agenda y pruebas de manejo", route: "#/agenda", tags: "tarea cita calendario seguimiento prueba manejo", steps: [
      "Entrá a Agenda y tareas para crear recordatorios con fecha, responsable y relación con cliente o unidad cuando aplique.",
      "Usá la pestaña Pruebas de manejo para registrar la cita y el resultado. Las tareas atrasadas aparecen en Inicio.",
      "Cada usuario puede suscribirse al calendario privado desde su enlace .ics; cuidá ese enlace como una credencial.",
      "Al entregar un auto, el sistema crea tareas de seguimiento posventa según los días configurados."
    ] },
    { id: "tasaciones", title: "Tasaciones y toma de usados", route: "#/tasaciones", tags: "tasar usado vender mi auto entrega parte pago fotos", steps: [
      "Los pedidos de la página Vendé tu auto aparecen en Tasaciones con datos y fotos enviados por el interesado.",
      "Revisá estado, documentación, precio estimado y gastos antes de hacer una oferta. El pedido web es una solicitud, no una valuación automática.",
      "Registrá el avance de la tasación. Si el usado entra como parte de pago de una venta, el flujo de venta lo incorpora al stock con su costo registrado.",
      "Si ingresa por consignación, registrá al dueño y las condiciones en el origen de la unidad."
    ] },
    { id: "reservas", title: "Reservas y señas", route: "#/operaciones?tab=reservas", tags: "reservar seña vencimiento cancelar devolver retener", steps: [
      "Desde una unidad disponible tocá Reservar; elegí cliente, precio acordado, vencimiento y, si existe, seña y cuenta receptora.",
      "Comprobá el importe y emití el comprobante de seña. La unidad pasa a Reservada para evitar otra reserva o venta incompatible.",
      "Seguí vencimientos en Reservas y ventas → Reservas; podés preparar un aviso manual por WhatsApp.",
      "Si no se concreta, cancelá la reserva e indicá expresamente cómo se trata la seña. Al convertirla en venta, el sistema la considera en los saldos."
    ] },
    { id: "ventas", title: "Ventas, entrega y transferencia", route: "#/operaciones?tab=ventas", tags: "vender boleto contrato transferencia entrega recibo posventa", steps: [
      "Abrí la unidad o Reservas y ventas → Ventas. Cargá cliente, precio final, anticipo, parte de pago y gastos asociados con su moneda correcta.",
      "Revisá boleto y cláusulas que configuró la agencia. El sistema no redacta condiciones legales por cuenta propia; consultá con tu asesor si corresponde.",
      "En la venta registrá cobros y, si hay saldo, armá el plan de cuotas. Evitá ingresar otra vez en Caja un cobro ya generado desde la venta.",
      "Seguí los pasos de transferencia con sus comprobantes. Al registrar entrega completá el checklist; después atendé las tareas posventa y la encuesta.",
      "Una venta anulada queda registrada en el historial y revierte los estados según las reglas de la operación."
    ] },
    { id: "cuotas", title: "Cuotas y cobranzas", route: "#/cuotas", tags: "cuota cobrar deuda vencida próximo pago parcial recibo mora", steps: [
      "En Cuotas revisá vencidas y próximas; en Saldos por operación ves el total pendiente de cada venta.",
      "Al cobrar, elegí cliente, cuenta, fecha e importe real. El pago se aplica a cuotas pendientes y admite pagos parciales; verificá el resultado antes de confirmar.",
      "Emití el recibo numerado, original y duplicado. El historial aparece en la ficha del cliente y, si habilitaste el portal, en Mi cuenta.",
      "Recordar a todos prepara mensajes de WhatsApp por cliente; verificá destinatario y texto antes de enviarlos. El recargo por mora se configura en Parámetros."
    ] },
    { id: "consignacion", title: "Consignaciones", route: "#/stock?origin=consignacion", tags: "consignante dueño comisión liquidación acuerdo pagar", steps: [
      "Al ingresar el auto seleccioná Consignación, asociá al dueño y registrá comisión, condiciones y vencimiento convenidos.",
      "Desde la ficha imprimí el acuerdo de consignación. Su texto y las condiciones deben ser revisados por la agencia.",
      "Cuando se vende, revisá la liquidación: precio, comisión, pagado y saldo del consignante. El saldo pendiente aparece en Cuentas por pagar.",
      "Registrá el pago desde Caja. Si habilitás su portal, el consignante puede consultar el estado de su unidad y saldo."
    ] },
    { id: "caja", title: "Caja, gastos y proveedores", route: "#/caja", tags: "ingreso egreso gasto arqueo transferencia proveedor saldo cuenta", steps: [
      "En Caja y pagos → Movimientos elegí tipo, concepto, cuenta, moneda, fecha e importe. Separá gastos de una unidad de gastos generales.",
      "Los gastos de preparación se cargan en la ficha del vehículo y suman al costo; los generales alimentan el resultado mensual.",
      "En Cajas y cuentas configurá cuentas y hacé arqueos: compará saldo registrado con lo contado y dejá motivo si ajustás.",
      "En Cuentas por pagar controlá saldos pendientes; en Proveedores consultá la cuenta corriente y sus movimientos."
    ] },
    { id: "reportes", title: "Reportes y exportaciones", route: "#/reportes", tags: "reporte csv rentabilidad margen resultado mensual ventas stock", steps: [
      "Elegí el reporte: ventas, stock, consultas, comisiones, preparación o resultado mensual, según tus permisos.",
      "Definí período y revisá moneda, totales y filtros antes de comparar cifras. Exportá CSV si necesitás analizar los datos fuera de Lake Motors.",
      "El margen estimado usa precio de lista menos costos registrados; el resultado mensual descuenta gastos generales de las ganancias de ventas cerradas.",
      "Son indicadores de gestión. No sustituyen contabilidad, declaraciones fiscales ni facturación electrónica."
    ] },
    { id: "config", title: "Configuración, integraciones y permisos", route: "#/config", tags: "configurar agencia usuario rol integracion whatsapp correo mercado libre arca", steps: [
      "En Agencia completá nombre, logo, dirección, teléfono, WhatsApp, correo y redes. En Sitio público ajustá la presentación; en Parámetros definí reglas comerciales.",
      "Mensajes controla plantillas manuales; Checklist de ingreso y Listas definen opciones futuras. Usuarios permite asignar roles y restablecer acceso.",
      "En Integraciones tocá cada servicio: se abre una guía con estado, opciones, requisitos y pasos. El número público de WhatsApp tiene configuración directa allí; Mercado Libre tiene un módulo propio.",
      "WhatsApp API, correo automático, ARCA y pagos online no están conectados todavía. Mercado Libre requiere autorizar la cuenta antes de publicar. No pegues credenciales en campos de texto comunes."
    ] },
    { id: "respaldo", title: "Respaldo y datos reales", route: "#/config?tab=respaldo", tags: "backup copia seguridad restaurar nube fotos documentos database", steps: [
      "La base de clientes, stock, ventas y cuotas vive en el volumen persistente /data de Railway; las fotos y documentos en /data/uploads.",
      "El sistema crea una copia diaria de la base y conserva las últimas 14 en el mismo volumen. Esto no protege ante una pérdida completa del volumen.",
      "Antes de cargar datos reales y al menos cada semana, entrá a Configuración → Respaldo → Descargar respaldo completo (.tar.gz). Guardalo fuera de Railway y verificá que abra.",
      "El archivo completo contiene autos-crm.db y uploads. Protegelo: incluye datos privados de clientes. La restauración requiere detener el servicio y reemplazar ambos componentes."
    ] },
    { id: "taller", title: "Taller y preparación", route: "#/taller", tags: "taller reparación repuestos orden trabajos presupuesto costo margen proveedor ubicación", steps: [
      "Desde Taller → Enviar auto al taller elegí la unidad, el proveedor, la fecha prevista, la ubicación y un presupuesto máximo si lo tenés.",
      "Si el vehículo estaba publicado, pasa a Preparación y se retira del catálogo. Cada orden queda en la ficha de la unidad y en el tablero Taller.",
      "Agregá un trabajo por reparación o repuesto. Cambiá su estado entre pendiente, en curso, en espera y hecho; anotá el diagnóstico y el costo estimado.",
      "Cuando conozcas el importe final, cargá Costo real en el trabajo. Se genera un único gasto de esa unidad: aparece en Caja → Cuentas por pagar y actualiza costo total y margen.",
      "No cierres la orden si quedan trabajos pendientes. Una orden terminada no publica automáticamente el vehículo: revisá la unidad y cambiá su estado desde Stock."
    ] },
    { id: "mercado", title: "Mercado Libre", route: "#/mercado-libre", tags: "mercadolibre publicar pausa aviso sincronizar cuenta oauth paquete", steps: [
      "Abrí Mercado Libre. Primero la agencia debe tener acceso de desarrollador y un paquete de avisos de vehículos. Configurá las credenciales de la aplicación en Railway.",
      "Desde el módulo autorizá la cuenta mediante OAuth. La contraseña de Mercado Libre se ingresa solo en el sitio de Mercado Libre.",
      "Completá en Stock fotos públicas, precio, marca, modelo, versión, año, kilómetros, dominio y VIN. El módulo indica faltantes por unidad.",
      "Al publicar confirmá categoría, provincia y ciudad desde los selectores. El sistema guarda el aviso solo cuando la API confirma la creación; los errores y avisos en revisión quedan visibles.",
      "Al reservar, vender o retirar, el sistema intenta pausar el aviso. Revisá el estado y los errores en el módulo. Si ya existe un aviso, vinculalo para evitar duplicados."
    ] },
    { id: "ubicaciones", title: "Ubicaciones y depósitos", route: "#/config?tab=ubicaciones", tags: "galpón deposito agencia sucursal lugar ubicación taller", steps: [
      "En Configuración → Ubicaciones cargá un lugar por línea: Agencia, Galpón, Depósito, Taller externo u otro sitio real.",
      "Guardá. Al ingresar o editar una unidad, elegí Ubicación física del selector. Se ve en Stock, en la ficha y en Taller.",
      "La orden de Taller puede cambiar la ubicación del vehículo al enviarlo. Al regresar, actualizá la ficha para saber dónde está realmente.",
      "Quitar o renombrar un lugar en Configuración no modifica las fichas ya registradas: revisalas si moviste vehículos."
    ] }
  ];
  const FAQ = [
    ["¿Dónde cargo un auto nuevo?", "En Stock → Ingresar unidad. Elegí el origen, completá los datos básicos y guardá; fotos e inspección se agregan desde la ficha.", "ingreso"],
    ["¿Cómo saco una unidad de la venta?", "Desde la ficha cambiá su estado mediante la operación real: reserva, venta o retiro. No borres una unidad con operaciones para ocultarla; el estado controla catálogo y enlaces.", "fotos"],
    ["¿Por qué mi auto sale sin foto o sin precio?", "Solo se ven fotos marcadas como públicas y un precio cargado si la opción de mostrar precios está activa. Revisá Ficha → Fotos y Precio, y probá Ver en el sitio.", "fotos"],
    ["¿Dónde veo las consultas de un vehículo?", "En Stock abrí Acciones rápidas → Ver consultas o la pestaña Consultas de su ficha. Las consultas del formulario web quedan asociadas a esa unidad.", "consultas"],
    ["¿Se manda solo un recordatorio de WhatsApp?", "No. El sistema prepara el mensaje y abre WhatsApp. Revisá número y texto y confirmá el envío allí; la API automática todavía no está conectada.", "consultas"],
    ["¿Puedo cobrar una cuota parcialmente?", "Sí. Registrá el importe recibido en Cuotas y cobranzas; comprobá la aplicación del pago y emití el recibo. El saldo restante sigue pendiente.", "cuotas"],
    ["¿Por qué no veo costos o Caja?", "Depende del rol. El vendedor no ve costos, precio mínimo ni movimientos de caja; consultá al administrador si tu tarea requiere otro permiso.", "config"],
    ["¿Dónde cambio las plantillas de mensajes?", "En Configuración → Mensajes. Los botones de WhatsApp usan esas plantillas, pero el envío se confirma manualmente.", "config"],
    ["¿Cómo registro un informe de dominio o verificación?", "En la ficha → Inspección/Documentos: registrá el resultado, número y comprobante. El CRM no consulta el registro oficial de forma automática.", "inspeccion"],
    ["¿Cómo hago una reserva con seña?", "Desde una unidad disponible tocá Reservar, elegí cliente, fecha de vencimiento, importe y cuenta de la seña. Revisá el comprobante y el nuevo estado de la unidad.", "reservas"],
    ["¿Qué pasa con la seña al vender?", "La venta vinculada a la reserva considera esa seña en el saldo. Verificá los importes antes de registrar otro cobro para no duplicarlo.", "reservas"],
    ["¿Dónde veo una deuda del cliente?", "En su ficha y en Cuotas → Saldos por operación. Si le habilitaste Mi cuenta, el cliente también puede ver su estado de cuenta.", "cuotas"],
    ["¿Cómo publico en Mercado Libre?", "Abrí Mercado Libre y conectá la cuenta autorizada. Necesitás un paquete de vehículos, la aplicación configurada en Railway y una ficha completa. Confirmá categoría e ID de ciudad al publicar; mirá allí el estado confirmado.", "mercado"],
    ["¿Cómo sigo reparaciones y el margen de un auto?", "En Taller abrí una orden para la unidad y agregá trabajos. Cargá el importe real en cada trabajo: genera el gasto de unidad y recalcula el margen sin duplicarlo en Caja.", "taller"],
    ["¿Dónde agrego Galpón, Depósito o Agencia?", "En Configuración → Ubicaciones. Después elegí el lugar en el campo Ubicación física de cada unidad; no cambia automáticamente los autos anteriores.", "ubicaciones"],
    ["¿Puedo sacar fotos al hacer una tasación desde el celular?", "Sí. En Nueva tasación tocá Sacar foto o Elegir fotos, revisá las vistas previas y guardá. Las fotos se adjuntan como privadas y aparecen en la lista de Tasaciones.", "tasaciones"],
    ["¿Los recibos sirven como factura de ARCA?", "No. Son comprobantes internos de gestión. La facturación electrónica debe emitirse por un sistema autorizado hasta implementar ARCA.", "config"],
    ["¿Dónde están mis datos y cómo los respaldo?", "En el volumen /data de Railway. Configuración → Respaldo permite descargar una copia completa de base, fotos y documentos; guardala fuera de Railway.", "respaldo"],
    ["¿Se respaldan también las fotos?", "La copia automática diaria contiene solo la base. El botón Descargar respaldo completo incluye base, fotos y documentos. Verificá el .tar.gz descargado.", "respaldo"],
    ["¿Cómo agrego un usuario del personal?", "Configuración → Usuarios permite crear una cuenta y asignar rol. Mi cuenta en el sitio público es para clientes, no para empleados.", "config"],
    ["¿Cómo recupero la contraseña de un empleado?", "Un administrador la restablece desde Configuración → Usuarios. El empleado deberá cambiarla al ingresar; la recuperación por email aún no está conectada.", "config"],
    ["¿Qué hago si una tasación llega desde la web?", "Abrí Tasaciones, revisá datos y fotos, anotá la evaluación y contactá al interesado. El pedido no genera una oferta automática.", "tasaciones"],
    ["¿Cómo controlo qué hizo cada usuario?", "Entrá a Actividad si tu rol tiene permiso de auditoría. Allí se registran las acciones importantes con fecha y usuario.", "config"]
  ];
  const norm = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const STOP = new Set("a al como con de del donde el en es hago la las lo los me mi para por puedo que se si un una y".split(" "));
  const words = q => norm(q).split(" ").filter(w => w.length > 2 && !STOP.has(w)).map(w => ({ cargar: "ingresar", cargo: "ingresar", alta: "ingresar", auto: "vehiculo", coches: "vehiculo", pagar: "cobrar", pago: "cobrar", backup: "respaldo", respaldar: "respaldo" }[w] || w));
  const rank = (q, text) => { const hay = norm(text); return words(q).reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0); };
  function answer(q) {
    const w = words(q);
    if (!w.length) return '<p class="muted">Escribí una pregunta con algunas palabras clave, por ejemplo “cobrar cuota” o “subir fotos”.</p>';
    const faq = FAQ.map(([question, response, topic]) => ({ question, response, topic, score: rank(q, question) * 3 + rank(q, response) })).filter(z => z.score > 0).sort((a, b) => b.score - a.score).slice(0, 4);
    const guides = G.map(g => ({ ...g, score: rank(q, g.title) * 3 + rank(q, g.tags) * 2 + rank(q, g.steps.join(" ")) })).filter(g => g.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
    if (!faq.length && !guides.length) return '<p class="alert warn">No encontré una respuesta en la guía. Probá con palabras como “stock”, “seña”, “cuotas” o “respaldo”. Esta búsqueda consulta la ayuda del CRM; no envía tu pregunta a un servicio externo.</p>';
    return `${faq.map(z => `<article class="help-answer"><h3>${x(z.question)}</h3><p>${x(z.response)}</p><a href="#h-${z.topic}">Ver guía paso a paso →</a></article>`).join("")}${guides.length ? `<p class="muted small">Guías relacionadas: ${guides.map(g => `<a href="#h-${g.id}">${x(g.title)}</a>`).join(" · ")}</p>` : ""}`;
  }
  const guide = g => `<details class="card" id="h-${g.id}"><summary><b>${x(g.title)}</b><span aria-hidden="true">⌄</span></summary><div class="help-body"><ol>${g.steps.map(z => `<li>${x(z)}</li>`).join("")}</ol><a class="btn ghost small" href="${g.route}">Abrir sección →</a></div></details>`;
  L.views.ayuda = async () => `<div class="page help-page"><div class="page-head"><div><h1>Ayuda · Cómo usar Lake Motors</h1><p class="muted">Guía de trabajo para el panel y el sitio público. Algunas opciones dependen de tu rol.</p></div></div>
    <section class="card help-ask"><h2>¿Qué necesitás hacer?</h2><p class="muted">Escribí una pregunta. Buscaremos una respuesta en esta guía, sin enviarla a servicios externos.</p><form data-help-search role="search"><label class="sr" for="help-query">Tu pregunta</label><input id="help-query" type="search" placeholder="Ej.: ¿Cómo cargo un auto y subo fotos?" autocomplete="off" required><button class="btn" type="submit">Buscar respuesta</button></form><div class="help-results" role="status" aria-live="polite" hidden></div><div class="help-examples">Probá: <button type="button" data-help-example="cargar auto">Cargar un auto</button><button type="button" data-help-example="cobrar cuota">Cobrar una cuota</button><button type="button" data-help-example="respaldo fotos">Respaldar fotos</button></div></section>
    <h2 class="sec">Guía paso a paso</h2><p class="muted">Desde el ingreso de una unidad hasta la venta, la cobranza y el respaldo.</p><div class="help-index">${G.map(g => `<a href="#h-${g.id}">${x(g.title)}</a>`).join("")}</div><div class="help">${G.map(guide).join("")}</div>
    <h2 class="sec">Preguntas frecuentes</h2><div class="help-faq">${FAQ.map(([q, a, topic]) => `<details class="card"><summary><b>${x(q)}</b></summary><div class="help-body"><p>${x(a)}</p><a href="#h-${topic}">Ver guía relacionada →</a></div></details>`).join("")}</div>
    <p class="muted small">Las tasas, condiciones legales, garantías y precios se definen fuera de esta guía. Confirmá los datos de cada operación antes de cerrar una venta o emitir un comprobante.</p></div>`;
  L.views.ayuda.after = m => {
    const input = m.querySelector("#help-query"), out = m.querySelector(".help-results");
    const search = q => { input.value = q; out.hidden = false; out.innerHTML = answer(q); out.scrollIntoView({ behavior: "smooth", block: "nearest" }); };
    m.querySelector("[data-help-search]").addEventListener("submit", ev => { ev.preventDefault(); search(input.value); });
    m.querySelectorAll("[data-help-example]").forEach(b => b.addEventListener("click", () => search(b.dataset.helpExample)));
    m.addEventListener("click", ev => { const a = ev.target.closest('a[href^="#h-"]'); if (!a || !m.contains(a)) return; const target = m.querySelector(a.getAttribute("href")); if (target) { ev.preventDefault(); target.open = true; target.scrollIntoView({ behavior: "smooth", block: "start" }); } });
  };
})(window.L);
