// La consulta pertenece al resultado de la búsqueda. No se vuelca a la
// cartera, a los documentos de la venta ni al borrador de la solicitud.
var HistorialCedula=(function(){
  'use strict';
  function nodo(tipo,texto,css){
    const e=document.createElement(tipo);
    if(texto!=null) e.textContent=texto;
    if(css) e.style.cssText=css;
    return e;
  }
  function boton(texto,accion,primario){
    const b=nodo('button',texto,'white-space:normal;min-height:36px');
    b.className='btn btn-xs '+(primario?'btn-p':'btn-g');
    b.type='button'; b.onclick=accion;
    return b;
  }
  const unir=partes=>partes.filter(Boolean).join(' · ');
  const fecha=f=>String(f||'').slice(0,10).replace(/^(\d{4})-(\d\d)-(\d\d)$/,'$3/$2/$1');
  const vigente=uid=>S.currentUser && S.currentUser.rol==='Vendedor Concesionario' && S.currentUser.uid===uid &&
    auth.currentUser && auth.currentUser.uid===uid;
  async function pedir(c,uid,archivo){
    if(!vigente(uid)) throw Error('Vuelve a iniciar sesión.');
    const ctrl=new AbortController(), timeout=setTimeout(()=>ctrl.abort(),30000);
    try{
      const token=await auth.currentUser.getIdToken();
      const r=await fetch(WA_URL_EQUIPO,{method:'POST',cache:'no-store',signal:ctrl.signal,
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({accion:'historialPorCedula',cedula:c.cedula,clienteId:c.id,archivo})});
      if(!r.ok){
        const mensajes={401:'Vuelve a iniciar sesión.',403:'Consulta tu acceso con Administración.',
          404:'El archivo ya no está disponible.',409:'Busca la cédula otra vez y confirma la ficha.',
          413:'El archivo supera el tamaño de vista previa.',429:'Límite de consultas alcanzado. Intenta más tarde.'};
        throw Object.assign(Error(mensajes[r.status]||'No se pudo consultar el historial. Intenta de nuevo.'),{controlado:true});
      }
      if(archivo) return new Uint8Array(await r.arrayBuffer());
      const rj=await r.json();
      if(!rj.ok || !rj.historial || String(rj.historial.clienteId)!==String(c.id)) throw Error();
      return rj.historial;
    }catch(e){
      throw e.controlado?e:Error('No se pudo completar la consulta. Revisa la conexión e intenta de nuevo.');
    }finally{ clearTimeout(timeout); }
  }
  function visor(zona,titulo,contenido,accion,limpiar){
    const modal=nodo('dialog',null,'width:min(950px,97vw);height:93dvh;max-height:95vh;max-width:97vw;padding:0;border:0;border-radius:12px;overflow:hidden;background:#fff;box-shadow:0 8px 50px #0005');
    modal.setAttribute('aria-label',titulo);
    const caja=nodo('div',null,'height:100%;display:flex;flex-direction:column');
    const barra=nodo('div',null,'background:#0B1F3A;color:white;display:flex;align-items:center;gap:8px;padding:10px;flex-wrap:wrap');
    barra.append(nodo('strong',titulo,'flex:1;min-width:80px;overflow-wrap:anywhere'));
    if(accion) barra.append(accion);
    const cerrar=boton('Cerrar',()=>modal.close());
    cerrar.style.color='white';cerrar.style.background='#ffffff25';
    barra.append(cerrar);
    contenido.style.cssText='width:100%;min-height:0;flex:1;border:0;object-fit:contain;background:white';
    caja.append(barra,contenido);modal.append(caja);zona.append(modal);
    modal.onclose=()=>{if(limpiar) limpiar();modal.remove();};
    modal.showModal();
  }
  function verContrato(zona,c,fila,activo){
    if(!activo()) return;
    const credito=fila.credito;
    const version=_contratoVersionDe(credito);
    const contexto={...fila,cliente:c};
    const html=version==='ga'?_htmlContratoGA(credito.id,contexto):
      version==='protect'?_htmlContratoProtect(credito.id,contexto):null;
    if(!html){toast('No se pudo preparar esta versión del contrato.','error');return;}
    const titulo='Contrato '+credito.id+' · '+c.nombre;
    visor(zona,titulo,marcoHojaContrato(titulo,html),
      boton('Imprimir',()=>{if(activo()) imprimirHojaContrato(titulo,html);},true));
  }
  function verArchivo(zona,d,bytes){
    const cabecera=Array.from(bytes.slice(0,12)).map(n=>n.toString(16).padStart(2,'0')).join('');
    const tipo=cabecera.startsWith('255044462d')?'application/pdf':
      cabecera.startsWith('ffd8ff')?'image/jpeg':cabecera.startsWith('89504e470d0a1a0a')?'image/png':
      /^52494646........57454250/.test(cabecera)?'image/webp':'';
    const titulo=d.label||d.name||'Documento';
    const url=URL.createObjectURL(new Blob([bytes],{type:tipo||'application/octet-stream'}));
    const contenido=nodo(tipo==='application/pdf'?'iframe':tipo?'img':'p');
    if(tipo){ contenido.src=url; contenido.title=titulo; }
    else contenido.textContent='Este formato se abre con la aplicación de tu dispositivo.';
    const abrir=nodo('a','Descargar');
    abrir.className='btn btn-p btn-xs'; abrir.href=url;
    abrir.download=String(d.name||titulo).replace(/[\\/]/g,'-')+(tipo?'':'.bin');
    visor(zona,titulo,contenido,abrir,()=>URL.revokeObjectURL(url));
  }
  function pintar(zona,c,h,uid,activo){
    zona.replaceChildren();
    function seccion(nombre,items,llenar){
      const grupo=nodo('details',null,'border-top:1px solid var(--rim);padding:2px 0');
      const resumen=nodo('summary',nombre+' ('+items.length+')','padding:10px 0;cursor:pointer;font-weight:700;color:var(--ink)');
      grupo.append(resumen);
      if(!items.length) grupo.append(nodo('p','Sin registros.'));
      for(const item of items){
        const fila=nodo('div',null,'background:var(--surf);color:var(--ink);padding:10px;margin-bottom:8px;border-radius:8px;overflow-wrap:anywhere');
        llenar(fila,item);grupo.append(fila);
      }
      if(nombre==='Contratos' && items.length) grupo.open=true;
      zona.append(grupo);
    }
    seccion('Contratos',h.contratos,(fila,item)=>{
      const x=item.credito;
      fila.append(nodo('strong',unir([x.id,x.modelo])),nodo('div',unir([fecha(x.fecha),item.sede.nombre,x.estado]),'margin-bottom:6px'));
      fila.append(boton('Ver contrato',()=>verContrato(zona,c,item,activo),true));
    });
    seccion('Pagos',h.pagos,(fila,p)=>{
      fila.append(nodo('strong',unir([fecha(p.fecha),p.cred,fmt(p.monto)])),
        nodo('div',unir([p.esInicial||p.tipoOperacion==='inicial_credito'?'Inicial':'',p.metodo,p.estado,p.referencia?'Ref. '+p.referencia:''])));
    });
    seccion('Documentos',h.documentos,(fila,d)=>{
      const abrir=boton('Abrir documento',async()=>{
        if(!activo()) return;
        abrir.disabled=true;abrir.textContent='Abriendo…';
        try{
          const bytes=await pedir(c,uid,d.llave);
          if(activo()) verArchivo(zona,d,bytes);
        }catch(e){ if(activo()) toast(e.message,'error'); }
        finally{ abrir.disabled=false;abrir.textContent='Abrir documento'; }
      });
      fila.append(nodo('strong',d.label||d.name||'Documento'),nodo('div',unir([d.origen,fecha(d.uploadedAt)]),'margin-bottom:6px'),abrir);
    });
    seccion('Notas internas',h.notas,(fila,n)=>{
      fila.append(nodo('strong',unir([n.origen,n.autor,fecha(n.fecha||n.creado)])),nodo('div',n.texto,'white-space:pre-wrap'));
    });
  }
  function agregar(zona,c){
    const form=WZ,uid=S.currentUser.uid;
    const panel=nodo('details',null,'margin-top:8px;background:var(--surf2);border:1px solid var(--rim);border-radius:10px;padding:0 12px');
    const titulo=nodo('summary','Contratos, pagos, documentos y notas','cursor:pointer;color:var(--p1);font-weight:700;padding:11px 0');
    const cuerpo=nodo('div');
    let turno=0;
    async function cargar(){
      const actual=++turno;
      const activo=()=>actual===turno && panel.open && panel.isConnected && form===WZ && vigente(uid)
        && document.getElementById('wz-overlay').style.display!=='none';
      if(!activo()) return;
      cuerpo.textContent='Consultando el historial del cliente…';
      try{
        const h=await pedir(c,uid);
        if(activo()) pintar(cuerpo,c,h,uid,activo);
      }catch(e){
        if(!activo()) return;
        cuerpo.replaceChildren(nodo('p',e.message),boton('Reintentar',cargar));
      }
    }
    panel.ontoggle=()=>{ if(panel.open) cargar(); else {turno++;cuerpo.replaceChildren();} };
    panel.append(titulo,cuerpo);zona.append(panel);
  }
  return {agregar};
})();
