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
  { id: 'excel', origen: 'whatsapp', clienteNombre: 'Hoja Excel', fotoPath: 'archivo.xlsx', leido: { esComprobante: true } },
  { id: 'otro', origen: 'whatsapp', clienteNombre: 'Otro documento', fotoPath: 'archivo.jpg', clasificacionEquipo: 'otro' },
  { id: 'identificado', origen: 'whatsapp', clienteNombre: 'Recibo identificado por el equipo', fotoPath: 'recibo.pdf', clasificacionEquipo: 'comprobante' },
  { id: 'aprobado', origen: 'whatsapp', clienteNombre: 'Recibo ya aprobado', estado: 'aprobado', leido: { esComprobante: true } }
].map(x => Object.freeze({ estado: 'pendiente', credId: 'M-001', ...x }));

let abrePago = 0;
const G = {
  S: { creds: [{ id: 'M-001' }], pagos: [{ id: 'original', monto: 25 }] },
  openAddPago: () => { abrePago++; },
  fmt: () => '$0',
  get db(){ assert.fail('Mostrar la bandeja o ignorar un adjunto no debe acceder a Firebase'); }
};
vm.createContext(G);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../logic/portal.js'), 'utf8'), G);
G._PORTAL_COMPS = datos;
G._PORTAL_COMPS_CARGADO = true;

const html = G.portalComprobantesCard();
assert.match(html, /Recibo leído/);
assert.match(html, /Mi Cuenta/);
assert.match(html, /Recibo identificado por el equipo/);
assert.doesNotMatch(html, /Sin clasificar|Foto dudosa|Adjunto previo|Cédula|Hoja Excel|Otro documento|Recibo ya aprobado/);
assert.equal((html.match(/>Registrar pago<\/button>/g) || []).length, 3);

G.portalCompRegistrar('duda');
G.portalCompRechazar('duda');
assert.equal(abrePago, 0);
assert.deepEqual(G.S.pagos, [{ id: 'original', monto: 25 }]);
assert.equal(datos.find(x => x.id === 'duda').fotoUrl, 'https://storage.example/archivo');

G._PORTAL_COMPS = Array.from({ length: 7 }, (_, i) => ({
  id: 'wa-' + i, origen: 'whatsapp', estado: 'pendiente', credId: '', leido: null, fotoPath: 'archivo.jpg'
}));
assert.equal(G.portalComprobantesCard(), '');
assert.equal(G._PORTAL_COMPS.length, 7);
console.log('OK   Cobranza muestra solo comprobantes pendientes y oculta la bandeja si solo hay adjuntos dudosos');
