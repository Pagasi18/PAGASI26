// Seguimiento de los abonos facturados al cierre. Las aplicaciones se guardan por cobro y cuota.
var ImprentaControl = (function(){
  'use strict';

  function resumirFactura(doc){
    return { id: doc.id, fecha: doc.fecha, numero: doc.numero || '', control: doc.numeroControl || '',
      fiscalBs: doc.resumen && Number.isFinite(doc.resumen.bs) ? doc.resumen.bs : null,
      asientos: [] };
  }

  function estadoAsiento(asiento){
    if(!asiento || !asiento.numero) return 'Sin referencia';
    if(!Number.isFinite(asiento.debe) || !Number.isFinite(asiento.haber)) return 'Por verificar';
    var debe = Math.round(asiento.debe * 100), haber = Math.round(asiento.haber * 100);
    return debe > 0 && debe === haber ? 'Cuadra' : 'Revisar';
  }

  function anotarFactura(lista, factura, parte, asientos){
    var d = lista.find(function(x){ return x.id === factura.id; });
    if(!d){ d = Object.assign({},factura,{asientos:[]}); lista.push(d); }
    var a = asientos && asientos.get(String(parte.pagoId));
    if(a && !d.asientos.some(function(x){ return x.numero === a.numero; })) d.asientos.push(a);
  }

  function resumir(documentos, periodo, asientos){
    var filas = new Map(), vistas = new Map(), duplicadas = new Set();
    var facturas = documentos.slice().sort(function(a,b){ return a.fecha.localeCompare(b.fecha); });
    facturas.forEach(function(d){
      var original = d.motivo === 'cierre' && d.fecha.slice(0,7) === periodo;
      if(!original && d.fecha.slice(0,7) <= periodo) return;
      var factura = resumirFactura(d);
      d.partes.forEach(function(p){
        var clave = JSON.stringify([d.creditoId, p.cuota]);
        var parteId = JSON.stringify([d.creditoId, p.pagoId, p.cuota]);
        if(vistas.has(parteId)){
          if(vistas.get(parteId) !== d.id) duplicadas.add(clave);
          return;
        }
        vistas.set(parteId, d.id);
        var f = filas.get(clave);
        if(original){
          if(!f){
            f = { creditoId: d.creditoId, cliente: d.cliente || '', cuota: p.cuota, importeCuota: p.centavosCuota,
              alCierre: 0, saldoAlCierre: null, despues: 0, facturasCierre: [], facturasDespues: [] };
            filas.set(clave, f);
          }
          f.alCierre += p.centavos;
          if(Number.isSafeInteger(p.saldoCuota)) f.saldoAlCierre = f.saldoAlCierre == null ? p.saldoCuota : Math.min(f.saldoAlCierre, p.saldoCuota);
          anotarFactura(f.facturasCierre, factura, p, asientos);
        } else if(f){
          f.despues += p.centavos;
          anotarFactura(f.facturasDespues, factura, p, asientos);
        }
      });
    });
    return Array.from(filas).filter(function(par){ return par[1].saldoAlCierre !== 0; }).map(function(par){
      var f = par[1];
      f.saldo = f.saldoAlCierre == null ? null : Math.max(0, f.saldoAlCierre - f.despues);
      var control = f.facturasCierre.concat(f.facturasDespues).flatMap(function(d){ return d.asientos; });
      var revisar = duplicadas.has(par[0]) || f.saldo == null || f.despues > f.saldoAlCierre
        || control.some(function(a){ return estadoAsiento(a) === 'Revisar' || a.montoCambio || a.referenciaPrevia; });
      f.estado = revisar ? 'Revisar' : f.saldo === 0 ? 'Cuota completada' : 'Pendiente de completar';
      return f;
    }).sort(function(a,b){ return a.cliente.localeCompare(b.cliente) || a.creditoId.localeCompare(b.creditoId) || a.cuota - b.cuota; });
  }

  function simular(datos, periodo, hoy, corte, motor, plan){
    var desde = periodo + '-01', hasta = plan.ultimoDia(periodo), porCredito = new Map();
    (datos.pagos || []).forEach(function(p){
      if(!p) return;
      var id = String(p.cred || p.creditoId || '');
      if(!porCredito.has(id)) porCredito.set(id, []);
      porCredito.get(id).push(p);
    });
    var documentos = [], revision = [];
    (datos.creds || []).forEach(function(c){
      if(!c || c.eliminado || ['cancelado','rechazado','pendiente_revision'].includes(c.estado)) return;
      var id = String(c.id), pagos = porCredito.get(id) || [];
      if(!pagos.some(function(p){ return plan.pagoVivo(p) && p.fecha >= desde && String(p.fecha).slice(0,10) <= hasta; })) return;
      // El ledger necesita los cobros anteriores para saber a qué cuota corresponde cada abono.
      var normalizados = pagos.filter(function(p){ return String(p.fecha || '').slice(0,10) <= hoy; }).map(function(p){ return Object.assign({}, p, { cred:id }); });
      try {
        var ledger = motor.generarEstadoCredito(c, normalizados, { today:hoy });
        var resultado = plan.planearFacturas({ credito:c, pagos:normalizados, ledger:ledger, desde:desde, hoy:hoy, corte:corte });
        resultado.facturas.forEach(function(d,i){ documentos.push(Object.assign({}, d, { id: id + '/' + i, cliente:c.cli || '' })); });
      } catch(e){ revision.push({ creditoId:id, cliente:c.cli || '', motivo:e.message }); }
    });
    return { documentos:documentos, revision:revision };
  }

  return { resumir:resumir, simular:simular, estadoAsiento:estadoAsiento };
})();

if(typeof module !== 'undefined' && module.exports) module.exports = ImprentaControl;
