// Vista administrativa. Reutiliza las páginas de PAGASI en un origen aislado,
// sin Firebase, autenticación compartida, conexiones de datos ni formularios.
var VistaEquipo=(()=>{
  'use strict';
  function perfil(u){
    const campos=['uid','nombre','email','rol','cargo','idioma','permisos','concesionarios','accesoPanel','grupo','logoAliado','comisiones','suspendido','eliminado'];
    return Object.fromEntries(campos.filter(k=>Object.hasOwn(u,k)).map(k=>[k,u[k]]));
  }
  async function portal(u){
    const leer=async id=>{
      const d=await db.collection('aliados_resumen').doc(String(id)).get({source:'server'});
      return d.exists?d.data():null;
    };
    const sedes=(await Promise.all((u.concesionarios||[]).map(leer))).filter(Boolean);
    if(!sedes.length)throw Error('El aliado aún no tiene un resumen disponible para sus sedes.');
    const gid=sedes[0].grupoId;
    const grupo=gid&&sedes.every(s=>s.grupoId===gid)?await leer(gid):null;
    return {portal:true,sedes,grupo,u:perfil(u)};
  }
  function equipo(u,personas){
    const A=Acceso26,ver=k=>A.ver(u,k);
    const admin=A.admin(u),externo=A.sede(u),sedes=A.asignadas(u);
    const visible=x=>sedes.length?sedes.includes(x.id):!externo;
    const cartera=['creditos','contratos','aprobaciones','pagos','dash','reportes','comisiones','gps'].some(ver);
    const creds=cartera?(S.creds||[]).filter(c=>A.credito(u,c)):[];
    const cobros=externo?[]:A.pagosDeCreditos(S.pagos||[],creds);
    const clientes=ver('clientes')||cartera?(S.clientes||[]).filter(x=>A.deSede(u,x)||(!externo&&!x.concesionarioId)):[];
    const fin=ver('reportes')||ver('cuentas');
    const lista=personas.map(x=>({uid:x.uid,nombre:x.nombre,rol:x.rol,suspendido:!!x.suspendido,eliminado:!!x.eliminado}));
    const datos={currentUser:perfil(u),concesionarios:(S.concesionarios||[]).filter(visible),concesionarioActivo:sedes.length===1?sedes[0]:null,
      creds,clientes,motos:A.datos(u,S.motos||[],'motos'),
      pagos:ver('pagos')||fin||ver('dash')||ver('comisiones')?cobros:cobros.map(p=>({cred:p.cred,estado:p.estado,monto:p.monto,eliminado:p.eliminado,esInicial:p.esInicial,tipoOperacion:p.tipoOperacion})),
      _wtUsers:externo?[]:lista};
    if(admin||fin){
      for(const k of ['cuentas','cuentasPendientes','facturas','egresos','movimientos'])
        datos[k]=(S[k]||[]).filter(x=>admin||A.deSede(u,x));
    }
    if(!admin&&ver('reportes')&&ver('dash')&&typeof InicioEquipo!=='undefined'){
      datos.comprasInicio=InicioEquipo.comprasDeSedes(u);
    }
    if(ver('gps'))datos.gps=(S.gps||[]).filter(x=>admin||creds.some(c=>c.id===x.credId));
    return {datos,usuarios:admin?personas.map(perfil):datos._wtUsers,plan:PLAN,catalogo:CATALOGO,empresa:_empresa};
  }
  // Se ejecuta en el iframe. La memoria local de esta vista se desecha al cerrar.
  function preparar(){
    window.__pgVistaEquipo=true;
    for(const k of ['localStorage','sessionStorage']){
      const mem=new Map();
      Object.defineProperty(window,k,{value:{getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,String(v)),removeItem:k=>mem.delete(k),clear:()=>mem.clear(),key:i=>Array.from(mem.keys())[i],get length(){return mem.size;}}});
    }
    window.confirm=()=>false;
    window.prompt=()=>null;
    const informar=()=>{if(typeof toast==='function')toast('Vista de solo lectura. Esta acción requiere la sesión del usuario.','info');};
    window.alert=informar;
    window.open=()=>{informar();return null;};
    window.print=informar;
    document.addEventListener('submit',e=>e.preventDefault(),true);
    document.addEventListener('click',e=>{
      const b=e.target.closest('a,button,[onclick],[role="button"]');
      if(!b)return;
      const f=b.getAttribute('onclick')||'';
      if(b.matches('a[href]')||/(?:^|\W)(?:del[A-Z]|guardar|save|crear|registrar|eliminar|borrar|actualizar|aceptar|aprobar|suspender|enviar|exportar|descargar|imprimir|restaurar|confirmar|anular|cambiarPassword|openInviteUser|logout|doLogout|doLogin|signOut|logOut|_aprAprobar|_aprRechazar|_wzGuardar|_cliGuardar)/i.test(f)||
        /^(guardar|registrar pago|aprobar|rechazar|eliminar|borrar|invitar|enviar|suspender|cerrar sesión|imprimir|confirmar|descargar|firmar)\b/i.test(b.textContent.trim())||
        b.matches('[data-au=edit],[data-au=invite],[data-au=preview],[data-au=copy],[data-au=legacy],[data-au=panel]')){
        e.preventDefault();e.stopImmediatePropagation();informar();
      }
    },true);
    // El panel está listo al terminar los scripts, sin esperar imágenes externas.
    document.addEventListener('DOMContentLoaded',()=>parent.postMessage('pgVistaPreparada','*'),{once:true});
    addEventListener('message',function cargar(ev){
      if(ev.source!==parent||!ev.data?.pgEquipo)return;
      removeEventListener('message',cargar);
      const p=ev.data.pgEquipo;
      try{
        if(p.portal){
          PortalAliados.vistaEquipo(p.sedes,p.u,p.grupo);
        }else{
          if(typeof firebase!=='undefined'||auth||db)throw Error('autenticación inesperada');
          Object.assign(S,p.datos);
          Object.assign(PLAN,p.plan);CATALOGO.splice(0,CATALOGO.length,...p.catalogo);
          _empresa=p.empresa;_usersCache=p.usuarios;
          window.__pgEquipoUsuarios=p.usuarios;
          for(const k of Object.keys(DB))if(typeof DB[k]==='function'&&/^(save|delete|update|crear|borrar|set|load)/i.test(k))
            DB[k]=()=>{informar();throw Error('Vista de solo lectura');};
          $('login-screen').style.display='none';$('app-root').style.display='flex';
          hideLoader();
          if(typeof pgIdiomaUsuario==='function')pgIdiomaUsuario();
          renderSidebar();updateSidebarFooter();
          const inicio=isVendedorConcesionarioRole()?'motos':'dash';
          nav(hasModuleAccess(inicio)?inicio:['motos','clientes','creditos','dash','centro'].find(hasModuleAccess)||'dash');
          updateBadge();
        }
        parent.postMessage('pgVistaLista','*');
      }catch(e){parent.postMessage('pgVistaError','*');}
    });
  }
  async function plantilla(aliado){
    const raiz=new URL('./',location.href);
    const ruta=new URL(aliado?'aliados/index.html':'admin.html',raiz);
    const resp=await fetch(ruta,{cache:'no-store',credentials:'omit'});
    if(!resp.ok)throw Error('No se pudo cargar la pantalla de PAGASI.');
    const d=new DOMParser().parseFromString(await resp.text(),'text/html');
    d.querySelectorAll('base,iframe,link[rel=preconnect]').forEach(x=>x.remove());
    for(const s of d.querySelectorAll('script')){
      const src=s.getAttribute('src')||'';
      if(!/^(?:logic|modules|assets|aliados)\/[a-zA-Z0-9_./-]+\.js(?:\?.*)?$/.test(src)&&!src.startsWith('https://cdnjs.cloudflare.com/ajax/libs/Chart.js/'))s.remove();
      else s.defer=true; // Descargar en paralelo y ejecutar en el orden del panel.
    }
    const base=d.createElement('base');base.href=raiz.href;
    const csp=d.createElement('meta');csp.httpEquiv='Content-Security-Policy';
    csp.content="default-src 'none'; connect-src 'none'; form-action 'none'; object-src 'none'; script-src 'unsafe-inline' "+raiz.origin+" https://cdnjs.cloudflare.com; style-src 'unsafe-inline' "+raiz.origin+" https://fonts.googleapis.com; font-src "+raiz.origin+" https://fonts.gstatic.com data:; img-src "+raiz.origin+" blob: data:";
    const script=d.createElement('script');script.textContent='('+preparar.toString()+')()';
    d.head.prepend(csp,base,script);
    const css=d.createElement('style');css.textContent='#login-screen,#entrada,#invite-screen,#ld-wrap{display:none!important}';d.head.appendChild(css);
    return '<!DOCTYPE html>'+d.documentElement.outerHTML;
  }
  async function abrir(u,personas,borrador,fallo){
    if(!isAdminUser()||!u||!S.currentUser?.uid||window.__pgVistaEquipo)return;
    const admin=S.currentUser.uid;
    if(!auth?.currentUser||auth.currentUser.uid!==admin){fallo('Se requiere una sesión activa de Administración.');return;}
    const w=window.open('about:blank','_blank');
    if(!w){fallo('El navegador bloqueó la pestaña. Permite las ventanas emergentes de pagasi.io.');return;}
    w.opener=null;
    const d=w.document;
    d.title='Ver como '+u.nombre+' · Pagasi 26';
    d.documentElement.lang='es';
    d.head.insertAdjacentHTML('beforeend','<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;height:100dvh;display:flex;flex-direction:column;font:14px system-ui;color:#132751}header{padding:10px 17px;display:flex;gap:12px;align-items:center;background:#142d63;color:white;flex-wrap:wrap}header span{opacity:.9;font-size:13px}button{margin-left:auto;cursor:pointer;border:1px solid #ffffff70;border-radius:7px;color:white;background:transparent;font:inherit;padding:6px 13px}iframe{width:100%;flex:1;border:0;background:#f4f6fb}p{margin:24px}</style>');
    d.body.innerHTML='<header><b></b><span></span><button>Salir de la vista</button></header><p>Preparando PAGASI…</p>';
    d.querySelector('b').textContent='Viendo como '+(u.nombre||u.email);
    d.querySelector('span').textContent='Solo lectura · '+(borrador?'Cambios sin guardar':'Acceso guardado')+' · Datos al abrir · Sin servicios en vivo';
    d.querySelector('button').onclick=()=>w.close();
    const msg=d.querySelector('p'),frame=d.createElement('iframe');
    frame.title=d.title;frame.setAttribute('sandbox','allow-scripts');
    const vigente=()=>!w.closed&&isAdminUser()&&S.currentUser?.uid===admin&&auth?.currentUser?.uid===admin;
    const fin=Date.now()+15*60*1000;
    const cerrar=()=>{clearInterval(control);if(!w.closed)w.close();window.removeEventListener('pagehide',cerrar);};
    const control=setInterval(()=>{if(!vigente()||Date.now()>fin)cerrar();},2000);
    window.addEventListener('pagehide',cerrar);
    w.setTimeout(()=>{if(!w.closed)w.close();},15*60*1000);
    const error=t=>{frame.remove();msg.hidden=false;msg.textContent=t;};
    if(u.suspendido||u.eliminado||!u.rol){error('Esta cuenta no tiene acceso activo al sistema.');return;}
    try{
      const aliado=u.rol==='Aliado';
      const [html,paquete]=await Promise.all([plantilla(aliado),aliado?portal(u):equipo(u,personas)]);
      if(!aliado && !Acceso26.admin(u) && Acceso26.ver(u,'centro') && typeof InicioEquipo!=='undefined'){
        paquete.datos.tareasInicio=await InicioEquipo.consultarTareas(u);
      }
      // Los valores de Firestore se reducen a datos, sin referencias ni métodos del SDK.
      const datos=JSON.parse(JSON.stringify(paquete));
      if(!vigente()){cerrar();return;}
      msg.textContent='Cargando módulos de PAGASI…';
      let cargado=false,enviado=false;
      w.addEventListener('message',ev=>{
        if(ev.source!==frame.contentWindow||ev.origin!=='null')return;
        if(ev.data==='pgVistaPreparada'&&!enviado&&vigente()&&frame.isConnected){
          enviado=true;
          msg.textContent='Preparando los datos de la cuenta…';
          try{w.enviarVista(frame,datos);}
          catch(e){error('No se pudieron cargar los datos de esta vista.');}
        }
        if(ev.data==='pgVistaLista'&&enviado){cargado=true;msg.hidden=true;frame.style.visibility='visible';}
        if(ev.data==='pgVistaError')error('No se pudo preparar esta vista. Cierra la pestaña y vuelve a intentarlo.');
      });
      // El emisor del mensaje debe ser la pestaña contenedora del iframe.
      const envio=d.createElement('script');
      envio.textContent="window.enviarVista=(marco,pgEquipo)=>marco.contentWindow.postMessage({pgEquipo},'*')";
      d.head.appendChild(envio);
      frame.style.visibility='hidden';
      frame.srcdoc=html;d.body.appendChild(frame);
      w.setTimeout(()=>{if(!cargado&&frame.isConnected)error('No se terminó de cargar la vista. Vuelve a abrirla desde Usuarios.');},45000);
    }catch(e){error('No se pudo abrir la vista. '+(u.rol==='Aliado'?'Revisa las sedes y el resumen del aliado.':'Vuelve a cargar el panel.'));}
  }
  return {abrir};
})();
