// Datos ficticios. La misma edición se prueba en memoria y con el SDK compat del emulador.
const fs=require('fs'),path=require('path');
const leer=nombre=>fs.readFileSync(path.join(__dirname,'..','logic',nombre+'.js'),'utf8');
const credito=leer('creditos');
function entorno(db){
  const fecha='2026-12-01', cuenta='Inicial en concesionario', ant='Anticipos en concesionarios';
  const user={uid:'admin1',rol:'Administrador',nombre:'Admin'};
  const c={id:'M-100',estado:'activo',cli:'Prueba',clienteId:99,fecha,concesionarioId:'A',
    motoId:'8',motoCreadaEnSolicitud:true,modelo:'Modelo A',precio:2200,precioBaseReal:2200,ini:880,fin:1320,
    contratoTexto:'consolidado',total:2952,cuota:123,cuotaQ:123,cuotaM:246,plazo:12,totalCuotas:24,pagado:0,mora:0};
  const moto={id:8,modelo:c.modelo,precio:c.precio,precioBaseReal:c.precio,ini:880,fin:1320,total:c.total,cuotaQ:c.cuotaQ,
    estado:'financiada',concesionarioId:'A',creditoId:c.id,creadaEnCredito:c.id};
  const p={id:'P',cred:c.id,fecha,cuenta,monto:880,esInicial:true,estado:'confirmado',tipoOperacion:'inicial_credito',concesionarioId:'A',referencia:'ABC'};
  const d={id:'D',conceptoPago:p.id,creditoId:c.id,fecha,monto:p.monto,cuentaDestino:cuenta,tipo:'deposito',tipoOperacion:'inicial_credito'};
  const eg=(n,monto,forma)=>({id:n,monto,forma,motoIdRef:moto.id,origenAuto:'compra_moto',fecha,concepto:'Compra de moto · Modelo A'});
  const retiro=(e,cuentaOrigen)=>({id:'R'+e.id,monto:e.monto,motoIdRef:moto.id,conceptoEgreso:e.id,fecha,tipoOperacion:'compra_moto',tipo:'retiro',
    cuentaOrigen,...(cuentaOrigen===ant?{concesionarioId:'A'}:{})});
  const e1=eg(10,880,cuenta),e2=eg(11,1320,'Anticipo A');
  const S={currentUser:user,creds:[c],motos:[moto],pagos:[p],egresos:[e1,e2],clientes:[{id:99,nombre:'Prueba'}],
    movimientos:[d,retiro(e1,cuenta),retiro(e2,ant)]};
  const preguntas=[],eventos=[],escrituras=[];
  const o={c:{...c},u:{modelo:'Modelo B',ini:1800,fin:950,precio:2750,precioBaseReal:2750,cuota:89,cuotaQ:89,cuotaM:178,total:2136,planModo:'custom'},
    cliente:{id:99,nombre:'Prueba',ciudad:'Ciudad'},clienteAntes:{...S.clientes[0]},
    sello:{iso:'2026-12-15T12:00:00.000Z',fecha:'2026-12-15'},vigente:()=>true};
  const context={S,db,DB:new Proxy({},{get:(_,name)=>(...args)=>escrituras.push([name,...args])}),auth:null,FIREBASE_READY:!!db,
    window:{confirm:txt=>{preguntas.push(txt);return context.respuesta!==false;},prompt:()=>null},PLAN:{diasGracia:5},
    _mpagoNombreCuenta:v=>'Anticipo '+v.slice(4),_datoReal:v=>String(v||''),placaClave:v=>v||'',
    hasModuleAccess:k=>S.currentUser.rol==="Administrador" || (S.currentUser.permisos||[]).includes(k),esCreditoVigenteParaInventario:r=>!r.eliminado,upsertMotoCache:()=>{},motoNum:m=>'#'+m.id,
    logActividad:(...args)=>eventos.push(args),CreditoLedger:require('../logic/credito-ledger.js')};
  const confirmacion=credito.slice(credito.indexOf('var _WZ_CAMPOS_SENSIBLES'),credito.indexOf('// La inicial la recibe el concesionario'));
  const api=new Function(...Object.keys(context),confirmacion+'\n'+leer('edicion-credito')+'\nreturn EdicionCredito;')(...Object.values(context));
  return {context,S,api,o,c,moto,p,d,e1,e2,retiro,eg,cuenta,preguntas,eventos,escrituras,guardar:()=>api.guardar(o)};
}
module.exports=entorno;

entorno.partida=function(t){
    t.p.parteInicial='1 de 2';
    for(const r of [t.p,t.d,t.e1,t.S.movimientos[1]])r.monto=500;
    t.S.pagos.push({...t.p,id:'P2',cuenta:'Banco',monto:380,parteInicial:'2 de 2'});
    t.S.movimientos.push({...t.d,id:'D2',conceptoPago:'P2',cuentaDestino:'Banco',monto:380});
    const e=t.eg(12,380,'Banco');t.S.egresos.push(e);t.S.movimientos.push(t.retiro(e,'Banco'));
    t.c.inicialPartes=t.o.c.inicialPartes=[{cuenta:t.cuenta,monto:500},{cuenta:'Banco',monto:380}];
  };
