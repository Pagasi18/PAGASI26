var ImprentaPlan = (function(){
'use strict';

const centavos = valor => Math.round(Number(valor) * 100);
const fechaDe = pago => String(pago.fecha || '').slice(0, 10);
const diaCaracas = (ahora = new Date()) => new Date(ahora.getTime() - 4 * 3600000).toISOString().slice(0, 10);
const ultimoDia = mes => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);

function fechaCorte(ahora = new Date()) {
  const dia = diaCaracas(ahora);
  return new Date(Date.parse(dia.slice(0, 8) + '01T00:00:00Z') - 86400000).toISOString().slice(0, 10);
}

function pagoVivo(p) {
  return p && p.estado === 'confirmado' && !p.eliminado && !p.esInicial && p.tipoOperacion !== 'inicial_credito';
}

// Completar una cuota y facturar lo cobrado son estados distintos. Las aplicaciones
// de los cobros anteriores siguen contando para la cuota incluso si ya se facturaron.
function planearFacturas({ credito, pagos, ledger, desde, hoy, corte, consumidas = {}, numerados = {}, admitidos }) {
  const porPago = new Map(pagos.map(p => [String(p.id), p]));
  const aplicaciones = new Map();
  const montosPorPago = new Map();
  for (const cuota of ledger.cuotas) {
    let pagado = 0;
    for (const aplicacion of cuota.aplicaciones) {
      if (aplicacion.tipo === 'descuento_liquidacion') continue;
      const id = String(aplicacion.pagoId);
      const pago = porPago.get(id);
      const importe = centavos(aplicacion.monto);
      if (!pago || !(importe > 0)) throw new Error('Aplicación de cuota sin un cobro identificable.');
      pagado += importe;
      const parte = { id: `${id}:${cuota.numero}`, pagoId: id, cuota: cuota.numero,
        fecha: fechaDe(pago), centavos: importe, vence: cuota.fechaVence,
        centavosCuota: centavos(cuota.monto), saldoCuota: Math.max(0, centavos(cuota.monto) - pagado),
        completa: pagado >= centavos(cuota.monto) };
      montosPorPago.set(id, (montosPorPago.get(id) || 0) + importe);
      if (!aplicaciones.has(id)) aplicaciones.set(id, []);
      aplicaciones.get(id).push(parte);
    }
  }

  const vigentes = new Map(Array.from(aplicaciones.values()).flat().map(parte => [parte.id, parte]));
  for (const [id, anterior] of Object.entries(consumidas)) {
    const presente = vigentes.get(id);
    if (!presente || !pagoVivo(porPago.get(presente.pagoId)) || presente.centavos !== anterior.centavos || presente.fecha !== anterior.fecha) {
      throw new Error('Cambió una aplicación ya reservada. Requiere conciliación con Imprenta.');
    }
  }

  const elegible = p => pagoVivo(p) && fechaDe(p) >= desde && fechaDe(p) <= hoy && !numerados[p.id] && (!admitidos || Object.hasOwn(admitidos, p.id));
  const excepciones = [];
  for (const pago of pagos.filter(elegible)) {
    const registro = [pago.creadoEn, pago.confirmadoEn].filter(Boolean).sort().pop();
    const mesRegistro = registro && !isNaN(Date.parse(registro)) ? diaCaracas(new Date(registro)).slice(0, 7) : '';
    if (fechaDe(pago) <= corte && mesRegistro && mesRegistro > fechaDe(pago).slice(0, 7)) {
      throw new Error('Revisar un cobro confirmado después del cierre de su mes.');
    }
    if (pago.tipo === 'liquidacion' || pago.referencia === 'LIQ-ANT' || (montosPorPago.get(String(pago.id)) || 0) !== centavos(pago.monto)) {
      excepciones.push(String(pago.id));
    }
  }
  if (excepciones.length) throw new Error(`Revisar cobros con liquidación o importe sin aplicar: ${excepciones.join(', ')}.`);

  const pendientes = new Map();
  const facturas = [];
  const reservar = (motivo, fecha, partes) => {
    if (!partes.length) return;
    facturas.push({ creditoId: String(credito.id), motivo, fecha, partes,
      centavos: partes.reduce((total, parte) => total + parte.centavos, 0) });
  };
  const cerrar = limite => {
    const porMes = new Map();
    for (const [cuota, partes] of pendientes) {
      const quedan = [];
      for (const parte of partes) {
        const fecha = ultimoDia(parte.fecha.slice(0, 7));
        if (fecha > limite) { quedan.push(parte); continue; }
        if (!porMes.has(fecha)) porMes.set(fecha, []);
        porMes.get(fecha).push(parte);
      }
      if (quedan.length) pendientes.set(cuota, quedan);
      else pendientes.delete(cuota);
    }
    for (const [fecha, partes] of Array.from(porMes).sort(([a], [b]) => a.localeCompare(b))) reservar('cierre', fecha, partes);
  };

  // Mismo orden del ledger. El cierre se aplica incluso si el primer cobro del
  // mes siguiente llega antes de que se ejecute el proceso programado.
  let mes = '';
  for (const pago of pagos.filter(p => pagoVivo(p) && fechaDe(p) <= hoy).sort((a, b) => fechaDe(a).localeCompare(fechaDe(b)) || String(a.id).localeCompare(String(b.id)))) {
    const fecha = fechaDe(pago);
    const mesPago = fecha.slice(0, 7);
    if (mes && mes !== mesPago) cerrar(new Date(Date.parse(mesPago + '-01T00:00:00Z') - 86400000).toISOString().slice(0, 10));
    mes = mesPago;
    const completas = [];
    for (const parte of aplicaciones.get(String(pago.id)) || []) {
      if (elegible(pago) && !consumidas[parte.id]) {
        if (!pendientes.has(parte.cuota)) pendientes.set(parte.cuota, []);
        pendientes.get(parte.cuota).push(parte);
      }
      if (!parte.completa || !pendientes.has(parte.cuota)) continue;
      completas.push(...pendientes.get(parte.cuota));
      pendientes.delete(parte.cuota);
    }
    reservar('cuota', fecha, completas);
  }
  cerrar(corte);
  const enEspera = Array.from(pendientes.values()).flat();
  return { facturas, aplicaciones, siguienteCorte: enEspera.length ? ultimoDia(enEspera[0].fecha.slice(0, 7)) : '' };
}

// Reparte el importe fiscal de un cobro entre sus aplicaciones conservando
// tanto los centavos por cuota como los centavos de cada concepto del pago.
function repartirAplicaciones(partes, conceptos) {
  const clases = Object.keys(conceptos);
  let saldo = partes.reduce((total, parte) => total + parte.centavos, 0);
  const restante = clases.map(k => conceptos[k]);
  if (restante.some(n => !Number.isSafeInteger(n) || n < 0) || restante.reduce((a, b) => a + b, 0) !== saldo) {
    throw new Error('Los conceptos contables no cuadran con el cobro.');
  }
  return partes.map(parte => {
    const exactas = restante.map(valor => saldo ? valor * parte.centavos / saldo : 0);
    const montos = exactas.map(Math.floor);
    const faltan = parte.centavos - montos.reduce((a, b) => a + b, 0);
    const porResiduo = clases.map((_, i) => i).sort((a, b) => (exactas[b] - montos[b]) - (exactas[a] - montos[a]));
    for (const i of porResiduo.slice(0, faltan)) montos[i]++;
    saldo -= parte.centavos;
    return Object.assign({}, parte, { conceptos: Object.fromEntries(clases.map((k, i) => {
      restante[i] -= montos[i];
      return [k, montos[i]];
    })) });
  });
}

return { planearFacturas, diaCaracas, fechaCorte, pagoVivo, repartirAplicaciones, ultimoDia };
})();

if(typeof module !== "undefined" && module.exports) module.exports = ImprentaPlan;
