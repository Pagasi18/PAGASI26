'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Los módulos originales son scripts clásicos del navegador. Se cargan en un
// contexto propio para ejecutar el mismo reparto y el mismo formato fiscal.
function cargarMotor(directorio) {
  const motor = vm.createContext({});
  for (const archivo of ['credito-ledger', 'contratos-protect', 'metodologia', 'tasas', 'quickbooks', 'imprenta-plan', 'imprenta']) {
    const ruta = path.join(directorio, archivo + '.js');
    vm.runInContext(fs.readFileSync(ruta, 'utf8'), motor, { filename: ruta });
  }
  return motor;
}

function prepararFactura(motor, { grupo, credito, pagos, aplicaciones, ficha, cuentas, tasas, config, hoy, hora, numero, transaccion }) {
  const porPago = new Map(pagos.map(p => [String(p.id), p]));
  const porAplicacion = new Map();
  const monedas = new Set();
  for (const id of new Set(grupo.partes.map(x => x.pagoId))) {
    const pago = porPago.get(id);
    const esBs = motor.imprentaEsBs(pago, cuentas);
    monedas.add(esBs);
    const valor = Number(pago.monto);
    const igtf = motor.imprentaIgtf(valor, esBs, pago.fecha, config.igtfDesde || '');
    const reparto = motor.qbPartirPago(credito, Math.round((valor - igtf) * 100) / 100);
    const conceptos = Object.fromEntries(['amortizacion', 'intereses', 'protect', 'servicios'].map(k => [k, Math.round((reparto[k] || 0) * 100)]));
    conceptos.igtf = Math.round(igtf * 100);
    for (const parte of motor.ImprentaPlan.repartirAplicaciones(aplicaciones.get(id), conceptos)) porAplicacion.set(parte.id, parte);
  }
  if (monedas.size > 1) throw new Error('El grupo tiene cobros en bolívares y divisas. Requiere revisión de las formas de pago.');
  const dinero = {};
  for (const parte of grupo.partes) {
    for (const [k, monto] of Object.entries(porAplicacion.get(parte.id).conceptos)) dinero[k] = (dinero[k] || 0) + monto;
  }
  const lineas = motor.qbLineas(Object.fromEntries(Object.entries(dinero).map(([k, monto]) => [k, monto / 100])));
  if (!lineas.some(l => l.k !== 'cartera' && l.k !== 'igtf' && l.monto > 0)) return null;
  const ultimo = grupo.partes.reduce((a, b) => (a.fecha + a.pagoId >= b.fecha + b.pagoId ? a : b));
  const pago = porPago.get(ultimo.pagoId);
  const esBs = motor.imprentaEsBs(pago, cuentas);
  const tasa = motor.imprentaTasaCobro(pago, tasas, hoy, esBs);
  if (!tasa || tasa.aproximada) throw new Error('Falta una tasa verificada para el último cobro del grupo.');
  if (motor.imprentaFechaEmision(grupo.fecha, hoy) !== grupo.fecha) throw new Error('La fecha del corte está fuera del rango de la imprenta.');

  const d = { numero, pagoId: transaccion, cred: String(credito.id), fecha: ultimo.fecha,
    cobrado: grupo.centavos / 100, lineas, cuotas: Array.from(new Set(grupo.partes.map(p => p.cuota))).sort((a, b) => a - b) };
  const r = motor.imprentaDocumento({ d, pago, ficha, nombreCredito: credito.cli, tasa: tasa.tasa,
    esBs, fechaEmision: grupo.fecha, hora, serie: config.serie, correoRespaldo: config.correoPruebas || config.correoRespaldo || motor.IMPRENTA_CORREO_RESPALDO });
  if (!r.documento || r.avisos.length) throw new Error(r.avisos.join(' · '));
  return { documento: JSON.parse(JSON.stringify(r.documento)), resumen: r.resumen, lineas: JSON.parse(JSON.stringify(lineas)) };
}

module.exports = { cargarMotor, prepararFactura };
