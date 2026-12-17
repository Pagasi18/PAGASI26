'use strict';

// Solo para borradores de producción que nunca salieron hacia la imprenta.
// Las referencias y los importes se obtienen del servidor dentro de la misma
// transacción que vuelve a planificar las cuotas. El panel solo confirma qué vio.
function exigir(ok, mensaje, status = 409) {
  if (!ok) throw Object.assign(new Error(mensaje), { status });
}
const soloAdmin = 'Solo un administrador activo de PAGASI 26 puede retirar este pago.';
const revisar = 'La reserva cambió o requiere conciliación. Revisa el pago en Imprenta.';
const enviado = 'La factura ya tiene número o inició el envío. Revisa su estado en Imprenta antes de corregir el pago.';
function solicitudBaja(quien, datos) {
  exigir(quien?.empresa === '26' && quien.admin === true && quien.uid, soloAdmin, 403);
  const { id, cred, fecha, monto, referencia, razon } = datos;
  exigir(typeof id === 'string' && /^PAG-[a-zA-Z0-9_-]{1,100}$/.test(id) &&
    typeof cred === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(cred) &&
    typeof fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fecha) && Number.isFinite(monto) && monto > 0 &&
    typeof referencia === 'string' && typeof razon === 'string' && razon.trim() && razon.length <= 500,
    'Verifica el pago y el motivo de la eliminación.', 400);
  return { uid: quien.uid, id, cred, fecha, monto, referencia, razon: razon.trim() };
}

async function revisarBaja({ db, tx, solicitud, ahora, credito, estado, guardado, snaps, pagos, numerados, huellaPago }) {
  const { uid, id, cred } = solicitud;
  const original = snaps.find(s => s.id === id);
  const p = original?.data();
  exigir(p && !p.eliminado && p.estado === 'confirmado' && p.id === id && p.cred === cred &&
    (!p.creditoId || p.creditoId === cred) && p.fecha === solicitud.fecha && Number(p.monto) === solicitud.monto &&
    String(p.referencia || '') === solicitud.referencia, 'Ese pago cambió o ya fue eliminado. Recarga la pantalla.');
  exigir(!p.esInicial && p.tipoOperacion !== 'inicial_credito' && p.tipo !== 'liquidacion' && p.referencia !== 'LIQ-ANT' &&
    !credito.eliminado && ['activo','mora','completado'].includes(credito.estado) && !credito.descuentoLiquidacion &&
    guardado.creditoId === cred && guardado.admitidos?.[id] && guardado.estado !== 'requiere_revision', revisar);
  exigir(!numerados[id], enviado);

  const [usuario, reserva, global, facturas, control, movimientos, plan] = await Promise.all([
    tx.get(db.collection('usuarios').doc(uid)), tx.get(db.collection('imprentaAutoPagos').doc(id)),
    tx.get(db.doc('imprentaAutomatica/estado')),
    tx.get(db.collection('imprentaAutoFacturas').where('creditoId','==',cred)),
    tx.get(db.collection('imprentaAutoControl').where('creditoId','==',cred)),
    tx.get(db.collection('movimientos').where('conceptoPago','==',id)), tx.get(db.doc('config/plan'))
  ]);
  const u = usuario.data();
  exigir(u && ['Administrador','admin'].includes(u.rol) && !u.suspendido && !u.eliminado && u.estado !== 'suspendido', soloAdmin, 403);
  exigir(reserva.data()?.reservado === true && reserva.data().creditoId === cred && global.exists, revisar);
  const contiene = d => d.get('modo') === 'produccion' && d.get('partes').some(x => x.pagoId === id);
  const afectados = facturas.docs.filter(contiene), controles = control.docs.filter(contiene);
  exigir(afectados.length && controles.length === afectados.length, revisar);
  const anteriores = guardado.consumidas || {}, restantes = { ...anteriores }, liberar = new Set();
  const parejas = afectados.map(f => {
    const c = controles.find(d => d.id === f.id);
    exigir(c && c.get('id') === f.id && f.get('id') === f.id, revisar);
    exigir([f,c].every(d => d.get('estado') === 'pendiente' && !d.get('numero') && !d.get('numeroControl')) &&
      !f.get('verificaciones') && !f.get('actualizado') && global.get('enCurso') !== f.id, enviado);
    const partes = f.get('partes');
    exigir(partes.length === c.get('partes').length, revisar);
    for (const parte of partes) {
      const a = anteriores[parte.id];
      const igual = x => x && x.id === parte.id && x.pagoId === parte.pagoId && x.cuota === parte.cuota && x.centavos === parte.centavos;
      const pago = pagos.find(x => x.id === parte.pagoId);
      exigir(igual(a) && a.facturaId === f.id && c.get('partes').some(igual) &&
        pago && !pago.eliminado && a.huella === huellaPago(pago) && !numerados[pago.id], revisar);
      delete restantes[parte.id];
      liberar.add(parte.pagoId);
    }
    return { f, c };
  });
  for (const parte of Object.values(restantes)) {
    exigir(parte.pagoId !== id && !afectados.some(f => f.id === parte.facturaId), revisar);
    liberar.delete(parte.pagoId);
  }
  exigir(movimientos.size === 1, 'Revisa el vínculo del pago con su depósito en Cuentas.');
  const mov = movimientos.docs[0], m = mov.data();
  exigir(m.tipo === 'deposito' && Number(m.monto) === Number(p.monto) && m.fecha === p.fecha &&
    (!m.creditoId || m.creditoId === cred) && (!m.conceptoCredito || m.conceptoCredito === cred) &&
    (!m.referencia || !p.referencia || m.referencia === p.referencia), 'El depósito vinculado no coincide con el pago. Revisa Cuentas.');

  const baja = { eliminado:true, eliminadoModo:'completo', mantenerEnAmortizacion:false, eliminadoEn:ahora.toISOString(),
    eliminadoPor:u.nombre || 'Administrador', eliminadoPorUid:uid, eliminadoRazon:solicitud.razon };
  Object.assign(pagos.find(x => x.id === id), baja);
  const reglas = plan.data() || {};
  return {
    restantes, diasGracia: reglas.diasGracia ?? reglas.gracia ?? 5,
    guardar(ledger, hoy) {
      exigir(ledger.totalCuotas > 0 && ledger.cuotaBase > 0, revisar);
      const vence = ledger.cuotas[ledger.cuotasPagadas]?.fechaVence;
      const mora = vence ? Math.max(0, Math.round((Date.parse(hoy) - Date.parse(vence)) / 86400000)) : 0;
      const cambios = { pagado:ledger.cuotasPagadas, saldoProxCuota:ledger.saldoProxCuota, mora, estado:ledger.estado,
        fechaCompletado:ledger.estado === 'completado' ? credito.fechaCompletado || hoy : null,
        pagosRegistrados:ledger.aplicaciones.map(a => ({ pagoId:a.pagoId, cuota:a.cuota, fecha:a.fecha, montoPagado:a.monto, tipo:a.tipo })) };
      if (mora || credito.estado === 'mora') cambios.tuvoMoraHistorica = true;
      const log = db.collection('logs').doc();
      tx.update(original.ref, baja);
      tx.update(db.collection('creditos').doc(cred), cambios);
      // Un intento antiguo podía haber retirado ya el depósito. Conservar en ese caso su auditoría original.
      if (!m.eliminado) tx.update(mov.ref, baja);
      for (const { f, c } of parejas) {
        // Conservar ambos originales fuera de la cola. La clave de un borrador es
        // determinista y se puede volver a usar si se restaura el pago.
        tx.create(db.collection('imprentaAutoRetiros').doc(log.id).collection('borradores').doc(f.id),
          { factura:f.data(), control:c.data(), pagoId:id, retiradoEn:ahora, uid });
        tx.delete(f.ref);
        tx.delete(c.ref);
      }
      tx.update(estado.ref, { consumidas:restantes });
      for (const pid of liberar) tx.update(db.collection('imprentaAutoPagos').doc(pid), { reservado:false });
      tx.create(log, { id:log.id, timestamp:baja.eliminadoEn, uid, userName:baja.eliminadoPor, action:'pago_eliminado_reservado',
        modulo:'pagos', target:id, detalle:{ credito:cred, monto:p.monto, razon:baja.eliminadoRazon,
          movimiento:mov.id, yaRetirado:!!m.eliminado, borradores:afectados.map(f => f.id) } });
      return { baja, cambios, movId:m.eliminado ? null : mov.id };
    }
  };
}

module.exports = { exigir, solicitudBaja, revisarBaja };
