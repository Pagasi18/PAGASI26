'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { planearFacturas, fechaCorte, repartirAplicaciones } = require('../functions/lib/imprenta-plan');
const { cargarMotor, prepararFactura } = require('../functions/lib/imprenta-fiscal');
const { imprentaDemo } = require('../functions/lib/imprenta-hka-demo');

const motor = cargarMotor(path.resolve(__dirname, '../logic'));
const credito = { id: 'CRED-PRUEBA', cli: 'Cliente Prueba', fecha: '2026-09-01', cuotaQ: 100, totalCuotas: 12, precio: 1100, ini: 300, total: 1200 };
const pago = (id, fecha, monto, extra = {}) => ({ id, cred: credito.id, fecha, monto, estado: 'confirmado', metodo: 'Binance 26', ...extra });
const plan = (pagos, hoy = '2026-12-05', corte = '2026-11-30', extra = {}) => planearFacturas({ credito, pagos, desde: '2026-11-01', hoy, corte,
  ledger: motor.CreditoLedger.generarEstadoCredito(credito, pagos, { today: hoy }), ...extra });

assert.equal(fechaCorte(new Date('2026-12-01T03:59:59Z')), '2026-10-31');
assert.equal(fechaCorte(new Date('2026-12-01T04:00:00Z')), '2026-11-30');
assert.equal(fechaCorte(new Date('2027-01-01T04:00:00Z')), '2026-12-31');
console.log('OK   el cierre cambia de mes a medianoche en Caracas');

const parcial = pago('A', '2026-11-24', 40);
const terminado = pago('B', '2026-12-02', 60);
const antesDelCorte = plan([parcial], '2026-11-29', '2026-10-31');
assert.equal(antesDelCorte.facturas.length, 0);
assert.equal(antesDelCorte.siguienteCorte, '2026-11-30');
const cierre = plan([parcial]).facturas[0];
assert.deepEqual([cierre.motivo, cierre.fecha, cierre.centavos], ['cierre', '2026-11-30', 4000]);
const ambos = plan([terminado, parcial]).facturas;
assert.deepEqual(ambos.map(f => [f.motivo, f.fecha, f.centavos]), [['cierre', '2026-11-30', 4000], ['cuota', '2026-12-02', 6000]]);
const consumidas = Object.fromEntries(cierre.partes.map(p => [p.id, p]));
assert.deepEqual(plan([parcial, terminado], undefined, undefined, { consumidas }).facturas.map(f => f.centavos), [6000]);
console.log('OK   el cierre factura el abono y el mes siguiente solo factura el resto');

const paquete = plan([pago('C', '2026-12-03', 200)]).facturas;
assert.equal(paquete.length, 1);
assert.deepEqual(paquete[0].partes.map(p => p.cuota), [1, 2]);
const mixto = plan([pago('D', '2026-11-27', 150), pago('E', '2026-12-03', 50)]).facturas;
assert.deepEqual(mixto.map(f => [f.motivo, f.centavos]), [['cuota', 10000], ['cierre', 5000], ['cuota', 5000]]);
assert.deepEqual(mixto.map(f => f.partes.map(p => p.cuota)), [[1], [2], [2]]);
console.log('OK   dos cuotas en un pago generan una factura y una cuota y media conserva el abono');

const dosMismoDia = plan([pago('B', '2026-12-03', 100), pago('A', '2026-12-03', 100)]).facturas;
assert.equal(dosMismoDia.length, 2);
assert.deepEqual(dosMismoDia.map(f => f.partes[0].pagoId), ['A', 'B']);
assert.deepEqual(plan([parcial, terminado], undefined, undefined, { numerados: { A: 584 } }).facturas.map(f => f.centavos), [6000]);
assert.throws(() => plan([{ ...parcial, monto: 41 }, terminado], undefined, undefined, { consumidas }), /ya reservada/);
assert.throws(() => plan([{ ...parcial, creadoEn: '2026-12-01T13:00:00Z' }]), /después del cierre/);
assert.equal(plan([pago('F', '2026-11-26', 100, { estado: 'pendiente' })]).facturas.length, 0);
console.log('OK   conserva lo ya facturado y envía a revisión correcciones y registros tardíos');

const montos = repartirAplicaciones([{ centavos: 10000 }, { centavos: 5000 }], { capital: 7281, intereses: 398, protect: 7321 });
assert.deepEqual(montos.map(p => Object.values(p.conceptos).reduce((a, b) => a + b)), [10000, 5000]);
assert.deepEqual(montos.map(p => p.conceptos.capital).reduce((a, b) => a + b), 7281);
const p = pago('D', '2026-11-27', 150);
const r = plan([p]);
const fiscal = prepararFactura(motor, { grupo: r.facturas[0], credito, pagos: [p], aplicaciones: r.aplicaciones,
  ficha: { cedula: 'V12345678', nombre: 'Cliente Prueba', email: 'prueba@example.test', dir: 'Av. Prueba' }, cuentas: [], tasas: { '2026-11-27': { usd: 890 } },
  config: { serie: '001', correoPruebas: 'prueba@example.test' }, hoy: '2026-12-05', hora: '09:00:00 am', numero: '0000000001', transaccion: 'factura001' });
assert.equal(fiscal.documento.DocumentoElectronico.Encabezado.IdentificacionDocumento.FechaEmision, '27/11/2026');
assert.equal(fiscal.documento.DocumentoElectronico.InfoAdicional.find(x => x.Campo === 'Cuota').Valor, '1');
assert.equal(fiscal.documento.DocumentoElectronico.DetallesItems.some(x => x.CodigoPLU === 'CARTERA'), false);
assert.equal(motor.imprentaRevisar(fiscal.documento).length, 0);
console.log('OK   el documento de prueba usa el reparto y la validación fiscal de PAGASI');

(async () => {
  const d = { documento: fiscal.documento };
  const llamadas = [];
  const hka = imprentaDemo({ credenciales: () => ({ usuario: 'demo', clave: 'demo' }), fetchApi: async (url, opts) => {
    const ruta = url.split('/').pop();
    llamadas.push(ruta);
    assert.ok(url.startsWith('https://demoemisionv2.thefactoryhka.com.ve/api/'));
    if (ruta === 'Autenticacion') return { status: 200, json: async () => ({ token: 'fixture' }) };
    if (ruta === 'Emision') return { status: 502, json: async () => ({ codigo: '500' }) };
    assert.equal(JSON.parse(opts.body).numeroDocumento, '0000000001');
    return { status: 200, json: async () => ({ resultado: { numeroControl: '00-00000001', transaccionId: 'factura001' } }) };
  } });
  assert.equal((await hka.emitir(d)).estado, 'por_confirmar');
  assert.deepEqual(await hka.consultar(d), { estado: 'emitida_demo', numeroControl: '00-00000001' });
  assert.deepEqual(llamadas, ['Autenticacion', 'Emision', 'EstadoDocumento']);
  console.log('OK   una respuesta incierta se concilia consultando sin repetir la emisión');
})().catch(err => { console.error(err); process.exitCode = 1; });
