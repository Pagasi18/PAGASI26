// Retención de ISLR en los gastos (el contador y Adam, 1-dic-2026), solo PAGASI 26. Decreto 1.808, artículo 9.
const fs=require('fs'), path=require('path');
const ROOT=path.join(__dirname,'..');
let pass=0, fail=0; const ok=(l,v)=>{ if(v){pass++;console.log('OK   '+l);} else {fail++;console.log('FALLA '+l);} };
const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const R=require('../logic/retencion-islr.js');
const c=o=>R.islrCalcular(Object.assign({ ut:43 }, o));

ok('la letra del RIF dice si es persona o empresa', R.islrTipoPersona('V-12345678')==='PN' && R.islrTipoPersona('e-8123')==='PN' && R.islrTipoPersona('J-50856275-5')==='PJ' && R.islrTipoPersona('G-200')==='PJ' && R.islrTipoPersona('')==='' && R.islrTipoPersona('123')==='');
ok('empresa: el porcentaje sobre toda la base, sin mínimo (servicios 2 %, honorarios 5 %, fletes 3 %)', c({concepto:'servicios',rif:'J-1',baseBs:1000}).retenidoBs===20 && c({concepto:'honorarios',rif:'J-1',baseBs:1000}).retenidoBs===50 && c({concepto:'fletes',rif:'J-1',baseBs:100}).retenidoBs===3 && c({concepto:'servicios',rif:'J-1',baseBs:10}).aplica);
const min=Math.round(43*83.3334*100)/100;
ok('persona natural: mínimo de 83,3334 U.T. = Bs 3.583,34 con la U.T. en 43', min===3583.34 && c({concepto:'honorarios',rif:'V-1',baseBs:3583.34}).retenidoBs===0 && !c({concepto:'honorarios',rif:'V-1',baseBs:3583.34}).aplica && c({concepto:'honorarios',rif:'V-1',baseBs:3583.34}).minimoBs===3583.34);
ok('persona natural: sustraendo Bs 107,50 al 3 % y Bs 35,83 al 1 %', c({concepto:'honorarios',rif:'V-1',baseBs:10000}).sustraendoBs===107.5 && c({concepto:'servicios',rif:'V-1',baseBs:10000}).sustraendoBs===35.83);
ok('persona natural sobre el mínimo: 3 % de 10.000 menos 107,50 = 192,50; 1 % menos 35,83 = 64,17', c({concepto:'honorarios',rif:'V-1',baseBs:10000}).retenidoBs===192.5 && c({concepto:'servicios',rif:'V-1',baseBs:10000}).retenidoBs===64.17);
ok('la fórmula da lo mismo que la tabla publicada con la U.T. en Bs 9: 3 % menos Bs 22,50', R.islrCalcular({concepto:'honorarios',rif:'V-1',baseBs:5000,ut:9}).sustraendoBs===22.5 && R.islrCalcular({concepto:'honorarios',rif:'V-1',baseBs:5000,ut:9}).retenidoBs===127.5);
ok('sin concepto no hay retención; sin RIF o sin base, avisa y no inventa', !c({concepto:'',rif:'J-1',baseBs:100}).aplica && /RIF/.test(c({concepto:'servicios',rif:'',baseBs:100}).motivo) && /base/.test(c({concepto:'servicios',rif:'J-1',baseBs:0}).motivo) && c({concepto:'servicios',rif:'',baseBs:100}).retenidoBs===0);
ok('los porcentajes del decreto: persona 3/3/1/3/3/3/1 y empresa 5/5/2/5/5/5/3', R.ISLR_CONCEPTOS.map(x=>x.pn*100).join()==='3,3,1,3,3,3,1' && R.ISLR_CONCEPTOS.map(x=>x.pj*100).join()==='5,5,2,5,5,5,3' && R.ISLR_FACTOR===83.3334);

// Unidad tributaria con vigencia
const uts=[{valor:43,desde:'2025-06-03',gaceta:'43.140'},{valor:60,desde:'2027-02-01',gaceta:'43.600'}];
ok('la U.T. de arranque es Bs 43 desde el 3-jun-2025 (Gaceta 43.140)', R.ISLR_UT_INICIAL[0].valor===43 && R.ISLR_UT_INICIAL[0].gaceta==='43.140' && R.islrUtPara('2026-12-01').valor===43);
ok('cada fecha usa la U.T. que regía: un gasto viejo no cambia cuando sube la unidad', R.islrUtPara('2027-01-31',uts).valor===43 && R.islrUtPara('2027-02-01',uts).valor===60 && R.islrUtPara('2027-06-01',uts).gaceta==='43.600' && R.islrUtPara('2024-01-01',uts).valor===43);

// Reporte del mes
const egs=[{id:1,fecha:'2026-12-03',concepto:'Honorarios',fiscal:{proveedor:'JESUS G.',rif:'V-1',numero:'12',islr:{concepto:'honorarios',tipo:'PN',pct:0.03,baseBs:10000,retenidoBs:192.5,retenido:0.21}}},
  {id:2,fecha:'2026-12-10',concepto:'Limpieza',fiscal:{proveedor:'LIMPIA CA',rif:'J-2',numero:'5',islr:{concepto:'servicios',tipo:'PJ',pct:0.02,baseBs:1000,retenidoBs:20,retenido:0.02}}},
  {id:3,fecha:'2026-12-11',concepto:'Sin retención',fiscal:{proveedor:'X',rif:'J-3'}},{id:4,fecha:'2026-11-30',concepto:'Otro mes',fiscal:{islr:{concepto:'servicios',retenidoBs:5}}},{id:5,fecha:'2026-12-12',eliminado:true,fiscal:{islr:{concepto:'servicios',retenidoBs:9}}}];
const fm=R.islrFilasMes(egs,'2026-12');
ok('reporte del mes: solo los gastos de ese mes con retención, sin los eliminados', fm.length===2 && fm[0].proveedor==='JESUS G.' && fm[1].concepto==='Servicios y ejecución de obras' && fm.reduce((a,f)=>a+f.retenidoBs,0)===212.5);

const im=src('logic/retencion-islr.js'), lb=src('logic/libros-iva.js'), h=src('admin.html');
ok('solo PAGASI 26', /m\.marca === '26'/.test(im) && /if\(!islrActiva\(\)\) return '';/.test(im));
ok('la unidad tributaria la cambia solo un administrador o el contador, y pide el número de la Gaceta Oficial', /function islrPuedeEditarUT\(\)\{ return \(typeof isAdminUser === 'function' && isAdminUser\(\)\) \|\| \(typeof hasModuleAccess === 'function' && hasModuleAccess\('conta'\)\); \}/.test(im) && /if\(!gaceta\)\{ toast\('Sin el número de la Gaceta Oficial no se cambia la unidad tributaria'/.test(im) && /logActividad\('unidad_tributaria'/.test(im));
ok('va dentro de los datos de la factura del proveedor y se guarda con el gasto (fiscal.islr)', /islrCamposHtml\(p, f\)/.test(lb) && /if\(ix\) f\.islr = ix;/.test(lb) && /islrRecalc\(p\);/.test(lb) && /islrReporteHtml\(st\.periodo\)/.test(lb));
ok('no mueve cuentas, pagos ni créditos', !/saveEgreso|saveMovimiento|S\.pagos|S\.creds|DB\.save/.test(im));
ok('admin.html carga retencion-islr.js después de libros-iva.js', (()=>{ const a=h.indexOf('logic/libros-iva.js'), b=h.indexOf('logic/retencion-islr.js'); return a>0 && b>a; })());

console.log(''); console.log(pass+' pruebas OK, '+fail+' fallas'); if(fail) process.exitCode=1;
