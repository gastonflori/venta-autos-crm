(function () {
  "use strict";
  // Galería
  document.querySelectorAll("[data-gallery]").forEach(function (g) {
    var main = g.querySelector("[data-main]"), thumbs = Array.prototype.slice.call(g.querySelectorAll(".thumbs button")), count = g.querySelector("[data-count]"), i = 0;
    function show(n) {
      if (!thumbs.length) return;
      i = (n + thumbs.length) % thumbs.length;
      main.src = thumbs[i].dataset.src;
      main.alt = main.alt.replace(/foto \d+$/, "foto " + (i + 1));
      thumbs.forEach(function (t, k) { if (k === i) t.setAttribute("aria-current", "true"); else t.removeAttribute("aria-current"); });
      if (count) count.textContent = (i + 1) + " / " + thumbs.length;
    }
    thumbs.forEach(function (t, k) { t.addEventListener("click", function () { show(k); }); });
    var p = g.querySelector(".prev"), n = g.querySelector(".next");
    if (p) p.addEventListener("click", function () { show(i - 1); });
    if (n) n.addEventListener("click", function () { show(i + 1); });
    var x0 = null;
    if (main) {
      main.addEventListener("touchstart", function (e) { x0 = e.touches[0].clientX; }, { passive: true });
      main.addEventListener("touchend", function (e) { if (x0 === null) return; var dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) show(i + (dx < 0 ? 1 : -1)); x0 = null; });
    }
  });
  // Filtros en celular
  var ft = document.querySelector(".filters-toggle");
  if (ft) ft.addEventListener("click", function () { var f = ft.closest(".filters"); f.classList.toggle("open"); ft.setAttribute("aria-expanded", f.classList.contains("open")); });
  var marca = document.querySelector('.filters select[name="marca"]');
  if (marca) marca.addEventListener("change", function () { var m = document.querySelector('.filters select[name="modelo"]'); if (m) m.value = ""; marca.form.submit(); });
  var orden = document.querySelector('.filters select[name="orden"]');
  if (orden) orden.addEventListener("change", function () { orden.form.submit(); });
  // Compartir
  document.querySelectorAll("[data-share]").forEach(function (b) {
    b.addEventListener("click", function () {
      if (navigator.share) navigator.share({ title: b.dataset.title, url: location.href }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(function () { b.textContent = "Enlace copiado"; });
    });
  });
  function post(url, data) {
    return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(data) })
      .catch(function () { throw new Error("No hay conexión. Revisá internet y probá de nuevo."); })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || (r.status === 413 ? "Las fotos son demasiado pesadas. Probá con menos fotos." : r.status === 429 ? "Hiciste muchos envíos seguidos. Esperá unos minutos." : "No se pudo completar el envío. Probá de nuevo.")); return j; }); });
  }
  function formData(f) { var o = {}; new FormData(f).forEach(function (v, k) { o[k] = v; }); return o; }
  // Consultas
  document.querySelectorAll("[data-inquiry]").forEach(function (f) {
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var msg = f.querySelector(".form-msg"), btn = f.querySelector("button[type=submit]"), d = formData(f);
      msg.className = "form-msg";
      if (!d.name || !d.name.trim()) { msg.textContent = "Ingresá tu nombre."; msg.classList.add("err"); return; }
      if (!d.phone && !d.email) { msg.textContent = "Dejanos un teléfono o un email para responderte."; msg.classList.add("err"); return; }
      btn.disabled = true; btn.textContent = "Enviando…";
      post("/api/public/inquiry", d).then(function () {
        msg.textContent = "¡Gracias! Recibimos tu consulta y te vamos a contactar a la brevedad."; msg.classList.add("ok"); f.reset();
      }).catch(function (e) { msg.textContent = e.message; msg.classList.add("err"); })
        .then(function () { btn.disabled = false; btn.textContent = "Enviar consulta"; });
    });
  });
  // Pedido de tasación con fotos (se achican en el navegador antes de enviarlas)
  function shrink(file, max, q) {
    return new Promise(function (ok, fail) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var r = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        var d = c.toDataURL("image/webp", q); if (d.indexOf("data:image/webp") !== 0) d = c.toDataURL("image/jpeg", q);
        ok(d);
      };
      img.onerror = function () { URL.revokeObjectURL(url); fail(new Error("No se pudo leer una de las fotos.")); };
      img.src = url;
    });
  }
  document.querySelectorAll("[data-appraisal]").forEach(function (f) {
    var input = f.querySelector('input[type=file]'), prev = f.querySelector("[data-prev]"), photos = [];
    if (input) input.addEventListener("change", function () {
      var files = Array.prototype.slice.call(input.files || []).slice(0, 6);
      photos = []; prev.innerHTML = "";
      Promise.all(files.map(function (fl) { return Promise.all([shrink(fl, 1400, 0.82), shrink(fl, 420, 0.75)]); })).then(function (res) {
        res.forEach(function (p) { photos.push({ data: p[0], thumb: p[1] }); var im = document.createElement("img"); im.src = p[1]; im.alt = ""; prev.appendChild(im); });
      }).catch(function (e) { var m = f.querySelector(".form-msg"); m.textContent = e.message; m.className = "form-msg err"; });
    });
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var msg = f.querySelector(".form-msg"), btn = f.querySelector("button[type=submit]"), d = formData(f);
      delete d.photos; d.photos = photos;
      msg.className = "form-msg";
      var miss = [["brand", "la marca"], ["model", "el modelo"], ["year", "el año"], ["km", "los kilómetros"], ["name", "tu nombre"]].filter(function (k) { return !String(d[k[0]] || "").trim(); });
      if (miss.length) { msg.textContent = "Completá " + miss.map(function (k) { return k[1]; }).join(", ") + "."; msg.classList.add("err"); return; }
      if (!d.phone && !d.email) { msg.textContent = "Dejanos un teléfono o un email para responderte."; msg.classList.add("err"); return; }
      d.year = String(d.year).replace(/\D/g, ""); d.km = String(d.km).replace(/\D/g, "");
      btn.disabled = true; btn.textContent = "Enviando…";
      post("/api/public/appraisal", d).then(function () {
        msg.textContent = "¡Gracias! Recibimos los datos de tu auto y te vamos a contactar con una propuesta."; msg.classList.add("ok"); f.reset(); photos = []; prev.innerHTML = "";
      }).catch(function (e) { msg.textContent = e.message; msg.classList.add("err"); })
        .then(function () { btn.disabled = false; btn.textContent = "Pedir tasación"; });
    });
  });
  // Simulador de cuotas
  document.querySelectorAll("[data-fin]").forEach(function (box) {
    var price = Number(box.dataset.price), plans = JSON.parse(box.dataset.plans || "[]"), down = box.querySelector("[name=down]"), sel = box.querySelector("[name=plan]"), out = box.querySelector(".fin-out");
    var fmt = function (n) { return "$ " + Math.round(n).toLocaleString("es-AR"); };
    function calc() {
      var p = plans[Number(sel.value)] || plans[0], d = Number(String(down.value).replace(/\D/g, "")) || 0, min = Math.ceil(price * (p.min_down_pct || 0) / 100);
      if (d < min) { out.innerHTML = "El anticipo mínimo para este plan es <b>" + fmt(min) + "</b>."; out.dataset.txt = ""; return; }
      if (d >= price) { out.textContent = "Con ese anticipo no hace falta financiar."; out.dataset.txt = ""; return; }
      var c = (price - d) * p.coef;
      out.innerHTML = "<b>" + p.months + " cuotas de " + fmt(c) + "</b><br><small>Anticipo " + fmt(d) + " · financiás " + fmt(price - d) + "</small>";
      out.dataset.txt = "Me interesa financiarlo con " + p.name + ": anticipo " + fmt(d) + " y " + p.months + " cuotas de " + fmt(c) + " (según el simulador).";
    }
    down.addEventListener("input", calc); sel.addEventListener("change", calc); calc();
    var ask = box.querySelector("[data-fin-ask]");
    if (ask) ask.addEventListener("click", function () { var ta = document.querySelector("#consulta textarea[name=message]"); if (ta && out.dataset.txt) ta.value = ta.value.replace(/\s*Me interesa financiarlo[^]*$/, "") + " " + out.dataset.txt; });
  });
  // Favoritos (solo en este navegador) y comparador
  var FK = "lake-favs";
  function favs() { try { return JSON.parse(localStorage.getItem(FK) || "[]").filter(function (x) { return typeof x === "string"; }).slice(0, 12); } catch (e) { return []; } }
  function saveFavs(l) { try { localStorage.setItem(FK, JSON.stringify(l.slice(0, 12))); } catch (e) {} }
  function favHref(l) { return "/favoritos" + (l.length ? "?u=" + l.join(",") : ""); }
  function paintFavs() {
    var l = favs();
    document.querySelectorAll("[data-fav]").forEach(function (b) {
      var on = l.indexOf(b.dataset.fav) >= 0; b.setAttribute("aria-pressed", on ? "true" : "false"); b.classList.toggle("on", on);
      if (b.hasAttribute("data-fav-label")) b.textContent = on ? "♥ Guardado" : "♡ Guardar"; else b.textContent = on ? "♥" : "♡";
    });
    var link = document.querySelector("[data-favs-link]");
    if (link) { link.classList.toggle("hidden", !l.length || location.pathname === "/favoritos"); link.href = favHref(l); link.querySelector("[data-favs-n]").textContent = l.length; }
    var back = document.querySelector("[data-favs-back]"); if (back) back.href = favHref(l);
  }
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-fav]"); if (!b) return;
    ev.preventDefault();
    var l = favs(), i = l.indexOf(b.dataset.fav);
    if (i >= 0) l.splice(i, 1); else { if (l.length >= 12) l.shift(); l.push(b.dataset.fav); }
    saveFavs(l); paintFavs();
    if (location.pathname === "/favoritos" && i >= 0) { var it = b.closest(".fav-item"); if (it) it.remove(); }
  });
  // En /favoritos, si se entra sin lista en la URL, se carga la del navegador.
  if (location.pathname === "/favoritos" && !/[?&]u=/.test(location.search) && favs().length) location.replace(favHref(favs()));
  var cf = document.querySelector("[data-compare-form]");
  if (cf) {
    var go = cf.querySelector("[data-cmp-go]"), hid = cf.querySelector("input[name=u]");
    var upd = function () { var sel = Array.prototype.slice.call(cf.querySelectorAll("[data-cmp]:checked")).map(function (c) { return c.value; }); hid.value = sel.join(","); go.disabled = sel.length < 2 || sel.length > 3; go.textContent = sel.length > 3 ? "Elegí hasta 3" : "Comparar seleccionados" + (sel.length ? " (" + sel.length + ")" : ""); };
    cf.addEventListener("change", upd); upd();
  }
  paintFavs();
  // Encuesta
  var sf = document.querySelector("[data-survey]");
  if (sf) sf.addEventListener("submit", function (ev) {
    ev.preventDefault(); var msg = sf.querySelector(".form-msg"), d = formData(sf); msg.className = "form-msg";
    if (d.score === undefined) { msg.textContent = "Elegí un puntaje del 0 al 10."; msg.classList.add("err"); return; }
    post("/api/public/survey", d).then(function () { sf.innerHTML = "<p class='form-msg ok'>¡Gracias por tu respuesta! Nos ayuda a mejorar.</p>"; })
      .catch(function (e) { msg.textContent = e.message; msg.classList.add("err"); });
  });
  // Portal
  document.querySelectorAll("[data-portal]").forEach(function (f) {
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var msg = f.querySelector(".form-msg"), d = formData(f), kind = f.dataset.portal;
      msg.className = "form-msg";
      if (kind === "activate" && d.password !== d.password2) { msg.textContent = "Las contraseñas no coinciden."; msg.classList.add("err"); return; }
      post("/api/public/portal/" + (kind === "activate" ? "activate" : "login"), d).then(function () { location.href = "/mi-cuenta"; })
        .catch(function (e) { msg.textContent = e.message; msg.classList.add("err"); });
    });
  });
  var pp = document.querySelector("[data-print-page]");
  if (pp) pp.addEventListener("click", function () { window.print(); });
  var lo = document.querySelector("[data-portal-logout]");
  if (lo) lo.addEventListener("click", function () { post("/api/public/portal/logout", {}).then(function () { location.href = "/mi-cuenta"; }); });
})();
