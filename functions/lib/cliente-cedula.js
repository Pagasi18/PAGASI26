'use strict';

// La búsqueda se hace con el SDK del servidor. Las reglas de clientes, créditos,
// pagos y contratos para un vendedor siguen limitadas a sus sedes.
function normalizar(valor) {
  if (typeof valor !== 'string' || valor.length > 24) return '';
  const m = valor.trim().toUpperCase().match(/^(?:([VEJGP])[ -]?)?(\d{5,9}|\d{1,3}(?:[. ]\d{3}){1,2})$/);
  if (!m) return '';
  const numero = m[2].replace(/[. ]/g, '');
  if (numero.length < 5 || /^0+$/.test(numero)) return '';
  return (m[1] || 'V') + '-' + numero;
}

// Igualdad en cada formato histórico, incluso cuando falta el guion.
// Una cédula sin letra se interpreta como V, igual que en el formulario.
function variantes(ci) {
  const [letra, numero] = ci.split('-');
  const miles = numero.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const valores = new Set();
  for (const prefijo of [letra, letra.toLowerCase()]) {
    for (const separador of ['-', '', ' ']) {
      for (const formato of [numero, miles, miles.replace(/\./g, ' ')]) {
        valores.add(prefijo + separador + formato);
      }
    }
  }
  if (letra === 'V') {
    valores.add(numero).add(miles).add(miles.replace(/\./g, ' '));
    if (String(Number(numero)) === numero) valores.add(Number(numero));
  }
  return [...valores];
}

function fallo(status, mensaje) {
  throw Object.assign(new Error(mensaje), { status });
}

// Una cuenta tiene el mismo tope en todas las instancias del servicio.
// El contador privado guarda solo cantidades y periodos, nunca cédulas.
async function consumir(db, uid, ahora) {
  const ref = db.collection('limitesConsultaCedula').doc(uid);
  const minuto = Math.floor(ahora / 60000);
  const dia = Math.floor((ahora - 4 * 3600000) / 86400000);
  await db.runTransaction(async tx => {
    const previo = (await tx.get(ref)).data() || {};
    const porMinuto = previo.minuto === minuto ? previo.porMinuto + 1 : 1;
    const porDia = previo.dia === dia ? previo.porDia + 1 : 1;
    if (porMinuto > 20 || porDia > 200) fallo(429, 'Límite de consultas alcanzado. Intenta más tarde o consulta con Administración.');
    tx.set(ref, { minuto, dia, porMinuto, porDia });
  });
}

async function buscar(db, quien, valor, ahora = Date.now()) {
  if (!quien || quien.empresa !== '26' || quien.rol !== 'Vendedor Concesionario' ||
      !quien.uid || !Array.isArray(quien.sedes) || !quien.sedes.some(s => typeof s === 'string' && s.trim())) {
    fallo(403, 'Esta consulta requiere un vendedor de concesionario con sede asignada.');
  }
  const ci = normalizar(valor);
  if (!ci) fallo(400, 'Escribe la cédula completa.');
  await consumir(db, quien.uid, ahora);
  const resultado = await db.collection('clientes').where('cedula', 'in', variantes(ci))
    .select('id', 'nombre', 'cedula', 'eliminado').get();
  const filas = resultado.docs.filter(d => {
    const c = d.data();
    return !c.eliminado && normalizar(String(c.cedula)) === ci;
  });
  if (!filas.length) return { cliente: null };
  const doc = filas[0], c = doc.data();
  if (filas.length !== 1 || typeof c.nombre !== 'string' || !c.nombre.trim() ||
      (c.id != null && String(c.id) !== doc.id)) {
    fallo(409, 'Esa cédula requiere revisión de Administración. No crees otra ficha.');
  }
  return { cliente: { id: c.id ?? doc.id, nombre: c.nombre.trim(), cedula: ci } };
}

module.exports = { buscar, normalizar, variantes };
