// FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node tests/reglas/t_edicion_credito.js
const fs=require('fs'), path=require('path'),assert=require('node:assert/strict');
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing');
const entorno=require('../edicion-entorno.cjs');
(async()=>{
  const port=Number((process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':')[1]);
  const env=await initializeTestEnvironment({projectId:'demo-pagasi-edicion',firestore:{
    host:'127.0.0.1',port,rules:fs.readFileSync(path.resolve(__dirname,'../../firestore.rules'),'utf8')}});
  try{
    const admin=env.authenticatedContext('admin1').firestore(), vendedor=env.authenticatedContext('v1').firestore();
    async function alta(escena,reserva=false){
      await env.clearFirestore();
      await env.withSecurityRulesDisabled(async ctx=>{
        const db=ctx.firestore(), b=db.batch();
        for(const col of ['creds','pagos','motos','clientes','movimientos','egresos']){
          for(const d of escena.S[col]) b.set(db.collection(col==='creds'?'creditos':col).doc(String(d.id)),d);
        }
        b.set(db.doc('usuarios/admin1'),escena.S.currentUser);
        b.set(db.doc('usuarios/v1'),{rol:'Vendedor',nombre:'Prueba'});
        if(reserva) b.set(db.doc('imprentaAutoPagos/P'),{reservado:true});
        await b.commit();
      });
    }
    const lectura=async ruta=>(await admin.doc(ruta).get({source:'server'})).data();
    let t=entorno(admin); await alta(t);
    await assertFails(admin.doc('creditos/M-100').update({ini:1800,fin:950}));
    await assertFails(vendedor.doc('creditos/M-100').update({ini:1700,fin:500}));
    await assertFails(admin.doc('creditos/M-100').update({cuotaQ:99}));
    await vendedor.doc('creditos/M-100').update({notas:'Se conserva'});
    console.log('OK   Las pestañas antiguas no pueden cambiar solo el importe. Notas siguen disponibles.');
    assert(await t.guardar());
    const c=await lectura('creditos/M-100');
    assert.equal(c.ini,1800);assert.equal(c.notas,'Se conserva');assert.equal(c.contratoTexto,'consolidado');
    assert.equal((await lectura('motos/8')).modelo,'Modelo B');
    assert.equal((await lectura('clientes/99')).ciudad,'Ciudad');
    for(const r of ['pagos/P','movimientos/D','egresos/10','movimientos/R10'])assert.equal((await lectura(r)).monto,1800,r);
    for(const r of ['movimientos/R11','egresos/11'])assert.equal((await lectura(r)).monto,950,r);
    assert.equal((await lectura('logs/'+c.edicionId)).detalle.ajustes.length,6);
    console.log('OK   El SDK y las reglas guardan los registros enlazados y la bitácora juntos.');
    await assert.rejects(t.guardar());
    assert.equal((await admin.collection('pagos').get()).size,1);
    console.log('OK   Repetir una edición obsoleta no duplica cobros.');
    t=entorno(admin); await alta(t,true);
    await assert.rejects(t.guardar(),e=>e.code==='permission-denied');
    assert.equal((await lectura('creditos/M-100')).ini,880);
    assert.equal((await lectura('motos/8')).modelo,'Modelo A');
    assert.equal((await lectura('movimientos/R11')).monto,1320);
    assert.equal((await lectura('clientes/99')).ciudad,undefined);
    assert.equal((await admin.collection('logs').get()).size,0);
    assert.equal(t.c.ini,880);assert.equal(t.moto.ini,880);
    console.log('OK   El bloqueo de facturación revierte toda la operación, también en memoria.');
    t=entorno(admin); await alta(t);
    await admin.doc('motos/8').update({color:'Rojo'});
    await assert.rejects(t.guardar(),/datos cambiaron/);
    assert.equal((await lectura('pagos/P')).monto,880);
    console.log('OK   Una modificación concurrente detiene el guardado.');
    t=entorno(admin); await alta(t);t.o.u={concesionarioId:'B'};
    await t.guardar();assert.equal((await lectura('movimientos/R11')).concesionarioId,'B');
    assert.equal((await lectura('motos/8')).concesionarioId,'B');
    assert.equal((await lectura('pagos/P')).concesionarioId,'B');
    console.log('OK   La sede nueva recibe el descuento del anticipo, sin duplicarlo.');
    t=entorno(admin); entorno.partida(t); await alta(t);
    t.o.pedir=()=> '1000,25';
    await t.guardar();
    assert.equal((await lectura('movimientos/D2')).monto,799.75);
    assert.equal((await lectura('pagos/P')).monto,1000.25);
    assert.equal((await lectura('egresos/12')).monto,799.75);
    assert.equal((await lectura('creditos/M-100')).inicialPartes[1].monto,799.75);
    console.log('OK   Dos partes de la inicial con sus depósitos y retiros.');
    t=entorno(admin);t.o.corta=true;t.o.u={fecha:'2026-12-03'};await alta(t);
    await t.guardar();
    for(const r of ['creditos/M-100','pagos/P','movimientos/D','egresos/10','movimientos/R10','egresos/11','movimientos/R11'])
      assert.equal((await lectura(r)).fecha,t.o.u.fecha,r);
    console.log('OK   La edición de fecha conserva el vínculo de cada movimiento.');
    t=entorno(vendedor);await alta(t);
    t.S.currentUser={uid:'v1',rol:'Vendedor',nombre:'Prueba'};
    await assert.rejects(t.guardar(),/Administración/);
    t.o.u={cuotaQ:99,cuota:99,cuotaM:198,total:2376};
    await t.guardar();
    assert.equal((await lectura('motos/8')).cuotaQ,99);
    assert.equal((await lectura('pagos/P')).monto,880);
    console.log('OK   Editar solo la cuota actualiza la moto sin permiso para cambiar cobros.');
  } finally { await env.cleanup(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
