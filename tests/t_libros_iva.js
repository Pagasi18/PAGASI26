// Libros de Compras y de Ventas del IVA (Adam, 21-oct-2026): las mismas columnas, resumen y controles de sus Excel,
// con los datos del sistema. Compras se presenta en Bs; Ventas y el cálculo base de QuickBooks siguen en USD.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (l, v) => { if (v) { pass++; console.log('OK   ' + l); } else { fail++; console.log('FALLA ' + l); } };
const ctx = { console, Math, JSON, Date, String, Number, Object, Array, parseFloat, parseInt, isNaN, isFinite, TextEncoder,
  fmt: n => '$' + parseFloat(n).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), S: {} };
vm.createContext(ctx);
['logic/exportar.js', 'logic/libros-iva.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f }));
const r = s => vm.runInContext(s, ctx);

// ════════ COMPRAS ════════
const motos = [{ id: 5, concesionarioId: 'C1' }], concesionarios = [{ id: 'C1', nombre: 'MOTOS TORO, C.A.', rif: 'J-12345678-9' }];
const egresos = [
  { id: 1, concepto: 'Papelería', monto: 116, fecha: '2026-10-03', categoria: 'operativo', fiscal: { proveedor: 'PAPELERIA SOL', rif: 'J-1', numero: '0001', control: '00-0001', fecha: '2026-10-02', exento: 0, base: 100, alicuota: 0.16 } },
  { id: 2, concepto: 'Compra de moto · OWEN', monto: 750, fecha: '2026-10-20', categoria: 'inventario', origenAuto: 'compra_moto', motoIdRef: 5, forma: 'Binance 26' },
  { id: 3, concepto: 'Compra de moto · OWEN', monto: 600, fecha: '2026-10-20', categoria: 'inventario', origenAuto: 'compra_moto', motoIdRef: 5, forma: 'Anticipo — MOTOS TORO' },
  { id: 4, concepto: 'Nómina octubre', monto: 900, fecha: '2026-10-15', categoria: 'nomina' },
  { id: 5, concepto: 'Propina', monto: 5, fecha: '2026-10-16', categoria: 'otros', fiscal: { noAplica: true } },
  { id: 6, concepto: 'Devolución papelería', monto: 0, fecha: '2026-10-18', categoria: 'operativo', fiscal: { proveedor: 'PAPELERIA SOL', rif: 'J-1', tipo: '03-ANUL', numero: 'NC-1', control: '00-0002', afectada: '0001', base: 50, alicuota: 0.16 } },
  { id: 7, concepto: 'Septiembre', monto: 10, fecha: '2026-09-30', categoria: 'otros' },
  { id: 8, concepto: 'Borrado', monto: 99, fecha: '2026-10-05', categoria: 'otros', eliminado: true },
  { id: 9, concepto: 'Repuestos', monto: 1350, fecha: '2026-10-20', categoria: 'otros' },   // sin los datos de la factura
];
ctx.S = { egresos, motos, concesionarios };
const docs = r('lbComprasDocumentos(S.egresos)');
ok('compras: un gasto = un documento; no van la nómina, lo que no lleva factura, lo borrado ni la compra de la moto (la sede no la factura)',
  docs.length === 4 && docs.every(d => d.egresos.length === 1 && /^eg:/.test(d.clave)) && !docs.some(d => /Nómina|Propina|Borrado|moto/.test(d.concepto)));
ok('compras: el gasto sin datos entra con su monto y sin proveedor sugerido', docs.find(d => d.clave === 'eg:9').monto === 1350 && !docs.find(d => d.clave === 'eg:9').sugerido);
let filas = r("lbComprasFilas(" + JSON.stringify(docs) + ", '2026-10', { esSPE: false, pctRet: 0.75 })");
ok('compras: solo el mes elegido (3 documentos de octubre), en orden de fecha y numerados', filas.length === 3 && filas.map(f => f.oper).join() === '1,2,3' && filas[0].factura === '0001');
const pap = filas.find(f => f.factura === '0001');
ok('compras: factura completa → base 100, 16%, IVA 16, total 116, sin faltantes', pap.base === 100 && pap.alic === 0.16 && pap.iva === 16 && pap.total === 116 && pap.faltan.length === 0 && pap.fechaDoc === '2026-10-02');
const rep = filas.find(f => f.clave === 'eg:9');
ok('compras: el gasto sin datos sale con su concepto, el total registrado y lo que falta', rep.nombre === 'Repuestos' && rep.rif === '' && rep.total === 1350 && rep.base === '' && rep.faltan.join() === 'RIF,N° de factura,N° de control,base e IVA');
ok('compras: la moto no aparece aunque sea un gasto de inventario', !filas.some(f => /moto/i.test(f.concepto)));
const nc = filas.find(f => f.ndnc === 'NC-1');
ok('compras: la nota de crédito va en NEGATIVO, con su factura afectada y sin N° de factura', nc.base === -50 && nc.iva === -8 && nc.total === -58 && nc.factura === '' && nc.afectada === '0001' && nc.tipo === '03-ANUL');
let calc = r("lbComprasCalculo(" + JSON.stringify(filas) + ", '2026-10', 'MES')");
ok('compras: totales como la fila TOTALES del Excel', calc.totales.total === 1408 && calc.totales.base === 50 && calc.totales.iva === 8);
const int16 = calc.resumen.find(x => /internas gravadas – Alícuota General 16/.test(x.concepto));
ok('compras: el resumen separa compras internas al 16% (base 50, crédito 8)', int16.base === 50 && int16.credito === 8 && calc.resumen[calc.resumen.length - 1].concepto === 'TOTAL');
ok('compras: con un gasto sin datos el control dice REVISAR y cuenta lo que falta', calc.controles[0].estado === 'REVISAR' && /1 por completar/.test(calc.controles[5].estado));
ok('compras: el resumen del mes cuadra con el crédito fiscal', calc.controles[2].estado === 'CUADRA');
// El gasto ya completado
const docs2 = JSON.parse(JSON.stringify(docs)); docs2.find(d => d.clave === 'eg:9').fiscal = { proveedor: 'MOTOS TORO, C.A.', rif: 'J-12345678-9', numero: '777', control: '00-777', base: 1163.79, alicuota: 0.16 };
const filas2 = r("lbComprasFilas(" + JSON.stringify(docs2) + ", '2026-10', { esSPE: true, pctRet: 0.75 })");
const calc2 = r("lbComprasCalculo(" + JSON.stringify(filas2) + ", '2026-10', 'MES')");
ok('compras completas: Total = Exentas + Base + IVA → CUADRA', calc2.controles[0].estado === 'CUADRA' && calc2.controles[5].estado === 'OK');
ok('contribuyente especial: retiene 75% del IVA (16 → 12)', filas2.find(f => f.factura === '0001').ret === 12 && filas2.find(f => f.factura === '777').ret === 139.66);   // ROUND(186,21 × 0,75; 2), como el Excel
const q1 = r("lbComprasCalculo(" + JSON.stringify(filas2) + ", '2026-10', '1')");
ok('resumen de la 1ª quincena: solo lo del 1 al 15 (la papelería)', q1.resumen.find(x => /internas gravadas – Alícuota General 16/.test(x.concepto)).base === 100 && q1.controles[2].estado === '(elija MES)');
ok('buscar por proveedor o RIF, y ver solo los que les faltan datos', r("lbFiltrar(" + JSON.stringify(filas) + ", 'papeleria', 'todos')").length === 2 && r("lbFiltrar(" + JSON.stringify(filas) + ", '', 'faltan')").length === 1);

// ════════ VENTAS ════════
const facturas = [
  { id: 'F1', numero: '00000010', numeroControl: '00-00000010', fechaEmision: '2026-10-05', cliente: { nombre: 'ANA PEREZ', ci: '12345678' }, subtotal: 100, iva: 16, igtf: 3.48, total: 119.48, ivaRate: 16, igtfRate: 3 },
  { id: 'F2', numero: '00000011', numeroControl: '00-00000011', fechaEmision: '2026-10-20', cliente: { nombre: 'LUIS DIAZ', ci: 'V-9.876.543' }, subtotal: 500, iva: 0, total: 500 },
  { id: 'F3', numero: '00000012', numeroControl: '00-00000012', fechaEmision: '2026-10-21', cliente: { nombre: 'X', ci: '1' }, subtotal: 80, iva: 0, total: 80, anulada: true },
  { id: 'F0', numero: '00000009', numeroControl: '00-00000009', fechaEmision: '2026-09-28', cliente: { nombre: 'OTRO', ci: '5' }, subtotal: 50, iva: 0, total: 50 },
];
const fv = r("lbVentasFilas(" + JSON.stringify(facturas) + ", '2026-10')");
ok('ventas: una línea por factura del mes (3), numeradas', fv.length === 3 && fv.map(f => f.oper).join() === '1,2,3');
ok('ventas: con IVA → base 100, 16%, débito 16, total 116 (sin el IGTF), IGTF aparte', fv[0].base === 100 && fv[0].alic === 0.16 && fv[0].iva === 16 && fv[0].total === 116 && fv[0].igtf === 3.48 && fv[0].rif === 'V-12345678');
ok('ventas: sin IVA → exenta', fv[1].exento === 500 && fv[1].base === '' && fv[1].total === 500);
ok('ventas: la anulada se queda con su número y control, dice ANULADA y en cero', fv[2].nombre === 'ANULADA' && fv[2].total === 0 && fv[2].factura === '00000012' && fv[2].control === '00-00000012');
const cv = r("lbVentasCalculo(" + JSON.stringify(fv) + ", '2026-10', 'MES')");
ok('ventas: totales, resumen y controles como el Excel', cv.totales.total === 616 && cv.totales.exento === 500 && cv.totales.igtf === 3.48
  && cv.resumen.find(x => /gravadas – Alícuota General 16/.test(x.concepto)).debito === 16 && cv.controles.every(c => /OK|CUADRA/.test(c.estado)));
ok('RIF/cédula del cliente con letra', r("_lbRifCliente('12345678')") === 'V-12345678' && r("_lbRifCliente('e-8123456')") === 'E-8123456' && r("_lbRifCliente('j-401234567')") === 'J-401234567');

// ════════ EL EXCEL ════════
ctx.S = { egresos, motos, concesionarios, facturas, lbPeriodo: '2026-10', lbResumen: 'MES' };
ctx.getEmpresa = () => ({ nombre: 'PAGASI 18 C.A', rif: 'J-50829589-7', direccion: 'Av Los Chorros' });
const hoja = r("lbHojaExcel('compras', _lbDatos('compras'))");
ok('Excel de compras: título, RIF y "LIBRO DE COMPRAS (Art. 70, 72 y 75…)" como el original', hoja.rows[0][0].v === 'PAGASI 18 C.A' && /J-50829589-7/.test(hoja.rows[1][0].v) && /^LIBRO DE COMPRAS \(Art\. 70, 72 y 75/.test(hoja.rows[2][0].v));
const fGr = hoja.rows.findIndex(x => x[0] && x[0].v === 'DATOS DEL DOCUMENTO');
ok('Excel: grupos de columnas combinados (A:I, J:N, O:P, Q) y los 17 encabezados', fGr > 0 && hoja.merges.includes('A' + (fGr + 1) + ':I' + (fGr + 1)) && hoja.merges.includes('J' + (fGr + 1) + ':N' + (fGr + 1)) && hoja.rows[fGr + 1].length === 17 && hoja.rows[fGr + 1][9].v === '10. Total Compras (Con IVA)');
ok('Excel: TOTALES PARCIALES, RESUMEN, CONTROLES y NOTAS', hoja.rows.some(x => x[7] && x[7].v === 'TOTALES PARCIALES') && hoja.rows.some(x => x[3] && /^RESUMEN – Período 10\/2026/.test(x[3].v)) && hoja.rows.some(x => x[3] && x[3].v === 'CONTROLES') && hoja.rows.some(x => x[0] && x[0].v === 'NOTAS (base legal):'));
ok('Excel: anchos de columna del original (D = 46)', hoja.cols[3] === 46 && hoja.cols.length === 17);
const arch = r("xlsxArchivos([lbHojaExcel('ventas', _lbDatos('ventas'))])");
const hojaXml = arch.find(a => a.name === 'xl/worksheets/sheet1.xml').data;
ok('el .xlsx trae estilos, celdas combinadas, anchos y la hoja horizontal', arch.some(a => a.name === 'xl/styles.xml') && /<mergeCells count="\d+">/.test(hojaXml) && /<col min="4" max="4" width="46"/.test(hojaXml) && /orientation="landscape"/.test(hojaXml));
ok('los montos van como número con formato #,##0.00 (no como texto)', /<numFmt numFmtId="164" formatCode="#,##0.00"\/>/.test(arch.find(a => a.name === 'xl/styles.xml').data) && /<c r="J\d+" s="6"><v>116<\/v><\/c>/.test(hojaXml));
ok('texto con & y < no rompe el XML', !/&(?!amp;|lt;|gt;|quot;)/.test(r("xlsxArchivos([{name:'x',rows:[['A & B < C']]}])")[5].data.replace(/<\?xml[^>]*>/, '')));
const zip = r("_zipStore(xlsxArchivos([{name:'x',rows:[[1,'a']]}]))");
ok('el zip empieza con la firma PK y cierra con el directorio central', zip[0][0] === 0x50 && zip[0][1] === 0x4b && zip[zip.length - 1][0] === 0x50 && zip[zip.length - 1][1] === 0x4b);

// ════════ "$1.234,56" → número, al exportar cualquier tabla ════════
ok('exportar tablas: "$1.234,56" → 1234.56, "-$5,00" → -5, "—" → vacío, "Texto" queda', r("_pgCeldaValor('$1.234,56')") === 1234.56 && r("_pgCeldaValor('-$5,00')") === -5 && r("_pgCeldaValor('—')") === '' && r("_pgCeldaValor('Texto')") === 'Texto' && r("_pgCeldaValor('12')") === 12);

async function verificarBolivares(){
  await new Promise(setImmediate); // Termina la consulta del primer caso de Excel antes de instalar el historial de prueba.
  const bs = { id: 'bs', monto: 1, fecha: '2026-10-06', fiscal: { proveedor: 'Original en Bs', rif: 'J-2', numero: 'BS-1', control: '00-09', fecha: '2026-10-06', moneda: 'BS', tasa: 920,
    exentoBs: 12.34, baseBs: 521.99, ivaBs: 83.51, retenidoBs: 62.6, exento: 0.01, base: 0.57, retenido: 0.07, alicuota: 0.16 } };
  const casoUsd = (id, fecha) => ({ id, monto: 116, fecha: '2026-10-22', fiscal: { ...egresos[0].fiscal, numero: id, fecha } });
  const credito = { ...egresos[5], fiscal: { ...egresos[5].fiscal, fecha: '2026-10-18', base: -50 } };
  ctx.S.egresos = [egresos[0], bs, credito, casoUsd('USD-APROX', '2026-10-19'), casoUsd('USD-MANUAL', '2026-10-20'), casoUsd('USD-SIN-TASA', '2026-10-21'), casoUsd('USD-SIN-FECHA', '')];
  r("_lbTasasCompras = Object.create(null); _lbCfg = { esSPE: true, pctRet: 0.75, cargado: true }");
  const llamadas = [];
  ctx._tasasHoy = () => '2026-12-05';
  ctx.tasaParaFecha = async (fecha, moneda) => {
    llamadas.push([fecha, moneda]);
    if(fecha === '2026-10-02') return { tasa: 942.622, fechaTasa: fecha };
    if(fecha === '2026-10-18') return { tasa: 950, fechaTasa: '2026-10-19', aproximada: false };
    if(fecha === '2026-10-19') return { tasa: 955, fechaTasa: '2026-10-20', aproximada: true };
    if(fecha === '2026-10-20') return { tasa: 935, fechaTasa: fecha, manual: true };
    return null;
  };
  const antes = JSON.stringify(ctx.S.egresos);
  const cargando = r("_lbDatos('compras')");
  ctx.toast = m => { ctx.avisoDescarga = m; };
  ctx.xlsxEscribir = () => { throw new Error('Exportación antes de conocer las tasas'); };
  r("lbExportar('compras', 'excel')");
  ok('compras: mientras se consultan tasas se avisa y se espera para exportar', cargando.tasasCargando && /Consulta/.test(cargando.avisoBs) && /Espera/.test(ctx.avisoDescarga));
  await new Promise(setImmediate);
  const D = r("_lbDatos('compras')");
  const original = D.filas.find(f => f.factura === 'BS-1'), convertida = D.filas.find(f => f.factura === '0001');
  ok('compras: conserva exactamente los importes fiscales guardados en Bs, incluido el centavo original de IVA',
    original.exento === 12.34 && original.base === 521.99 && original.iva === 83.51 && original.ret === 62.6 && original.total === 617.84);
  ok('compras: convierte la factura USD con la tasa de la fecha del documento y calcula la retención en Bs',
    convertida.base === 94262.2 && convertida.iva === 15081.95 && convertida.ret === 11311.46 && convertida.total === 109344.15 && convertida.cotizacionBs.fechaTasa === '2026-10-02');
  const n = D.filas.find(f => f.ndnc === 'NC-1');
  ok('compras: nota de crédito en negativo con la tasa aplicable a la fecha de factura', n.total === -55100 && n.base === -47500 && n.iva === -7600 && n.ret === -5700);
  ok('compras: fecha de factura y USD para la consulta, una vez por fecha, sin convertir los originales en Bs',
    llamadas.length === 5 && llamadas.every(([fecha, moneda]) => moneda === 'usd' && fecha !== '2026-10-03' && fecha !== '2026-10-06' && fecha !== '2026-10-22'));
  ok('compras: sin tasa oficial verificable o sin fecha, deja importes en blanco y avisa que los totales son parciales',
    !D.tasasCargando && D.filas.filter(f => f.avisoBs).length === 4 && D.filas.filter(f => f.avisoBs).every(f => f.total === '' && f.base === '' && f.iva === '') && /Totales parciales/.test(D.avisoBs) && D.calc.totales.total === 54861.99);
  const excel = r("lbHojaExcel('compras', _lbDatos('compras'))");
  const pdf = r("lbHtmlPdf('compras', _lbDatos('compras'))");
  const pantalla = r("_lbRender('compras')");
  ok('pantalla, Excel y PDF usan la misma moneda, exactitud y aviso de totales parciales',
    /Bolívares \(Bs\)/.test(pantalla) && /TOTALES PARCIALES/.test(pantalla) && /Bolívares \(Bs\)/.test(pdf) && /617,84/.test(pdf) && /TOTALES PARCIALES/.test(pdf)
    && excel.rows[3][6] === 'Bolívares (Bs)' && excel.rows.some(f => f[4] && f[4].v === 'BS-1' && f[9].v === 617.84));
  ok('la proyección no cambia los egresos, las filas USD de QuickBooks ni el Libro de Ventas',
    antes === JSON.stringify(ctx.S.egresos) && r("lbComprasFilas(lbComprasDocumentos(S.egresos), '2026-10', {})[0].total") === 116
    && /Dólares \(USD\)/.test(r("lbHtmlPdf('ventas', _lbDatos('ventas'))")));

  vm.runInContext(fs.readFileSync(path.join(ROOT, 'logic/cierre-mes.js'), 'utf8'), ctx);
  const tarde = casoUsd('USD-TARDE', '2026-10-02');
  tarde.fecha = '2026-11-09';
  tarde.creadoEn = '2026-11-09T12:00:00Z';
  ctx.S.egresos = [tarde];
  ctx.S.lbPeriodo = '2026-11';
  r("_lbCfg.cierre = { desde: '2026-10', meses: { '2026-10': { en: '2026-11-05T12:00:00Z' } } }");
  const tardia = r("_lbDatos('compras').filas[0]");
  ok('una factura tardía queda en el período que corresponde al cierre y usa la tasa de su propia fecha',
    tardia && tardia.tarde && tardia.fechaDoc === '2026-10-02' && tardia.fechaReg === '2026-11-09' && tardia.total === 109344.15);
}

async function verificarVentasDigitales(){
  ctx._marcaEmpresa = () => ({ marca: '26' });
  ctx.S.lbPeriodo = '2026-11';
  ctx.S.facturas = [{ fechaEmision: '2026-11-10', numero: 'LOCAL', pagoId: 'PAG-sin-vinculo', total: 1000 }];
  ctx.DB = { getVentasImprenta: async () => ({
    emitidas: { 2: { c: '000343', fe: '2026-11-03', fc: '2026-10-31', bs: 116.43, ex: 10, gr: 90, iva: 14.4 },
      3: { c: '000344', fe: '2026-10-28', ex: 3, gr: 50, iva: 8, bs: 61 }, 4: { c: '000345', fe: '2026-11-04', usd: 100, bs: 116 } },
    notas: { 1: { factura: 3, c: '000900', fe: '2026-11-05' } },
    documentos: { 2: JSON.stringify({ DocumentoElectronico: { Encabezado: {
      IdentificacionDocumento: { NumeroDocumento: '0000000002' }, Comprador: { TipoIdentificacion: 'V', NumeroIdentificacion: '123', RazonSocial: 'Ana' },
      Totales: { MontoExentoTotal: '10.00', MontoGravadoTotal: '90.00', TotalIVA: '14.40', MontoTotalConIVA: '114.40', TotalIGTF: '2.03' }
    } } }) }
  }) };
  ok('ventas en Bs: espera la lectura de la imprenta', r("_lbDatos('ventas').consultaVentas.cargando"));
  await new Promise(setImmediate);
  const D = r("_lbDatos('ventas')"), [factura, incompleta, nota] = D.filas;
  ok('ventas en Bs: usa fecha fiscal, control y valores originales, con IGTF aparte', factura.fechaDoc === '2026-11-03'
    && factura.factura === '0000000002' && factura.control === '000343' && factura.rif === 'V-123'
    && factura.total === 114.4 && factura.base === 90 && factura.iva === 14.4 && factura.igtf === 2.03);
  ok('ventas en Bs: la nota va en su propio mes, negativa y con su propio control', nota.control === '000900'
    && nota.ndnc === '0000000001' && nota.afectada === '0000000003' && nota.total === -61 && nota.iva === -8);
  ok('ventas en Bs: los importes incompletos y facturas locales sin vínculo quedan señalados', incompleta.total === ''
    && D.calc.totales.total === 53.4 && D.avisoBs.startsWith('Totales parciales') && D.calc.controles.some(x => /sin vínculo/.test(x.concepto)));
  const h = r("lbHojaExcel('ventas', _lbDatos('ventas'))"), pdf = r("lbHtmlPdf('ventas', _lbDatos('ventas'))");
  ok('ventas en Bs: conserva las 20 columnas y muestra control, montos y moneda en ambos archivos',
    h.cols.length === 20 && h.rows[3][6] === 'Bolívares (Bs)' && h.rows.some(x => x[5]?.v === '000343' && x[9]?.v === 114.4)
    && /Bolívares \(Bs\)/.test(pdf) && /000343/.test(pdf) && /114,40/.test(pdf));
}

verificarBolivares().then(verificarVentasDigitales).then(() => {
  console.log('\n' + pass + ' pruebas OK, ' + fail + ' fallas');
  if(fail) process.exitCode = 1;
}).catch(error => { console.error(error); process.exitCode = 1; });
