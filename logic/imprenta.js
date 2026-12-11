// Imprenta digital (The Factory HKA) — factura fiscal de cada cobro. Solo PAGASI 26 y, por ahora, solo el
// ambiente de PRUEBAS (Demo, sin valor fiscal). Adam, 1-dic-2026: "hagámoslo con Pagasi 26 únicamente. Probemos que
// todo funcione bien y después me dan la cuenta".
//
// Este archivo NO calcula nada nuevo: toma la factura tal como ya sale en el archivo 03/04 de QuickBooks
// (qbFacturas: el mismo reparto en Cartera, Intereses y Pagasi Protect con su IVA por dentro) y la escribe en el
// formato de la imprenta (IT-21-01-01, "DocumentoElectronico"). No toca créditos, pagos ni cuentas.
//
// Decidido por Adam y el contador (30-nov y 1-dic-2026):
//  · La factura sale en bolívares, con su equivalente en dólares.
//  · La tasa es la del día en que entró el dinero. Si el cobro guardó su tasa (cobros en Bs desde el 11-nov), vale
//    esa; si no, el Euro BCV de la fecha del cobro ("siempre se está cobrando a tasa euro").
//  · Binance, Zelle y efectivo son pago en dólares; una cuenta en bolívares, pago en bolívares.
//  · Amortización e intereses van exentos (E); el Pagasi Protect, gravado al 16 % (G), con el IVA por dentro.
//  · El número de la factura es el correlativo de QuickBooks.
//  · Mora y otros servicios no se facturan por ahora.
//
// Las claves de la imprenta NO están aquí ni en el navegador: viven en el servidor (Worker de Cloudflare, ruta
// /imprenta), que es quien habla con la imprenta. El panel solo le manda la factura ya armada.

var IMPRENTA_AMBIENTE = 'DEMO';            // el servidor también lo fija: aquí es solo para el letrero
// El servidor de la imprenta (Worker de Cloudflare en la cuenta de Pagasi, creado el 1-dic-2026). La dirección no es
// un secreto: sin la sesión de un administrador responde 403. Se puede cambiar en config/imprenta.workerUrl.
var IMPRENTA_SERVIDOR = 'https://pagasi26-bot.pagasi-bot.workers.dev';
// Clientes sin correo: la factura va al área de cobranza, que es la que tiene el contacto con el cliente (el contador,
// 4-dic-2026). Se puede cambiar en la casilla de la caja (config/imprenta.correoRespaldo).
var IMPRENTA_CORREO_RESPALDO = 'pagos@pagasi.io';
var IMPRENTA_IVA = 0.16;
var IMPRENTA_MONEDA_BS = 'BSD', IMPRENTA_MONEDA_USD = 'USD';
var IMPRENTA_CIIU = '0000', IMPRENTA_UNIDAD = 'ZZ';   // la imprenta (Jheferson Peña): CIIU 0000; unidad genérica del catálogo
var IMPRENTA_PLU = { cartera: 'CARTERA', intereses: 'INTERESES', protect: 'PROTECT', servicios: 'SERVICIOS', mora: 'MORA' };

function _impR2(n){ return Math.round((Number(n) || 0) * 100) / 100; }
function _impR4(n){ return Math.round((Number(n) || 0) * 10000) / 10000; }
function _imp2(n){ return _impR2(n).toFixed(2); }
function _impDMY(iso){ var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }
// El TransaccionId solo admite letras y números, sin ñ ni acentos (validación 1002 de la imprenta): PAG-123 → PAG123
function _impId(s){ return String(s == null ? '' : s).normalize('NFD').replace(/[^A-Za-z0-9]/g, '').slice(0, 50); }
function _impTxt(s, max){ s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return max ? s.slice(0, max) : s; }

// "hh:mm:ss am" de 12 horas: el formato de 24 horas lo rechazan con el código 104
function imprentaHora(d){
  d = d || new Date();
  var h = d.getHours(), ap = h >= 12 ? 'pm' : 'am', h12 = h % 12; if(h12 === 0) h12 = 12;
  var z = function(n){ return (n < 10 ? '0' : '') + n; };
  return z(h12) + ':' + z(d.getMinutes()) + ':' + z(d.getSeconds()) + ' ' + ap;
}

// El monto en letras ("mil ciento sesenta bolivares con cero centimos"), sin acentos, como en sus ejemplos
var _IMP_U = ['cero', 'un', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
  'dieciseis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiun', 'veintidos', 'veintitres', 'veinticuatro', 'veinticinco', 'veintiseis', 'veintisiete', 'veintiocho', 'veintinueve'];
var _IMP_D = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
var _IMP_C = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];
function _impHasta999(n){
  if(n === 100) return 'cien';
  var c = Math.floor(n / 100), r = n % 100, t = [];
  if(c) t.push(_IMP_C[c]);
  if(r){
    if(r < 30) t.push(_IMP_U[r]);
    else { var d = Math.floor(r / 10), u = r % 10; t.push(_IMP_D[d] + (u ? ' y ' + _IMP_U[u] : '')); }
  }
  return t.join(' ');
}
function _impEntero(n){
  n = Math.floor(n); if(n === 0) return 'cero';
  var mill = Math.floor(n / 1000000), mil = Math.floor((n % 1000000) / 1000), r = n % 1000, t = [];
  if(mill) t.push(mill === 1 ? 'un millon' : _impHasta999(mill) + ' millones');
  if(mil) t.push(mil === 1 ? 'mil' : _impHasta999(mil) + ' mil');
  if(r) t.push(_impHasta999(r));
  return t.join(' ');
}
function imprentaLetras(monto, moneda){
  var m = _impR2(Math.abs(monto)), ent = Math.floor(m + 1e-9), cen = Math.round((m - ent) * 100);
  if(cen === 100){ ent++; cen = 0; }
  var nombre = moneda === IMPRENTA_MONEDA_USD ? 'dolares' : 'bolivares';
  return (_impEntero(ent) + ' ' + nombre + ' con ' + _impEntero(cen) + ' centimos').slice(0, 255);
}

// La tasa (Bs por $) de un cobro: la que el cobro dejó guardada o, si no, el Euro BCV de su fecha.
// mapa = historial de tasas (fecha → { usd, eur }). Devuelve { tasa, origen, fechaTasa, aproximada, nota } o null.
function imprentaTasaCobro(p, mapa, hoy, esBs){
  if(p && p.moneda === 'BS' && parseFloat(p.montoBs) > 0 && parseFloat(p.tasaBs) > 1)
    return { tasa: _impR4(p.tasaBs), origen: 'cobro', moneda: p.tasaMoneda || '', fechaTasa: p.tasaFecha || String(p.fecha || '').slice(0, 10), aproximada: false, nota: 'La tasa que quedó guardada en el cobro' };
  // El contador (2-dic-2026): "que la factura salga en bolos y el sistema internamente realice los cambios sobre la
  // base del euro si es bolos y dólar si es zelle, binance o cash". esBs sin indicar = bolívares (euro), como antes.
  var mon = (esBs === false) ? 'usd' : 'eur', nombre = mon === 'usd' ? 'Dólar BCV' : 'Euro BCV';
  var fecha = String((p && p.fecha) || '').slice(0, 10);
  var r = (typeof tasasElegir === 'function') ? tasasElegir(fecha, mapa || {}, mon, hoy) : null;
  if(!r || !(r.tasa > 1)) return null;
  return { tasa: _impR4(r.tasa), origen: mon === 'usd' ? 'dolar-bcv' : 'euro-bcv', moneda: mon, fechaTasa: r.fechaTasa || fecha, aproximada: !!r.aproximada, nota: r.nota || (nombre + ' del ' + _impDMY(r.fechaTasa || fecha)) };
}

// ¿El cobro entró en bolívares? Sí, si guardó sus bolívares o si la cuenta donde entró es de bolívares.
// Lo demás (Binance, Zelle, efectivo) es dólares (Adam, 1-dic-2026: "es dólares, punto y final").
function imprentaEsBs(p, cuentas){
  if(p && p.moneda === 'BS' && parseFloat(p.montoBs) > 0) return true;
  var n = _impTxt(p && (p.metodo || p.cuenta)).toLowerCase(); if(!n) return false;
  return (cuentas || []).some(function(c){ return c && /^(BS\.?|BSD|VES|VEF|VED)$/i.test(_impTxt(c.moneda)) && _impTxt(c.nombre || c.id).toLowerCase() === n; });
}

// IGTF. HOY NO APLICA: Pagasi no es contribuyente especial (el contador, 30-nov-2026; Adam, 1-dic-2026: "para que el
// IGTF aplique para Pagasi, debemos ser designados contribuyentes especiales por el SENIAT. En cuanto eso ocurra, le
// indicaremos al sistema que ese cobro se debe aplicar desde esa designación en adelante"). Ninguna factura lleva IGTF.
// El día que llegue la designación se escribe su fecha en config/imprenta.igtfDesde ('AAAA-MM-DD'): desde esa fecha, y
// solo en los pagos en dólares (efectivo, Binance, Zelle), el 3 % va por dentro del total (total − total ÷ 1,03).
// Los cobros anteriores a esa fecha y los pagos en bolívares nunca llevan IGTF.
var IMPRENTA_IGTF = 0.03;
function imprentaIgtf(cobradoUsd, esBs, fechaCobro, desde){
  var t = _impR2(cobradoUsd), f = String(fechaCobro || '').slice(0, 10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(desde || '')) || !f || f < desde) return 0;   // sin designación, o cobro anterior: no hay IGTF
  if(esBs || !(t > 0)) return 0;
  return _impR2(t - t / (1 + IMPRENTA_IGTF));
}

// El comprador, desde la ficha del cliente. correoRespaldo = el correo de cobranza para quien no tiene correo.
function imprentaComprador(ficha, nombreCredito, correoRespaldo){
  ficha = ficha || {};
  var bruto = _impTxt(ficha.cedula || ficha.rif).toUpperCase(), letra = (/^[VEJGPC]/.exec(bruto) || ['V'])[0], num = bruto.replace(/\D/g, '');
  var dir = [ficha.dir, ficha.direccion, ficha.ciudad, ficha.estado_ve || ficha.estadoVe].map(function(x){ return _impTxt(x); }).filter(function(x, i, a){ return x && a.indexOf(x) === i; }).join(', ');
  var tel = _impTxt(ficha.tel || ficha.wa).replace(/[^\d+\-]/g, ''), correo = _impTxt(ficha.email).toLowerCase();
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) correo = _impTxt(correoRespaldo).toLowerCase();
  return {
    TipoIdentificacion: letra, NumeroIdentificacion: num, RazonSocial: _impTxt(ficha.nombre || nombreCredito, 255).toUpperCase(),
    Direccion: _impTxt(dir || 'VENEZUELA', 255).toUpperCase(), Ubigeo: null, Pais: 'VE', Notificar: null,
    Telefono: tel ? [tel] : null, Correo: correo ? [correo] : null, OtrosEnvios: null
  };
}

// La factura del cobro en el formato de la imprenta.
//  o = { d: la factura de qbFacturas (numero, pagoId, cred, fecha, cobrado, lineas[{k, desc, monto, iva}], cuotas),
//        pago, ficha (cliente), tasa (Bs por $), esBs (el cobro entró en bolívares),
//        fechaEmision 'AAAA-MM-DD' (por defecto la del cobro), hora 'hh:mm:ss am', correoRespaldo }
// Devuelve { documento, resumen, avisos[] }. Los dólares son los del sistema; los bolívares salen de multiplicar por
// la tasa, línea por línea, y el céntimo que mueva el redondeo va a la línea exenta más grande: la factura en Bs
// suma exactamente lo cobrado en Bs.
function imprentaDocumento(o){
  o = o || {};
  var d = o.d || {}, p = o.pago || {}, tasa = _impR4(o.tasa), avisos = [];
  if(!(tasa > 1)) return { documento: null, resumen: null, avisos: ['No hay tasa para la fecha de este cobro.'] };
  // El contador (2-dic-2026): "para efectos de la factura Fiscal el concepto de amortización de financiamiento no se
  // factura… no se genera un ingreso para la empresa, lo que ocurre es la disminución de un cargo diferido que se
  // presenta en el balance; se incluye en QuickBooks pero no se factura fiscalmente". La factura lleva solo los
  // ingresos (intereses, Pagasi Protect y su IVA); la amortización sigue en el 03/04 de QuickBooks.
  var NO_FACTURA = { cartera: 1 };
  var amortUsd = _impR2((d.lineas || []).filter(function(l){ return l && NO_FACTURA[l.k]; }).reduce(function(a, l){ return a + l.monto; }, 0));
  var lineasUsd = (d.lineas || []).filter(function(l){ return l && l.k !== 'igtf' && !NO_FACTURA[l.k] && Math.abs(l.monto) > 0.004; });
  if(!lineasUsd.length) return { documento: null, resumen: null, avisos: [amortUsd > 0 ? 'Este cobro es solo amortización de capital: no genera factura fiscal.' : 'El cobro no tiene líneas para facturar.'] };
  var igtfUsd = _impR2((d.lineas || []).filter(function(l){ return l && l.k === 'igtf'; }).reduce(function(a, l){ return a + l.monto; }, 0));
  // dólares (tal como están en el 03/04)
  var exU = 0, grU = 0, ivU = 0;
  lineasUsd.forEach(function(l){ if(l.iva > 0.004){ grU = _impR2(grU + l.monto); ivU = _impR2(ivU + l.iva); } else exU = _impR2(exU + l.monto); });
  var conIvaU = _impR2(exU + grU + ivU), totalU = _impR2(conIvaU + igtfUsd);
  // bolívares
  var items = lineasUsd.map(function(l){
    var grav = l.iva > 0.004, base = _impR2(l.monto * tasa);
    return { k: l.k, desc: l.desc, grav: grav, usd: l.monto, base: base, iva: grav ? _impR2(base * IMPRENTA_IVA) : 0 };
  });
  var igtfBs = _impR2(igtfUsd * tasa);
  var suma = function(){ return _impR2(items.reduce(function(a, i){ return a + i.base + i.iva; }, 0) + igtfBs); };
  // La factura ya no es todo el cobro (falta la amortización), así que no se ajusta contra los bolívares del cobro:
  // su total es la suma de sus líneas.
  var exB = 0, grB = 0, ivB = 0;
  items.forEach(function(i){ if(i.grav){ grB = _impR2(grB + i.base); ivB = _impR2(ivB + i.iva); } else exB = _impR2(exB + i.base); });
  var subB = _impR2(exB + grB), conIvaB = _impR2(subB + ivB), pagarB = _impR2(conIvaB + igtfBs);

  var impuestos = function(ex, gr, iv, igtf, baseIgtf){
    var a = [];
    if(igtf > 0.004) a.push({ CodigoTotalImp: 'IGTF', AlicuotaImp: '3.00', BaseImponibleImp: _imp2(baseIgtf), ValorTotalImp: _imp2(igtf) });
    if(gr > 0.004) a.push({ CodigoTotalImp: 'G', AlicuotaImp: '16.00', BaseImponibleImp: _imp2(gr), ValorTotalImp: _imp2(iv) });
    if(ex > 0.004) a.push({ CodigoTotalImp: 'E', AlicuotaImp: '0.00', BaseImponibleImp: _imp2(ex), ValorTotalImp: '0.00' });
    return a;
  };
  var esBs = !!o.esBs, fechaCobro = String(d.fecha || p.fecha || '').slice(0, 10), fechaEm = o.fechaEmision || fechaCobro;
  if(esBs && igtfUsd > 0.004) avisos.push('Este cobro entró en bolívares y tiene IGTF: el IGTF es solo de los pagos en divisas. Revísalo.');
  var formaDesc = _impTxt(p.metodo || p.cuenta || (esBs ? 'Bolivares' : 'Divisas'), 100);
  var forma = esBs
    ? { Descripcion: formaDesc, Fecha: _impDMY(fechaCobro), Forma: /efectivo/i.test(formaDesc) ? '08' : (/m[oó]vil/i.test(formaDesc) ? '02' : '03'), Monto: _imp2(pagarB), Moneda: IMPRENTA_MONEDA_BS, TipoCambio: '0.0000' }
    : { Descripcion: formaDesc, Fecha: _impDMY(fechaCobro), Forma: '09', Monto: _imp2(totalU), Moneda: IMPRENTA_MONEDA_USD, TipoCambio: tasa.toFixed(4) };
  var nroItems = String(items.length);
  var doc = { DocumentoElectronico: {
    Encabezado: {
      IdentificacionDocumento: {
        TipoDocumento: '01', NumeroDocumento: String(d.numero || ''), TipoProveedor: null, TipoTransaccion: null,
        NumeroPlanillaImportacion: null, NumeroExpedienteImportacion: null, SerieFacturaAfectada: null, NumeroFacturaAfectada: null,
        FechaFacturaAfectada: null, MontoFacturaAfectada: null, ComentarioFacturaAfectada: null, RegimenEspTributacion: null,
        FechaEmision: _impDMY(fechaEm), FechaVencimiento: _impDMY(fechaEm), HoraEmision: o.hora || imprentaHora(),
        Anulado: false, TipoDePago: 'Inmediato', Serie: _impTxt(o.serie, 20), TipoDeVenta: 'Interna',   // sin Sucursal: la imprenta pidió no mandar ese campo (Jheferson Peña, 1-dic-2026)
        Moneda: IMPRENTA_MONEDA_BS, TransaccionId: _impId(d.pagoId) || null, UrlPdf: null
      },
      FacturaGuia: null, Vendedor: null,
      Comprador: imprentaComprador(o.ficha, o.nombreCredito, o.correoRespaldo),
      SujetoRetenido: null, Tercero: null,
      Totales: {
        NroItems: nroItems, MontoGravadoTotal: _imp2(grB), MontoExentoTotal: _imp2(exB), MontoPercibidoTotal: '0.00',
        SubtotalAntesDescuento: _imp2(subB), TotalDescuento: null, TotalRecargos: null, Subtotal: _imp2(subB),
        TotalIVA: _imp2(ivB), MontoTotalConIVA: _imp2(conIvaB), TotalAPagar: _imp2(pagarB), MontoEnLetras: imprentaLetras(pagarB, IMPRENTA_MONEDA_BS),
        ListaRecargo: null, ListaDescBonificacion: null,
        ImpuestosSubtotal: impuestos(exB, grB, ivB, igtfBs, conIvaB), OtrosImpuestosSubtotal: null,
        FormasPago: [forma],
        TotalIGTF: igtfBs > 0.004 ? _imp2(igtfBs) : null, TotalIGTF_VES: igtfBs > 0.004 ? _imp2(igtfBs) : null, MontoTotalOTI: null, MontoTotalIVAyOTI: null
      },
      TotalesRetencion: null,
      // Sin moneda de conversión (el contador, 2-dic-2026): con el equivalente en dólares la imprenta imprime "Tasa
      // B.C.V. … / USD" con la tasa que se le mande, y si es la del euro el papel dice algo que no es cierto.
      TotalesOtraMoneda: null,
      Orden: null, OtrosTercero: null
    },
    DetallesItems: items.map(function(i, n){
      return { NumeroLinea: String(n + 1), CodigoCIIU: IMPRENTA_CIIU, CodigoPLU: IMPRENTA_PLU[i.k] || _impTxt(i.k).toUpperCase(), IndicadorBienoServicio: '2',
        Descripcion: _impTxt(i.desc, 255), Cantidad: '1', UnidadMedida: IMPRENTA_UNIDAD, PrecioUnitario: _imp2(i.base), PrecioUnitarioDescuento: null,
        MontoBonificacion: null, DescripcionBonificacion: null, DescuentoMonto: '0.00', RecargoMonto: '0.00', PrecioItem: _imp2(i.base), PrecioAntesDescuento: _imp2(i.base),
        CodigoImpuesto: i.grav ? 'G' : 'E', TasaIVA: i.grav ? '16' : '0', ValorIVA: _imp2(i.iva), ValorTotalItem: _imp2(i.base + i.iva), InfoAdicionalItem: [], ListaItemOTI: null };
    }),
    DetallesRetencion: null, Viajes: null,
    InfoAdicional: [
      // La imprenta (2-dic-2026): "en el json deben enviar una info adicional llamada Formato para deshabilitar la
      // equivalencia": Formato = 1 es su formato de moneda nacional, sin el cuadro de moneda extranjera.
      { Campo: 'Formato', Valor: '1' },
      { Campo: 'Contrato', Valor: _impTxt(d.cred) },
      (d.cuotas && d.cuotas.length) ? { Campo: 'Cuota', Valor: d.cuotas.join(', ') } : null,
      { Campo: 'Fecha del pago', Valor: _impDMY(fechaCobro) },
      amortUsd > 0 ? { Campo: 'Amortizacion de capital (no facturable)', Valor: 'Bs ' + _imp2(amortUsd * tasa) } : null
    ].filter(Boolean),
    GuiaDespacho: null, Transporte: null, EsLote: null, EsMinimo: null
  } };
  if(!doc.DocumentoElectronico.Encabezado.Comprador.NumeroIdentificacion) avisos.push('El cliente no tiene cédula o RIF en su ficha.');
  if(!doc.DocumentoElectronico.Encabezado.Comprador.Correo) avisos.push('El cliente no tiene correo y no hay correo de cobranza configurado.');
  if(d.sinNumero) avisos.push('Este cobro todavía no tiene número de factura correlativo.');
  avisos = avisos.concat(imprentaRevisar(doc));
  return { documento: doc, avisos: avisos,
    resumen: { numero: String(d.numero || ''), tasa: tasa, esBs: esBs, usd: totalU, bs: pagarB, exentoBs: exB, gravadoBs: grB, ivaBs: ivB, igtfBs: igtfBs, fechaEmision: fechaEm, fechaCobro: fechaCobro } };
}

// Las mismas cuentas que hace la imprenta antes de aceptar (IT-21-01-10): si algo no cuadra aquí, allá lo rechazan.
function imprentaRevisar(doc){
  var E = doc && doc.DocumentoElectronico && doc.DocumentoElectronico.Encabezado, I = (doc && doc.DocumentoElectronico && doc.DocumentoElectronico.DetallesItems) || [], m = [];
  if(!E) return ['Documento vacío'];
  var T = E.Totales, n = function(v){ return parseFloat(v) || 0; }, cerca = function(a, b){ return Math.abs(a - b) < 0.006; };
  var gr = 0, ex = 0, iv = 0;
  I.forEach(function(i){ if(i.CodigoImpuesto === 'E') ex += n(i.PrecioItem); else gr += n(i.PrecioItem); iv += n(i.ValorIVA); });
  if(!cerca(gr, n(T.MontoGravadoTotal))) m.push('El gravado no suma (1008)');
  if(!cerca(ex, n(T.MontoExentoTotal))) m.push('El exento no suma (1009)');
  if(!cerca(n(T.MontoGravadoTotal) + n(T.MontoExentoTotal), n(T.Subtotal))) m.push('El subtotal no suma (1010)');
  if(!cerca(iv, n(T.TotalIVA))) m.push('El IVA no suma (1011)');
  if(!cerca(n(T.Subtotal) + n(T.TotalIVA), n(T.MontoTotalConIVA))) m.push('El total con IVA no suma (1012)');
  if(!cerca(n(T.MontoTotalConIVA) + n(T.TotalIGTF), n(T.TotalAPagar))) m.push('El total a pagar no suma (1013)');
  var pagado = (T.FormasPago || []).reduce(function(a, f){ return a + n(f.Monto) * (f.Moneda === IMPRENTA_MONEDA_BS ? 1 : n(f.TipoCambio)); }, 0);
  if(Math.abs(pagado - n(T.TotalAPagar)) > 10) m.push('Las formas de pago no suman el total (1016)');
  var id = E.IdentificacionDocumento;
  if(!/^\d{2}\/\d{2}\/\d{4}$/.test(id.FechaEmision)) m.push('Fecha de emisión con mal formato (103)');
  if(!/^(0[1-9]|1[0-2]):[0-5]\d:[0-5]\d (am|pm)$/.test(id.HoraEmision)) m.push('Hora de emisión con mal formato (104)');
  return m;
}

// La fecha con que se emite. La imprenta rechaza (validación 1003) una fecha de emisión con más de 45 días respecto
// al día en que la recibe: son días corridos (lo respondió su sistema el 1-dic-2026; antes se había dicho "40 días
// hábiles"). El contador (30-nov-2026): "lo anterior a la fecha que contempla la imprenta, serían las primeras
// facturas a emitir con la primera fecha que permita". Un cobro reciente sale con su propia fecha; uno más viejo, con
// la primera permitida.
var IMPRENTA_DIAS_ATRAS = 45;
function imprentaPrimeraFecha(hoy, dias){
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(hoy || '')); if(!m) return '';
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] - (dias == null ? IMPRENTA_DIAS_ATRAS : dias))).toISOString().slice(0, 10);
}
function imprentaFechaEmision(fechaCobro, hoy){
  var f = String(fechaCobro || '').slice(0, 10), min = imprentaPrimeraFecha(hoy);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(f) || f > hoy) return hoy;
  return (min && f < min) ? min : f;
}

// La nota de crédito (02) que deja sin efecto una factura ya emitida: las mismas líneas y totales, apuntando a la
// factura. La imprenta (Jheferson Peña): la nota de crédito sirve tanto para anular como para corregir.
//  o = { factura: el documento que se emitió, numero: N° de la nota, motivo, fechaEmision 'AAAA-MM-DD', hora }
function imprentaNotaCredito(o){
  o = o || {};
  var orig = o.factura && o.factura.DocumentoElectronico; if(!orig) return null;
  var doc = JSON.parse(JSON.stringify(o.factura)), id = doc.DocumentoElectronico.Encabezado.IdentificacionDocumento, idO = orig.Encabezado.IdentificacionDocumento;
  id.TipoDocumento = '02'; id.NumeroDocumento = String(o.numero || '');
  id.SerieFacturaAfectada = idO.Serie || ''; id.NumeroFacturaAfectada = idO.NumeroDocumento; id.FechaFacturaAfectada = idO.FechaEmision;
  id.MontoFacturaAfectada = orig.Encabezado.Totales.TotalAPagar; id.ComentarioFacturaAfectada = _impTxt(o.motivo || 'ANULACION', 255).toUpperCase();
  id.FechaEmision = _impDMY(o.fechaEmision) || idO.FechaEmision; id.FechaVencimiento = id.FechaEmision; id.HoraEmision = o.hora || imprentaHora();
  id.TransaccionId = _impId('NC' + (idO.TransaccionId || idO.NumeroDocumento));
  return doc;
}

// ══════════════ Pantalla: Finanzas → Imprenta, solo administradores de PAGASI 26 ══════════════
var _imp = { url: null, cfg: null, cargando: false, salida: '', ultimo: null, emitidas: null, docs: [], lote: false };
// PRODUCCIÓN (3-dic-2026, la imprenta: "utilice las credenciales de producción"). El ambiente se guarda en
// config/imprenta.ambiente y lo cambia un administrador escribiendo la palabra PRODUCCION: en producción cada
// documento es una factura real ante el SENIAT. Mientras no se cambie, todo sigue yendo a pruebas.
function _impProd(){ return String((_imp.cfg || {}).ambiente || '') === 'produccion'; }
function _impAmb(){ return _impProd() ? 'PRODUCCION' : IMPRENTA_AMBIENTE; }
// Lo emitido en producción: N° de factura → { c: número de control, fe: fecha de emisión, bs, usd, pago, en, por }.
// Vive en config/imprenta-emitidas-K (K = bloque de mil números) para que ningún documento crezca sin límite.
// Cada ambiente lleva su propio registro (4-dic-2026): así en pruebas se ensaya el proceso completo (emitir, ver el
// estado, nota de crédito) sin mezclarse con lo real. Producción: imprenta-emitidas-K; pruebas: imprenta-emitidas-demo-K.
function _impSuf(prod){ return (prod == null ? _impProd() : prod) ? '' : 'demo-'; }
function _impBloqueDoc(n){ return Math.floor((Math.max(1, parseInt(n, 10) || 1) - 1) / 150); }   // los documentos completos, de 150 en 150
function _impBloque(n){ return Math.floor((Math.max(1, parseInt(n, 10) || 1) - 1) / 1000); }
function _impCargarEmitidas(){
  if(typeof db === 'undefined' || !db) return Promise.resolve({});
  var ult = (typeof _qbNroUltimo === 'function' && typeof _qbNros !== 'undefined' && _qbNros) ? _qbNroUltimo(_qbNros) : 1, ks = [];
  for(var k = 0; k <= _impBloque(ult) + 1; k++) ks.push(k);   // uno de más: los números pueden no haberse leído todavía
  var suf = _impSuf();
  return Promise.all(ks.map(function(k){ return db.collection('config').doc('imprenta-emitidas-' + suf + k).get(); }).concat([db.collection('config').doc('imprenta-nc' + (suf ? '-demo' : '')).get()])).then(function(rs){
    var nc = rs.pop(); _imp.ncs = (nc && nc.exists && nc.data().f) || {};
    var m = {}; rs.forEach(function(r){ var f = (r && r.exists && r.data().f) || {}; Object.keys(f).forEach(function(n){ m[parseInt(n, 10)] = f[n]; }); });
    _imp.emitidas = m; return m;
  });
}
function _impGuardarEmitida(numero, reg, documento){
  var n = parseInt(numero, 10); if(!(n > 0)) return Promise.resolve();
  _imp.emitidas = _imp.emitidas || {}; _imp.emitidas[n] = Object.assign({}, _imp.emitidas[n] || {}, reg);
  var f = {}; f[String(n)] = reg;
  var a = db.collection('config').doc('imprenta-emitidas-' + _impSuf() + _impBloque(n)).set({ f: f }, { merge: true });
  if(!documento) return a;
  // El documento tal como se emitió: es lo que la nota de crédito tiene que repetir, aunque el cobro cambie después
  var d = {}; d[String(n)] = JSON.stringify(documento);
  return Promise.all([a, db.collection('config').doc('imprenta-doc-' + _impSuf() + _impBloqueDoc(n)).set({ f: d }, { merge: true })]);
}
function _impDocEmitido(numero){
  var n = parseInt(numero, 10);
  return db.collection('config').doc('imprenta-doc-' + _impSuf() + _impBloqueDoc(n)).get().then(function(r){
    var t = ((r && r.exists && r.data().f) || {})[String(n)]; return t ? JSON.parse(t) : null;
  });
}
// Para otras pantallas (eliminar un cobro): ¿esa factura ya se emitió de verdad? Devuelve su registro o null.
function imprentaEmitida(numero){
  var n = parseInt(numero, 10); if(!(n > 0) || typeof db === 'undefined' || !db) return Promise.resolve(null);
  // Solo producción, y solo mientras no tenga su nota de crédito: con la nota, la factura quedó sin efecto y el cobro se puede corregir
  return db.collection('config').doc('imprenta-emitidas-' + _impBloque(n)).get().then(function(r){ var g = ((r && r.exists && r.data().f) || {})[String(n)] || null; return (g && !g.nc) ? g : null; });
}
// Lo que la factura fiscal lleva de un documento del 03, en dólares: intereses y Protect con su IVA (sin capital)
function imprentaUsdFiscal(d){
  return _impR2(((d && d.lineas) || []).filter(function(l){ return l && l.k !== 'igtf' && l.k !== 'cartera'; }).reduce(function(a, l){ return a + (Number(l.monto) || 0) + (Number(l.iva) || 0); }, 0));
}
// Una factura ya emitida cuyo contenido cambió después (se eliminó o editó un cobro): se corrige con nota de crédito
// La comparación usa los grupos de cobros manuales. La emisión automática registra porciones de cuota por separado.
function imprentaRequiereNC(reg, d){ return !!reg && !reg.nc && reg.automatico !== true && (!d || Math.abs(imprentaUsdFiscal(d) - (Number(reg.usd) || 0)) > 0.01); }
function imprentaActiva(){ try { var m = typeof _marcaEmpresa === 'function' ? _marcaEmpresa() : null; return !!(m && m.marca === '26') && typeof isAdminUser === 'function' && isAdminUser(); } catch(e){ return false; } }
function _impEsc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function _impCargarCfg(){
  if(_imp.cfg || _imp.cargando || typeof db === 'undefined' || !db) return;
  _imp.cargando = true;
  db.collection('config').doc('imprenta').get().then(function(r){
    var a = (r && r.exists) ? r.data() : {};
    _imp.cfg = a || {}; _imp.url = String(a.workerUrl || IMPRENTA_SERVIDOR).trim().replace(/\/+$/, '');
  }).catch(function(e){ _imp.cfg = {}; _imp.url = IMPRENTA_SERVIDOR; console.warn('[Imprenta] No se pudo leer la configuración:', e && e.message); })
    .then(function(){ return Promise.all([_impCargarModo(), _impCargarEmitidas().catch(function(e){ console.warn('[Imprenta] No se pudo leer lo emitido:', e && e.message); })]); })
    .then(function(){ _imp.cargando = false; _impRepintar(); });
}
function _impCargarModo(){
  if(typeof DB === 'undefined' || !DB.getImprentaModo) return Promise.resolve();
  return DB.getImprentaModo().then(function(estado){ _imp.modoEmision = estado; }).catch(function(){ _imp.modoEmision = null; });
}
function imprentaCambiarModo(modo){
  if(!imprentaActiva() || !_imp.modoEmision || !_imp.modoEmision.disponible || _imp.cambiandoModo) return;
  _imp.cambiandoModo = true;
  _impRepintar();
  DB.cambiarImprentaModo(modo).then(function(estado){
    _imp.modoEmision = estado;
    toast(modo === 'automatico' ? 'Emisión automática activa' : 'Emisión manual activa', 'success');
  }).catch(function(e){ toast(e.message, 'error'); }).then(function(){ _imp.cambiandoModo = false; _impRepintar(); });
}
function _impRepintar(docs){ var el = document.getElementById('imp-caja'); if(el) el.outerHTML = imprentaCajaHtml(docs); }
function _impPeriodoNormal(v){ return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || '')); }
function _impDocumentosPeriodo(periodo){
  var F = qbFacturas(Object.assign(_qbCtxNros(), {periodo: periodo}));
  var idx = _qbIndiceClientes(S.clientes || []), clientes = new Map();
  (F.credsFacturados || []).forEach(function(c){
    var ficha = _qbClienteDe(c, idx);
    clientes.set(String(c.id), (ficha && ficha.ficha && ficha.ficha.nombre) || c.cli || '');
  });
  return F.docs.concat(F.contado).map(function(d){ return Object.assign({}, d, {cliente: clientes.get(String(d.cred)) || ''}); });
}
function _impRepintarPeriodo(){
  if(_impPeriodoNormal(_imp.periodo) && typeof document !== 'undefined' && document.getElementById('imp-caja')){
    _impRepintar(_impDocumentosPeriodo(_imp.periodo));
  }
}
function imprentaCambiarPeriodo(v){
  if(!imprentaActiva() || !_impPeriodoNormal(v)) return;
  S.imprentaPeriodo = v; _imp.periodo = v;
  _impRepintarPeriodo();
}
function _renderImprenta(){
  var control = typeof _impControlHtml === 'function' ? _impControlHtml() : '';
  if(!imprentaActiva()) return control;
  var periodo = _impPeriodoNormal(S.imprentaPeriodo) ? S.imprentaPeriodo : _tasasHoy().slice(0, 7);
  _imp.periodo = periodo;
  _qbCargarNros();
  if(_imp.cfg) _impCargarModo().then(_impRepintar);
  return '<section class="card" style="margin-bottom:14px"><div class="ch"><div><div class="ct">Imprenta</div>'
    + '<div class="cs">Facturación fiscal · The Factory HKA</div></div>'
    + '<label for="imp-periodo">Mes de los cobros <input class="fi" id="imp-periodo" type="month" value="' + periodo + '" onchange="imprentaCambiarPeriodo(this.value)"></label></div>'
    + '<p style="font-size:11px;color:var(--ink3)">El mes filtra la lista de estado. La emisión en lote y el ensayo abarcan todas las facturas numeradas pendientes.</p>'
    + imprentaCajaHtml(_impDocumentosPeriodo(periodo)) + '</section>' + control;
}
function imprentaCajaHtml(docs){
  if(!imprentaActiva()) return '';
  if(docs) _imp.docs = docs;
  _impCargarCfg();
  var c = _imp.cfg || {}, listo = !!_imp.url, prod = _impProd(), min = _impMin();
  var modo = _imp.modoEmision || {}, auto = modo.manual === false, habilitado = prod && modo.disponible && !_imp.cambiandoModo;
  var bt = function(cls, fn, txt, tit){ return '<button class="btn ' + cls + ' btn-sm" onclick="' + fn + '"' + (tit ? ' title="' + _impEsc(tit) + '"' : '') + '>' + txt + '</button>'; };
  return '<div id="imp-caja" data-noi18n style="margin:0 0 12px;padding:11px 13px;border:1px solid var(--rim);border-radius:10px;background:var(--gs)">'
    + '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><a href="javascript:void(0)" id="imp-min" onclick="imprentaMinimizar()" title="Minimizar o abrir este cuadro" style="font-size:12.5px;font-weight:700;color:inherit;text-decoration:none">' + (min ? '▸' : '▾') + ' Imprenta digital · The Factory HKA</a>'
    + (prod ? '<span class="bdg b-r">PRODUCCIÓN · facturas reales ante el SENIAT</span>' : '<span class="bdg b-a">Ambiente de pruebas (' + IMPRENTA_AMBIENTE + ') · sin valor fiscal</span>')
    + (_imp.cfg ? '<span style="margin-left:auto">' + (prod ? bt('btn-g', 'imprentaAmbiente(false)', 'Volver a pruebas') : bt('btn-g', 'imprentaAmbiente(true)', 'Pasar a PRODUCCIÓN', 'Desde ese momento cada envío es una factura real')) + '</span>' : '') + '</div>'
    + '<div id="imp-cuerpo"' + (min ? ' style="display:none"' : '') + '>'
    + '<fieldset aria-describedby="imp-modo-ayuda" style="border:0;margin:8px 0;padding:0">'
    + '<legend style="padding:0;font-size:12px;font-weight:600">Modo de emisión</legend>'
    + '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:12px;margin:4px 0">'
    + '<label><input type="radio" name="imp-modo" value="manual"' + (auto ? '' : ' checked')
    + (habilitado ? ' onchange="imprentaCambiarModo(this.value)"' : ' disabled') + '> Manual</label>'
    + '<label><input type="radio" name="imp-modo" value="automatico"' + (auto ? ' checked' : '')
    + (habilitado ? ' onchange="imprentaCambiarModo(this.value)"' : ' disabled') + '> Automático</label></div>'
    + '<div id="imp-modo-ayuda" style="font-size:11px;color:var(--ink3)">'
    + _impEsc(modo.mensaje || (modo.disponible ? (auto ? 'Se factura al completar la cuota y al cierre del mes.' : 'Emisión manual activa.')
      : 'Emisión automática pendiente de habilitación.')) + '</div></fieldset>'
    + '<div style="font-size:11px;color:var(--ink3);margin:4px 0 8px;line-height:1.45">' + (prod
      ? 'Cada envío es una <b>factura fiscal real</b>: gasta un número de control y no se puede borrar (se corrige con nota de crédito). Solo intereses y Pagasi Protect, en bolívares, a la tasa del día del pago.'
      : 'Envía la factura de un cobro a la imprenta de pruebas, con los mismos montos del archivo 03. En bolívares, a la tasa del día del pago. Nada de esto llega al SENIAT: el PDF sale con la marca «sin valor comercial».') + '</div>'
    + (!_imp.cfg ? '<div style="font-size:11.5px;color:var(--ink3)">Cargando…</div>' : (!listo
      ? '<div class="fgr" style="gap:8px;align-items:end"><div class="fg" style="flex:1;min-width:240px"><label>Dirección del servidor (Worker de Cloudflare de PAGASI 26)</label><input class="fi" id="imp-url" placeholder="https://pagasi26-bot.….workers.dev"></div><button class="btn btn-p btn-sm" onclick="imprentaGuardarCfg()">Guardar</button></div>'
      : '<div class="fgr" style="gap:8px;align-items:end;flex-wrap:wrap">'
        + '<div class="fg" style="min-width:170px"><label>N° de factura o del cobro</label><input class="fi" id="imp-nro" placeholder="0000000001"></div>'
        + '<div class="fg" style="min-width:210px"><label>Correo para clientes sin correo</label><input class="fi" id="imp-correo" value="' + _impEsc(c.correoRespaldo || IMPRENTA_CORREO_RESPALDO) + '" placeholder="cobranza@…" onchange="imprentaGuardarCfg(true)"></div>'
        + (prod ? '' : '<div class="fg" style="min-width:90px;max-width:120px"><label>Serie</label><input class="fi" id="imp-serie" value="' + _impEsc(c.serie || '') + '" placeholder="(vacía)" onchange="imprentaGuardarCfg(true)"></div>')
        + '<div style="display:flex;gap:6px;flex-wrap:wrap">' + bt('btn-g', 'imprentaProbar()', 'Probar conexión')
        + bt('btn-g', 'imprentaVer()', 'Ver la factura')
        + bt('btn-p', 'imprentaEnviar()', prod ? 'Emitir esta factura' : 'Enviar a pruebas')
        + (prod && auto
          ? '<button class="btn btn-p btn-sm" disabled title="La emisión automática está activa">Emitir pendientes en lote</button>'
          : bt('btn-p', 'imprentaLote()', prod ? 'Emitir pendientes en lote' : 'Enviar pendientes en lote (pruebas)', 'Las siguientes sin emitir, en orden de número; se detiene en la primera que falle'))
        + bt('btn-g', 'imprentaEnsayo()', 'Ensayo: totales por mes', 'Arma las pendientes numeradas sin enviarlas')
        + (prod ? bt('btn-g', 'imprentaEnsayo(true)', 'Revisar sin numerar', 'Valida las facturas sin correlativo del mes para emitir con fecha de hoy') : '')
        + bt('btn-g', 'imprentaEstado()', 'Consultar estado')
        + bt('btn-g', 'imprentaPdf()', 'PDF')
        + (prod ? '' : bt('btn-g', 'imprentaAnular()', 'Anular')
          + bt('btn-g', 'imprentaProbarProduccion()', 'Probar PRODUCCIÓN (solo consulta)', 'Solo se autentica y consulta la numeración cargada. No emite nada.')) + '</div></div>' + (prod ? '<label style="display:block;font-size:12px;margin-top:8px"><input type="checkbox" id="imp-lote-hoy"'
        + (_imp.loteHoy ? ' checked' : '') + ' onchange="_imp.loteHoy=this.checked"> Usar la fecha de hoy en todas las facturas del lote manual</label>' : '')))
    + '<div id="imp-salida" style="margin-top:8px;font-size:11.5px;line-height:1.5">' + (_imp.salida || '') + '</div>'
    + _impEstadoHtml() + '</div></div>';
}
// 4-dic-2026 (Adam): el cuadro se puede minimizar para llegar rápido a la tabla de abajo. Queda recordado en este navegador
function _impMin(){ try{ return localStorage.getItem('pg_imp_min') === '1'; }catch(e){ return false; } }
function imprentaMinimizar(){
  var min = !_impMin();
  try{ localStorage.setItem('pg_imp_min', min ? '1' : '0'); }catch(e){}
  var c = document.getElementById('imp-cuerpo'), a = document.getElementById('imp-min');
  if(c) c.style.display = min ? 'none' : '';
  if(a) a.textContent = (min ? '▸' : '▾') + ' Imprenta digital · The Factory HKA';
}
// Estado en la imprenta de las facturas del mes que se está viendo: cuáles ya tienen número de control, cuáles
// faltan y cuáles cambiaron después de emitidas (esas llevan nota de crédito). Solo cuenta lo emitido en PRODUCCIÓN.
function _impEstadoHtml(){
  var E = _imp.emitidas; if(!E) return '';
  var prod = _impProd(), amb = prod ? 'producción' : 'pruebas, sin valor fiscal';
  var docs = (_imp.docs || []).filter(function(d){ return d && !d.sinNumero && parseInt(d.numero, 10) > 0; });
  var total = Object.keys(E).length, porNro = {}; docs.forEach(function(d){ porNro[parseInt(d.numero, 10)] = d; });
  var fact = docs.filter(function(d){ return imprentaUsdFiscal(d) > 0.004 || E[parseInt(d.numero, 10)]; });
  // Las emitidas de este mes cuyo cobro ya no está en el 03 (se eliminó): siguen existiendo en la imprenta
  var per = _imp.periodo || (_imp.docs && _imp.docs[0] && String(_imp.docs[0].fecha || '').slice(0, 7)) || '';
  Object.keys(E).forEach(function(n){ var r = E[n]; if(!porNro[n] && per && String(r.fc || r.fe || '').slice(0, 7) === per) fact.push({ numero: _qbNroTxt(n), cliente: r.cli || '', lineas: [], _sinCobro: true }); });
  fact.sort(function(a, b){ return parseInt(a.numero, 10) - parseInt(b.numero, 10); });
  var em = fact.filter(function(d){ return E[parseInt(d.numero, 10)]; }), nc = em.filter(function(d){ return imprentaRequiereNC(E[parseInt(d.numero, 10)], d._sinCobro ? null : d); });
  var td = 'padding:4px 7px;border:1px solid var(--rim2);font-size:11px;white-space:nowrap';
  var filas = fact.map(function(d){
    var n = parseInt(d.numero, 10), r = E[n], pide = imprentaRequiereNC(r, d._sinCobro ? null : d);
    var estado = !r ? '<span class="bdg b-a">Sin emitir</span>'
      : r.nc ? '<span class="bdg b-b">Sin efecto: nota de crédito ' + _impEsc(_qbNroTxt(r.nc.n)) + ' (control ' + _impEsc(r.nc.c || '') + ')</span>'
      : pide ? '<span class="bdg b-r">Cambió: requiere nota de crédito (emitida por ' + _imp2(r.usd) + ' USD)</span>' : '<span class="bdg b-g">Emitida</span>';
    var accion = (r && !r.nc) ? '<button class="btn btn-g btn-sm" style="padding:2px 8px;font-size:10.5px" onclick="imprentaNCEmitir(' + n + ')">Nota de crédito</button>' : '';
    var usd = r && r.automatico === true ? _imp2(r.usd) : d._sinCobro ? '—' : _imp2(imprentaUsdFiscal(d));
    return '<tr><td style="' + td + '">' + _impEsc(d.numero) + '</td><td style="' + td + '">' + _impEsc(d.cliente || '') + '</td><td style="' + td + ';text-align:right">' + usd + '</td>'
      + '<td style="' + td + '">' + (r ? _impEsc(r.c || '') : '') + '</td><td style="' + td + '">' + (r ? _impDMY(r.fe) : '') + '</td><td style="' + td + ';text-align:right">' + (r ? _imp2(r.bs) : '') + '</td>'
      + '<td style="' + td + '">' + estado + '</td><td style="' + td + '">' + accion + '</td></tr>';
  }).join('');
  var th = 'padding:5px 7px;border:1px solid var(--rim);font-size:9.5px;font-weight:800;background:var(--bg);color:var(--ink2);white-space:nowrap;text-align:left';
  var N = _imp.ncs || {}, ncNros = Object.keys(N).map(function(x){ return parseInt(x, 10); }).sort(function(a, b){ return b - a; });
  var filasNC = ncNros.map(function(k){
    var x = N[k];
    return '<tr><td style="' + td + '">' + _impEsc(_qbNroTxt(k)) + '</td><td style="' + td + '">' + _impEsc(_qbNroTxt(x.factura)) + '</td><td style="' + td + '">' + _impEsc(x.cred || '') + '</td><td style="' + td + '">' + _impEsc(x.cli || '') + '</td><td style="' + td + '">' + _impEsc(x.c || '') + '</td><td style="' + td + '">' + _impDMY(x.fe) + '</td><td style="' + td + ';text-align:right">' + _imp2(x.bs) + '</td>'
      + '<td style="' + td + ';white-space:normal;max-width:260px">' + _impEsc(x.motivo || '') + '</td><td style="' + td + '">' + _impEsc(x.por || '') + '</td><td style="' + td + '"><a href="javascript:void(0)" onclick="imprentaPdf(\'' + _qbNroTxt(k) + '\',\'02\')">PDF</a></td></tr>';
  }).join('');
  return '<details style="margin-top:8px"' + (nc.length ? ' open' : '') + '><summary style="cursor:pointer;font-size:11.5px;font-weight:700">Estado en la imprenta (' + amb + ') · este mes: ' + em.length + ' de ' + fact.length + ' emitidas'
    + (nc.length ? ' · <span style="color:var(--red)">' + nc.length + ' requieren nota de crédito</span>' : '') + ' · en total ' + total + ' emitidas</summary>'
    + '<div style="overflow:auto;max-height:340px;margin-top:6px"><table style="border-collapse:collapse;width:100%"><thead><tr>'
    + ['N° factura', 'Cliente', 'USD (intereses + Protect + IVA)', 'N° de control', 'Fecha de emisión', 'Bs emitidos', 'Estado', ''].map(function(h){ return '<th style="' + th + '">' + h + '</th>'; }).join('')
    + '</tr></thead><tbody>' + (filas || '<tr><td colspan="8" style="' + td + ';color:var(--ink3)">No hay facturas numeradas en este mes.</td></tr>') + '</tbody></table></div></details>'
    + '<details style="margin-top:6px"' + (ncNros.length ? ' open' : '') + '><summary style="cursor:pointer;font-size:11.5px;font-weight:700">Notas de crédito emitidas (' + amb + '): ' + ncNros.length + '</summary>'
    + '<div style="overflow:auto;max-height:300px;margin-top:6px"><table style="border-collapse:collapse;width:100%"><thead><tr>'
    + ['N° nota', 'Factura', 'Contrato', 'Cliente', 'N° de control', 'Fecha', 'Bs', 'Motivo', 'Quién', ''].map(function(h){ return '<th style="' + th + '">' + h + '</th>'; }).join('')
    + '</tr></thead><tbody>' + (filasNC || '<tr><td colspan="10" style="' + td + ';color:var(--ink3)">Todavía no se ha emitido ninguna. Se emiten desde el botón «Nota de crédito» de la factura, en la tabla de arriba.</td></tr>') + '</tbody></table></div></details>';
}
// La nota de crédito de verdad (el contador, 4-dic-2026: "es una factura total"): deja sin efecto la factura completa,
// repitiendo el documento tal como se emitió. Lleva su propia numeración correlativa. Después de la nota, el cobro se
// puede eliminar o corregir, y lo que se registre de nuevo recibe otra factura con el número siguiente.
function imprentaNCEmitir(numero){
  if(!imprentaActiva() || _imp.lote) return;
  var n = parseInt(numero, 10), reg = (_imp.emitidas || {})[n], prod = _impProd(), nro = _qbNroTxt(n);
  if(!reg){ toast('Esa factura no está emitida', 'error'); return; }
  if(reg.nc){ toast('Esa factura ya tiene la nota de crédito ' + _qbNroTxt(reg.nc.n), 'error'); return; }
  var motivo = _impTxt(prompt('NOTA DE CRÉDITO' + (prod ? ' · PRODUCCIÓN (documento fiscal real)' : ' · pruebas') + '\n\nDeja sin efecto la factura ' + nro + ' completa (Bs ' + _imp2(reg.bs) + ', control ' + (reg.c || '') + ').\n\nMotivo (queda escrito en la nota):', ''), 255);
  if(!motivo) return;
  var ks = Object.keys(_imp.ncs || {}).map(function(x){ return parseInt(x, 10) || 0; }), sig = (ks.length ? Math.max.apply(null, ks) : 0) + 1, ncTxt = _qbNroTxt(sig);
  if(!confirm((prod ? 'DOCUMENTO REAL\n\n' : '') + 'Se emite la nota de crédito ' + ncTxt + ' sobre la factura ' + nro + ' por Bs ' + _imp2(reg.bs) + '.\nMotivo: ' + motivo + '\n\nNo se puede borrar. ¿Emitir?')) return;
  _imp.lote = true; _impSalida('Emitiendo la nota de crédito ' + ncTxt + '…');
  _impDocEmitido(n).then(function(doc){
    if(!doc) throw new Error('No está guardado el documento de la factura ' + nro + ' tal como se emitió: no se puede armar la nota. Avísale a sistemas.');
    var nc = imprentaNotaCredito({ factura: doc, numero: ncTxt, motivo: motivo, fechaEmision: _tasasHoy() });
    return _impEmitir(nc, function(t){ _impSalida(_impEsc(t)); }).then(function(x){
      _impBitacora('imprenta_nota_credito', ncTxt, x, { factura: nro, motivo: motivo, bs: reg.bs });
      if(!_impEmitidaBien(x)){ _imp.lote = false; _impSalida('<b style="color:var(--red)">La nota de crédito NO se emitió.</b>' + _impRespuestaHtml(x)); return; }
      var e = doc.DocumentoElectronico || {}, contrato = ''; (e.InfoAdicional || []).forEach(function(i){ if(i && i.Campo === 'Contrato') contrato = i.Valor; });
      var dato = { n: sig, c: _impNumeroControl(x), fe: _tasasHoy(), motivo: motivo, en: new Date().toISOString(), por: (S.currentUser && (S.currentUser.email || S.currentUser.nombre)) || '' };
      var fila = {}; fila[String(sig)] = Object.assign({ factura: n, bs: reg.bs, cred: contrato, cli: (((e.Encabezado || {}).Comprador || {}).RazonSocial) || '' }, dato);
      _imp.ncs = _imp.ncs || {}; _imp.ncs[sig] = fila[String(sig)];
      return Promise.all([_impGuardarEmitida(n, { nc: dato }), db.collection('config').doc('imprenta-nc' + (_impSuf() ? '-demo' : '')).set({ f: fila }, { merge: true })])
        .catch(function(err){ toast('La nota se emitió pero no se pudo guardar en el sistema: ' + (err && err.message), 'error'); })
        .then(function(){ _imp.lote = false; _impRepintar(); _impSalida('<div><b style="color:var(--green)">Nota de crédito ' + _impEsc(ncTxt) + ' emitida</b> sobre la factura ' + _impEsc(nro) + ' · control ' + _impEsc(dato.c) + '. La factura quedó sin efecto: ahora el cobro se puede corregir o eliminar, y lo que se registre de nuevo recibe una factura con el número siguiente.</div>'); });
    });
  }).catch(function(err){ _imp.lote = false; _impSalida('<b style="color:var(--red)">' + _impEsc(err && err.message) + '</b>'); });
}
function imprentaAmbiente(aProd){
  if(!imprentaActiva()) return;
  if(aProd){
    var t = prompt('PASAR A PRODUCCIÓN\n\nDesde este momento cada factura que se envíe es una factura fiscal REAL ante el SENIAT: gasta un número de control y no se puede borrar.\n\nPara confirmar escribe la palabra PRODUCCION:', '');
    if(String(t || '').trim().toUpperCase() !== 'PRODUCCION'){ if(t != null) toast('No se cambió: había que escribir PRODUCCION', 'error'); return; }
  } else if(!confirm('¿Volver al ambiente de pruebas? Lo ya emitido en producción no cambia.')) return;
  var datos = { ambiente: aProd ? 'produccion' : 'demo', ambienteEn: new Date().toISOString(), ambientePor: (S.currentUser && (S.currentUser.email || S.currentUser.nombre)) || '' };
  db.collection('config').doc('imprenta').set(datos, { merge: true }).then(function(){
    _imp.cfg = Object.assign({}, _imp.cfg || {}, datos); _imp.salida = ''; _imp.emitidas = null;
    _impCargarEmitidas().catch(function(){}).then(_impRepintar);
    if(typeof logActividad === 'function') logActividad('imprenta_ambiente', 'imprenta', datos.ambiente, {});
    _impRepintar(); toast(aProd ? 'Imprenta en PRODUCCIÓN' : 'Imprenta en pruebas', 'success');
  }).catch(function(e){ toast('No se pudo cambiar: ' + (e && e.message), 'error'); });
}
// La serie con que la imprenta cargó la numeración. Lo acordado es serie vacía; en la cuenta de pruebas el rango
// quedó cargado con la serie "001" (visto el 1-dic-2026), así que se puede escribir para probar. Vacía = sin serie.
function _impSerie(){ if(_impProd()) return '';   // producción: sin serie (el contador, 1-dic-2026; así cargó la imprenta la numeración)
  var e = document.getElementById('imp-serie'); return _impTxt(e ? e.value : ((_imp.cfg || {}).serie || ''), 20); }
function _impSalida(html){ _imp.salida = html; var el = document.getElementById('imp-salida'); if(el) el.innerHTML = html; }
function _impPre(o){ return '<pre style="max-height:320px;overflow:auto;background:var(--bg);border:1px solid var(--rim2);border-radius:8px;padding:8px;font-size:10.5px;white-space:pre-wrap;word-break:break-word">' + _impEsc(typeof o === 'string' ? o : JSON.stringify(o, null, 1)) + '</pre>'; }
function imprentaGuardarCfg(soloCorreo){
  var datos = {};
  if(!soloCorreo){
    var u = _impTxt((document.getElementById('imp-url') || {}).value).replace(/\/+$/, '');
    if(!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/i.test(u)){ toast('Esa no parece una dirección de Cloudflare Workers (https://nombre.cuenta.workers.dev)', 'error'); return; }
    datos.workerUrl = u;
  } else { datos.correoRespaldo = _impTxt((document.getElementById('imp-correo') || {}).value).toLowerCase(); datos.serie = _impSerie(); }
  db.collection('config').doc('imprenta').set(datos, { merge: true }).then(function(){
    _imp.cfg = Object.assign({}, _imp.cfg || {}, datos); if(datos.workerUrl) _imp.url = datos.workerUrl;
    if(!soloCorreo) _impRepintar(); toast('Guardado', 'success');
  }).catch(function(e){ toast('No se pudo guardar: ' + (e && e.message), 'error'); });
}
// Le habla al servidor con la sesión del usuario: el servidor comprueba que sea un administrador antes de tocar la imprenta
function imprentaLlamar(accion, datos){
  if(!_imp.url) return Promise.reject(new Error('Falta la dirección del servidor'));
  var u = (typeof firebase !== 'undefined' && firebase.auth) ? firebase.auth().currentUser : null;
  if(!u) return Promise.reject(new Error('Sin sesión'));
  return u.getIdToken().then(function(tok){
    return fetch(_imp.url + '/imprenta', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok }, body: JSON.stringify({ accion: accion, ambiente: _impProd() ? 'produccion' : 'demo', datos: datos || {} }) });
  }).then(function(r){ return r.json().catch(function(){ return { ok: false, error: 'El servidor respondió HTTP ' + r.status }; }); });
}
function imprentaProbar(){
  _impSalida('Probando…');
  imprentaLlamar('probar').then(function(r){
    _impSalida(r && r.ok ? '<b style="color:var(--green)">Conexión correcta con la imprenta (' + _impEsc(r.ambiente || _impAmb()) + ').</b>' + _impPre(r.respuesta) : '<b style="color:var(--red)">No conectó:</b> ' + _impEsc((r && r.error) || 'sin respuesta') + (r && r.respuesta ? _impPre(r.respuesta) : ''));
  }).catch(function(e){ _impSalida('<b style="color:var(--red)">No se pudo llamar al servidor:</b> ' + _impEsc(e && e.message)); });
}
// Producción, solo consulta: comprueba que las claves reales sirven y muestra la numeración cargada. No emite nada.
function imprentaProbarProduccion(){
  _impSalida('Consultando producción (no se emite nada)…');
  imprentaLlamar('probarProduccion').then(function(r){
    _impSalida(r && r.ok ? '<b style="color:var(--green)">Conexión correcta con PRODUCCIÓN (solo consulta: no se emitió nada).</b>' + _impPre(r.respuesta) : '<b style="color:var(--red)">Producción no conectó:</b> ' + _impEsc((r && r.error) || 'sin respuesta'));
  }).catch(function(e){ _impSalida('<b style="color:var(--red)">No se pudo llamar al servidor:</b> ' + _impEsc(e && e.message)); });
}
// Busca el cobro por su número de factura o por su id y arma la factura con los datos que ya están en memoria
function _impArmar(q0, opciones){
  opciones = opciones || {};
  var q = _impTxt(q0 != null ? q0 : (document.getElementById('imp-nro') || {}).value); if(!q) return Promise.reject(new Error('Escribe el número de la factura o del cobro'));
  var nros = (typeof _qbNros !== 'undefined' && _qbNros) || {}, pago = null;
  var n = parseInt(q, 10);
  (S.pagos || []).some(function(p){ if(p && !p.eliminado && (String(p.id) === q || (n > 0 && /^\d+$/.test(q) && parseInt(nros[p.id], 10) === n))){ pago = p; return true; } return false; });
  if(!pago) return Promise.reject(new Error('No hay un cobro con ese número'));
  // Una factura por cuota (3-dic-2026): la factura es la del cobro que completa la cuota, y junta los abonos anteriores
  if(typeof qbCobroQueFactura === 'function'){
    var disp = qbCobroQueFactura({ creds: S.creds || [], pagos: S.pagos || [], facturas: S.facturas || [], nros: nros }, pago.id);
    if(disp === '') return Promise.reject(new Error('Ese cobro es un abono que todavía no completa su cuota: se factura junto con el cobro que la complete'));
    if(disp && String(disp) !== String(pago.id)) pago = (S.pagos || []).filter(function(p){ return p && String(p.id) === String(disp); })[0] || pago;
  }
  var periodo = String(pago.fecha || '').slice(0, 7);
  // IGTF: hoy no aplica (ver imprentaIgtf). Cuando haya fecha de designación: pago en dólares, el IGTF sale del total. Se le pasa a qbFacturas igual que cuando el cobro ya trae su factura
  // fiscal con IGTF: así el reparto (Cartera, Intereses, Protect) lo hace el mismo cálculo de siempre sobre lo que
  // queda, y aquí no se calcula nada por cuenta propia.
  var esBsPago = imprentaEsBs(pago, (typeof _cuentasBanc !== 'undefined' && _cuentasBanc) || []);
  var facs = (S.facturas || []).slice(), yaTrae = facs.some(function(f){ return f && !f.anulada && String(f.pagoId) === String(pago.id) && parseFloat(f.igtf) > 0; });
  var igtf = yaTrae ? 0 : imprentaIgtf(pago.monto, esBsPago, pago.fecha, (_imp.cfg || {}).igtfDesde || '');
  if(igtf > 0) facs.push({ pagoId: pago.id, igtf: igtf, numero: '' });
  // En un ensayo se arman cientos seguidas: el cálculo del mes se guarda mientras dure (solo sin IGTF, que es lo de hoy)
  var F = (_imp.memoF && !igtf && _imp.memoF[periodo]) || qbFacturas({ creds: S.creds || [], pagos: S.pagos || [], facturas: facs, periodo: periodo, nros: nros });
  if(_imp.memoF && !igtf) _imp.memoF[periodo] = F;
  var d = F.docs.concat(F.contado).find(function(x){ return String(x.pagoId) === String(pago.id); });
  if(!d) return Promise.reject(new Error('Ese cobro no sale en el 03 ni en el 04 (¿es una inicial o no está confirmado?)'));
  var cred = (S.creds || []).find(function(c){ return c && String(c.id) === String(d.cred); }) || {};
  var cli = _qbClienteDe(cred, _qbIndiceClientes(S.clientes || [])) || {};
  return _tasasCargar(String(pago.fecha).slice(0, 10)).then(function(mapa){
    var t = imprentaTasaCobro(pago, mapa, _tasasHoy(), esBsPago);
    if(!t) throw new Error('No hay tasa BCV para el ' + _impDMY(pago.fecha));
    // El correlativo simulado se usa solamente para validar el borrador sin efectos fiscales.
    var fichaFactura = opciones.borrador ? Object.assign({}, d, { numero:'0000000001', sinNumero:false }) : d;
    var r = imprentaDocumento({ d: fichaFactura, pago: pago, ficha: cli.ficha, nombreCredito: cred.cli, tasa: t.tasa, esBs: esBsPago,
      fechaEmision: opciones.fechaEmision || imprentaFechaEmision(String(pago.fecha).slice(0, 10), _tasasHoy()),
      correoRespaldo: (_imp.cfg || {}).correoRespaldo || IMPRENTA_CORREO_RESPALDO, serie: _impSerie() });
    r.tasaInfo = t; return r;
  });
}
function _impResumenHtml(r){
  var s = r.resumen;
  return '<div>Factura <b>' + _impEsc(s.numero) + '</b> · cobro del ' + _impDMY(s.fechaCobro) + ' · <b>' + _imp2(s.usd) + ' USD</b> × ' + s.tasa.toFixed(4) + ' = <b>Bs ' + _imp2(s.bs) + '</b> (exento ' + _imp2(s.exentoBs) + ' · gravado ' + _imp2(s.gravadoBs) + ' · IVA ' + _imp2(s.ivaBs) + (s.igtfBs ? ' · IGTF ' + _imp2(s.igtfBs) : '') + ') · pagó en ' + (s.esBs ? 'bolívares' : 'dólares') + '</div>'
    + (s.fechaEmision !== s.fechaCobro ? '<div style="color:var(--amber);font-weight:700">Se emite con fecha ' + _impDMY(s.fechaEmision) + ': es la primera que acepta la imprenta (' + IMPRENTA_DIAS_ATRAS + ' días hacia atrás).</div>' : '')
    + '<div style="color:var(--ink3)">Tasa: ' + _impEsc(r.tasaInfo.nota) + '</div>'
    + (r.avisos.length ? '<div style="color:var(--red);font-weight:700">' + r.avisos.map(_impEsc).join('<br>') + '</div>' : '');
}
function imprentaVer(){
  _impArmar().then(function(r){ _imp.ultimo = r; _impSalida(_impResumenHtml(r) + (r.documento ? _impPre(r.documento) : '')); })
    .catch(function(e){ _impSalida('<b style="color:var(--red)">' + _impEsc(e && e.message) + '</b>'); });
}
// Cada envío queda en la bitácora del sistema (logs): quién, qué factura, qué respondió la imprenta
function _impBitacora(accion, numero, r, extra){
  try {
    var x = (r && r.respuesta) || {}, res = x.resultado || {};
    if(typeof logActividad === 'function') logActividad(accion, 'imprenta', String(numero || ''), Object.assign({ ambiente: _impAmb(), http: (r && r.http) || null,
      codigo: x.codigo != null ? String(x.codigo) : '', mensaje: _impTxt(x.mensaje, 200), validaciones: (x.validaciones || []).slice(0, 10).map(function(v){ return _impTxt(typeof v === 'string' ? v : JSON.stringify(v), 200); }),
      numeroControl: _impTxt(res.numeroControl || x.numeroControl || ''), transaccionId: _impTxt(res.transaccionId || x.transaccionId || '') }, extra || {}));
  } catch(e){}
}
// La política de la imprenta: 204 y 500 se reintentan a los 30, 60 y 120 segundos; un 201 (duplicado) NUNCA.
var IMPRENTA_ESPERAS = [30, 60, 120];
function _impEmitir(doc, alAvisar, esperas){
  esperas = esperas || IMPRENTA_ESPERAS;
  var intento = function(n){
    return imprentaLlamar('emitir', { documento: doc }).then(function(x){
      var cod = String((x && x.respuesta && x.respuesta.codigo) || (x && x.http) || '');
      if((cod === '204' || cod === '500' || (x && x.http >= 500)) && n < esperas.length){
        if(alAvisar) alAvisar('La imprenta respondió ' + cod + '. Reintento ' + (n + 1) + ' de ' + esperas.length + ' en ' + esperas[n] + ' segundos…');
        return new Promise(function(ok){ setTimeout(ok, esperas[n] * 1000); }).then(function(){ return intento(n + 1); });
      }
      return x;
    });
  };
  return intento(0);
}
function _impRespuestaHtml(x){
  var cod = x && x.respuesta && x.respuesta.codigo, bien = String(cod) === '200';
  return '<div><b style="color:' + (bien ? 'var(--green)' : 'var(--red)') + '">Respuesta de la imprenta: ' + _impEsc(cod != null ? cod : ((x && x.error) || 'sin respuesta')) + (String(cod) === '201' ? ' (ya estaba emitida: no se reenvía; usa Consultar estado)' : '') + '</b></div>' + _impPre((x && x.respuesta) || x);
}
// El número de control que devolvió la imprenta (200 = emitida ahora; 201 = ya estaba emitida con ese número)
function _impNumeroControl(x){ var r = (x && x.respuesta) || {}, res = r.resultado || {}; return _impTxt(res.numeroControl || r.numeroControl || ''); }
function _impEmitidaBien(x){ var cod = String((x && x.respuesta && x.respuesta.codigo) || ''); return (cod === '200' || cod === '201') && !!_impNumeroControl(x); }
// En producción lo emitido queda guardado (número de control, fecha, montos): es lo que muestra la tabla de estado
function _impRegistrar(r, x){
  if(!_impEmitidaBien(x) || r.ensayo) return Promise.resolve();   // un número de ensayo (pruebas) no se anota
  var id = r.documento.DocumentoElectronico.Encabezado.IdentificacionDocumento;
  return _impGuardarEmitida(r.resumen.numero, { c: _impNumeroControl(x), fe: r.resumen.fechaEmision, bs: r.resumen.bs, usd: r.resumen.usd, tasa: r.resumen.tasa, ex: r.resumen.exentoBs, gr: r.resumen.gravadoBs, iva: r.resumen.ivaBs, fc: r.resumen.fechaCobro, cli: _impTxt((r.documento.DocumentoElectronico.Encabezado.Comprador || {}).RazonSocial, 80), pago: String(id.TransaccionId || ''),
    en: new Date().toISOString(), por: (S.currentUser && (S.currentUser.email || S.currentUser.nombre)) || '' }, r.documento)
    .catch(function(e){ toast('La factura ' + r.resumen.numero + ' se emitió pero no se pudo guardar su número de control: ' + (e && e.message), 'error'); });
}
function _impLog(r, x){ _impBitacora('imprenta_factura', r.resumen.numero, x, { pagoId: String(r.documento.DocumentoElectronico.Encabezado.IdentificacionDocumento.TransaccionId || ''), bs: r.resumen.bs, usd: r.resumen.usd, tasa: r.resumen.tasa, fechaEmision: r.resumen.fechaEmision }); }
function imprentaEnviar(){
  var prod = _impProd();
  if(prod && (_imp.modoEmision || {}).manual === false){ toast('La emisión automática está activa.', 'info'); return; }
  _impArmar().then(function(r){
    if(!r.documento) throw new Error(r.avisos.join(' · '));
    var sinNro = r.avisos.some(function(x){ return /correlativo/.test(x); });
    if(prod){
      if(sinNro) throw new Error('Este cobro todavía no tiene número de factura: en producción solo se emiten facturas numeradas.');
      var n = parseInt(r.resumen.numero, 10), E = _imp.emitidas || {};
      if(E[n]) throw new Error(E[n].nc ? 'La factura ' + r.resumen.numero + ' se emitió y quedó sin efecto con la nota de crédito ' + _qbNroTxt(E[n].nc.n) + ': ese número no se vuelve a usar. Elimina el cobro y regístralo de nuevo para que reciba una factura nueva.' : 'La factura ' + r.resumen.numero + ' ya se emitió (N° de control ' + (E[n].c || '') + '). Una factura emitida no se vuelve a enviar: si cambió, se corrige con nota de crédito.');
      if(n > 1 && !E[n - 1] && !confirm('La factura anterior (' + _qbNroTxt(n - 1) + ') todavía no se ha emitido. Lo normal es emitir en orden de número.\n\n¿Emitir la ' + r.resumen.numero + ' de todas formas?')) return;
      if(!confirm('FACTURA REAL\n\nSe emite la factura ' + r.resumen.numero + ' por Bs ' + _imp2(r.resumen.bs) + ' en PRODUCCIÓN, con fecha ' + _impDMY(r.resumen.fechaEmision) + '. Gasta un número de control y no se puede borrar.\n\n¿Emitir?')) return;
    } else {
      // Sin correlativo todavía: en PRUEBAS se puede mandar con un número de ensayo (no se guarda en ningún lado)
      if(sinNro){
        var ens = _impTxt(prompt('Este cobro todavía no tiene número de factura correlativo.\n\nPara la imprenta de PRUEBAS escribe un número de ensayo (solo dígitos). No se guarda en el sistema.', ''));
        if(!/^\d{1,10}$/.test(ens)) return;
        r.documento.DocumentoElectronico.Encabezado.IdentificacionDocumento.NumeroDocumento = ens; r.resumen.numero = ens; r.ensayo = true;
      }
      if(!confirm('Se envía la factura ' + r.resumen.numero + ' por Bs ' + _imp2(r.resumen.bs) + ' a la imprenta de PRUEBAS (sin valor fiscal).\n\n¿Enviar?')) return;
    }
    _imp.ultimo = r;
    _impSalida(_impResumenHtml(r) + 'Enviando…');
    return _impEmitir(r.documento, function(t){ _impSalida(_impResumenHtml(r) + _impEsc(t)); }).then(function(x){
      _impLog(r, x);
      return _impRegistrar(r, x).then(function(){ _impRepintar(); _impSalida(_impResumenHtml(r) + _impRespuestaHtml(x)); });
    });
  }).catch(function(e){ _impSalida('<b style="color:var(--red)">' + _impEsc(e && e.message) + '</b>'); });
}
// Los números de factura que faltan por emitir, en orden. En pruebas no hay registro: se parte del número escrito.
function imprentaPendientes(){
  var nros = (typeof _qbNros !== 'undefined' && _qbNros) || {}, E = _imp.emitidas || {}, visto = {}, a = [];
  Object.keys(nros).forEach(function(id){ var n = parseInt(nros[id], 10); if(n > 0 && !visto[n]){ visto[n] = 1; if(!E[n]) a.push(n); } });
  return a.sort(function(x, y){ return x - y; });
}
// Ensayo: arma TODAS las pendientes sin enviar nada y suma por mes lo que saldría, para compararlo con el Libro de
// Ventas ya declarado antes de emitir (el contador, 3-dic-2026). Muestra también las que el lote no dejaría pasar.
function imprentaEnsayo(sinNumerar){
  if(_imp.lote){ toast('Hay un lote en marcha', 'error'); return; }
  if(!_qbNros){ toast('Espera a que cargue el historial de numeración.', 'info'); return; }
  var periodo = _imp.periodo || _tasasHoy().slice(0,7);
  var pend = sinNumerar ? qbFacturasSinNumerar(_qbCtxNros()).filter(function(x){ return x.fecha.slice(0,7)===periodo; }) : imprentaPendientes();
  if(!pend.length){ toast(sinNumerar ? 'El mes no tiene facturas pendientes de numeración.' : 'No hay facturas numeradas pendientes', 'info'); return; }
  var fechaEmision = sinNumerar || (_impProd() && _imp.loteHoy) ? _tasasHoy() : '';
  var cobros = sinNumerar ? pend.reduce(function(total,x){ return total + x.cobros; },0) : 0;
  var detalle = sinNumerar
    ? pend.length + (pend.length===1 ? ' factura por numerar' : ' facturas por numerar') + ' · ' + cobros + (cobros===1 ? ' cobro.' : ' cobros.')
    : pend.length + ' números pendientes, de la ' + _qbNroTxt(pend[0]) + ' a la ' + _qbNroTxt(pend[pend.length - 1]) + '.';
  _imp.lote = true; _imp.memoF = {};
  var mes = {}, malas = [], solo = [], movidas = 0;
  var cobrosEmitidos = new Set(Object.values(_imp.emitidas || {}).map(function(f){ return f.pago; }).filter(Boolean));
  var fin = function(){
    _imp.lote = false; _imp.memoF = null;
    var td = 'padding:4px 7px;border:1px solid var(--rim2);font-size:11px;white-space:nowrap;text-align:right', ks = Object.keys(mes).sort();
    _impSalida('<div><b>Ensayo: no se reservó ni se envió nada.</b> ' + detalle
      + (fechaEmision ? ' Fecha de emisión del ensayo: ' + _impDMY(fechaEmision) + '.' : ' Totales por mes de emisión.') + '</div>'
      + '<table style="border-collapse:collapse;margin:6px 0"><tr>' + ['Mes de emisión', 'Facturas', 'Exento Bs', 'Base gravada Bs', 'IVA Bs', 'Total Bs', 'Total USD'].map(function(h){ return '<th style="' + td + ';font-weight:800;background:var(--bg)">' + h + '</th>'; }).join('') + '</tr>'
      + ks.map(function(k){ var m = mes[k]; return '<tr><td style="' + td + '">' + k.slice(5) + '/' + k.slice(0, 4) + '</td><td style="' + td + '">' + m.n + '</td><td style="' + td + '">' + _imp2(m.ex) + '</td><td style="' + td + '">' + _imp2(m.gr) + '</td><td style="' + td + '">' + _imp2(m.iva) + '</td><td style="' + td + '">' + _imp2(m.bs) + '</td><td style="' + td + '">' + _imp2(m.usd) + '</td></tr>'; }).join('') + '</table>'
      + (movidas && !fechaEmision ? '<div style="color:var(--amber);font-weight:700">' + movidas + ' facturas son de cobros anteriores al ' + _impDMY(imprentaPrimeraFecha(_tasasHoy())) + ': la imprenta no acepta esa fecha y saldrían con fecha ' + _impDMY(imprentaPrimeraFecha(_tasasHoy())) + '. Cada día que pasa esa fecha se corre un día.</div>' : '')
      + (solo.length ? '<div>Solo capital, sin factura fiscal (' + solo.length + '): ' + _impEsc(solo.slice(0, 40).join(', ')) + (solo.length > 40 ? '…' : '') + '</div>' : '')
      + (malas.length ? '<div style="color:var(--red);font-weight:700">El lote se detendría en estas (' + malas.length + '):</div>' + _impPre(malas.slice(0, 200).join('\n')) : '<div style="color:var(--green);font-weight:700">Ninguna tiene avisos: el lote no se detendría por datos.</div>'));
  };
  var paso = function(i){
    if(i >= pend.length){ fin(); return; }
    if(i % 25 === 0) _impSalida('Armando ' + (i + 1) + ' de ' + pend.length + ' (no se envía nada)…');
    var nro = sinNumerar ? pend[i].cred + ' · ' + _impDMY(pend[i].fecha) : _qbNroTxt(pend[i]);
    var ref = sinNumerar ? pend[i].id : String(pend[i]);
    if(sinNumerar && pend[i].ids.some(function(id){ return cobrosEmitidos.has(_impId(id)); })){
      malas.push(nro + ': uno de sus cobros ya aparece en el registro de facturas emitidas.');
    }
    return _impArmar(ref, { fechaEmision:fechaEmision, borrador:sinNumerar }).then(function(r){
      if(!r.documento){ if(r.avisos.some(function(x){ return /solo amortización/.test(x); })) solo.push(nro); else malas.push(nro + ': ' + r.avisos.join(' · ')); return; }
      if(r.avisos.length) malas.push(nro + ': ' + r.avisos.join(' · '));
      var s = r.resumen, k = String(s.fechaEmision).slice(0, 7), m = mes[k] || (mes[k] = { n: 0, ex: 0, gr: 0, iva: 0, bs: 0, usd: 0 });
      m.n++; m.ex = _impR2(m.ex + s.exentoBs); m.gr = _impR2(m.gr + s.gravadoBs); m.iva = _impR2(m.iva + s.ivaBs); m.bs = _impR2(m.bs + s.bs); m.usd = _impR2(m.usd + s.usd);
      if(s.fechaEmision !== s.fechaCobro) movidas++;
    }).catch(function(e){ malas.push(nro + ': ' + ((e && e.message) || e)); }).then(function(){ return paso(i + 1); });
  };
  return paso(0);
}
// Lote: una por una y en orden de número; se detiene en la primera que la imprenta no acepte, para no dejar saltos
function imprentaLote(){
  if(_imp.lote){ toast('Ya hay un lote en marcha', 'error'); return; }
  if(_impProd() && (_imp.modoEmision || {}).manual === false){ toast('La emisión automática está activa.', 'info'); return; }
  var prod = _impProd(), pend = imprentaPendientes();
  var fechaEmision = prod && _imp.loteHoy ? _tasasHoy() : '';
  if(!prod){ var desde = parseInt(_impTxt((document.getElementById('imp-nro') || {}).value), 10) || 0; pend = pend.filter(function(n){ return n >= desde; }); }
  if(!pend.length){ toast('No hay facturas numeradas pendientes por emitir', 'success'); return; }
  var t = prompt((prod ? 'EMITIR EN LOTE · PRODUCCIÓN (facturas reales)' : 'Enviar en lote a PRUEBAS') + '\n\nFaltan ' + pend.length + ' facturas por emitir, desde la ' + _qbNroTxt(pend[0]) + '.\n¿Cuántas se emiten ahora, en orden? (máximo 200)', String(Math.min(20, pend.length)));
  var k = parseInt(t, 10); if(!(k > 0)) return; k = Math.min(k, 200, pend.length);
  if(prod && !confirm('Se emiten ' + k + ' facturas REALES en PRODUCCIÓN, de la ' + _qbNroTxt(pend[0]) + ' a la ' + _qbNroTxt(pend[k - 1]) + (fechaEmision ? ', con fecha de emisión ' + _impDMY(fechaEmision) + ' en todo el lote' : '') + '. Cada una gasta un número de control y no se puede borrar.\n\n¿Emitir?')) return;
  var cola = pend.slice(0, k), hechas = [], saltadas = [];
  _imp.lote = true;
  var fin = function(msg, mal){
    _imp.lote = false; _impRepintar();
    _impSalida('<b style="color:' + (mal ? 'var(--red)' : 'var(--green)') + '">' + _impEsc(msg) + '</b><div>Emitidas en este lote: ' + hechas.length + (hechas.length ? ' (' + _impEsc(hechas[0]) + ' a ' + _impEsc(hechas[hechas.length - 1]) + ')' : '')
      + (saltadas.length ? ' · solo capital, sin factura fiscal: ' + _impEsc(saltadas.join(', ')) : '') + '</div>');
  };
  var paso = function(i){
    if(i >= cola.length){ fin('Lote terminado.'); return; }
    if(fechaEmision && fechaEmision !== _tasasHoy()){ fin('Cambió el día de emisión. Revisa las pendientes antes de continuar.', true); return; }
    var nro = _qbNroTxt(cola[i]);
    _impSalida('Emitiendo ' + _impEsc(nro) + ' (' + (i + 1) + ' de ' + cola.length + ')…');
    _impArmar(String(cola[i]), { fechaEmision:fechaEmision }).then(function(r){
      if(!r.documento){
        // Un número cuyo cobro quedó solo en capital no lleva factura fiscal: se anota y se sigue
        if(r.avisos.some(function(x){ return /solo amortización/.test(x); })){ saltadas.push(nro); return paso(i + 1); }
        throw new Error(r.avisos.join(' · '));
      }
      if(r.avisos.length) throw new Error(r.avisos.join(' · '));   // en lote, cualquier aviso detiene: se revisa esa factura a mano
      return _impEmitir(r.documento, function(m){ _impSalida(_impEsc(nro + ': ' + m)); }).then(function(x){
        _impLog(r, x);
        if(!_impEmitidaBien(x)){ fin('El lote se detuvo en la ' + nro + ': la imprenta respondió ' + (((x && x.respuesta) || {}).codigo || (x && x.error) || 'sin respuesta') + ' · ' + _impTxt(((x && x.respuesta) || {}).mensaje, 200) + ' ' + _impTxt(JSON.stringify(((x && x.respuesta) || {}).validaciones || ''), 400), true); return; }
        return _impRegistrar(r, x).then(function(){ hechas.push(nro); return paso(i + 1); });
      });
    }).catch(function(e){ fin('El lote se detuvo en la ' + nro + ': ' + ((e && e.message) || e), true); });
  };
  paso(0);
}
// El número tal como se le mandó a la imprenta: el correlativo con sus ceros, o lo que se escribió
function _impNumeroEscrito(){
  var q = _impTxt((document.getElementById('imp-nro') || {}).value); if(!q) return '';
  if(/^\d+$/.test(q) && typeof _qbNroTxt === 'function') return _qbNroTxt(q);
  var nros = (typeof _qbNros !== 'undefined' && _qbNros) || {};
  return (nros[q] && typeof _qbNroTxt === 'function') ? _qbNroTxt(nros[q]) : q;
}
function imprentaEstado(){
  var q = _impNumeroEscrito(); if(!q){ toast('Escribe el número de la factura', 'error'); return; }
  _impSalida('Consultando…');
  imprentaLlamar('estado', { numeroDocumento: q, serie: _impSerie() }).then(function(x){ _impSalida(_impPre((x && x.respuesta) || x)); })
    .catch(function(e){ _impSalida('<b style="color:var(--red)">' + _impEsc(e && e.message) + '</b>'); });
}
// Busca el PDF dentro de la respuesta (viene en Base64) y lo abre en otra pestaña
function _impBase64Pdf(o, nivel){
  if(typeof o === 'string') return (o.length > 200 && /^JVBER/.test(o)) ? o : '';
  if(!o || typeof o !== 'object' || (nivel || 0) > 4) return '';
  var ks = Object.keys(o); for(var i = 0; i < ks.length; i++){ var r = _impBase64Pdf(o[ks[i]], (nivel || 0) + 1); if(r) return r; }
  return '';
}
function imprentaPdf(nroFijo, tipo){
  var q = nroFijo || _impNumeroEscrito(); if(!q){ toast('Escribe el número de la factura', 'error'); return; }
  _impSalida('Buscando el PDF…');
  imprentaLlamar('pdf', { numeroDocumento: q, serie: _impSerie(), tipoDocumento: tipo === '02' ? '02' : '01' }).then(function(x){
    var b64 = _impBase64Pdf(x && x.respuesta);
    if(!b64){ _impSalida('<b style="color:var(--red)">La imprenta no devolvió el PDF.</b>' + _impPre((x && x.respuesta) || x)); return; }
    var bin = atob(b64), bytes = new Uint8Array(bin.length); for(var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    // El archivo se guarda como CONTRATO-FECHA-NOMBRE-FACTURA (el contador, 4-dic-2026: cobranza busca por contrato)
    (tipo === '02' ? Promise.resolve('NOTA-DE-CREDITO-' + q + '.pdf') : _impArmar(q).then(function(r){ return imprentaNombrePdf(r, q); }).catch(function(){ return 'FACTURA-' + q + '.pdf'; })).then(function(nombre){
      _impSalida('<a href="' + url + '" download="' + _impEsc(nombre) + '" style="font-weight:800">⬇ Descargar ' + _impEsc(nombre) + '</a> · <a href="' + url + '" target="_blank" rel="noopener">abrir en otra pestaña</a> (' + (_impProd() ? 'producción' : 'ambiente de pruebas') + ')');
    });
  }).catch(function(e){ _impSalida('<b style="color:var(--red)">' + _impEsc(e && e.message) + '</b>'); });
}
// CONTRATO-FECHA-NOMBRE-FACTURA.pdf, sin caracteres que un nombre de archivo no acepta
function imprentaNombrePdf(r, numero){
  var e = ((r && r.documento && r.documento.DocumentoElectronico) || {}), info = e.InfoAdicional || [], contrato = '';
  info.forEach(function(x){ if(x && x.Campo === 'Contrato') contrato = x.Valor; });
  var nombre = (((e.Encabezado || {}).Comprador || {}).RazonSocial) || '', fecha = (r && r.resumen && r.resumen.fechaCobro) || '';
  var limpio = function(t){ return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase(); };
  return [String(contrato || '').replace(/[^A-Za-z0-9-]/g, ''), fecha, limpio(nombre).slice(0, 60), String(numero || (r && r.resumen && r.resumen.numero) || '')].filter(Boolean).join('-') + '.pdf';
}
function imprentaNC(){
  if(_impProd()){ toast('En producción la nota de crédito se emite desde el botón de la factura, en «Estado en la imprenta»', 'error'); return; }
  _impArmar().then(function(r){
    if(!r.documento) throw new Error(r.avisos.join(' · '));
    var idF = r.documento.DocumentoElectronico.Encabezado.IdentificacionDocumento;
    if(r.avisos.some(function(x){ return /correlativo/.test(x); })){
      var ens = _impTxt(prompt('¿Con qué número de ensayo se envió la factura a PRUEBAS?', '')); if(!/^\d{1,10}$/.test(ens)) return; idF.NumeroDocumento = ens;
    }
    var nro = _impTxt(prompt('Nota de crédito de PRUEBA sobre la factura ' + idF.NumeroDocumento + '.\n\nNúmero de la nota de crédito (solo dígitos):', '')); if(!/^\d{1,10}$/.test(nro)) return;
    var motivo = _impTxt(prompt('Motivo de la nota de crédito:', 'ANULACION DE FACTURA')); if(!motivo) return;
    var nc = imprentaNotaCredito({ factura: r.documento, numero: nro, motivo: motivo, fechaEmision: _tasasHoy() });
    _impSalida('Enviando la nota de crédito…');
    return _impEmitir(nc, function(t){ _impSalida(_impEsc(t)); }).then(function(x){
      _impBitacora('imprenta_nota_credito', nro, x, { factura: idF.NumeroDocumento, motivo: motivo });
      _impSalida('<div>Nota de crédito <b>' + _impEsc(nro) + '</b> sobre la factura <b>' + _impEsc(idF.NumeroDocumento) + '</b> por Bs ' + _impEsc(nc.DocumentoElectronico.Encabezado.Totales.TotalAPagar) + '</div>' + _impRespuestaHtml(x));
    });
  }).catch(function(e){ _impSalida('<b style="color:var(--red)">' + _impEsc(e && e.message) + '</b>'); });
}
function imprentaAnular(){
  if(_impProd()){ toast('En producción una factura no se anula: se corrige con nota de crédito', 'error'); return; }
  var q = _impNumeroEscrito(); if(!q){ toast('Escribe el número de la factura', 'error'); return; }
  var motivo = _impTxt(prompt('Anular en PRUEBAS la factura ' + q + '.\n\nMotivo:', 'PRUEBA DE ANULACION')); if(!motivo) return;
  _impSalida('Anulando…');
  imprentaLlamar('anular', { numeroDocumento: q, serie: _impSerie(), motivoAnulacion: motivo, fechaAnulacion: _impDMY(_tasasHoy()), horaAnulacion: imprentaHora() }).then(function(x){
    _impBitacora('imprenta_anulacion', q, x, { motivo: motivo });
    _impSalida(_impRespuestaHtml(x));
  }).catch(function(e){ _impSalida('<b style="color:var(--red)">' + _impEsc(e && e.message) + '</b>'); });
}

if(typeof module !== 'undefined' && module.exports) module.exports = { imprentaDocumento: imprentaDocumento, imprentaRevisar: imprentaRevisar, imprentaLetras: imprentaLetras,
  imprentaTasaCobro: imprentaTasaCobro, imprentaEsBs: imprentaEsBs, imprentaComprador: imprentaComprador, imprentaHora: imprentaHora, imprentaIgtf: imprentaIgtf,
  imprentaPrimeraFecha: imprentaPrimeraFecha, imprentaFechaEmision: imprentaFechaEmision, imprentaNotaCredito: imprentaNotaCredito, _impBase64Pdf: _impBase64Pdf, imprentaUsdFiscal: imprentaUsdFiscal, imprentaNombrePdf: imprentaNombrePdf, imprentaRequiereNC: imprentaRequiereNC, _impBloque: _impBloque, _impBloqueDoc: _impBloqueDoc };
