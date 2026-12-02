"use strict";
// Sitio público (renderizado en el servidor para SEO) + portal de clientes "Mi cuenta".
// Solo expone datos públicos de vehículos: nunca costos, márgenes, precio mínimo, notas internas ni datos de clientes.
const U = require("./util");
const C = require("./config");
const { escapeHtml: e, fmtMoney, fmtKm } = U;

const PUBLIC_FIELDS = ["id", "code", "slug", "vtv_until", "brand", "model", "version", "year", "km", "fuel", "transmission", "engine", "color", "doors", "traction", "body_type", "vehicle_type", "condition", "currency", "list_price", "description", "features", "featured", "status", "published_at", "created_at"];

module.exports = function site(app) {
  const db = app.db;

  function publicVehicle(v, st) {
    const o = {}; for (const k of PUBLIC_FIELDS) o[k] = v[k];
    try { o.features = JSON.parse(v.features || "[]"); } catch { o.features = []; }
    o.title = [v.brand, v.model, v.version].filter(Boolean).join(" ");
    o.prev_price = null;
    st = st || C.getSettings(db).site;
    if (st.show_price_drop !== false && st.show_prices && v.list_price) {
      const since = new Date(Date.now() - (Number(st.price_drop_days) || 30) * 86400000).toISOString();
      // Precio anterior más alto dentro de la ventana, en la misma moneda: solo si el precio actual es menor.
      const prev = db.prepare("SELECT MAX(old_value) AS p FROM price_history WHERE vehicle_id = ? AND field = 'list_price' AND at >= ? AND currency = ? AND old_value IS NOT NULL").get(v.id, since, v.currency);
      if (prev && prev.p && prev.p > v.list_price) o.prev_price = prev.p;
    }
    o.photos = db.prepare("SELECT stored_name, thumb_name, caption FROM files WHERE owner_type = 'vehicle' AND owner_id = ? AND kind = 'photo' AND visibility = 'public' AND deleted_at IS NULL ORDER BY is_main DESC, position, id").all(v.id)
      .map(f => ({ url: `/media/${f.stored_name}`, thumb: `/media/${f.thumb_name || f.stored_name}`, caption: f.caption }));
    return o;
  }
  function listPublic(where = "", params = []) {
    const s = C.getSettings(db);
    const statuses = s.site.show_reserved ? C.PUBLIC_STATUSES : ["publicado"];
    return db.prepare(`SELECT * FROM vehicles WHERE deleted_at IS NULL AND status IN (${statuses.map(() => "?").join(",")}) ${where}`).all(...statuses, ...params).map(v => publicVehicle(v, s.site));
  }
  app.publicVehicle = publicVehicle;

  function baseUrl(req, s) {
    if (s.business.site_url) return s.business.site_url.replace(/\/$/, "");
    const proto = req.headers["x-forwarded-proto"] || "http";
    return `${proto}://${req.headers["x-forwarded-host"] || req.headers.host}`;
  }
  function priceText(v, s) {
    if (!s.site.show_prices || !v.list_price) return "Consultar precio";
    return fmtMoney(v.list_price, v.currency);
  }
  // Los textos iniciales de instalaciones anteriores prometían atributos no siempre cargados.
  // Respetar cualquier contenido personalizado por la agencia.
  const aboutText = b => b.about === C.DEFAULT_SETTINGS.business.about || b.about === "Somos una agencia de autos dedicada a ofrecer unidades revisadas, con documentación en regla y atención personalizada en cada etapa de la compra."
    ? "En nuestra agencia podés explorar los autos disponibles y consultarnos por cada unidad. Te acompañamos durante la búsqueda y la operación."
    : b.about;
  const taglineText = b => b.tagline === "Autos seleccionados, financiación y atención personalizada" ? "Encontrá tu próximo auto y consultanos" : b.tagline;
  const footerText = site => site.footer_note === "Las imágenes y datos son orientativos. Precios sujetos a confirmación." ? "Disponibilidad, características y precios sujetos a confirmación." : site.footer_note;
  // Simulador de cuotas: solo con planes cargados por la agencia (coeficientes reales de su banco o financiera).
  function financing(v, s, row) {
    const plans = (s.commercial.financing_plans || []).filter(p => p.months && p.coef);
    if (!plans.length || !s.site.show_prices || !v.list_price || v.currency !== "ARS" || row.status !== "publicado") return "";
    const minDown = Math.min(...plans.map(p => p.min_down_pct || 0));
    return `<details class="fin" data-fin data-price="${v.list_price}" data-plans='${e(JSON.stringify(plans))}'><summary>Calculá tu cuota</summary>
      <label>Anticipo<input name="down" inputmode="numeric" value="${Math.round(v.list_price * Math.max(minDown, 30) / 100)}"></label>
      <label>Plan<select name="plan">${plans.map((p, i) => `<option value="${i}">${e(p.name)} · ${p.months} cuotas</option>`).join("")}</select></label>
      <p class="fin-out" aria-live="polite"></p>
      <p class="fin-note">${e(s.commercial.financing_note || "")}</p>
      <a class="btn ghost small" href="#consulta" data-fin-ask>Consultar con este plan</a></details>`;
  }
  function waLink(s, text) {
    const n = String(s.business.whatsapp || "").replace(/\D/g, "");
    return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
  }

  function layout(req, s, { title, description, body, canonical, image, noindex, jsonld, active }) {
    const base = baseUrl(req, s);
    const b = s.business;
    const demo = s.demo?.loaded;
    const wa = waLink(s, `Hola ${b.name}, quiero hacer una consulta.`);
    return `<!doctype html>
<html lang="es-AR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)}</title>
<meta name="description" content="${e(description)}">
${noindex ? '<meta name="robots" content="noindex">' : ""}
<link rel="canonical" href="${e(base + (canonical || req.url.split("?")[0]))}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${e(b.name)}">
<meta property="og:title" content="${e(title)}">
<meta property="og:description" content="${e(description)}">
<meta property="og:url" content="${e(base + (canonical || req.url.split("?")[0]))}">
<meta property="og:image" content="${e(image ? base + image : base + "/assets/logo-web.png")}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0b0b0d">
<link rel="icon" href="/assets/favicon.png">
<link rel="stylesheet" href="/assets/site.css?v=${app.assetVersion}">
<link rel="stylesheet" href="/assets/site-premium.css?v=${app.assetVersion}">
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>` : ""}
</head>
<body>
<a class="skip" href="#contenido">Saltar al contenido</a>
${demo ? '<div class="demo-banner" role="note">Sitio en modo demostración: las unidades y precios publicados son ficticios.</div>' : ""}
<header class="top">
  <div class="wrap top-in">
    <a class="brand" href="/"><img src="${e(b.logo_url || "/assets/logo-web.png")}" alt="${e(b.name)}" width="44" height="44"><span>${e(b.name)}</span></a>
    <nav aria-label="Principal">
      <a href="/autos" ${active === "autos" ? 'aria-current="page"' : ""}>Autos</a>
      ${s.site.show_tradein !== false ? `<a href="/vende-tu-auto" class="nav-wide" ${active === "tasacion" ? 'aria-current="page"' : ""}>Vendé tu auto</a>` : ""}
      <a href="/nosotros" ${active === "nosotros" ? 'aria-current="page"' : ""}>Nosotros</a>
      <a href="/contacto" ${active === "contacto" ? 'aria-current="page"' : ""}>Contacto</a>
      <a href="/mi-cuenta" class="nav-account" ${active === "cuenta" ? 'aria-current="page"' : ""}>Mi cuenta</a>
    </nav>
  </div>
</header>
<main id="contenido">${body}</main>
<footer class="foot">
  <div class="wrap foot-grid">
    <div><strong>${e(b.name)}</strong><p>${e(taglineText(b) || "")}</p></div>
    <div>${b.address ? `<p>${e(b.address)}${b.city ? ", " + e(b.city) : ""}</p>` : ""}${b.phone ? `<p>Tel: <a href="tel:${e(b.phone.replace(/\s/g, ""))}">${e(b.phone)}</a></p>` : ""}${b.email ? `<p><a href="mailto:${e(b.email)}">${e(b.email)}</a></p>` : ""}${b.hours ? `<p>${e(b.hours)}</p>` : ""}</div>
    <div class="social">${s.site.show_tradein !== false ? `<a href="/vende-tu-auto">Vendé tu auto</a>` : ""}${b.instagram ? `<a href="${e(b.instagram)}" rel="noopener" target="_blank">Instagram</a>` : ""}${b.facebook ? `<a href="${e(b.facebook)}" rel="noopener" target="_blank">Facebook</a>` : ""}<a href="/panel" rel="nofollow">Acceso personal</a></div>
  </div>
  <div class="wrap fine">${e(footerText(s.site) || "")}</div>
</footer>
<a class="fav-float hidden" href="/favoritos" data-favs-link>♡ <span data-favs-n>0</span> guardados</a>
${wa ? `<a class="wa-float" href="${e(wa)}" target="_blank" rel="noopener" aria-label="Escribinos por WhatsApp">${waIcon()}</a>` : ""}
<script src="/assets/site.js?v=${app.assetVersion}" defer></script>
</body></html>`;
  }
  const waIcon = () => `<svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><path fill="currentColor" d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3zm0 23.6c-2 0-4-.5-5.7-1.6l-.4-.2-3.9 1 1-3.8-.3-.4A10.6 10.6 0 1 1 16 26.6zm5.8-7.9c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2l-1 1.2c-.2.2-.4.2-.7.1a8.7 8.7 0 0 1-4.3-3.8c-.3-.6.3-.5.9-1.7.1-.2 0-.4 0-.6l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.2 1.2-1.2 2.9s1.2 3.4 1.4 3.6c.2.2 2.4 3.7 5.9 5.2 2.2.9 3 1 4.1.8.7-.1 1.9-.8 2.2-1.5.3-.8.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4z"/></svg>`;

  function card(v, s) {
    const p = v.photos[0];
    return `<article class="card">
  <button type="button" class="fav" data-fav="${e(v.slug)}" aria-label="Guardar ${e(v.brand)} ${e(v.model)} en favoritos" aria-pressed="false">♡</button>
  <a href="/autos/${e(v.slug)}" class="card-link">
    <div class="card-img">${p ? `<img src="${e(p.thumb)}" alt="${e(v.title)} ${e(v.year || "")}" loading="lazy" width="480" height="320">` : `<div class="noimg">Sin foto</div>`}
      ${v.status === "reservado" ? '<span class="tag tag-res">Reservado</span>' : v.prev_price ? '<span class="tag tag-drop">Bajó de precio</span>' : v.condition === "0km" ? '<span class="tag">0 km</span>' : ""}</div>
    <div class="card-body">
      <h3>${e(v.brand)} ${e(v.model)}</h3>
      <p class="ver">${e(v.version || "")}</p>
      <p class="meta">${e(v.year || "")} · ${v.km !== null ? fmtKm(v.km) : ""}${v.transmission ? " · " + e(v.transmission) : ""}</p>
      <p class="price">${v.prev_price ? `<s class="was">${e(fmtMoney(v.prev_price, v.currency))}</s> ` : ""}${e(priceText(v, s))}</p>
    </div>
  </a>
</article>`;
  }

  function home(req, s) {
    const all = listPublic();
    const featured = all.filter(v => v.featured && v.status === "publicado").slice(0, 6);
    const latest = all.filter(v => v.status === "publicado").sort((a, b) => (b.published_at || "").localeCompare(a.published_at || "")).slice(0, 6);
    const brands = [...new Set(all.map(v => v.brand))].sort();
    const b = s.business;
    const subtitle = s.site.hero_subtitle === "Unidades revisadas, con fotos reales y precios claros." ? "Explorá las unidades disponibles y consultanos por la que te interese." : s.site.hero_subtitle;
    const cover = featured.find(v => v.photos.length) || latest.find(v => v.photos.length);
    const body = `
<section class="hero"><div class="wrap hero-layout">
  <div class="hero-copy">
  <span class="eyebrow">${e(b.name)}${b.city ? ` · ${e(b.city)}` : ""}</span>
  <h1>${e(s.site.hero_title)}</h1>
  <p>${e(subtitle)}</p>
  <form class="hero-search" action="/autos" method="get" role="search">
    <label class="sr" for="hq">Buscar</label>
    <input id="hq" name="q" placeholder="Marca, modelo o versión" autocomplete="off">
    <label class="sr" for="hb">Marca</label>
    <select id="hb" name="marca"><option value="">Todas las marcas</option>${brands.map(x => `<option>${e(x)}</option>`).join("")}</select>
    <button type="submit">Buscar autos</button>
  </form>
  <div class="hero-links"><a href="/autos">Explorar el catálogo <span aria-hidden="true">↗</span></a>${s.site.show_tradein !== false ? '<a href="/vende-tu-auto">Quiero vender mi auto <span aria-hidden="true">↗</span></a>' : ""}</div>
  <p class="hero-count">${all.length} unidad${all.length === 1 ? "" : "es"} publicada${all.length === 1 ? "" : "s"} en el catálogo</p>
  </div>
  ${cover ? `<a class="hero-vehicle" href="/autos/${e(cover.slug)}" aria-label="Ver ${e(cover.title)}"><img src="${e(cover.photos[0].url)}" alt="${e(cover.title)}" width="720" height="480"><span class="hero-vehicle-caption"><span>${e(cover.brand)} ${e(cover.model)} <small>${e(cover.year || "")}</small></span><strong>${e(priceText(cover, s))} ↗</strong></span></a>` : `<div class="hero-graphic" aria-hidden="true"><span>${e(b.name)}</span><i></i></div>`}
</div></section>
${featured.length ? `<section class="wrap block"><div class="block-head"><h2>Destacados</h2><a href="/autos">Ver todos</a></div><div class="grid">${featured.map(v => card(v, s)).join("")}</div></section>` : ""}
<section class="wrap block"><div class="block-head"><h2>Últimos ingresos</h2><a href="/autos?orden=recientes">Ver todos</a></div>
${latest.length ? `<div class="grid">${latest.map(v => card(v, s)).join("")}</div>` : `<p class="empty">Pronto vas a encontrar nuestras unidades publicadas acá. Mientras tanto, <a href="/contacto">escribinos</a>.</p>`}</section>
<section class="why"><div class="wrap why-grid">
  <div><span class="why-number">01 / STOCK</span><h3>Información para decidir</h3><p>Revisá los datos disponibles de cada unidad y consultanos lo que falte.</p></div>
  <div><span class="why-number">02 / CONTACTO</span><h3>Consultá por cada auto</h3><p>Tu mensaje queda asociado a la unidad para que podamos responderte con contexto.</p></div>
  <div><span class="why-number">03 / TU USADO</span><h3>También podés vender</h3><p>Envianos los datos de tu auto para solicitar una tasación.${s.site.show_tradein !== false ? ` <a href="/vende-tu-auto">Empezar ahora</a>.` : ""}</p></div>
</div></section>
<section class="wrap block about-short"><h2>Sobre ${e(b.name)}</h2><p>${e(aboutText(b))}</p><a class="btn ghost" href="/contacto">Contactanos</a></section>`;
    return layout(req, s, { title: `${b.name} | Autos usados y 0 km${b.city ? " en " + b.city : ""}`, description: `${b.name}: ${subtitle} ${all.length} unidades disponibles.`, body, canonical: "/",
      jsonld: { "@context": "https://schema.org", "@type": "AutoDealer", name: b.name, url: baseUrl(req, s), telephone: b.phone || undefined, address: b.address ? { "@type": "PostalAddress", streetAddress: b.address, addressLocality: b.city || undefined, addressCountry: "AR" } : undefined } });
  }

  // Página de marca indexable: /autos/marca/<marca>. Es el catálogo filtrado con título, descripción y URL propios.
  function brandPage(req, s, url, slug) {
    const brand = [...new Set(listPublic().map(v => v.brand))].find(b => U.slugify(b) === slug);
    if (!brand) return null;
    const u = new URL(url.href); u.searchParams.set("marca", brand);
    return catalog(req, s, u, { brand, slug });
  }
  function catalog(req, s, url, brandCtx = null) {
    const q = Object.fromEntries(url.searchParams);
    let rows = listPublic();
    const all = rows;
    const norm = x => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (q.q) { const t = norm(q.q).split(/\s+/).filter(Boolean); rows = rows.filter(v => t.every(w => norm(`${v.brand} ${v.model} ${v.version} ${v.year} ${v.color}`).includes(w))); }
    if (q.marca) rows = rows.filter(v => v.brand === q.marca);
    if (q.modelo) rows = rows.filter(v => v.model === q.modelo);
    if (q.combustible) rows = rows.filter(v => v.fuel === q.combustible);
    if (q.transmision) rows = rows.filter(v => v.transmission === q.transmision);
    if (q.carroceria) rows = rows.filter(v => v.body_type === q.carroceria);
    if (q.moneda) rows = rows.filter(v => v.currency === q.moneda);
    if (q.rebajados) rows = rows.filter(v => v.prev_price);
    const n = k => q[k] ? Number(String(q[k]).replace(/\D/g, "")) : null;
    if (n("anio_min")) rows = rows.filter(v => v.year >= n("anio_min"));
    if (n("anio_max")) rows = rows.filter(v => v.year <= n("anio_max"));
    if (n("km_max")) rows = rows.filter(v => v.km !== null && v.km <= n("km_max"));
    if (n("precio_min")) rows = rows.filter(v => v.list_price >= n("precio_min"));
    if (n("precio_max")) rows = rows.filter(v => v.list_price && v.list_price <= n("precio_max"));
    const sorts = { recientes: (a, b) => (b.published_at || "").localeCompare(a.published_at || ""), precio_asc: (a, b) => (a.list_price || 9e15) - (b.list_price || 9e15),
      precio_desc: (a, b) => (b.list_price || 0) - (a.list_price || 0), km_asc: (a, b) => (a.km ?? 9e9) - (b.km ?? 9e9), anio_desc: (a, b) => (b.year || 0) - (a.year || 0) };
    rows.sort(sorts[q.orden] || ((a, b) => (b.featured - a.featured) || sorts.recientes(a, b)));
    const opts = key => [...new Set(all.map(v => v[key]).filter(Boolean))].sort();
    const models = [...new Set(all.filter(v => !q.marca || v.brand === q.marca).map(v => v.model))].sort();
    const sel = (name, label, list, cur) => `<label>${label}<select name="${name}"><option value="">Todos</option>${list.map(x => `<option ${String(cur) === String(x) ? "selected" : ""}>${e(x)}</option>`).join("")}</select></label>`;
    const inp = (name, label, ph) => `<label>${label}<input name="${name}" inputmode="numeric" value="${e(q[name] || "")}" placeholder="${ph}"></label>`;
    const FILTER_KEYS = ["q", "marca", "modelo", "combustible", "transmision", "carroceria", "moneda", "rebajados", "anio_min", "anio_max", "km_max", "precio_min", "precio_max"];
    const active = FILTER_KEYS.filter(k => q[k]).length;
    const filterLabels = { q: "Búsqueda", marca: "Marca", modelo: "Modelo", combustible: "Combustible", transmision: "Transmisión", carroceria: "Carrocería", moneda: "Moneda", rebajados: "Bajó de precio", anio_min: "Año desde", anio_max: "Año hasta", km_max: "Km hasta", precio_min: "Precio desde", precio_max: "Precio hasta" };
    const clearFilter = key => { const p = new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([k, v]) => v && (FILTER_KEYS.includes(k) || k === "orden") && k !== key && !(key === "marca" && k === "modelo")))); const t = p.toString(); return "/autos" + (t ? "?" + t : ""); };
    const PER = 24; const total = rows.length; const pages = Math.max(1, Math.ceil(total / PER));
    const page = Math.min(pages, Math.max(1, parseInt(q.pagina, 10) || 1));
    const pageRows = rows.slice((page - 1) * PER, page * PER);
    const pageHref = n => { const p = new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([k]) => FILTER_KEYS.includes(k) || k === "orden"))); if (n > 1) p.set("pagina", n); else p.delete("pagina"); if (brandCtx) p.delete("marca"); const t = p.toString(); return (brandCtx ? "/autos/marca/" + brandCtx.slug : "/autos") + (t ? "?" + t : ""); };
    const pager = pages > 1 ? `<nav class="pager" aria-label="Páginas">${page > 1 ? `<a href="${e(pageHref(page - 1))}" rel="prev">← Anterior</a>` : ""}<span>Página ${page} de ${pages}</span>${page < pages ? `<a href="${e(pageHref(page + 1))}" rel="next">Siguiente →</a>` : ""}</nav>` : "";
    const body = `
<section class="wrap block">
  <div class="cat-head"><h1>${brandCtx ? `${e(brandCtx.brand)} usados${s.business.city ? " en " + e(s.business.city) : ""}` : "Autos disponibles"}</h1><p>${total} resultado${total === 1 ? "" : "s"}${active > (brandCtx ? 1 : 0) ? ` · <a href="${brandCtx ? "/autos/marca/" + e(brandCtx.slug) : "/autos"}">Limpiar filtros</a>` : ""}${brandCtx ? ` · <a href="/autos">Ver todas las marcas</a>` : ""}</p></div>
  ${!brandCtx && !active ? (() => { const cnt = {}; all.forEach(v => { cnt[v.brand] = (cnt[v.brand] || 0) + 1; }); const list = Object.entries(cnt).sort((a, b) => b[1] - a[1]); return list.length > 1 ? `<nav class="brand-links" aria-label="Marcas">${list.map(([b, n]) => `<a href="/autos/marca/${e(U.slugify(b))}">${e(b)} <small>${n}</small></a>`).join("")}</nav>` : ""; })() : ""}
  <div class="cat">
    <form class="filters" method="get" action="/autos" aria-label="Filtros">
      <button type="button" class="filters-toggle" aria-expanded="false">Filtros${active ? ` (${active})` : ""}</button>
      <div class="filters-body">
        <label>Buscar<input name="q" value="${e(q.q || "")}" placeholder="Ej: Corolla 2021"></label>
        ${sel("marca", "Marca", opts("brand"), q.marca)}
        ${sel("modelo", "Modelo", models, q.modelo)}
        <div class="two">${inp("anio_min", "Año desde", "2015")}${inp("anio_max", "Año hasta", "2024")}</div>
        <div class="two">${inp("precio_min", "Precio desde", "$")}${inp("precio_max", "Precio hasta", "$")}</div>
        ${inp("km_max", "Km hasta", "100000")}
        ${sel("transmision", "Transmisión", opts("transmission"), q.transmision)}
        ${sel("combustible", "Combustible", opts("fuel"), q.combustible)}
        ${sel("carroceria", "Carrocería", opts("body_type"), q.carroceria)}
        ${sel("moneda", "Moneda", opts("currency"), q.moneda)}
        ${all.some(v => v.prev_price) || q.rebajados ? `<label class="chk"><input type="checkbox" name="rebajados" value="1" ${q.rebajados ? "checked" : ""}> Solo los que bajaron de precio</label>` : ""}
        <label>Ordenar por<select name="orden">
          ${[["", "Destacados"], ["recientes", "Más recientes"], ["precio_asc", "Menor precio"], ["precio_desc", "Mayor precio"], ["km_asc", "Menos km"], ["anio_desc", "Más nuevos"]].map(([k, l]) => `<option value="${k}" ${q.orden === k ? "selected" : ""}>${l}</option>`).join("")}
        </select></label>
        <button type="submit" class="btn">Aplicar</button>
      </div>
    </form>
    <div class="catalog-results">
      ${active ? `<div class="active-filters" aria-label="Filtros aplicados">${FILTER_KEYS.filter(k => q[k]).map(k => `<a href="${e(clearFilter(k))}" aria-label="Quitar ${e(filterLabels[k])}: ${e(q[k] === "1" && k === "rebajados" ? "sí" : q[k])}">${e(filterLabels[k])}: ${e(q[k] === "1" && k === "rebajados" ? "sí" : q[k])} <span aria-hidden="true">×</span></a>`).join("")}</div>` : ""}
      ${total ? `<div class="grid">${pageRows.map(v => card(v, s)).join("")}</div>${pager}` : `<div class="empty"><p>No encontramos autos con esos filtros.</p><a class="btn" href="/autos">Ver todos los autos</a></div>`}</div>
  </div>
</section>`;
    if (brandCtx) {
      const extra = active > 1 || page > 1;
      const city = s.business.city ? ` en ${s.business.city}` : "";
      return layout(req, s, { title: `${brandCtx.brand} usados${city} | ${s.business.name}`, description: `${total} ${brandCtx.brand} disponibles en ${s.business.name}${city}: fotos, km y precio de cada unidad. Consultá por WhatsApp.`,
        body, canonical: `/autos/marca/${brandCtx.slug}`, noindex: extra, active: "autos" });
    }
    const noindex = active > 0 || page > 1;
    return layout(req, s, { title: `Autos disponibles | ${s.business.name}`, description: `Catálogo de autos de ${s.business.name}: ${all.length} unidades con fotos, km y precio.`, body, canonical: "/autos", noindex, active: "autos" });
  }

  function detail(req, s, slug) {
    const row = db.prepare("SELECT * FROM vehicles WHERE slug = ?").get(slug);
    if (!row || row.deleted_at || !["publicado", "reservado", "vendido", "entregado"].includes(row.status) || (row.status === "reservado" && !s.site.show_reserved)) return null;
    const v = publicVehicle(row);
    const base = baseUrl(req, s);
    const link = `${base}/autos/${v.slug}`;
    const sold = ["vendido", "entregado"].includes(row.status);
    const similar = listPublic("AND id <> ? AND (brand = ? OR body_type = ?)", [row.id, row.brand, row.body_type || "-"]).slice(0, 3);
    const waText = (s.site.whatsapp_message || "Hola, quiero consultar por el {vehiculo} ({link})").replace("{vehiculo}", `${v.title} ${v.year || ""}`.trim()).replace("{link}", link);
    const wa = waLink(s, waText);
    const spec = [["Año", v.year], ["Kilómetros", v.km !== null ? fmtKm(v.km) : null], ["Combustible", v.fuel], ["Transmisión", v.transmission], ["Motor", v.engine], ["Color", v.color],
      ["Puertas", v.doors], ["Tracción", v.traction], ["Carrocería", v.body_type], ["Condición", v.condition === "0km" ? "0 km" : "Usado"],
      ["VTV vigente hasta", s.site.show_vtv && v.vtv_until && v.vtv_until >= U.todayAR() ? v.vtv_until.split("-").reverse().join("/") : null]].filter(x => x[1]);
    const body = sold ? `
<section class="wrap block sold">
  <h1>${e(v.title)} ${e(v.year || "")}</h1>
  <p class="sold-msg">Esta unidad ya fue vendida.</p>
  ${similar.length ? `<h2>Te pueden interesar</h2><div class="grid">${similar.map(x => card(x, s)).join("")}</div>` : ""}
  <a class="btn" href="/autos">Ver autos disponibles</a>
</section>` : `
<section class="wrap block detail">
  <nav class="crumbs" aria-label="Ruta"><a href="/autos">Autos</a> › <a href="/autos/marca/${e(U.slugify(v.brand))}">${e(v.brand)}</a> › <span>${e(v.model)}</span></nav>
  <div class="detail-grid">
    <div class="gallery" data-gallery>
      <div class="gal-main">${v.photos[0] ? `<img src="${e(v.photos[0].url)}" alt="${e(v.title)} - foto 1" width="1200" height="800" data-main>` : '<div class="noimg big">Sin fotos</div>'}
        ${v.photos.length > 1 ? `<button class="gal-nav prev" aria-label="Foto anterior">‹</button><button class="gal-nav next" aria-label="Foto siguiente">›</button><span class="gal-count" data-count>1 / ${v.photos.length}</span>` : ""}
        ${row.status === "reservado" ? '<span class="tag tag-res big">Reservado</span>' : ""}</div>
      ${v.photos.length > 1 ? `<div class="thumbs">${v.photos.map((p, i) => `<button data-src="${e(p.url)}" data-i="${i}" aria-label="Ver foto ${i + 1}" ${i === 0 ? 'aria-current="true"' : ""}><img src="${e(p.thumb)}" alt="" loading="lazy" width="120" height="80"></button>`).join("")}</div>` : ""}
    </div>
    <aside class="buy">
      <h1>${e(v.brand)} ${e(v.model)}</h1>
      <p class="ver">${e(v.version || "")}</p>
      <p class="meta">${e(v.year || "")} · ${v.km !== null ? fmtKm(v.km) : ""}</p>
      ${v.prev_price ? `<p class="drop"><span class="tag tag-drop">Bajó de precio</span> <s class="was">${e(fmtMoney(v.prev_price, v.currency))}</s></p>` : ""}<p class="price big">${e(priceText(v, s))}</p>
      ${row.status === "reservado" ? '<p class="note">Esta unidad está reservada. Podés dejarnos tu consulta por si se libera.</p>' : ""}
      ${wa ? `<a class="btn wa" href="${e(wa)}" target="_blank" rel="noopener">${waIcon()} Consultar por WhatsApp</a>` : ""}
      <a class="btn ghost" href="#consulta">Enviar consulta</a>
      ${financing(v, s, row)}
      <button class="btn ghost" type="button" data-share data-title="${e(v.title)}">Compartir</button>
      ${row.status === "publicado" || row.status === "reservado" ? `<button class="btn ghost" type="button" data-fav="${e(v.slug)}" data-fav-label aria-pressed="false">♡ Guardar</button>` : ""}
      <p class="code">Código: ${e(v.code)}</p>
    </aside>
  </div>
  <div class="detail-info">
    <section><h2>Características</h2><dl class="specs">${spec.map(([k, x]) => `<div><dt>${k}</dt><dd>${e(x)}</dd></div>`).join("")}</dl></section>
    ${v.features.length ? `<section><h2>Equipamiento</h2><ul class="feats">${v.features.map(f => `<li>${e(f)}</li>`).join("")}</ul></section>` : ""}
    ${v.description ? `<section><h2>Descripción</h2><p class="desc">${e(v.description).replace(/\n/g, "<br>")}</p></section>` : ""}
    <section id="consulta" class="inquiry"><h2>Consultar por esta unidad</h2>
      <form data-inquiry novalidate>
        <input type="hidden" name="vehicle_slug" value="${e(v.slug)}">
        <div class="hp" aria-hidden="true"><label>No completar<input name="website" tabindex="-1" autocomplete="off"></label></div>
        <label>Nombre y apellido *<input name="name" required maxlength="120" autocomplete="name"></label>
        <div class="two"><label>Teléfono / WhatsApp<input name="phone" type="tel" maxlength="40" autocomplete="tel"></label><label>Email<input name="email" type="email" maxlength="160" autocomplete="email"></label></div>
        <label>Mensaje<textarea name="message" rows="3" maxlength="2000">Hola, me interesa el ${e(v.title)} ${e(v.year || "")}. ¿Sigue disponible?</textarea></label>
        <p class="form-msg" role="status" aria-live="polite"></p>
        <button class="btn" type="submit">Enviar consulta</button>
      </form>
      ${s.site.show_tradein !== false && v.status === "publicado" ? `<p class="tradein-cta">¿Tenés un auto para entregar? <a href="/vende-tu-auto?unidad=${e(v.slug)}">Pedí la tasación de tu usado</a></p>` : ""}
    </section>
  </div>
  ${similar.length ? `<section class="block"><h2>Unidades similares</h2><div class="grid">${similar.map(x => card(x, s)).join("")}</div></section>` : ""}
</section>`;
    const desc = `${v.title} ${v.year || ""}, ${v.km !== null ? fmtKm(v.km) : ""}, ${v.transmission || ""}. ${priceText(v, s)}. ${s.business.name}.`;
    return layout(req, s, { title: `${v.title} ${v.year || ""} | ${s.business.name}`, description: desc.replace(/\s+/g, " "), body, canonical: `/autos/${v.slug}`, image: v.photos[0]?.url, noindex: sold, active: "autos",
      jsonld: sold ? null : { "@context": "https://schema.org", "@type": "Car", name: `${v.title} ${v.year || ""}`.trim(), brand: { "@type": "Brand", name: v.brand }, model: v.model, vehicleModelDate: v.year ? String(v.year) : undefined,
        mileageFromOdometer: v.km !== null ? { "@type": "QuantitativeValue", value: v.km, unitCode: "KMT" } : undefined, fuelType: v.fuel || undefined, vehicleTransmission: v.transmission || undefined, color: v.color || undefined,
        image: v.photos.map(p => base + p.url), url: link,
        offers: s.site.show_prices && v.list_price ? { "@type": "Offer", price: v.list_price, priceCurrency: v.currency, availability: row.status === "reservado" ? "https://schema.org/LimitedAvailability" : "https://schema.org/InStock" } : undefined } });
  }

  function contact(req, s) {
    const b = s.business; const wa = waLink(s, `Hola ${b.name}, quiero hacer una consulta.`);
    const body = `<section class="wrap block narrow"><h1>Contacto</h1>
  <div class="contact-grid">
    <div class="contact-data">
      ${b.address ? `<p><strong>Dirección</strong><br>${e(b.address)}${b.city ? ", " + e(b.city) : ""}</p>` : ""}
      ${b.phone ? `<p><strong>Teléfono</strong><br><a href="tel:${e(b.phone.replace(/\s/g, ""))}">${e(b.phone)}</a></p>` : ""}
      ${b.email ? `<p><strong>Email</strong><br><a href="mailto:${e(b.email)}">${e(b.email)}</a></p>` : ""}
      ${b.hours ? `<p><strong>Horarios</strong><br>${e(b.hours)}</p>` : ""}
      ${wa ? `<a class="btn wa" href="${e(wa)}" target="_blank" rel="noopener">${waIcon()} WhatsApp</a>` : ""}
      ${b.maps_url ? `<p><a href="${e(b.maps_url)}" target="_blank" rel="noopener">Ver en el mapa</a></p>` : ""}
      ${!b.address && !b.phone && !b.email ? `<p class="note">Los datos de contacto de la agencia todavía no están configurados.</p>` : ""}
    </div>
    <form data-inquiry novalidate class="inquiry">
      <div class="hp" aria-hidden="true"><label>No completar<input name="website" tabindex="-1" autocomplete="off"></label></div>
      <label>Nombre y apellido *<input name="name" required maxlength="120" autocomplete="name"></label>
      <label>Teléfono / WhatsApp<input name="phone" type="tel" maxlength="40" autocomplete="tel"></label>
      <label>Email<input name="email" type="email" maxlength="160" autocomplete="email"></label>
      <label>¿En qué te podemos ayudar?<textarea name="message" rows="4" maxlength="2000"></textarea></label>
      <p class="form-msg" role="status" aria-live="polite"></p>
      <button class="btn" type="submit">Enviar</button>
    </form>
  </div></section>`;
    return layout(req, s, { title: `Contacto | ${b.name}`, description: `Contactá a ${b.name}. ${b.address || ""} ${b.phone || ""}`, body, active: "contacto" });
  }
  // Encuesta de satisfacción (enlace único que manda la agencia).
  function surveyPage(req, s, url) {
    const sv = app.surveyByToken(db, url.searchParams.get("t"));
    let body;
    if (!sv || sv.expires_at < new Date().toISOString()) body = `<section class="wrap block narrow"><h1>Encuesta</h1><p>El enlace no es válido o venció. Si querés dejarnos tu opinión, <a href="/contacto">escribinos</a>.</p></section>`;
    else if (sv.answered_at) body = `<section class="wrap block narrow"><h1>¡Gracias, ${e(sv.customer_name.split(" ")[0])}!</h1><p>Ya recibimos tu respuesta.</p></section>`;
    else body = `<section class="wrap block narrow"><h1>¿Cómo fue tu experiencia?</h1><p>Hola ${e(sv.customer_name.split(" ")[0])}, gracias por comprar tu ${e(sv.vehicle)} en ${e(s.business.name)}.</p>
      <form data-survey class="inquiry" novalidate><input type="hidden" name="t" value="${e(url.searchParams.get("t"))}">
        <fieldset class="nps"><legend>Del 0 al 10, ¿qué tan probable es que nos recomiendes a un amigo o familiar?</legend>
          <div class="nps-row">${Array.from({ length: 11 }, (_, i) => `<label><input type="radio" name="score" value="${i}" required><span>${i}</span></label>`).join("")}</div>
          <div class="nps-legend"><small>Nada probable</small><small>Muy probable</small></div></fieldset>
        <label>¿Querés contarnos algo más? (opcional)<textarea name="comment" rows="3" maxlength="1000"></textarea></label>
        <p class="form-msg" role="status" aria-live="polite"></p><button class="btn" type="submit">Enviar</button></form></section>`;
    return layout(req, s, { title: `Encuesta | ${s.business.name}`, description: "Encuesta de satisfacción.", body, noindex: true, canonical: "/encuesta" });
  }
  // Favoritos y comparador: la lista vive en el navegador del visitante; el servidor solo muestra las unidades públicas pedidas.
  function pickSlugs(url, max) {
    const slugs = String(url.searchParams.get("u") || "").split(",").map(z => z.trim().toLowerCase().replace(/[^a-z0-9-]/g, "")).filter(Boolean).slice(0, max);
    const pub = listPublic(); return slugs.map(sl => pub.find(v => v.slug === sl)).filter(Boolean);
  }
  function favoritesPage(req, s, url) {
    const list = pickSlugs(url, 12);
    const body = `<section class="wrap block"><div class="cat-head"><h1>Mis favoritos</h1><p>Se guardan solo en este dispositivo. Elegí hasta 3 para compararlos.</p></div>
      ${list.length ? `<form action="/comparar" method="get" data-compare-form><div class="grid">${list.map(v => `<div class="fav-item">${card(v, s)}<label class="cmp"><input type="checkbox" value="${e(v.slug)}" data-cmp> Comparar</label></div>`).join("")}</div>
        <input type="hidden" name="u" value=""><div class="cmp-bar"><button class="btn" type="submit" disabled data-cmp-go>Comparar seleccionados</button></div></form>`
        : `<div class="empty"><p>Todavía no guardaste unidades. Tocá el ♡ en las que te gusten.</p><a class="btn" href="/autos">Ver autos</a></div>`}</section>`;
    return layout(req, s, { title: `Favoritos | ${s.business.name}`, description: "Tus unidades guardadas.", body, noindex: true, active: "autos", canonical: "/favoritos" });
  }
  function comparePage(req, s, url) {
    const list = pickSlugs(url, 3);
    const rowsDef = [["Precio", v => priceText(v, s)], ["Año", v => v.year || "—"], ["Kilómetros", v => v.km !== null ? fmtKm(v.km) : "—"], ["Combustible", v => v.fuel || "—"], ["Transmisión", v => v.transmission || "—"],
      ["Motor", v => v.engine || "—"], ["Carrocería", v => v.body_type || "—"], ["Puertas", v => v.doors || "—"], ["Tracción", v => v.traction || "—"], ["Color", v => v.color || "—"]];
    const feats = [...new Set(list.flatMap(v => v.features))].sort();
    const body = `<section class="wrap block"><div class="cat-head"><h1>Comparar unidades</h1><p><a href="/favoritos" data-favs-back>← Volver a favoritos</a></p></div>
      ${list.length < 2 ? `<div class="empty"><p>Elegí al menos 2 unidades desde tus favoritos para compararlas.</p><a class="btn" href="/autos">Ver autos</a></div>` : `<div class="table-wrap cmp-table"><table>
        <thead><tr><th></th>${list.map(v => `<th><a href="/autos/${e(v.slug)}">${v.photos[0] ? `<img src="${e(v.photos[0].thumb)}" alt="" width="240" height="160">` : ""}<span>${e(v.brand)} ${e(v.model)}</span><small>${e(v.version || "")}</small></a></th>`).join("")}</tr></thead>
        <tbody>${rowsDef.map(([l, f]) => `<tr><th>${l}</th>${list.map(v => `<td>${e(String(f(v)))}</td>`).join("")}</tr>`).join("")}
        ${feats.map(ft => `<tr><th>${e(ft)}</th>${list.map(v => `<td class="${v.features.includes(ft) ? "yes" : "no"}">${v.features.includes(ft) ? "✓" : "—"}</td>`).join("")}</tr>`).join("")}
        <tr><th></th>${list.map(v => `<td><a class="btn small" href="/autos/${e(v.slug)}#consulta">Consultar</a></td>`).join("")}</tr></tbody></table></div>`}</section>`;
    return layout(req, s, { title: `Comparar unidades | ${s.business.name}`, description: "Comparación de unidades.", body, noindex: true, active: "autos", canonical: "/comparar" });
  }
  // "Vendé o entregá tu usado": pedido de tasación con fotos.
  let brandList = null;
  function brands() {
    if (brandList) return brandList;
    try { brandList = Object.keys(JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "data", "vehiculos-ar.json"), "utf8"))).sort(); } catch { brandList = []; }
    return brandList;
  }
  function tradein(req, s, url) {
    const b = s.business;
    const slug = String(url.searchParams.get("unidad") || "").replace(/[^a-z0-9-]/g, "").slice(0, 140);
    const target = slug ? listPublic().find(v => v.slug === slug) : null;
    const y = new Date().getFullYear();
    const body = `<section class="wrap block narrow"><h1>Vendé o entregá tu usado</h1>
  <p class="lead">Completá los datos de tu auto y te respondemos con una propuesta. La tasación final se confirma al ver la unidad en ${e(b.name)}.</p>
  <ol class="steps"><li><b>Contanos de tu auto</b> y sumá fotos si podés.</li><li><b>Te contactamos</b> con una propuesta de compra o de toma.</li><li><b>Lo revisamos</b> en la agencia y cerramos.</li></ol>
  <form data-appraisal novalidate class="inquiry tradein">
    <div class="hp" aria-hidden="true"><label>No completar<input name="website" tabindex="-1" autocomplete="off"></label></div>
    ${target ? `<input type="hidden" name="vehicle_slug" value="${e(target.slug)}"><p class="note">Lo entregarías por el <b>${e(target.title)} ${e(target.year || "")}</b>.</p>` : ""}
    <fieldset><legend>Tu auto</legend>
      <div class="two"><label>Marca *<input name="brand" required maxlength="60" list="brands" autocomplete="off"></label><label>Modelo *<input name="model" required maxlength="80" autocomplete="off"></label></div>
      <datalist id="brands">${brands().map(x => `<option value="${e(x)}">`).join("")}</datalist>
      <label>Versión<input name="version" maxlength="120" placeholder="Ej: 1.6 Highline"></label>
      <div class="two"><label>Año *<input name="year" required inputmode="numeric" maxlength="4" placeholder="${y - 5}"></label><label>Kilómetros *<input name="km" required inputmode="numeric" maxlength="9" placeholder="80000"></label></div>
      <label>Dominio (opcional)<input name="plate" maxlength="10" autocapitalize="characters" placeholder="AB123CD"></label>
      <label>¿Qué querés hacer?<select name="intent"><option value="${target ? "parte_de_pago" : "vender"}">${target ? "Entregarlo como parte de pago" : "Venderlo"}</option><option value="${target ? "vender" : "parte_de_pago"}">${target ? "Venderlo" : "Entregarlo como parte de pago de otro auto"}</option></select></label>
      <label>Estado, detalles o service<textarea name="notes" rows="3" maxlength="2000" placeholder="Ej: único dueño, services al día, un rayón en la puerta"></textarea></label>
      <label class="file">Fotos (hasta 6)<input type="file" name="photos" accept="image/*" multiple></label>
      <div class="thumbs-prev" data-prev></div>
    </fieldset>
    <fieldset><legend>Tus datos</legend>
      <label>Nombre y apellido *<input name="name" required maxlength="120" autocomplete="name"></label>
      <div class="two"><label>Teléfono / WhatsApp<input name="phone" type="tel" maxlength="40" autocomplete="tel"></label><label>Email<input name="email" type="email" maxlength="160" autocomplete="email"></label></div>
    </fieldset>
    <p class="muted small">Usamos estos datos solo para responder tu pedido.</p>
    <p class="form-msg" role="status" aria-live="polite"></p>
    <button class="btn" type="submit">Pedir tasación</button>
  </form></section>`;
    return layout(req, s, { title: `Vendé o entregá tu usado | ${b.name}`, description: `Pedí la tasación de tu auto en ${b.name}${b.city ? ", " + b.city : ""}. Compramos usados y los tomamos como parte de pago.`, body, active: "tasacion", canonical: "/vende-tu-auto", noindex: !!target });
  }
  function about(req, s) {
    const b = s.business;
    return layout(req, s, { title: `Nosotros | ${b.name}`, description: aboutText(b).slice(0, 160), active: "nosotros",
      body: `<section class="wrap block narrow"><h1>Sobre ${e(b.name)}</h1><p class="desc">${e(aboutText(b)).replace(/\n/g, "<br>")}</p><a class="btn" href="/autos">Ver autos disponibles</a></section>` });
  }

  // ---------- Portal de clientes ----------
  function portalPage(req, s, url) {
    const ctx = { db, req };
    const c = app.portalCustomer(ctx);
    const t = url.searchParams.get("token");
    let body;
    if (url.pathname === "/mi-cuenta/activar") {
      body = `<section class="wrap block narrow portal"><h1>Activá tu cuenta</h1><p>Elegí una contraseña para ver el estado de tu cuenta en ${e(s.business.name)}.</p>
      <form data-portal="activate" novalidate><input type="hidden" name="token" value="${e(t || "")}">
        <label>Contraseña (mínimo 8 caracteres)<input type="password" name="password" minlength="8" required autocomplete="new-password"></label>
        <label>Repetir contraseña<input type="password" name="password2" minlength="8" required autocomplete="new-password"></label>
        <p class="form-msg" role="status" aria-live="polite"></p><button class="btn" type="submit">Activar y entrar</button></form></section>`;
    } else if (!c) {
      body = `<section class="wrap block narrow portal"><h1>Mi cuenta</h1><p>Ingresá para ver tu cuenta corriente, tus cuotas y tu historial de pagos.</p>
      <form data-portal="login" novalidate>
        <label>Email<input type="email" name="email" required autocomplete="email"></label>
        <label>Contraseña<input type="password" name="password" required autocomplete="current-password"></label>
        <p class="form-msg" role="status" aria-live="polite"></p><button class="btn" type="submit">Ingresar</button></form>
      <p class="note">¿Todavía no tenés acceso? Pedíselo a tu vendedor: te va a enviar un enlace para activar tu cuenta. Para ver los autos no necesitás ingresar: <a href="/autos">ver catálogo</a>.</p>
      <p class="staff-link">¿Sos parte del equipo de ${e(s.business.name)}? <a href="/panel">Ingresá al panel interno →</a></p></section>`;
    } else {
      const a = app.portalAccount(db, c.id);
      const st = { pagada: "Pagada", parcial: "Pago parcial", pendiente: "Pendiente", vencida: "Vencida" };
      const totals = Object.entries(a.totals).filter(([, v]) => v > 0.009);
      body = `<section class="wrap block portal">
  <div class="portal-head"><div><h1>Hola, ${e(c.name.split(" ")[0])}</h1><p>Estado de tu cuenta en ${e(s.business.name)} al ${e(U.todayAR().split("-").reverse().join("/"))}.</p></div><div class="row-btns"><button class="btn ghost" data-print-page>Imprimir / guardar PDF</button><button class="btn ghost" data-portal-logout>Cerrar sesión</button></div></div>
  <div class="portal-total ${totals.length ? "debt" : "ok"}">${totals.length ? `<span>Saldo pendiente</span>${totals.map(([cur, v]) => `<strong>${e(fmtMoney(v, cur))}</strong>`).join(" · ")}` : "<span>No tenés saldos pendientes</span><strong>Al día ✓</strong>"}</div>
  ${a.reservations.length ? `<h2>Reservas</h2>${a.reservations.map(r => `<div class="pcard"><strong>${e(r.vehicle)}</strong><p>Seña ${e(fmtMoney(r.deposit_amount, r.currency))} · vence ${e(r.expires_at.split("-").reverse().join("/"))}</p></div>`).join("")}` : ""}
  ${a.consignments && a.consignments.length ? `<h2>Mis unidades en consignación</h2>${a.consignments.map(k => `<div class="pcard"><div class="pcard-head"><div><strong>${e(k.vehicle)}</strong><p>${e(k.status_label)}${k.list_price ? " · publicada a " + e(fmtMoney(k.list_price, k.currency)) : ""}${k.until && !k.liquidation ? " · consignación hasta " + e(k.until.split("-").reverse().join("/")) : ""}</p></div>
      ${k.liquidation ? `<div class="pbal ${k.liquidation.balance > 0.009 ? "debt" : "ok"}"><span>${k.liquidation.balance > 0.009 ? "Te falta cobrar" : "Liquidación"}</span><strong>${e(fmtMoney(k.liquidation.balance > 0.009 ? k.liquidation.balance : k.liquidation.amount, k.liquidation.currency))}</strong></div>` : ""}</div>
      ${k.liquidation ? `<p class="muted small">Liquidación total ${e(fmtMoney(k.liquidation.amount, k.liquidation.currency))} · cobrado ${e(fmtMoney(k.liquidation.paid, k.liquidation.currency))}</p>` : ""}</div>`).join("")}` : ""}
  <h2>Mis operaciones</h2>
  ${a.sales.length ? a.sales.map(sa => `<div class="pcard">
    <div class="pcard-head"><div><strong>${e(sa.vehicle)}</strong><p>Operación ${e(sa.number)} · ${e(sa.date.split("-").reverse().join("/"))}${sa.plate ? " · " + e(sa.plate) : ""}</p></div>
      <div class="pbal ${sa.balance > 0.009 ? "debt" : "ok"}"><span>Saldo</span><strong>${e(fmtMoney(sa.balance, sa.currency))}</strong></div></div>
    <dl class="pdl"><div><dt>Precio</dt><dd>${e(fmtMoney(sa.final_price, sa.currency))}</dd></div>${sa.interest ? `<div><dt>Financiación</dt><dd>${e(fmtMoney(sa.interest, sa.currency))}</dd></div>` : ""}${sa.trade_in ? `<div><dt>Usado entregado</dt><dd>${e(fmtMoney(sa.trade_in, sa.currency))}</dd></div>` : ""}<div><dt>Pagado</dt><dd>${e(fmtMoney(sa.collected, sa.currency))}</dd></div></dl>
    ${sa.installments.length ? `<div class="table-wrap"><table><caption>Cuotas</caption><thead><tr><th>Cuota</th><th>Vence</th><th>Importe</th><th>Pagado</th><th>Saldo</th><th>Estado</th></tr></thead><tbody>
      ${sa.installments.map(i => `<tr class="st-${i.status}"><td>${i.number}/${i.count}</td><td>${e(i.due_date.split("-").reverse().join("/"))}</td><td>${e(fmtMoney(i.amount, sa.currency))}</td><td>${e(fmtMoney(i.paid, sa.currency))}</td><td>${e(fmtMoney(i.balance, sa.currency))}</td><td><span class="st">${st[i.status]}</span></td></tr>`).join("")}
    </tbody></table></div>` : ""}
    ${sa.transfer && sa.transfer.length ? (() => { const dn = sa.transfer.filter(t => t.status === "listo" || t.status === "no_aplica").length; return `<details class="ptransfer"${dn < sa.transfer.length ? " open" : ""}><summary>Trámite de transferencia: <b>${dn} de ${sa.transfer.length}</b> ${dn < sa.transfer.length ? "pasos listos" : "— completo ✓"}</summary><ul>${sa.transfer.map(t => `<li class="tr-${e(t.status)}"><span>${t.status === "listo" ? "✓" : t.status === "no_aplica" ? "–" : t.status === "en_tramite" ? "…" : "○"}</span> ${e(t.title)} <small>${e(t.status_label)}</small></li>`).join("")}</ul></details>`; })() : ""}
  </div>`).join("") : (a.consignments && a.consignments.length ? `<p class="muted">No tenés compras registradas.</p>` : `<p class="empty">No tenés operaciones registradas.</p>`)}
  <h2>Historial de pagos</h2>
  ${a.payments.length ? `<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Concepto</th><th>Medio</th><th>Importe</th></tr></thead><tbody>
    ${a.payments.map(p => `<tr><td>${e(p.date.split("-").reverse().join("/"))}</td><td>${e(p.concept)}</td><td>${e(p.method || "-")}</td><td class="${p.type === "egreso" ? "neg" : ""}">${p.type === "egreso" ? "−" : ""}${e(fmtMoney(p.amount, p.currency))}</td></tr>`).join("")}
  </tbody></table></div>` : `<p class="empty">Todavía no hay pagos registrados.</p>`}
  <p class="note">Este resumen es informativo y no reemplaza los comprobantes. Ante cualquier diferencia, consultá con la agencia.</p>
</section>`;
    }
    return layout(req, s, { title: `Mi cuenta | ${s.business.name}`, description: "Acceso de clientes", body, noindex: true, active: "cuenta" });
  }

  function send(res, status, html, headers = {}) {
    res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache", ...headers });
    res.end(html);
  }

  async function handle(req, res, pathname, url) {
    const s = C.getSettings(db);
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }
    if (pathname === "/" || pathname === "/index.html") return send(res, 200, home(req, s));
    if (pathname === "/autos" || pathname === "/autos/") return send(res, 200, catalog(req, s, url));
    if (pathname.startsWith("/autos/marca/")) {
      const html = brandPage(req, s, url, pathname.slice(13).replace(/\/$/, "").toLowerCase());
      if (html) return send(res, 200, html);
    }
    if (pathname.startsWith("/autos/")) {
      const html = detail(req, s, pathname.slice(7).replace(/\/$/, ""));
      if (html) return send(res, 200, html);
    }
    if (pathname === "/contacto") return send(res, 200, contact(req, s));
    if (pathname === "/nosotros") return send(res, 200, about(req, s));
    if (pathname === "/encuesta") return send(res, 200, surveyPage(req, s, url), { "Cache-Control": "no-store" });
    if (pathname === "/favoritos") return send(res, 200, favoritesPage(req, s, url));
    if (pathname === "/comparar") return send(res, 200, comparePage(req, s, url));
    if (pathname === "/vende-tu-auto" && s.site.show_tradein !== false) return send(res, 200, tradein(req, s, url));
    if (pathname === "/mi-cuenta" || pathname === "/mi-cuenta/activar") return send(res, 200, portalPage(req, s, url), { "Cache-Control": "no-store" });
    if (pathname === "/robots.txt") {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end(`User-agent: *\nDisallow: /panel\nDisallow: /api/\nDisallow: /mi-cuenta\nDisallow: /encuesta\nDisallow: /favoritos\nDisallow: /comparar\nSitemap: ${baseUrl(req, s)}/sitemap.xml\n`);
    }
    if (pathname === "/sitemap.xml") {
      const base = baseUrl(req, s);
      const urls = ["/", "/autos", ...[...new Set(listPublic().map(v => v.brand))].map(b => "/autos/marca/" + U.slugify(b)), ...(s.site.show_tradein !== false ? ["/vende-tu-auto"] : []), "/contacto", "/nosotros", ...listPublic().map(v => `/autos/${v.slug}`)];
      res.writeHead(200, { "Content-Type": "application/xml; charset=utf-8" });
      return res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(u => `<url><loc>${e(base + u)}</loc></url>`).join("")}</urlset>`);
    }
    // Código QR (SVG) que apunta a la ficha pública de una unidad. Solo rutas /autos/... para evitar abusos.
    if (pathname === "/qr.svg") {
      const path0 = String(url.searchParams.get("p") || "");
      if (!/^\/autos\/[a-z0-9-]{1,120}$/.test(path0)) { res.writeHead(400); return res.end(); }
      const qr = require("qrcode-generator")(0, "M");
      qr.addData(baseUrl(req, s) + path0); qr.make();
      res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" });
      return res.end(qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true }));
    }
    if (pathname === "/favicon.ico") { res.writeHead(301, { Location: "/assets/favicon.png" }); return res.end(); }
    return send(res, 404, layout(req, s, { title: `Página no encontrada | ${s.business.name}`, description: "", noindex: true,
      body: `<section class="wrap block narrow"><h1>No encontramos esa página</h1><p>Puede que la unidad ya no esté publicada.</p><a class="btn" href="/autos">Ver autos disponibles</a></section>` }));
  }
  return { handle };
};
