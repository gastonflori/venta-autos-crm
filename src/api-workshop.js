"use strict";
const U = require("./util");
const F = require("./finance");
const { tx } = require("./db");
const { helpers: { audit } } = require("./api");

module.exports = app => {
  const r = app.route;
  const ORDER = ["pendiente", "en_curso", "en_espera", "terminada", "cancelada"];
  const ITEM = ["pendiente", "en_curso", "en_espera", "hecho", "cancelado"];
  const one = (db, table, id) => {
    const v = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(Number(id));
    if (!v) throw U.notFound("Orden o trabajo no encontrado");
    return v;
  };
  const event = (ctx, id, item, summary) => ctx.db.prepare("INSERT INTO work_events(order_id,item_id,user_id,at,summary) VALUES(?,?,?,?,?)").run(id,item,ctx.user.id,U.nowIso(),summary);
  const provider = (db, id) => {
    if (id && !db.prepare("SELECT id FROM providers WHERE id=? AND deleted_at IS NULL").get(id)) throw U.bad("Proveedor de taller no encontrado");
  };
  const read = (ctx, order) => {
    const v = one(ctx.db,"vehicles",order.vehicle_id);
    const costs = ctx.can("vehicles.costs");
    const items = ctx.db.prepare("SELECT * FROM work_items WHERE order_id=? ORDER BY id").all(order.id);
    const out = { ...order, vehicle:{id:v.id,code:v.code,brand:v.brand,model:v.model,year:v.year,plate:v.plate,status:v.status,location:v.location,currency:v.currency},
      provider_name:order.provider_id ? ctx.db.prepare("SELECT name FROM providers WHERE id=?").get(order.provider_id)?.name : null,
      items:items.map(i => costs ? i : {id:i.id,order_id:i.order_id,title:i.title,notes:i.notes,status:i.status,due_at:i.due_at,completed_at:i.completed_at}),
      events:ctx.db.prepare("SELECT e.at,e.summary,u.name AS user_name FROM work_events e LEFT JOIN users u ON u.id=e.user_id WHERE e.order_id=? ORDER BY e.id DESC LIMIT 100").all(order.id) };
    if (costs) {
      out.estimated = U.r2(items.filter(i=>i.status!=="cancelado").reduce((n,i)=>n+(i.estimate||0),0));
      out.actual = U.r2(items.reduce((n,i)=>n+(i.actual||0),0));
      out.economics = F.vehicleEconomics(ctx.db,v);
    } else { delete out.budget; }
    return out;
  };
  r("GET","/api/work-orders",{perm:"vehicles.read"},ctx=>{
    let w="WHERE v.deleted_at IS NULL", p=[];
    if(ctx.query.vehicle_id){w+=" AND o.vehicle_id=?";p.push(Number(ctx.query.vehicle_id));}
    if(ctx.query.status){w+=" AND o.status=?";p.push(U.oneOf(ctx.query.status,ORDER));}
    const rows=ctx.db.prepare(`SELECT o.*,v.code,v.brand,v.model,v.year,v.plate,v.location,v.currency,v.status AS vehicle_status,p.name AS provider_name,
      (SELECT COUNT(*) FROM work_items i WHERE i.order_id=o.id AND i.status NOT IN ('hecho','cancelado')) AS pending,
      (SELECT COUNT(*) FROM work_items i WHERE i.order_id=o.id) AS item_count
      FROM work_orders o JOIN vehicles v ON v.id=o.vehicle_id LEFT JOIN providers p ON p.id=o.provider_id ${w} ORDER BY CASE WHEN o.status IN ('terminada','cancelada') THEN 1 ELSE 0 END,o.due_at IS NULL,o.due_at,o.id DESC LIMIT 500`).all(...p);
    return {rows:rows.map(z=>ctx.can("vehicles.costs")?z:((({budget,...safe})=>safe)(z)))};
  });
  r("POST","/api/work-orders",{perm:"expenses.write"},ctx=>tx(ctx.db,()=>{
    const b=ctx.body,v=one(ctx.db,"vehicles",b.vehicle_id),pid=U.idOrNull(b.provider_id);provider(ctx.db,pid);
    if(v.deleted_at||["vendido","entregado","retirado","reservado"].includes(v.status))throw U.bad("La unidad no está disponible para preparación en taller");
    const title=U.str(b.title,{max:120,required:true,label:"Motivo del ingreso"});
    const budget=U.num(b.budget,{min:0,label:"Presupuesto máximo"});
    const now=U.nowIso(),date=U.todayAR(),due=U.date(b.due_at,{label:"Fecha prevista"});
    const id=Number(ctx.db.prepare("INSERT INTO work_orders(vehicle_id,provider_id,title,notes,opened_at,due_at,budget,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(v.id,pid,title,U.str(b.notes,{max:2000}),date,due,budget,ctx.user.id,now,now).lastInsertRowid);
    if(["ingresado","revision","listo","publicado"].includes(v.status)){
      ctx.db.prepare("UPDATE vehicles SET status='preparacion',updated_at=? WHERE id=?").run(now,v.id);
      audit(ctx,"vehicle",v.id,"status",`En preparación por orden de taller #${id}`);
    }
    const location=U.str(b.location,{max:60,label:"Ubicación"});
    if(location)ctx.db.prepare("UPDATE vehicles SET location=?,updated_at=? WHERE id=?").run(location,now,v.id);
    event(ctx,id,null,"Orden abierta: "+title);audit(ctx,"vehicle",v.id,"work_order",`Orden de taller #${id} abierta`);
    return {id};
  }));
  r("GET","/api/work-orders/:id",{perm:"vehicles.read"},ctx=>read(ctx,one(ctx.db,"work_orders",ctx.params.id)));
  r("PUT","/api/work-orders/:id",{perm:"expenses.write"},ctx=>tx(ctx.db,()=>{
    const o=one(ctx.db,"work_orders",ctx.params.id),b=ctx.body;
    const status=U.oneOf(b.status??o.status,ORDER),pid=U.idOrNull(b.provider_id??o.provider_id);provider(ctx.db,pid);
    const left=ctx.db.prepare("SELECT COUNT(*) n FROM work_items WHERE order_id=? AND status NOT IN ('hecho','cancelado')").get(o.id).n;
    if(status==="terminada"&&left)throw U.bad(`Quedan ${left} trabajos pendientes. Completalos o cancelalos antes de cerrar.`);
    if(status==="cancelada"&&ctx.db.prepare("SELECT COUNT(*) n FROM work_items WHERE order_id=? AND actual>0").get(o.id).n)throw U.bad("La orden tiene gastos reales. Mantené su historial y cerrala al completar los trabajos.");
    const title=U.str(b.title??o.title,{max:120,required:true,label:"Motivo"}),budget=U.num(b.budget??o.budget,{min:0,label:"Presupuesto máximo"}),due=U.date(b.due_at??o.due_at,{label:"Fecha prevista"});
    ctx.db.prepare("UPDATE work_orders SET title=?,notes=?,provider_id=?,status=?,due_at=?,budget=?,completed_at=?,updated_at=? WHERE id=?")
      .run(title,U.str(b.notes??o.notes,{max:2000}),pid,status,due,budget,status==="terminada"?(o.completed_at||U.nowIso()):null,U.nowIso(),o.id);
    if(status!==o.status)event(ctx,o.id,null,`Estado: ${o.status} → ${status}`);
    audit(ctx,"vehicle",o.vehicle_id,"work_order",`Orden de taller #${o.id} actualizada`);
    return {ok:true};
  }));
  r("POST","/api/work-orders/:id/items",{perm:"expenses.write"},ctx=>tx(ctx.db,()=>{
    const o=one(ctx.db,"work_orders",ctx.params.id);if(["terminada","cancelada"].includes(o.status))throw U.bad("La orden está cerrada");
    const b=ctx.body,title=U.str(b.title,{max:160,required:true,label:"Trabajo"}),estimate=U.num(b.estimate,{min:0,label:"Estimación"});
    const now=U.nowIso();const id=Number(ctx.db.prepare("INSERT INTO work_items(order_id,title,notes,estimate,due_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run(o.id,title,U.str(b.notes,{max:1500}),estimate,U.date(b.due_at,{label:"Fecha prevista"}),now,now).lastInsertRowid);
    event(ctx,o.id,id,"Trabajo agregado: "+title);return {id};
  }));
  r("PUT","/api/work-orders/:id/items/:itemId",{perm:"expenses.write"},ctx=>tx(ctx.db,()=>{
    const o=one(ctx.db,"work_orders",ctx.params.id),i=one(ctx.db,"work_items",ctx.params.itemId);
    if(i.order_id!==o.id)throw U.notFound("Trabajo no encontrado en esta orden");
    if(["terminada","cancelada"].includes(o.status))throw U.bad("La orden está cerrada");
    const b=ctx.body,status=U.oneOf(b.status??i.status,ITEM),actual=U.num(b.actual??i.actual,{min:0,label:"Costo real"});
    const estimate=U.num(b.estimate??i.estimate,{min:0,label:"Estimación"});
    if(status==="cancelado"&&actual>0)throw U.bad("Un trabajo con gasto real no se puede cancelar. Conservá su registro.");
    let expenseId=i.expense_id;
    if(actual!==i.actual){
      if(expenseId){
        const paid=ctx.db.prepare("SELECT COALESCE(SUM(amount),0) n FROM movements WHERE expense_id=? AND voided_at IS NULL").get(expenseId).n;
        if(actual < paid-0.009)throw U.bad("El costo no puede ser menor que lo ya pagado en Caja");
      }
      if(actual>0){
        if(expenseId)ctx.db.prepare("UPDATE expenses SET amount=?,description=?,updated_at=? WHERE id=?").run(actual,`Taller #${o.id}: ${i.title}`,U.nowIso(),expenseId);
        else {
          const v=one(ctx.db,"vehicles",o.vehicle_id),now=U.nowIso();
          expenseId=Number(ctx.db.prepare("INSERT INTO expenses(kind,vehicle_id,provider_id,category,description,date,amount,currency,created_by,created_at,updated_at) VALUES('costo_unidad',?,?,?,?,?,?,?,?,?,?)")
            .run(v.id,o.provider_id,"Taller y mecánica",`Taller #${o.id}: ${i.title}`,U.todayAR(),actual,v.currency,ctx.user.id,now,now).lastInsertRowid);
        }
      }else if(expenseId){ctx.db.prepare("UPDATE expenses SET voided_at=?,void_reason=? WHERE id=?").run(U.nowIso(),`Costo retirado de taller #${o.id}`,expenseId);expenseId=null;}
    }
    ctx.db.prepare("UPDATE work_items SET title=?,notes=?,status=?,estimate=?,actual=?,expense_id=?,due_at=?,completed_at=?,updated_at=? WHERE id=?")
      .run(U.str(b.title??i.title,{max:160,required:true}),U.str(b.notes??i.notes,{max:1500}),status,estimate,actual,expenseId,U.date(b.due_at??i.due_at,{label:"Fecha prevista"}),status==="hecho"?(i.completed_at||U.nowIso()):null,U.nowIso(),i.id);
    event(ctx,o.id,i.id,`${i.title}: ${i.status} → ${status}${actual!==i.actual?` · costo ${actual||0}`:""}`);
    audit(ctx,"vehicle",o.vehicle_id,"work_item",`Taller #${o.id}: ${i.title}`);
    return {ok:true,expense_id:expenseId};
  }));
};
