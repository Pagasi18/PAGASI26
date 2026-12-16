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

// Solo los datos de la ficha que el vendedor puede consultar al preparar una
// solicitud. Las notas internas, documentos, evaluaciones y operaciones no viajan.
const camposPerfil = [
  'tel','wa','email','fecha_nacimiento','rif','nacionalidad','emergencia','conocio',
  'pep','pep_detalle','ciudad','estado_ubi','dir','vivienda','tiempo_dir',
  'terremoto_afectado','terremoto_danos','trabajo','empresa','cargo','dir_trabajo',
  'tel_trabajo','antiguedad','ingreso','ingreso_familiar','ingreso_rango','ingreso_exacto',
  'ingreso_comprobante','dia_cobro','remesas','dependientes','historial','deudas',
  'deuda_mensual','banco_estado','banco_nombre','banco_cobro','cuenta_digitos','ahorro',
  'cashea','cashea_nivel','cashea_estado','cashea_deuda','cashea_monto','cashea_cuotas_pend',
  'cashea_linea','cashea_compras_activas','cashea_prox_monto','cashea_verificado','cashea_obs',
  'fiador','fiador_nom','fiador_ci','fiador_dir','fiador_tel','fiador_rel','fiador_ing',
  'fiador_rif','fiador_email','uso_moto','moto_previa','moto_interes_modelo',
  'moto_interes_sede','inicial_rango'
];
const camposRef = ['nom','ci','tel','rel','obs'];
const referencias = ['ref1','ref2'];
const proyeccion = camposPerfil.concat(referencias.flatMap(k => camposRef.map(f => k+'.'+f)));

function copiarCampos(origen, campos) {
  const salida = {};
  for (const clave of campos) {
    const v = origen[clave];
    if (typeof v === 'string' && v.trim()) salida[clave] = v.trim();
    else if (Number.isFinite(v) || typeof v === 'boolean') salida[clave] = v;
  }
  return salida;
}

function perfilSolicitud(c) {
  const perfil = copiarCampos(c, camposPerfil);
  if (perfil.cuenta_digitos != null) perfil.cuenta_digitos = String(perfil.cuenta_digitos).replace(/\D/g, '').slice(-4);
  for (const k of referencias) {
    const ref = copiarCampos(c[k] || {}, camposRef);
    if (Object.keys(ref).length) perfil[k] = ref;
  }
  return perfil;
}

async function buscar(db, quien, valor, ahora = Date.now(), conPerfil = false) {
  if (!quien || quien.empresa !== '26' || quien.rol !== 'Vendedor Concesionario' ||
      !quien.uid || !Array.isArray(quien.sedes) || !quien.sedes.some(s => typeof s === 'string' && s.trim())) {
    fallo(403, 'Esta consulta requiere un vendedor de concesionario con sede asignada.');
  }
  const ci = normalizar(valor);
  if (!ci) fallo(400, 'Escribe la cédula completa.');
  await consumir(db, quien.uid, ahora);
  const resultado = await db.collection('clientes').where('cedula', 'in', variantes(ci))
    .select('id', 'nombre', 'cedula', 'eliminado', ...(conPerfil === true ? proyeccion : [])).get();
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
  const cliente = { id: c.id ?? doc.id, nombre: c.nombre.trim(), cedula: ci };
  if (conPerfil === true) cliente.perfil = perfilSolicitud(c);
  return { cliente };
}

module.exports = { buscar, normalizar, variantes };
