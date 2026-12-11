var _impControl = { periodo:'', origen:'simulacion', resultado:null, error:'', cargando:false, solicitud:0 };

function imprentaControlActiva(){
  var marca = typeof _marcaEmpresa === 'function' && _marcaEmpresa();
  return !!(marca && marca.marca === '26' && S.currentUser && hasModuleAccess('reportes'));
}

function _impControlHtml(){
  if(!imprentaControlActiva()) return '';
  var corte = ImprentaPlan.fechaCorte().slice(0,7);
  if(!_impControl.periodo) _impControl.periodo = corte;
  return '<details id="imp-control" class="card" style="margin:12px 0" ontoggle="_impControlAbrir(this)">'
    + '<summary class="ct" style="cursor:pointer">Cuotas facturadas parcialmente al cierre</summary>'
    + '<div style="display:flex;align-items:end;gap:10px;flex-wrap:wrap;margin:12px 0">'
    + '<div class="fg"><label for="imp-control-periodo">Mes del cierre</label><input id="imp-control-periodo" class="fi" type="month" max="'+corte+'" value="'+_impEsc(_impControl.periodo)+'" onchange="imprentaConsultarControl()"></div>'
    + '<div class="fg"><label for="imp-control-origen">Origen</label><select id="imp-control-origen" class="fs" onchange="imprentaConsultarControl()">'
    + '<option value="simulacion"'+(_impControl.origen === 'simulacion' ? ' selected' : '')+'>Simulación con cobros registrados</option>'
    + '<option value="emitidas"'+(_impControl.origen === 'emitidas' ? ' selected' : '')+'>Facturas emitidas</option></select></div>'
    + '<button type="button" class="btn btn-g btn-sm" onclick="imprentaConsultarControl()">Actualizar</button>'
    + '<button type="button" class="btn btn-p btn-sm" id="imp-control-excel" onclick="imprentaControlExportar()" disabled>Descargar Excel</button></div>'
    + '<div id="imp-control-resultado" aria-live="polite"></div></details>';
}

function _impControlAbrir(panel){
  if(panel.open) imprentaConsultarControl();
}

function _impControlUsd(centavos){ return Number.isSafeInteger(centavos) ? fmt(centavos / 100) : '—'; }

function _impControlDetalleFactura(d){
  var texto = [d.fecha, d.numero ? 'Factura '+d.numero : 'Simulada', d.control ? 'Control '+d.control : ''].filter(Boolean).join(' · ');
  if(d.fiscalBs != null) texto += ' · Bs '+_imp2(d.fiscalBs).replace('.', ',');
  var referencias = d.asientos.map(function(a){ return '<div class="cs">'+_impEsc(a.numero+' · '+_impControlEstadoAsiento(a))+'</div>'; }).join('');
  if(!referencias && _impControl.origen === 'emitidas') referencias = '<div class="cs">Sin referencia de asiento 07</div>';
  return '<div style="margin:3px 0;white-space:nowrap">'+_impEsc(texto)+referencias+'</div>';
}

function _impControlEstadoAsiento(a){
  if(a.montoCambio) return 'Cambió el monto desde la descarga';
  if(a.referenciaPrevia) return 'Antes figuró como '+a.referenciaPrevia;
  return ImprentaControl.estadoAsiento(a) + ' · '+(a.descargado == null ? 'Historial sin verificar' : a.descargado ? 'Descarga registrada' : 'Sin descarga registrada');
}

// El 07 registra capital por cobro. Un mismo asiento puede respaldar más de una cuota.
async function _impControlAsientos(documentos, periodo){
  var preliminar = ImprentaControl.resumir(documentos, periodo);
  var creditos = new Set(preliminar.map(function(f){ return f.creditoId; }));
  if(!creditos.size) return new Map();
  var meses = new Set(), ids = new Set();
  var cuotas = new Set(preliminar.map(function(f){ return JSON.stringify([f.creditoId,f.cuota]); }));
  documentos.forEach(function(d){
    if(d.fecha.slice(0,7) < periodo || !creditos.has(d.creditoId)) return;
    d.partes.forEach(function(p){
      if(!cuotas.has(JSON.stringify([d.creditoId,p.cuota]))) return;
      meses.add(p.fecha.slice(0,7)); ids.add(String(p.pagoId));
    });
  });
  var periodos = Array.from(meses);
  var leerNros = _qbNros ? Promise.resolve(_qbNros) : DB.getNrosFactura().catch(function(){ return null; });
  var lecturas = await Promise.all([leerNros, DB.getImprentaHistorialAsientos(periodos).catch(function(){ return new Map(); })]);
  if(!lecturas[0]) return new Map();
  var hist = lecturas[1], pagos = (S.pagos || []).filter(function(p){ return p && creditos.has(String(p.cred || p.creditoId)); });
  var creds = (S.creds || []).filter(function(c){ return c && creditos.has(String(c.id)); });
  var porPago = new Map(pagos.map(function(p){ return [String(p.id),p]; }));
  var porCred = new Map(creds.map(function(c){ return [String(c.id),c]; }));
  var salida = new Map();
  periodos.forEach(function(per){
    var f = qbFacturas({creds:creds,pagos:pagos,facturas:S.facturas || [],nros:lecturas[0],periodo:per});
    var asientos = qbControlAmortizacion(f.cobros.filter(function(d){ return ids.has(String(d.pagoId)); }),
      function(id){ var p = porPago.get(String(id)); return p && (p.metodo || p.cuenta); }, function(d){ return qbEsTrujillo(porCred.get(String(d.cred))); });
    var descargas = hist.get(per);
    asientos.forEach(function(a){
      if(a.sinNumero && a.nro.indexOf('AM-') === 0) return;
      var anterior = 'AB-'+String(a.pagoId).replace(/[^0-9A-Za-z]/g,'').replace(/^PAG/i,'');
      var coincide = !!descargas && Object.prototype.hasOwnProperty.call(descargas,a.nro);
      salida.set(String(a.pagoId), {numero:a.nro, debe:a.lineas.reduce(function(s,l){ return s + (+l.debe || 0); },0),
        haber:a.lineas.reduce(function(s,l){ return s + (+l.haber || 0); },0), descargado:descargas ? coincide : null,
        montoCambio:coincide && Math.round(Number(descargas[a.nro])*100) !== Math.round(a.monto*100),
        referenciaPrevia:descargas && anterior !== a.nro && Object.prototype.hasOwnProperty.call(descargas,anterior) ? anterior : '' });
    });
  });
  return salida;
}

function _impControlPintar(){
  var panel = document.getElementById('imp-control-resultado'), boton = document.getElementById('imp-control-excel');
  if(!panel || !boton) return;
  var resultado = _impControl.resultado;
  boton.disabled = !resultado || !(resultado.filas.length || resultado.revision.length) || _impControl.cargando;
  if(_impControl.cargando){ panel.textContent = 'Consultando cuotas del cierre…'; return; }
  if(_impControl.error){ panel.textContent = _impControl.error; return; }
  if(!resultado){ panel.textContent = ''; return; }
  var filas = resultado.filas;
  var suma = function(k){ return filas.reduce(function(s,f){ return s + (f[k] || 0); },0); };
  var saldosVerificados = filas.every(function(f){ return f.saldoAlCierre != null; });
  var resumen = filas.length ? filas.length+' cuota(s) · Abonos al cierre '+_impControlUsd(suma('alCierre'))
    +(saldosVerificados ? ' · Saldo al cierre '+_impControlUsd(suma('saldoAlCierre'))+' · Saldo por facturar '+_impControlUsd(suma('saldo')) : ' · Hay saldos por verificar')
    : 'Sin cuotas parcialmente facturadas al cierre para este origen y mes.';
  var aviso = _impControl.origen === 'simulacion' ? '<p class="cs">Simulación con cobros registrados. Los montos corresponden a cuotas y abonos.</p>'
    : '<p class="cs">El importe en Bs corresponde al total de cada factura fiscal. El saldo por facturar se calcula con los abonos vinculados a esa cuota.</p>';
  if(filas.length) aviso += '<p class="cs">El archivo 07 registra el capital por cobro. Un asiento puede aparecer en más de una cuota.</p>';
  var cab = ['Cliente · crédito','Cuota','Abono al cierre','Saldo al cierre','Factura del cierre','Facturas posteriores','Saldo por facturar','Estado'];
  var tabla = filas.length ? '<div class="tscroll" style="overflow:auto"><table class="tbl"><thead><tr>'
    + cab.map(function(h){ return '<th>'+h+'</th>'; }).join('')+'</tr></thead><tbody>'
    + filas.map(function(f){
      var color = f.estado === 'Revisar' ? 'b-r' : f.saldo === 0 ? 'b-g' : 'b-a';
      return '<tr><td>'+_impEsc(f.cliente || f.creditoId)+'<div class="cs">'+_impEsc(f.creditoId)+'</div></td>'
        + '<td>'+_impEsc(f.cuota)+'<div class="cs">'+_impControlUsd(f.importeCuota)+'</div></td><td>'+_impControlUsd(f.alCierre)+'</td><td>'+_impControlUsd(f.saldoAlCierre)+'</td>'
        + '<td>'+f.facturasCierre.map(_impControlDetalleFactura).join('')+'</td><td>'+(f.facturasDespues.map(_impControlDetalleFactura).join('') || '—')+'</td>'
        + '<td>'+_impControlUsd(f.saldo)+'</td><td><span class="bdg '+color+'">'+f.estado+'</span></td></tr>';
    }).join('')+'</tbody></table></div>' : '';
  panel.innerHTML = aviso+'<p style="margin:8px 0;font-weight:700">'+_impEsc(resumen)+'</p>'+tabla
    + (resultado.revision.length ? '<details style="margin-top:10px"><summary>'+resultado.revision.length+' crédito(s) por revisar</summary><ul style="padding-left:20px">'
      + resultado.revision.map(function(r){ return '<li>'+_impEsc(r.creditoId+' · '+r.cliente+' · '+r.motivo)+'</li>'; }).join('')+'</ul></details>' : '');
}

async function imprentaConsultarControl(){
  if(!imprentaControlActiva()) return;
  var periodo = document.getElementById('imp-control-periodo').value;
  var origen = document.getElementById('imp-control-origen').value;
  _impControl.periodo = periodo;
  _impControl.origen = origen;
  _impControl.resultado = null;
  _impControl.error = '';
  var solicitud = ++_impControl.solicitud;
  var ahora = new Date(), hoy = ImprentaPlan.diaCaracas(ahora), corte = ImprentaPlan.fechaCorte(ahora);
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo) || periodo > corte.slice(0,7)){
    _impControl.cargando = false;
    _impControl.error = 'Elige un mes que ya haya terminado en Caracas.';
    _impControlPintar();
    return;
  }
  _impControl.cargando = true;
  _impControlPintar();
  try {
    var resultado;
    if(origen === 'emitidas'){
      var docs = await DB.getImprentaControl(periodo + '-01', hoy);
      resultado = { documentos:docs.filter(function(d){ return d.modo === 'produccion' && d.estado === 'emitida' && d.numeroControl; }), revision:[] };
    } else {
      resultado = ImprentaControl.simular(S, periodo, hoy, corte, CreditoLedger, ImprentaPlan);
    }
    var asientos = await _impControlAsientos(resultado.documentos, periodo).catch(function(){ return new Map(); });
    resultado.filas = ImprentaControl.resumir(resultado.documentos, periodo, asientos);
    if(solicitud === _impControl.solicitud) _impControl.resultado = resultado;
  } catch(e){
    if(solicitud === _impControl.solicitud) _impControl.error = origen === 'emitidas'
      ? 'El registro de facturas emitidas al cierre no está disponible. Puedes consultar la simulación.' : 'No se pudo calcular la simulación.';
  } finally {
    if(solicitud === _impControl.solicitud){ _impControl.cargando = false; _impControlPintar(); }
  }
}

function imprentaControlExportar(){
  if(!imprentaControlActiva() || _impControl.cargando || !_impControl.resultado) return;
  var resultado = _impControl.resultado;
  var meta = ['Mes del cierre', _impControl.periodo, 'Origen', _impControl.origen === 'simulacion' ? 'Simulación con cobros registrados' : 'Facturas emitidas'];
  var titulo = [{v:'Cuotas facturadas parcialmente al cierre',s:'titulo'}];
  var encabezado = function(f){ return f.map(function(v){ return {v:v,s:'encabezado'}; }); };
  var usd = function(v){ return Number.isSafeInteger(v) ? {v:v / 100,s:'montoSimple'} : ''; };
  var cuota = [titulo,meta,[],encabezado(['Cliente','Crédito','Cuota','Importe cuota USD','Abono al cierre USD','Saldo al cierre USD','Facturado después USD','Saldo por facturar USD','Estado'])];
  var refs = [titulo,meta,[],encabezado(['Crédito','Cuota','Etapa','Fecha','Factura','Control HKA','Total fiscal de la factura Bs','Asiento QuickBooks','Control del asiento'])];
  resultado.filas.forEach(function(f){
    cuota.push([f.cliente,f.creditoId,f.cuota,usd(f.importeCuota),usd(f.alCierre),usd(f.saldoAlCierre),usd(f.despues),usd(f.saldo),f.estado]);
    [f.facturasCierre,f.facturasDespues].forEach(function(grupo,i){ grupo.forEach(function(d){
      refs.push([f.creditoId,f.cuota,i ? 'Posterior' : 'Al cierre',d.fecha,d.numero,d.control,d.fiscalBs == null ? '' : {v:d.fiscalBs,s:'montoSimple'},
        d.asientos.map(function(a){ return a.numero; }).join('\n'),d.asientos.map(_impControlEstadoAsiento).join('\n')]);
    }); });
  });
  var hojas = [{name:'Cuotas',cols:[34,20,10,18,21,20,22,22,24],rows:cuota}, {name:'Facturas',cols:[20,10,17,14,17,17,26,22,22],rows:refs}];
  if(resultado.revision.length) hojas.push({name:'Revisión',cols:[20,35,85],rows:[titulo,meta,[],encabezado(['Crédito','Cliente','Motivo'])].concat(resultado.revision.map(function(r){ return [r.creditoId,r.cliente,r.motivo]; }))});
  xlsxEscribir('cuotas-parciales-'+_impControl.periodo+'-'+_impControl.origen+'.xlsx',hojas);
}
