// Cierre de mes (el contador y Adam, 1-dic-2026), solo PAGASI 26: una factura de proveedor va al mes de SU fecha
// mientras ese mes esté abierto; cerrado el mes, lo que se registre después va de primero en el mes siguiente.
// Rige desde noviembre de 2026: lo anterior queda como estaba. No toca montos.
const fs=require('fs'), path=require('path'), vm=require('vm');
const ROOT=path.join(__dirname,'..');
let pass=0, fail=0; const ok=(l,v)=>{ if(v){pass++;console.log('OK   '+l);} else {fail++;console.log('FALLA '+l);} };
const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const C=require('../logic/cierre-mes.js');
const doc=(id,gasto,factura,creado)=>({ clave:'eg:'+id, fecha:gasto, monto:100, concepto:'x', categoria:'otros', fiscal: factura?{ fecha:factura, proveedor:'P', rif:'J-1', numero:'F'+id, control:'00-1', base:100, alicuota:0.16 }:null, egresos:[{ id, creadoEn:creado }] });
const abierto={ desde:'2026-11', meses:{} };
const novCerrado={ desde:'2026-11', meses:{ '2026-11':{ en:'2026-12-14T20:00:00.000Z', por:'Contador' } } };
const P=(g,c)=>C.cierrePeriodoCompra(g,c);

ok('el caso del contador: factura del 26-nov registrada el 1-dic va a NOVIEMBRE mientras noviembre esté abierto', P(doc(1,'2026-12-01','2026-11-26','2026-12-01T15:00:00.000Z'),abierto).periodo==='2026-11' && !P(doc(1,'2026-12-01','2026-11-26','2026-12-01T15:00:00.000Z'),abierto).tarde);
ok('sin cierre de mes (PAGASI 18) el mes es el del gasto, como siempre', P(doc(1,'2026-12-01','2026-11-26','2026-12-01T15:00:00.000Z'),null).periodo==='2026-12');
ok('cerrado noviembre, lo que ya estaba registrado se queda en noviembre', P(doc(2,'2026-12-01','2026-11-26','2026-12-01T15:00:00.000Z'),novCerrado).periodo==='2026-11' && !P(doc(2,'2026-12-01','2026-11-26','2026-12-01T15:00:00.000Z'),novCerrado).tarde);
const tardia=P(doc(3,'2026-12-20','2026-11-26','2026-12-20T15:00:00.000Z'),novCerrado);
ok('cerrado noviembre, una factura de noviembre registrada después va a diciembre, marcada tarde', tardia.periodo==='2026-12' && tardia.tarde===true);
const dosCerrados={ desde:'2026-11', meses:{ '2026-11':{ en:'2026-12-14T20:00:00.000Z' }, '2026-12':{ en:'2027-01-14T20:00:00.000Z' } } };
ok('si el mes siguiente también está cerrado, salta al primero abierto; y al cerrarse ese, se queda ahí', P(doc(4,'2027-01-20','2026-11-26','2027-01-20T15:00:00.000Z'),dosCerrados).periodo==='2027-01' && P(doc(3,'2026-12-20','2026-11-26','2026-12-20T15:00:00.000Z'),dosCerrados).periodo==='2026-12');
ok('un gasto anterior a noviembre de 2026 no se mueve aunque su factura sea de otro mes', P(doc(5,'2026-10-03','2026-09-28','2026-10-03T15:00:00.000Z'),abierto).periodo==='2026-10' && P(doc(5,'2026-10-03','2026-09-28','2026-10-03T15:00:00.000Z'),novCerrado).periodo==='2026-10');
const vieja=P(doc(6,'2026-11-02','2026-10-30','2026-11-02T15:00:00.000Z'),abierto);
ok('gasto de noviembre con factura de octubre: sigue en noviembre (octubre ya no se toca), de primero', vieja.periodo==='2026-11' && vieja.tarde===true);
ok('sin datos de factura se usa la fecha del gasto; reabrir un mes lo deja abierto', P(doc(7,'2026-11-15',null,'2026-11-15T15:00:00.000Z'),novCerrado).periodo==='2026-11' && P(doc(3,'2026-12-20','2026-11-26','2026-12-20T15:00:00.000Z'),{ desde:'2026-11', meses:{ '2026-11':{ en:'', reabiertoEn:'2027-01-05T10:00:00.000Z' } } }).periodo==='2026-11');
ok('cada documento cae en un solo mes: ninguno se pierde ni se repite', (()=>{ const ds=[doc(1,'2026-12-01','2026-11-26','2026-12-01T15:00:00.000Z'),doc(3,'2026-12-20','2026-11-26','2026-12-20T15:00:00.000Z'),doc(5,'2026-10-03','2026-09-28','2026-10-03T15:00:00.000Z'),doc(6,'2026-11-02','2026-10-30','2026-11-02T15:00:00.000Z'),doc(8,'2026-11-28','2026-12-02','2026-11-28T15:00:00.000Z')]; const meses=['2026-09','2026-10','2026-11','2026-12','2027-01']; return ds.every(g=>meses.filter(m=>P(g,novCerrado).periodo===m).length===1); })());
ok('mes siguiente: diciembre → enero del otro año', C._cmSiguiente('2026-12')==='2027-01' && C._cmSiguiente('2026-09')==='2026-10' && C._cmNombre('2026-11')==='noviembre de 2026');

// Dentro del Libro de Compras (y del 06, que usa las mismas filas)
const G={ console:{log(){},warn(){}}, Math, JSON, Date, String, Number, Object, Array, parseFloat, parseInt, isNaN, isFinite, S:{}, toast(){}, nav(){} };
G.window=G; G.globalThis=G; vm.createContext(G);
['logic/categorias-egreso.js','logic/exportar.js','logic/libros-iva.js'].forEach(f=>{ try{ vm.runInContext(src(f),G); }catch(e){} });
vm.runInContext(src('logic/cierre-mes.js'),G);
const docs=[doc(1,'2026-12-01','2026-11-26','2026-12-01T15:00:00.000Z'),doc(3,'2026-12-20','2026-11-26','2026-12-20T15:00:00.000Z'),doc(9,'2026-12-05','2026-12-04','2026-12-05T15:00:00.000Z'),doc(10,'2026-11-10','2026-11-09','2026-11-10T15:00:00.000Z')];
const filas=(per,c)=>vm.runInContext('lbComprasFilas('+JSON.stringify(docs)+', "'+per+'", { cierre: '+JSON.stringify(c)+' })',G);
const nov=filas('2026-11',novCerrado), dic=filas('2026-12',novCerrado), dicViejo=filas('2026-12',null);
ok('libro de noviembre: la del 9-nov y la del 26-nov registrada el 1-dic', nov.length===2 && nov.map(f=>f.clave).join()==='eg:10,eg:1');
ok('libro de diciembre: la registrada tarde va de PRIMERA, antes que la de diciembre', dic.length===2 && dic[0].clave==='eg:3' && dic[0].tarde===true && dic[0].oper===1 && dic[1].clave==='eg:9' && !dic[1].tarde);
ok('sin cierre de mes el libro queda como antes: por la fecha del gasto', dicViejo.length===3 && filas('2026-11',null).length===1);
const calc=vm.runInContext('lbComprasCalculo('+JSON.stringify(dic)+', "2026-12", "MES")',G);
ok('el libro avisa cuántas van registradas tarde y no las cuenta como "fecha fuera del mes"', calc.controles.some(c=>/registradas tarde/.test(c.concepto)&&c.estado==='AVISO: 1') && calc.controles.find(c=>/fuera del mes/.test(c.concepto)).estado==='OK');
ok('los montos del libro no cambian: solo el mes en que aparece', nov.concat(dic).every(f=>f.base===100 && f.iva===16 && f.total===116));

const cm=src('logic/cierre-mes.js'), lb=src('logic/libros-iva.js'), qb=src('logic/quickbooks.js'), h=src('admin.html');
ok('solo PAGASI 26 y desde noviembre de 2026; PAGASI 18 sigue igual', /var CIERRE_DESDE = \{ '26': '2026-11' \};/.test(cm) && C.CIERRE_DESDE['18']===undefined);
ok('cierra el contador o un administrador, solo un mes ya terminado; reabre solo un administrador', /function cierrePuede\(\)\{ return \(typeof isAdminUser === 'function' && isAdminUser\(\)\) \|\| /.test(cm) && /periodo >= _cmHoyMes\(\)\)\{ toast\('Ese mes no se puede cerrar todavía'/.test(cm) && /Solo un administrador reabre un mes/.test(cm));
ok('cerrar y reabrir quedan en la bitácora', /'mes_cerrado'\)/.test(cm) && /'mes_reabierto'\)/.test(cm) && /logActividad\(accion, 'reportes', periodo, dato\)/.test(cm));
ok('la franja del cierre sale en el Libro de Compras y en el 03, 04 y 06', /cierreBarraHtml\(st\.periodo\)/.test(lb) && /tipo === 'compras'\) && typeof cierreBarraHtml === 'function' \? cierreBarraHtml\(D\.st\.periodo\)/.test(qb));
ok('no bloquea ni cambia cobros, pagos ni créditos', !/savePago|S\.pagos|S\.creds|saveEgreso/.test(cm));
ok('si no se puede leer el estado del cierre, no reintenta en cada repintado (no hay bucle)', /if\(_cm\.error && Date\.now\(\) - _cm\.intento < 60000\) return;/.test(cm));
ok('admin.html carga cierre-mes.js', /logic\/cierre-mes\.js\?v=/.test(h));

console.log(''); console.log(pass+' pruebas OK, '+fail+' fallas'); if(fail) process.exitCode=1;
