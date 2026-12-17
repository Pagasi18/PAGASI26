// Solo emulador. Ejecutar como las demás pruebas de tests/reglas.
const fs = require('node:fs'), assert = require('node:assert/strict');
const {initializeTestEnvironment} = require('@firebase/rules-unit-testing');
const core = fs.readFileSync('assets/pagasi-app.js','utf8');
const logica = fs.readFileSync('logic/concesionarios.js','utf8');
const extraer = (s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
const codigo = extraer(core,'DB.operarAnticipo =','DB.delMovimiento =') +
  extraer(logica,'function _concAnticipoMovimiento(','function _concErrorAnticipo(');
function entorno(db,uid){
  const S = {currentUser:{uid,nombre:uid},concesionarios:[{id:'A'},{id:'B'}]};
  // Simula una interfaz con el permiso desactualizado. Las reglas tienen la última palabra.
  return new Function('db','S','DB','window','_cuentasBanc','CUENTA_ANTICIPOS','isAdminUser','canDeleteAction',
    codigo+';return DB;')(db,S,{}, {},[{nombre:'Caja'},{nombre:'Banco'}],'Anticipos en concesionarios',()=>uid==='adm',()=>true);
}
(async()=>{
  const host = process.env.FIRESTORE_EMULATOR_HOST || '';
  assert.match(host,/^127\.0\.0\.1:\d+$/);
  const env = await initializeTestEnvironment({projectId:'demo-pagasi-anticipos',
    firestore:{host:'127.0.0.1',port:Number(host.split(':')[1]),rules:fs.readFileSync('firestore.rules','utf8')}});
  try{
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore();
      for(const id of ['A','B']) await db.doc('concesionarios/'+id).set({id,nombre:id,anticipos:[]});
      await db.doc('usuarios/adm').set({rol:'Administrador'});
      await db.doc('usuarios/ger').set({rol:'Gerente',permisos:[]});
    });
    const db=env.authenticatedContext('adm').firestore();
    const adm=entorno(db,'adm'),ger=entorno(env.authenticatedContext('ger').firestore(),'ger');
    const leer=async ruta=>(await db.doc(ruta).get({source:'server'})).data();
    const sede=async()=> (await leer('concesionarios/A')).anticipos;
    const mov=id=>leer('movimientos/MOV-ANT-'+id);
    const datos={fecha:'2026-11-09',monto:7000,cuenta:'Banco',ref:'00352'};
    const alta=id=>({operacion:'alta',id,datos});
    const r=await Promise.allSettled([adm.operarAnticipo('A',alta('ANT-1')),ger.operarAnticipo('A',alta('ANT-2'))]);
    assert.equal(r.filter(x=>x.status==='fulfilled').length,1);
    assert.match(r.find(x=>x.status==='rejected').reason.message,/ya está registrada/);
    const [ant]=await sede(), id=ant.id;
    assert.equal((await sede()).length,1);
    assert.equal((await db.collection('movimientos').get()).size,1);
    await assert.rejects(adm.operarAnticipo('B',alta('ANT-3')),/ya está registrada/);
    await assert.rejects(ger.operarAnticipo('A',{...alta('ANT-4'),datos:{...datos,ref:'123'}}),e=>!!e.clave);
    console.log('OK Dos usuarios concurrentes, referencias cruzadas y coincidencias con otra referencia.');
    const anulacion={operacion:'anular',anterior:ant,id,motivo:'Prueba'};
    await assert.rejects(ger.operarAnticipo('A',anulacion),e=>e.code==='permission-denied');
    assert.equal((await sede())[0].eliminado,undefined);
    assert.equal((await mov(id)).eliminado,undefined);
    console.log('OK Permiso denegado en Cuentas revierte ambos cambios.');
    const editar={operacion:'editar',id,anterior:ant,datos:{...datos,monto:5000,ref:'0900',cuenta:'Caja'},motivo:'Corrección'};
    await assert.rejects(ger.operarAnticipo('A',editar),/administrador/);
    const editado=await adm.operarAnticipo('A',editar);
    assert.equal((await sede())[0].ref,'0900');
    const m=await mov(id);
    assert.equal(m.monto,5000);assert.equal(m.cuentaOrigen,'Caja');assert.equal(m.referencia,'0900');
    assert.equal(m.historialAnticipo[1].anterior.monto,7000);
    await assert.rejects(adm.operarAnticipo('A',anulacion),/cambió/);
    await assert.rejects(adm.adjuntarComprobanteAnticipo('A',ant,{comprobante:'viejo'}),/Cambió/);
    await adm.adjuntarComprobanteAnticipo('A',editado,{comprobante:'nuevo',comprobanteSubidoEn:'2026-12-16'});
    await adm.operarAnticipo('A',{...anulacion,anterior:editado});
    assert.equal((await sede())[0].comprobante,'nuevo');
    assert.equal((await sede())[0].eliminado,true);assert.equal((await mov(id)).eliminado,true);
    console.log('OK Corrección, historial, foto tardía, pestaña obsoleta y anulación conjunta.');
    await adm.operarAnticipo('A',{...alta('ANT-5'),datos:{...datos,monto:-400}});
    assert.equal((await mov('ANT-5')).cuentaDestino,'Banco');
    assert.equal((await sede()).length,2);
    console.log('OK Devolución y conservación de la baja histórica.');
  }finally{await env.cleanup();}
})().catch(e=>{console.error(e);process.exitCode=1;});
