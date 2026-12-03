// 07. Control de financiamiento — asientos de diario para QuickBooks (el contador Jesús Galarraga, 2-dic-2026).
// Solo PAGASI 26. Plantilla: "03. MODELO DE JOURNAL CARTERA DE FINANCIAMIENTO.csv".
//
// La factura (03/04 y la fiscal) ya no lleva el capital: "no se genera un ingreso para la empresa, lo que ocurre es la
// disminución de un cargo diferido que se presenta en el balance". Ese capital va aquí, como asiento:
//  · Por cada cobro: DEBE la cuenta de banco donde entró el dinero, HABER la Cartera de financiamiento a nombre del
//    cliente, por el capital que amortizó ese cobro (la línea "Cartera" del mismo reparto de siempre), con la factura
//    asociada en la descripción.
//  · Por cada transferencia de Pagasi a un concesionario: DEBE la Cartera a nombre del concesionario, HABER el banco
//    de donde salió ("las transferencias a los concesionarios que crea el financiamiento").
// No calcula nada nuevo: el capital sale de qbFacturas (qbCapitalDe) y las transferencias, de los movimientos de
// Cuentas (anticipos a concesionarios y compras de moto pagadas directo desde un banco). No toca datos.

var QBC_ENC = ['DATE', '* Journal No', 'ACCOUNT', 'DEBIT', ' CREDIT ', 'DESCRIPTION', 'NAME', 'VAT', 'LOCATION', 'CLASS', 'CURRENCY'];
var QBC_CUENTA_CARTERA = '1107004 CARTERA DE FINANCIAMIENTO PAGASI';
var QBC_VAT = 'No VAT (0% Ventas)', QBC_MONEDA = 'USD';
// Dos archivos y no uno (el contador, 2-dic-2026): "a veces QuickBooks no permite que en un mismo asiento se usen
// clientes y proveedores… que se creen dos modelos de journal, uno para transferencia a concesionarios y otro para
// amortización de clientes".
var QBC_ARCHIVOS = { amortizacion: '07. Control de financiamiento - Amortizacion de clientes', concesionarios: '07. Control de financiamiento - Transferencias a concesionarios' };
// Las cuentas de banco son las del 04 (QB_CUENTAS_DEPOSITO en logic/quickbooks.js), validadas por el contador el
// 2-dic-2026: una sola lista para los dos archivos.
function _qbcR2(n){ return Math.round((parseFloat(n) || 0) * 100) / 100; }
function _qbcNorm(x){ return String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(); }
function qbcCuentaBanco(nombre, trujillo){
  if(typeof _qbCuentaDeposito === 'function') return _qbCuentaDeposito(nombre, trujillo);
  return { cuenta: String(nombre || '').toUpperCase().trim() || 'SIN CUENTA', ok: false };
}
function _qbcDMY(iso){ var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }

// Los asientos de amortización: uno por cobro con capital. docs = las facturas de qbFacturas (03 + 04), con d.cliente.
// metodoDe(pagoId) = la cuenta del sistema donde entró el cobro.
function qbControlAmortizacion(docs, metodoDe, trujilloDe){
  return (docs || []).map(function(d){
    var cap = (typeof qbCapitalDe === 'function') ? qbCapitalDe(d) : 0; if(!(cap > 0.004)) return null;
    // Con factura por cuota (3-dic-2026) el asiento sigue siendo uno por cobro. El cobro que dispara la factura lleva
    // AM- y su número; un abono (va en la factura de otro cobro, o todavía espera su cuota) lleva AB- y el número del
    // cobro, que no cambia nunca: así reimportar el mes no duplica el asiento cuando el abono reciba su factura.
    var abono = d.rol === 'abono' || d.rol === 'pendiente';
    var banco = qbcCuentaBanco(metodoDe ? metodoDe(d.pagoId) : '', trujilloDe ? trujilloDe(d) : false);
    var desc = abono ? 'ABONO A CUOTA - AMORTIZACION FINANCIAMIENTO PAGASI' + (d.conNumero ? ' FACTURA ' + d.numero : '') : 'AMORTIZACION FINANCIAMIENTO PAGASI FACTURA ' + d.numero;
    return { tipo: 'amortizacion', fecha: d.fecha, nro: abono ? 'AB-' + String(d.pagoId).replace(/[^0-9A-Za-z]/g, '').replace(/^PAG/i, '') : 'AM-' + d.numero, monto: cap, sinNumero: !!d.sinNumero, cuentaOk: banco.ok, nombre: d.cliente || '',
      lineas: [{ cuenta: banco.cuenta, debe: cap, haber: '', desc: desc, nombre: '' }, { cuenta: QBC_CUENTA_CARTERA, debe: '', haber: cap, desc: desc, nombre: d.cliente || '' }] };
  }).filter(Boolean).sort(function(a, b){ return String(a.fecha).localeCompare(String(b.fecha)) || String(a.nro).localeCompare(String(b.nro)); });
}
// Los asientos de las transferencias a concesionarios del mes. movs = movimientos de Cuentas.
// concDe(mov) = nombre del concesionario de ese movimiento ('' si no se sabe). cuentaAnticipos = la cuenta puente.
function qbControlConcesionarios(movs, periodo, concDe, cuentaAnticipos){
  var puente = _qbcNorm(cuentaAnticipos || 'Anticipos en concesionarios');
  return (movs || []).filter(function(m){
    if(!m || m.eliminado || m.anulado || String(m.fecha || '').slice(0, 7) !== String(periodo || '')) return false;
    if(m.tipoOperacion === 'anticipo_concesionario') return true;
    // compra de moto pagada directo desde un banco (no con un anticipo que ya había salido)
    // No: la que se pagó con un anticipo (ese dinero ya salió el día del anticipo) ni la parte que es la inicial del
    // cliente que se quedó el concesionario (no la financia Pagasi: no es cartera).
    var o = _qbcNorm(m.cuentaOrigen);
    return m.tipoOperacion === 'compra_moto' && o !== puente && o.indexOf('inicial en concesionario') < 0 && /[a-z0-9]/.test(o);
  }).map(function(m){
    var monto = _qbcR2(Math.abs(m.monto)); if(!(monto > 0.004)) return null;
    var devol = m.tipoOperacion === 'anticipo_concesionario' && _qbcNorm(m.cuentaOrigen) === puente;   // devolución: el dinero vuelve al banco
    var banco = qbcCuentaBanco(devol ? m.cuentaDestino : m.cuentaOrigen), nombre = String((concDe && concDe(m)) || '').toUpperCase().trim();
    var dCart = 'CARTERA DE FINANCIAMIENTO', dBanco = (devol ? 'DEVOLUCION ' : 'ABONO ') + 'CARTERA DE FINANCIAMIENTO PAGASI';
    var lCart = { cuenta: QBC_CUENTA_CARTERA, debe: devol ? '' : monto, haber: devol ? monto : '', desc: dCart, nombre: nombre };
    var lBanco = { cuenta: banco.cuenta, debe: devol ? monto : '', haber: devol ? '' : monto, desc: dBanco, nombre: '' };
    return { tipo: 'concesionario', fecha: String(m.fecha || '').slice(0, 10), nro: 'CO-' + String(m.id || '').replace(/^MOV-(ANT-)?/, '').slice(-14), monto: monto, cuentaOk: banco.ok, nombre: nombre, devolucion: devol,
      lineas: devol ? [lBanco, lCart] : [lCart, lBanco] };
  }).filter(Boolean).sort(function(a, b){ return String(a.fecha).localeCompare(String(b.fecha)) || String(a.nro).localeCompare(String(b.nro)); });
}
// Las filas del archivo: la fecha solo en la primera línea de cada asiento, como en la plantilla
function qbControlFilas(asientos){
  var filas = [];
  (asientos || []).forEach(function(a){ a.lineas.forEach(function(l, i){ filas.push([i === 0 ? _qbcDMY(a.fecha) : '', a.nro, l.cuenta, l.debe, l.haber, l.desc, l.nombre, QBC_VAT, '', '', QBC_MONEDA]); }); });
  return filas;
}
function qbControlTotales(asientos){
  var t = { asientos: (asientos || []).length, debe: 0, haber: 0, amortizado: 0, aConcesionarios: 0, sinCuenta: 0, sinNombre: 0, sinNumero: 0 };
  (asientos || []).forEach(function(a){
    a.lineas.forEach(function(l){ t.debe = _qbcR2(t.debe + (+l.debe || 0)); t.haber = _qbcR2(t.haber + (+l.haber || 0)); });
    if(a.tipo === 'amortizacion') t.amortizado = _qbcR2(t.amortizado + a.monto); else t.aConcesionarios = _qbcR2(t.aConcesionarios + (a.devolucion ? -a.monto : a.monto));
    if(!a.cuentaOk) t.sinCuenta++; if(!a.nombre) t.sinNombre++; if(a.sinNumero) t.sinNumero++;
  });
  return t;
}

// ── Pantalla: debajo de Exportar a QuickBooks ──
function qbControlActivo(){ return typeof qbSinCapitalActivo === 'function' && qbSinCapitalActivo(); }
function _qbcConcDe(m){
  var id = m.concesionarioId || '', c = null;
  if(!id && m.tipoOperacion === 'anticipo_concesionario'){ var t = /^(?:Devolución de anticipo · |Anticipo a )(.+)$/.exec(String(m.concepto || '')); if(t) return t[1]; }
  if(!id){   // compra directa: la moto del gasto que hizo este movimiento
    var eg = ((typeof S !== 'undefined' && S.egresos) || []).find(function(e){ return e && e.origenAuto === 'compra_moto' && !e.eliminado && e.fecha === m.fecha && _qbcR2(e.monto) === _qbcR2(m.monto) && String(m.concepto || '').indexOf(String(e.concepto || '\u0000')) > -1; });
    var mo = eg && ((typeof S !== 'undefined' && S.motos) || []).find(function(x){ return String(x.id) === String(eg.motoIdRef); });
    if(mo){ id = mo.concesionarioId || ''; if(!id && mo.concesionario) return mo.concesionario; }
  }
  if(id && typeof _concGetById === 'function') c = _concGetById(id);
  return (c && c.nombre) || '';
}
function _qbcDatos(D){
  D = D || (typeof _qbCalcular === 'function' ? _qbCalcular() : null); if(!D) return null;
  var porId = {}; ((typeof S !== 'undefined' && S.pagos) || []).forEach(function(p){ porId[String(p.id)] = p; });
  var credPorId = {}; ((typeof S !== 'undefined' && S.creds) || []).forEach(function(c){ credPorId[String(c.id)] = c; });
  var am = qbControlAmortizacion(D.facturas.porCuota ? D.facturas.cobros : D.facturas.docs.concat(D.facturas.contado), function(id){ var p = porId[String(id)] || {}; return p.metodo || p.cuenta || ''; }, function(d){ return typeof qbEsTrujillo === 'function' && qbEsTrujillo(credPorId[String(d.cred)]); });
  var co = qbControlConcesionarios((typeof S !== 'undefined' && S.movimientos) || [], D.st.periodo, _qbcConcDe, (typeof CUENTA_ANTICIPOS !== 'undefined') ? CUENTA_ANTICIPOS : '');
  var todos = am.concat(co);
  return { periodo: D.st.periodo, asientos: todos, amortizacion: am, concesionarios: co, tot: qbControlTotales(todos), filas: qbControlFilas(todos) };
}
function qbControlHtml(D){
  if(!qbControlActivo()) return '';
  var X = _qbcDatos(D); if(!X) return '';
  var t = X.tot, f = (typeof fmt === 'function') ? fmt : function(n){ return n; }, esc = (typeof _lbEsc === 'function') ? _lbEsc : function(x){ return String(x); };
  var td = 'padding:5px 8px;border:1px solid var(--rim2)', th = 'padding:7px 8px;border:1px solid var(--rim);background:var(--gs);font-size:10px;text-align:left';
  var avisos = [];
  if(t.sinNumero) avisos.push(t.sinNumero + ' cobro(s) todavía sin N° de factura: su asiento sale con el número del cobro. Numéralos antes de bajar el archivo.');
  if(t.sinCuenta) avisos.push(t.sinCuenta + ' asiento(s) con una cuenta de banco que no está en la plantilla del contador: salen con el nombre de la cuenta del sistema.');
  if(t.sinNombre) avisos.push(t.sinNombre + ' asiento(s) sin nombre de cliente o de concesionario.');
  var ver = X.filas.slice(0, 60);
  return '<div class="card" style="margin-bottom:14px" data-noi18n><div class="ch" style="flex-wrap:wrap;gap:10px"><div><div class="ct">07 · Control de financiamiento</div>'
    + '<div class="cs">Asientos de diario de ' + esc(typeof _lbPeriodoVE === 'function' ? _lbPeriodoVE(X.periodo) : X.periodo) + ': el capital que amortiza cada cobro (ya no va en la factura) y las transferencias a los concesionarios · USD</div></div>'
    + '<div style="display:flex;gap:6px;margin-left:auto;flex-wrap:wrap"><button class="btn btn-p btn-sm" onclick="qbControlDescargar(\'amortizacion\')">⬇ CSV · Amortización de clientes</button><button class="btn btn-p btn-sm" onclick="qbControlDescargar(\'concesionarios\')">⬇ CSV · Transferencias a concesionarios</button></div></div>'
    + '<div style="display:grid;grid-template-columns:auto 1fr;gap:2px 14px;font-size:12px;margin:2px 0 10px;padding:10px 12px;background:var(--gs);border-radius:9px">'
    + '<span style="color:var(--ink3)">Capital amortizado por los cobros</span><b>' + f(t.amortizado) + ' · ' + X.amortizacion.length + ' asiento(s)</b>'
    + '<span style="color:var(--ink3)">Transferido a concesionarios (neto)</span><b>' + f(t.aConcesionarios) + ' · ' + X.concesionarios.length + ' asiento(s)</b>'
    + '<span style="color:var(--ink3)">Debe = Haber</span><b style="color:' + (Math.abs(t.debe - t.haber) < 0.005 ? 'var(--green)' : 'var(--red)') + '">' + f(t.debe) + ' = ' + f(t.haber) + (Math.abs(t.debe - t.haber) < 0.005 ? ' · CUADRA' : ' · REVISAR') + '</b></div>'
    + (avisos.length ? '<div style="font-size:11.5px;color:var(--amber);font-weight:700;margin-bottom:8px;line-height:1.5">' + avisos.map(esc).join('<br>') + '</div>' : '')
    + (ver.length ? '<div style="overflow:auto;max-height:360px"><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr>' + QBC_ENC.slice(0, 7).map(function(h){ return '<th style="' + th + '">' + esc(h.trim()) + '</th>'; }).join('') + '</tr></thead><tbody>'
      + ver.map(function(r){ return '<tr' + (r[0] ? ' style="border-top:2px solid var(--rim)"' : '') + '>' + r.slice(0, 7).map(function(c, i){ return '<td style="' + td + ((i === 3 || i === 4) ? ';text-align:right' : '') + '">' + esc((i === 3 || i === 4) && c !== '' ? f(c) : c) + '</td>'; }).join('') + '</tr>'; }).join('')
      + '</tbody></table></div>' + (X.filas.length > ver.length ? '<div style="font-size:11px;color:var(--ink3);margin-top:6px">Se muestran las primeras ' + ver.length + ' de ' + X.filas.length + ' líneas. El archivo las trae todas.</div>' : '')
      : '<div style="font-size:12px;color:var(--ink3)">No hay asientos en este mes.</div>')
    + '</div>';
}
function qbControlDescargar(cual){
  cual = cual === 'concesionarios' ? 'concesionarios' : 'amortizacion';
  var X = _qbcDatos(); if(!X){ toast('No se pudo calcular', 'error'); return; }
  var as = X[cual], t = qbControlTotales(as), nombre = cual === 'concesionarios' ? 'transferencias a concesionarios' : 'amortizaciones de clientes';
  if(!as.length){ toast('No hay ' + nombre + ' en este mes', 'error'); return; }
  if(Math.abs(t.debe - t.haber) >= 0.005){ toast('El debe y el haber no cuadran: no se baja el archivo', 'error'); return; }
  if(t.sinNumero && !confirm(t.sinNumero + ' cobro(s) de este mes todavía no tienen N° de factura: su asiento saldría con el número del cobro.\n\n¿Bajar el archivo de todas formas?')) return;
  var filas = qbControlFilas(as).map(function(r){ return r.map(function(c, i){ return ((i === 3 || i === 4) && c !== '') ? (+c).toFixed(2) : c; }); });
  _qbDescargar(QBC_ARCHIVOS[cual] + ' ' + X.periodo + '.csv', qbWin1252(qbCsvTexto(QBC_ENC, filas)), 'text/csv');
  if(typeof logActividad === 'function') logActividad('quickbooks_control_financiamiento', 'reportes', X.periodo + ' ' + cual, { asientos: t.asientos, debe: t.debe });
}

if(typeof module !== 'undefined' && module.exports) module.exports = { qbControlAmortizacion: qbControlAmortizacion, qbControlConcesionarios: qbControlConcesionarios, qbControlFilas: qbControlFilas, qbControlTotales: qbControlTotales, qbcCuentaBanco: qbcCuentaBanco, QBC_ENC: QBC_ENC, QBC_ARCHIVOS: QBC_ARCHIVOS, QBC_CUENTA_CARTERA: QBC_CUENTA_CARTERA };
