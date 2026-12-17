'use strict';
// Prueba aislada de la baja y la cola real de Firestore, sin proveedor externo.
const assert=require('node:assert/strict'), path=require('node:path');
const local=require('node:module').createRequire(path.resolve('functions/package.json'));
const {initializeApp,deleteApp}=local('firebase-admin/app');
const {getFirestore}=local('firebase-admin/firestore');
const {crearImprentaAutomatica}=require('../functions/lib/imprenta-automatica');
const {cargarMotor}=require('../functions/lib/imprenta-fiscal');
assert.match(process.env.FIRESTORE_EMULATOR_HOST||'', /^127\.0\.0\.1:\d+$/);
const app=initializeApp({projectId:'demo-bajas-'+Date.now()}), db=getFirestore(app);
const fecha='2026-12-14', reloj=()=>new Date('2026-12-17T05:00:00Z');
const admin={empresa:'26',admin:true,uid:'adm'}, rol={rol:'Administrador',nombre:'Ejemplo'};
const svc=crearImprentaAutomatica({db,reloj,motor:cargarMotor(path.resolve('logic')),proveedor:{}});
const put=(ruta,v)=>db.doc(ruta).set(v), leer=async ruta=>(await db.doc(ruta).get()).data();
const buscar=async (col,cred)=>(await db.collection(col).where('creditoId','==',cred).get()).docs.map(x=>x.data());
const lista=cred=>buscar('imprentaAutoFacturas',cred);
async function caso(cred,cuotaQ,importes,yaRetirado=false){
  await put('creditos/'+cred,{id:cred,estado:'activo',cli:'Ejemplo',clienteId:'F',fecha:'2026-12-01',cuotaQ,
    totalCuotas:12,precio:1100,ini:300,total:12*cuotaQ});
  const pagos=[];
  for(const [i,monto] of importes.entries()){
    const id='PAG-'+cred+'-'+i;
    const p={id,cred,monto,fecha,estado:'confirmado',metodo:'Binance 26',referencia:i?'ABC':'PREVIO'};
    await put('pagos/'+id,p);
    await put('movimientos/'+id,{id,tipo:'deposito',fecha,conceptoPago:id,monto,
      ...(yaRetirado && i===1?{eliminado:true,eliminadoPor:'Anterior'}:{})});
    await svc.pagoCambiado(null,p);
    pagos.push(p);
  }
  return {...pagos[1],razon:'Monto incorrecto'};
}
(async()=>{
  await put('imprentaAutomatica/ajustes',{activo:true,modo:'produccion',desde:'2026-12-10',activadoEn:0});
  await put('imprentaAutomatica/estado',{enCurso:'otra-factura',ultimoEmitido:80});
  await put('config/imprenta',{ambiente:'produccion',correoRespaldo:'prueba@example.test'});
  await put('clientes/F',{nombre:'Prueba Local',cedula:'V12345678',email:'prueba@example.test'});
  await put('tasas/'+fecha,{usd:890});
  await put('contadores/facturas2',{ultimo:81});
  await put('usuarios/adm',rol);
  const p=await caso('A',95,[0.32,96.10,94.68],true);
  const quitar=(datos=p)=>svc.eliminarReservado(admin,datos);
  assert.equal((await lista('A')).length,2);
  await assert.rejects(svc.eliminarReservado({...admin,empresa:'18'},p),e=>e.status===403);
  await assert.rejects(svc.eliminarReservado({...admin,admin:false},p),e=>e.status===403);
  await put('usuarios/adm',{...rol,suspendido:true});
  await assert.rejects(quitar(),e=>e.status===403);
  await put('usuarios/adm',rol);
  await assert.rejects(quitar({...p,monto:1}),e=>e.status===409);
  const primera=(await lista('A'))[0];
  for(const proteccion of [{numero:'0050'},{numeroControl:'001'},{estado:'enviando'},{estado:'requiere_revision'},{estado:'emitida'}]){
    await put('imprentaAutoFacturas/'+primera.id,{...primera,...proteccion});
    await assert.rejects(quitar(),e=>e.status===409);
    assert.equal((await leer('pagos/'+p.id)).eliminado,undefined);
    assert.equal((await lista('A')).length,2);
    assert.equal((await leer('creditos/A')).pagado,undefined);
  }
  await put('imprentaAutoFacturas/'+primera.id,primera);
  console.log('OK Solo administrador activo y únicamente borradores pendientes sin envío ni número.');
  const r=await quitar();
  assert.equal(r.movId,null);
  assert.equal(r.cambios.pagado,1);
  assert.equal(r.cambios.saldoProxCuota,95);
  assert.equal((await leer('movimientos/'+p.id)).eliminadoPor,'Anterior');
  assert.equal((await leer('pagos/'+p.id)).eliminado,true);
  assert.equal((await leer('imprentaAutoPagos/'+p.id)).reservado,false);
  assert.equal((await leer('imprentaAutoPagos/PAG-A-2')).reservado,true);
  assert.deepEqual((await lista('A')).map(d=>[d.cobrado,d.numero,d.estado]),[[95,'','pendiente']]);
  assert.equal((await buscar('imprentaAutoControl','A')).length,1);
  const estado=await leer('imprentaAutoCreditos/produccion-A');
  assert.deepEqual(Object.keys(estado.consumidas).sort(),['PAG-A-0:1','PAG-A-2:1']);
  assert.equal((await db.collectionGroup('borradores').get()).size,2);
  await svc.pagoCambiado(p,{...p,...r.baja});
  assert.equal((await lista('A')).length,1);
  await assert.rejects(quitar(),e=>e.status===409);
  console.log('OK Reagrupa dos borradores sin repetir la baja ni alterar el depósito retirado.');
  const q=await caso('B',174,[150,83.20,24]);
  const resultados=await Promise.allSettled([quitar(q),quitar(q)]);
  assert.equal(resultados.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await leer('movimientos/'+q.id)).eliminado,true);
  assert.equal((await leer('movimientos/PAG-B-2')).eliminado,undefined);
  assert.equal((await leer('imprentaAutoPagos/PAG-B-0')).reservado,true);
  assert.equal((await leer('imprentaAutoPagos/PAG-B-2')).reservado,true);
  assert.deepEqual((await lista('B')).map(d=>d.partes.map(p=>p.centavos)),[[15000,2400]]);
  assert.equal((await leer('creditos/B')).pagado,1);
  assert.equal((await db.collection('logs').get()).size,2);
  console.log('OK Dos intentos concurrentes producen una baja y conservan el abono anterior y el pago nuevo.');
  const t=await caso('C',100,[5,95]);
  await quitar(t);
  assert.equal((await lista('C')).length,0);
  assert.equal((await leer('imprentaAutoCreditos/produccion-C')).estado,'abono_en_espera');
  assert.equal((await leer('imprentaAutoPagos/PAG-C-0')).reservado,false);
  assert.equal((await leer('contadores/facturas2')).ultimo,81);
  assert.equal((await leer('imprentaAutomatica/estado')).enCurso,'otra-factura');
  console.log('OK Una cuota incompleta queda pendiente de cierre sin tomar números ni enviar a la imprenta.');
})().catch(e=>{console.error(e); process.exitCode=1;}).finally(()=>deleteApp(app));
