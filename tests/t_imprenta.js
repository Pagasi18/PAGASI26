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

const t=I.imprentaTasaCobro({ fecha:'2026-09-29', monto:75 }, mapa, '2026-12-01');
ok('un cobro sin tasa guardada usa el Euro BCV del día del pago', t && t.tasa===974.7147 && t.origen==='euro-bcv' && !t.aproximada);
const tb=I.imprentaTasaCobro({ fecha:'2026-11-20', monto:53, moneda:'BS', montoBs:47147.74, tasaBs:889.58, tasaMoneda:'usd' }, mapa, '2026-12-01');
ok('un cobro que guardó su tasa usa esa, aunque no sea el euro', tb && tb.tasa===889.58 && tb.origen==='cobro');
ok('sábado: rige la del día hábil siguiente; sin historial no hay tasa', I.imprentaTasaCobro({fecha:'2026-10-03'}, mapa, '2026-12-01').tasa===981.1788 && I.imprentaTasaCobro({fecha:'2026-09-29'}, {}, '2026-12-01')===null);

const r=I.imprentaDocumento({ d, pago:{ id:d.pagoId, fecha:'2026-09-29', monto:75, metodo:'Binance' }, ficha, tasa:t.tasa, esBs:false, fechaEmision:'2026-12-01', hora:'10:15:00 am', correoRespaldo:'cobranza@ejemplo.test' });
const D=r.documento.DocumentoElectronico, E=D.Encabezado, To=E.Totales, Id=E.IdentificacionDocumento;
ok('factura (01) con el correlativo, en bolívares, serie vacía y el id del cobro como transacción', Id.TipoDocumento==='01' && Id.NumeroDocumento==='0000000001' && Id.Moneda==='BSD' && Id.Serie==='' && Id.TransaccionId==='PAG1790710635282');
ok('no se manda el campo Sucursal (lo pidió la imprenta el 1-dic-2026) y el número va con sus ceros a la izquierda', !('Sucursal' in Id) && !/"Sucursal"/.test(JSON.stringify(r.documento)) && Id.NumeroDocumento==='0000000001');
ok('la serie va vacía salvo que se indique otra (la cuenta de pruebas tiene el rango en la serie 001)', I.imprentaDocumento({ d, pago:{}, ficha, tasa:900, serie:'001', correoRespaldo:'c@d.e' }).documento.DocumentoElectronico.Encabezado.IdentificacionDocumento.Serie==='001' && Id.Serie==='');
ok('fecha dd/MM/aaaa y hora de 12 horas', Id.FechaEmision==='01/12/2026' && Id.HoraEmision==='10:15:00 am' && /^\d\d:\d\d:\d\d (am|pm)$/.test(I.imprentaHora(new Date(2026,11,1,0,5,9))) && I.imprentaHora(new Date(2026,11,1,13,5,9))==='01:05:09 pm' && I.imprentaHora(new Date(2026,11,1,0,5,9))==='12:05:09 am');
ok('tres líneas: amortización e intereses exentos (E), Protect gravado al 16 % (G)', D.DetallesItems.length===3 && D.DetallesItems.map(i=>i.CodigoImpuesto).join('')==='EEG' && D.DetallesItems[2].TasaIVA==='16' && D.DetallesItems.every(i=>i.IndicadorBienoServicio==='2'));
const tot=75*974.7147;
ok('la factura en Bs suma lo cobrado por la tasa', Math.abs(n(To.TotalAPagar)-Math.round(tot*100)/100)<0.006 && To.TotalAPagar===To.MontoTotalConIVA);
ok('el IVA en Bs es el 16 % de la base del Protect', Math.abs(n(To.TotalIVA)-Math.round(n(To.MontoGravadoTotal)*0.16*100)/100)<0.006 && Math.abs(n(To.MontoGravadoTotal)-27.76*974.7147)<0.006);
ok('cuadra con las mismas cuentas de la imprenta (sin avisos de totales)', I.imprentaRevisar(r.documento).length===0 && r.avisos.length===0);
ok('el equivalente en dólares es el del sistema, con la tasa que se usó', E.TotalesOtraMoneda.Moneda==='USD' && E.TotalesOtraMoneda.TipoCambio==='974.7147' && E.TotalesOtraMoneda.TotalAPagar==='75.00' && E.TotalesOtraMoneda.TotalIVA==='4.44' && E.TotalesOtraMoneda.MontoExentoTotal==='42.80' && E.TotalesOtraMoneda.MontoGravadoTotal==='27.76');
ok('Binance es pago en dólares: forma 09 con su tipo de cambio', To.FormasPago.length===1 && To.FormasPago[0].Forma==='09' && To.FormasPago[0].Moneda==='USD' && To.FormasPago[0].Monto==='75.00' && To.FormasPago[0].TipoCambio==='974.7147' && To.FormasPago[0].Fecha==='29/09/2026');
ok('sin IGTF no va ningún dato de IGTF', To.TotalIGTF===null && !To.ImpuestosSubtotal.some(x=>x.CodigoTotalImp==='IGTF'));
ok('comprador: cédula partida en letra y número, dirección, y el correo de cobranza si no tiene', E.Comprador.TipoIdentificacion==='V' && E.Comprador.NumeroIdentificacion==='12345678' && E.Comprador.RazonSocial==='JEAN MANUEL DURAN GODOY' && /VALENCIA/.test(E.Comprador.Direccion) && E.Comprador.Correo[0]==='cobranza@ejemplo.test' && E.Comprador.Pais==='VE');
ok('con correo propio se usa el del cliente; RIF jurídico sale como J', I.imprentaComprador({nombre:'X',rif:'J-50856275-5',email:'A@b.co'},'', 'c@d.e').Correo[0]==='a@b.co' && I.imprentaComprador({nombre:'X',rif:'J-50856275-5'}).TipoIdentificacion==='J');
ok('el contrato, la cuota, la fecha del pago y la tasa van como información adicional', D.InfoAdicional.some(x=>x.Campo==='Contrato'&&x.Valor==='M-011') && D.InfoAdicional.some(x=>x.Campo==='Fecha del pago'&&x.Valor==='29/09/2026'));

// Cobro en bolívares que guardó sus Bs: la factura suma exactamente esos bolívares
const dB={ numero:'0000000200', pagoId:'PAG-2', cred:'M-020', fecha:'2026-11-20', cobrado:53, lineas:[{k:'cartera',desc:'A',monto:27.81,iva:0},{k:'intereses',desc:'B',monto:2.44,iva:0},{k:'protect',desc:'C',monto:19.61,iva:3.14}] };
const pB={ id:'PAG-2', fecha:'2026-11-20', monto:53, metodo:'100% Banco', moneda:'BS', montoBs:47147.74, tasaBs:889.58 };
const rB=I.imprentaDocumento({ d:dB, pago:pB, ficha, tasa:889.58, esBs:true, hora:'09:00:00 am', correoRespaldo:'c@d.e' });
const TB=rB.documento.DocumentoElectronico.Encabezado.Totales;
ok('cobro en Bs: el total es el de los bolívares guardados y el céntimo del redondeo va a una línea exenta', TB.TotalAPagar==='47147.74' && I.imprentaRevisar(rB.documento).length===0);
ok('cobro en Bs: la forma de pago va en bolívares, sin tipo de cambio', TB.FormasPago[0].Moneda==='BSD' && TB.FormasPago[0].Monto==='47147.74' && TB.FormasPago[0].TipoCambio==='0.0000' && TB.FormasPago[0].Forma==='03');
ok('la cuenta decide si entró en bolívares; Binance, Zelle y efectivo son dólares', I.imprentaEsBs({metodo:'100% Banco'},[{nombre:'100% Banco',moneda:'BS'},{nombre:'Binance',moneda:'USD'}]) && !I.imprentaEsBs({metodo:'Binance'},[{nombre:'100% Banco',moneda:'BS'},{nombre:'Binance',moneda:'USD'}]) && !I.imprentaEsBs({metodo:'Zelle'},[]) && I.imprentaEsBs(pB,[]));
ok('bolívares que no cuadran con los dólares avisan en vez de esconderlo', I.imprentaDocumento({ d:dB, pago:Object.assign({},pB,{montoBs:50000}), ficha, tasa:889.58, esBs:true, correoRespaldo:'c@d.e' }).avisos.some(a=>/no cuadran/.test(a)));

// IGTF (cuando el cobro lo trae en su factura fiscal: ya viene restado del reparto, como en el 03/04)
const dI={ numero:'0000000300', pagoId:'PAG-3', cred:'M-030', fecha:'2026-11-20', cobrado:103, igtf:3, lineas:[{k:'cartera',desc:'A',monto:60,iva:0},{k:'protect',desc:'C',monto:34.48,iva:5.52},{k:'igtf',desc:'IGTF PERCIBIDO',monto:3,iva:0}] };
const rI=I.imprentaDocumento({ d:dI, pago:{id:'PAG-3',fecha:'2026-11-20',monto:103,metodo:'Efectivo'}, ficha, tasa:1009.0717, esBs:false, correoRespaldo:'c@d.e' });
const TI=rI.documento.DocumentoElectronico.Encabezado.Totales;
ok('el IGTF no es una línea de venta: va en los impuestos y se suma al total a pagar', rI.documento.DocumentoElectronico.DetallesItems.length===2 && TI.ImpuestosSubtotal[0].CodigoTotalImp==='IGTF' && Math.abs(n(TI.TotalAPagar)-n(TI.MontoTotalConIVA)-n(TI.TotalIGTF))<0.006 && I.imprentaRevisar(rI.documento).length===0);
ok('HOY ninguna factura lleva IGTF: Pagasi no es contribuyente especial (sin fecha de designación, siempre 0)', I.imprentaIgtf(75,false,'2026-12-01')===0 && I.imprentaIgtf(224,false,'2026-10-12','')===0 && I.imprentaIgtf(224,false,'2026-10-12',undefined)===0 && !/igtfDesde\s*[:=]\s*['"]\d/.test(src('logic/imprenta.js')));
ok('cuando haya designación: solo desde esa fecha, solo pagos en dólares, y por dentro del total', I.imprentaIgtf(75,false,'2027-03-10','2027-03-01')===2.18 && I.imprentaIgtf(75,false,'2027-02-28','2027-03-01')===0 && I.imprentaIgtf(75,true,'2027-03-10','2027-03-01')===0 && I.imprentaIgtf(103,false,'2027-03-01','2027-03-01')===3);
ok('con IGTF la factura sigue sumando exactamente lo cobrado (base + IVA + IGTF = total)', Math.abs(n(TI.TotalAPagar)-Math.round(103*1009.0717*100)/100)<0.006 && rI.documento.DocumentoElectronico.Encabezado.TotalesOtraMoneda.TotalAPagar==='103.00');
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
ok('la nota de crédito lleva las mismas líneas y totales, cuadra, y no toca la factura original', nc.DocumentoElectronico.DetallesItems.length===3 && nc.DocumentoElectronico.Encabezado.Totales.TotalAPagar===To.TotalAPagar && I.imprentaRevisar(nc).length===0 && Id.TipoDocumento==='01' && NI.TransaccionId==='NCPAG1790710635282' && I.imprentaNotaCredito({})===null);
ok('el PDF se busca en la respuesta venga donde venga', I._impBase64Pdf({ codigo:'200', resultado:{ archivo:'JVBER'+'A'.repeat(300) } }).length===305 && I._impBase64Pdf({ codigo:'203', mensaje:'no' })==='');

// Servidor y enganche
const w=src('bot/telegram-worker.js'), im=src('logic/imprenta.js'), todo=w+im+src('bot/wrangler.toml');
ok('emitir, estado, PDF y anular van SOLO al ambiente de pruebas; la dirección no se puede mandar desde fuera', /const HKA_URL = 'https:\/\/demoemisionv2\.thefactoryhka\.com\.ve';/.test(w) && !/datos\.url|b\.url/.test(w) && (w.match(/HKA_PROD_URL \+/g)||[]).length===2 && /async function hkaLlamar\(env, ruta, cuerpo\) \{[\s\S]*?fetch\(HKA_URL \+ ruta/.test(w));
ok('producción: solo autenticarse y dos consultas; ninguna ruta de emisión, anulación ni correo', /const HKA_PROD_RUTAS_LECTURA = \['\/api\/UltimoDocumento', '\/api\/ConsultaNumeraciones'\];/.test(w) && /if \(!HKA_PROD_RUTAS_LECTURA\.includes\(ruta\)\) throw/.test(w) && !/HKA_PROD_URL \+ (HKA_RUTAS|'\/api\/Emision|'\/api\/Anular|'\/api\/Correo)/.test(w) && w.indexOf("b0.accion === 'probarProduccion'")>w.indexOf('esAdminDelPanel(request)))') && /env\.HKA_PROD_CLAVE/.test(w) && !/HKA_PROD_CLAVE\s*=\s*['"]/.test(todo));
ok('las claves son secretos del servidor: no hay ninguna escrita en el repo ni en el panel', /env\.HKA_USUARIO/.test(w) && /env\.HKA_CLAVE/.test(w) && !/_tfhka/.test(todo) && !/HKA_CLAVE\s*=\s*['"]/.test(todo) && !/clave:\s*['"]/.test(im));
ok('antes de tocar la imprenta el servidor comprueba que quien llama es un Administrador del panel', /if \(!\(await esAdminDelPanel\(request\)\)\) return sale\(/.test(w) && w.indexOf('esAdminDelPanel(request)))')<w.indexOf("accion === 'emitir'") && /txt\('rol'\) === 'Administrador'/.test(w));
ok('el token de la imprenta se guarda y se reutiliza; nunca se devuelve al panel', /hkaTokenHasta = Date\.now\(\) \+ 11 \* 3600 \* 1000/.test(w) && !/respuesta: \{[^}]*token/.test(w));
ok('la caja solo sale en PAGASI 26, a administradores, en las vistas 03 y 04, y no se traduce', /m\.marca === '26'\) && typeof isAdminUser === 'function' && isAdminUser\(\)/.test(im) && /\(tipo === 'facturas' \|\| tipo === 'contado'\) && typeof imprentaCajaHtml === 'function'/.test(src('logic/quickbooks.js')) && /id="imp-caja" data-noi18n/.test(im));
ok('admin.html carga imprenta.js después de quickbooks.js', (()=>{ const h=src('admin.html'); const a=h.indexOf('logic/quickbooks.js'), b=h.indexOf('logic/imprenta.js'); return a>0 && b>a; })());
ok('cada envío, nota de crédito y anulación queda en la bitácora del sistema', /_impBitacora\('imprenta_factura'/.test(im) && /_impBitacora\('imprenta_nota_credito'/.test(im) && /_impBitacora\('imprenta_anulacion'/.test(im) && /logActividad\(accion, 'imprenta'/.test(im));
ok('reintentos como pide la imprenta: 204 y 500 a los 30, 60 y 120 s; un 201 (duplicado) nunca', /var IMPRENTA_ESPERAS = \[30, 60, 120\];/.test(im) && /cod === '204' \|\| cod === '500'/.test(im));
ok('el servidor anula solo con número y motivo', /if \(!datos\.numeroDocumento \|\| !motivo\) return sale\(/.test(w) && /anular: '\/api\/Anular'/.test(w));
ok('no calcula el reparto por su cuenta: usa la factura de qbFacturas', /qbFacturas\(\{/.test(im) && !/_metoRepartir|qbPartirPago/.test(im));

console.log(''); console.log(pass+' pruebas OK, '+fail+' fallas'); if(fail) process.exitCode=1;
