// Ensayo de solo lectura por defecto. --aplicar usa el mismo plan dentro de una transacción por chat.
const { createRequire } = require('node:module');
const cargarFirebase = createRequire(require.resolve('../functions/package.json'));
const { initializeApp, applicationDefault } = cargarFirebase('firebase-admin/app');
const { getFirestore } = cargarFirebase('firebase-admin/firestore');
const { parsearWebhook } = require('../functions/lib/meta');
const { lineaVentas, NUMERO_VENTAS_WEB_ID, textoLista, telDe } = require('../functions/lib/procesar');

const PROYECTOS = { '26': 'pagasi26-65ced', '18': 'pagasi-v2' };
const ARCHIVO = 'migracion_chats_ventas_4242177798';
const MAX_OPERACIONES = 450;
const CHATS_EN_PARALELO = 24;
const estadoCobranza = new Set(['comprobante', 'adjunto_revisar', 'promesa', 'no_puede_pagar', 'queja']);

function reciboId(id) {
  return 'wa-' + String(id).replace(/[^A-Za-z0-9_-]/g, '').slice(-90);
}

function esAdjunto(m) { return ['imagen', 'documento'].includes(m.tipo); }
function contraparte(m) { return m.direccion === 'entrante' && m.autor === 'cliente'; }
function porHora(a, b) { return String(a.hora || '').localeCompare(String(b.hora || '')) || a.id.localeCompare(b.id); }
function conDatos(d) { return { ...d.data(), id: d.id }; }
function resumen(m) {
  return {
    ultimoMensaje: m ? textoLista(m) : '',
    ultimoMensajeHora: m?.hora || '',
    ultimoAutor: m?.autor || ''
  };
}
function entrada(m) {
  return {
    ultimoEntranteId: m?.metaId || '',
    ultimoEntranteHora: m?.hora || ''
  };
}

function planificar({ origen, destino, mensajes, idsMeta, recibos, idsDestino, empresa, tel, limite = Infinity }) {
  const ordenados = [...mensajes].sort(porHora);
  const pertenecenAVentas = m => contraparte(m) && (
    m.numeroId === NUMERO_VENTAS_WEB_ID || (!m.numeroId && idsMeta.has(m.metaId || m.id))
  );
  const comerciales = ordenados.filter(pertenecenAVentas);
  const elegibles = comerciales.filter(m => !esAdjunto(m) || !recibos.has(reciboId(m.metaId || m.id)));
  const preservados = comerciales.length - elegibles.length;
  const movidos = elegibles.slice(-Math.max(1, Math.floor((limite - 3) / 3)));
  if (!movidos.length && !origen.migracionVentasPendiente) return { movidos, preservados };

  const movidosIds = new Set(movidos.map(m => m.id));
  const restantes = ordenados.filter(m => !movidosIds.has(m.id));
  const entrantesCobranza = restantes.filter(contraparte);
  const ultimaEntrada = entrantesCobranza.at(-1);
  // Conserva los hilos que contienen actividad de Cobranza o trabajo pendiente del equipo.
  const hayCobranza = Boolean(ultimaEntrada || restantes.some(m => m.tipo === 'plantilla' || m.autor === 'equipo')
    || origen.notas?.length || origen.borrador?.tipo === 'promesa' || estadoCobranza.has(origen.atencion));
  const maxArchivo = Math.max(0, Math.floor((limite - 3 - movidos.length * 3) / 2));
  const archivados = hayCobranza ? [] : restantes.slice(0, maxArchivo);
  const pendiente = elegibles.length > movidos.length || (!hayCobranza && archivados.length < restantes.length);
  const pendientes = Number(origen.noLeidos) || 0;
  const noLeidosMovidos = pendientes > 0
    ? ordenados.filter(contraparte).slice(-pendientes).filter(m => movidosIds.has(m.id)).length
    : 0;
  const ultimoVentas = movidos.at(-1);
  const ultimoCobranza = restantes.at(-1);
  const encabezadoVentas = !ultimoVentas ? null : destino ? {
    noLeidos: (Number(destino.noLeidos) || 0) + noLeidosMovidos
  } : {
    canal: 'whatsapp', area: 'ventas', empresa, telE164: tel, nombre: origen.nombre || origen.clienteNombre || tel,
    clienteId: origen.clienteId || '', clienteNombre: origen.clienteNombre || '', modo: 'bot', atencion: 'revisar',
    atencionDesde: ultimoVentas.hora, creado: movidos[0].hora, noLeidos: noLeidosMovidos
  };
  if (ultimoVentas && (!destino || ultimoVentas.hora > (destino.ultimoEntranteHora || ''))) {
    Object.assign(encabezadoVentas, entrada(ultimoVentas), { numeroId: NUMERO_VENTAS_WEB_ID });
  }
  if (ultimoVentas && (!destino || ultimoVentas.hora > (destino.ultimoMensajeHora || ''))) {
    Object.assign(encabezadoVentas, resumen(ultimoVentas), {
      actualizado: [destino?.actualizado || '', ultimoVentas.hora].sort().at(-1)
    });
  }
  const encabezadoCobranza = hayCobranza || pendiente ? {
    ...resumen(ultimoCobranza), ...entrada(ultimaEntrada),
    actualizado: ultimoCobranza?.hora || origen.creado || '',
    noLeidos: Math.max(0, pendientes - noLeidosMovidos),
    numeroId: ultimaEntrada?.numeroId || (origen.numeroId === NUMERO_VENTAS_WEB_ID ? '' : origen.numeroId || '')
  } : {
    canal: 'whatsapp_archivado', noLeidos: 0, atencion: '', ...resumen(null), ...entrada(null)
  };
  if (pendiente || origen.migracionVentasPendiente) encabezadoCobranza.migracionVentasPendiente = pendiente;
  const copias = movidos.filter(m => !idsDestino.has(m.id));
  return { movidos, preservados, archivados, copias, encabezadoCobranza, encabezadoVentas, pendiente };
}

async function leerMeta(db) {
  const idsPorTel = new Map();
  let rotos = 0, eventos = 0;
  const avisos = db.collection('webhooks_meta').where('objeto', '==', 'whatsapp_business_account').select('crudo');
  for await (const doc of avisos.stream()) {
    let crudo;
    try { crudo = JSON.parse(doc.get('crudo')); } catch { rotos++; continue; }
    eventos++;
    for (const m of parsearWebhook(crudo).mensajes) {
      if (!m.metaId || lineaVentas({}, m) !== NUMERO_VENTAS_WEB_ID) continue;
      const tel = telDe(m.de);
      if (!tel) continue;
      if (!idsPorTel.has(tel)) idsPorTel.set(tel, new Set());
      idsPorTel.get(tel).add(m.metaId);
    }
  }
  return { idsPorTel, rotos, eventos };
}

function agrupar(items, size) {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}

async function examinar(lector, db, origenRef, destinoRef, tel, idsMeta, empresa, limitar) {
  const [origenDoc, destinoDoc, sub] = await Promise.all([
    lector.get(origenRef), lector.get(destinoRef), lector.get(origenRef.collection('mensajes'))
  ]);
  if (!origenDoc.exists || origenDoc.get('canal') !== 'whatsapp' || origenDoc.get('area') === 'ventas') return null;
  const mensajes = sub.docs.map(conDatos);
  const candidatos = mensajes.filter(m => contraparte(m)
    && (m.numeroId === NUMERO_VENTAS_WEB_ID || (!m.numeroId && idsMeta.has(m.metaId || m.id))));
  if (!candidatos.length && !origenDoc.get('migracionVentasPendiente')) return null;
  const adjuntos = [...new Set(candidatos.filter(esAdjunto).map(m => reciboId(m.metaId || m.id)))];
  const [recibosDocs, existentes] = await Promise.all([
    adjuntos.length ? lector.getAll(...adjuntos.map(id => db.collection('comprobantes').doc(id))) : [],
    destinoDoc.exists && candidatos.length ? lector.getAll(...candidatos.map(m => destinoRef.collection('mensajes').doc(m.id))) : []
  ]);
  const p = planificar({
    origen: origenDoc.data(), destino: destinoDoc.exists ? destinoDoc.data() : null, mensajes, idsMeta,
    recibos: new Set(recibosDocs.filter(d => d.exists).map(d => d.id)),
    idsDestino: new Set(existentes.filter(d => d.exists).map(d => d.id)), empresa, tel,
    limite: limitar ? MAX_OPERACIONES : Infinity
  });
  return { ...p, origenDoc, destinoDoc };
}

async function migrarChat(db, origenRef, tel, idsMeta, empresa, aplicar) {
  const destinoRef = db.collection('conversaciones').doc('wav:' + tel);
  const preparar = async (lector, transaccion) => {
    const p = await examinar(lector, db, origenRef, destinoRef, tel, idsMeta, empresa, !!transaccion);
    if (!p?.encabezadoCobranza) return { movidos: 0, preservados: p?.preservados || 0 };
    const retirar = p.movidos.concat(p.archivados);
    if (transaccion) {
      const respaldo = db.collection(ARCHIVO).doc(origenRef.id);
      const respaldoDoc = await transaccion.get(respaldo);
      if (!respaldoDoc.exists) {
        transaccion.create(respaldo, {
          origen: p.origenDoc.data(), destino: p.destinoDoc.data() || null,
          destinoId: destinoRef.id, fecha: new Date().toISOString()
        });
      }
      for (const m of retirar) {
        const { id, ...datos } = m;
        transaccion.set(respaldo.collection('mensajes').doc(id), { datos, trasladadoAVentas: p.movidos.includes(m) });
        transaccion.delete(origenRef.collection('mensajes').doc(id));
      }
      for (const m of p.copias) {
        const { id, ...datos } = m;
        transaccion.create(destinoRef.collection('mensajes').doc(id), { ...datos, numeroId: NUMERO_VENTAS_WEB_ID });
      }
      transaccion.set(origenRef, p.encabezadoCobranza, { merge: true });
      if (p.encabezadoVentas) transaccion.set(destinoRef, p.encabezadoVentas, { merge: true });
    }
    return {
      movidos: p.movidos.length, preservados: p.preservados, archivado: p.encabezadoCobranza.canal ? 1 : 0,
      pendiente: p.pendiente, largo: 3 + 2 * retirar.length + p.copias.length > MAX_OPERACIONES ? 1 : 0
    };
  };
  if (!aplicar) return preparar({
    get: ref => ref.get(),
    getAll: (...refs) => db.getAll(...refs)
  });
  let avance, movidos = 0;
  do {
    avance = await db.runTransaction(tx => preparar(tx, tx));
    movidos += avance.movidos;
  } while (avance.pendiente);
  return { ...avance, movidos };
}

async function main() {
  const aplicar = process.argv.includes('--aplicar');
  if (process.argv.slice(2).some(x => x !== '--aplicar')) throw Error('Uso: node scripts/migrar-chats-ventas.cjs [--aplicar]');
  const fragmento = process.env.PAGASI_PARTICION_MIGRACION || '0/1';
  if (!/^\d+\/[1-8]$/.test(fragmento)) throw Error('La partición debe tener el formato 0/1');
  const [indice, particiones] = fragmento.split('/').map(Number);
  if (indice >= particiones) throw Error('El índice debe ser menor que el total de particiones');
  const bases = Object.fromEntries(Object.entries(PROYECTOS).map(([empresa, projectId]) => [
    empresa, getFirestore(initializeApp({ credential: applicationDefault(), projectId }, 'pagasi-' + empresa))
  ]));
  const { idsPorTel, rotos, eventos } = await leerMeta(bases['26']);
  const telefonos = [...idsPorTel.keys()].filter(tel => Number(tel.slice(-4)) % particiones === indice);
  console.log(JSON.stringify({ modo: aplicar ? 'aplicar' : 'ensayo', fragmento, eventos, rotos, contactos: telefonos.length }));
  for (const [empresa, db] of Object.entries(bases)) {
    const total = { empresa, chats: 0, mensajes: 0, recibosConservados: 0, archivos: 0, hilosLargos: 0, errores: 0 };
    const origenes = agrupar(telefonos.map(tel => db.collection('conversaciones').doc('wa:' + tel)), 200);
    for (const partida of origenes) {
      const existentes = (await db.getAll(...partida)).filter(d => d.exists && d.get('canal') === 'whatsapp');
      for (const lote of agrupar(existentes, CHATS_EN_PARALELO)) {
        const resultados = await Promise.allSettled(lote.map(d => {
          const tel = d.id.slice(3);
          return migrarChat(db, d.ref, tel, idsPorTel.get(tel), empresa, aplicar);
        }));
        for (const r of resultados) {
          if (r.status === 'rejected') {
            total.errores++;
            console.error(JSON.stringify({ empresa, codigo: r.reason?.code || 'error' }));
            continue;
          }
          total.chats += r.value.movidos ? 1 : 0;
          total.mensajes += r.value.movidos;
          total.recibosConservados += r.value.preservados;
          total.archivos += r.value.archivado || 0;
          total.hilosLargos += r.value.largo || 0;
        }
      }
    }
    console.log(JSON.stringify(total));
    if (total.errores) process.exitCode = 1;
  }
}

if (require.main === module) main().catch(e => {
  console.error(JSON.stringify({ error: e.code || e.message }));
  process.exitCode = 1;
});
module.exports = { planificar, reciboId };
