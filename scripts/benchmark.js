// Medición de rendimiento con datos sintéticos (500 unidades, 2.000 clientes) en una base temporal. Uso: node scripts/benchmark.js
const http=require("http");const {createApp}=require("../server.js");const U=require("../src/util");
process.env.BOOTSTRAP_ADMIN_PASSWORD="Admin12345!";
const app=createApp({dataDir:require("fs").mkdtempSync(require("path").join(require("os").tmpdir(),"lake-bench-")),quiet:true});const db=app.db;
const brands=[["Toyota","Corolla"],["Ford","Ka"],["Fiat","Cronos"],["VW","Gol"],["Chevrolet","Onix"],["Renault","Sandero"],["Peugeot","208"],["Toyota","Hilux"]];
const st=["publicado","listo","preparacion","publicado","vendido"];const now=U.nowIso();
db.exec("BEGIN");
for(let i=1;i<=2000;i++) db.prepare("INSERT INTO customers (name, phone, interests, created_at, updated_at) VALUES (?,?,?,?,?)").run("Cliente "+i,"+54 9 342 "+(1000000+i),brands[i%8].join(" "),now,now);
for(let i=1;i<=500;i++){const [b,m]=brands[i%8];const code="LM-"+String(i).padStart(4,"0");
  const id=db.prepare("INSERT INTO vehicles (code,slug,brand,model,year,km,currency,purchase_price,list_price,status,intake_date,description,fuel,transmission,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(code,code.toLowerCase(),b,m,2015+i%9,10000*i%200000,"ARS",8e6+i*1000,1e7+i*1000,st[i%5],U.todayAR(-(i%200)),"Descripción de prueba de rendimiento con más de cuarenta caracteres.","Nafta","Manual",now,now).lastInsertRowid;
  if(i%3===0) db.prepare("INSERT INTO expenses (kind,vehicle_id,category,date,amount,currency,created_at,updated_at) VALUES ('costo_unidad',?,?,?,?,?,?,?)").run(id,"Taller",U.todayAR(),100000,"ARS",now,now);
  if(i%2===0) db.prepare("INSERT INTO leads (customer_id,vehicle_id,source,status,created_at,updated_at) VALUES (?,?,?,?,?,?)").run(1+i%2000,id,"Sitio web","nueva",now,now);}
db.exec("COMMIT");
const srv=http.createServer(app.handler).listen(0,async()=>{const base="http://127.0.0.1:"+srv.address().port;let cookie="";
  const r=await fetch(base+"/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json","X-Requested-With":"lake-panel"},body:JSON.stringify({email:"admin@autos.app",password:"Admin12345!"})});cookie=r.headers.get("set-cookie").split(";")[0];
  for(const p of ["/api/dashboard","/api/vehicles","/api/vehicles?status=stock","/api/customers","/api/leads","/autos","/autos?marca=Toyota","/api/vehicles/1/matches","/api/reports/stock"]){
    const t=Date.now();const res=await fetch(base+p,{headers:{cookie}});await res.text();console.log(String(Date.now()-t).padStart(6)+" ms  "+res.status+"  "+p);}
  srv.close();});
