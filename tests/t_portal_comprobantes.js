// Bandeja de Cobranza con adjuntos de WhatsApp antiguos y nuevos, sin Firebase.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const datos = [
  { id: 'pagosi', origen: 'whatsapp', clienteNombre: 'Recibo leído', fotoPath: 'recibo.jpg', leido: { esComprobante: true } },
  { id: 'portal', origen: 'portal', clienteNombre: 'Mi Cuenta' },
  { id: 'duda', origen: 'whatsapp', clienteNombre: 'Foto dudosa', fotoUrl: 'https://storage.example/archivo', fotoPath: 'archivo.jpg', leido: null },
  { id: 'antiguo', origen: 'whatsapp', clienteNombre: 'Adjunto previo', fotoPath: 'archivo.pdf' },
  { id: 'cedula', origen: 'whatsapp', clienteNombre: 'Cédula', fotoPath: 'cedula.jpg', leido: { esComprobante: false } },
  { id: 'excel', origen: 'whatsapp', clienteNombre: 'Hoja Excel', fotoPath: 'archivo.xlsx' },
  { id: 'otro', origen: 'whatsapp', clienteNombre: 'Otro documento', fotoPath: 'archivo.jpg', clasificacionEquipo: 'otro' }
].map(x => ({ estado: 'pendiente', credId: 'M-001', ...x }));

let abrePago = 0;
let permitir = true;
let cambios = [];
const avisos = [];
const registros = new Map(datos.map(d => [d.id, { ...d }]));
const G = {
  S: { creds: [{ id: 'M-001' }], pagos: [{ id: 'original', monto: 25 }], currentUser: { nombre: 'Equipo' } },
  confirm: () => permitir,
  toast: t => avisos.push(t),
  openAddPago: () => { abrePago++; },
  fmt: () => '$0',
  db: {
    collection: nombre => {
      assert.equal(nombre, 'comprobantes');
      return {
        doc: id => id,
        get: async () => ({ docs: Array.from(registros.values(), d => ({ id: d.id, data: () => ({ ...d }) })) })
      };
    },
    runTransaction: callback => callback({
      get: async id => ({ exists: registros.has(id), data: () => registros.get(id) }),
      update: (id, upd) => { cambios.push(upd); Object.assign(registros.get(id), upd); }
    })
  }
};
vm.createContext(G);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../logic/portal.js'), 'utf8'), G);
G._PORTAL_COMPS = datos;
G._PORTAL_COMPS_CARGADO = true;

(async () => {
  const html = G.portalComprobantesCard();
  const corte = html.indexOf('<details');
  assert.ok(corte > 0);
  assert.match(html.slice(0, corte), /Recibo leído/);
  assert.match(html.slice(0, corte), /Mi Cuenta/);
  assert.doesNotMatch(html.slice(0, corte), /Foto dudosa|Adjunto previo/);
  assert.match(html.slice(corte), /Sin clasificar · WhatsApp \(2\)/);
  assert.match(html.slice(corte), /Foto dudosa[\s\S]*Adjunto previo/);
  assert.doesNotMatch(html.slice(corte), /<details[^>]+open|Registrar pago|Rechazar/);
  assert.doesNotMatch(html, /Cédula|Hoja Excel|Otro documento/);

  G.portalCompRegistrar('duda');
  assert.equal(abrePago, 0);
  permitir = false;
  await G.portalClasificarAdjunto('duda', true);
  assert.equal(cambios.length, 0);
  permitir = true;
  await G.portalClasificarAdjunto('duda', true);
  assert.equal(cambios[0].clasificacionEquipo, 'comprobante');
  assert.deepEqual(Object.keys(cambios[0]).sort(), ['clasificacionEquipo', 'clasificadoEn', 'clasificadoPor']);
  assert.match(G.portalComprobantesCard().split('<details')[0], /Foto dudosa/);
  assert.equal(registros.get('duda').fotoUrl, 'https://storage.example/archivo');

  // Si otro operador ya resolvió el registro, la transacción conserva su decisión.
  registros.get('antiguo').estado = 'aprobado';
  await G.portalClasificarAdjunto('antiguo', false);
  assert.equal(cambios.length, 1);
  assert.equal(registros.get('antiguo').estado, 'aprobado');
  assert.equal(abrePago, 0);
  assert.deepEqual(G.S.pagos, [{ id: 'original', monto: 25 }]);
  console.log('OK   Separación, reclasificación y conservación de adjuntos de WhatsApp');
})().catch(e => { console.error(e); process.exitCode = 1; });
