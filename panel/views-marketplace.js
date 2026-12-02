/* Mercado Libre: conexión autorizada, requisitos por unidad y estado confirmado del aviso. */
(L=>{
  "use strict";
  const {x,$,$$,fld,money}=L;
  const state={active:"Activa",paused:"Pausada",under_review:"En revisión",closed:"Finalizada"};
  let data;
  L.views["mercado-libre"]=async()=>{
    if(!L.can("settings"))return '<div class="empty">Solo un administrador puede gestionar publicaciones externas.</div>';
    data=await L.get("/api/marketplace");
    return `<div class="page wide market-page"><div class="page-head"><div><h1>Mercado Libre</h1><p class="muted">Publicá y pausá avisos de la cuenta autorizada. El estado mostrado se confirma contra Mercado Libre.</p></div></div>
      <section class="card market-setup"><div class="work-top"><h2>Conexión de la agencia</h2>${data.connected?L.badge("Cuenta conectada","green"):L.badge(data.configured?"Lista para autorizar":"Falta configuración",data.configured?"amber":"gray")}</div>
        ${data.connected?`<p>La cuenta está autorizada. Podés preparar una unidad, publicar y consultar el estado de su aviso. Si vendés, reservás o retirás el auto, el sistema intentará pausar su aviso automáticamente; revisá los errores en esta pantalla.</p><button class="btn ghost" data-disconnect>Desconectar cuenta</button>`:
        `<p>1. Registrá una aplicación de vehículos en Mercado Libre y contratá el paquete de publicaciones de tu cuenta. 2. En Railway cargá <b>MELI_APP_ID</b>, <b>MELI_APP_SECRET</b>, <b>MELI_ENCRYPTION_KEY</b> (clave aleatoria estable) y <b>MELI_REDIRECT_URI</b> con la URL exacta <code>https://venta-autos-crm-production.up.railway.app/api/marketplace/callback</code>. 3. Registrá ese mismo redirect en la aplicación de Mercado Libre. 4. Volvé acá y autorizá la cuenta, sin entregar tu contraseña al CRM.</p>${data.configured?'<button class="btn" data-connect>Conectar Mercado Libre</button>':'<p class="alert warn">Faltan variables en Railway. Los botones de publicación quedan deshabilitados hasta conectar la cuenta.</p>'}`}
        <p class="muted small">La cuenta y el paquete de vehículos los habilita Mercado Libre. Pueden existir cupos, costos, moderación o rechazos; esta pantalla muestra la respuesta real.</p></section>
      <h2 class="sec">Autos y avisos</h2><div class="market-grid">${data.rows.map(v=>`<article class="card market-card"><div class="work-top"><b>${x(v.brand)} ${x(v.model)} ${x(v.version||"")} ${v.year||""}</b>${v.item_id?L.badge(state[v.listing_status]||v.listing_status,v.listing_status==="active"?"green":"amber"):L.badge("Sin aviso","gray")}</div><p class="muted small">${x(v.code)} · ${x(v.plate||"Sin dominio")} · ${x(v.location||"Sin ubicación")} · ${x(v.status)}</p><p>${v.list_price?money(v.list_price,v.currency):"Sin precio"}</p>
        ${v.item_id?`<p><b>${x(v.item_id)}</b> ${v.permalink?`· <a href="${x(v.permalink)}" target="_blank" rel="noopener">Ver aviso ↗</a>`:""}</p>${v.last_sync_at?`<small class="muted">Comprobado ${x(L.dt(v.last_sync_at))}</small>`:""}${v.last_error?`<p class="alert warn">Error de sincronización: ${x(v.last_error)}</p>`:""}<div class="actions"><button class="btn small ghost" data-check="${v.id}">Comprobar</button>${data.connected&&v.status==="publicado"?`<button class="btn small ghost" data-sync="${v.id}">Actualizar datos</button>`:""}${data.connected&&v.listing_status==="active"?`<button class="btn small ghost" data-pause="${v.id}">Pausar</button>`:""}${data.connected&&v.listing_status==="paused"&&v.status==="publicado"?`<button class="btn small" data-activate="${v.id}">Reactivar</button>`:""}</div>`:
        `${v.issues.length?`<p class="muted small"><b>Falta completar:</b> ${v.issues.map(x).join(" · ")}</p>`:'<p class="ok-t">Ficha lista para preparar el aviso.</p>'}<div class="actions"><a class="btn small ghost" href="#/vehiculo/${v.id}">Completar ficha</a>${data.connected&&!v.issues.length?`<button class="btn small" data-publish="${v.id}">Publicar en Mercado Libre</button>`:""}${data.connected?`<button class="link small" data-link="${v.id}">Vincular aviso existente</button>`:""}</div>`}</article>`).join("")||'<p class="card empty">No hay unidades para publicar.</p>'}</div>
      <p class="muted small">Al publicar se envían título, precio, datos del auto, ubicación y fotos públicas. El botón solo confirma éxito cuando Mercado Libre devuelve un ID. Los anuncios vinculados se comprueban sin crear duplicados. <a href="https://developers.mercadolibre.com.ar/publica-vehiculos" target="_blank" rel="noopener noreferrer">Requisitos oficiales ↗</a></p></div>`;
  };
  L.views["mercado-libre"].after=m=>{
    $("[data-connect]",m)?.addEventListener("click",async()=>{try{location.href=(await L.post("/api/marketplace/connect")).url}catch(e){L.fail(e)}});
    $("[data-disconnect]",m)?.addEventListener("click",async()=>{if(!await L.confirm("¿Desconectar la cuenta? Los avisos ya publicados siguen en Mercado Libre y dejan de sincronizarse.",{ok:"Desconectar"}))return;await L.post("/api/marketplace/disconnect").then(()=>L.render(),L.fail)});
    $$('[data-publish]',m).forEach(b=>b.addEventListener("click",()=>{
      const v=data.rows.find(z=>z.id===Number(b.dataset.publish));
      L.formModal({title:`Publicar ${v.brand} ${v.model} en Mercado Libre`,fields:`<p>Confirmá categoría, provincia y ciudad. Cada auto se publica una sola vez.</p><div class="grid2"><label class="fld">Categoría<select name="category_id" required><option value="MLA1744">Autos y camionetas (MLA1744)</option></select></label><label class="fld">Provincia<select data-market-state required><option value="">Cargando provincias…</option></select></label><label class="fld">Ciudad<select name="city_id" required><option value="">Elegí primero la provincia</option></select></label></div><p class="alert warn">Publicar puede consumir un cupo del paquete contratado. El aviso puede quedar en revisión según Mercado Libre.</p>`,
        onOpen:async f=>{
          const state=f.querySelector('[data-market-state]'),city=f.elements.city_id;
          try{const provinces=(await L.get('/api/marketplace/locations')).rows;
            state.innerHTML='<option value="">Elegí provincia</option>'+provinces.map(p=>`<option value="${x(p.id)}">${x(p.name)}</option>`).join('');
          }catch(e){state.innerHTML='<option value="">No se pudieron cargar</option>';L.fail(e)}
          state.addEventListener('change',async()=>{
            city.innerHTML='<option value="">Cargando ciudades…</option>';if(!state.value)return;
            try{const cities=(await L.get('/api/marketplace/locations?state='+encodeURIComponent(state.value))).rows;
              city.innerHTML='<option value="">Elegí ciudad</option>'+cities.map(c=>`<option value="${x(c.id)}">${x(c.name)}</option>`).join('');
              const preferred=cities.find(c=>c.name.toLowerCase()==='laguna paiva');if(preferred)city.value=preferred.id;
            }catch(e){city.innerHTML='<option value="">No se pudieron cargar</option>';L.fail(e)}
          });
          if(state.options.length>1){const preferred=Array.from(state.options).find(p=>p.textContent.toLowerCase()==='santa fe');if(preferred){state.value=preferred.value;state.dispatchEvent(new Event('change'))}}
        },submit:async d=>{const a=await L.post(`/api/marketplace/${v.id}/publish`,d);L.toast(`Mercado Libre recibió ${a.item_id} (${a.status||"en revisión"})`);L.render()}});
    }));
    $$('[data-link]',m).forEach(b=>b.addEventListener("click",()=>L.formModal({title:"Vincular aviso existente",fields:fld("item_id","ID del aviso", "",{required:true,ph:"MLA123456789"})+'<p class="muted">Solo se vincula si el aviso pertenece a la cuenta conectada.</p>',submit:async d=>{await L.post(`/api/marketplace/${b.dataset.link}/link`,d);L.toast("Aviso vinculado");L.render()}})));
    $$('[data-check]',m).forEach(b=>b.addEventListener("click",()=>L.post(`/api/marketplace/${b.dataset.check}/check`).then(()=>L.render(),L.fail)));
    $$('[data-sync]',m).forEach(b=>b.addEventListener("click",()=>L.post(`/api/marketplace/${b.dataset.sync}/sync`).then(()=>{L.toast("Datos actualizados en Mercado Libre");L.render()},L.fail)));
    for(const [selector,status] of [['[data-pause]','paused'],['[data-activate]','active']])$$(selector,m).forEach(b=>b.addEventListener("click",async()=>{if(!await L.confirm(status==='paused'?"¿Pausar este aviso en Mercado Libre?":"¿Reactivar este aviso en Mercado Libre?",{ok:status==='paused'?"Pausar":"Reactivar"}))return;const id=b.dataset[status==='paused'?'pause':'activate'];await L.post(`/api/marketplace/${id}/status`,{status}).then(()=>L.render(),L.fail)}));
  };
})(window.L);
