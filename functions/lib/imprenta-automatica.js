'use strict';

const path = require('node:path');
const { createHash } = require('node:crypto');
const { cargarMotor, prepararFactura } = require('./imprenta-fiscal');

const { exigir, solicitudBaja, revisarBaja } = require('./baja-pago-reservado');

const AJUSTES = 'imprentaAutomatica/ajustes';
const ESTADO = 'imprentaAutomatica/estado';
const SOLICITUD = 'imprentaAutomatica/solicitud';
const CORRELATIVO = 'contadores/facturas2';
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
  return config.activo === true && ['simulacion', 'demo', 'produccion'].includes(config.modo) && fecha.test(config.desde || '')
    && (Array.isArray(config.creditos) ? config.creditos.includes(creditoId) : config.modo === 'produccion')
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

function crearImprentaAutomatica({ db, proveedor, reloj = () => new Date(), cargarTasas = async () => ({}), motor = cargarMotor(path.resolve(__dirname, '../logic')) }) {
  const { planearFacturas, diaCaracas, fechaCorte, pagoVivo } = motor.ImprentaPlan;
  async function numeradosExistentes(tx, hoy) {
    const anios = [];
    for (let a = 2026; a <= Number(hoy.slice(0, 4)); a++) anios.push(a);
    const snaps = await Promise.all(anios.map(a => tx.get(db.doc(`contadores/facturas2-${a}`))));
    return Object.assign({}, ...snaps.map(s => valor(s).nros || {}));
  }

  async function eliminarReservado(quien, datos) {
    const solicitud = solicitudBaja(quien, datos);
    return preparar(solicitud.cred, null, solicitud);
  }

  async function preparar(creditoId, entrada, baja) {
    const ahora = reloj();
    const hoy = diaCaracas(ahora);
    const hora = horaCaracas(ahora);
    const corte = fechaCorte(ahora);
    const listos = await db.runTransaction(async tx => {
      const config = valor(await tx.get(db.doc(AJUSTES)));
      if (baja) exigir(config.modo === 'produccion' && habilitado(config, creditoId) && config.desde <= hoy,
        'La emisión automática no está activa para este crédito. Revisa Imprenta.');
      if (!habilitado(config, creditoId) || config.desde > hoy) return;
      const real = config.modo === 'produccion';
      const ref = db.collection(CREDITOS).doc(`${config.modo}-${creditoId}`);
      const [snapCredito, estado, porCred, porCreditoId, cuentasSnap, imprentaSnap, numerados, secuencia] = await Promise.all([
        tx.get(db.collection('creditos').doc(creditoId)), tx.get(ref),
        tx.get(db.collection('pagos').where('cred', '==', creditoId)),
        tx.get(db.collection('pagos').where('creditoId', '==', creditoId)),
        tx.get(db.doc('config/cuentasBanc')), tx.get(db.doc('config/imprenta')),
        numeradosExistentes(tx, hoy), tx.get(db.doc('imprentaAutomatica/secuenciaDemo'))
      ]);
      const credito = Object.assign({}, valor(snapCredito), { id: creditoId });
      const guardado = valor(estado);
      const snaps = Array.from(new Map([...porCred.docs, ...porCreditoId.docs].map(s => [s.id, s])).values());
      const pagos = snaps.map(s => ({ ...s.data(), id: s.id, cred: creditoId }));
      if (baja) exigir(valor(imprentaSnap).ambiente === 'produccion', 'Revisa la configuración de Imprenta.');
      const retiro = baja && await revisarBaja({ db, tx, solicitud:baja, ahora, credito, estado, guardado, snaps, pagos, numerados, huellaPago });
      const consumidas = retiro ? retiro.restantes : guardado.consumidas || {};
      const vigentes = new Map(pagos.map(p => [p.id, p]));
      const admitidos = { ...guardado.admitidos };
      const nuevosAdmitidos = {};
      if (real) {
        if (valor(imprentaSnap).ambiente !== 'produccion') return;
        for (const s of snaps) {
          const p = vigentes.get(s.id);
          const confirmadoEn = Math.max(s.createTime.toMillis(), Date.parse(p.confirmadoEn || '') || 0, entrada?.id === s.id ? entrada.en : 0);
          if (confirmadoEn >= config.activadoEn && pagoVivo(p) && String(p.fecha) >= config.desde && !numerados[s.id] && !admitidos[s.id]) {
            admitidos[s.id] = nuevosAdmitidos[s.id] = true;
          }
        }
        if (!Object.keys(admitidos).length) return;
      }
      function guardarAdmisiones() {
        const ids = Object.keys(nuevosAdmitidos);
        if (!ids.length) return;
        tx.set(db.doc(CORRELATIVO + '-' + hoy.slice(0, 4)), { pagosAutomaticos: nuevosAdmitidos }, { merge: true });
        for (const id of ids) tx.set(db.collection('imprentaAutoPagos').doc(id), { creditoId, admitido: ahora }, { merge: true });
      }
      const registrarRevision = (mensaje, reintentar = false) => {
        if (retiro) exigir(false, 'No se puede retirar el cobro sin afectar otra reserva. Revisa el crédito en Imprenta.');
        guardarAdmisiones();
        tx.set(ref, { creditoId, admitidos, estado: 'requiere_revision', mensaje, actualizado: ahora,
          siguienteCorte: null, revisarEn: reintentar ? new Date(ahora.getTime() + minutos(30)) : null }, { merge: true });
      };
      if (!snapCredito.exists || credito.eliminado || ['rechazado', 'cancelado', 'pendiente_revision'].includes(credito.estado)) {
        if (estado.exists) registrarRevision('El crédito dejó de estar disponible.');
        return;
      }
      if (Object.values(consumidas).some(p => !pagoVivo(vigentes.get(p.pagoId)) || huellaPago(vigentes.get(p.pagoId)) !== p.huella)) {
        registrarRevision('Cambió un cobro que ya tenía importes reservados.');
        return;
      }

      let plan, ledger;
      try {
        ledger = motor.CreditoLedger.generarEstadoCredito(credito, pagos, { today: hoy, diasGracia: retiro?.diasGracia });
        plan = planearFacturas({ credito, pagos, ledger, desde: config.desde, hoy, corte, consumidas, numerados, admitidos: real ? admitidos : undefined });
        if (real) {
          const cuotas = new Set(plan.facturas.filter(g => g.motivo === 'cuota').flatMap(g => g.partes.map(p => p.cuota)));
          if ([...plan.aplicaciones].some(([id, partes]) => !admitidos[id] && !numerados[id] && partes.some(p => cuotas.has(p.cuota)))) {
            throw new Error('La cuota incluye un abono previo al inicio automático sin número de factura. Requiere conciliación.');
          }
        }
        if (plan.facturas.length && Array.isArray(credito.cargos) && credito.cargos.some(x => x && !x.eliminado)) {
          throw new Error('Revisar el reparto de los cargos extra de este crédito.');
        }
      } catch (err) { registrarRevision(mensajeError(err)); return; }

      const siguienteCorte = plan.siguienteCorte ? new Date(`${plan.siguienteCorte}T23:59:59.999-04:00`) : null;
      if (!plan.facturas.length) {
        const resultado = retiro && retiro.guardar(ledger, hoy);
        guardarAdmisiones();
        tx.set(ref, { creditoId, admitidos, estado: plan.siguienteCorte ? 'abono_en_espera' : 'al_dia', actualizado: ahora, siguienteCorte, revisarEn: null, mensaje: '' }, { merge: true });
        return resultado;
      }

      const clienteId = credito.clienteId == null ? credito.cliId : credito.clienteId;
      const ficha = clienteId == null ? {} : valor(await tx.get(db.collection('clientes').doc(String(clienteId))));
      const cuentas = valor(cuentasSnap).lista || [];
      const fiscal = Object.assign({}, valor(imprentaSnap), config);
      if (real) { fiscal.serie = ''; delete fiscal.correoPruebas; }
      const diasTasa = new Set();
      for (const g of plan.facturas) for (const p of g.partes) {
        for (let delta = -7; delta <= 4; delta++) diasTasa.add(motor._tasasMasDias(p.fecha, delta));
      }
      const tasas = Object.fromEntries((await Promise.all(Array.from(diasTasa).map(d => tx.get(db.collection('tasas').doc(d)))))
        .filter(d => d.exists).map(d => [d.id, d.data()]));
      if (real) {
        const archivo = await cargarTasas();
        for (const fecha of diasTasa) {
          const oficial = archivo[fecha];
          if (!oficial) continue;
          const campo = tasas[fecha] = { ...tasas[fecha] };
          for (const moneda of ['usd', 'eur']) {
            if (Number(oficial[moneda]) > 1 && (!(Number(campo[moneda]) > 1) || campo[moneda + 'Manual'])) {
              campo[moneda] = oficial[moneda];
              campo[moneda + 'Manual'] = false;
            }
          }
        }
      }

      const nuevos = {};
      const docs = [];
      const inicio = Number(valor(secuencia).ultimo || 0);
      let ultimo = config.modo === 'demo' ? Math.max(inicio, config.numeroInicial - 1) : Number(guardado.ultimo || 0);
      try {
        for (const grupo of plan.facturas) {
          const id = huella([config.modo, creditoId, grupo.fecha, grupo.partes.map(x => x.id).sort()]);
          const numero = real ? '0000000001' : String(ultimo + 1).padStart(10, '0');
          const fiscalFicha = config.modo === 'demo' ? config.fichaPrueba : ficha;
          const fiscalCredito = config.modo === 'demo' ? { ...credito, id: 'PRUEBA-' + id.slice(0, 12), cli: 'CLIENTE DE PRUEBA' } : credito;
          const r = prepararFactura(motor, { grupo, credito: fiscalCredito, pagos, aplicaciones: plan.aplicaciones, ficha: fiscalFicha,
            cuentas, tasas, config: fiscal, hoy, hora, numero, transaccion: id.slice(0, 45) });
          if (r && !real) ultimo++;
          for (const parte of grupo.partes) nuevos[parte.id] = { ...parte, huella: huellaPago(vigentes.get(parte.pagoId)), facturaId: id };
          docs.push({ id, creditoId, motivo: grupo.motivo, fecha: grupo.fecha, partes: grupo.partes, cobrado: grupo.centavos / 100, numero: r && !real ? numero : '',
            estado: !r ? 'solo_capital' : config.modo === 'simulacion' ? 'simulada' : 'pendiente', modo: config.modo,
            documento: r ? r.documento : null, resumen: r ? r.resumen : null, lineas: r ? r.lineas : [],
            creado: ahora, siguienteIntento: config.modo !== 'simulacion' && r ? ahora : null });
        }
      } catch (err) { registrarRevision(mensajeError(err), /tasa verificada/.test(mensajeError(err))); return; }

      const resultado = retiro && retiro.guardar(ledger, hoy);
      guardarAdmisiones();
      for (const d of docs) {
        tx.create(db.collection(FACTURAS).doc(d.id), d);
        tx.create(db.collection(CONTROL).doc(d.id), { id:d.id, creditoId, cliente:credito.cli || '', motivo:d.motivo,
          fecha:d.fecha, partes:d.partes, numero:d.numero, estado:d.estado, modo:d.modo, numeroControl:'',
          resumen:d.resumen ? { bs:d.resumen.bs } : null });
      }
      if (real) {
        const reservados = new Set(docs.filter(d => d.estado === 'pendiente').flatMap(d => d.partes.map(p => p.pagoId)));
        for (const id of reservados) tx.set(db.collection('imprentaAutoPagos').doc(id), { reservado: true }, { merge: true });
      }
      if (ultimo > inicio && config.modo === 'demo') tx.set(secuencia.ref, { ultimo });
      tx.set(ref, { creditoId, consumidas: nuevos, admitidos, estado: siguienteCorte ? 'abono_en_espera' : 'al_dia', mensaje: '', actualizado: ahora,
        ultimo, siguienteCorte, revisarEn: null }, { merge: true });
      if (retiro) return resultado;
      return docs.filter(d => d.estado === 'pendiente').map(d => db.collection(FACTURAS).doc(d.id));
    });
    // La baja solo deja listos los borradores. El proceso habitual se ocupa del envío.
    if (baja) return listos;
    for (const ref of listos || []) await procesar(ref);
  }

  async function procesar(ref) {
    const ahora = reloj();
    const d = await db.runTransaction(async tx => {
      const [ajustes, snap] = await Promise.all([tx.get(db.doc(AJUSTES)), tx.get(ref)]);
      const documento = valor(snap);
      const config = valor(ajustes);
      const real = documento.modo === 'produccion';
      const activa = config.modo === documento.modo && habilitado(config, documento.creditoId);
      if (!real && (!activa || documento.modo !== 'demo')) return null;
      if (!documento.siguienteIntento || documento.siguienteIntento.toMillis() > ahora.getTime()) return null;
      const estadoCredito = valor(await tx.get(db.collection(CREDITOS).doc(`${documento.modo}-${documento.creditoId}`)));
      if (estadoCredito.estado === 'requiere_revision' && documento.estado === 'pendiente') {
        tx.update(ref, { estado: 'requiere_revision', siguienteIntento: null, mensaje: 'Se está revisando el crédito.' });
        tx.update(db.collection(CONTROL).doc(ref.id), { estado:'requiere_revision' });
        return null;
      }
      const consulta = documento.estado !== 'pendiente';
      if (real) {
        const estadoRef = db.doc(ESTADO);
        const estado = valor(await tx.get(estadoRef));
        if (consulta && estado.enCurso !== ref.id) return null;
        if (!consulta) {
          if (!activa || estado.enCurso || estado.manual) return null;
          const correlativo = db.doc(CORRELATIVO);
          const mensual = db.doc(CORRELATIVO + '-' + diaCaracas(ahora).slice(0, 4));
          const [global, anual, imprenta] = await Promise.all([tx.get(correlativo), tx.get(mensual), tx.get(db.doc('config/imprenta'))]);
          const ultimo = Number(valor(global).ultimo || 0);
          if (valor(imprenta).ambiente !== 'produccion' || ultimo !== estado.ultimoEmitido || Number(valor(anual).ultimo || 0) > ultimo) return null;
          const numero = motor._qbNroTxt(ultimo + 1);
          documento.numero = documento.resumen.numero = numero;
          documento.documento.DocumentoElectronico.Encabezado.IdentificacionDocumento.NumeroDocumento = numero;
          tx.set(correlativo, { ultimo: ultimo + 1, actualizado: ahora.toISOString(), por: 'Imprenta automática' }, { merge: true });
          tx.set(mensual, { ultimo: ultimo + 1, actualizado: ahora.toISOString() }, { merge: true });
          tx.set(estadoRef, { enCurso: ref.id, numero, mensaje: 'Enviando factura a HKA.' }, { merge: true });
          tx.update(ref, { numero, resumen: documento.resumen, documento: documento.documento });
          tx.update(db.collection(CONTROL).doc(ref.id), { numero });
        }
      }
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
    const cambios = { estado, verificaciones: verificacion, numeroControl, mensaje: resultado.mensaje || '',
      siguienteIntento: seguirConsultando ? new Date(ahora.getTime() + minutos(5)) : null, actualizado: ahora };
    if (d.modo === 'produccion') {
      await db.runTransaction(async tx => {
        const estadoRef = db.doc(ESTADO);
        const actual = valor(await tx.get(estadoRef));
        const factura = valor(await tx.get(ref));
        if (actual.enCurso !== ref.id || !['enviando', 'por_confirmar'].includes(factura.estado)) return;
        tx.update(ref, cambios);
        tx.update(db.collection(CONTROL).doc(ref.id), { estado, numeroControl });
        if (estado !== 'emitida' || !numeroControl) {
          tx.set(estadoRef, { mensaje: cambios.mensaje || 'Pendiente de conciliación con HKA.', requiereRevision: estado === 'requiere_revision' }, { merge: true });
          return;
        }
        const n = Number(d.numero), s = d.resumen;
        const encabezado = d.documento.DocumentoElectronico.Encabezado;
        const reg = { c: numeroControl, fe: s.fechaEmision, bs: s.bs, usd: s.usd, tasa: s.tasa, ex: s.exentoBs,
          gr: s.gravadoBs, iva: s.ivaBs, fc: s.fechaCobro, cli: encabezado.Comprador.RazonSocial.slice(0, 80),
          pago: encabezado.IdentificacionDocumento.TransaccionId, en: ahora.toISOString(), por: 'Imprenta automática', automatico: true };
        tx.set(db.doc('config/imprenta-emitidas-' + Math.floor(n / 1000)), { f: { [n]: reg } }, { merge: true });
        tx.set(db.doc('config/imprenta-doc-' + Math.floor(n / 150)), { f: { [n]: JSON.stringify(d.documento) } }, { merge: true });
        tx.set(estadoRef, { enCurso: '', numero: '', mensaje: '', requiereRevision: false, ultimoEmitido: n }, { merge: true });
      });
      return;
    }
    const lote = db.batch();
    lote.update(ref, cambios);
    lote.update(db.collection(CONTROL).doc(ref.id), { estado, numeroControl });
    await lote.commit();
  }

  async function pagoCambiado(antes, despues, momento = reloj().getTime()) {
    const creditos = new Set([antes, despues].filter(pagoVivo).map(idCredito).filter(Boolean));
    for (const id of creditos) await preparar(id, pagoVivo(despues) && !pagoVivo(antes) && id === idCredito(despues) ? { id: despues.id, en: momento } : null);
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
    if (config.modo === 'produccion' && config.activo) {
      const cursor = db.doc('imprentaAutomatica/escaneo');
      const avance = valor(await cursor.get());
      const desde = new Date(Math.max(config.activadoEn, (avance.en || 0) - minutos(2))).toISOString();
      const hasta = ahora.toISOString();
      const cobros = await Promise.all(['creadoEn', 'confirmadoEn'].map(campo =>
        db.collection('pagos').where(campo, '>=', desde).where(campo, '<=', hasta).get()));
      const nuevos = new Set(cobros.flatMap(s => s.docs.map(d => d.data()).filter(pagoVivo).map(idCredito)).filter(Boolean));
      for (const id of nuevos) if (habilitado(config, id)) await preparar(id);
      await db.runTransaction(async tx => {
        const anterior = valor(await tx.get(cursor));
        if ((anterior.en || 0) < ahora.getTime()) tx.set(cursor, { en: ahora.getTime() }, { merge: true });
      });
      const pendientes = await Promise.all(['siguienteCorte', 'revisarEn'].map(campo =>
        db.collection(CREDITOS).where(campo, '<=', ahora).orderBy(campo).limit(40).get()));
      const ids = new Set(pendientes.flatMap(s => s.docs.filter(d => d.id.startsWith('produccion-')).map(d => d.data().creditoId)));
      for (const id of ids) if (id && habilitado(config, id)) await preparar(id);
    }
    if (!['demo', 'produccion'].includes(config.modo)) return;
    if (config.modo === 'produccion') {
      const estado = valor(await db.doc(ESTADO).get());
      if (estado.enCurso) {
        await procesar(db.collection(FACTURAS).doc(estado.enCurso));
        return;
      }
      if (!config.activo) return;
    }
    const cola = await db.collection(FACTURAS).where('siguienteIntento', '<=', ahora).orderBy('siguienteIntento').limit(20).get();
    for (const doc of cola.docs) await procesar(doc.ref);
  }

  async function cambiarModo(modo, usuario, credito, solicitud) {
    if (!['manual', 'automatico'].includes(modo)) throw new Error('Modo inválido.');
    const activo = modo === 'automatico';
    const ahora = reloj(), hoy = diaCaracas(ahora);
    let ultimoHka;
    if (activo) {
      const respuesta = await proveedor.ultimo('produccion', '');
      ultimoHka = Number(respuesta.respuesta?.resultado?.numeroDocumento || respuesta.respuesta?.numeroDocumento);
      if (respuesta.http !== 200 || !Number.isSafeInteger(ultimoHka) || ultimoHka < 1) {
        throw new Error('HKA no confirmó el último número de factura.');
      }
    }
    return db.runTransaction(async tx => {
      const referencias = [db.doc(AJUSTES), db.doc(ESTADO), db.doc(CORRELATIVO), db.doc('config/imprenta')];
      const fotos = await Promise.all(referencias.map(ref => tx.get(ref)));
      const [ajustes, estado, correlativo, imprenta] = fotos.map(valor);
      if (solicitud) {
        const pendiente = valor(await tx.get(db.doc(SOLICITUD)));
        if (pendiente.id !== solicitud || pendiente.estado !== 'pendiente') return estado;
      }
      if (activo) {
        if (estado.enCurso || estado.manualEnCurso) throw new Error('Hay una factura en proceso.');
        if (imprenta.ambiente !== 'produccion' || correlativo.ultimo !== ultimoHka) {
          throw new Error('La última factura registrada en PAGASI y la última de HKA deben coincidir antes de activar.');
        }
        const certificado = valor(await tx.get(db.doc('config/imprenta-emitidas-' + Math.floor(ultimoHka / 1000))));
        if (!certificado.f?.[ultimoHka]?.c) throw new Error('Falta el número de control de la última factura.');
      }
      const cambios = { activo, modo: 'produccion' };
      if (activo) Object.assign(cambios, { desde: ajustes.desde || hoy, activadoEn: ajustes.activo ? ajustes.activadoEn : ahora.getTime(), creditos: credito ? [credito] : null });
      const visible = { disponible: true, manual: !activo, actualizado: ahora.toISOString(), por: usuario };
      if (activo) Object.assign(visible, { ultimoEmitido: ultimoHka, mensaje: '', requiereRevision: false });
      tx.set(referencias[0], cambios, { merge: true });
      tx.set(referencias[1], visible, { merge: true });
      if (solicitud) tx.update(db.doc(SOLICITUD), { estado: 'aplicada', aplicadaEn: ahora });
      return { ...estado, ...visible };
    });
  }

  async function atenderSolicitud() {
    const ref = db.doc(SOLICITUD);
    const solicitud = valor(await ref.get());
    if (solicitud.estado !== 'pendiente') return;
    try {
      const usuario = valor(await db.doc('usuarios/' + solicitud.uid).get());
      if (!['Administrador', 'admin'].includes(usuario.rol) || usuario.suspendido || usuario.eliminado || usuario.estado === 'suspendido') {
        throw new Error('Solo un administrador activo puede cambiar el modo de emisión.');
      }
      await cambiarModo(solicitud.modo, solicitud.uid, null, solicitud.id);
    } catch (error) {
      await db.runTransaction(async tx => {
        const actual = valor(await tx.get(ref));
        if (actual.id === solicitud.id && actual.estado === 'pendiente') {
          tx.update(ref, { estado: 'error', mensaje: mensajeError(error) });
        }
      });
    }
  }

  return { preparar, eliminarReservado, pagoCambiado, revisarPendientes, cambiarModo, atenderSolicitud };
}

module.exports = { crearImprentaAutomatica };
