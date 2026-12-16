'use strict';

// Lectura puntual de una persona. No se aceptan rutas, sedes, números de contrato
// ni consultas por nombre del navegador. Cada apertura vuelve a comprobar la cédula.
const { createHash } = require('node:crypto');
const { buscar, normalizar } = require('./cliente-cedula');
const campos = lista => lista.split(' ');
const contrato = campos('id clienteId cli fecha creado estado modelo marca anio color placa vin serialChasis serialMotor uso_moto precio ini cuota cuotaQ totalCuotas plazo contratoVersion contratoTexto contratoFirmado fechaContratoFirmado clientePorCedula fiador_tiene fiador_nom fiador_ci fiador_tel fiador_dir fiador_rif fiador_email fiador_rel fiador_ing creadoPor aprobadoPor');
const datos = campos('actividad analista aprobadoPor certOrigenNum facturaFecha facturaNum fiadorProfesion ingresoMensual otrosTexto pep pepDetalle polizaCia polizaNum verificado verificadoFecha');
const checks = campos('cedCli rifCli domCli ingCli refCli cedFia rifFia domFia ingFia factura finiquito certOrigen poliza fotos');
const borrador = campos('ci rif nacionalidad tel wa email dir_det ciudad_res ciudad estado_ubi empresa cargo emp dir_trabajo tel_trabajo ing');
const moto = campos('marca modelo anio tipo color placa serialChasis serialMotor vin');
const pago = campos('cred fecha monto metodo referencia estado tipoOperacion esInicial');
const camposCredito = [...contrato, 'concesionarioId','motoId','eliminado','rechazadoEn','notas','documentos','vendedorUid',
  ...datos.map(k=>'docsContrato.'+k),'docsContrato.recaudos',...borrador.map(k=>'wizardDraft.'+k),'wizardDraft._docsTempKey'];

function elegir(o, claves) {
  const r = {};
  for (const k of claves) {
    const v = o && o[k];
    if (typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v)) r[k] = v;
  }
  return r;
}
function fallo(status, mensaje) { throw Object.assign(new Error(mensaje), {status}); }
function clave(id) { return (typeof id==='string' || Number.isSafeInteger(id)) && !!String(id) && !String(id).includes('/'); }

function notasDe(valor, origen) {
  const lista = Array.isArray(valor) ? valor : [valor];
  return lista.map(n => {
    const texto = typeof n === 'string' ? n : n && (n.texto || n.titulo);
    if (typeof texto !== 'string' || !texto.trim()) return null;
    return {origen, texto:texto.trim(), ...elegir(n,['autor','fecha','creado'])};
  }).filter(Boolean);
}

// Nunca enviar tokens de descarga ni resolver URLs indicadas en una ficha.
// Las cargas del asistente tienen su propia carpeta temporal, distinta por solicitud.
function anexos(fila, persona, credito, destino) {
  for (const d of Array.isArray(fila.documentos) ? fila.documentos : []) {
    if (!d || d.eliminado) continue;
    const ruta = typeof d.path === 'string' ? d.path : '';
    const partes = ruta.split('/');
    const carpeta = partes.slice(1,-2).join('/');
    const t = credito && (fila.wizardDraft || {})._docsTempKey;
    const temporal = typeof t==='string' && /^TMP-\d+-\d+$/.test(t) &&
      (carpeta===t || (clave(fila.vendedorUid) && carpeta==='TMP-solicitudes/'+fila.vendedorUid+'/'+t));
    const propia = partes.length===4 && (partes[1]===String(persona.id) ||
      (/^[VEJGP]-/i.test(partes[1]) && normalizar(partes[1])===persona.cedula));
    const valida = partes[0]==='clientes' && (propia || temporal) && ['documentos','docs'].includes(partes.at(-2)) &&
      partes.every(p=>p && p!=='.' && p!=='..' && !/[\\\x00-\x1f]/.test(p));
    const local = typeof d.url==='string' && /^data:[\w.+/-]*;base64,[\dA-Za-z+/=]+$/.test(d.url);
    if (!valida && !local) continue;
    const fuente = local ? d.url : ruta;
    const llave = createHash('sha256').update(fuente).digest('hex');
    if (!destino.has(llave)) destino.set(llave, {
      info:{ llave, origen:credito || 'Ficha', ...elegir(d,['label','name','uploadedAt','size']) },
      ruta:local?'':ruta, contenido:local?d.url:''
    });
  }
}

async function archivo(doc, bucket) {
  if (!doc) fallo(404,'El archivo ya no está disponible en esta ficha.');
  let bytes;
  if (doc.contenido) {
    bytes=Buffer.from(doc.contenido.split(',')[1],'base64');
  } else {
    const f=bucket().file(doc.ruta);
    const [meta]=await f.getMetadata();
    if (Number(meta.size)>9*1024*1024) fallo(413,'El archivo supera el tamaño de vista previa.');
    [bytes]=await f.download({end:9*1024*1024-1});
  }
  if (!bytes.length) fallo(404,'Archivo vacío.');
  return {bytes};
}

async function historial(db, quien, pedido, bucket) {
  const {cliente} = await buscar(db,quien,pedido.cedula);
  if (!cliente || !clave(pedido.clienteId) || String(pedido.clienteId)!==String(cliente.id))
    fallo(409,'Vuelve a buscar la cédula y confirma al titular.');
  const id=String(cliente.id), ids=[id];
  if (/^\d+$/.test(id) && Number.isSafeInteger(Number(id)) && String(Number(id))===id) ids.push(Number(id));
  const [ficha, filas] = await Promise.all([
    db.collection('clientes').doc(id).get(),
    db.collection('creditos').where('clienteId','in',ids).select(...camposCredito).get()
  ]);
  const persona = ficha.data();
  if (!persona || persona.eliminado || normalizar(String(persona.cedula))!==cliente.cedula ||
      String(persona.id??id)!==id || String(persona.nombre).trim()!==cliente.nombre)
    fallo(409,'Cambió la ficha. Vuelve a buscar la cédula.');
  const vigentes=[];
  const docs=new Map();
  anexos(persona,cliente,null,docs);
  for (const doc of filas.docs) {
    const c=doc.data();
    if (String(c.clienteId)!==id || String(c.id??doc.id)!==doc.id || c.eliminado || c.rechazadoEn ||
        !['activo','mora','completado','cancelado','recuperado','recuperada'].includes(c.estado)) continue;
    if (c.wizardDraft?.ci && normalizar(String(c.wizardDraft.ci))!==cliente.cedula) continue;
    c.id=doc.id;
    vigentes.push(c);
    anexos(c,cliente,doc.id,docs);
  }
  if (pedido.archivo!==undefined) return archivo(docs.get(pedido.archivo),bucket);
  const notas=notasDe(persona.notas||persona.obs,'Ficha');
  const pagos=[];
  const referencias=new Map();
  function leer(col, key, mascara) {
    if (!clave(key)) return Promise.resolve({});
    const k=col+'/'+key;
    if (!referencias.has(k)) referencias.set(k,db.collection(col).doc(String(key)).get().then(d=>elegir(d.data(),mascara)));
    return referencias.get(k);
  }
  const contratos=await Promise.all(vigentes.map(async c=>{
    notas.push(...notasDe(c.notas,c.id));
    const credito=elegir(c,contrato);
    credito.docsContrato={...elegir(c.docsContrato,datos),recaudos:elegir(c.docsContrato?.recaudos,checks)};
    if (c.clientePorCedula) credito.wizardDraft=elegir(c.wizardDraft,borrador);
    const [sede,vehiculo]=await Promise.all([leer('concesionarios',c.concesionarioId,['nombre','rif']),leer('motos',c.motoId,moto)]);
    return {credito,sede,moto:vehiculo};
  }));
  const creditos=vigentes.map(c=>c.id);
  for (let i=0;i<creditos.length;i+=30) {
    const grupo=creditos.slice(i,i+30);
    const lote=await db.collection('pagos').where('cred','in',grupo).select(...pago,'eliminado','anulado').get();
    for (const doc of lote.docs) {
      const p=doc.data();
      if (!grupo.includes(p.cred) || p.eliminado) continue;
      pagos.push({...elegir(p,pago),...(p.anulado?{estado:'anulado'}:{})});
    }
  }
  contratos.sort((a,b)=>String(b.credito.fecha||'').localeCompare(String(a.credito.fecha||'')));
  pagos.sort((a,b)=>String(b.fecha||'').localeCompare(String(a.fecha||'')));
  return {historial:{clienteId:cliente.id, contratos, pagos, documentos:[...docs.values()].map(d=>d.info), notas}};
}

module.exports={historial};
