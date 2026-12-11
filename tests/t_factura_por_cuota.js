// Una factura por cuota completada (el contador, 3-dic-2026; solo PAGASI 26):
// "vamos a emitir la factura 151 por un valor de 0,55 $… el costo de la imprenta por cada número de control sería
// 0,18 $ más IVA… emito una factura por cuota y la compensación y diferencial cambiario queda en la cobranza…
// podríamos activar la factura cuando el estatus de la cuota pase de próxima a pagada."
const fs=require('fs'), path=require('path'), vm=require('vm');
const ROOT=path.join(__dirname,'..');
let pass=0, fail=0;
const ok=(l,v)=>{ if(v){pass++;console.log('OK   '+l);} else {fail++;console.log('FALLA '+l);} };
const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
function entorno(marca){
  const G={ console:{log(){},warn(){},error(){}}, Math, JSON, Date, String, Number, Object, Array, parseFloat, parseInt, isNaN, isFinite, Promise,
    TextEncoder, Uint8Array, Uint32Array, S:{}, PLAN:{factor:2, plazo:12}, fmt:n=>'$'+(parseFloat(n)||0).toFixed(2), toast(){}, nav(){} };
  if(marca) G._marcaEmpresa=()=>({ marca });
  G.window=G; G.globalThis=G; vm.createContext(G);
  vm.runInContext(src('logic/categorias-egreso.js'), G);
  vm.runInContext(src('logic/exportar.js'), G);
  vm.runInContext(src('logic/libros-iva.js'), G);
  const pro=src('logic/contratos-protect.js');
  vm.runInContext(pro.slice(0, pro.indexOf('function _protectDatos')), G);
  vm.runInContext(src('logic/metodologia.js'), G);
  vm.runInContext(src('logic/credito-ledger.js'), G);
  const rep=src('logic/reportes.js');
  vm.runInContext(rep.slice(rep.indexOf('var _DF_SERVICIOS_HASTA'), rep.indexOf('// motos y total son los que ya usa el dashboard')), G);
  vm.runInContext(src('logic/quickbooks.js'), G);
  vm.runInContext(src('logic/quickbooks-control.js'), G);
  return G;
}
const r2=n=>Math.round(n*100)/100;
// Crédito con cuota de 61 (el ejemplo del contador: M-033, 60,45 + 0,55 el mismo día)
const cred={ id:'M-033', cli:'CRISTIAN JUNIOR ANAYA ARIAS', estado:'activo', fecha:'2026-10-10', precio:1220, ini:366, fin:854, plazo:12, totalCuotas:24, cuota:61, monto:1464, modelo:'X', pagadas:0 };
const P=(id,fecha,monto,extra)=>Object.assign({ id, cred:'M-033', cli:cred.cli, fecha, monto, estado:'confirmado', metodo:'100% Banco', creadoEn:fecha+'T15:00:00.000Z' }, extra||{});
const ctx=(pagos,extra)=>Object.assign({ creds:[cred], pagos, clientes:[{ nombre:cred.cli, cedula:'V-1' }], facturas:[], egresos:[], motos:[], concesionarios:[], periodo:'2026-10', corte:'2026-09-30', nros:{} }, extra||{});
const G=entorno('26'), G18=entorno('18');
ok('solo PAGASI 26 factura por cuota', G.qbPorCuotaActivo()===true && G18.qbPorCuotaActivo()===false && entorno().qbPorCuotaActivo()===false);

// 1) El ejemplo del contador
const ej=[P('PAG-1','2026-10-25',60.45), P('PAG-2','2026-10-25',0.55)];
let plan=G.qbNumerarPlan(ctx(ej));
ok('60,45 + 0,55 el mismo día = UNA factura de 61, no dos (ya no sale la factura de 0,55)', plan.length===1 && plan[0].monto===61 && plan[0].cobros===2 && plan[0].ids.join()==='PAG-1,PAG-2' && plan[0].id==='PAG-2');
let F=G.qbFacturas(ctx(ej)), d=F.docs[0];
ok('esa factura va al 03 con la fecha del cobro que completa y la nota dice de qué cobros se compone', F.docs.length===1 && F.contado.length===0 && d.fecha==='2026-10-25' && d.pagoId==='PAG-2' && /2 COBROS: 25\/10\/2026 60\.45 \+ 25\/10\/2026 0\.55/.test(d.nota));
ok('la factura suma exactamente lo cobrado, y su capital es la suma del capital de sus cobros (lo que va al 07)', r2(d.monto+d.iva)===61 && d.cobrado===61 && G.qbCapitalDe(d)===r2(F.cobros.reduce((a,x)=>a+G.qbCapitalDe(x),0)));
ok('el IVA de la línea gravada sigue siendo el 16 % exacto de su base', d.lineas.every(l=>!l.iva || r2(l.monto*0.16)===l.iva));
ok('en PAGASI 18 no cambia nada: una factura por cobro', G18.qbFacturas(ctx(ej)).docs.length+G18.qbFacturas(ctx(ej)).contado.length===2);

// 2) Un abono espera al cobro que completa la cuota, aunque sea otro mes
const dos=[P('PAG-A','2026-10-28',20), P('PAG-B','2026-11-04',41)];
plan=G.qbNumerarPlan(ctx(dos));
ok('abono el 28-oct y el resto el 4-nov: una sola factura, fechada el 4-nov', plan.length===1 && plan[0].fecha==='2026-11-04' && plan[0].monto===61);
const Foct=G.qbFacturas(ctx(dos)), Fnov=G.qbFacturas(ctx(dos,{ periodo:'2026-11' }));
ok('octubre: ninguna factura; el abono queda en espera y se cuenta', Foct.docs.length+Foct.contado.length===0 && Foct.abonos.length===0 && Foct.cobros.length===1 && Foct.cobros[0].rol==='abono');
ok('noviembre: la factura con los dos cobros', Fnov.docs.length===1 && Fnov.docs[0].cobrado===61 && Fnov.docs[0].pagoIds.length===2);
const solo=[P('PAG-A','2026-10-28',20)];
plan=G.qbNumerarPlan(ctx(solo));
const Fs=G.qbFacturas(ctx(solo));
ok('un abono que todavía no completa su cuota no se numera ni se factura', plan.length===0 && G.qbSinNumerar(ctx(solo)).length===0 && Fs.docs.length+Fs.contado.length===0 && Fs.abonos.length===1 && Fs.abonos[0].rol==='pendiente');
ok('…y qbCobroQueFactura lo dice: el abono espera; el que completa es el que factura', G.qbCobroQueFactura(ctx(solo),'PAG-A')==='' && G.qbCobroQueFactura(ctx(dos),'PAG-A')==='PAG-B' && G.qbCobroQueFactura(ctx(dos),'PAG-B')==='PAG-B' && G18.qbCobroQueFactura(ctx(dos),'PAG-A')===null);

// 3) El 07 sigue saliendo cobro por cobro, en el mes en que entró la plata
const D=G.qbDatos(ctx(dos)), am=G.qbControlAmortizacion(D.facturas.cobros, ()=> '100% Banco', ()=>false);
ok('el capital del abono va al 07 de su mes, con un N° de asiento propio (AB- y el cobro) que no cambia al facturarse', am.length===1 && am[0].nro==='AB-A' && am[0].fecha==='2026-10-28' && am[0].monto>0 && !am[0].sinNumero && /^ABONO A CUOTA/.test(am[0].lineas[0].desc));
const nrosDos={ 'PAG-A':7, 'PAG-B':7 };
const Dn=G.qbDatos(ctx(dos,{ nros:nrosDos })), amN=G.qbControlAmortizacion(Dn.facturas.cobros, ()=> '100% Banco', ()=>false);
ok('…ya facturado: mismo N° de asiento, y la descripción dice la factura', amN[0].nro==='AB-A' && /FACTURA 0000000007$/.test(amN[0].lineas[0].desc));
const Dnov=G.qbDatos(ctx(dos,{ nros:nrosDos, periodo:'2026-11' })), amNov=G.qbControlAmortizacion(Dnov.facturas.cobros, ()=> '100% Banco', ()=>false);
ok('el cobro que completa lleva AM- y el N° de la factura, como siempre', amNov.length===1 && amNov[0].nro==='AM-0000000007' && Dnov.facturas.docs[0].numero==='0000000007' && !Dnov.facturas.docs[0].sinNumero);
ok('capital de octubre + capital de noviembre + lo facturado = lo cobrado', r2(am[0].monto+amNov[0].monto+G._qbIngresoDe(Dnov.facturas.docs[0].lineas))===61);
const cancelado=P('PAG-X','2026-10-29',10,{eliminado:true});
const rango=G.qbDatosFacturas(ctx([P('PAG-Z','2026-10-27',1), ...dos, cancelado, P('PAG-Y','2026-11-05',1)],{nros:nrosDos,rangoCobros:{desde:'2026-10-28',hasta:'2026-11-04'}}));
const amRango=G.qbControlAmortizacion(rango.facturas.cobros, ()=> '100% Banco');
ok('el rango incluye ambas fechas por día de cobro, aunque crucen meses, y conserva cliente, capital y referencia', amRango.map(a=>a.nro).join()==='AB-A,AM-0000000007' && amRango[0].monto===amN[0].monto && amRango[1].monto===amNov[0].monto && amRango.every(a=>a.nombre && /FACTURA 0000000007$/.test(a.lineas[0].desc)));

// 4) Un cobro que paga varias cuotas es UNA factura; quien redondea la cuota también la completa
plan=G.qbNumerarPlan(ctx([P('PAG-1','2026-10-25',122)]));
ok('un cobro de dos cuotas completas: una factura, en el 03 (ya no hay 04)', plan.length===1 && plan[0].cobros===1 && G.qbFacturas(ctx([P('PAG-1','2026-10-25',122)])).contado.length===0 && G.qbFacturas(ctx([P('PAG-1','2026-10-25',122)])).docs.length===1);
plan=G.qbNumerarPlan(ctx([P('PAG-1','2026-10-25',60.5), P('PAG-2','2026-11-09',61)]));
ok('pagar 60,50 por una cuota de 61 (redondeo de hasta 1 $) cuenta como cuota pagada: cada cobro su factura', plan.length===2 && plan[0].cobros===1 && plan[1].cobros===1);

// 5) Lo ya numerado no cambia aunque después aparezca un cobro con fecha atrasada
const tres=dos.concat([P('PAG-Z','2026-10-20',10), P('PAG-C','2026-11-19',61)]);
const Ft=G.qbFacturas(ctx(tres,{ nros:nrosDos, periodo:'2026-11' }));
const f7=Ft.docs.concat(Ft.contado).find(x=>x.numero==='0000000007'), fNueva=Ft.docs.concat(Ft.contado).find(x=>x.sinNumero);
ok('la factura 7 sigue con sus dos cobros y su monto; el atrasado entra en la factura siguiente', f7 && f7.cobrado===61 && f7.pagoIds.join()==='PAG-A,PAG-B' && fNueva && fNueva.pagoIds.join()==='PAG-Z,PAG-C' && fNueva.cobrado===71);

// 6) Crédito que se cierra con abonos sueltos: se facturan (ese ingreso no se queda sin factura)
const cerrado=Object.assign({}, cred, { estado:'cancelado' });
plan=G.qbNumerarPlan({ creds:[cerrado], pagos:solo, nros:{} });
ok('si el crédito ya no está activo ni en mora, el abono suelto se factura con su fecha', plan.length===1 && plan[0].monto===20 && plan[0].fecha==='2026-10-28');

// 7) El guardado: los cobros de una factura reciben el MISMO número
const app=src('assets/pagasi-app.js');
const trozo=app.slice(app.indexOf('var _NROS_FACTURA_DESDE'), app.indexOf('// Multimoneda (config/multimoneda'));
const docs={};
const snap=k=>({ exists:!!docs[k], data:()=>JSON.parse(JSON.stringify(docs[k]||{})) });
const db={ collection:c=>({ doc:id=>({ key:c+'/'+id, get(){ return Promise.resolve(snap(c+'/'+id)); } }) }), runTransaction(fn){
  const pend=[]; const tx={ get:r=>Promise.resolve(snap(r.key)), set(r,dd){ pend.push([r,dd]); } };
  return fn(tx).then(res=>{ pend.forEach(([r,dd])=>{ const a=docs[r.key]||{}; docs[r.key]=Object.assign({}, a, dd, dd.nros ? { nros:Object.assign({}, a.nros||{}, dd.nros) } : {}); }); return res; });
} };
const H={ db, DB:{}, S:{ currentUser:{ nombre:'Adam' } }, Date, Math, Object, String, Promise, Error, JSON, Array };
vm.createContext(H); vm.runInContext(trozo, H);
(async()=>{
  let r=await H.DB.numerarFacturas([['PAG-1'], ['PAG-A','PAG-B'], 'PAG-9']);
  ok('tres facturas = tres números; los dos cobros de la segunda comparten el 2', r['PAG-1']===1 && r['PAG-A']===2 && r['PAG-B']===2 && r['PAG-9']===3 && docs['contadores/facturas2'].ultimo===3);
  r=await H.DB.numerarFacturas([['PAG-A','PAG-B'], ['PAG-X','PAG-Y']]);
  ok('una factura ya numerada no gasta otro número', r['PAG-A']===2 && r['PAG-X']===4 && r['PAG-Y']===4 && docs['contadores/facturas2'].ultimo===4);
  // 8) Pantalla e imprenta
  const qb=src('logic/quickbooks.js'), im=src('logic/imprenta.js');
  ok('la ventana de numerar guarda los cobros de cada factura juntos y muestra cuántos cobros lleva', /map\(function\(x\)\{ return x\.ids \|\| x\.id; \}\)/.test(qb) && /'Cobros', 'Monto'\]/.test(qb));
  ok('la imprenta arma la factura del cobro que completa la cuota y no deja enviar un abono suelto', /qbCobroQueFactura\(\{/.test(im) && /abono que todavía no completa su cuota/.test(im));
  console.log(pass+' OK, '+fail+' FALLA'); process.exit(fail?1:0);
})();
