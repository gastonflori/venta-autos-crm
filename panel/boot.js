"use strict";
window.L.boot();
// Permite instalar el panel como app en el celular (no guarda datos sin conexión).
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("/panel/sw.js", { scope: "/panel/" }).catch(() => {});
