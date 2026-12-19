// Navegador real, Firebase ficticio, ninguna conexión a la base de producción.
// NODE_PATH=/ruta/a/node_modules node tests/accesos-navegador.cjs
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert/strict');
const {chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'..');
const fixture=fs.readFileSync(path.join(__dirname,'navegador/datos-quien-ve-que.js'),'utf8')+`;
Object.assign(window.__DATOS_PRUEBA.colecciones.usuarios['u-miguel'],{concesionarios:['A','B'],permisos:['clientes','motos','creditos','contratos']});
window.__DATOS_PRUEBA.colecciones.usuarios.deb={nombre:'Débora Demo',rol:'Empleado',permisos:['creditos','pagos','perm_seriales_sede'],concesionarios:['B']};
window.__DATOS_PRUEBA.colecciones.usuarios.mar={nombre:'María Demo',rol:'Vendedor Concesionario',permisos:['creditos','contratos_sede'],concesionarios:['A']};
const equipoPrueba=window.__DATOS_PRUEBA.colecciones.usuarios;
for(let i=Object.keys(equipoPrueba).length;i<38;i++)equipoPrueba['u-'+i]={nombre:'Persona de prueba '+i,rol:'Empleado',permisos:['clientes'],concesionarios:['A','B']};
window.__DATOS_PRUEBA.colecciones.usuarios['u-aliado'].concesionarios=['A'];
window.__DATOS_PRUEBA.colecciones.aliados_resumen={A:{concId:'A',nombre:'Moto A',hoy:'2026-12-01',meses:[{ym:'2026-12',motos:1}],mes:{ym:'2026-12',motos:1}}};
window.__DATOS_PRUEBA.colecciones.concesionarios={A:{id:'A',nombre:'Moto A',ciudad:'MERIDA'},B:{id:'B',nombre:'Moto B',ciudad:'VALERA'}};
const sedesPrueba=window.__DATOS_PRUEBA.colecciones.concesionarios;
for(let i=2;i<24;i++)sedesPrueba['s'+i]={id:'s'+i,nombre:'MOTOS DE PRUEBA LARGA '+i,ciudad:'Zona '+i};
Object.assign(equipoPrueba['u-21'],{nombre:'Alejandra Prueba',rol:'Vendedor',permisos:['dash','clientes','motos','creditos','contratos','redes','centro','listanegra'],concesionarios:Object.keys(sedesPrueba).slice(0,19)});
if(location.search==='?sedes'){
 window.__DATOS_PRUEBA.usuarioActual.uid='u-coro';
 Object.assign(equipoPrueba['u-coro'],{rol:'Contador',concesionarios:['A','B'],permisos:['dash','creditos'],accesoPanel:{version:1,operaciones:'sedes',dashboard:'sedes'}});
 const tarea={asignadoEmail:'coromoto@pagasi.local',titulo:'No mostrar',estado:'pendiente'};
 window.__DATOS_PRUEBA.colecciones.tareas={
   T1:{...tarea,titulo:'Conciliar depósitos',fecha:'2026-12-19'},T2:{...tarea,archivado:true},
   T3:{...tarea,estado:'completada'},T4:{...tarea,asignadoEmail:'otra@pagasi.local'},
   T5:{...tarea,concesionarioId:'C'},'WT-DEMO-1':tarea
 };
 localStorage.setItem('concesionarioActivo','A');
}
`;
const fake=fs.readFileSync(path.join(__dirname,'navegador/fake-firebase.js'),'utf8');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.json':'application/json','.woff2':'font/woff2','.ttf':'font/ttf'};
const server=http.createServer((req,res)=>{
  const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const file=path.resolve(ROOT,'.'+name);
  if(!file.startsWith(ROOT+path.sep)){res.writeHead(403).end();return;}
  try{
    let content=fs.readFileSync(file);
    if(name==='/admin.html')content=Buffer.from(content.toString().replace(/<script\b[^>]*src="https:[\s\S]*?<\/script>/g,'').replace(/<head>/,'<head><script>'+fixture+'\n'+fake+'</script>'));
    // La prueba representa PAGASI 26, aunque se ejecute en el repositorio fuente 18.
    if(name==='/assets/pagasi-app.js')content=Buffer.from(content.toString().replace("projectId: 'pagasi-v2'","projectId: 'pagasi26-65ced'"));
    res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});res.end(content);
  }catch{res.writeHead(404).end();}
});
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:960}});
    page.setDefaultTimeout(4000);
    await page.context().route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
    page.on('dialog',d=>d.accept());

    const multi=await browser.newPage();
    await multi.context().route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    multi.setDefaultTimeout(6000);
    // Opcionalmente prueba el mismo Chart.js de producción, sin acceso a la red.
    if(process.env.PAGASI_CHART_TEST){
      for(const tab of [page,multi])await tab.addInitScript({path:process.env.PAGASI_CHART_TEST});
    }else{
      await multi.addInitScript(()=>{window.Chart=class{destroy(){}};});
    }
    await multi.goto(origin+'/admin.html?sedes');
    const selector=multi.locator('#conc-sw-btn');
    await selector.waitFor();
    assert.match(await selector.innerText(),/Todas mis sedes/i);
    await selector.click();
    await multi.getByRole('button',{name:/Moto B/}).click();
    assert.match(await selector.innerText(),/Moto B/i);
    await multi.reload();
    await selector.waitFor();
    assert.match(await selector.innerText(),/Todas mis sedes/i);
    multi.on('pageerror',e=>errors.push(e.message));
    await multi.locator('.ie-home').waitFor();
    assert.match(await multi.locator('.ie-hero').innerText(),/Hola, Coromoto/);
    assert.equal(await multi.locator('.ie-sales .ie-row').count(),0);
    await multi.evaluate(()=>{
      const u=S.currentUser;
      u.permisos.push('pagos','contratos','centro','reportes','motos');
      Object.assign(u,{email:'coromoto@pagasi.local'});
      window.hoyLocalISO=()=> '2026-12-19';
      const base={estado:'activo',concesionarioId:'A',fecha:'2026-12-19',plazo:12,cuota:25,fin:300,contratoFirmado:true,vendedorUid:u.uid};
      const modelos=['XPRESS 150 LITE','BR150 RUNNER','TX 250 GS','RK 200','OWEN 200S'];
      S.creds=Array.from({length:31},(_,i)=>({...base,id:'M-'+(775-i),modelo:modelos[i%5],
        fecha:'2026-12-'+(19-[0,1,1,1,2,2,2,2,2,3,3,4,4,4,4,4,4,5,5,5,5,5,5,5,6,6,6,6,7,7,7][i]),
        concesionarioId:i%2?'B':'A',contratoFirmado:i>2,estado:i===1?'mora':i===7?'completado':'activo',mora:i===1?4:0}));
      Object.assign(S.creds[0],{motoId:580,ini:50});
      S.creds[3].motoPendiente=true;
      S.creds[5].fechaCompromiso='2026-12-19';
      S.creds[2].vendedorUid='otro';
      S.creds.push({...base,id:'M-776',estado:'pendiente_revision',modelo:'En espera'},
        {...base,id:'M-800',eliminado:true},{...base,id:'M-801',concesionarioId:'C'},
        {...base,id:'M-802',estado:'cancelado'},{...base,id:'M-803',rechazadoEn:'2026-12-19'});
      const pago={estado:'confirmado',fecha:'2026-12-19',cred:'M-775',monto:70};
      S.pagos=[pago,{...pago,esInicial:true,monto:20},{...pago,cred:'M-801',monto:900},{...pago,cred:'M-773',monto:10}];
      S.egresos=[{fecha:pago.fecha,monto:32,concesionarioId:'A'},{fecha:pago.fecha,monto:150,concesionarioId:'C'}];
      const compra={origenAuto:'compra_moto',motoIdRef:580,fecha:pago.fecha,monto:50};
      S.egresos.push({...compra,id:1},{...compra,id:2,monto:150},{...compra,id:3,motoIdRef:581},{...compra,id:4,concesionarioId:'C'});
      nav('dash');
    });
    await multi.getByText('Mis tareas',{exact:true}).waitFor();
    assert.match(await multi.locator('.ie-todo').innerText(),/Motos por vincular\s+1/);
    const indicadores=()=>multi.locator('.ie-kpi strong').allTextContents();
    assert.deepEqual(await indicadores(),['31','33','30','1']);
    const totales=()=>multi.locator('.ie-home .dash-big').allTextContents();
    const soloCantidades=async cantidad=>{
      assert.deepEqual(await totales(),[cantidad+' otorgados']);
      assert.equal(await multi.locator('#cnt [data-grafico],#cnt canvas').count(),2);
      assert(!/\$|ingresos|egresos|cuotas cobradas|cobros programados|informe de cobranza/i.test(await multi.locator('#cnt').textContent()));
      assert(await multi.evaluate(()=>['cuotas','ingresos','egresos','programados'].every(tipo=>
        !tarjetaGraficoDash(tipo)&&!InicioEquipo.datosGrafico(tipo).filas.length)));
      assert(await multi.evaluate(()=>InicioEquipo.datosGrafico('creditos').filas.every(c=>Object.keys(c).join()==='fecha')));
    };
    await soloCantidades(31);
    for(const per of ['q','m','d']){
      const boton=multi.locator('#dash-cred-'+per);
      await boton.click();
      assert.equal(await boton.getAttribute('class'),'on');
      await soloCantidades(31);
    }
    await multi.evaluate(()=>document.querySelector('#cnt').scrollTop=0);
    assert.match(await multi.locator('.ie-hero time').innerText(),/Sábado.*19.*diciembre.*2026/);
    assert.equal(await multi.locator('.ie-week [aria-current]').innerText().then(s=>s.includes('19')),true);
    assert.equal(await multi.locator('.ie-sales .ie-row').count(),10);
    assert.equal(await multi.locator('.ie-home [data-credito="M-801"]').count(),0);
    await multi.getByText('Mis tareas',{exact:true}).click();
    await multi.getByText('Conciliar depósitos',{exact:true}).waitFor();
    assert(!/No mostrar/.test(await multi.locator('.ie-todo').textContent()));
    await multi.getByText('Mis tareas',{exact:true}).click();
    for(const width of [1700,1440,1024,390,320]){
      await multi.setViewportSize({width,height:width<500?844:900});
      if(process.env.PAGASI_CHART_TEST)await multi.evaluate(()=>document.querySelectorAll('.ie-home canvas').forEach(c=>{const ch=Chart.getChart(c);ch.resize();ch.update('none');}));
      await multi.locator('.ie-hero').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
      if(process.env.T)await multi.screenshot({path:path.join(process.env.T,'inicio-'+width+'.png')});
      const ancho=await multi.locator('.ie-home').evaluate(c=>[c.scrollWidth,c.clientWidth,Array.from(c.querySelectorAll('*')).filter(n=>n.getBoundingClientRect().right>c.getBoundingClientRect().right+1).slice(0,6).map(n=>n.nodeName+' '+n.className)]);
      assert(ancho[0]<=ancho[1]+1,JSON.stringify([width,ancho]));
    }
    await multi.setViewportSize({width:1366,height:768});
    await multi.getByText('Créditos en revisión',{exact:true}).click();
    await multi.locator('.ie-list [data-credito="M-776"]').click();
    await multi.locator('#ov').waitFor();
    assert.match(await multi.locator('#ov').innerText(),/M-776/);
    await multi.evaluate(()=>{closeM();S.concesionarioActivo='A';S.currentUser.accesoPanel.dashboard='propio';$('cnt').innerHTML=PG.dash();InicioEquipo.pintar();});
    assert.deepEqual(await indicadores(),['15','17','15','0']);
    await soloCantidades(15);
    assert.equal(await multi.locator('#dash-egr-chart').count(),0);
    await multi.evaluate(()=>{S.currentUser.concesionarios.push('D');S.concesionarioActivo='D';$('cnt').innerHTML=PG.dash();InicioEquipo.pintar();});
    await soloCantidades(0);
    await multi.evaluate(()=>{S.concesionarioActivo='A';$('cnt').innerHTML=PG.dash();InicioEquipo.pintar();});
    assert.equal(await multi.locator('.ie-home [data-credito="M-773"]').count(),0);
    assert.match(await multi.locator('.ie-scope').innerText(),/Solo mis ventas.*Moto A/s);
    await multi.evaluate(()=>{S.currentUser.permisos=['dash'];$('cnt').innerHTML=PG.dash();});
    assert.equal(await multi.locator('.ie-home button:not(.dash-seg button)').count(),0);
    assert.equal(await multi.locator('.ie-home [data-grafico]').count(),1);
    assert(!/Mis tareas|Compromisos|Motos por vincular/.test(await multi.locator('.ie-home').textContent()));
    for(const rol of ['Empleado','Cobrador','Vendedor','Contador','Gerente']){
      await multi.evaluate(rol=>{
        Object.assign(S.currentUser,{rol,permisos:['dash','pagos','creditos','reportes','cuentas'],concesionarios:[],
          accesoPanel:{version:1,dashboard:'global',operaciones:'global'}});
        S.concesionarioActivo=null;
        $('cnt').innerHTML=PG.dash();InicioEquipo.pintar();
      },rol);
      await soloCantidades(32);
    }
    await multi.close();
    await page.goto(origin+'/admin.html');
    await page.waitForFunction(()=>typeof S!=='undefined'&&S.currentUser);
    await page.waitForTimeout(500);
    assert.equal(await page.locator('.ie-home').count(),0);
    assert.equal(await page.locator('#cnt [data-grafico]').count(),5);
    if(process.env.PAGASI_CHART_TEST){
      await page.waitForFunction(()=>Chart.getChart('dash-chart')&&Chart.getChart('dash-cobrosp-chart'));
      await page.locator('#dash-ing-m').click();
      assert.match(await page.locator('#dash-ing-sub').innerText(),/12 meses/);
    }
    await page.evaluate(()=>nav('users'));
    const btn=k=>page.locator('[data-au="'+k+'"]');
    const shot=async n=>{if(process.env.T)await page.screenshot({path:path.join(process.env.T,n+'.png')});};
    await shot('before');
    await page.waitForSelector('.au-user');
    await page.setViewportSize({width:1512,height:772});
    await shot('list');
    assert.equal(await page.locator('.au-tile').count(),38);
    assert.equal(await page.locator('[data-au=edit][data-val=u-prueba]').count(),0);
    for(const width of [1512,1366,1280]){
      await page.setViewportSize({width,height:width===1512?772:720});
      const dims=await page.locator('#cnt').evaluate(c=>[c.scrollHeight-c.clientHeight,c.scrollWidth-c.clientWidth]);
      assert.deepEqual(dims,[0,0]);
    }
    await btn('layout').click();
    assert.equal(await page.locator('.au-cols.au-user').count(),38);
    await btn('layout').click();
    await page.setViewportSize({width:1440,height:960});
    const buscar=async q=>page.fill('#au-text',q);
    const editar=async id=>page.locator('[data-au=edit][data-val="'+id+'"]').click();
    await page.setViewportSize({width:1512,height:772});
    await editar('u-21');
    const sedes=page.locator('.au-sedes input');
    assert.equal(await sedes.count(),24);
    assert.equal(await page.locator('.au-sedes input:checked').count(),19);
    assert.equal(await btn('save').isDisabled(),true);
    assert.equal(await page.locator('.au-access .au-body').evaluate(e=>e.scrollHeight-e.clientHeight),0);
    await shot('ale');
    // En el visor y al iniciar, reunir las sedes asignadas aunque el navegador recuerde una.
    const [resumen]=await Promise.all([page.waitForEvent('popup'),btn('preview').click()]);
    try{
      const marco=resumen.frameLocator('iframe');
      await marco.locator('#app-root').waitFor({state:'visible',timeout:7000});
      const f=resumen.frames().find(x=>x!==resumen.mainFrame());
      assert.equal(await f.evaluate(()=>S.concesionarioActivo),null);
      assert.match(await marco.locator('#conc-switcher').innerText(),/Todas mis sedes/i);
      assert.deepEqual(await f.evaluate(()=>{
        localStorage.setItem('concesionarioActivo','A');
        _aplicarConcesionarioActivoRealtime();const inicio=S.concesionarioActivo;
        _concSetActivo('B');_aplicarConcesionarioActivoRealtime();const elegida=S.concesionarioActivo;
        _concSetActivo('AJENA');const protegida=S.concesionarioActivo;
        _concSetActivo(null);_aplicarConcesionarioActivoRealtime();
        return [inicio,elegida,protegida,S.concesionarioActivo];
      }),[null,'B','B',null]);
    }finally{await resumen.close();}
    await page.selectOption('#au-mode','todas');
    assert.equal(await page.locator('.au-sedes input:checked:disabled').count(),24);
    await page.selectOption('#au-mode','lista');
    assert.equal(await page.locator('.au-sedes input:checked').count(),19);
    assert.equal(await page.inputValue('#au-dash'),'ninguno');
    await page.selectOption('#au-dash','sedes');
    assert.equal(await btn('save').isDisabled(),true);
    await page.locator('[data-key="s:s23"]').check();
    assert.equal(await page.locator('.au-sedes input:checked').count(),20);
    await btn('cancel').first().click();
    await page.locator('[data-au=select][data-val=u-21]').click();
    assert.equal(await page.locator('.au-sedes input:checked').count(),19);
    assert.equal(await sedes.first().isDisabled(),true);
    await page.locator('#au-dialog [data-au=edit]').click();
    assert.equal(await page.locator('.au-sedes input:checked').count(),19);
    await btn('cancel').first().click();
    await page.locator('.au-person[data-au=select][data-val=u-prueba]').click();
    assert.equal(await page.locator('#au-dialog [data-au=edit]').count(),0);
    assert.equal(await page.locator('#au-dialog input:enabled').count(),0);
    await btn('cancel').first().click();
    await page.selectOption('#au-extra','global');
    await buscar('Miguel');
    assert.equal(await btn('edit').count(),0);
    await btn('clear').click();
    await buscar('Miguel');
    await editar('u-miguel');
    await shot('edit');
    assert.equal(await page.inputValue('#au-dash'),'ninguno');
    await page.selectOption('#au-dash','sedes');
    await page.locator('[data-key="s:B"]').uncheck();
    await page.locator('[data-key="editar:creditos"]').uncheck();
    async function verComo(nombre,modulo){
      const salida=[];
      const [vista]=await Promise.all([page.waitForEvent('popup'),btn('preview').click()]);
      vista.on('pageerror',e=>console.log('error vista',e.message.slice(0,160)));
      vista.on('request',r=>{if(r.method()!=='GET'||/firestore|identitytoolkit/.test(r.url()))salida.push(r.method());});
      vista.setDefaultTimeout(5000);
      const marco=vista.frameLocator('iframe');
      try{
        await marco.locator('#app-root').waitFor({state:'visible',timeout:7000});
        assert((await vista.locator('header b').innerText()).includes(nombre));
        await marco.locator('[data-nav="'+modulo+'"]:visible').first().click();
        await marco.locator('#cnt').waitFor();
        const f=vista.frames().find(x=>x!==vista.mainFrame());
        assert.equal(await f.evaluate(()=>typeof firebase==='undefined'&&!auth&&!db),true);
        assert.equal(await f.evaluate(()=>S.page),modulo);
        assert.equal(await f.evaluate(()=>S.concesionarioActivo),'A');
        assert.equal(await f.evaluate(()=>S.currentUser.nombre),nombre);
        assert.equal(await page.evaluate(()=>S.currentUser.uid),'u-prueba');
        assert.deepEqual(await f.evaluate(()=>S.creds.map(x=>x.id)),['M-100']);
        assert.deepEqual(await f.evaluate(()=>S.pagos.map(x=>x.cred)),modulo==='contratos'?[]:['M-100']);
        assert.equal(await f.evaluate(()=>hasModuleAccess('users')),false);
        await marco.locator('#cnt').evaluate(el=>Promise.all(el.getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations===1).map(a=>a.finished.catch(()=>{}))));
        assert.deepEqual(salida,[]);
        if(process.env.T)await vista.screenshot({path:path.join(process.env.T,'vista-'+modulo+'.png')});
      }catch(e){
        console.log('diagnostico',await vista.locator('body').innerText(),await Promise.all(vista.frames().map(f=>f.evaluate(()=>[typeof S,typeof firebase,typeof auth,document.readyState,window.__pgVistaEquipo]))));
        throw e;
      }finally{await vista.close();}
    }
    await page.evaluate(()=>{
      S.creds=['A','B','C'].map((id,i)=>({id:'M-10'+i,cli:'Persona '+i,concesionarioId:id,vendedorUid:'u-miguel',estado:'activo',fecha:'2026-12-10',modelo:'Demo',plazo:12,cuota:25,fin:300}));
      S.pagos=S.creds.map(c=>({id:'P-'+c.id,cred:c.id,concesionarioId:c.concesionarioId,estado:'confirmado',monto:5,fecha:'2026-12-10'}));
    });
    await verComo('Miguel Prueba','creditos');
    await btn('save').click();
    await btn('confirmSave').click();
    await page.waitForSelector('dialog.au-drawer',{state:'detached'});
    await editar('u-miguel');
    assert.equal(await page.inputValue('#au-dash'),'sedes');
    assert.equal(await page.locator('[data-key="editar:creditos"]').isChecked(),false);
    await page.selectOption('#au-op','propio');
    assert.equal(await page.inputValue('#au-dash'),'propio');
    await page.setViewportSize({width:390,height:840});
    await shot('mob');
    assert(await page.evaluate(()=>document.querySelector('#au-dialog').scrollWidth<=innerWidth));
    await page.keyboard.press('Escape');
    await buscar('');
    await shot('mobilelist');
    await buscar('debora demo');
    await editar('deb');
    assert.equal(await page.locator('[data-key="e:seriales"]').isChecked(),true);
    assert.equal(await page.locator('[data-key="ver:motos"]').isChecked(),false);
    await btn('cancel').first().click();
    await buscar('maria demo');
    await page.locator('.au-person[data-au=select][data-val=mar]').click();
    assert.equal(await btn('allSites').count(),0);
    await page.locator('#au-dialog [data-au=edit]').click();
    await page.setViewportSize({width:1512,height:772});
    assert.equal(await page.locator('.au-editando .au-who small').innerText(),'Editando accesos');
    assert.equal(await page.locator('.au-body').evaluate(e=>e.scrollHeight-e.clientHeight),0);
    const imprimir=page.locator('[data-key="e:imprimir"]');
    await imprimir.uncheck();
    assert.equal(await btn('save').isEnabled(),true);
    await imprimir.check();
    assert.equal(await btn('save').isDisabled(),true);
    const cuantas=()=>page.locator('.au-sedes input:checked').count();
    await btn('noSites').click();
    assert.equal(await cuantas(),0);
    assert.equal(await btn('save').isDisabled(),true);
    assert.equal(await btn('preview').isDisabled(),true);
    await btn('allSites').click();
    assert.equal(await cuantas(),24);
    assert.equal(await page.inputValue('#au-mode'),'lista');
    assert.equal(await page.inputValue('#au-dash'),'ninguno');
    await shot('mar-edicion');
    await page.locator('[data-key="s:B"]').uncheck();
    assert.equal(await cuantas(),23);
    await btn('save').click();
    assert.equal(await page.locator('.au-diff').count(),23);
    await btn('return').click();
    assert.equal(await cuantas(),23);
    await btn('cancel').first().click();
    await editar('mar');
    assert.equal(await cuantas(),1);
    await page.setViewportSize({width:1440,height:960});
    await verComo('María Demo','contratos');
    assert.equal(await page.locator('input[value=todas]').count(),0);
    assert.equal(await page.locator('#au-dash').isDisabled(),true);
    assert.equal(await page.locator('[data-key="ver:contratos"]').isChecked(),true);
    await btn('allSites').click();
    await btn('save').click();
    await btn('confirmSave').click();
    await page.waitForSelector('dialog.au-drawer',{state:'detached'});
    await btn('refresh').click();
    await editar('mar');
    assert.equal(await cuantas(),24);
    assert.equal(await page.inputValue('#au-mode'),'lista');
    assert.equal(await page.inputValue('#au-dash'),'ninguno');
    await btn('cancel').first().click();
    await buscar('sin resultados 90210');
    assert.equal(await btn('edit').count(),0);
    await buscar('');
    await page.setViewportSize({width:1440,height:960});
    for(const tab of ['Perfiles','Auditoría','Usuarios'])await page.locator('[data-au=tab][data-val="'+tab+'"]').click();
    await btn('invite').click();
    await page.locator('#invu_todas').waitFor();
    await page.evaluate(()=>_invSelectRol('Vendedor Concesionario'));
    assert.equal(await page.locator('#invu_todas').isDisabled(),true);
    assert.deepEqual(await page.evaluate(()=>{
      const u={uid:'u',rol:'Empleado',permisos:['dash','creditos'],concesionarios:['A'],accesoPanel:{version:1,dashboard:'propio'}};
      const ant=S.creds;
      try {
        S.creds=[{id:'1',concesionarioId:'A',vendedorUid:'u'},{id:'2',concesionarioId:'B',vendedorUid:'u'},{id:'3',concesionarioId:'A',vendedorUid:'v'}];
        const propias=Acceso26.ventas(u).map(c=>c.id);
        u.accesoPanel.dashboard='sedes';
        return [propias,Acceso26.ventas(u).map(c=>c.id)];
      } finally {S.creds=ant;}
    }),[['1'],['1','3']]);
    await page.evaluate(()=>closeM());
    await buscar('Aliado Prueba');
    await page.locator('[data-au=select][data-val=u-aliado]').first().click();
    const [aliado]=await Promise.all([page.waitForEvent('popup'),btn('preview').click()]);
    try{
      await aliado.frameLocator('iframe').locator('#tablero').waitFor({state:'visible',timeout:6500});
      const cerrado=aliado.waitForEvent('close',{timeout:6500});
      await page.evaluate(()=>auth.signOut());
      await cerrado;
    }catch(e){if(!aliado.isClosed())console.error((await aliado.locator('body').innerText()).slice(0,200));throw e;}
    assert.deepEqual(errors,[]);
    console.log('OK · editor, sedes, permisos, vista previa y guardado local');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
