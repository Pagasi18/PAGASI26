// Navegador real, Firebase ficticio, ninguna conexión a la base de producción.
// NODE_PATH=/ruta/a/node_modules node tests/accesos-navegador.cjs
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert/strict');
const {chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'..');
const fixture=fs.readFileSync(path.join(__dirname,'navegador/datos-quien-ve-que.js'),'utf8')+`;
Object.assign(window.__DATOS_PRUEBA.colecciones.usuarios['u-miguel'],{concesionarios:['A','B'],permisos:['clientes','motos','creditos','contratos']});
window.__DATOS_PRUEBA.colecciones.usuarios.deb={nombre:'Débora Demo',rol:'Empleado',permisos:['creditos','pagos','perm_seriales_sede'],concesionarios:['B']};
window.__DATOS_PRUEBA.colecciones.usuarios.mar={nombre:'María Demo',rol:'Vendedor Concesionario',permisos:['creditos','contratos_sede'],concesionarios:['A']};
window.__DATOS_PRUEBA.colecciones.concesionarios={A:{id:'A',nombre:'Moto A',ciudad:'MERIDA'},B:{id:'B',nombre:'Moto B',ciudad:'VALERA'}};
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
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
    page.on('dialog',d=>d.accept());
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await page.goto(origin+'/admin.html');
    await page.waitForFunction(()=>typeof S!=='undefined'&&S.currentUser);
    await page.waitForTimeout(500);
    await page.evaluate(()=>nav('users'));
    const btn=k=>page.locator('[data-au="'+k+'"]');
    const shot=async n=>{if(process.env.T)await page.screenshot({path:path.join(process.env.T,n+'.png')});};
    await shot('before');
    await page.locator('[data-au=select][data-val=u-miguel]').click();
    await shot('list');
    await btn('edit').click();
    await shot('edit');
    assert.equal(await page.inputValue('#au-dash'),'ninguno');
    await page.selectOption('#au-dash','sedes');
    await page.locator('[data-key="s:B"]').uncheck();
    await page.locator('[data-key="editar:creditos"]').uncheck();
    await btn('preview').click();
    await page.waitForSelector('.au-preview');
    await btn('back').click();
    await btn('save').click();
    await shot('saved');
    await btn('edit').click();
    assert.equal(await page.inputValue('#au-dash'),'sedes');
    assert.equal(await page.locator('[data-key="editar:creditos"]').isChecked(),false);
    await page.setViewportSize({width:390,height:840});
    await shot('mob');
    assert(await page.evaluate(()=>document.querySelector('#au-root').scrollWidth<=innerWidth));
    await btn('cancel').last().click();
    await page.fill('#au-text','debora demo');
    assert.equal(await btn('edit').getAttribute('data-val'),'deb');
    await btn('edit').click();
    assert.equal(await page.locator('[data-key="e:seriales"]').isChecked(),true);
    assert.equal(await page.locator('[data-key="ver:motos"]').isChecked(),false);
    await btn('cancel').last().click();
    await page.fill('#au-text','maria demo');
    await btn('edit').click();
    assert.equal(await page.locator('[data-key="ver:contratos"]').isChecked(),true);
    assert.equal(await page.locator('input[value=todas]').count(),0);
    assert.equal(await page.locator('#au-dash').isDisabled(),true);
    await btn('cancel').last().click();
    await page.fill('#au-text','sin resultados 90210');
    assert.equal(await btn('edit').count(),0);
    await page.fill('#au-text','');
    await page.setViewportSize({width:1440,height:960});
    for(const tab of ['Sedes','Perfiles','Seguridad','Usuarios'])await page.locator('[data-au=tab][data-val="'+tab+'"]').click();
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
    assert.deepEqual(errors,[]);
    console.log('OK · editor, sedes, permisos, vista previa y guardado local');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
