// La oferta separada de corregir una inicial se sustituyó por una sola
// confirmación de toda la edición. Ejecutar el guardado público, no un trozo.
const assert=require('node:assert/strict');
const entorno=require('./edicion-entorno.cjs');
const ok=(l,v)=>{assert(v,l);console.log('OK   '+l);};
async function bloquea(caso,preparar,patron){
  const t=entorno();
  preparar(t);
  const antes=JSON.stringify(t.S);
  await assert.rejects(t.guardar(),patron);
  ok(caso,!t.escrituras.length && !t.eventos.length && antes===JSON.stringify(t.S));
}
(async()=>{
  let t=entorno(), antes=JSON.stringify(t.S);
  t.context.respuesta=false;
  ok('Cancelar deja intactos plan, cliente, moto y caja',!await t.guardar() && antes===JSON.stringify(t.S) && !t.escrituras.length);
  const pregunta=t.preguntas[0];
  ok('Una sola confirmación antes de escribir',t.preguntas.length===1 && /M-100/.test(pregunta) && /cancelar no se guardará/.test(pregunta));
  ok('Se muestran cuenta, fecha y dos importes',/Inicial en concesionario/.test(pregunta) && /2026-12-01/.test(pregunta) && /\$880/.test(pregunta) && /\$1800/.test(pregunta));
  ok('También muestra la diferencia en el anticipo',/anticipo/.test(pregunta) && /1320/.test(pregunta) && /950/.test(pregunta));

  t=entorno();
  t.S.pagos.push({id:'abono',cred:t.c.id,fecha:'2026-12-06',monto:120,estado:'confirmado'});
  t.S.movimientos.push({id:'ajeno',monto:30,tipo:'deposito',conceptoPago:'otro'});
  ok('Edición completa',await t.guardar());
  ok('Inicial, depósito, gasto y retiro quedan iguales',[t.p,t.d,t.e1,t.S.movimientos[1]].every(r=>r.monto===1800 && r.montoAnterior===880));
  ok('Se preservan referencia, fecha y cuenta',t.p.referencia==='ABC' && t.p.fecha==='2026-12-01' && t.p.cuenta===t.cuenta);
  ok('Se preserva la auditoría del pago',t.p.editadoPor==='Admin' && t.p.editadoDesde==='credito' && t.p.editadoEn===t.o.sello.iso);
  ok('Anticipo y gasto financiado',t.e2.monto===950 && t.S.movimientos[2].monto===950);
  ok('La moto guarda el precio, la inicial, el plazo financiero y la cuota',t.moto.precio===2750 && t.moto.ini===1800 && t.moto.fin===950 && t.moto.cuotaQ===89 && t.moto.totalPagado===3936);
  ok('No se cambia el sello del contrato',t.c.contratoTexto==='consolidado');
  ok('Las cuotas ya cobradas se vuelven a aplicar sin modificar los abonos',t.c.pagado===1 && t.c.saldoProxCuota===58 && t.c.pagosRegistrados[1].montoPagado===31 && t.S.pagos[1].monto===120 && t.S.pagos[1].fecha==='2026-12-06');
  ok('No se modifican movimientos ajenos',t.S.movimientos[3].monto===30 && t.S.movimientos.length===4);
  ok('Se registra el antes y después',t.eventos.some(e=>e[0]==='credito_editado' && e[3].antes.ini===880 && e[3].ahora.ini===1800 && e[3].ajustes.length===6));

  await bloquea('No modifica pagos pendientes',t=>t.p.estado='pendiente',/conciliarlos/);
  await bloquea('Inicial sin pago',t=>t.S.pagos=[],/conciliarlos/);
  await bloquea('Falta un depósito',t=>t.S.movimientos.shift(),/conciliarlos/);
  await bloquea('Dos depósitos para el mismo pago',t=>t.S.movimientos.push({...t.d,id:'extra'}),/conciliarlos/);
  await bloquea('Dos iniciales no identificadas como partes',t=>t.S.pagos.push({...t.p,id:'duplicado'}),/conciliarlos/);
  await bloquea('Falta el retiro de anticipo',t=>t.S.movimientos.pop(),/conciliarlos/);
  await bloquea('Compra con otro importe',t=>t.e2.monto++,/conciliarlos/);
  await bloquea('Pago con otra moneda',t=>t.p.montoBs=100,/otra moneda/);
  await bloquea('Un contrato firmado no se reasigna',t=>t.o.c.contratoFirmado=true,/firmado/);
  await bloquea('Un crédito cerrado no se reabre',t=>t.o.c.estado='cancelado',/cerrado/);
  await bloquea('No mezcla dos motos con la misma placa',t=>{t.o.u.placa='AA1B22C';t.o.placa=true;t.S.motos.push({id:2,placa:'aa1b22c'});},/otra moto/);
  await bloquea('No permite reemplazar un serial por el de otra unidad',t=>{t.o.u.serialMotor='AB1234';t.S.motos.push({id:2,serialMotor:'AB1234'});},/otra moto/);
  await bloquea('Un importe financiado inconsistente no pasa',t=>t.o.u.fin=999,/coincidir/);
  await bloquea('No desaparece el exceso de pagos sobre el nuevo plan',t=>t.S.pagos.push({cred:t.c.id,id:'A',monto:2200}),/pagos y cargos/);
  await bloquea('No se borra una cuota histórica sin su pago',t=>t.o.c.pagado=1,/reconstruir/);
  await bloquea('No se borra un abono parcial sin su pago',t=>t.o.c.pagosRegistrados=[{cuota:1,montoPagado:15}],/reconstruir/);
  t=entorno(); t.c.estado=t.o.c.estado='mora'; t.c.mora=t.o.c.mora=33;
  t.o.u={fecha:'2026-12-14'};t.o.corta=true;
  ok('Una fecha corregida recalcula el atraso con el día del servidor',await t.guardar() && t.c.estado==='activo' && t.c.mora===0);
  t=entorno();t.o.u={fecha:'2026-12-02'};t.o.corta=true;t.d.fecha=t.p.fecha='2026-12-05';
  ok('La inicial recibida al aprobar conserva su fecha posterior',await t.guardar() && t.p.fecha==='2026-12-05' && t.d.fecha===t.p.fecha && t.e1.fecha==='2026-12-02');

  const partida=entorno.partida;
  await bloquea('Un plan nuevo no encubre diferencias anteriores',t=>{t.o.u={cuotaQ:91,total:2184};t.moto.ini=890;},/compra anterior/);
  await bloquea('Parte faltante identificada por su número',t=>{partida(t);t.S.pagos.pop();},/conciliarlos/);
  await bloquea('Protege las cuentas de los egresos',t=>t.e1.forma='Otra',/conciliarlos/);
  await bloquea('No mezcla cambios de estado y de fecha',t=>{t.o.corta=true;t.o.u={estado:'cancelado',fecha:'2026-12-02'};},/por separado/);
  t=entorno();partida(t);t.o.pedir=()=>null;
  ok('Cancelar un reparto no guarda la venta',!await t.guardar() && !t.escrituras.length);
  t.o.pedir=()=> '1000,25';
  await t.guardar();
  ok('Inicial dividida en dos cuentas confirmadas, exacta al centavo',t.p.monto===1000.25 && t.S.pagos[1].monto===799.75 && t.S.egresos[2].monto===799.75 && t.S.movimientos[4].monto===799.75 && t.c.inicialPartes[1].monto===799.75);
  t=entorno();t.o.u={ini:0,fin:2200};
  ok('Si se verifica una inicial de cero, se conserva la trazabilidad y la sede cubre el precio',await t.guardar() && t.p.monto===0 && t.e1.monto===0 && t.e2.monto===2200);
  t=entorno();t.o.u={fecha:'2026-12-02'};t.o.corta=true;
  t.S.pagos.push({id:'pago',cred:t.c.id,monto:125,fecha:'2026-12-08'});
  ok('La fecha de venta se traslada en las partidas automáticas',await t.guardar() && [t.p,t.d,t.e1,t.e2,...t.S.movimientos].every(r=>r.fecha==='2026-12-02') && t.S.pagos[1].fecha==='2026-12-08');
  t=entorno();t.o.u={cuotaQ:100,cuotaM:200,total:2400,planModo:'custom'};
  t.o.c.cargos=[{monto:12,cuotas:[{numero:1,monto:12}]}];t.o.u.total+=12;
  ok('Una cuota nueva mantiene los cargos extra y no toca la caja',await t.guardar() && t.c.saldoProxCuota===112 && t.moto.total===2400 && !t.p.editadoEn && !t.e2.editadoEn);
  t=entorno();t.o.u={notas:'teléfono actualizado'};t.p.monto=830;
  ok('Editar solo datos de contacto no corrige diferencias históricas',await t.guardar() && t.p.monto===830 && t.c.ini===880 && !t.preguntas.length);
  t=entorno();t.c.estado=t.o.c.estado='pendiente_revision';t.c.motoCreadaEnSolicitud=t.o.c.motoCreadaEnSolicitud=false;delete t.moto.creadaEnCredito;
  t.S.pagos=[];t.S.movimientos=[];t.S.egresos=[];
  ok('Una solicitud pendiente no crea pagos hasta la aprobación',await t.guardar() && !t.S.pagos.length && t.c.estado==='pendiente_revision');
})().catch(e=>{console.error(e);process.exitCode=1;});
