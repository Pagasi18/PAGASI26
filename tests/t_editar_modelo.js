// 22-sep-2026: una vendedora edito un credito, en el paso 3 eligio otro modelo, guardo,
// el sistema dijo "Solicitud actualizada correctamente" y el credito se quedo con el
// modelo viejo (una EK XPRESS). El guardado de la edicion saca el modelo SIEMPRE de la
// moto atada, y elegir un modelo del catalogo suelta la moto: la eleccion se perdia en
// silencio. Ahora pregunta si esa unidad es en realidad ese modelo y, con el si, corrige
// la moto y el credito; con el no, lo dice claro y no cambia nada.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (l, v) => { if (v) { pass++; console.log('OK   ' + l); } else { fail++; console.log('FALLA ' + l); } };
function elemento() {
  return { innerHTML:'', textContent:'', value:'', className:'', id:'', style:{}, dataset:{}, classList:{add(){},remove(){},contains(){return false;},toggle(){}},
    children:[], options:[], selectedIndex:-1, appendChild(){}, removeChild(){}, remove(){}, setAttribute(){}, getAttribute(){ return null; },
    addEventListener(){}, removeEventListener(){}, focus(){}, closest(){ return null; },
    getBoundingClientRect(){ return {top:0,left:0,width:0,height:0}; }, querySelector(){ return null; }, querySelectorAll(){ return []; } };
}
const form = {};
const doc = { getElementById(id){ return form[id] || null; }, querySelector(){ return null; }, querySelectorAll(){ return []; }, createElement(){ return elemento(); },
  head: elemento(), body: elemento(), documentElement: elemento(), addEventListener(){}, removeEventListener(){} };
const preguntas = [];
const ctx = { console:{log(){},warn(){},error(){}}, setTimeout(){return 0;}, clearTimeout(){}, setInterval(){return 0;}, clearInterval(){}, requestAnimationFrame(){return 0;},
  document:doc, navigator:{userAgent:'node',language:'es'}, location:{href:'https://pagasi.io/admin.html',search:'',hash:'',pathname:'/admin.html'},
  localStorage:{getItem(){return null;},setItem(){},removeItem(){}}, sessionStorage:{getItem(){return null;},setItem(){},removeItem(){}},
  fetch(){ return Promise.resolve({ok:true,json:()=>Promise.resolve({})}); }, alert(){}, prompt(){return '';},
  confirm(m){ preguntas.push(String(m)); return ctx.__respuesta; },
  open(){ return { document:{ write(){}, close(){} } }; },
  db:null, storage:null, firebase:undefined, innerWidth:1440, innerHeight:900, PG:{} };
ctx.MutationObserver=function(){return {observe(){},disconnect(){}};}; ctx.IntersectionObserver=function(){return {observe(){},disconnect(){},unobserve(){}};};
ctx.ResizeObserver=function(){return {observe(){},disconnect(){}};}; ctx.addEventListener=function(){}; ctx.removeEventListener=function(){};
ctx.matchMedia=function(){return {matches:false,addListener(){},addEventListener(){}};}; ctx.getComputedStyle=function(){return {getPropertyValue(){return '';}};};
ctx.scrollTo=function(){}; ctx.history={state:null,pushState(){},replaceState(){},back(){}}; ctx.window=ctx;
const html = fs.readFileSync(path.join(ROOT,'admin.html'),'utf8');
const archivos = [...html.matchAll(/src="((?:assets|logic|modules)\/[^"?]+\.js)/g)].map(m=>m[1]);
vm.createContext(ctx);
vm.runInContext(archivos.map(f=>fs.readFileSync(path.join(ROOT,f),'utf8')).join('\n;\n'), ctx, {filename:'app.js'});

const avisos = [];
ctx.toast = function(m, t){ avisos.push(String(m)); };
ctx.logActividad = function(){};
const guardadas = [];
ctx.DB = { saveMoto(m){ guardadas.push(m); return Promise.resolve(); }, saveCred(){ return Promise.resolve(); },
  updateCred(){ return Promise.resolve(); }, saveEgreso(){ return Promise.resolve(); }, saveMovimiento(){ return Promise.resolve(); },
  savePago(){ return Promise.resolve(); }, saveCliente(){ return Promise.resolve(); } };

const S = ctx.S;
S.currentUser = { uid:'u1', nombre:'Vendedora', rol:'Administrador', permisos:['motos','creditos'] };

// Ejecutar el mismo guardado que usa la pantalla. Nunca se guarda la moto
// antes de que la persona acepte todos los cambios.
(async()=>{
async function correr(respuesta, elegido, permiso=true){
  preguntas.length=0; avisos.length=0; guardadas.length=0;
  ctx.__respuesta=respuesta;
  ctx.hasModuleAccess=()=>permiso;
  const moto={id:501,modelo:'EK XPRESS 150',estado:'financiada',creditoId:'CRED-501'};
  const c={id:'CRED-501',cli:'PRUEBA',modelo:moto.modelo,motoId:501,estado:'activo',ini:0};
  S.motos=[moto];S.creds=[c];S.pagos=[];S.movimientos=[];S.egresos=[];
  const eventos=[];ctx.logActividad=(...e)=>eventos.push(e);
  const modelo=ctx.EdicionCredito.validarModelo(moto,elegido,c.modelo);
  const ok=await ctx.EdicionCredito.guardar({c:{...c},u:{modelo},sello:{iso:'2026-12-01T14:00:00.000Z'},vigente:()=>true});
  return {ok,moto,c,eventos};
}
let r=await correr(true,'NEW HORSE 150');
ok('una pregunta antes de tocar la moto',preguntas.length===1);
ok('nombra moto, modelo viejo y modelo elegido',/#501/.test(preguntas[0]) && /EK XPRESS 150/.test(preguntas[0]) && /NEW HORSE 150/.test(preguntas[0]));
ok('al confirmar queda el modelo en crédito e inventario',r.ok&&r.c.modelo==='NEW HORSE 150'&&r.moto.modelo===r.c.modelo);
ok('una sola escritura de la moto',guardadas.length===1&&guardadas[0].id===501);
ok('conserva modelo anterior',r.moto.modeloAnterior==='EK XPRESS 150');
ok('conserva responsable y fecha',r.moto.modeloCorregidoPor==='Vendedora'&&r.moto.modeloCorregidoEn==='2026-12-01T14:00:00.000Z');
ok('conserva el crédito de origen',r.moto.modeloCorregidoDesde===r.c.id);
ok('el cambio va en la bitácora',r.eventos.some(e=>e[0]==='moto_modelo_corregido'&&e[3].ahora===r.moto.modelo));
r=await correr(false,'NEW HORSE 150');
ok('cancelar deja la moto original',!r.ok&&r.moto.modelo==='EK XPRESS 150'&&!r.moto.modeloAnterior);
ok('no guarda ni anuncia una edición que no ocurrió',!guardadas.length&&!avisos.length&&!r.eventos.length);
ok('cancelar deja el crédito sin cambios',r.c.modelo==='EK XPRESS 150');
ok('al cancelar se avisa antes de perder cambios',/cancelar no se guardará/.test(preguntas[0]));
await require('node:assert/strict').rejects(correr(true,'NEW HORSE',false),/permiso/);
ok('sin permiso no pregunta',!preguntas.length);
ok('sin permiso no escribe',!guardadas.length);
ok('sin permiso no renombra',S.motos[0].modelo==='EK XPRESS 150');
for(const modelo of ['EK XPRESS 150',' EK XPRESS 150 ','']){
  r=await correr(true,modelo);
  ok('sin cambio de modelo no pregunta',!preguntas.length);
  ok('sin cambio no sobrescribe el modelo',r.moto.modelo==='EK XPRESS 150'&&!r.moto.modeloAnterior);
}

// ── 7. El numero de la moto se ve en pantalla (antes no se veia en ningun lado) ─
// La letra M NO se usa aqui: es la serie de los creditos de PAGASI 26, y dos cosas
// distintas con el mismo nombre confunden mas de lo que ayudan.
const num = ctx.motoNum;
ok('la moto 1 se lee #1', num({id:1}) === '#1');
ok('la moto 501 se lee #501', num({id:501}) === '#501');
ok('acepta el id suelto, no solo la moto', num(7) === '#7');
ok('un id que no es numero se muestra tal cual', num({id:'ABC'}) === 'ABC');
ok('sin moto, texto vacio', num(null) === '' && num({}) === '');

console.log(''); console.log(pass + ' pruebas OK, ' + fail + ' fallas');
if (fail) process.exitCode = 1;

})().catch(e=>{console.error(e);process.exitCode=1;});
