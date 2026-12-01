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
  // Compartir
  document.querySelectorAll("[data-share]").forEach(function (b) {
    b.addEventListener("click", function () {
      if (navigator.share) navigator.share({ title: b.dataset.title, url: location.href }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(function () { b.textContent = "Enlace copiado"; });
    });
  });
  function post(url, data) {
    return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "No se pudo completar la acción"); return j; }); });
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
