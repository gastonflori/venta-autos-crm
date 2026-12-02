"use strict";
const crypto=require("crypto"),U=require("./util"),C=require("./config");
const ROOT="https://api.mercadolibre.com";
const ready=()=>!!(process.env.MELI_APP_ID&&process.env.MELI_APP_SECRET&&process.env.MELI_REDIRECT_URI&&process.env.MELI_ENCRYPTION_KEY);
const key=()=>crypto.createHash("sha256").update(process.env.MELI_ENCRYPTION_KEY||"").digest();
const encrypt=t=>{const iv=crypto.randomBytes(12),c=crypto.createCipheriv("aes-256-gcm",key(),iv);const data=Buffer.concat([c.update(JSON.stringify(t)),c.final()]);return [iv.toString("base64"),c.getAuthTag().toString("base64"),data.toString("base64")].join(".");};
const decrypt=s=>{const [a,b,d]=s.split("."),c=crypto.createDecipheriv("aes-256-gcm",key(),Buffer.from(a,"base64"));c.setAuthTag(Buffer.from(b,"base64"));return JSON.parse(Buffer.concat([c.update(Buffer.from(d,"base64")),c.final()]).toString());};
async function remote(path,token,method="GET",body){
  const resp=await fetch(ROOT+path,{method,headers:{Authorization:"Bearer "+token,Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
  let data;try{data=await resp.json()}catch{data={}};
  if(!resp.ok){const msg=(data.message||data.error_description||data.error||"Error de Mercado Libre").toString().slice(0,300);throw U.bad(`Mercado Libre (${resp.status}): ${msg}`);}
  return data;
}
async function tokenCall(form){
  const resp=await fetch(ROOT+"/oauth/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded",Accept:"application/json"},body:new URLSearchParams(form),signal:AbortSignal.timeout(15000)});
  const data=await resp.json();if(!resp.ok)throw U.bad("Mercado Libre no autorizó la conexión: "+String(data.error_description||data.error||resp.status).slice(0,220));return data;
}
let refreshing;
async function access(db){
  if(!ready())throw U.bad("Falta configurar la aplicación de Mercado Libre en Railway");
  const row=db.prepare("SELECT * FROM marketplace_auth WHERE id=1").get();if(!row)throw U.bad("Conectá la cuenta de Mercado Libre antes de publicar");
  let t;try{t=decrypt(row.token_cipher)}catch{throw U.bad("No se pudo leer la conexión. Revisá MELI_ENCRYPTION_KEY y volvé a autorizar.")}
  if(t.expires_at>Date.now()+120000)return t.access_token;
  if(!refreshing)refreshing=(async()=>{const d=await tokenCall({grant_type:"refresh_token",client_id:process.env.MELI_APP_ID,client_secret:process.env.MELI_APP_SECRET,refresh_token:t.refresh_token});
    const nt={access_token:d.access_token,refresh_token:d.refresh_token,expires_at:Date.now()+d.expires_in*1000};
    db.prepare("UPDATE marketplace_auth SET token_cipher=?,updated_at=? WHERE id=1").run(encrypt(nt),U.nowIso());return nt.access_token;})().finally(()=>{refreshing=null});
  return refreshing;
}
const issues=(db,v,settings)=>{
  const out=[];if(v.status!=="publicado")out.push("Primero publicá la unidad en Lake Motors");
  if(!v.list_price||v.list_price<=0)out.push("Falta precio");
  if(!v.brand||!v.model||!v.version)out.push("Completá marca, modelo y versión");
  if(!v.year||v.km===null)out.push("Completá año y kilometraje");
  if(!v.plate||!v.vin||v.vin.length<6)out.push("Completá dominio y VIN/chasis");
  if(!settings.business.whatsapp)out.push("Configurá el WhatsApp de la agencia");
  if(!db.prepare("SELECT id FROM files WHERE owner_type='vehicle' AND owner_id=? AND kind='photo' AND visibility='public' AND deleted_at IS NULL LIMIT 1").get(v.id))out.push("Subí al menos una foto pública");
  return out;
};
function listingData(db,v,settings){
  const origin=(process.env.MELI_PUBLIC_URL||settings.business.site_url||"https://venta-autos-crm-production.up.railway.app").replace(/\/$/,"");
  if(!/^https:\/\//.test(origin))throw U.bad("Las fotos deben tener una URL pública HTTPS");
  const pictures=db.prepare("SELECT stored_name FROM files WHERE owner_type='vehicle' AND owner_id=? AND kind='photo' AND visibility='public' AND deleted_at IS NULL ORDER BY is_main DESC,position,id LIMIT 6").all(v.id).map(p=>({source:origin+"/media/"+p.stored_name}));
  return {title:[v.brand,v.model,v.version,v.year].filter(Boolean).join(" ").slice(0,60),price:v.list_price,pictures,
    seller_contact:{contact:settings.business.name||"Lake Motors",country_code2:"54",phone2:(settings.business.whatsapp||"").replace(/\D/g,"").replace(/^54/,""),email:settings.business.email||""}};
}
const fingerprint=data=>crypto.createHash("sha256").update(JSON.stringify(data)).digest("hex");

module.exports=app=>{
  const r=app.route;
  r("GET","/api/marketplace",{perm:"settings"},ctx=>{
    const settings=C.getSettings(ctx.db),connected=!!ctx.db.prepare("SELECT id FROM marketplace_auth WHERE id=1").get();
    const rows=ctx.db.prepare(`SELECT v.id,v.code,v.brand,v.model,v.version,v.year,v.km,v.plate,v.vin,v.status,v.list_price,v.currency,v.location,
      l.item_id,l.permalink,l.status AS listing_status,l.desired_status,l.manual_pause,l.last_error,l.last_sync_at
      FROM vehicles v LEFT JOIN marketplace_listings l ON l.vehicle_id=v.id WHERE v.deleted_at IS NULL AND v.status IN ('listo','publicado','reservado','vendido','entregado','preparacion') ORDER BY v.id DESC LIMIT 400`).all();
    return {configured:ready(),connected,redirect_uri:process.env.MELI_REDIRECT_URI||null,rows:rows.map(v=>({...v,issues:issues(ctx.db,v,settings)}))};
  });
  r("GET","/api/marketplace/locations",{perm:"settings"},async ctx=>{
    const state=String(ctx.query.state||"");if(state&&!/^[A-Za-z0-9_-]{8,80}$/.test(state))throw U.bad("Provincia inválida");
    const d=await remote(state?"/classified_locations/states/"+state:"/classified_locations/countries/AR",await access(ctx.db));
    return state?{rows:(d.cities||[]).map(({id,name})=>({id,name}))}:{rows:(d.states||[]).map(({id,name})=>({id,name}))};
  });
  r("POST","/api/marketplace/connect",{perm:"settings"},ctx=>{
    if(!ready())throw U.bad("Configurá MELI_APP_ID, MELI_APP_SECRET, MELI_REDIRECT_URI y MELI_ENCRYPTION_KEY en Railway");
    const state=crypto.randomBytes(24).toString("hex"),verifier=crypto.randomBytes(40).toString("base64url");
    ctx.db.prepare("DELETE FROM marketplace_states WHERE expires_at < ?").run(U.nowIso());
    ctx.db.prepare("INSERT INTO marketplace_states(state_hash,verifier,expires_at) VALUES(?,?,?)").run(crypto.createHash("sha256").update(state).digest("hex"),verifier,new Date(Date.now()+600000).toISOString());
    const url=new URL("https://auth.mercadolibre.com.ar/authorization");url.search=new URLSearchParams({response_type:"code",client_id:process.env.MELI_APP_ID,redirect_uri:process.env.MELI_REDIRECT_URI,state,code_challenge:crypto.createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256"}).toString();
    return {url:url.toString()};
  });
  r("GET","/api/marketplace/callback",{public:true},async ctx=>{
    const hash=crypto.createHash("sha256").update(String(ctx.query.state||"")).digest("hex");
    const row=ctx.db.prepare("SELECT * FROM marketplace_states WHERE state_hash=?").get(hash);
    if(!row||row.expires_at<U.nowIso()||!ctx.query.code)throw U.bad("Autorización vencida o inválida. Iniciá la conexión de nuevo.");
    ctx.db.prepare("DELETE FROM marketplace_states WHERE state_hash=?").run(hash);
    const d=await tokenCall({grant_type:"authorization_code",client_id:process.env.MELI_APP_ID,client_secret:process.env.MELI_APP_SECRET,code:ctx.query.code,redirect_uri:process.env.MELI_REDIRECT_URI,code_verifier:row.verifier});
    ctx.db.prepare("INSERT INTO marketplace_auth(id,seller_id,token_cipher,updated_at) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET seller_id=excluded.seller_id,token_cipher=excluded.token_cipher,updated_at=excluded.updated_at")
      .run(String(d.user_id),encrypt({access_token:d.access_token,refresh_token:d.refresh_token,expires_at:Date.now()+d.expires_in*1000}),U.nowIso());
    ctx.res.writeHead(302,{Location:"/panel#/mercado-libre?connected=1"});ctx.res.end();
  });
  r("POST","/api/marketplace/disconnect",{perm:"settings"},ctx=>{ctx.db.prepare("DELETE FROM marketplace_auth WHERE id=1").run();return {ok:true};});
  r("POST","/api/marketplace/:id/link",{perm:"settings"},async ctx=>{
    const id=Number(ctx.params.id),item=String(ctx.body.item_id||"").trim().toUpperCase();
    if(!/^MLA\d{6,}$/.test(item))throw U.bad("Indicá el ID del aviso, por ejemplo MLA123456789");
    const v=ctx.db.prepare("SELECT * FROM vehicles WHERE id=? AND deleted_at IS NULL").get(id);if(!v)throw U.notFound("Unidad no encontrada");
    const t=await access(ctx.db),data=await remote("/items/"+item,t);
    if(String(data.seller_id)!==ctx.db.prepare("SELECT seller_id FROM marketplace_auth WHERE id=1").get().seller_id)throw U.bad("El aviso pertenece a otra cuenta de Mercado Libre");
    const initial=listingData(ctx.db,v,C.getSettings(ctx.db));
    ctx.db.prepare("INSERT INTO marketplace_listings(vehicle_id,item_id,permalink,status,synced_fingerprint,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run(id,item,data.permalink||null,data.status,fingerprint(initial),U.nowIso(),U.nowIso());return {ok:true};
  });
  r("POST","/api/marketplace/:id/publish",{perm:"settings"},async ctx=>{
    const id=Number(ctx.params.id),v=ctx.db.prepare("SELECT * FROM vehicles WHERE id=? AND deleted_at IS NULL").get(id);
    if(!v)throw U.notFound("Unidad no encontrada");
    if(ctx.db.prepare("SELECT item_id FROM marketplace_listings WHERE vehicle_id=?").get(id))throw U.bad("Este auto ya tiene un aviso vinculado. Sincronizá el existente para evitar duplicados.");
    const s=C.getSettings(ctx.db),missing=issues(ctx.db,v,s);if(missing.length)throw U.bad("No se puede publicar: "+missing.join("; "));
    const category=String(ctx.body.category_id||"MLA1744"),city=String(ctx.body.city_id||"");
    if(!/^MLA\d+$/.test(category)||!city||city.length>80)throw U.bad("Elegí categoría e ID de ciudad de Mercado Libre antes de publicar");
    const details=listingData(ctx.db,v,s);
    const payload={...details,category_id:category,currency_id:v.currency,available_quantity:1,buying_mode:"classified",listing_type_id:"silver",condition:v.condition==="0km"?"new":"used",channels:["marketplace"],
      location:{city:{id:city},...(s.business.address?{address_line:s.business.address}:{})},
      attributes:[{id:"BRAND",value_name:v.brand},{id:"MODEL",value_name:v.model},{id:"TRIM",value_name:v.version},{id:"VEHICLE_YEAR",value_name:String(v.year)},{id:"KILOMETERS",value_name:String(v.km)},{id:"LICENSE_PLATE",value_name:v.plate},{id:"VIN_LAST_DIGITS",value_name:v.vin.slice(-6)}]};
    const t=await access(ctx.db),data=await remote("/items",t,"POST",payload);
    if(!/^MLA\d+$/.test(String(data.id||"")))throw U.bad("Mercado Libre respondió sin ID de publicación. Verificá la cuenta antes de reintentar.");
    const now=U.nowIso();ctx.db.prepare("INSERT INTO marketplace_listings(vehicle_id,item_id,permalink,status,last_sync_at,synced_fingerprint,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run(id,data.id,data.permalink||null,data.status||"en_revision",now,fingerprint(details),now,now);
    if(v.description){try{await remote(`/items/${data.id}/description`,t,"POST",{plain_text:v.description});}catch(e){ctx.db.prepare("UPDATE marketplace_listings SET last_error=? WHERE vehicle_id=?").run("Descripción: "+e.message,id);}}
    return {item_id:data.id,status:data.status,permalink:data.permalink||null};
  });
  r("POST","/api/marketplace/:id/status",{perm:"settings"},async ctx=>{
    const v=ctx.db.prepare("SELECT status FROM vehicles WHERE id=?").get(Number(ctx.params.id)),row=ctx.db.prepare("SELECT * FROM marketplace_listings WHERE vehicle_id=?").get(Number(ctx.params.id));
    if(!v||!row)throw U.notFound("Aviso no vinculado");
    const to=U.oneOf(ctx.body.status,["active","paused"]);if(to==="active"&&v.status!=="publicado")throw U.bad("Para reactivar, primero publicá el auto en Lake Motors");
    const data=await remote("/items/"+row.item_id,await access(ctx.db),"PUT",{status:to});
    ctx.db.prepare("UPDATE marketplace_listings SET status=?,manual_pause=?,desired_status=NULL,last_error=NULL,last_sync_at=?,updated_at=? WHERE vehicle_id=?").run(data.status||to,to==="paused"?1:0,U.nowIso(),U.nowIso(),Number(ctx.params.id));return {status:data.status||to};
  });
  r("POST","/api/marketplace/:id/check",{perm:"settings"},async ctx=>{
    const row=ctx.db.prepare("SELECT * FROM marketplace_listings WHERE vehicle_id=?").get(Number(ctx.params.id));if(!row)throw U.notFound("Aviso no vinculado");
    const data=await remote("/items/"+row.item_id,await access(ctx.db));ctx.db.prepare("UPDATE marketplace_listings SET status=?,permalink=?,last_sync_at=?,last_error=NULL WHERE vehicle_id=?").run(data.status,data.permalink||row.permalink,U.nowIso(),row.vehicle_id);return {status:data.status,permalink:data.permalink};
  });
  r("POST","/api/marketplace/:id/sync",{perm:"settings"},async ctx=>{
    const row=ctx.db.prepare("SELECT * FROM marketplace_listings WHERE vehicle_id=?").get(Number(ctx.params.id));if(!row)throw U.notFound("Aviso no vinculado");
    const v=ctx.db.prepare("SELECT * FROM vehicles WHERE id=?").get(row.vehicle_id);
    if(v.status!=="publicado")throw U.bad("Solo se actualizan avisos de unidades publicadas. Pausá los demás.");
    const details=listingData(ctx.db,v,C.getSettings(ctx.db));if(!details.price||!details.pictures.length)throw U.bad("Cargá precio y fotos antes de sincronizar");
    const data=await remote("/items/"+row.item_id,await access(ctx.db),"PUT",details),now=U.nowIso();
    ctx.db.prepare("UPDATE marketplace_listings SET status=?,synced_fingerprint=?,last_error=NULL,last_sync_at=?,updated_at=? WHERE vehicle_id=?").run(data.status||row.status,fingerprint(details),now,now,row.vehicle_id);
    return {status:data.status||row.status};
  });
  app.syncMarketplace=async()=>{
    if(!ready()||!app.db.prepare("SELECT id FROM marketplace_auth WHERE id=1").get())return;
    const rows=app.db.prepare(`SELECT l.vehicle_id,l.item_id,l.status,l.manual_pause,l.synced_fingerprint,v.status AS vehicle_status FROM marketplace_listings l JOIN vehicles v ON v.id=l.vehicle_id
      WHERE l.status IN ('active','paused','under_review') ORDER BY l.vehicle_id LIMIT 100`).all();
    for(const row of rows){const target=row.vehicle_status==="publicado"&&!row.manual_pause?"active":"paused";
      try{if(row.status==="under_review"){
          const checked=await remote("/items/"+row.item_id,await access(app.db));
          app.db.prepare("UPDATE marketplace_listings SET status=?,last_sync_at=?,updated_at=? WHERE vehicle_id=?").run(checked.status,U.nowIso(),U.nowIso(),row.vehicle_id);
          if(checked.status==="under_review")continue;
          row.status=checked.status;
        }
        if(row.status!==target){const data=await remote("/items/"+row.item_id,await access(app.db),"PUT",{status:target});app.db.prepare("UPDATE marketplace_listings SET status=?,last_error=NULL,last_sync_at=?,updated_at=? WHERE vehicle_id=?").run(data.status||target,U.nowIso(),U.nowIso(),row.vehicle_id);}
        if(target==="active"){
          const v=app.db.prepare("SELECT * FROM vehicles WHERE id=?").get(row.vehicle_id),details=listingData(app.db,v,C.getSettings(app.db));
          if(details.price&&details.pictures.length&&fingerprint(details)!==row.synced_fingerprint){
            await remote("/items/"+row.item_id,await access(app.db),"PUT",details);
            app.db.prepare("UPDATE marketplace_listings SET synced_fingerprint=?,last_error=NULL,last_sync_at=?,updated_at=? WHERE vehicle_id=?").run(fingerprint(details),U.nowIso(),U.nowIso(),row.vehicle_id);
          }
        }}
      catch(e){app.db.prepare("UPDATE marketplace_listings SET last_error=?,updated_at=? WHERE vehicle_id=?").run(e.message,U.nowIso(),row.vehicle_id);}}
  };
};
