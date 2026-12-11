'use strict';

const path = require('node:path');
const { createHash } = require('node:crypto');
const { cargarMotor, prepararFactura } = require('./imprenta-fiscal');

const AJUSTES = 'imprentaAutomatica/ajustes';
const CREDITOS = 'imprentaAutoCreditos';
const FACTURAS = 'imprentaAutoFacturas';
const CONTROL = 'imprentaAutoControl';
const fecha = /^\d{4}-\d{2}-\d{2}$/;
const minutos = n => n * 60000;
const huella = valor => createHash('sha256').update(JSON.stringify(valor)).digest('hex');
const valor = doc => doc.exists ? doc.data() : {};
const idCredito = p => String((p && (p.cred || p.creditoId)) || '');
const mensajeError = err => String(err.message || err).slice(0, 300);

function habilitado(config, creditoId) {
  return config.activo === true && ['simulacion', 'demo'].includes(config.modo) && fecha.test(config.desde || '')
    && Array.isArray(config.creditos) && config.creditos.includes(creditoId)
    && (config.modo !== 'demo' || (config.datosPrueba === true && config.fichaPrueba && Number.isSafeInteger(config.numeroInicial) && config.numeroInicial > 0));
}

function huellaPago(pago) {
  return huella([pago.fecha, pago.monto, pago.tasaBs, pago.montoBs, pago.moneda, pago.cuenta, pago.metodo, pago.referencia]);
}

function horaCaracas(ahora) {
  const caracas = new Date(ahora.getTime() - minutos(240));
  const hora = caracas.getUTCHours();
  const dos = n => String(n).padStart(2, '0');
  return `${dos(hora % 12 || 12)}:${dos(caracas.getUTCMinutes())}:${dos(caracas.getUTCSeconds())} ${hora < 12 ? 'am' : 'pm'}`;
}

function crearImprentaAutomatica({ db, proveedor, reloj = () => new Date(), motor = cargarMotor(path.resolve(__dirname, '../logic')) }) {
  const { planearFacturas, diaCaracas, fechaCorte, pagoVivo } = motor.ImprentaPlan;
  async function numeradosExistentes(tx, desde, hoy) {
    const anios = [];
    for (let a = Number(desde.slice(0, 4)); a <= Number(hoy.slice(0, 4)); a++) anios.push(a);
    const snaps = await Promise.all(anios.map(a => tx.get(db.doc(`contadores/facturas2-${a}`))));
    return Object.assign({}, ...snaps.map(s => valor(s).nros || {}));
  }

  async function preparar(creditoId) {
    const ahora = reloj();
    const hoy = diaCaracas(ahora);
    const hora = horaCaracas(ahora);
    const corte = fechaCorte(ahora);
    const listos = await db.runTransaction(async tx => {
      const config = valor(await tx.get(db.doc(AJUSTES)));
      if (!habilitado(config, creditoId) || config.desde > hoy) return;
      const ref = db.collection(CREDITOS).doc(`${config.modo}-${creditoId}`);
      const [snapCredito, estado, porCred, porCreditoId, cuentasSnap, imprentaSnap, numerados, secuencia] = await Promise.all([
        tx.get(db.collection('creditos').doc(creditoId)), tx.get(ref),
        tx.get(db.collection('pagos').where('cred', '==', creditoId)),
        tx.get(db.collection('pagos').where('creditoId', '==', creditoId)),
        tx.get(db.doc('config/cuentasBanc')), tx.get(db.doc('config/imprenta')),
        numeradosExistentes(tx, config.desde, hoy), tx.get(db.doc('imprentaAutomatica/secuenciaDemo'))
      ]);
      const credito = Object.assign({}, valor(snapCredito), { id: creditoId });
      const guardado = valor(estado);
      const consumidas = guardado.consumidas || {};
      const pagos = Array.from(new Map([...porCred.docs, ...porCreditoId.docs].map(s => [s.id, { ...s.data(), id: s.id, cred: creditoId }])).values());
      const vigentes = new Map(pagos.map(p => [p.id, p]));
      const registrarRevision = (mensaje, reintentar = false) => tx.set(ref, { estado: 'requiere_revision', mensaje, actualizado: ahora,
        siguienteCorte: null, revisarEn: reintentar ? new Date(ahora.getTime() + minutos(30)) : null }, { merge: true });
      if (!snapCredito.exists || credito.eliminado || ['rechazado', 'cancelado', 'pendiente_revision'].includes(credito.estado)) {
        if (estado.exists) registrarRevision('El crédito dejó de estar disponible.');
        return;
      }
      if (Object.values(consumidas).some(p => !pagoVivo(vigentes.get(p.pagoId)) || huellaPago(vigentes.get(p.pagoId)) !== p.huella)) {
        registrarRevision('Cambió un cobro que ya tenía importes reservados.');
        return;
      }

      let plan;
      try {
        const ledger = motor.CreditoLedger.generarEstadoCredito(credito, pagos, { today: hoy });
        plan = planearFacturas({ credito, pagos, ledger, desde: config.desde, hoy, corte, consumidas, numerados });
        if (plan.facturas.length && Array.isArray(credito.cargos) && credito.cargos.some(x => x && !x.eliminado)) {
          throw new Error('Revisar el reparto de los cargos extra de este crédito.');
        }
      } catch (err) { registrarRevision(mensajeError(err)); return; }

      const siguienteCorte = plan.siguienteCorte ? new Date(`${plan.siguienteCorte}T23:59:59.999-04:00`) : null;
      if (!plan.facturas.length) {
        tx.set(ref, { estado: plan.siguienteCorte ? 'abono_en_espera' : 'al_dia', actualizado: ahora, siguienteCorte, revisarEn: null, mensaje: '' }, { merge: true });
        return;
      }

      const clienteId = credito.clienteId == null ? credito.cliId : credito.clienteId;
      const ficha = clienteId == null ? {} : valor(await tx.get(db.collection('clientes').doc(String(clienteId))));
      const cuentas = valor(cuentasSnap).lista || [];
      const fiscal = Object.assign({}, valor(imprentaSnap), config);
      const diasTasa = new Set();
      for (const g of plan.facturas) for (const p of g.partes) {
        for (let delta = -7; delta <= 4; delta++) diasTasa.add(motor._tasasMasDias(p.fecha, delta));
      }
      const tasas = Object.fromEntries((await Promise.all(Array.from(diasTasa).map(d => tx.get(db.collection('tasas').doc(d)))))
        .filter(d => d.exists).map(d => [d.id, d.data()]));

      const nuevos = {};
      const docs = [];
      const inicio = Number(valor(secuencia).ultimo || 0);
      let ultimo = config.modo === 'demo' ? Math.max(inicio, config.numeroInicial - 1) : Number(guardado.ultimo || 0);
      try {
        for (const grupo of plan.facturas) {
          const id = huella([config.modo, creditoId, grupo.fecha, grupo.partes.map(x => x.id).sort()]);
          const numero = String(ultimo + 1).padStart(10, '0');
          const fiscalFicha = config.modo === 'demo' ? config.fichaPrueba : ficha;
          const fiscalCredito = config.modo === 'demo' ? { ...credito, id: 'PRUEBA-' + id.slice(0, 12), cli: 'CLIENTE DE PRUEBA' } : credito;
          const r = prepararFactura(motor, { grupo, credito: fiscalCredito, pagos, aplicaciones: plan.aplicaciones, ficha: fiscalFicha,
            cuentas, tasas, config: fiscal, hoy, hora, numero, transaccion: id.slice(0, 45) });
          if (r) ultimo++;
          for (const parte of grupo.partes) nuevos[parte.id] = { ...parte, huella: huellaPago(vigentes.get(parte.pagoId)), facturaId: id };
          docs.push({ id, creditoId, motivo: grupo.motivo, fecha: grupo.fecha, partes: grupo.partes, cobrado: grupo.centavos / 100, numero: r ? numero : '',
            estado: !r ? 'solo_capital' : config.modo === 'simulacion' ? 'simulada' : 'pendiente', modo: config.modo,
            documento: r ? r.documento : null, resumen: r ? r.resumen : null, lineas: r ? r.lineas : [],
            creado: ahora, siguienteIntento: config.modo === 'demo' && r ? ahora : null });
        }
      } catch (err) { registrarRevision(mensajeError(err), /tasa verificada/.test(mensajeError(err))); return; }

      for (const d of docs) {
        tx.create(db.collection(FACTURAS).doc(d.id), d);
        tx.create(db.collection(CONTROL).doc(d.id), { id:d.id, creditoId, cliente:credito.cli || '', motivo:d.motivo,
          fecha:d.fecha, partes:d.partes, numero:d.numero, estado:d.estado, modo:d.modo, numeroControl:'',
          resumen:d.resumen ? { bs:d.resumen.bs } : null });
      }
      if (ultimo > inicio && config.modo === 'demo') tx.set(secuencia.ref, { ultimo });
      tx.set(ref, { consumidas: nuevos, estado: siguienteCorte ? 'abono_en_espera' : 'al_dia', mensaje: '', actualizado: ahora,
        ultimo, siguienteCorte, revisarEn: null }, { merge: true });
      return docs.filter(d => d.estado === 'pendiente').map(d => db.collection(FACTURAS).doc(d.id));
    });
    for (const ref of listos || []) await procesar(ref);
  }

  async function procesar(ref) {
    const ahora = reloj();
    const d = await db.runTransaction(async tx => {
      const [ajustes, snap] = await Promise.all([tx.get(db.doc(AJUSTES)), tx.get(ref)]);
      const documento = valor(snap);
      const config = valor(ajustes);
      if (!habilitado(config, documento.creditoId) || config.modo !== 'demo' || documento.modo !== 'demo') return null;
      if (!documento.siguienteIntento || documento.siguienteIntento.toMillis() > ahora.getTime()) return null;
      const estadoCredito = valor(await tx.get(db.collection(CREDITOS).doc(`${config.modo}-${documento.creditoId}`)));
      if (estadoCredito.estado === 'requiere_revision' && documento.estado === 'pendiente') {
        tx.update(ref, { estado: 'requiere_revision', siguienteIntento: null, mensaje: 'Se está revisando el crédito.' });
        tx.update(db.collection(CONTROL).doc(ref.id), { estado:'requiere_revision' });
        return null;
      }
      const consulta = documento.estado !== 'pendiente';
      // La reserva queda guardada antes del envío. Tras una caída del proceso,
      // el siguiente intento consulta el mismo documento, sin volver a enviarlo.
      tx.update(ref, { estado: consulta ? 'por_confirmar' : 'enviando', siguienteIntento: new Date(ahora.getTime() + minutos(5)) });
      return { ...documento, consulta };
    });
    if (!d) return;
    let resultado;
    try { resultado = await (d.consulta ? proveedor.consultar(d) : proveedor.emitir(d)); }
    catch { resultado = { estado: 'por_confirmar', mensaje: 'La imprenta no respondió. Se consultará el mismo número.' }; }
    const verificacion = (d.verificaciones || 0) + (d.consulta ? 1 : 0);
    const seguirConsultando = resultado.estado === 'por_confirmar' && verificacion < 12;
    const estado = seguirConsultando ? 'por_confirmar' : resultado.estado === 'por_confirmar' ? 'requiere_revision' : resultado.estado;
    const numeroControl = resultado.numeroControl || '';
    const lote = db.batch();
    lote.update(ref, { estado, verificaciones: verificacion, numeroControl, mensaje: resultado.mensaje || '',
      siguienteIntento: seguirConsultando ? new Date(ahora.getTime() + minutos(5)) : null, actualizado: ahora });
    lote.update(db.collection(CONTROL).doc(ref.id), { estado, numeroControl });
    await lote.commit();
  }

  async function pagoCambiado(antes, despues) {
    const creditos = new Set([antes, despues].filter(pagoVivo).map(idCredito).filter(Boolean));
    for (const id of creditos) await preparar(id);
  }

  async function revisarPendientes() {
    const ahora = reloj();
    const config = valor(await db.doc(AJUSTES).get());
    const corte = fechaCorte(ahora);
    for (const id of Array.isArray(config.creditos) ? config.creditos : []) {
      if (!habilitado(config, id)) continue;
      const estado = valor(await db.collection(CREDITOS).doc(`${config.modo}-${id}`).get());
      if ((estado.siguienteCorte && diaCaracas(estado.siguienteCorte.toDate()) <= corte)
          || (estado.revisarEn && estado.revisarEn.toMillis() <= ahora.getTime())) await preparar(id);
    }
    if (config.modo !== 'demo' || config.activo !== true) return;
    const cola = await db.collection(FACTURAS).where('siguienteIntento', '<=', ahora).orderBy('siguienteIntento').limit(20).get();
    for (const doc of cola.docs) await procesar(doc.ref);
  }

  return { preparar, pagoCambiado, revisarPendientes };
}

module.exports = { crearImprentaAutomatica };
