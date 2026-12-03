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

// ══════════════ Pantalla: Reportes → Exportar a QuickBooks (vistas 03 y 04), solo administradores de PAGASI 26 ══════════════
var _imp = { url: null, cfg: null, cargando: false, salida: '', ultimo: null };
function imprentaActiva(){ try { var m = typeof _marcaEmpresa === 'function' ? _marcaEmpresa() : null; return !!(m && m.marca === '26') && typeof isAdminUser === 'function' && isAdminUser(); } catch(e){ return false; } }
function _impEsc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function _impCargarCfg(){
  if(_imp.cfg || _imp.cargando || typeof db === 'undefined' || !db) return;
  _imp.cargando = true;
  db.collection('config').doc('imprenta').get().then(function(r){
    var a = (r && r.exists) ? r.data() : {};
    _imp.cfg = a || {}; _imp.url = String(a.workerUrl || IMPRENTA_SERVIDOR).trim().replace(/\/+$/, '');
  }).catch(function(e){ _imp.cfg = {}; _imp.url = IMPRENTA_SERVIDOR; console.warn('[Imprenta] No se pudo leer la configuración:', e && e.message); })
    .then(function(){ _imp.cargando = false; _impRepintar(); });
}
function _impRepintar(){ var el = document.getElementById('imp-caja'); if(el) el.outerHTML = imprentaCajaHtml(); }
function imprentaCajaHtml(){
  if(!imprentaActiva()) return '';
  _impCargarCfg();
  var c = _imp.cfg || {}, listo = !!_imp.url;
  return '<div id="imp-caja" data-noi18n style="margin:0 0 12px;padding:11px 13px;border:1px solid var(--rim);border-radius:10px;background:var(--gs)">'
    + '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><b style="font-size:12.5px">Imprenta digital · The Factory HKA</b><span class="bdg b-a">Ambiente de pruebas (' + IMPRENTA_AMBIENTE + ') · sin valor fiscal</span></div>'
    + '<div style="font-size:11px;color:var(--ink3);margin:4px 0 8px;line-height:1.45">Envía la factura de un cobro a la imprenta de pruebas, con los mismos montos del archivo 03/04. En bolívares, a la tasa del día del pago. Nada de esto llega al SENIAT.</div>'
    + (!_imp.cfg ? '<div style="font-size:11.5px;color:var(--ink3)">Cargando…</div>' : (!listo
      ? '<div class="fgr" style="gap:8px;align-items:end"><div class="fg" style="flex:1;min-width:240px"><label>Dirección del servidor (Worker de Cloudflare de PAGASI 26)</label><input class="fi" id="imp-url" placeholder="https://pagasi26-bot.….workers.dev"></div><button class="btn btn-p btn-sm" onclick="imprentaGuardarCfg()">Guardar</button></div>'
      : '<div class="fgr" style="gap:8px;align-items:end;flex-wrap:wrap">'
        + '<div class="fg" style="min-width:170px"><label>N° de factura o del cobro</label><input class="fi" id="imp-nro" placeholder="0000000001"></div>'
        + '<div class="fg" style="min-width:210px"><label>Correo para clientes sin correo</label><input class="fi" id="imp-correo" value="' + _impEsc(c.correoRespaldo || '') + '" placeholder="cobranza@…" onchange="imprentaGuardarCfg(true)"></div>'
        + '<div class="fg" style="min-width:90px;max-width:120px"><label>Serie</label><input class="fi" id="imp-serie" value="' + _impEsc(c.serie || '') + '" placeholder="(vacía)" onchange="imprentaGuardarCfg(true)"></div>'
        + '<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn btn-g btn-sm" onclick="imprentaProbar()">Probar conexión</button>'
        + '<button class="btn btn-g btn-sm" onclick="imprentaVer()">Ver la factura</button>'
        + '<button class="btn btn-p btn-sm" onclick="imprentaEnviar()">Enviar a pruebas</button>'
        + '<button class="btn btn-g btn-sm" onclick="imprentaEstado()">Consultar estado</button>'
        + '<button class="btn btn-g btn-sm" onclick="imprentaPdf()">PDF</button>'
        + '<button class="btn btn-g btn-sm" onclick="imprentaNC()">Nota de crédito</button>'
        + '<button class="btn btn-g btn-sm" onclick="imprentaAnular()">Anular</button>'
        + '<button class="btn btn-g btn-sm" onclick="imprentaProbarProduccion()" title="Solo se autentica y consulta la numeración cargada. No emite nada.">Probar PRODUCCIÓN (solo consulta)</button></div></div>'))
    + '<div id="imp-salida" style="margin-top:8px;font-size:11.5px;line-height:1.5">' + (_imp.salida || '') + '</div></div>';
}
// La serie con que la imprenta cargó la numeración. Lo acordado es serie vacía; en la cuenta de pruebas el rango
// quedó cargado con la serie "001" (visto el 1-dic-2026), así que se puede escribir para probar. Vacía = sin serie.
function _impSerie(){ var e = document.getElementById('imp-serie'); return _impTxt(e ? e.value : ((_imp.cfg || {}).serie || ''), 20); }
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
    return fetch(_imp.url + '/imprenta', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok }, body: JSON.stringify({ accion: accion, datos: datos || {} }) });
  }).then(function(r){ return r.json().catch(function(){ return { ok: false, error: 'El servidor respondió HTTP ' + r.status }; }); });
}
function imprentaProbar(){
  _impSalida('Probando…');
  imprentaLlamar('probar').then(function(r){
    _impSalida(r && r.ok ? '<b style="color:var(--green)">Conexión correcta con la imprenta de pruebas.</b>' + _impPre(r.respuesta) : '<b style="color:var(--red)">No conectó:</b> ' + _impEsc((r && r.error) || 'sin respuesta') + (r && r.respuesta ? _impPre(r.respuesta) : ''));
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
function _impArmar(){
  var q = _impTxt((document.getElementById('imp-nro') || {}).value); if(!q) return Promise.reject(new Error('Escribe el número de la factura o del cobro'));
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
  var F = qbFacturas({ creds: S.creds || [], pagos: S.pagos || [], facturas: facs, periodo: periodo, nros: nros });
  var d = F.docs.concat(F.contado).find(function(x){ return String(x.pagoId) === String(pago.id); });
  if(!d) return Promise.reject(new Error('Ese cobro no sale en el 03 ni en el 04 (¿es una inicial o no está confirmado?)'));
  var cred = (S.creds || []).find(function(c){ return c && String(c.id) === String(d.cred); }) || {};
  var cli = _qbClienteDe(cred, _qbIndiceClientes(S.clientes || [])) || {};
  return _tasasCargar(String(pago.fecha).slice(0, 10)).then(function(mapa){
    var t = imprentaTasaCobro(pago, mapa, _tasasHoy(), esBsPago);
    if(!t) throw new Error('No hay tasa BCV para el ' + _impDMY(pago.fecha));
    var r = imprentaDocumento({ d: d, pago: pago, ficha: cli.ficha, nombreCredito: cred.cli, tasa: t.tasa, esBs: esBsPago,
      fechaEmision: imprentaFechaEmision(String(pago.fecha).slice(0, 10), _tasasHoy()),   // la del cobro, o la primera que acepta la imprenta
      correoRespaldo: (_imp.cfg || {}).correoRespaldo, serie: _impSerie() });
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
    if(typeof logActividad === 'function') logActividad(accion, 'imprenta', String(numero || ''), Object.assign({ ambiente: IMPRENTA_AMBIENTE, http: (r && r.http) || null,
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
function imprentaEnviar(){
  _impArmar().then(function(r){
    if(!r.documento) throw new Error(r.avisos.join(' · '));
    // Sin correlativo todavía: en PRUEBAS se puede mandar con un número de ensayo (no se guarda en ningún lado)
    if(r.avisos.some(function(x){ return /correlativo/.test(x); })){
      var ens = _impTxt(prompt('Este cobro todavía no tiene número de factura correlativo.\n\nPara la imprenta de PRUEBAS escribe un número de ensayo (solo dígitos). No se guarda en el sistema.', ''));
      if(!/^\d{1,10}$/.test(ens)) return;
      r.documento.DocumentoElectronico.Encabezado.IdentificacionDocumento.NumeroDocumento = ens; r.resumen.numero = ens;
    }
    if(!confirm('Se envía la factura ' + r.resumen.numero + ' por Bs ' + _imp2(r.resumen.bs) + ' a la imprenta de PRUEBAS (sin valor fiscal).\n\n¿Enviar?')) return;
    _imp.ultimo = r;
    _impSalida(_impResumenHtml(r) + 'Enviando…');
    return _impEmitir(r.documento, function(t){ _impSalida(_impResumenHtml(r) + _impEsc(t)); }).then(function(x){
      _impBitacora('imprenta_factura', r.resumen.numero, x, { pagoId: String(r.documento.DocumentoElectronico.Encabezado.IdentificacionDocumento.TransaccionId || ''), bs: r.resumen.bs, usd: r.resumen.usd, tasa: r.resumen.tasa, fechaEmision: r.resumen.fechaEmision });
      _impSalida(_impResumenHtml(r) + _impRespuestaHtml(x));
    });
  }).catch(function(e){ _impSalida('<b style="color:var(--red)">' + _impEsc(e && e.message) + '</b>'); });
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
function imprentaPdf(){
  var q = _impNumeroEscrito(); if(!q){ toast('Escribe el número de la factura', 'error'); return; }
  _impSalida('Buscando el PDF…');
  imprentaLlamar('pdf', { numeroDocumento: q, serie: _impSerie() }).then(function(x){
    var b64 = _impBase64Pdf(x && x.respuesta);
    if(!b64){ _impSalida('<b style="color:var(--red)">La imprenta no devolvió el PDF.</b>' + _impPre((x && x.respuesta) || x)); return; }
    var bin = atob(b64), bytes = new Uint8Array(bin.length); for(var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    _impSalida('<a href="' + url + '" target="_blank" rel="noopener" style="font-weight:800">Abrir el PDF de la factura ' + _impEsc(q) + '</a> (ambiente de pruebas)');
  }).catch(function(e){ _impSalida('<b style="color:var(--red)">' + _impEsc(e && e.message) + '</b>'); });
}
function imprentaNC(){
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
  imprentaPrimeraFecha: imprentaPrimeraFecha, imprentaFechaEmision: imprentaFechaEmision, imprentaNotaCredito: imprentaNotaCredito, _impBase64Pdf: _impBase64Pdf };
