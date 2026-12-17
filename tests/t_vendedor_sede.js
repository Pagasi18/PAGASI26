// 15-oct-2026: el vendedor de concesionario solo le pide a la base lo de SU sede (las Reglas
// nuevas no le entregan otra cosa). Se prueba que el sistema, con ese rol, pida clientes,
// creditos, motos y concesionarios filtrados por sus sedes, no pida nada de dinero, numere
// con el contador y no ofrezca escribir en el catalogo. Los demas roles siguen igual.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (l, v) => { if (v) { pass++; console.log('OK   ' + l); } else { fail++; console.log('FALLA ' + l); } };
function elemento(){ var v=''; return { innerHTML:'', textContent:'', get value(){ return v; }, set value(x){ v = String(x); }, className:'', id:'', style:{}, dataset:{}, checked:false, classList:{add(){},remove(){},contains(){return false;},toggle(){}}, children:[], appendChild(){}, removeChild(){}, remove(){}, setAttribute(){}, getAttribute(){ return null; }, addEventListener(){}, removeEventListener(){}, focus(){}, closest(){ return null; }, querySelector(){ return null; }, querySelectorAll(){ return []; }, click(){} }; }
const els = {};
const doc = { getElementById(id){ return els[id] || (els[id] = elemento()); }, querySelector(){ return null; }, querySelectorAll(){ return []; }, createElement(){ return elemento(); }, head:elemento(), body:elemento(), documentElement:elemento(), addEventListener(){}, removeEventListener(){} };
const ctx = { console:{log(){},warn(){},error(){}}, setTimeout(){return 0;}, clearTimeout(){}, setInterval(){return 0;}, clearInterval(){}, requestAnimationFrame(){return 0;},
  document:doc, navigator:{userAgent:'node',language:'es'}, location:{href:'https://pagasi.io/admin.html',search:'',hash:'',pathname:'/admin.html'},
  localStorage:{getItem(){return null;},setItem(){},removeItem(){}}, sessionStorage:{getItem(){return null;},setItem(){},removeItem(){}},
  fetch(){ return Promise.resolve({ok:false,json:()=>Promise.resolve({})}); }, alert(){}, prompt(){ return ''; }, confirm(){ return true; },
  open(){ return { document:{ write(){}, close(){} } }; }, db:null, storage:null, firebase:undefined, innerWidth:1440, innerHeight:900, PG:{} };
ctx.MutationObserver=function(){return {observe(){},disconnect(){}};}; ctx.IntersectionObserver=function(){return {observe(){},disconnect(){},unobserve(){}};};
ctx.ResizeObserver=function(){return {observe(){},disconnect(){}};}; ctx.addEventListener=function(){}; ctx.removeEventListener=function(){};
ctx.matchMedia=function(){return {matches:false,addListener(){},addEventListener(){}};}; ctx.getComputedStyle=function(){return {getPropertyValue(){return '';}};};
ctx.scrollTo=function(){}; ctx.history={state:null,pushState(){},replaceState(){},back(){}}; ctx.window=ctx;
const archivos = [...fs.readFileSync(path.join(ROOT,'admin.html'),'utf8').matchAll(/src="((?:assets|logic|modules)\/[^"?]+\.js)/g)].map(m=>m[1]);
vm.createContext(ctx); vm.runInContext(archivos.map(f=>fs.readFileSync(path.join(ROOT,f),'utf8')).join('\n;\n'), ctx, {filename:'app.js'});
ctx.toast = () => {}; ctx.setMicon = () => {}; ctx.logActividad = () => {}; ctx.nav = () => {}; ctx.closeM = () => {}; ctx.showLoader = () => {}; ctx.hideLoader = () => {};
const S = ctx.S;

// ── Un Firestore falso que anota cada consulta ──
const pedidos = [];   // { col, where, tipo }
let contador = { creditos: 0, clientes: 0 };
function fakeDb(){
  const snapVacio = { docs: [], forEach(){}, exists: false, data(){ return {}; } };
  const consulta = (col, where) => ({
    where(f, op, v){ return consulta(col, { f, op, v }); },
    get(){ pedidos.push({ col, where, tipo: 'get' }); return Promise.resolve(snapVacio); },
    onSnapshot(cb){ pedidos.push({ col, where, tipo: 'snap' }); try { cb(snapVacio); } catch (e) {} return () => {}; },
    doc(id){ return { get(){ pedidos.push({ col: col + '/' + id, tipo: 'doc' }); return Promise.resolve(snapVacio); } }; }
  });
  return {
    collection(col){ return consulta(col, null); },
    runTransaction(fn){
      const nombre = { get(){ return Promise.resolve({ exists: true, data(){ return { ultimo: contador.actualTx }; } }); } };
      const tx = { get(ref){ pedidos.push({ col: 'contadores', tipo: 'tx' }); contador.actualTx = contador[ref._n] || 0; return nombre.get(); }, set(ref, d){ contador[ref._n] = d.ultimo; } };
      return Promise.resolve().then(() => fn({ get: ref => tx.get(ref), set: (ref, d) => tx.set(ref, d) }));
    }
  };
}
const db = fakeDb();
// los refs de contadores llevan el nombre para que la transaccion falsa sepa cual es
const colOriginal = db.collection.bind(db);
db.collection = col => { const c = colOriginal(col); if (col === 'contadores') c.doc = id => ({ _n: id }); return c; };
ctx.db = db; ctx.DB.load;
const quien = (col) => pedidos.filter(p => p.col === col);
const limpiar = () => { pedidos.length = 0; ctx._rtStarted = false; if (typeof ctx.stopRealtime === 'function') try { ctx.stopRealtime(); } catch (e) {} };

(async () => {
  // ── 1. Vendedor de concesionario con dos sedes ──
  S.currentUser = { uid: 'vc1', nombre: 'Vendedor Bera', rol: 'Vendedor Concesionario', concesionarios: ['C-BT', 'C-BC'], permisos: ['motos','clientes','creditos'] };
  ok('sabe sus sedes', JSON.stringify(ctx._sedesDeVendConc()) === '["C-BT","C-BC"]');
  limpiar(); ctx.startRealtime();
  const snaps = pedidos.filter(p => p.tipo === 'snap');
  ok('tiempo real: se suscribe solo a motos, clientes, creditos y concesionarios', snaps.map(p => p.col).sort().join() === 'clientes,concesionarios,creditos,motos');
  ok('...cada una filtrada por sus sedes', snaps.every(p => p.where && p.where.op === 'in' && JSON.stringify(p.where.v) === '["C-BT","C-BC"]') && snaps.find(p => p.col === 'concesionarios').where.f === 'id' && snaps.find(p => p.col === 'creditos').where.f === 'concesionarioId');
  ok('...y nada de pagos, movimientos, egresos, cuentas, facturas, tareas ni recursos', !snaps.some(p => ['pagos','movimientos','egresos','cuentasPendientes','facturas','tareas','recursos'].includes(p.col)));
  limpiar(); await ctx.DB.load();
  const gets = pedidos.filter(p => p.tipo === 'get');
  ok('carga clasica: las mismas cuatro colecciones, filtradas, y nada de dinero ni GPS', gets.map(p => p.col).sort().join() === 'clientes,concesionarios,creditos,motos' && gets.every(p => p.where && p.where.op === 'in') && !pedidos.some(p => p.col === 'gps' || p.col === 'pagos'));
  ok('la configuracion (plan, catalogo, planes) si se lee', pedidos.some(p => p.col === 'config/plan') && pedidos.some(p => p.col === 'config/catalogo'));
  limpiar(); contador = { creditos: 640, clientes: 1012 };
  const id = await ctx.nextCredIdAsync();
  ok('numera con el contador (CRED-641) sin leer todos los creditos', id === ctx.credNum(641) && !pedidos.some(p => p.col === 'creditos') && pedidos.some(p => p.tipo === 'tx'));
  limpiar();
  const mid = await ctx.nextMotoIdAsync();
  ok('reserva la moto sin leer el inventario global', mid===1 && !quien('motos').length && quien('contadores').some(p=>p.tipo==='tx'));
  limpiar();
  const cid = await ctx.nextClienteIdAsync();
  ok('el numero de cliente tambien sale del contador (1013)', cid === 1013 && !pedidos.some(p => p.col === 'clientes'));
  ctx.window._wzCatPedido = true;
  ok('en el asistente no se le ofrece agregar modelos al catalogo', !/__wz_new_cat__/.test(ctx._wzCatOptions()) && /<optgroup/.test(ctx._wzCatOptions()));
  S.currentUser.concesionarios = [];
  ok('sin sedes asignadas no ve nada (consulta valida con una sede que no existe)', JSON.stringify(ctx._sedesDeVendConc()) === '["__sin_sede__"]');

  // Una marca de la versión anterior no otorga el nuevo acceso de consulta.
  const lateral = elemento();
  doc.querySelector = sel => sel === '.sb-nav' ? lateral : null;
  const menu = () => { ctx.renderSidebar(); return lateral.innerHTML; };
  const movil = () => ctx.pgMobileMenuEntries().some(g => g.keys.includes('contratos'));
  S.currentUser.permisos.push('contratos');
  ok('sin autorización individual no entra ni aparece en el menú', !ctx.hasModuleAccess('contratos') && !menu().includes('data-nav="contratos"') && !movil());
  S.currentUser.permisos = ['motos','clientes','creditos','contratos_sede'];
  ok('Contratos se habilita en computadora y teléfono', ctx.hasModuleAccess('contratos') && menu().includes('data-nav="contratos"') && movil());
  ok('no se conceden otros módulos', ['pagos','reportes','config','users','gps','aprobaciones'].every(k => !ctx.hasModuleAccess(k)));
  const credito = (id, sede, extra) => Object.assign({ id, cli:'Demo', clienteId:'CLI1', concesionarioId:sede, fecha:'2026-12-01', estado:'activo', contratoVersion:'ga' }, extra);
  const adj = path => [{ id:'wz_doc_contrato', path }];
  S.creds = [credito('M-1','A',{mora:15,documentos:adj('clientes/CLI1/documentos/wz_doc_contrato_1.pdf')}),
    credito('M-2','B'), credito('M-3','A',{estado:'pendiente_revision'}), credito('M-4','A',{eliminado:true}),
    credito('M-5','A',{estado:'cancelado',rechazadoEn:'2026-12-02'}), credito('M-6',null)];
  S.concesionarioActivo = null;
  ok('sin sede no hay contratos aunque queden datos en memoria', ctx._contratosDeSede().length===0);
  S.currentUser.concesionarios = ['A'];
  S.creds[0].clientePorCedula=true;
  S.creds[0].wizardDraft={ci:'V-00000012',tel:'tel de esta venta',dir_det:'dirección de esta venta'};
  const tarjeta=ctx.renderClienteList('M-1');
  ok('Clientes muestra la venta local de un titular externo, con su contrato', tarjeta.includes('M-1') && tarjeta.includes('Ver contrato') && !/M-[2-6]/.test(tarjeta));
  ok('Motos incluye ventas de su sede y excluye ajenas y anuladas', ctx.tarjetasCreditosSede('motos').includes('M-1') && !/M-[2456]/.test(ctx.tarjetasCreditosSede('motos')));
  S.creds[2].clientePorCedula=true;
  ok('dos ventas del mismo titular cuentan como un cliente', ctx.totalClientesVinculados()===1);
  S.clientes=[{id:'CLI1',concesionarioId:'A'}];
  ok('si la ficha ya es local no duplica al titular',ctx.totalClientesVinculados()===0);
  S.clientes=[];
  ctx.URLSearchParams=URLSearchParams;
  ctx.location.search='?credito=M-1';
  await ctx.abrirEnlaceCreditoSede();
  ok('el enlace muestra el crédito asignado',S.credTab==='todos' && S.credFiltro==='M-1');
  await ctx.abrirCreditoSede('M-2');
  ok('el enlace no selecciona el crédito de otra sede',S.credFiltro==='M-1');
  S.credFiltro='';
  const deEstaVenta=ctx._ctrClienteParaContrato(S.creds[0],{id:'otro',nombre:'Demo',tel:'otro teléfono',notas:'privado'});
  ok('el contrato vinculado toma la identificación y el contacto de esta venta sin copiar otra ficha',
    deEstaVenta.cedula==='V-00000012' && deEstaVenta.tel==='tel de esta venta' && !deEstaVenta.notas);
  // El titular se registró en otra sede. Un homónimo local no es su ficha.
  const venta=S.creds[0], abrirAntes=ctx.open, imprimirAntes=ctx._abrirVentanaImpresion;
  const crearAntes=doc.createElement;
  const urls=[];
  let pdf='';
  Object.assign(venta,{total:200,fin:200,plazo:1,totalCuotas:2,cuotaQ:100,precio:300,ini:100,modelo:'Prueba'});
  Object.assign(venta.wizardDraft,{tel:'0412-1234567',wa:'+58 414 555 1234',ciudad_res:'Mérida',emp:'Taller <Demo>',ing:520,email:'persona@example.test'});
  S.clientes=[{id:'CLI2',nombre:venta.cli,tel:'04129999999',cedula:'V-99999999'}];
  ctx.open=url=>urls.push(url);
  ctx._abrirVentanaImpresion=(_,html)=>{pdf=html;};
  doc.createElement=()=>{
    const e=elemento();
    e.appendChild=h=>e.children.push(h);
    e.append=(...h)=>e.children.push(...h);
    return e;
  };
  const zona=els['perfil-solicitud']=doc.createElement();
  zona.scrollIntoView=()=>{};
  const contenido=e=>[e.textContent,...e.children.map(contenido)].join(' ');
  ctx.openAmort(venta.id);
  const detalle=els.mbd.innerHTML;
  const datosCorrectos=html=>['V-00000012','0412-1234567','Mérida','Taller &lt;Demo&gt;','$520'].every(v=>html.includes(v)) && !/99999999|<Demo>/.test(html);
  ok('el detalle muestra datos de la solicitud sin mezclar homónimos',datosCorrectos(detalle));
  ok('sin la colección de pagos se informa la inicial pactada sin marcar faltante',detalle.includes('Inicial pactada') && !detalle.includes('falta $'));
  const vendedora=S.currentUser;
  S.currentUser={rol:'Administrador',uid:'admin'};
  ctx.openAmort(venta.id);
  ok('el personal interno conserva la comparación entre lo pagado y lo pactado',els.mbd.innerHTML.includes('Inicial pagada') && els.mbd.innerHTML.includes('falta $100'));
  S.currentUser=vendedora;
  ctx.openAmort(venta.id);
  ok('ambos botones de perfil usan el crédito', [detalle,els.mft.innerHTML].every(h=>h.includes('verClienteDeCred(this.dataset.id)')));
  ctx.verClienteDeCred(venta.id);
  ok('perfil de la solicitud en lectura sin copiar la ficha al listado',zona.children[0].open && contenido(zona).includes('persona@example.test') && S.clientes.length===1);
  ctx.descargarAmortPDF();
  ok('el PDF muestra los mismos datos de la venta',datosCorrectos(pdf));
  ctx.llamarCliente(venta.id); ctx.whatsappCliente(venta.id);
  ok('teléfono y WhatsApp usan los números de la solicitud con un solo prefijo',urls.join()==='tel:+584121234567,https://wa.me/584145551234');
  S.currentUser.concesionarios=['B'];
  ctx.llamarCliente(venta.id); ctx.whatsappCliente(venta.id);
  ok('si cambia la sede no lee el perfil ni abre el contacto',!ctx.titularDetalleCredito(venta).cliente && urls.length===2);
  S.currentUser.concesionarios=['A'];
  ok('una ficha local se identifica por id aunque su nombre haya cambiado',ctx.titularDetalleCredito({...venta,clientePorCedula:false,clienteId:'CLI2',cli:'Antes'}).cliente===S.clientes[0]);
  ctx.open=abrirAntes;ctx._abrirVentanaImpresion=imprimirAntes;doc.createElement=crearAntes;
  S.clientes=[];
  ok('el mismo titular en dos sedes no habilita su otro contrato',ctx._contratosDeSede().map(x=>x.id).join()==='M-1');
  const pantalla = ctx.PG.contratos();
  ok('solo lista contratos de su sede y la fila abre la consulta', /data-id="M-1"[^>]+onclick="verContratoById\(this.dataset.id\)"/.test(pantalla) && !/M-[2-6]/.test(pantalla));
  ok('sin acciones de administración ni exportaciones', !/openAmort|exportarCSV|descargarContrato|imprimirContratos|sel-cred|Generador de Contrato/.test(pantalla));
  ok('sin mora calculada a falta de pagos', !/En mora/.test(pantalla));
  ok('solo abre el adjunto inequívoco del cliente del crédito', !!ctx._contratoAdjuntoDe('M-1') && !ctx._contratoAdjuntoDe('M-2'));
  S.creds[0].documentos = adj('clientes/OTRO/documentos/wz_doc_contrato_2.pdf');
  ok('un adjunto de otro cliente queda fuera', !ctx._contratoAdjuntoDe('M-1'));
  let abiertos = [];
  ctx._htmlContratoGA = id => 'Documento ' + id;
  const impresos=[];
  ctx.imprimirHojaContrato=(titulo,html)=>impresos.push([titulo,html]);
  for(const id of ['M-1','M-2','M-3','M-4','M-5','M-6','M-404']) ctx.imprimirContratoSede(id);
  ok('imprime la versión del contrato autorizado sin selector de Administración',
    /imprimirContratoSede\(this.dataset.id\)/.test(pantalla) && impresos.length===1 && impresos[0][0].startsWith('M-1') &&
    impresos[0][1]==='Documento M-1');
  ctx._mostrarContratoOverlay = (id, html) => abiertos.push(html);
  ctx.verContratoById('M-1'); ctx.verContratoById('M-2'); ctx.verContratoById('M-3'); ctx.verContratoById('M-404');
  ok('no abre contratos ajenos, pendientes ni inexistentes por número', abiertos.join() === 'Documento M-1');
  S.currentUser.concesionarios.push('B'); S.concesionarioActivo = 'B';
  ok('respeta la sede elegida entre varias asignadas', ctx._contratosDeSede().map(c=>c.id).join() === 'M-2');
  S.currentUser.permisos = ['creditos']; ctx.verContratoById('M-2');
  ctx.imprimirContratoSede('M-2');
  ok('al retirar el permiso desaparece Ver contrato', !ctx.tarjetasCreditosSede('motos').includes('Ver contrato'));
  ok('si se retiró el permiso no imprime desde una ventana anterior',impresos.length===1);
  ok('al retirar el acceso ya no abre el documento', abiertos.length===1 && !movil() && !menu().includes('data-nav="contratos"'));
  S.creds = []; S.concesionarioActivo = null;

  // Al abrir la sesión, el set({lastLogin}, {merge:true}) puede emitir SOLO
  // lastLogin, incluso con fromCache:false, mientras espera confirmación.
  let recibir, opciones, recargas = 0;
  ctx.location.reload = () => { recargas++; };
  ctx.db = { collection(){ return { doc(){ return {
    onSnapshot(opts, cb){ opciones = opts; recibir = typeof opts === 'function' ? opts : cb; return () => {}; }
  }; } }; } };
  S.currentUser.concesionarios = ['A'];
  S.currentUser.permisos = ['creditos','contratos_sede'];
  const perfil = { ...S.currentUser };
  ctx._attachCurrentUserListener(perfil.uid);
  const emitir = (data, fromCache = false, hasPendingWrites = false) =>
    recibir({ exists:true, data:() => data, metadata:{ fromCache, hasPendingWrites } });
  emitir({lastLogin:'ahora'}, true, true);
  emitir({lastLogin:'ahora'}, false, true);
  emitir({ ...perfil, concesionarios:[] }, true);
  emitir(perfil);
  ok('el último acceso parcial y la caché no reinician la sesión ni retiran Contratos',
    recargas === 0 && ctx.hasModuleAccess('contratos') && S.currentUser.concesionarios.join() === 'A');
  ok('recibe la confirmación incluso si solo cambian los metadatos', opciones.includeMetadataChanges === true);
  emitir({ ...perfil, permisos:['creditos'] });
  ok('la revocación confirmada de Contratos se aplica sin recargar', recargas === 0 && !ctx.hasModuleAccess('contratos'));
  emitir({ ...perfil, concesionarios:[] });
  ok('quitar la última sede de verdad sigue descartando la sesión anterior', recargas === 1);
  ctx._detachCurrentUserListener();
  ctx.db = db;

  // ── 2. Un empleado interno sigue igual que siempre ──
  S.currentUser = { uid: 'e1', nombre: 'Empleada', rol: 'Empleado', concesionarios: ['C-BT'], permisos: ['dash','clientes','creditos','pagos'] };
  ok('para el personal interno no hay filtro por sede', ctx._sedesDeVendConc() === null);
  limpiar(); ctx.startRealtime();
  const snapsE = pedidos.filter(p => p.tipo === 'snap');
  ok('tiempo real interno: las 11 colecciones completas, sin filtro', snapsE.length === 11 && snapsE.every(p => !p.where) && snapsE.some(p => p.col === 'pagos'));
  limpiar(); await ctx.DB.load();
  ok('carga clasica interna: pagos, movimientos y GPS completos', ['pagos','movimientos','gps','egresos'].every(c => pedidos.some(p => p.col === c && p.tipo === 'get' && !p.where)));
  limpiar(); contador = { creditos: 0 };
  await ctx.nextCredIdAsync();
  ok('el interno lee todos los creditos y deja sembrado el contador', pedidos.some(p => p.col === 'creditos' && p.tipo === 'get'));
  ok('el interno si puede agregar modelos al catalogo desde el asistente', /__wz_new_cat__/.test(ctx._wzCatOptions()));

  // ── 3. Las Reglas dicen lo mismo (texto) ──
  const reglas = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  ok('las Reglas distinguen al vendedor de concesionario del personal interno', /function esVendConc\(\)/.test(reglas) && /function esInterno\(\)/.test(reglas) && /function deMiSede\(\)/.test(reglas));
  ok('pagos, movimientos, egresos, cuentas, facturas y GPS son solo del personal interno', /match \/pagos\/\{id\}\s*\{ allow read: if esInterno\(\)/.test(reglas) && /match \/movimientos\/\{id\}\s*\{ allow read, create: if esInterno\(\)/.test(reglas) && /match \/gps\/\{id\}\s*\{ allow read, create, update: if esInterno\(\)/.test(reglas) && /match \/cuentas\/\{id\}\s*\{ allow read, create, update: if esInterno\(\)/.test(reglas));
  ok('el vendedor crea creditos solo en pendiente_revision y solo de su sede', /esVendConc\(\) && nuevoDeMiSede\(\) && request\.resource\.data\.estado == 'pendiente_revision'/.test(reglas));
  ok('los contadores siguen abiertos a todo el personal (para numerar)', /match \/contadores\/\{id\}\s*\{\s*allow read: if esStaff\(\);/.test(reglas));
  console.log(''); console.log(pass + ' pruebas OK, ' + fail + ' fallas'); if (fail) process.exitCode = 1;
})().catch(e => { console.log('FALLA ' + e.stack); process.exitCode = 1; });
