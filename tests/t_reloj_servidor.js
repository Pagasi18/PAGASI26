// Hora de la venta, aprobaciones y mora. Ninguna conexión a Firebase real.
const fs = require('fs'), path = require('path'), vm = require('vm');
const assert = require('node:assert/strict');
const leer = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const app = leer('assets/pagasi-app.js'), pagos = leer('logic/pagos.js');
const bloque = (src,ini,fin) => {
  const i = src.indexOf(ini), j = src.indexOf(fin,i);
  assert(i>=0 && j>i,ini);
  return src.slice(i,j);
};
const codigo = [
  bloque(app,'var relojPagasi =','// Cache local específica'),
  bloque(app,'function getCreditoTotalCuotas','function getCreditoCuotaBase'),
  bloque(pagos,'var _MORA_NO_RECALCULA','// NOTA COBRANZA'),
  leer('logic/aprobaciones.js')
].join('\n');
const ok = (texto,condicion) => { assert(condicion,texto); console.log('OK   '+texto); };
const ruta = 'projects/demo-pagasi/databases/(default)/documents';
function montar(){
  let reloj = 0, instante = '2026-12-16T03:59:59.500000Z', solicitudes = 0;
  const usuario = {uid:'demo',getIdToken: async renovar=>renovar?'renovado':'prueba'};
  const boton = {disabled:false,isConnected:true,textContent:'Aprobar'};
  const campos = {apr_ini_monto:{value:'500'},apr_ini_metodo:{value:'Banco'},apr_ini_ref:{value:''},ov:{style:{display:'flex'}}};
  const avisos=[],cambios=[],guardados=[];
  const guardar=o=>guardados.push({...o});
  const S = {currentUser:usuario,creds:[],pagos:[],movimientos:[]};
  class FechaEquipo extends Date {
    constructor(...a){super(...(a.length?a:['2030-08-01T12:00:00Z']));}
    static now(){return Date.parse('2030-08-01T12:00:00Z');}
  }
  const ctx = {
    FIREBASE_READY:true, FIREBASE_CONFIG:{projectId:'demo-pagasi'}, db:{}, auth:{currentUser:usuario},
    S, PLAN:{diasGracia:5}, Date:FechaEquipo, performance:{now:()=>reloj}, AbortController,
    setTimeout,clearTimeout,console:{warn(){}}, document:{querySelector:()=>boton},
    DB:{updateCred:(id,c)=>cambios.push([id,c]), saveCred:guardar, savePago:guardar, saveMovimiento:guardar},
    $:k=>campos[k],toast:m=>avisos.push(m),closeM(){},nav(){},fmt:String,
    fetch: async (url,opts)=>{
      solicitudes++;
      assert.equal(url,'https://firestore.googleapis.com/v1/'+ruta+':batchGet');
      assert.equal(opts.method,'POST');assert.equal(opts.cache,'no-store');
      assert.deepEqual(JSON.parse(opts.body).documents,[ruta+'/config/plan']);
      if(instante===null)throw Error('sin red');
      return {ok:true,json:async()=>[{found:{name:ruta+'/config/plan'},readTime:instante}]};
    }
  };
  ctx.window=ctx;
  vm.runInNewContext(codigo,ctx);
  return {ctx,S,boton,cambios,guardados,avisos,campos,avanzar:n=>reloj+=n,hora:t=>instante=t,peticiones:()=>solicitudes};
}
(async()=>{
  const prueba=montar(), {ctx,S,boton,cambios,guardados,avisos}=prueba;
  const a=ctx.relojPagasi.sincronizar(), b=ctx.relojPagasi.sincronizar();
  const t=await a;await b;
  ok('una lectura compartida de la hora de Firestore',prueba.peticiones()===1);
  ok('fecha de Caracas y sello UTC para la misma operación', t.fecha==='2026-12-15' && t.hora==='23:59' && t.iso==='2026-12-16T03:59:59.500Z');
  prueba.avanzar(600);
  ok('la fecha cambia a medianoche de Venezuela con la pestaña abierta',ctx.hoyLocalISO()==='2026-12-16' && ctx.relojPagasi.ahora().hora==='00:00');
  ok('una fecha elegida explícitamente se conserva',ctx.fechaLocalISO('2026-10-28')==='2026-10-28');
  const venta={id:'M-A',fecha:'2026-12-01',totalCuotas:12,pagado:0,estado:'activo',mora:0,concesionarioId:'demo'};
  S.creds=[venta,{...venta,id:'M-B',fecha:'2026-11-20'}];
  await ctx.calcularMoraAuto();
  ok('el equipo adelantado no marca atraso a una cuota que vence hoy', venta.mora===0 && venta.estado==='activo' && !venta.tuvoMoraHistorica);
  ok('la mora real se conserva',cambios.length===1 && cambios[0][0]==='M-B' && cambios[0][1].mora===11 && cambios[0][1].estado==='mora');
  prueba.avanzar(300000);prueba.hora(null);cambios.length=0;
  await ctx.calcularMoraAuto();
  ok('al fallar la nueva sincronización no se escribe mora',prueba.peticiones()===2 && !cambios.length);
  venta.estado='pendiente_revision';
  await ctx._aprAprobarConfirm(venta.id);
  ok('sin hora de servidor no hay aprobación parcial y se puede reintentar',!guardados.length && venta.estado==='pendiente_revision' && !boton.disabled && avisos.length>0);
  prueba.hora('fecha no válida');
  await ctx._aprAprobarConfirm(venta.id);
  ok('una respuesta inválida tampoco activa la solicitud', !guardados.length);
  prueba.hora('2026-12-16T04:12:00Z');
  await Promise.all([ctx._aprAprobarConfirm(venta.id),ctx._aprAprobarConfirm(venta.id)]);
  ok('aprobar respeta la fecha de la solicitud y fecha la aprobación con la del servidor',
     venta.fecha==='2026-12-01' && venta.aprobadoEn==='2026-12-16T04:12:00.000Z');
  ok('dos clics producen una sola inicial y un depósito con la misma fecha',guardados.length===3 &&
     S.pagos.length===1 && S.movimientos.length===1 && S.pagos[0].fecha==='2026-12-16' &&
     S.movimientos[0].fecha===S.pagos[0].fecha && S.movimientos[0].hora==='00:12');
  const cambio=montar();
  const enCurso=cambio.ctx.relojPagasi.sincronizar();
  cambio.ctx.auth.currentUser=null;
  await assert.rejects(enCurso);
  ok('no se utiliza la lectura pendiente al cerrar la sesión', cambio.ctx.relojPagasi.ahora()===null);
  const sinRespuesta=montar();
  sinRespuesta.ctx.fetch=()=>new Promise(()=>{});
  sinRespuesta.ctx.setTimeout=fn=>setTimeout(fn,5);
  await assert.rejects(sinRespuesta.ctx.relojPagasi.sincronizar());
  ok('un servidor que no responde libera el reintento',sinRespuesta.ctx.relojPagasi.ahora()===null);
})().catch(e=>{ console.log('FALLA '+e.stack);process.exitCode=1; });
