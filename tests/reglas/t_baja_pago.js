// Requiere el emulador de Firestore. Nunca usar datos reales.
const fs=require('node:fs'), assert=require('node:assert/strict');
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const codigo=fs.readFileSync('logic/pagos.js','utf8');
const base={id:'C',estado:'activo',cuotaQ:100,totalCuotas:4,pagado:1,saldoProxCuota:55};
const pago={id:'P',cred:'C',estado:'confirmado',monto:100,fecha:'2026-12-13'};
const mov={id:'D',tipo:'deposito',fecha:pago.fecha,monto:100,conceptoPago:'P'};
const motivo={eliminado:true,eliminadoRazon:'Monto incorrecto',eliminadoPorUid:'admin'};
function panel(db,admin=false){
  const S=structuredClone({creds:[base],pagos:[pago],movimientos:[mov],clientes:[]});
  S.currentUser={uid:'admin'};
  const avisos=[], consultas=[], modales=[];
  const auth={currentUser:{uid:'admin',getIdToken:async()=>'simulado'}};
  const fetch=async(url,opts)=>{
    consultas.push(JSON.parse(opts.body));
    return {ok:false,json:async()=>({error:'La factura ya tiene número.'})};
  };
  const fn=new Function('db','S','DB','window','requireDeletePermission','relojPagasi','toast','nav','qbCorrelativoActivo',
    'isAdminUser','auth','fetch','WA_URL_EQUIPO','confirmarEliminacion','fmt',
    codigo+'\nreturn {confirmarDelPago,ejecutarDelPago};');
  const api=fn(db,S,{getNrosFactura:async()=>({})},{},()=>true,{paraVenta:async()=>({iso:'2026-12-17T04:00:00.000Z'})},
    (msg,tipo)=>avisos.push({msg,tipo}),()=>{},()=>true,()=>admin,auth,fetch,'local',m=>modales.push(m),String);
  return {api,S,avisos,modales,consultas,baja:(modo='completo')=>api.ejecutarDelPago({...pago},modo,motivo)};
}
(async()=>{
  const host=process.env.FIRESTORE_EMULATOR_HOST||'';
  assert.match(host,/^127\.0\.0\.1:\d+$/);
  const env=await initializeTestEnvironment({projectId:'demo-pagasi-pagos',
    firestore:{host:'127.0.0.1',port:Number(host.split(':')[1]),rules:fs.readFileSync('firestore.rules','utf8')}});
  try{
    const db=env.authenticatedContext('admin').firestore();
    const leer=async path=>(await db.doc(path).get({source:'server'})).data();
    async function iniciar(extra={}){
      await env.clearFirestore();
      await env.withSecurityRulesDisabled(async ctx=>{
        const gestor=ctx.firestore();
        const datos={'usuarios/admin':{rol:'Administrador'},'usuarios/otro':{rol:'Gerente',permisos:['pagos']},
          'pagos/P':pago,'pagos/A':{...pago,id:'A',monto:45},'creditos/C':base,
          'movimientos/O':{...mov,id:'O',conceptoPago:'OTRO',concepto:'Pago cuota · C'},'movimientos/D':mov,...extra};
        await Promise.all(Object.entries(datos).map(([ruta,d])=>gestor.doc(ruta).set(d)));
      });
    }
    const intacto=async p=>{
      assert.equal(p.avisos.length,1);
      assert.equal(p.avisos[0].tipo,'error');
      assert.deepEqual(p.S.pagos,[pago]);
      assert.deepEqual(p.S.movimientos,[mov]);
      assert.deepEqual(p.S.creds,[base]);
      assert.deepEqual(await leer('pagos/P'),pago);
      assert.deepEqual(await leer('movimientos/D'),mov);
      assert.deepEqual(await leer('creditos/C'),base);
    };
    await iniciar({'imprentaAutoPagos/P':{reservado:true},
      'imprentaAutoControl/F':{modo:'produccion',estado:'pendiente',creditoId:'C',numero:'',partes:[{pagoId:'A'},{pagoId:'P'}]}});
    let p=panel(db);
    await p.api.confirmarDelPago('P');
    await intacto(p);
    assert.match(p.avisos[0].msg,/reservado/);
    p=panel(db,true);
    await p.api.confirmarDelPago('P');
    assert.equal(p.modales.length,1);
    assert.equal(p.consultas.length,0);
    await p.modales[0].onConfirm(motivo);
    assert.equal(p.consultas[0].accion,'bajaPagoReservado');
    assert.equal(p.consultas[0].id,'P');
    await intacto(p);
    assert.match(p.avisos[0].msg,/ya tiene número/);
    console.log('OK El administrador debe confirmar y el servidor puede detener una baja si la factura cambió.');
    // Simular que la reserva llega cuando el diálogo ya estaba abierto.
    for(const modo of ['completo','mantener']){
      p=panel(db);
      await p.baja(modo);
      await intacto(p);
      assert.match(p.avisos[0].msg,/reservado/);
    }
    console.log('OK La reserva automática bloquea la baja antes del diálogo y al guardar ambos modos.');
    await iniciar();
    p=panel(env.authenticatedContext('otro').firestore());
    await p.baja();
    await intacto(p);
    console.log('OK El rechazo por permisos no altera crédito, pago, movimiento ni pantalla.');
    p=panel(db);
    await p.baja();
    assert.equal(p.avisos[0].tipo,'info',p.avisos[0].msg);
    assert.equal((await leer('pagos/P')).eliminado,true);
    assert.equal((await leer('movimientos/D')).eliminadoRazon,motivo.eliminadoRazon);
    assert.equal((await leer('movimientos/O')).eliminado,undefined);
    assert.equal((await leer('creditos/C')).pagado,0);
    assert.equal((await leer('creditos/C')).saldoProxCuota,55);
    assert.equal(p.S.creds[0].pagosRegistrados[0].pagoId,'A');
    assert.equal(p.S.movimientos[0].eliminado,true);
    assert.equal(p.S.pagos[0].eliminado,true);
    await panel(db).baja();
    assert.equal((await leer('movimientos/O')).eliminado,undefined);
    console.log('OK Usa pagos del servidor, conserva el depósito ajeno y no repite la baja.');
    await iniciar();
    p=panel(db);
    await p.baja('mantener');
    assert.equal((await leer('pagos/P')).mantenerEnAmortizacion,true);
    assert.equal((await leer('creditos/C')).pagado,1);
    assert.deepEqual(await leer('movimientos/D'),mov);
    console.log('OK La opción de mantener en amortización respeta el depósito y las cuotas.');
    await iniciar({'movimientos/B':{...mov,id:'B'}});
    p=panel(db);
    await p.baja();
    await intacto(p);
    assert.match(p.avisos[0].msg,/varios movimientos/);
    console.log('OK Se detiene ante varios movimientos activos para el mismo pago.');
  }finally{await env.cleanup();}
})().catch(e=>{ console.error(e); process.exitCode=1; });
