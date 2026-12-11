'use strict';

const assert = require('node:assert/strict');
const Control = require('../logic/imprenta-control');
const Plan = require('../logic/imprenta-plan');
const Ledger = require('../logic/credito-ledger');

const credito = { id:'CR-101', cli:'Cliente de prueba', fecha:'2026-09-01', cuotaQ:100, totalCuotas:12 };
const pago = (id, fecha, monto, extra = {}) => ({ id, cred:credito.id, fecha, monto, estado:'confirmado', ...extra });
const pagos = [pago('A','2026-11-27',150), pago('B','2026-12-02',20), pago('C','2026-12-04',30)];
const datos = Control.simular({creds:[credito],pagos},'2026-11','2026-12-04','2026-11-30',Ledger,Plan);
const filas = Control.resumir(datos.documentos,'2026-11');
assert.equal(datos.revision.length,0);
assert.equal(filas.length,1);
assert.deepEqual([filas[0].cuota,filas[0].alCierre,filas[0].saldoAlCierre,filas[0].despues,filas[0].saldo,filas[0].estado],
  [2,5000,5000,5000,0,'Cuota completada']);
assert.equal(Control.resumir(datos.documentos,'2026-12').length,0);
assert.equal(filas[0].facturasCierre[0].fecha,'2026-11-30');
assert.equal(filas[0].facturasDespues[0].fecha,'2026-12-04');
const antes = Control.resumir(datos.documentos.filter(d => d.fecha <= '2026-11-30'),'2026-11')[0];
assert.equal(antes.saldo,5000);
assert.equal(antes.estado,'Pendiente de completar');
console.log('OK   se conserva el saldo histórico de noviembre y diciembre queda ligado a la misma cuota');

const emitidas = datos.documentos.map((d,i) => ({...d, numero:String(i+1), numeroControl:'00-001'+i, resumen:{bs:12345+i}}));
const asientos = new Map([['A',{numero:'AB-A',debe:80,haber:80,descargado:true}],['B',{numero:'AB-B',debe:10,haber:10}],['C',{numero:'AM-003',debe:15,haber:15}]]);
const reales = Control.resumir(emitidas,'2026-11',asientos)[0];
assert.equal(reales.facturasCierre[0].numero,'2');
assert.equal(reales.facturasCierre[0].control,'00-0011');
assert.equal(reales.facturasCierre[0].fiscalBs,12346);
assert.deepEqual(reales.facturasDespues[0].asientos.map(a => a.numero),['AB-B','AM-003']);
assert.equal(Control.estadoAsiento(reales.facturasCierre[0].asientos[0]),'Cuadra');
asientos.get('A').montoCambio = true;
assert.equal(Control.resumir(emitidas,'2026-11',asientos)[0].estado,'Revisar');
console.log('OK   números, controles e importes fiscales se vinculan con los asientos correspondientes');

const duplicado = {...emitidas[2],id:'DUPLICADO'};
const control = Control.resumir(emitidas.concat(duplicado),'2026-11')[0];
assert.equal(control.despues,5000);
assert.equal(control.estado,'Revisar');
assert.equal(Control.resumir(emitidas.concat(emitidas[2]),'2026-11')[0].estado,'Cuota completada');
console.log('OK   una parte aplicada a dos facturas se marca para revisión y mantiene un solo importe');

const tarde = Control.simular({creds:[credito],pagos:[pago('T','2026-11-29',50,{creadoEn:'2026-12-01T12:00:00Z'})]},
  '2026-11','2026-12-04','2026-11-30',Ledger,Plan);
assert.equal(tarde.documentos.length,0);
assert.equal(tarde.revision.length,1);
console.log('OK   muestra cobros registrados después del cierre para revisar');
