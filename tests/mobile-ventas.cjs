// Navegador real, Firebase ficticio, ninguna conexión a la base de producción.
// NODE_PATH=/ruta/a/node_modules node tests/mobile-ventas.cjs [--audit]
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert/strict');
const {chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'..'),AUDIT=process.argv.includes('--audit');
const OUT=process.env.PAGASI_MOBILE_OUTPUT||path.resolve(ROOT,'../output/movil-ventas',AUDIT?'antes':'despues');
fs.mkdirSync(OUT,{recursive:true});
const fixture=fs.readFileSync(path.join(__dirname,'navegador/datos-ventas-movil.js'),'utf8');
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
const reports=[];
async function snapshot(page,name){
  await page.waitForTimeout(220);
  // Los avisos provocados deliberadamente por la prueba se comprueban aparte.
  await page.evaluate(()=>{const t=document.getElementById('toasts');if(t)t.innerHTML='';});
  await page.screenshot({path:path.join(OUT,name+'.png')});
  const r=await page.evaluate(()=>{
    const ov=document.getElementById('wz-overlay'),open=ov&&getComputedStyle(ov).display!=='none';
    const menu=document.getElementById('pg-mobile-menu'),menuOpen=menu&&!menu.hidden;
    const root=menuOpen?menu.querySelector('.pg-menu-panel'):open?ov:document.getElementById('cnt');
    const width=innerWidth;
    return {width,scrollWidth:root.scrollWidth,overflow:[...root.querySelectorAll('input,select,textarea,button,.wz-card')].filter(e=>{
      const s=getComputedStyle(e),r=e.getBoundingClientRect();
      if(s.display==='none'||!r.width||(r.left>=-1&&r.right<=width+1))return false;
      // Una acción de la tabla puede estar en otra columna. Comprobar que
      // se alcanza desplazando solo la tabla y sin mover la página.
      const tabla=e.closest('.tw-creditos');
      if(tabla && /^(auto|scroll)$/.test(getComputedStyle(tabla).overflowX)){
        const antes=tabla.scrollLeft,caja=tabla.getBoundingClientRect();
        tabla.scrollLeft+=r.left-caja.left;
        const visible=e.getBoundingClientRect();
        tabla.scrollLeft=antes;
        if(visible.left>=Math.max(0,caja.left)-1&&visible.right<=Math.min(width,caja.right)+1)return false;
      }
      return true;
    }).map(e=>({id:e.id,text:e.innerText.slice(0,50),right:Math.round(e.getBoundingClientRect().right)})),smallInputs:[...root.querySelectorAll('input:not([type=radio]):not([type=checkbox]):not([type=hidden]),select,textarea')].filter(e=>e.getBoundingClientRect().width>0&&parseFloat(getComputedStyle(e).fontSize)<16).map(e=>e.id),footer:(()=>{const el=root.querySelector('.wz-foot');if(!el)return null;let r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom};})(),nav:[...document.querySelectorAll('#mob-bottom-bar button')].map(e=>e.textContent.trim())};
  });
  if(r.scrollWidth>r.width+1)r.containers=await page.evaluate(()=>[...document.getElementById('cnt').querySelectorAll('*')].filter(e=>{const r=e.getBoundingClientRect();return r.width>1&&r.right>innerWidth+1&&!e.closest('thead');}).slice(0,18).map(e=>({tag:e.tagName,cls:e.className,style:e.getAttribute('style'),text:(e.textContent||'').slice(0,70),rect:{x:e.getBoundingClientRect().x,right:e.getBoundingClientRect().right,width:e.getBoundingClientRect().width}})));
  reports.push({name,...r});
  if(!AUDIT&&r.width<=1024){assert(r.scrollWidth<=r.width+1,name+' sin desplazamiento horizontal');assert.equal(r.overflow.length,0,name+' sin campos fuera de pantalla: '+JSON.stringify(r.overflow));assert.equal(r.smallInputs.length,0,name+' sin zoom de iOS: '+r.smallInputs.join(','));}
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const cases=(AUDIT?[{width:390},{width:320},{width:768},{width:1440}]:[{width:390},{width:320},{width:768},{width:844,height:390},{width:1440},{width:390,role:'Vendedor Concesionario'}]).filter(s=>!process.env.PAGASI_TEST_WIDTH||s.width===Number(process.env.PAGASI_TEST_WIDTH));
  for(const scenario of cases){
   const width=scenario.width,role=scenario.role||'Empleado',prefix=width+(scenario.role?'-concesionario':'');
   const ctx=await browser.newContext({viewport:{width,height:scenario.height||(width===320?568:900)},isMobile:width<=1024,hasTouch:width<=1024});
   await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===origin||['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname)?r.continue():r.abort();});
   const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
   await page.goto(origin+'/admin.html?rol='+encodeURIComponent(role));
   await page.waitForFunction(()=>typeof S!=='undefined'&&S.currentUser&&S.motos.length>0);
   await page.waitForTimeout(500);
   await page.evaluate(r=>nav(r==='Vendedor Concesionario'?'motos':'dash'),role);
   await snapshot(page,prefix+'-inicio');
   if(width<=1024&&!AUDIT){
    const initial=await page.evaluate(()=>S.page);
    const dock=await page.locator('#mob-bottom-bar').evaluate(el=>({rect:{left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,bottom:el.getBoundingClientRect().bottom},targets:[...el.querySelectorAll('button')].map(b=>({w:b.getBoundingClientRect().width,h:b.getBoundingClientRect().height}))}));
    assert(dock.rect.left>=0&&dock.rect.right<=width+1,'barra dentro de la pantalla');
    assert(dock.targets.every(t=>t.w>=44&&t.h>=44),'accesos cómodos para el dedo');
    await page.locator('#mbb-more').click();await page.locator('.pg-menu-panel').waitFor({state:'visible'});
    assert.equal(await page.locator('.pg-menu-panel').getAttribute('aria-modal'),'true','menú como diálogo');
    assert(await page.evaluate(()=>document.getElementById('app-root').inert),'fondo no interactivo al abrir el menú');
    assert(await page.evaluate(()=>[...document.querySelectorAll('.pg-menu-item')].every(b=>hasModuleAccess(b.dataset.module))),'menú según los permisos');
    assert.equal(await page.locator('.pg-menu-item[data-module="pagos"],.pg-menu-item[data-module="config"]').count(),0,'vendedor no recibe accesos financieros o de administración');
    await snapshot(page,prefix+'-menu');
    await page.locator('#pg-menu-search').fill('calculadora');
    assert.equal(await page.locator('.pg-menu-item:visible').count(),1,'búsqueda del menú filtra accesos');
    await page.locator('.pg-menu-item[data-module="calculadora"]').click();
    await page.waitForFunction(()=>S.page==='calculadora'&&!_pgMenu.open&&!_pgMenu.pop);
    assert.equal(await page.locator('#mbb-more').getAttribute('aria-current'),'page','Más queda activo para las herramientas');
    await page.evaluate(()=>history.back());await page.waitForFunction(p=>S.page===p,initial);
    await page.locator('#mbb-more').click();await page.waitForFunction(()=>_pgMenu.open);
    await page.evaluate(()=>history.back());await page.waitForFunction(()=>!_pgMenu.open);
    assert.equal(await page.evaluate(()=>S.page),initial,'Atrás cierra el menú sin cambiar de página');
    assert(!await page.evaluate(()=>document.getElementById('app-root').inert),'el contenido recupera su interacción');
    if(width===390&&!scenario.role){
     await page.locator('#mbb-more').click();await page.waitForFunction(()=>_pgMenu.open);
     await page.locator('#pg-menu-search').fill('herramienta inexistente');
     assert(await page.locator('.pg-menu-empty').isVisible(),'búsqueda vacía tiene respuesta');
     await page.keyboard.press('Escape');await page.waitForFunction(()=>!_pgMenu.open&&!_pgMenu.pop);
     assert.equal(await page.evaluate(()=>document.activeElement.id),'mbb-more','cerrar devuelve el foco al acceso');
    }
   }
   if(width===390&&!scenario.role&&!AUDIT){
    await page.locator('.pg-dashboard-more>summary').click();
    assert(await page.locator('.pg-dashboard-more').evaluate(e=>e.open),'estadísticas del inicio accesibles');
    await snapshot(page,prefix+'-estadisticas');
    await page.locator('.pg-dashboard-more>summary').click();
    await page.setViewportSize({width:1440,height:900});await page.waitForTimeout(120);
    assert.equal(await page.locator('.pg-dashboard-more').count(),0,'escritorio conserva el dashboard completo');
    assert(!await page.locator('.pg-sales-home').isVisible(),'inicio de ventas reservado al móvil');
    await page.setViewportSize({width,height:900});await page.waitForTimeout(120);
    const login=await ctx.newPage();await login.goto(origin+'/admin.html?anonimo=1');await login.locator('#l_user').waitFor({state:'visible'});
    assert.equal(await login.locator('#l_user').evaluate(e=>getComputedStyle(e).fontSize),'16px');
    assert(!await login.locator('#mob-bottom-bar').isVisible(),'barra oculta antes de iniciar sesión');
    await login.screenshot({path:path.join(OUT,'390-acceso.png')});await login.close();
   }
   if(width<=1024&&!AUDIT){await page.locator('#mbb-clientes').click();assert.equal(await page.locator('#mbb-clientes').getAttribute('aria-current'),'page','sección activa sincronizada');}
   else await page.evaluate(()=>nav('clientes'));
   await page.evaluate(()=>setClienteEstadoFiltro('lead'));
   await snapshot(page,prefix+'-clientes');
   if(!AUDIT){
    assert(!await page.locator('#mob-bottom-bar').innerText().then(t=>t.includes('Cobrar')),'vendedor sin permiso no ve Cobrar');
    if(role==='Vendedor Concesionario')assert(await page.evaluate(()=>hasModuleAccess('calculadora')),'calculadora accesible para el concesionario');
   }
   if(width<=1024&&!AUDIT)await page.locator('#mbb-nueva').click();else await page.evaluate(()=>openAddCred());await page.waitForTimeout(120);
   await snapshot(page,prefix+'-paso1');
   if(!AUDIT){
    if(width===390&&!scenario.role){
     await page.locator('#wz_nom').focus();
     const keyboard=await page.evaluate(()=>{
      const descriptor=Object.getOwnPropertyDescriptor(window,'visualViewport'),original=window.visualViewport;
      Object.defineProperty(window,'visualViewport',{configurable:true,value:{height:innerHeight-300,offsetTop:0}});
      pgMobileViewport();
      const result={bottom:document.querySelector('.wz-foot').getBoundingClientRect().bottom,limit:innerHeight-300,hidden:getComputedStyle(document.querySelector('.wz-steps')).display};
      if(descriptor)Object.defineProperty(window,'visualViewport',descriptor);else Object.defineProperty(window,'visualViewport',{configurable:true,value:original});
      document.activeElement.blur();pgMobileViewport();return result;
     });
     assert(Math.abs(keyboard.bottom-keyboard.limit)<2,'botones encima del teclado simulado');assert.equal(keyboard.hidden,'none');
    }
    await page.locator('[onclick="_wzNext()"]').click();
    assert.equal(await page.evaluate(()=>WZ.step),1,'un obligatorio vacío no avanza');
    assert.equal(await page.locator('#wz_nom').getAttribute('aria-invalid'),'true','campo incorrecto visible');
   }
   const buscador=page.locator('#wz_cli_search'), opciones=page.locator('#wz_cli_dd button');
   assert.equal(await page.locator('#wz_ci_buscar').count(),0);
   await page.evaluate(()=>S.clientes.push({id:'ej-nombre',nombre:'JOSÉ MANUEL RIVAS RAMÍREZ',cedula:'V-12341234',concesionarioId:'SEDE-DEMO'}));
   for(const texto of ['jose','RamiRez','rivas jose','V-12.341.234']){
    await buscador.fill(texto);
    assert.match(await opciones.first().innerText(),/JOSÉ MANUEL RIVAS RAMÍREZ/);
   }
   await buscador.fill('RIVAS');
   await buscador.press('Enter');
   assert.equal(await opciones.count(),1);
   await opciones.first().click();
   assert.equal(await page.locator('#wz_nom').inputValue(),'JOSÉ MANUEL RIVAS RAMÍREZ');
   await page.locator('#wz_cli_chip button').click();
   await page.evaluate(()=>{S.clientes=S.clientes.filter(c=>c.id!=='ej-nombre');});
   if(role==='Vendedor Concesionario'){
    await page.evaluate(()=>{
     const previo=window.fetch;
     window.consultasCI=[];
     window.fetch=(url,opts)=>{
      if(url!==WA_URL_EQUIPO || !opts || !opts.body) return previo(url,opts);
      const q=JSON.parse(opts.body);
      if(q.accion==='historialPorCedula'){
       if(q.cedula!=='V-00000002'||q.clienteId!==98765||opts.headers.Authorization!=='Bearer token-de-prueba') throw Error('Ficha incorrecta');
       if(q.archivo==='ejemplo') return Promise.resolve(new Response(new Uint8Array([255,216,255,217])));
       const credito={id:'M-812',clienteId:98765,cli:'VALERIA EJEMPLO',modelo:'MOTO DE PRUEBA',estado:'activo',
        fecha:'2026-12-16',precio:2500,ini:1000,cuotaQ:85,plazo:12,contratoVersion:'ga',contratoTexto:'fiscal'};
       return Promise.resolve(new Response(JSON.stringify({ok:true,historial:{clienteId:98765,
        contratos:[{credito,sede:{nombre:'Sede de prueba'},moto:{}}],
        pagos:[{cred:'M-812',fecha:'2026-12-16',monto:1000,metodo:'Pago de prueba',esInicial:true}],
        notas:[{origen:'Ficha',texto:'<b>Nota interna</b>'}],documentos:[{origen:'Ficha',label:'Adjunto',llave:'ejemplo'}]}})));
      }
      if(q.accion!=='clientePorCedula') return previo(url,opts);
      if(opts.headers.Authorization!=='Bearer token-de-prueba') throw Error('Falta la sesión');
      if(window.sinConexionCI) return Promise.resolve(new Response('{}',{status:503}));
      consultasCI.push(q);
      if(q.cedula==='V-00000005')return new Promise(resolve=>{window.resolverVieja=()=>resolve(new Response(JSON.stringify({ok:true,cliente:{id:555,nombre:'CADUCADO',cedula:q.cedula,perfil:{}}})));});
      if(q.cedula==='V-00000004') return Promise.resolve(new Response('{}',{status:409}));
      const cliente=q.cedula==='V-00000002'?{id:98765,nombre:'VALERIA EJEMPLO',cedula:q.cedula}:null;
      if(cliente && q.conPerfil) cliente.perfil={
       tel:'04120000001',wa:'04120000009',email:'valeria@example.org',fecha_nacimiento:'1995-04-07',
       rif:'V-00000002-3',nacionalidad:'Venezolana',ciudad:'Mérida',dir:'Calle de ejemplo',vivienda:'propia',
       trabajo:'formal',ingreso:750,empresa:'Empresa de ejemplo',cargo:'Analista',dependientes:0,
       banco_nombre:'Banco de prueba',cuenta_digitos:'1234',cashea:'si',cashea_nivel:'2',
       ref1:{nom:'Referencia Uno',tel:'04120000007'},ref2:{nom:'Referencia Dos',tel:'04120000008'},
       fiador_nom:'Fiador Ejemplo',fiador_tel:'04120000004',emergencia:'<b>Contacto</b>'
      };
      return Promise.resolve(new Response(JSON.stringify({ok:true,cliente})));
     };
    });
    const campo=buscador,zona=page.locator('#wz_ci_resultado');
    await campo.fill('VALERIA');await campo.press('Enter');
    assert.match(await opciones.first().innerText(),/VALERIA/);
    await campo.fill('0000');await campo.press('Enter');
    assert.equal(await page.evaluate(()=>consultasCI.length),0,'ni nombre ni fragmento consultan el servidor');
    await page.evaluate(()=>S.clientes.push({id:'otro',nombre:'DE OTRA SEDE',concesionarioId:'AJENA'}));
    await campo.fill('otra sede');await campo.press('Enter');
    assert.equal(await opciones.count(),0);
    assert.match(await zona.innerText(),/Sin coincidencias/);
    await page.evaluate(()=>{S.clientes=S.clientes.filter(c=>c.id!=='otro');});
    await page.evaluate(()=>{
     const venta={cli:'LUCÍA PÉREZ',estado:'activo',clienteId:888,clientePorCedula:true,concesionarioId:'SEDE-DEMO'};
     S.creds.push({...venta,id:'M-901'},{...venta,id:'M-902'},{...venta,id:'M-903',clienteId:889,concesionarioId:'AJENA'});
    });
    await campo.fill('perez lucia');
    const titulares=page.locator('#wz_cli_dd button');
    assert.equal(await titulares.count(),1,'un resultado por titular autorizado');
    assert.match(await titulares.innerText(),/LUCÍA PÉREZ · M-90[12]/);
    await titulares.click();
    assert.match(await zona.innerText(),/Escribe la cédula completa/);
    assert(await page.evaluate(()=>!consultasCI.length && !WZ.clienteSel && !S.clientes.some(c=>c.id===888)));
    await page.evaluate(()=>{S.creds=S.creds.filter(c=>!['M-901','M-902','M-903'].includes(c.id));});
    await campo.fill('V-00000005');
    await page.waitForFunction(()=>window.resolverVieja!==undefined);
    await campo.fill('EJEMPLO');
    await page.evaluate(()=>window.resolverVieja());
    assert.match(await opciones.first().innerText(),/VALERIA/);
    assert(!/CADUCADO/.test(await zona.innerText()));
    await campo.fill('V-00000004');
    await zona.getByText(/Administración/).waitFor();
    await campo.fill('00000003');await campo.press('Enter');
    await zona.getByText(/No se encontró/).waitFor();
    await campo.fill('V-00.000.002');
    await zona.getByText('Ver ficha completa',{exact:true}).click();
    assert.match(await zona.innerText(),/04120000001/);
    assert.match(await zona.innerText(),/Referencia Dos/);
    assert.equal(await zona.locator('details b').count(),0,'el texto del cliente no se procesa como HTML');
    await snapshot(page,prefix+'-ficha-por-cedula');
    await zona.getByText('Ver ficha completa',{exact:true}).click();
    await zona.getByText('Contratos, pagos, documentos y notas',{exact:true}).click();
    await zona.getByRole('button',{name:'Ver contrato'}).waitFor({state:'visible',timeout:4000});
    assert.match(await zona.innerText(),/M-812/);
    assert(!await page.evaluate(()=>S.creds.some(x=>x.id==='M-812')||S.pagos.some(x=>x.cred==='M-812')));
    await page.evaluate(()=>{
      const crear=marcoHojaContrato;
      marcoHojaContrato=(...args)=>{
        const marco=crear(...args);
        marco.addEventListener('load',()=>{
          const w=marco.contentWindow;
          w.addEventListener('beforeprint',()=>{window.contratoImpreso=w.document.body.innerText;});
        });
        return marco;
      };
    });
    await zona.getByRole('button',{name:'Ver contrato'}).click();
    const lector=page.locator('dialog[open]');
    const impreso=await lector.frameLocator('iframe').locator('body').innerText();
    assert(impreso.includes('M-812')&&impreso.includes('VALERIA EJEMPLO')&&impreso.includes('Sede de prueba'));
    await lector.getByRole('button',{name:'Imprimir'}).click();
    await page.waitForFunction(()=>window.contratoImpreso?.includes('M-812'),null,{timeout:4000});
    assert.equal(await page.evaluate(()=>window.contratoImpreso),impreso,'la hoja impresa coincide con la vista previa');
    await lector.getByRole('button',{name:'Cerrar'}).click();
    await zona.getByText('Pagos (1)',{exact:true}).click();
    assert.match(await zona.innerText(),/Pago de prueba/);
    await zona.getByText('Documentos (1)',{exact:true}).click();
    await zona.getByRole('button',{name:'Abrir documento'}).click();
    await lector.locator('img').waitFor({state:'attached',timeout:4000});
    await lector.getByRole('button',{name:'Cerrar'}).click();
    await zona.getByText('Notas internas (1)',{exact:true}).click();
    assert.match(await zona.innerText(),/<b>Nota interna<\/b>/);
    await snapshot(page,prefix+'-historial-por-cedula');
    await zona.getByRole('button',{name:'Usar este cliente'}).click();
    await page.locator('#wz_cli_chip').waitFor({state:'visible',timeout:3000});
    assert.equal(await page.locator('#wz_ci').inputValue(),'V-00000002');
    assert.equal(await page.locator('#wz_nom').inputValue(),'VALERIA EJEMPLO');
    assert(!await page.locator('#wz_ci').isEditable()&&!await page.locator('#wz_nom').isEditable());
    for(const [id,v] of Object.entries({tel:'04120000001',wa:'04120000009',email:'valeria@example.org',
       ciudad:'Mérida',fecha_nacimiento:'1995-04-07'}))
      assert.equal(await page.locator('#wz_'+id).inputValue(),v,'se rellena '+id);
    assert(await page.evaluate(()=>_wzCurrentClienteKey().startsWith('TMP-solicitudes/'+S.currentUser.uid+'/')));
    assert(!await page.evaluate(()=>S.clientes.some(x=>x.id===98765)),'la ficha no pasa al listado local');
   }else{
    assert.equal(await page.locator('#wz_ci_buscar').count(),0);
    await page.locator('#wz_nom').fill('VALERIA EJEMPLO');await page.locator('#wz_ci').fill('V-00000002');
   }
   await page.locator('#wz_tel').fill('04120000002');
   await page.locator('[onclick="_wzNext()"]').click();await page.waitForTimeout(100);
   assert.equal(await page.evaluate(()=>WZ.step),2);
   if(role==='Vendedor Concesionario'){
    for(const [id,v] of Object.entries({ing:'750',empresa:'Empresa de ejemplo',cargo:'Analista',dir_det:'Calle de ejemplo',
       banco_nm:'Banco de prueba',cuenta:'1234',cashea_nivel:'2',r1n:'Referencia Uno',r2n:'Referencia Dos'}))
      assert.equal(await page.locator('#wz_'+id).inputValue(),v,'se rellena '+id);
    assert.match(await page.locator('#wz_fiador_sug').textContent(),/Fiador Ejemplo/);
    assert.equal(await page.locator('#wz_fiador_nom').inputValue(),'','el vendedor debe confirmar al fiador');
   }
   await snapshot(page,prefix+'-paso2');
   if(!AUDIT){
    if(width===390&&!scenario.role){await page.evaluate(()=>toggleDark());await snapshot(page,prefix+'-perfil-oscuro');await page.evaluate(()=>toggleDark());}
    assert.equal(await page.locator('input[capture="environment"]').count(),1,'cámara trasera para documentos');
    assert.equal(await page.locator('input[capture="environment"]').getAttribute('accept'),'image/*');
    if(width===390&&!scenario.role){
     await page.locator('details[data-section="empleo"]>summary').click();
     await page.locator('[onclick="_wzNext()"]').click();
     assert.equal(await page.evaluate(()=>WZ.step),2,'el bloque requerido sigue validando');
     assert(await page.locator('details[data-section="empleo"]').evaluate(e=>e.open),'el error abre el bloque que falta');
    }
   }
   await page.locator('#wz_emp_g').locator('label').first().click();await page.locator('#wz_ing').fill('900');
   if(!AUDIT&&width<=1024){
    await page.waitForFunction(()=>document.querySelector('details[data-section="empleo"]').classList.contains('is-complete'));
    assert.equal(await page.locator('#wz_emp_g').getAttribute('aria-invalid'),null,'la elección corregida limpia su aviso');
    assert(await page.locator('details.pg-form-section').count()>=7,'perfil organizado por bloques');
    await page.locator('details[data-section="referencias"]>summary').click();
    await page.locator('#wz_r1n').fill('REFERENCIA DEMO');await page.locator('#wz_r1t').fill('04120000009');
    await page.locator('details[data-section="empleo"]>summary').click();
    assert.equal(await page.locator('#wz_ing').inputValue(),'900','cerrar bloques conserva el ingreso');
    assert.equal(await page.locator('#wz_r1n').inputValue(),'REFERENCIA DEMO','referencia oculta conservada');
    if(width===390&&!scenario.role){
     assert(!await page.locator('details[data-section="residencia"]').evaluate(e=>e.classList.contains('is-complete')),'un valor de fábrica no marca la residencia como respondida');
     await page.locator('.pg-profile-overview').click();await snapshot(page,prefix+'-perfil-bloques');
     await page.setViewportSize({width:1440,height:900});await page.waitForTimeout(120);
     assert.equal(await page.locator('.pg-form-section').count(),0,'escritorio conserva las tarjetas originales');
     assert.equal(await page.locator('.pg-profile-overview').count(),0,'el control móvil no se duplica al cambiar de tamaño');
     assert.equal(await page.locator('[id^="wz-sec-"]').first().getAttribute('id'),'wz-sec-1','orden de escritorio conservado');
     assert.equal(await page.locator('#wz_ing').inputValue(),'900','el cambio de tamaño conserva los campos');
     await page.setViewportSize({width,height:900});await page.waitForTimeout(120);
     assert.equal(await page.locator('.pg-profile-overview').count(),1,'un solo control al volver al móvil');
     assert.equal(await page.locator('#wz_r1n').inputValue(),'REFERENCIA DEMO','referencias conservadas al volver al móvil');
    }
   }
   await page.locator('[onclick="_wzNext()"]').click();await page.waitForTimeout(250);
   assert.equal(await page.evaluate(()=>WZ.step),3);
   await snapshot(page,prefix+'-paso3');
   if(!AUDIT){
    await page.locator('#wz_moto_inv').selectOption('MOTO-DEMO');await page.waitForTimeout(180);
    await page.locator('#wz_uso').selectOption('personal');
    const account=page.locator('#wz_ini_metodo');if(await account.isVisible())await account.selectOption('BANCO DEMO USD');
    await page.locator('#wz_ini_real').fill('700');await page.locator('#wz_plazo_custom').fill('12');
    await page.locator('#wz_ini_real').dispatchEvent('input');await page.waitForTimeout(120);
    if(!(await page.locator('#wz_cuota_q_custom').inputValue()))await page.locator('#wz_cuota_q_custom').fill('60');
    await page.locator('[onclick="_wzNext()"]').click();await page.waitForTimeout(180);
    assert.equal(await page.evaluate(()=>WZ.step),4,'llega a Resultado: '+await page.evaluate(()=>document.getElementById('toasts')?.innerText||''));
    await snapshot(page,prefix+'-resultado');
    if(width<=1024){
     assert.equal(await page.locator('.pg-review-score').getAttribute('open'),null,'score disponible en un desglose');
     assert(await page.locator('.wz-plan-summary').evaluate(el=>Array.from(el.parentNode.children).indexOf(el)<Array.from(el.parentNode.children).indexOf(el.parentNode.querySelector('.wz-client-summary'))),'plan antes del detalle del cliente');
     if(width===390&&!scenario.role){
      await page.setViewportSize({width:1440,height:900});await page.waitForTimeout(120);
      assert.equal(await page.locator('.pg-review-score').count(),0,'escritorio muestra el resultado original');
      await page.setViewportSize({width,height:900});await page.waitForTimeout(120);
      assert.equal(await page.locator('.pg-review-score').count(),1,'desglose móvil único después de cambiar de tamaño');
      await page.locator('[aria-label="Editar moto y plan"]').click();await page.waitForFunction(()=>WZ.step===3);await page.waitForTimeout(100);
      assert.equal(await page.locator('#wz_ini_real').inputValue(),'700','editar conserva el plan');
      await page.locator('[onclick="_wzNext()"]').click();await page.waitForFunction(()=>WZ.step===4);await page.waitForTimeout(100);
      await page.locator('.wz-step[aria-label="Volver al paso 1"]').click();await page.waitForFunction(()=>WZ.step===1);await page.waitForTimeout(100);
      assert.equal(await page.locator('#wz_nom').inputValue(),'VALERIA EJEMPLO','volver al cliente conserva sus datos');
      await page.locator('[onclick="_wzNext()"]').click();await page.waitForFunction(()=>WZ.step===2);await page.waitForTimeout(100);
      assert.equal(await page.locator('#wz_r1n').inputValue(),'REFERENCIA DEMO','revisión no borra referencias');
      await page.locator('[onclick="_wzNext()"]').click();await page.waitForFunction(()=>WZ.step===3);await page.waitForTimeout(150);
      await page.locator('[onclick="_wzNext()"]').click();await page.waitForFunction(()=>WZ.step===4);
     }
    }
    if(width<=1024){
     await page.evaluate(()=>history.back());await page.waitForFunction(()=>WZ.step===3);
     assert.equal(await page.locator('#wz_ini_real').inputValue(),'700','atrás del teléfono conserva la inicial');
     await page.locator('[onclick="_wzNext()"]').click();await page.waitForFunction(()=>WZ.step===4);
    }
    // Computadora en octubre o adelantada un año. El servidor está a cinco
    // minutos de medianoche en Venezuela, aunque en UTC ya es el día siguiente.
    await page.clock.setFixedTime(new Date(width===1440?'2027-12-15T20:00Z':'2026-10-28T18:00Z'));
    const guardar=page.locator('[onclick="_wzGuardar()"]');
    if(width===1440){
     const inicio=await page.evaluate(()=>{__DATOS_PRUEBA.horaServidor=false;return __prueba.escrituras.length;});
     await guardar.click();await page.getByText(/No se pudo verificar la fecha del servidor/).first().waitFor();
     assert(await guardar.isEnabled(),'reintento disponible con el formulario abierto');
     assert.equal(await page.evaluate(n=>__prueba.escrituras.slice(n).filter(w=>/^(clientes|motos|creditos|pagos|movimientos|contadores)\//.test(w.ruta)).length,inicio),0);
    }
    await page.evaluate(()=>{__DATOS_PRUEBA.horaServidor='2026-12-16T03:55:00.123456Z';});
    if(role==='Vendedor Concesionario'){
     const inicio=await page.evaluate(()=>{window.sinConexionCI=true;return __prueba.escrituras.length;});
     const aviso=page.waitForEvent('dialog');
     await guardar.click();
     assert.match((await aviso).message(),/No se pudo verificar la cédula/);
     await page.waitForFunction(()=>!document.querySelector('#wz-overlay button[onclick="_wzGuardar()"]').disabled);
     assert.equal(await page.evaluate(n=>__prueba.escrituras.slice(n).filter(w=>/^(clientes|motos|creditos|pagos|movimientos|contadores)\//.test(w.ruta)).length,inicio),0);
     await page.evaluate(()=>{window.sinConexionCI=false;});
    }
    await guardar.click();
    await page.waitForFunction(()=>__prueba.col('creditos').length===1&&document.getElementById('wz-overlay').style.display==='none');
    const saved=await page.evaluate(()=>({credits:__prueba.col('creditos'),payments:__prueba.col('pagos'),iniciales:__prueba.col('movimientos').filter(m=>m.tipoOperacion==='inicial_credito')}));
    assert.equal(saved.credits.length,1,'un crédito por venta');
    assert.equal(saved.credits[0].cli,'VALERIA EJEMPLO');
    if(role==='Vendedor Concesionario'){
     assert.equal(saved.credits[0].clienteId,98765);
     assert.equal(saved.credits[0].clientePorCedula,true);
     assert.equal(saved.credits[0].wizardDraft.tel,'04120000002');
     assert.equal(saved.credits[0].wizardDraft.rif,'V-00000002-3');
     assert.equal(saved.credits[0].wizardDraft.r2n,'Referencia Dos');
     assert.equal(saved.credits[0].wizardDraft.ing,900);
     assert(!JSON.stringify(saved.credits[0]).includes('M-812'),'el historial consultado no se copia a la nueva venta');
     assert(!saved.credits[0].wizardDraft.fiador_sug);
     assert.deepEqual(await page.evaluate(()=>consultasCI.filter(q=>q.cedula==='V-00000002').map(q=>q.conPerfil)),[true,false]);
     assert.equal(await page.evaluate(()=>consultasCI.filter(q=>q.cedula==='V-00000002').length),2,'vuelve a validar al guardar');
     assert(!await page.evaluate(()=>__prueba.escrituras.some(w=>w.ruta.startsWith('clientes/'))),'sin altas ni cambios en fichas');
    }
    assert.equal(saved.credits[0].estado,role==='Vendedor Concesionario'?'pendiente_revision':'activo');
    assert.equal(saved.payments.length,role==='Vendedor Concesionario'?0:1,'inicial sin duplicados y solo cuando corresponde');
    assert.equal(saved.credits[0].fecha,'2026-12-15');
    assert.equal(saved.credits[0].creado,'2026-12-16T03:55:00.123Z');
    assert.equal(saved.credits[0].score_aprobacion_fecha,saved.credits[0].creado);
    assert.equal(saved.credits[0].contratoTexto,'fiscal');
    assert.equal(saved.iniciales.length,saved.payments.length);
    if(saved.payments.length){
     assert.equal(saved.payments[0].monto,700);
     assert.equal(saved.payments[0].fecha,'2026-12-15');
     assert.equal(saved.iniciales[0].fecha,'2026-12-15');
     assert.equal(saved.iniciales[0].hora,'23:55');
    }
    await snapshot(page,prefix+'-venta-guardada');
    if(width<=1024){
     assert(await page.locator('.pg-sale-success').isVisible(),'confirmación permanente después del guardado');
     assert((await page.locator('.pg-sale-success').innerText()).includes(saved.credits[0].id),'confirmación con el número correcto');
     await page.locator('.pg-sale-actions .btn-p').click();await page.locator('#modal-box').waitFor({state:'visible'});
     assert(await page.locator('#modal-box').evaluate(e=>e.getBoundingClientRect().width<=innerWidth+1),'detalle de la venta cabe en pantalla');
     await page.evaluate(()=>closeM());
     const metrics=page.locator('.pg-credit-toggle');
     if(await metrics.count()){
      await metrics.click();assert.equal(await metrics.getAttribute('aria-expanded'),'true','métricas disponibles al desplegar');
      assert(await page.locator('#cnt').evaluate(e=>e.scrollWidth<=innerWidth+1),'métricas sin desbordar');await metrics.click();
     }
     const more=page.locator('.pg-banner-toggle').first();
     if(await more.count()){await more.click();assert.equal(await more.getAttribute('aria-expanded'),'true','acciones adicionales accesibles');}
    }
    if(role==='Vendedor Concesionario'){
     await page.evaluate(()=>editarCredSinFirma(S.creds[0].id));
     await page.locator('#wz_cli_chip').waitFor({state:'visible',timeout:3000});
     assert.equal(await page.locator('#wz_ci').inputValue(),'V-00000002');
     assert.equal(await page.locator('#wz_tel').inputValue(),'04120000002');
     assert(!await page.locator('#wz_ci').isEditable() && !await page.locator('#wz_cli_chip button').isVisible());
     await page.evaluate(()=>_wzClose());
    }
    await page.evaluate(()=>openAddCred());await page.waitForTimeout(100);
    await page.locator('#wz_nom').fill('OTRA PRUEBA');await page.locator('#wz_ci').fill('V-00000003');await page.locator('#wz_tel').fill('04120000003');
    await page.locator('[onclick="_wzNext()"]').click();await page.waitForTimeout(100);
    await page.locator('#wz_emp_g').locator('label').first().click();await page.locator('#wz_ing').fill('900');
    await page.locator('[onclick="_wzNext()"]').click();await page.waitForTimeout(100);
   }
   await page.locator('[onclick="_wzPrev()"]').click();await page.waitForTimeout(80);
   assert.equal(await page.locator('#wz_ing').inputValue(),'900','ingreso se conserva al volver');
   await page.evaluate(()=>_wzClose());await page.evaluate(()=>openAddCliente());await page.waitForTimeout(80);
   await snapshot(page,prefix+'-alta-cliente');
   if(width===390&&!scenario.role&&!AUDIT){
    const original=await page.evaluate(()=>{_wzClose();var saved=S.currentUser.permisos.slice();S.currentUser.permisos=['clientes'];nav('clientes');return saved;});
    assert.equal(await page.locator('#mbb-nueva,#mbb-creditos').count(),0,'permisos retirados desaparecen de la barra');
    await page.locator('#mbb-more').click();await page.waitForFunction(()=>_pgMenu.open);
    assert.deepEqual(await page.locator('.pg-menu-item').evaluateAll(items=>items.map(b=>b.dataset.module)),['clientes','recursos'],'solo Clientes y los Recursos comunes a todos los usuarios');
    await snapshot(page,'390-menu-acceso-limitado');
    await page.locator('.pg-menu-close').click();await page.waitForFunction(()=>!_pgMenu.open&&!_pgMenu.pop);
    await page.evaluate(perms=>{S.currentUser.permisos=perms;nav('dash');},original);
    await page.locator('.pg-mobile-search').click();await page.locator('#mob-search-overlay').waitFor({state:'visible'});
    await page.waitForFunction(()=>document.activeElement.id==='mob-srch-input');
    await page.evaluate(()=>closeMobSearch());
   }
   assert.equal(errors.length,0,'sin errores JS: '+errors.join('; '));
   await ctx.close();
  }
  if(!AUDIT&&(!process.env.PAGASI_TEST_WIDTH||process.env.PAGASI_TEST_WIDTH==='390')){
   const ctx=await browser.newContext({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
   await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===origin||['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname)?r.continue():r.abort();});
   const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(origin+'/admin.html?rol=Administrador');await page.waitForFunction(()=>typeof S!=='undefined'&&S.currentUser&&S.currentUser.rol==='Administrador'&&S.motos.length>0);
   await page.waitForTimeout(600);
   await page.evaluate(()=>nav('clientes'));await page.locator('#mbb-more').click();await page.waitForFunction(()=>_pgMenu.open);
   assert(await page.locator('.pg-menu-item[data-module="config"]').count(),'administración disponible para su rol');
   await snapshot(page,'390-admin-menu');
   await page.locator('#pg-menu-search').fill('configuración');
   await page.evaluate(()=>{scheduleRealtimeRender();flushRealtimeRender();});await page.waitForTimeout(450);
   assert(await page.evaluate(()=>_pgMenu.open),'los cambios del equipo no cierran el menú');
   assert.equal(await page.locator('#pg-menu-search').inputValue(),'configuración','el refresco conserva la búsqueda abierta');
   assert.equal(await page.locator('.pg-menu-item:visible').count(),1,'búsqueda con acentos');await snapshot(page,'390-admin-busqueda');
   await page.keyboard.press('Shift+Tab');assert(await page.locator('.pg-menu-close').evaluate(el=>el===document.activeElement),'navegación con teclado del menú');
   await page.keyboard.press('Shift+Tab');assert(await page.locator('.pg-menu-theme').evaluate(el=>el===document.activeElement),'el foco permanece dentro del menú');
   const themeBefore=await page.evaluate(()=>document.documentElement.getAttribute('data-theme'));
   await page.locator('#pg-menu-theme').click();assert.notEqual(await page.evaluate(()=>document.documentElement.getAttribute('data-theme')),themeBefore,'el cambio de tema sigue disponible en el menú');
   await page.locator('#pg-menu-theme').click();
   await page.locator('.pg-menu-account').click();await page.locator('#profile-overlay').waitFor({state:'visible'});
   assert(!await page.evaluate(()=>_pgMenu.open),'abrir la cuenta cierra el menú');
   await page.evaluate(()=>{document.getElementById('profile-overlay').style.display='none';document.body.style.overflow='';});
   await page.locator('#mbb-more').click();await page.waitForFunction(()=>_pgMenu.open);
   await page.setViewportSize({width:1440,height:900});await page.waitForFunction(()=>!_pgMenu.open);
   assert(!await page.evaluate(()=>document.getElementById('app-root').inert),'cambiar a escritorio libera el contenido');
   assert(!await page.locator('#mob-bottom-bar').isVisible(),'escritorio conserva su navegación');
   await page.setViewportSize({width:390,height:900});await page.locator('#mbb-more').waitFor({state:'visible'});
   await page.locator('#mbb-more').click();await page.waitForFunction(()=>_pgMenu.open);await page.evaluate(()=>doLogout());
   await page.waitForFunction(()=>!auth.currentUser);await page.locator('#login-screen').waitFor({state:'visible'});
   assert(!await page.locator('#mob-bottom-bar').isVisible(),'cerrar sesión oculta la barra');
   assert(!await page.evaluate(()=>_pgMenu.open),'cerrar sesión cierra el menú');
   assert.equal(errors.length,0,'navegación de administrador sin errores: '+errors.join('; '));await ctx.close();
  }
 }finally{await browser.close();server.close();fs.writeFileSync(path.join(OUT,'auditoria.json'),JSON.stringify(reports,null,2));}
 console.log(JSON.stringify({ok:true,audit:AUDIT,pantallas:reports.length,output:OUT}));
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
