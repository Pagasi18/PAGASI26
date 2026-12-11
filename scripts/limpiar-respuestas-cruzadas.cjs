// Archiva borradores antiguos vinculados a consultas de Ventas ya trasladadas. No envía mensajes.
const { createRequire } = require('node:module');
const firebase = createRequire(require.resolve('../functions/package.json'));
const { initializeApp, applicationDefault } = firebase('firebase-admin/app');
const { getFirestore } = firebase('firebase-admin/firestore');
const { parsearWebhook } = require('../functions/lib/meta');
const { lineaVentas, textoLista, telDe, NUMERO_VENTAS_WEB_ID } = require('../functions/lib/procesar');

const PROYECTOS = { '26': 'pagasi26-65ced', '18': 'pagasi-v2' };
const RESPALDO = 'migracion_chats_ventas_4242177798';
const CORTE = '2026-12-11T03:38:45.000Z';
const diagnosticoDeCobranza = /comprobante|confirm(?:ación|ado) (?:del |de tu )?pago|recib[ií] (?:tu |el )?pago|saldo (?:pendiente|vencido|total)|acuerdo de pago|fecha de compromiso|pago m[oó]vil|referencia bancaria|n[uú]mero de cuenta/i;

function datos(d) { return { ...d.data(), id: d.id }; }
function marca(m) { return Date.parse(m.hora || ''); }
function horaConocida(m) { return Number.isFinite(marca(m)); }

function separar({ historial, entradas, trasladados, corte = CORTE }) {
  const elegidas = [];
  let conEntrega = 0, dudosas = 0;
  const candidatas = historial.filter(m => m.direccion === 'saliente' && m.autor === 'asistente'
    && m.tipo === 'texto' && m.hora < corte && horaConocida(m));
  for (const m of candidatas) {
    const t = marca(m);
    // En el servidor la hora de la respuesta se fija al comenzar a procesar el mensaje.
    // Si dos ingresos próximos pertenecen a hilos distintos, dejamos la respuesta donde está.
    const asociadas = entradas.filter(x => x.recibido <= t && t <= x.procesado && t - x.recibido <= 1000);
    if (!asociadas.some(x => x.respondido && x.ventas && trasladados.has(x.id))) continue;
    if (asociadas.some(x => !x.ventas || !trasladados.has(x.id)) || diagnosticoDeCobranza.test(m.texto || '')) {
      dudosas++;
      continue;
    }
    if (m.estado !== 'fallo') { conEntrega++; continue; }
    elegidas.push(m);
  }
  return { elegidas, conEntrega, dudosas };
}

function actualizarChat(chat, historial, elegidas) {
  const ids = new Set(elegidas.map(m => m.id));
  const restante = historial.filter(m => !ids.has(m.id) && horaConocida(m)).sort((a, b) => marca(a) - marca(b));
  const cambiaUltimo = elegidas.some(m => m.hora === chat.ultimoMensajeHora && m.autor === chat.ultimoAutor);
  const cambios = {};
  if (cambiaUltimo) {
    const ultimo = restante.at(-1);
    cambios.ultimoMensaje = ultimo ? textoLista(ultimo) : '';
    cambios.ultimoMensajeHora = ultimo?.hora || '';
    cambios.ultimoAutor = ultimo?.autor || '';
    if (chat.actualizado === chat.ultimoMensajeHora) cambios.actualizado = ultimo?.hora || chat.creado || '';
    // Este campo del asistente correspondía al intercambio que acabamos de sacar de la vista.
    cambios.resumen = '';
  }
  if (chat.atencion === 'pide_persona' && elegidas.some(m => m.hora === chat.atencionDesde)) {
    cambios.atencion = '';
    cambios.atencionDesde = '';
  }
  return cambios;
}

async function leerEntradas(db, contactos) {
  const eventos = new Map();
  const avisos = db.collection('webhooks_meta').where('objeto', '==', 'whatsapp_business_account')
    .select('crudo', 'recibido', 'procesado', 'resultado');
  for await (const d of avisos.stream()) {
    const recibido = Date.parse(d.get('recibido') || '');
    const procesado = Date.parse(d.get('procesado') || '');
    if (!Number.isFinite(recibido) || !Number.isFinite(procesado)) continue;
    let crudo, respuesta;
    try { crudo = JSON.parse(d.get('crudo')); respuesta = JSON.parse(d.get('resultado') || '{}'); }
    catch { continue; }
    for (const [i, m] of parsearWebhook(crudo).mensajes.entries()) {
      const tel = telDe(m.de);
      if (!contactos.has(tel) || !m.metaId) continue;
      if (!eventos.has(tel)) eventos.set(tel, []);
      eventos.get(tel).push({
        id: m.metaId, recibido, procesado,
        ventas: lineaVentas({}, m) === NUMERO_VENTAS_WEB_ID,
        respondido: respuesta.mensajes?.[i]?.respondido === true,
        empresa: respuesta.mensajes?.[i]?.empresa || ''
      });
    }
  }
  return eventos;
}

async function limpiar(db, empresa, chat, entradas, aplicar) {
  const tel = chat.id.slice(3);
  const ref = db.collection('conversaciones').doc(chat.id);
  const respaldo = db.collection(RESPALDO).doc(chat.id);
  const movidos = await respaldo.collection('mensajes').where('trasladadoAVentas', '==', true).get();
  const trasladados = new Set(movidos.docs.map(d => d.get('datos.metaId') || d.id));
  if (!trasladados.size) return { elegidas: 0, conEntrega: 0, dudosas: 0 };
  const relacionadas = entradas.get(tel)?.filter(x => !x.empresa || x.empresa === empresa) || [];
  const ejecutar = async tx => {
    const [origen, mensajes] = await Promise.all([
      tx ? tx.get(ref) : ref.get(),
      tx ? tx.get(ref.collection('mensajes')) : ref.collection('mensajes').get()
    ]);
    if (!origen.exists || origen.get('area') !== 'cobranza' || origen.get('canal') !== 'whatsapp') {
      return { elegidas: 0, conEntrega: 0, dudosas: 0 };
    }
    const historial = mensajes.docs.map(datos);
    const plan = separar({ historial, entradas: relacionadas, trasladados });
    if (tx && plan.elegidas.length) {
      const elegidas = plan.elegidas.slice(0, 200);
      const cambios = actualizarChat(origen.data(), historial, elegidas);
      for (const m of elegidas) {
        const { id, ...original } = m;
        tx.set(respaldo.collection('respuestas_anteriores').doc(id), { datos: original, motivo: 'respuesta_comercial_fallida' });
        tx.delete(ref.collection('mensajes').doc(id));
      }
      if (Object.keys(cambios).length) tx.update(ref, cambios);
    }
    return { elegidas: plan.elegidas.length, conEntrega: plan.conEntrega, dudosas: plan.dudosas };
  };
  if (!aplicar) return ejecutar();
  let r, total = 0;
  do {
    r = await db.runTransaction(ejecutar);
    total += Math.min(200, r.elegidas);
  } while (r.elegidas > 200);
  return { ...r, elegidas: total };
}

async function main() {
  const args = process.argv.slice(2);
  const aplicar = args.includes('--aplicar');
  const solo = args.find(arg => /^--tel=\+\d+$/.test(arg))?.slice(6);
  if (args.some(arg => arg !== '--aplicar' && arg !== '--tel=' + solo)) throw Error('Uso: node scripts/limpiar-respuestas-cruzadas.cjs [--tel=+58...] [--aplicar]');
  const bases = Object.fromEntries(Object.entries(PROYECTOS).map(([empresa, projectId]) => [
    empresa, getFirestore(initializeApp({ projectId, credential: applicationDefault() }, 'historial-' + empresa))
  ]));
  try {
    const activos = new Map();
    const contactos = new Set();
    for (const [empresa, db] of Object.entries(bases)) {
      const conv = db.collection('conversaciones');
      const docs = solo ? [await conv.doc('wa:' + solo).get()] :
        (await conv.where('canal', '==', 'whatsapp').where('area', '==', 'cobranza').get()).docs;
      const filas = docs.filter(d => d.exists && d.get('area') === 'cobranza' && d.id.startsWith('wa:'));
      activos.set(empresa, filas);
      for (const d of filas) contactos.add(d.id.slice(3));
    }
    const entradas = await leerEntradas(bases['26'], contactos);
    for (const [empresa, db] of Object.entries(bases)) {
      const total = { empresa, modo: aplicar ? 'aplicar' : 'ensayo', chats: 0, elegidas: 0, conEntrega: 0, dudosas: 0 };
      const filas = activos.get(empresa);
      for (let i = 0; i < filas.length; i += 12) {
        const lote = await Promise.all(filas.slice(i, i + 12).map(d => limpiar(db, empresa, d, entradas, aplicar)));
        for (const r of lote) {
          if (r.elegidas) total.chats++;
          total.elegidas += r.elegidas;
          total.conEntrega += r.conEntrega;
          total.dudosas += r.dudosas;
        }
      }
      console.log(JSON.stringify(total));
    }
  } finally {
    await Promise.all(Object.values(bases).map(db => db.terminate()));
  }
}

if (require.main === module) main().catch(e => { console.error(e.code || e.message); process.exitCode = 1; });
module.exports = { separar, actualizarChat };
