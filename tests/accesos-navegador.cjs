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
    await multi.close();
    await page.goto(origin+'/admin.html');
    await page.waitForFunction(()=>typeof S!=='undefined'&&S.currentUser);
    await page.waitForTimeout(500);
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
