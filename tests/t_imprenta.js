// Imprenta digital (The Factory HKA), solo PAGASI 26 y solo el ambiente de pruebas (Adam, 1-dic-2026).
// La factura fiscal de un cobro sale de la misma factura del archivo 03/04 de QuickBooks, en bolívares a la tasa del
// día del pago, en el formato de la imprenta. Las claves viven en el servidor, nunca en el panel ni en el repo.
const fs=require('fs'), path=require('path');
const ROOT=path.join(__dirname,'..');
let pass=0, fail=0; const ok=(l,v)=>{ if(v){pass++;console.log('OK   '+l);} else {fail++;console.log('FALLA '+l);} };
const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const T=require('../logic/tasas.js'); global.tasasElegir=T.tasasElegir;
const I=require('../logic/imprenta.js');
const n=v=>parseFloat(v);

// El ejemplo del contador: M-011, 29-sep-2026, 75,00 = 39,35 cartera + 3,45 intereses + 27,76 Protect + 4,44 IVA
const d={ numero:'0000000001', pagoId:'PAG-1790710635282', cred:'M-011', fecha:'2026-09-29', cobrado:75, igtf:0, cuotas:[1],
  lineas:[{k:'cartera',desc:'AMORTIZACION DE FINANCIAMIENTO',monto:39.35,iva:0},{k:'intereses',desc:'INTERESES POR FINANCIAMIENTO',monto:3.45,iva:0},{k:'protect',desc:'INGRESOS POR PAGASI PROTEC',monto:27.76,iva:4.44}] };
const ficha={ nombre:'Jean Manuel Duran Godoy', cedula:'V-12.345.678', dir:'Av. Bolívar', ciudad:'Valencia', tel:'0414-1234567', email:'' };
const mapa=JSON.parse(src('data/tasas-bcv.json'));

const t=I.imprentaTasaCobro({ fecha:'2026-09-29', monto:75 }, mapa, '2026-12-01', true);
ok('cobro en bolívares sin tasa guardada: Euro BCV del día del pago', t && t.tasa===974.7147 && t.origen==='euro-bcv' && !t.aproximada);
const td=I.imprentaTasaCobro({ fecha:'2026-09-29', monto:75 }, mapa, '2026-12-01', false);
ok('cobro en dólares (Zelle, Binance, efectivo): Dólar BCV del día del pago (el contador, 2-dic-2026)', td && td.tasa===857.8876 && td.origen==='dolar-bcv' && /Dólar BCV/.test(td.nota));
const tb=I.imprentaTasaCobro({ fecha:'2026-11-20', monto:53, moneda:'BS', montoBs:47147.74, tasaBs:889.58, tasaMoneda:'usd' }, mapa, '2026-12-01', true);
ok('un cobro que guardó su tasa usa esa', tb && tb.tasa===889.58 && tb.origen==='cobro');
ok('sábado: rige la del día hábil siguiente; sin historial no hay tasa', I.imprentaTasaCobro({fecha:'2026-10-03'}, mapa, '2026-12-01', true).tasa===981.1788 && I.imprentaTasaCobro({fecha:'2026-09-29'}, {}, '2026-12-01', true)===null);

const r=I.imprentaDocumento({ d, pago:{ id:d.pagoId, fecha:'2026-09-29', monto:75, metodo:'Binance' }, ficha, tasa:td.tasa, esBs:false, fechaEmision:'2026-12-01', hora:'10:15:00 am', correoRespaldo:'cobranza@ejemplo.test' });
const D=r.documento.DocumentoElectronico, E=D.Encabezado, To=E.Totales, Id=E.IdentificacionDocumento;
ok('factura (01) con el correlativo, en bolívares, serie vacía y el id del cobro como transacción', Id.TipoDocumento==='01' && Id.NumeroDocumento==='0000000001' && Id.Moneda==='BSD' && Id.Serie==='' && Id.TransaccionId==='PAG1790710635282');
ok('la serie va vacía salvo que se indique otra (la cuenta de pruebas tiene el rango en la serie 001)', I.imprentaDocumento({ d, pago:{}, ficha, tasa:900, serie:'001', correoRespaldo:'c@d.e' }).documento.DocumentoElectronico.Encabezado.IdentificacionDocumento.Serie==='001' && Id.Serie==='');
ok('el campo Sucursal no se manda (la imprenta, 1-dic-2026)', !('Sucursal' in Id) && !/"Sucursal"/.test(JSON.stringify(r.documento)));
ok('fecha dd/MM/aaaa y hora de 12 horas', Id.FechaEmision==='01/12/2026' && Id.HoraEmision==='10:15:00 am' && I.imprentaHora(new Date(2026,11,1,13,5,9))==='01:05:09 pm' && I.imprentaHora(new Date(2026,11,1,0,5,9))==='12:05:09 am');
ok('la amortización NO se factura (el contador, 2-dic-2026): solo intereses (E) y Pagasi Protect (G 16 %)', D.DetallesItems.length===2 && D.DetallesItems.map(i=>i.CodigoPLU).join()==='INTERESES,PROTECT' && D.DetallesItems.map(i=>i.CodigoImpuesto).join('')==='EG' && !/AMORTIZACION DE FINANCIAMIENTO"/.test(JSON.stringify(D.DetallesItems)) && To.NroItems==='2');
const esp=Math.round(3.45*857.8876*100)/100 + Math.round(27.76*857.8876*100)/100 + Math.round(Math.round(27.76*857.8876*100)/100*0.16*100)/100;
ok('el total de la factura es intereses + Protect + IVA, no todo lo cobrado', Math.abs(n(To.TotalAPagar)-esp)<0.006 && n(To.TotalAPagar)<75*857.8876-30000 && To.TotalAPagar===To.MontoTotalConIVA && n(To.MontoExentoTotal)===Math.round(3.45*857.8876*100)/100);
ok('el IVA en Bs es el 16 % de la base del Protect', Math.abs(n(To.TotalIVA)-Math.round(n(To.MontoGravadoTotal)*0.16*100)/100)<0.006 && Math.abs(n(To.MontoGravadoTotal)-27.76*857.8876)<0.006);
ok('cuadra con las mismas cuentas de la imprenta (sin avisos)', I.imprentaRevisar(r.documento).length===0 && r.avisos.length===0);
ok('sin moneda de conversión: la factura va solo en bolívares (el contador, 2-dic-2026)', E.TotalesOtraMoneda===null && !/"TotalesOtraMoneda":\{/.test(JSON.stringify(r.documento)) && !D.InfoAdicional.some(x=>/Tasa/.test(x.Campo)));
ok('lleva la información adicional Formato = 1, que le dice a la imprenta que use su formato de solo moneda nacional', D.InfoAdicional[0].Campo==='Formato' && D.InfoAdicional[0].Valor==='1');
ok('pago en dólares: forma 09 por lo facturado (no por todo el cobro), con el Dólar BCV', To.FormasPago.length===1 && To.FormasPago[0].Forma==='09' && To.FormasPago[0].Moneda==='USD' && To.FormasPago[0].Monto==='35.65' && To.FormasPago[0].TipoCambio==='857.8876' && To.FormasPago[0].Fecha==='29/09/2026');
ok('sin IGTF no va ningún dato de IGTF', To.TotalIGTF===null && !To.ImpuestosSubtotal.some(x=>x.CodigoTotalImp==='IGTF'));
ok('comprador: cédula partida en letra y número, dirección, y el correo de cobranza si no tiene', E.Comprador.TipoIdentificacion==='V' && E.Comprador.NumeroIdentificacion==='12345678' && E.Comprador.RazonSocial==='JEAN MANUEL DURAN GODOY' && /VALENCIA/.test(E.Comprador.Direccion) && E.Comprador.Correo[0]==='cobranza@ejemplo.test' && E.Comprador.Pais==='VE');
ok('con correo propio se usa el del cliente; RIF jurídico sale como J', I.imprentaComprador({nombre:'X',rif:'J-50856275-5',email:'A@b.co'},'', 'c@d.e').Correo[0]==='a@b.co' && I.imprentaComprador({nombre:'X',rif:'J-50856275-5'}).TipoIdentificacion==='J');
ok('contrato, cuota, fecha del pago y la amortización (como dato, no como línea) van de información adicional', D.InfoAdicional.some(x=>x.Campo==='Contrato'&&x.Valor==='M-011') && D.InfoAdicional.some(x=>x.Campo==='Fecha del pago'&&x.Valor==='29/09/2026') && D.InfoAdicional.some(x=>/Amortizacion de capital/.test(x.Campo) && x.Valor==='Bs '+(39.35*857.8876).toFixed(2)));

// Cobro en bolívares
const dB={ numero:'0000000200', pagoId:'PAG-2', cred:'M-020', fecha:'2026-11-20', cobrado:53, lineas:[{k:'cartera',desc:'A',monto:27.81,iva:0},{k:'intereses',desc:'B',monto:2.44,iva:0},{k:'protect',desc:'C',monto:19.61,iva:3.14}] };
const pB={ id:'PAG-2', fecha:'2026-11-20', monto:53, metodo:'100% Banco', moneda:'BS', montoBs:47147.74, tasaBs:889.58 };
const rB=I.imprentaDocumento({ d:dB, pago:pB, ficha, tasa:889.58, esBs:true, hora:'09:00:00 am', correoRespaldo:'c@d.e' });
const TB=rB.documento.DocumentoElectronico.Encabezado.Totales;
ok('cobro en Bs: la forma de pago va en bolívares por el total de la factura, sin tipo de cambio', TB.FormasPago[0].Moneda==='BSD' && TB.FormasPago[0].Monto===TB.TotalAPagar && TB.FormasPago[0].TipoCambio==='0.0000' && TB.FormasPago[0].Forma==='03' && I.imprentaRevisar(rB.documento).length===0 && n(TB.TotalAPagar)<47147.74);
ok('la cuenta decide si entró en bolívares; Binance, Zelle y efectivo son dólares', I.imprentaEsBs({metodo:'100% Banco'},[{nombre:'100% Banco',moneda:'BS'},{nombre:'Binance',moneda:'USD'}]) && !I.imprentaEsBs({metodo:'Binance'},[{nombre:'100% Banco',moneda:'BS'},{nombre:'Binance',moneda:'USD'}]) && !I.imprentaEsBs({metodo:'Zelle'},[]) && I.imprentaEsBs(pB,[]));
ok('un cobro que es solo amortización no genera factura fiscal, y lo dice', (()=>{ const x=I.imprentaDocumento({ d:{numero:'9',pagoId:'P',cred:'M',fecha:'2026-11-20',cobrado:50,lineas:[{k:'cartera',desc:'A',monto:50,iva:0}]}, pago:{}, ficha, tasa:900 }); return x.documento===null && /solo amortización/.test(x.avisos[0]); })());

// IGTF: la factura lo sabe llevar (para cuando haya designación), fuera de las líneas de venta
const dI={ numero:'0000000300', pagoId:'PAG-3', cred:'M-030', fecha:'2026-11-20', cobrado:103, igtf:3, lineas:[{k:'cartera',desc:'A',monto:60,iva:0},{k:'protect',desc:'C',monto:34.48,iva:5.52},{k:'igtf',desc:'IGTF PERCIBIDO',monto:3,iva:0}] };
const rI=I.imprentaDocumento({ d:dI, pago:{id:'PAG-3',fecha:'2026-11-20',monto:103,metodo:'Efectivo'}, ficha, tasa:918.7662, esBs:false, correoRespaldo:'c@d.e' });
const TI=rI.documento.DocumentoElectronico.Encabezado.Totales;
ok('el IGTF no es una línea de venta: va en los impuestos y se suma al total a pagar', rI.documento.DocumentoElectronico.DetallesItems.length===1 && TI.ImpuestosSubtotal[0].CodigoTotalImp==='IGTF' && Math.abs(n(TI.TotalAPagar)-n(TI.MontoTotalConIVA)-n(TI.TotalIGTF))<0.006 && I.imprentaRevisar(rI.documento).length===0);
ok('HOY ninguna factura lleva IGTF: Pagasi no es contribuyente especial (sin fecha de designación, siempre 0)', I.imprentaIgtf(75,false,'2026-12-01')===0 && I.imprentaIgtf(224,false,'2026-10-12','')===0 && I.imprentaIgtf(224,false,'2026-10-12',undefined)===0 && !/igtfDesde\s*[:=]\s*['"]\d/.test(src('logic/imprenta.js')));
ok('cuando haya designación: solo desde esa fecha, solo pagos en dólares, y por dentro del total', I.imprentaIgtf(75,false,'2027-03-10','2027-03-01')===2.18 && I.imprentaIgtf(75,false,'2027-02-28','2027-03-01')===0 && I.imprentaIgtf(75,true,'2027-03-10','2027-03-01')===0 && I.imprentaIgtf(103,false,'2027-03-01','2027-03-01')===3);
ok('el IGTF se le pasa al reparto de siempre (qbFacturas); imprenta.js no reparte por su cuenta', /if\(igtf > 0\) facs\.push\(\{ pagoId: pago\.id, igtf: igtf, numero: '' \}\);/.test(src('logic/imprenta.js')));
ok('sin tasa, sin líneas o sin número no se arma o se avisa', I.imprentaDocumento({d,tasa:0}).documento===null && I.imprentaDocumento({d:{lineas:[]},tasa:900}).documento===null && I.imprentaDocumento({d:Object.assign({},d,{sinNumero:true}),pago:{},ficha,tasa:900,correoRespaldo:'c@d.e'}).avisos.some(a=>/correlativo/.test(a)));

ok('monto en letras, sin acentos, como en los ejemplos de la imprenta', I.imprentaLetras(1160,'BSD')==='mil ciento sesenta bolivares con cero centimos' && I.imprentaLetras(52379.89,'BSD')==='cincuenta y dos mil trescientos setenta y nueve bolivares con ochenta y nueve centimos' && I.imprentaLetras(1017085.22,'BSD')==='un millon diecisiete mil ochenta y cinco bolivares con veintidos centimos' && I.imprentaLetras(59.74,'USD')==='cincuenta y nueve dolares con setenta y cuatro centimos' && I.imprentaLetras(100,'BSD')==='cien bolivares con cero centimos' && I.imprentaLetras(73105.6,'BSD')==='setenta y tres mil ciento cinco bolivares con sesenta centimos');

// Fecha de emisión: la del cobro o, si es más vieja de lo que acepta la imprenta, la primera permitida (45 días corridos)
ok('la primera fecha que acepta la imprenta: 45 días corridos hacia atrás', I.imprentaPrimeraFecha('2026-12-01')==='2026-10-17' && I.imprentaPrimeraFecha('2026-12-01', 5)==='2026-11-26' && I.imprentaPrimeraFecha('2027-01-10')==='2026-11-26');
ok('un cobro reciente sale con su fecha; uno viejo, con la primera que acepta la imprenta; uno con fecha futura, con hoy', I.imprentaFechaEmision('2026-11-20','2026-12-01')==='2026-11-20' && I.imprentaFechaEmision('2026-09-29','2026-12-01')==='2026-10-17' && I.imprentaFechaEmision('2026-10-17','2026-12-01')==='2026-10-17' && I.imprentaFechaEmision('2026-12-09','2026-12-01')==='2026-12-01');

// Nota de crédito sobre una factura emitida
const nc=I.imprentaNotaCredito({ factura:r.documento, numero:'7', motivo:'Anulación de factura', fechaEmision:'2026-12-01', hora:'11:00:00 am' });
const NI=nc.DocumentoElectronico.Encabezado.IdentificacionDocumento;
ok('la nota de crédito (02) apunta a la factura: número, fecha y monto afectados, y su motivo', NI.TipoDocumento==='02' && NI.NumeroDocumento==='7' && NI.NumeroFacturaAfectada==='0000000001' && NI.FechaFacturaAfectada==='01/12/2026' && NI.MontoFacturaAfectada===To.TotalAPagar && /ANULACI/.test(NI.ComentarioFacturaAfectada) && NI.SerieFacturaAfectada==='');
ok('la nota de crédito lleva las mismas líneas y totales, cuadra, y no toca la factura original', nc.DocumentoElectronico.DetallesItems.length===2 && nc.DocumentoElectronico.Encabezado.Totales.TotalAPagar===To.TotalAPagar && I.imprentaRevisar(nc).length===0 && Id.TipoDocumento==='01' && NI.TransaccionId==='NCPAG1790710635282' && I.imprentaNotaCredito({})===null);
ok('el PDF se busca en la respuesta venga donde venga', I._impBase64Pdf({ codigo:'200', resultado:{ archivo:'JVBER'+'A'.repeat(300) } }).length===305 && I._impBase64Pdf({ codigo:'203', mensaje:'no' })==='');

// Servidor y enganche
const w=src('bot/telegram-worker.js'), im=src('logic/imprenta.js'), todo=w+im+src('bot/wrangler.toml');
ok('la dirección de la imprenta (pruebas o producción) está fija en el servidor: no se puede mandar desde fuera', /const HKA_URL = 'https:\/\/demoemisionv2\.thefactoryhka\.com\.ve';/.test(w) && !/datos\.url|b\.url/.test(w) && /async function hkaLlamar\(env, ruta, cuerpo, amb\) \{[\s\S]*?fetch\(A\.url \+ ruta/.test(w) && /const A = HKA_AMBIENTES\[amb\] \|\| HKA_AMBIENTES\.demo/.test(w));
ok('producción: solo autenticarse y dos consultas; ninguna ruta de emisión, anulación ni correo', /const HKA_PROD_RUTAS_LECTURA = \['\/api\/UltimoDocumento', '\/api\/ConsultaNumeraciones'\];/.test(w) && /if \(!HKA_PROD_RUTAS_LECTURA\.includes\(ruta\)\) throw/.test(w) && !/HKA_PROD_URL \+ (HKA_RUTAS|'\/api\/Emision|'\/api\/Anular|'\/api\/Correo)/.test(w) && w.indexOf("b0.accion === 'probarProduccion'")>w.indexOf('esAdminDelPanel(request)))') && /env\.HKA_PROD_CLAVE/.test(w) && !/HKA_PROD_CLAVE\s*=\s*['"]/.test(todo));
ok('las claves son secretos del servidor: no hay ninguna escrita en el repo ni en el panel', /usuario: env\[A\.usuario\], clave: env\[A\.clave\]/.test(w) && !/_tfhka/.test(todo) && !/HKA_CLAVE\s*=\s*['"]/.test(todo) && !/clave:\s*['"]/.test(im));
ok('antes de tocar la imprenta el servidor comprueba que quien llama es un Administrador del panel', /if \(!\(await esAdminDelPanel\(request\)\)\) return sale\(/.test(w) && w.indexOf('esAdminDelPanel(request)))')<w.indexOf("accion === 'emitir'") && /txt\('rol'\) === 'Administrador'/.test(w));
ok('el token de la imprenta se guarda y se reutiliza; nunca se devuelve al panel', /hasta: Date\.now\(\) \+ 11 \* 3600 \* 1000/.test(w) && !/respuesta: \{[^}]*token/.test(w));
ok('Imprenta conserva el acceso de administrador y tiene pestaña propia, fuera de QuickBooks', /m\.marca === '26'\) && typeof isAdminUser === 'function' && isAdminUser\(\)/.test(im) && !/imprentaCajaHtml\(/.test(src('logic/quickbooks.js')) && /tab==='imprenta'.*_renderImprenta\(\)/.test(src('modules/reportes.js')) && /id="imp-caja" data-noi18n/.test(im));
{
  const vm = require('node:vm');
  const c = {id:'CRED-1',cli:'CLIENTE'}, meses = [];
  const sesion = {S:{qbPeriodo:'2026-09'}, _tasasHoy:()=> '2026-12-09',
    _marcaEmpresa:()=>({marca:'26'}), isAdminUser:()=>true,
    _qbCargarNros:()=>{}, _qbCtxNros:()=>({creds:[c],nros:{}}), _qbNroTxt:n=>String(n).padStart(10,'0'),
    qbFacturas:x=>{ meses.push(x.periodo); return {docs:[{numero:'0000000001',cred:c.id}],contado:[],credsFacturados:[c]}; },
    _qbIndiceClientes:()=>({}), _qbClienteDe:()=>({ficha:{nombre:'CLIENTE DE PRUEBA'}})};
  vm.createContext(sesion); vm.runInContext(im,sesion);
  ok('pestaña independiente usa su propio mes y mantiene nombre y número del documento original',
    sesion._renderImprenta().includes('imp-periodo') && meses[0] === '2026-12' &&
    sesion._imp.docs[0].cliente === 'CLIENTE DE PRUEBA' && sesion._imp.docs[0].numero === '0000000001' &&
    sesion.S.qbPeriodo === '2026-09');
  for (const ambiente of ['demo', 'produccion']) {
    sesion._imp.cfg = {ambiente}; sesion._imp.url = 'https://ejemplo.invalid';
    const caja = sesion.imprentaCajaHtml();
    ok('Modo Manual activo y Automático bloqueado en ' + ambiente,
      /name="imp-modo" value="manual" checked/.test(caja) && /name="imp-modo" value="automatico" disabled/.test(caja) &&
      /id="imp-modo-ayuda"/.test(caja) && caja.includes('imprentaLote()'));
  }
  sesion._imp.emitidas = {
    1037:{automatico:true, usd:43.34, bs:43948.49, fc:'2026-12-11', c:'00-00001037'},
    1036:{usd:42, bs:42000, fc:'2026-12-10', c:'00-00001036'}
  };
  const estado = sesion._impEstadoHtml();
  const filaAutomatica = estado.match(/<tr><td[^>]*>0000001037<\/td>.*?<\/tr>/)?.[0] || '';
  ok('la factura automática aparece emitida con su importe registrado aunque no esté en los grupos manuales',
    filaAutomatica.includes('43.34') && filaAutomatica.includes('>Emitida</span>') && !filaAutomatica.includes('requiere nota de crédito'));
  ok('una factura manual ausente de los grupos conserva la alerta de nota de crédito', estado.includes('Cambió: requiere nota de crédito (emitida por 42.00 USD)'));
  sesion.isAdminUser = ()=>false;
  ok('Imprenta no renderiza controles para usuarios sin rol administrador', sesion._renderImprenta() === '');
}
ok('admin.html carga imprenta.js después de quickbooks.js', (()=>{ const h=src('admin.html'); const a=h.indexOf('logic/quickbooks.js'), b=h.indexOf('logic/imprenta.js'); return a>0 && b>a; })());
ok('cada envío, nota de crédito y anulación queda en la bitácora del sistema', /_impBitacora\('imprenta_factura'/.test(im) && /_impBitacora\('imprenta_nota_credito'/.test(im) && /_impBitacora\('imprenta_anulacion'/.test(im) && /logActividad\(accion, 'imprenta'/.test(im));
ok('reintentos como pide la imprenta: 204 y 500 a los 30, 60 y 120 s; un 201 (duplicado) nunca', /var IMPRENTA_ESPERAS = \[30, 60, 120\];/.test(im) && /cod === '204' \|\| cod === '500'/.test(im));
ok('el servidor anula solo con número y motivo', /if \(!datos\.numeroDocumento \|\| !motivo\) return sale\(/.test(w) && /anular: '\/api\/Anular'/.test(w));
ok('un cobro con N° de factura no lo elimina quien no es administrador, y al administrador le avisa del salto (solo donde hay correlativo)', (()=>{ const pg=src('logic/pagos.js'); return /function confirmarDelPago\(id\)\{\n  if\(typeof qbCorrelativoActivo==='function' && qbCorrelativoActivo\(\)/.test(pg) && /no se puede eliminar\. Si hay un error, avísale a un administrador/.test(pg) && /queda sin cobro \(un salto en la numeración\)/.test(pg) && /function _confirmarDelPagoAbrir\(id\)\{/.test(pg) && pg.indexOf('_confirmarDelPagoAbrir(id); return; }')>0; })());
ok('no calcula el reparto por su cuenta: usa la factura de qbFacturas', /qbFacturas\(\{/.test(im) && !/_metoRepartir|qbPartirPago/.test(im));

// ── Producción (3-dic-2026) ──
ok('el servidor va a producción solo si el panel lo pide con esa palabra exacta; cualquier otra cosa va a pruebas', /\(b && b\.ambiente\) === 'produccion' \? 'produccion' : 'demo'/.test(w) && /produccion: \{ url: 'https:\/\/emisionv2\.thefactoryhka\.com\.ve', usuario: 'HKA_PROD_USUARIO', clave: 'HKA_PROD_CLAVE'/.test(w));
ok('en producción el servidor no anula', /amb === 'produccion' && accion === 'anular'\) return sale\(\{ ok: false/.test(w));
ok('el panel pasa a producción solo cuando un administrador escribe PRODUCCION, y queda en la bitácora', /toUpperCase\(\) !== 'PRODUCCION'\)\{/.test(im) && /logActividad\('imprenta_ambiente'/.test(im) && /function _impProd\(\)\{ return String\(\(_imp\.cfg \|\| \{\}\)\.ambiente \|\| ''\) === 'produccion'; \}/.test(im));
ok('en producción no se reenvía una factura ya emitida ni se emite sin número, y va sin serie', /ya se emitió \(N° de control/.test(im) && /en producción solo se emiten facturas numeradas/.test(im) && /function _impSerie\(\)\{ if\(_impProd\(\)\) return '';/.test(im));
ok('lo emitido se guarda solo con número de control, y pruebas y producción llevan registros separados', /if\(!_impEmitidaBien\(x\) \|\| r\.ensayo\) return Promise\.resolve\(\);/.test(im) && /function _impSuf\(prod\)\{ return \(prod == null \? _impProd\(\) : prod\) \? '' : 'demo-'; \}/.test(im));
ok('el lote va en orden y se detiene en la primera que falle o tenga un aviso', /sort\(function\(x, y\)\{ return x - y; \}\)/.test(im) && /if\(r\.avisos\.length\) throw new Error/.test(im) && /if\(!_impEmitidaBien\(x\)\)\{ fin\('El lote se detuvo en la '/.test(im));
ok('lo fiscal de un documento: intereses y Protect con IVA, sin capital', I.imprentaUsdFiscal({ lineas: [{ k: 'cartera', monto: 50 }, { k: 'intereses', monto: 10 }, { k: 'protect', monto: 20, iva: 3.2 }] }) === 33.2);
ok('una factura emitida cuyo monto cambió (o cuyo cobro ya no está) requiere nota de crédito; igual, no', I.imprentaRequiereNC({ usd: 33.2 }, { lineas: [{ k: 'intereses', monto: 10 }] }) === true && I.imprentaRequiereNC({ usd: 33.2 }, null) === true && I.imprentaRequiereNC({ usd: 33.2 }, { lineas: [{ k: 'intereses', monto: 10 }, { k: 'protect', monto: 20, iva: 3.2 }] }) === false && I.imprentaRequiereNC(null, null) === false);
ok('lo emitido se reparte en bloques de mil números', I._impBloque(1) === 0 && I._impBloque(1000) === 0 && I._impBloque(1001) === 1);
ok('un cobro de una factura ya emitida en la imprenta no lo elimina nadie', (()=>{ const pg=src('logic/pagos.js'); return /imprentaEmitida\(nro\)\.then\(function\(reg\)\{\n        if\(reg\)\{ toast\('Este cobro está en la factura/.test(pg); })());
ok('el ensayo arma las pendientes y suma por mes sin enviar nada', (()=>{ const a=im.indexOf('function imprentaEnsayo('), b=im.indexOf('// Lote: una por una'); const f=im.slice(a,b); return a>0 && b>a && !/imprentaLlamar|_impEmitir|_impGuardarEmitida/.test(f) && /Ensayo: no se reservó ni se envió nada/.test(f); })());
ok('el PDF se guarda como CONTRATO-FECHA-NOMBRE-FACTURA', I.imprentaNombrePdf({ documento:{ DocumentoElectronico:{ InfoAdicional:[{Campo:'Contrato',Valor:'M-001'}], Encabezado:{ Comprador:{ RazonSocial:'José Peña, C.A.' } } } }, resumen:{ fechaCobro:'2026-12-02', numero:'0000000855' } }, '0000000855') === 'M-001-2026-12-02-JOSE PENA C A-0000000855.pdf');

// ── Nota de crédito real (4-dic-2026: por el total de la factura) ──
ok('la nota de crédito repite el documento tal como se emitió (guardado al emitir), no el cobro de hoy', /function imprentaNCEmitir\(numero\)\{/.test(im) && /_impDocEmitido\(n\)\.then\(function\(doc\)\{/.test(im) && /imprentaNotaCredito\(\{ factura: doc, numero: ncTxt, motivo: motivo/.test(im) && /JSON\.stringify\(documento\)/.test(im));
ok('la nota lleva numeración propia, pide motivo y no se repite sobre la misma factura', /if\(reg\.nc\)\{ toast\('Esa factura ya tiene la nota de crédito/.test(im) && /sig = \(ks\.length \? Math\.max\.apply\(null, ks\) : 0\) \+ 1/.test(im) && /if\(!motivo\) return;/.test(im));
ok('con la nota emitida la factura queda sin efecto: ya no pide otra y el cobro se puede corregir', I.imprentaRequiereNC({ usd: 10, nc: { n: 1 } }, null) === false && /return \(g && !g\.nc\) \? g : null;/.test(im));
ok('el bloqueo de eliminar mira solo producción', /doc\('imprenta-emitidas-' \+ _impBloque\(n\)\)\.get\(\)\.then\(function\(r\)\{ var g =/.test(im));
ok('los documentos completos van en bloques de 150', I._impBloqueDoc(150) === 0 && I._impBloqueDoc(151) === 1);

async function probarFechaDeLote(){
  const vm=require('node:vm'), llamados=[], avisos=[];
  const cobro={id:'PAG-8',cred:'M-1',fecha:'2026-12-08'};
  const ctx={S:{pagos:[cobro],creds:[{id:'M-1'}],facturas:[],clientes:[]}, _qbNros:{},
    _tasasHoy:()=> '2026-12-11', _tasasCargar:()=>Promise.resolve({}), _qbIndiceClientes:()=>({}),
    _qbClienteDe:()=>({ficha:{}}), qbFacturas:()=>({docs:[{pagoId:cobro.id,cred:cobro.cred}],contado:[]}),
    qbFacturasSinNumerar:()=>[{id:cobro.id,ids:[cobro.id],cred:cobro.cred,fecha:cobro.fecha,cobros:2},
      {id:'PAG-NOV',ids:['PAG-NOV'],cred:'M-2',fecha:'2026-11-27',cobros:1}],
    toast:m=>avisos.push(m)};
  vm.createContext(ctx); vm.runInContext(im,ctx);
  ctx._qbCtxNros=()=>({});
  ctx.imprentaTasaCobro=p=>{ llamados.push(p.fecha); return {tasa:1021}; };
  ctx.imprentaDocumento=o=>({documento:{},avisos:[],resumen:{fechaEmision:o.fechaEmision,fechaCobro:o.pago.fecha,
    bs:1021,usd:1,exentoBs:1021,gravadoBs:0,ivaBs:0}});
  ctx._imp.cfg={ambiente:'produccion'};
  const normal=await ctx._impArmar(cobro.id);
  const lote=await ctx._impArmar(cobro.id,{fechaEmision:'2026-12-11'});
  ok('la fecha elegida para el lote conserva la fecha del cobro y la tasa consultada para ese cobro',
    normal.resumen.fechaEmision==='2026-12-08' && lote.resumen.fechaEmision==='2026-12-11' &&
    lote.resumen.fechaCobro==='2026-12-08' && llamados.join(',')==='2026-12-08,2026-12-08');
  ctx._imp.periodo='2026-12';
  ctx._imp.emitidas={500:{pago:ctx._impId(cobro.id)}};
  ctx._impSalida=m=>avisos.push(m);
  ctx._impEmitir=()=>{throw new Error('Un ensayo jamás emite');};
  await ctx.imprentaEnsayo(true);
  ok('la revisión sin numerar usa el mes elegido, muestra la fecha de hoy y avisa si un cobro ya aparece emitido',
    avisos.at(-1).includes('1 factura por numerar · 2 cobros') && avisos.at(-1).includes('11/12/2026') &&
    avisos.at(-1).includes('ya aparece en el registro de facturas emitidas') && !avisos.at(-1).includes('M-2'));
  ok('la revisión no le asigna correlativo al pago', Object.keys(ctx._qbNros).length===0);
}
probarFechaDeLote().then(function(){
  console.log(''); console.log(pass+' pruebas OK, '+fail+' fallas'); if(fail) process.exitCode=1;
}).catch(function(e){ console.error(e); process.exitCode=1; });
