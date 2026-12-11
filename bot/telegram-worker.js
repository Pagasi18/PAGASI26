/* ══════════════════════════════════════════════════════════════════════════
   BOTONES DE PAGASI — Cloudflare Worker
   Escucha tus mensajes de Telegram 24/7 y, segun el boton que toques, dispara
   el GitHub Action correspondiente (que lee Firestore y te manda el reporte).
   No lee la base: solo enciende Actions, por eso no necesita llave de Firebase.

   Secrets del Worker:
     GITHUB_PAT       obligatorio: GPS (barrido de las 8 am y botones Actualizar)
     TELEGRAM_TOKEN,  solo si se usan los botones de Telegram (webhook con
     TG_SECRET,       secret_token = TG_SECRET). Sin ellos, lo que llegue a la
     CHAT_ID          raiz se ignora.
   ══════════════════════════════════════════════════════════════════════════ */

// El repositorio cuyos jobs dispara este Worker: tiene que ser el de ESTA compania.
// Con el de PAGASI 18 aqui, el Worker de PAGASI 26 disparaba los robots de PAGASI 18,
// que escriben en la base de PAGASI 18 (22-sep-2026).
const REPO = 'Pagasi18/PAGASI26';

// Quienes pueden usar el bot (dueno + socio). Para sumar a alguien, agrega su
// chat id aqui. El bot ignora a cualquier otro, aunque tenga el enlace.
const ALLOWED = ['8571975984', '1280343056'];

// Teclado de botones que se muestra en Telegram
const KEYBOARD = {
  keyboard: [
    [{ text: '📊 Resumen ahora' }],
    [{ text: '💰 Cobranza hoy' }, { text: '⚠️ Mora' }],
    [{ text: '📉 Por caer' }, { text: '📅 Vencen mañana' }],
    [{ text: '🏍️ Ventas del mes' }, { text: '🏆 Ranking' }],
    [{ text: '📈 Meta del mes' }, { text: '📦 Inventario' }],
    [{ text: '👥 Leads' }, { text: '📸 Comprobantes' }],
    [{ text: '🔍 Buscar cliente' }]
  ],
  resize_keyboard: true,
  is_persistent: true
};

// Boton -> modo del reporte a pedido (reporte.js)
const MODOS = {
  '💰 Cobranza hoy': 'cobranza',
  '⚠️ Mora': 'mora',
  '📉 Por caer': 'porcaer',
  '📅 Vencen mañana': 'vencen',
  '🏍️ Ventas del mes': 'ventas',
  '🏆 Ranking': 'ranking',
  '📈 Meta del mes': 'meta',
  '📦 Inventario': 'inventario',
  '👥 Leads': 'leads',
  '📸 Comprobantes': 'comprobantes'
};

// Origenes que pueden pedir un refresco de GPS desde el navegador.
// 18.pagasi.io es el dominio de PAGASI 18 desde el 23-sep-2026, cuando pagasi.io
// paso a la compania nueva. Sin esta linea el boton de refrescar GPS deja de
// funcionar sin decir por que: el navegador bloquea la peticion (CORS) y en la
// pantalla no pasa nada. pagasi.io se queda en la lista porque el Worker tambien
// atiende a PAGASI 26.
const ORIGENES = ['https://pagasi.io', 'https://www.pagasi.io', 'https://18.pagasi.io'];

// ── Imprenta digital (The Factory HKA) ─────────────────────────────────────
// La factura fiscal de cada cobro la emite la imprenta. Sus claves viven aqui
// como secretos (HKA_USUARIO y HKA_CLAVE: npx wrangler secret put ...), nunca en
// el navegador ni en el repositorio. El panel manda la factura ya armada
// (logic/imprenta.js) y este Worker la reenvia.
// POR AHORA SOLO EL AMBIENTE DE PRUEBAS (Demo, sin valor fiscal): la direccion
// esta fija aqui. Pasar a produccion es un cambio de codigo a proposito, no un
// dato que se pueda mandar desde fuera (Adam, 1-dic-2026).
const HKA_URL = 'https://demoemisionv2.thefactoryhka.com.ve';
const HKA_AMBIENTE = 'DEMO';
const FIREBASE_PROYECTO = 'pagasi26-65ced';
const HKA_RUTAS = {
  ultimo: '/api/UltimoDocumento',
  emitir: '/api/Emision',
  estado: '/api/EstadoDocumento',
  pdf: '/api/DescargaArchivo',
  anular: '/api/Anular',
};
// PRODUCCION (3-dic-2026): la imprenta pidio dejar las pruebas y usar las credenciales de produccion. El panel
// manda ambiente:'produccion' solo cuando un administrador lo paso a produccion a proposito (config/imprenta);
// cualquier otro valor va a Demo. En produccion no se anula (la imprenta: se corrige con nota de credito).
const HKA_AMBIENTES = {
  demo: { url: HKA_URL, usuario: 'HKA_USUARIO', clave: 'HKA_CLAVE', nombre: HKA_AMBIENTE },
  produccion: { url: 'https://emisionv2.thefactoryhka.com.ve', usuario: 'HKA_PROD_USUARIO', clave: 'HKA_PROD_CLAVE', nombre: 'PRODUCCION' },
};
const hkaTokens = {};   // por ambiente; el token dura 12 h: se guarda y se reutiliza

function b64urlJson(parte) {
  const s = String(parte || '').replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(decodeURIComponent(escape(atob(s + '==='.slice((s.length + 3) % 4)))));
}
// Quien llama tiene que ser un Administrador del panel. Se comprueba con su
// propia sesion: Firestore valida la firma del token y solo deja leer la ficha
// de ese mismo usuario; de ahi sale el rol. Un token inventado no pasa.
async function esAdminDelPanel(request) {
  const m = /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') || '');
  if (!m) return false;
  let uid = '';
  try { const c = b64urlJson(m[1].split('.')[1]); uid = c.user_id || c.sub || ''; } catch (e) { return false; }
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(uid)) return false;
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${FIREBASE_PROYECTO}/databases/(default)/documents/usuarios/${uid}`,
    { headers: { 'Authorization': 'Bearer ' + m[1] } });
  if (!r.ok) return false;
  const f = ((await r.json()) || {}).fields || {};
  const txt = k => (f[k] && f[k].stringValue) || '';
  return txt('rol') === 'Administrador' && txt('estado') !== 'suspendido' && !(f.suspendido && f.suspendido.booleanValue);
}
async function hkaAutenticar(env, forzar, amb) {
  const A = HKA_AMBIENTES[amb] || HKA_AMBIENTES.demo, t = hkaTokens[A.nombre];
  if (!forzar && t && Date.now() < t.hasta) return t.token;
  const r = await fetch(A.url + '/api/Autenticacion', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario: env[A.usuario], clave: env[A.clave] }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.token) throw new Error('La imprenta (' + A.nombre + ') no acepto las claves (HTTP ' + r.status + (j.mensaje ? ': ' + j.mensaje : '') + ')');
  hkaTokens[A.nombre] = { token: j.token, hasta: Date.now() + 11 * 3600 * 1000 };   // se renueva una hora antes de vencer
  return j.token;
}
async function hkaLlamar(env, ruta, cuerpo, amb) {
  const A = HKA_AMBIENTES[amb] || HKA_AMBIENTES.demo;
  let reintento = false;
  for (;;) {
    const tok = await hkaAutenticar(env, reintento, amb);
    const r = await fetch(A.url + ruta, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok },
      body: JSON.stringify(cuerpo),
    });
    if (r.status === 401 && !reintento) { reintento = true; continue; }   // token vencido: uno nuevo y se repite una vez
    const texto = await r.text();
    let j; try { j = JSON.parse(texto); } catch (e) { j = { texto: texto.slice(0, 2000) }; }
    return { http: r.status, respuesta: j };
  }
}
// PRODUCCION, SOLO CONSULTA (Adam, 1-dic-2026: llegaron las claves reales). Con las claves de produccion
// (secretos HKA_PROD_USUARIO y HKA_PROD_CLAVE) este Worker solo se autentica y pregunta que numeracion hay
// cargada y cual fue la ultima factura. NO emite, NO anula y NO manda correos en produccion: cada documento
// emitido alla es una factura real ante el SENIAT y eso se enciende aparte, a proposito.
const HKA_PROD_URL = 'https://emisionv2.thefactoryhka.com.ve';
const HKA_PROD_RUTAS_LECTURA = ['/api/UltimoDocumento', '/api/ConsultaNumeraciones'];
async function hkaProduccionConsulta(env) {
  const r = await fetch(HKA_PROD_URL + '/api/Autenticacion', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario: env.HKA_PROD_USUARIO, clave: env.HKA_PROD_CLAVE }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.token) throw new Error('La imprenta (produccion) no acepto las claves (HTTP ' + r.status + (j.mensaje ? ': ' + j.mensaje : '') + ')');
  const leer = async (ruta, cuerpo) => {
    if (!HKA_PROD_RUTAS_LECTURA.includes(ruta)) throw new Error('ruta no permitida en produccion');
    const x = await fetch(HKA_PROD_URL + ruta, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + j.token }, body: JSON.stringify(cuerpo) });
    const t = await x.text(); try { return JSON.parse(t); } catch (e) { return { texto: t.slice(0, 1500) }; }
  };
  return { autenticacion: 'correcta', ultimaFactura: await leer('/api/UltimoDocumento', { serie: '', tipoDocumento: '01' }), numeraciones: await leer('/api/ConsultaNumeraciones', {}) };
}

// La función de facturación usa las credenciales de HKA que ya tiene este Worker.
async function imprentaAutomatica(request, env) {
  const responder = (datos, status = 200) => Response.json(datos, { status });
  if (request.method !== 'POST') return responder({ error: 'Método no permitido.' }, 405);
  const secreto = env.IMPRENTA_AUTO_INTERNO;
  const marca = request.headers.get('X-Pagasi-Fecha') || '';
  const firma = request.headers.get('X-Pagasi-Firma') || '';
  if (!secreto || !/^\d{13}$/.test(marca) || Math.abs(Date.now() - Number(marca)) > 120000 || !/^[a-f0-9]{64}$/.test(firma)) {
    return responder({ error: 'Solicitud sin autorización.' }, 403);
  }
  const bytes = new TextEncoder();
  const clave = await crypto.subtle.importKey('raw', bytes.encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const texto = await request.text();
  const firmaBytes = Uint8Array.from(firma.match(/../g), par => parseInt(par, 16));
  if (!await crypto.subtle.verify('HMAC', clave, firmaBytes, bytes.encode(marca + '\n' + texto))) {
    return responder({ error: 'Solicitud sin autorización.' }, 403);
  }
  const { ambiente, accion, documento, numero, serie } = JSON.parse(texto);
  if (!['demo', 'produccion'].includes(ambiente)) return responder({ error: 'Ambiente inválido.' }, 400);
  const identificacion = { serie: ambiente === 'produccion' ? '' : String(serie || ''), tipoDocumento: '01' };
  if (accion === 'ultimo') return responder(await hkaLlamar(env, HKA_RUTAS.ultimo, identificacion, ambiente));
  if (accion === 'estado' && /^\d{1,10}$/.test(numero || '')) {
    return responder(await hkaLlamar(env, HKA_RUTAS.estado, { ...identificacion, numeroDocumento: numero }, ambiente));
  }
  const id = documento && documento.Encabezado && documento.Encabezado.IdentificacionDocumento;
  if (accion !== 'emitir' || !id || id.TipoDocumento !== '01' || id.Serie !== identificacion.serie ||
      !/^\d{1,10}$/.test(id.NumeroDocumento || '') || !Array.isArray(documento.DetallesItems)) {
    return responder({ error: 'Factura inválida.' }, 400);
  }
  return responder(await hkaLlamar(env, HKA_RUTAS.emitir, { documentoElectronico: documento }, ambiente));
}

async function imprenta(request, env) {
  const origen = request.headers.get('Origin') || '';
  const cors = {
    'Access-Control-Allow-Origin': ORIGENES.includes(origen) ? origen : ORIGENES[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Content-Type': 'application/json; charset=utf-8',
  };
  const sale = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: cors });
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (request.method !== 'POST') return sale({ ok: false, error: 'metodo no permitido' }, 405);
  if (!(await esAdminDelPanel(request))) return sale({ ok: false, error: 'Solo un administrador del panel puede usar la imprenta' }, 403);
  let b0; try { b0 = await request.clone().json(); } catch (e) { b0 = null; }
  if (b0 && b0.accion === 'probarProduccion') {
    if (!env.HKA_PROD_USUARIO || !env.HKA_PROD_CLAVE) return sale({ ok: false, error: 'Faltan las claves de PRODUCCION en el servidor (HKA_PROD_USUARIO y HKA_PROD_CLAVE)' }, 503);
    try { return sale({ ok: true, ambiente: 'PRODUCCION (solo consulta)', respuesta: await hkaProduccionConsulta(env) }); }
    catch (e) { return sale({ ok: false, error: String((e && e.message) || e) }, 502); }
  }
  let b; try { b = await request.json(); } catch (e) { return sale({ ok: false, error: 'pedido sin JSON' }, 400); }
  const accion = String((b && b.accion) || ''), datos = (b && b.datos) || {};
  const amb = (b && b.ambiente) === 'produccion' ? 'produccion' : 'demo', A = HKA_AMBIENTES[amb], HKA_AMBIENTE = A.nombre;
  if (!env[A.usuario] || !env[A.clave]) return sale({ ok: false, error: 'Faltan las claves de la imprenta en el servidor (' + A.usuario + ' y ' + A.clave + ')' }, 503);
  if (amb === 'produccion' && accion === 'anular') return sale({ ok: false, error: 'En produccion una factura no se anula: se corrige con nota de credito' }, 400);
  try {
    if (accion === 'probar') {
      await hkaAutenticar(env, true, amb);
      const u = await hkaLlamar(env, HKA_RUTAS.ultimo, { serie: '', tipoDocumento: '01' }, amb);
      // Los rangos de numeración que la imprenta le tiene cargados a la empresa (sin filtro y solo facturas):
      // si emitir responde "No posee rango de numeración disponible", aquí se ve qué hay cargado de verdad.
      const n1 = await hkaLlamar(env, '/api/ConsultaNumeraciones', {}, amb);
      const n2 = await hkaLlamar(env, '/api/ConsultaNumeraciones', { serie: '', tipoDocumento: '01' }, amb);
      return sale({ ok: true, ambiente: HKA_AMBIENTE, respuesta: { autenticacion: 'correcta', ultimaFactura: u.respuesta, numeraciones: n1.respuesta, numeracionesFacturaSerieVacia: n2.respuesta } });
    }
    if (accion === 'emitir') {
      const doc = datos.documento && datos.documento.DocumentoElectronico;
      if (!doc || !doc.Encabezado || !Array.isArray(doc.DetallesItems)) return sale({ ok: false, error: 'falta el documento' }, 400);
      if (amb === 'produccion' && doc.Encabezado.IdentificacionDocumento?.TipoDocumento === '01') {
        const estado = await fetch(`https://firestore.googleapis.com/v1/projects/${FIREBASE_PROYECTO}/databases/(default)/documents/imprentaAutomatica/estado`,
          { headers: { Authorization: request.headers.get('Authorization') } });
        if (!estado.ok && estado.status !== 404) return sale({ ok: false, error: 'No se pudo verificar el modo de emisión.' }, 503);
        if (estado.ok) {
          const f = (await estado.json()).fields || {};
          const numero = Number(doc.Encabezado.IdentificacionDocumento.NumeroDocumento);
          if (f.manual?.booleanValue === false || f.enCurso?.stringValue || numero <= Number(f.ultimoEmitido?.integerValue || 0)) {
            return sale({ ok: false, error: 'Este número está a cargo de la emisión automática.' }, 409);
          }
        }
      }
      const r = await hkaLlamar(env, HKA_RUTAS.emitir, { documentoElectronico: doc }, amb);
      return sale({ ok: r.http === 200, ambiente: HKA_AMBIENTE, http: r.http, respuesta: r.respuesta });
    }
    if (accion === 'estado' || accion === 'pdf' || accion === 'ultimo') {
      const cuerpo = { serie: String(datos.serie || '').slice(0, 20), tipoDocumento: String(datos.tipoDocumento || '01') };
      if (accion !== 'ultimo') cuerpo.numeroDocumento = String(datos.numeroDocumento || '');
      if (accion === 'pdf') cuerpo.tipoArchivo = 'PDF';
      const r = await hkaLlamar(env, HKA_RUTAS[accion], cuerpo, amb);
      return sale({ ok: r.http === 200, ambiente: HKA_AMBIENTE, http: r.http, respuesta: r.respuesta });
    }
    if (accion === 'anular') {
      const motivo = String(datos.motivoAnulacion || '').trim().slice(0, 255);
      if (!datos.numeroDocumento || !motivo) return sale({ ok: false, error: 'faltan el numero o el motivo' }, 400);
      const r = await hkaLlamar(env, HKA_RUTAS.anular, { serie: String(datos.serie || '').slice(0, 20), tipoDocumento: String(datos.tipoDocumento || '01'), numeroDocumento: String(datos.numeroDocumento),
        motivoAnulacion: motivo, fechaAnulacion: String(datos.fechaAnulacion || ''), horaAnulacion: String(datos.horaAnulacion || '') }, amb);
      return sale({ ok: r.http === 200, ambiente: HKA_AMBIENTE, http: r.http, respuesta: r.respuesta });
    }
    return sale({ ok: false, error: 'accion desconocida' }, 400);
  } catch (e) {
    return sale({ ok: false, error: String((e && e.message) || e) }, 502);
  }
}

export default {
  // Cloudflare si corre esto a la hora. GitHub retrasa sus workflows
  // programados horas enteras, asi que el barrido de GPS se dispara desde
  // aqui en vez de confiar en el cron de GitHub. Corre una vez al dia a las
  // 8:00 am de Venezuela (crons de wrangler.toml).
  async scheduled(event, env, ctx) {
    ctx.waitUntil(fetch(
      `https://api.github.com/repos/${REPO}/actions/workflows/gps-micodus.yml/dispatches`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.GITHUB_PAT}`,
          'Accept': 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'pagasi-gps-cron',
        },
        body: JSON.stringify({ ref: 'main' }),
      }
    ).then(r => {
      // Si GitHub no acepta (token vencido o sin permiso), el cron sale FALLIDO
      // en Cloudflare en vez de quedar en verde sin haber hecho nada.
      if (!r.ok) throw new Error('GitHub no disparo el barrido: HTTP ' + r.status);
    }));
  },

  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/imprenta') return imprenta(request, env);
    if (url.pathname === '/imprenta-automatica') return imprentaAutomatica(request, env);

    // ── Refresco de GPS a pedido desde el app ──────────────────────
    // GitHub retrasa los workflows programados de repos publicos horas
    // enteras: un cron de 5 minutos corria cada 4 horas, y el boton del
    // modulo quedaba esperando. Aqui se dispara al instante, porque el
    // token de GitHub ya vive en este Worker y no en el navegador.
    if (url.pathname === '/gps-refresco') {
      const origen = request.headers.get('Origin') || '';
      const cors = {
        'Access-Control-Allow-Origin': ORIGENES.includes(origen) ? origen : ORIGENES[0],
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      };
      if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
      if (request.method !== 'POST') return new Response('metodo no permitido', { status: 405, headers: cors });
      if (!ORIGENES.includes(origen)) return new Response('origen no permitido', { status: 403, headers: cors });

      const r = await fetch(
        `https://api.github.com/repos/${REPO}/actions/workflows/gps-micodus.yml/dispatches`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${env.GITHUB_PAT}`,
            'Accept': 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'pagasi-gps',
          },
          body: JSON.stringify({ ref: 'main' }),
        }
      );
      return new Response(JSON.stringify({ ok: r.ok, estado: r.status }),
        { status: r.ok ? 200 : 502, headers: { ...cors, 'Content-Type': 'application/json' } });
    }

    if (request.method !== 'POST') return new Response('Bot de Pagasi activo.');

    // Solo Telegram puede escribir aqui: el webhook se registra con secret_token
    // = TG_SECRET y Telegram lo manda en esta cabecera. Sin TELEGRAM_TOKEN o sin
    // TG_SECRET, se ignora todo: nadie puede disparar reportes con un JSON
    // inventado haciendose pasar por un chat permitido.
    if (!env.TELEGRAM_TOKEN || !env.TG_SECRET
        || request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.TG_SECRET) {
      return new Response('ok');
    }

    let update;
    try { update = await request.json(); } catch (e) { return new Response('ok'); }

    const msg = update.message || update.edited_message;
    const chatId = msg && msg.chat && msg.chat.id;
    const text = (msg && msg.text) || '';
    if (!ALLOWED.includes(String(chatId))) return new Response('ignored');

    const tg = (method, body) => fetch(
      `https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/${method}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    );
    const dispatch = (workflow, inputs) => fetch(
      `https://api.github.com/repos/${REPO}/actions/workflows/${workflow}/dispatches`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.GITHUB_PAT}`,
          'Accept': 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'pagasi-telegram-bot'
        },
        body: JSON.stringify(inputs ? { ref: 'main', inputs } : { ref: 'main' })
      }
    );

    // Menu
    if (text === '/start' || text === '/menu') {
      await tg('sendMessage', { chat_id: chatId, text: 'Tu panel Pagasi 👇 Toca lo que quieras ver.', reply_markup: KEYBOARD });
      return new Response('ok');
    }

    // Resumen completo (usa su propio workflow, el mismo de las 7 PM)
    if (text === '📊 Resumen ahora' || text === '/resumen') {
      const gh = await dispatch('resumen-diario.yml');
      await tg('sendMessage', { chat_id: chatId, text: gh.ok ? '⏳ Generando tu resumen…' : '⚠️ No pude ahora, intenta de nuevo.' });
      return new Response('ok');
    }

    // Buscar cliente: pedimos la cedula con "responder"
    if (text === '🔍 Buscar cliente') {
      await tg('sendMessage', { chat_id: chatId, text: 'Escribe la cédula del cliente:', reply_markup: { force_reply: true } });
      return new Response('ok');
    }

    // Respondio a la pregunta de la cedula -> busqueda
    const rt = msg && msg.reply_to_message;
    if (rt && /cédula/i.test(rt.text || '')) {
      const gh = await dispatch('bot-reporte.yml', { modo: 'cliente', arg: text.trim(), chat: String(chatId) });
      await tg('sendMessage', { chat_id: chatId, text: gh.ok ? '⏳ Buscando…' : '⚠️ No pude buscar, intenta de nuevo.' });
      return new Response('ok');
    }

    // Botones de reporte a pedido
    if (MODOS[text]) {
      const gh = await dispatch('bot-reporte.yml', { modo: MODOS[text], arg: '', chat: String(chatId) });
      await tg('sendMessage', { chat_id: chatId, text: gh.ok ? '⏳ Generando…' : '⚠️ No pude ahora, intenta de nuevo.' });
      return new Response('ok');
    }

    // Cualquier otra cosa
    await tg('sendMessage', { chat_id: chatId, text: 'Usa /menu para ver tus botones.' });
    return new Response('ok');
  }
};
