// Retención de ISLR en los gastos (el contador Jesús Galarraga y Adam, 1-dic-2026). Solo PAGASI 26 por ahora.
// "Solo nos está faltando en la ventana de egreso hacer la retención del ISLR, para aquellos pagos que aplica
// retenciones… el decreto 1808, que hasta que no cambien la ley es el vigente para los servicios."
//
// Decreto 1.808 (Gaceta Oficial 36.203 del 12-may-1997), artículo 9. Quien paga le retiene al proveedor parte del
// impuesto sobre la renta y se lo entera al SENIAT:
//  · La base es lo pagado SIN el IVA, en bolívares.
//  · Persona jurídica domiciliada: el porcentaje sobre toda la base, sin mínimo.
//  · Persona natural residente: solo si el pago pasa de 83,3334 unidades tributarias, y se le resta el sustraendo
//    (U.T. × 83,3334 × el porcentaje). Comprobado contra la tabla publicada con la U.T. en Bs 9: "3 % menos Bs 22,50".
//  · La unidad tributaria cambia por providencia en Gaceta Oficial. Se guarda con su fecha de vigencia y el número de
//    la Gaceta; cada gasto conserva la U.T. con la que se calculó (el contador: "que obligue a colocar el número de
//    la gaceta oficial"; "la edición sea solo usuario administrador o contador").
// Aquí NO se mueve dinero: el gasto se registra por lo que de verdad se le pagó al proveedor (el total menos lo
// retenido) y el pago al SENIAT de lo retenido se registra aparte, como un gasto más, cuando se entera.
// Pendiente (dicho por el contador): el comprobante de retención digital por la imprenta (documento tipo 06).

var ISLR_FACTOR = 83.3334;
// pn = persona natural residente (con mínimo y sustraendo) · pj = persona jurídica domiciliada (sin mínimo)
var ISLR_CONCEPTOS = [
  { k: 'honorarios', nombre: 'Honorarios profesionales', pn: 0.03, pj: 0.05 },
  { k: 'comisiones', nombre: 'Comisiones', pn: 0.03, pj: 0.05 },
  { k: 'servicios', nombre: 'Servicios y ejecución de obras', pn: 0.01, pj: 0.02 },
  { k: 'alquiler_inmueble', nombre: 'Alquiler de inmuebles', pn: 0.03, pj: 0.05 },
  { k: 'alquiler_mueble', nombre: 'Alquiler de bienes muebles', pn: 0.03, pj: 0.05 },
  { k: 'publicidad', nombre: 'Publicidad y propaganda', pn: 0.03, pj: 0.05 },
  { k: 'fletes', nombre: 'Fletes y transporte', pn: 0.01, pj: 0.03 }
];
// La U.T. vigente si no hay nada guardado: Bs 43,00 desde el 3-jun-2025 (Gaceta Oficial 43.140). Confirmada por el contador el 1-dic-2026.
var ISLR_UT_INICIAL = [{ valor: 43, desde: '2025-06-03', gaceta: '43.140' }];

function _islrR2(n){ return Math.round((Number(n) || 0) * 100) / 100; }
function islrConcepto(k){ for(var i = 0; i < ISLR_CONCEPTOS.length; i++) if(ISLR_CONCEPTOS[i].k === k) return ISLR_CONCEPTOS[i]; return null; }
// 'PN' persona natural (V, E, P) · 'PJ' persona jurídica (J, G, C) · '' si el RIF no lo dice
function islrTipoPersona(rif){ var l = String(rif || '').trim().toUpperCase().charAt(0); return 'VEP'.indexOf(l) > -1 && l ? 'PN' : ('JGC'.indexOf(l) > -1 && l ? 'PJ' : ''); }
// La U.T. que regía en una fecha (lista de { valor, desde }); la más reciente que no sea posterior
function islrUtPara(fecha, lista){
  var f = String(fecha || '').slice(0, 10), l = (lista && lista.length ? lista : ISLR_UT_INICIAL).filter(function(u){ return u && u.valor > 0 && u.desde; })
    .slice().sort(function(a, b){ return String(a.desde).localeCompare(String(b.desde)); });
  var r = l[0] || ISLR_UT_INICIAL[0];
  l.forEach(function(u){ if(!f || u.desde <= f) r = u; });
  return r;
}
// La retención. o = { concepto, rif, baseBs (sin IVA), ut (valor en Bs) }
// Devuelve { aplica, tipo, pct, minimoBs, sustraendoBs, retenidoBs, motivo }.
function islrCalcular(o){
  o = o || {};
  var c = islrConcepto(o.concepto), tipo = o.tipo || islrTipoPersona(o.rif), base = _islrR2(o.baseBs), ut = Number(o.ut) || 0;
  var nada = function(motivo){ return { aplica: false, tipo: tipo, pct: 0, minimoBs: 0, sustraendoBs: 0, retenidoBs: 0, motivo: motivo }; };
  if(!c) return nada('');
  if(!tipo) return nada('Falta el RIF del proveedor (V, E, J o G) para saber si es persona o empresa');
  if(!(base > 0)) return nada('Falta la base (el monto sin IVA)');
  if(tipo === 'PJ') return { aplica: true, tipo: tipo, pct: c.pj, minimoBs: 0, sustraendoBs: 0, retenidoBs: _islrR2(base * c.pj), motivo: '' };
  if(!(ut > 0)) return nada('Falta la unidad tributaria');
  var minimo = _islrR2(ut * ISLR_FACTOR), sus = _islrR2(ut * ISLR_FACTOR * c.pn);
  if(base <= minimo) return { aplica: false, tipo: tipo, pct: c.pn, minimoBs: minimo, sustraendoBs: sus, retenidoBs: 0, motivo: 'Persona natural: el pago no pasa del mínimo (' + ISLR_FACTOR + ' U.T.), no se retiene' };
  return { aplica: true, tipo: tipo, pct: c.pn, minimoBs: minimo, sustraendoBs: sus, retenidoBs: Math.max(0, _islrR2(base * c.pn - sus)), motivo: '' };
}

// ── Configuración: la unidad tributaria (config/islr.ut) ──
var _islr = { ut: null, leyendo: false, intento: 0, error: false };
function islrActiva(){ try { var m = typeof _marcaEmpresa === 'function' ? _marcaEmpresa() : null; return !!(m && m.marca === '26'); } catch(e){ return false; } }
function islrPuedeEditarUT(){ return (typeof isAdminUser === 'function' && isAdminUser()) || (typeof hasModuleAccess === 'function' && hasModuleAccess('conta')); }
function _islrCargar(){
  if(_islr.ut || _islr.leyendo || typeof db === 'undefined' || !db) return;
  if(_islr.error && Date.now() - _islr.intento < 60000) return;
  _islr.leyendo = true; _islr.intento = Date.now();
  db.collection('config').doc('islr').get().then(function(d){ var x = (d && d.exists && d.data()) || {}; _islr.ut = (x.ut && x.ut.length) ? x.ut : ISLR_UT_INICIAL.slice(); _islr.error = false; })
    .catch(function(e){ _islr.error = true; console.warn('[ISLR] No se pudo leer la unidad tributaria:', e && e.message); })
    .then(function(){ _islr.leyendo = false; });
}
function islrUts(){ _islrCargar(); return _islr.ut || ISLR_UT_INICIAL; }
function _islrEsc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function _islrBs(n){ return 'Bs ' + _islrR2(n).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function _islrDMY(iso){ var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }
// Cambiar la U.T.: solo administrador o contador, y con el número de la Gaceta Oficial (obligatorio)
function islrEditarUT(){
  if(!islrPuedeEditarUT()){ toast('La unidad tributaria solo la cambia un administrador o el contador', 'error'); return; }
  if(!_islr.ut){ toast('Todavía se está leyendo la unidad tributaria. Intenta de nuevo.', 'error'); return; }
  var act = islrUtPara('9999-12-31', _islr.ut);
  var v = parseFloat(String(prompt('Unidad tributaria vigente: ' + _islrBs(act.valor) + ' (desde el ' + _islrDMY(act.desde) + ', Gaceta ' + act.gaceta + ').\n\nNuevo valor en bolívares:', '') || '').replace(',', '.'));
  if(!(v > 0)) return;
  var desde = String(prompt('¿Desde qué fecha rige? (AAAA-MM-DD)', (typeof hoyLocalISO === 'function' ? hoyLocalISO() : new Date().toISOString().slice(0, 10))) || '').trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(desde)){ toast('La fecha tiene que ir como AAAA-MM-DD', 'error'); return; }
  var gaceta = String(prompt('Número de la Gaceta Oficial donde se publicó el cambio (obligatorio):', '') || '').trim();
  if(!gaceta){ toast('Sin el número de la Gaceta Oficial no se cambia la unidad tributaria', 'error'); return; }
  if(!confirm('Unidad tributaria: ' + _islrBs(v) + ' desde el ' + _islrDMY(desde) + ', Gaceta Oficial ' + gaceta + '.\n\nLos gastos ya registrados conservan la que tenían. ¿Guardar?')) return;
  var nueva = { valor: v, desde: desde, gaceta: gaceta, por: (S.currentUser && (S.currentUser.nombre || S.currentUser.email)) || '', en: new Date().toISOString() };
  var lista = _islr.ut.filter(function(u){ return u.desde !== desde; }).concat([nueva]);
  db.collection('config').doc('islr').set({ ut: lista }, { merge: true }).then(function(){
    _islr.ut = lista; if(typeof logActividad === 'function') logActividad('unidad_tributaria', 'reportes', String(v), nueva);
    toast('Unidad tributaria guardada', 'success'); if(typeof S !== 'undefined' && S.page === 'reportes' && typeof nav === 'function') nav('reportes');
  }).catch(function(e){ toast('No se pudo guardar: ' + (e && e.message), 'error'); });
}

// ── En los datos de la factura del proveedor (Registrar Egreso y Libro de Compras) ──
function islrCamposHtml(p, f){
  if(!islrActiva()) return '';
  _islrCargar();
  var x = (f && f.islr) || {}, bs = !!(f && f.moneda === 'BS');
  return '<div style="grid-column:1/-1;margin-top:8px;padding:9px 11px;border:1px solid var(--rim);border-radius:9px;background:var(--gs)">'
    + '<div style="font-size:11.5px;font-weight:800;margin-bottom:6px">Retención de ISLR (Decreto 1.808)</div>'
    + '<div class="fgr" style="gap:8px">'
    + '<div class="fg"><label>Concepto</label><select class="fs" id="' + p + '_islrc" onchange="islrRecalc(\'' + p + '\',true)"><option value="">No aplica retención</option>'
    +   ISLR_CONCEPTOS.map(function(c){ return '<option value="' + c.k + '"' + (x.concepto === c.k ? ' selected' : '') + '>' + _islrEsc(c.nombre) + ' · persona ' + Math.round(c.pn * 100) + ' %, empresa ' + Math.round(c.pj * 100) + ' %</option>'; }).join('') + '</select></div>'
    + '<div class="fg"><label>ISLR retenido (<span class="lb-lblmon-' + p + '">' + (bs ? 'Bs' : '$') + '</span>)</label><input class="fi" type="number" step="0.01" id="' + p + '_islr" value="' + (x.concepto ? (bs ? (x.retenidoBs == null ? '' : x.retenidoBs) : (x.retenido == null ? '' : x.retenido)) : '') + '" placeholder="Automático" oninput="islrRecalc(\'' + p + '\',false,true)"></div>'
    + '<div class="fg"><label>N° del comprobante de retención</label><input class="fi" id="' + p + '_islrcomp" value="' + _islrEsc(x.comprobante || '') + '" placeholder="Opcional"></div></div>'
    + '<input type="hidden" id="' + p + '_islrmanual" value="' + (x.manual ? '1' : '') + '">'
    + '<div id="' + p + '_islrinfo" style="font-size:11px;color:var(--ink3);margin-top:4px;line-height:1.45"></div></div>';
}
function _islrEl(id){ return document.getElementById(id); }
// La base en bolívares y la tasa de lo que hay escrito en el formulario
function _islrBaseDe(p){
  var n = function(k){ return parseFloat((_islrEl(p + '_' + k) || {}).value) || 0; };
  var bs = typeof lbMonedaEs === 'function' && lbMonedaEs(p), base = _islrR2(n('exe') + n('base'));
  var fecha = (_islrEl(p + '_fecha') || {}).value || (_islrEl('eg_fecha') || {}).value || '';
  var tasa = bs ? (typeof lbTasaDe === 'function' ? lbTasaDe(p) : 0) : 0;
  if(!bs && typeof tasasElegir === 'function' && typeof _tasasCache !== 'undefined'){ var t = tasasElegir(fecha || (typeof hoyLocalISO === 'function' ? hoyLocalISO() : ''), _tasasCache, 'usd'); tasa = (t && t.tasa) || 0; }
  // Factura en dólares sin tasa en memoria: se pide la del día (BCV dólar) y se recalcula cuando llega
  if(!bs && !(tasa > 1) && base > 0 && typeof tasaParaFecha === 'function' && _islrTasaPedida !== p + '|' + fecha){
    _islrTasaPedida = p + '|' + fecha;
    tasaParaFecha(fecha, 'usd').then(function(t){ if(t && t.tasa > 1) islrRecalc(p); }).catch(function(){});
  }
  return { bs: bs, fecha: fecha, tasa: tasa, baseForm: base, baseBs: bs ? base : (tasa > 1 ? _islrR2(base * tasa) : 0) };
}
var _islrTasaPedida = '';
// Recalcula al cambiar el concepto, el RIF, la base o la tasa. cambioConcepto: vuelve a automático. aMano: lo escribió la persona.
function islrRecalc(p, cambioConcepto, aMano){
  var sel = _islrEl(p + '_islrc'), inp = _islrEl(p + '_islr'), man = _islrEl(p + '_islrmanual'), info = _islrEl(p + '_islrinfo'); if(!sel || !inp) return;
  if(cambioConcepto && man) man.value = '';
  if(aMano && man) man.value = inp.value === '' ? '' : '1';
  if(!sel.value){ if(!aMano) inp.value = ''; if(info) info.textContent = ''; return; }
  var b = _islrBaseDe(p), ut = islrUtPara(b.fecha, islrUts());
  var rif = (_islrEl(p + '_rif') || {}).value, sinTasa = !b.bs && !(b.tasa > 1);
  // Empresa con la factura en dólares y sin tasa a la mano: es un porcentaje puro, se calcula sobre los dólares
  var soloPct = sinTasa && islrTipoPersona(rif) === 'PJ';
  var r = islrCalcular({ concepto: sel.value, rif: rif, baseBs: soloPct ? b.baseForm : b.baseBs, ut: ut.valor });
  if(sinTasa && !soloPct && b.baseForm > 0 && islrTipoPersona(rif) === 'PN') r.motivo = 'Buscando la tasa BCV de esa fecha para comparar con el mínimo en bolívares… Si no aparece, escribe lo retenido a mano.';
  var enForm = (b.bs || soloPct) ? r.retenidoBs : (b.tasa > 1 ? _islrR2(r.retenidoBs / b.tasa) : 0);
  if(!(man && man.value)) inp.value = r.aplica ? enForm.toFixed(2) : (r.motivo ? '' : '0.00');
  if(!info) return;
  var txt = r.motivo ? '<span style="color:var(--amber)">' + _islrEsc(r.motivo) + '</span>'
    : (soloPct ? 'Empresa: ' + (r.pct * 100) + ' % de ' + (typeof fmt === 'function' ? fmt(b.baseForm) : b.baseForm) + ' = <b>' + (typeof fmt === 'function' ? fmt(enForm) : enForm) + '</b>'
      : (r.tipo === 'PJ' ? 'Empresa' : 'Persona natural') + ': ' + (r.pct * 100) + ' % de ' + _islrBs(b.baseBs) + (r.sustraendoBs ? ' menos el sustraendo de ' + _islrBs(r.sustraendoBs) : '') + ' = <b>' + _islrBs(r.retenidoBs) + '</b>' + (b.bs ? '' : ' (' + (typeof fmt === 'function' ? fmt(enForm) : enForm) + ')'));
  var ret = parseFloat(inp.value) || 0, alic = parseFloat((_islrEl(p + '_alic') || {}).value) || 0, baseG = parseFloat((_islrEl(p + '_base') || {}).value) || 0;
  var total = _islrR2(b.baseForm + baseG * alic);
  txt += ' · U.T. ' + _islrBs(ut.valor) + ' (Gaceta ' + _islrEsc(ut.gaceta || '—') + ')'
    + (ret > 0 ? '<br><b>Al proveedor se le paga ' + (b.bs ? _islrBs(total - ret) : (typeof fmt === 'function' ? fmt(total - ret) : _islrR2(total - ret))) + '</b> (el total con IVA menos lo retenido). Ese es el monto del gasto; lo retenido se registra aparte cuando se le paga al SENIAT.' : '')
    + (man && man.value ? ' <span style="color:var(--amber)">Monto escrito a mano.</span>' : '');
  info.innerHTML = txt;
}
// Lo que se guarda dentro de los datos fiscales del gasto (f.islr). null si no aplica.
function islrLeer(p, f){
  var sel = _islrEl(p + '_islrc'); if(!sel || !sel.value || !f) return null;
  var b = _islrBaseDe(p), ut = islrUtPara(b.fecha || f.fecha, islrUts()), c = islrConcepto(sel.value), tipo = islrTipoPersona(f.rif);
  var v = parseFloat((_islrEl(p + '_islr') || {}).value); if(!(v >= 0)) v = 0;
  var tasa = b.bs ? (f.tasa || b.tasa) : b.tasa;
  return { concepto: sel.value, tipo: tipo, pct: c ? (tipo === 'PJ' ? c.pj : c.pn) : 0, ut: ut.valor, utGaceta: ut.gaceta || '', baseBs: b.baseBs,
    retenidoBs: b.bs ? _islrR2(v) : (tasa > 1 ? _islrR2(v * tasa) : 0), retenido: b.bs ? (tasa > 1 ? _islrR2(v / tasa) : 0) : _islrR2(v),
    manual: !!((_islrEl(p + '_islrmanual') || {}).value), comprobante: String((_islrEl(p + '_islrcomp') || {}).value || '').trim() };
}

// ── Reporte del mes: lo retenido, para la declaración (por la fecha del gasto, que es la del pago) ──
function islrFilasMes(egresos, periodo){
  return (egresos || []).filter(function(e){ return e && !e.eliminado && e.fiscal && e.fiscal.islr && e.fiscal.islr.concepto && String(e.fecha || '').slice(0, 7) === String(periodo || ''); })
    .map(function(e){ var f = e.fiscal, x = f.islr, c = islrConcepto(x.concepto);
      return { id: e.id, fecha: e.fecha, proveedor: f.proveedor || e.concepto || '', rif: f.rif || '', factura: f.numero || '', concepto: c ? c.nombre : x.concepto, tipo: x.tipo, pct: x.pct, baseBs: _islrR2(x.baseBs), retenidoBs: _islrR2(x.retenidoBs), retenido: _islrR2(x.retenido), comprobante: x.comprobante || '', manual: !!x.manual }; })
    .sort(function(a, b){ return String(a.fecha).localeCompare(String(b.fecha)) || String(a.id).localeCompare(String(b.id)); });
}
function islrReporteHtml(periodo){
  if(!islrActiva()) return '';
  var uts = islrUts(), ut = islrUtPara('9999-12-31', uts), filas = islrFilasMes((typeof S !== 'undefined' && S.egresos) || [], periodo);
  var totBs = _islrR2(filas.reduce(function(a, f){ return a + f.retenidoBs; }, 0)), tot = _islrR2(filas.reduce(function(a, f){ return a + f.retenido; }, 0));
  var td = 'padding:6px 8px;border:1px solid var(--rim2)', th = 'padding:7px 8px;border:1px solid var(--rim);background:var(--gs);font-size:10px;text-align:left';
  return '<div class="card" style="margin-bottom:14px" data-noi18n><div class="ch" style="flex-wrap:wrap;gap:10px"><div><div class="ct">Retenciones de ISLR del mes</div><div class="cs">Decreto 1.808 · lo retenido a proveedores, por la fecha del pago</div></div>'
    + '<div style="margin-left:auto;font-size:11.5px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">Unidad tributaria: <b>' + _islrBs(ut.valor) + '</b> desde el ' + _islrDMY(ut.desde) + ' · Gaceta ' + _islrEsc(ut.gaceta || '—')
    + (islrPuedeEditarUT() ? ' <button class="btn btn-g btn-sm" onclick="islrEditarUT()">Cambiar</button>' : '') + '</div></div>'
    + (filas.length ? '<div style="overflow:auto"><table style="width:100%;border-collapse:collapse;font-size:11.5px"><thead><tr>' + ['Fecha', 'Proveedor', 'RIF', 'Factura', 'Concepto', '%', 'Base (Bs)', 'Retenido (Bs)', 'Retenido ($)', 'Comprobante'].map(function(h){ return '<th style="' + th + '">' + h + '</th>'; }).join('') + '</tr></thead><tbody>'
      + filas.map(function(f){ return '<tr><td style="' + td + '">' + _islrDMY(f.fecha) + '</td><td style="' + td + '">' + _islrEsc(f.proveedor) + '</td><td style="' + td + '">' + _islrEsc(f.rif) + '</td><td style="' + td + '">' + _islrEsc(f.factura) + '</td><td style="' + td + '">' + _islrEsc(f.concepto) + '</td><td style="' + td + ';text-align:right">' + (f.pct * 100) + ' %</td><td style="' + td + ';text-align:right">' + _islrBs(f.baseBs).slice(3) + '</td><td style="' + td + ';text-align:right;font-weight:800">' + _islrBs(f.retenidoBs).slice(3) + '</td><td style="' + td + ';text-align:right">' + (typeof fmt === 'function' ? fmt(f.retenido) : f.retenido) + '</td><td style="' + td + '">' + _islrEsc(f.comprobante) + (f.manual ? ' <span class="bdg b-a">a mano</span>' : '') + '</td></tr>'; }).join('')
      + '<tr><td colspan="7" style="' + td + ';text-align:right;font-weight:800">Total retenido por enterar</td><td style="' + td + ';text-align:right;font-weight:800">' + _islrBs(totBs).slice(3) + '</td><td style="' + td + ';text-align:right;font-weight:800">' + (typeof fmt === 'function' ? fmt(tot) : tot) + '</td><td style="' + td + '"></td></tr></tbody></table></div>'
      : '<div style="font-size:12px;color:var(--ink3);padding:4px 2px 8px">No hay retenciones de ISLR registradas en este mes.</div>')
    + '</div>';
}

if(typeof module !== 'undefined' && module.exports) module.exports = { islrCalcular: islrCalcular, islrTipoPersona: islrTipoPersona, islrUtPara: islrUtPara, islrConcepto: islrConcepto, islrFilasMes: islrFilasMes, ISLR_CONCEPTOS: ISLR_CONCEPTOS, ISLR_FACTOR: ISLR_FACTOR, ISLR_UT_INICIAL: ISLR_UT_INICIAL };
