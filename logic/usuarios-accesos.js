// Administración de usuarios. El borrador nunca sustituye la sesión del administrador.
var Usuarios26=(()=>{
  'use strict';
  const A=Acceso26, E=pgEsc, norm=x=>_qvNorm(x), nombre=u=>_qvNombre(u), $id=id=>document.getElementById(id);
  const clasico={Vendedor:'Vendedor PAGASI','Vendedor Concesionario':'Vendedor concesionario',Empleado:'Empleado',Gerente:'Gerencia',Cobrador:'Cobranza',Contador:'Contabilidad',Administrador:'Administrador',admin:'Administrador',Aliado:'Aliado'};
  const rol=u=>clasico[u.rol]||u.rol||'Sin perfil';
  const principales=Object.keys(A.tipos);
  const otros=()=>Object.keys(PGL).filter(k=>!principales.includes(k)&&!['whatsapp','instagram','aprobaciones','recursos','dash','conta','cobranza'].includes(k));
  const etiqueta=k=>A.tipos[k]||PGL[k]||k;
  const icon=k=>typeof pgNavIcon==='function'?'<i class="au-ic">'+pgNavIcon(k)+'</i>':'';
  const boton=(txt,act,cl='',val='',attrs='')=>'<button type="button" class="au-btn '+cl+'" data-au="'+act+'" data-val="'+E(val)+'" '+attrs+'>'+txt+'</button>';
  const opcion=(val,label,sel)=>'<option value="'+E(val)+'" '+(val===sel?'selected':'')+'>'+E(label)+'</option>';
  const avatar=u=>'<span class="au-av">'+E(_qvIniciales(u))+'</span>';
  const estado=u=>u.suspendido?'Suspendido':u.eliminado?'Eliminado':'Activo';
  const badge=u=>'<span class="au-status '+(u.suspendido||u.eliminado?'au-muted':'')+'">'+estado(u)+'</span>';
  const todas=()=> (S.concesionarios||[]).filter(x=>!x.eliminado).sort((x,y)=>String(x.nombre).localeCompare(y.nombre,'es'));
  const sedeNombre=id=>(todas().find(x=>x.id===id)||{}).nombre||'Sede no disponible';
  const alcance=u=>A.asignadas(u).length===1?sedeNombre(u.concesionarios[0]):A.asignadas(u).length?u.concesionarios.length+' sedes':A.sede(u)||u.rol==='Aliado'?'Sin asignar':'Todas las sedes';
  let personas=[],invitaciones=[],tab='Usuarios',filtro='Todos',texto='',fRol='',fSede='',seleccion='',edit=null,sub='',all=false,ocupado=false,legado=false,control=null,error='',gen=0,owner='';
  const root=()=>$id('au-root');
  const find=uid=>personas.find(u=>u.uid===uid);
  const seguro=()=>isAdminUser() && S.currentUser.uid===owner;
  const soloLectura=u=>u.uid===owner||u.eliminado||u.rol==='Aliado';
  const sort=a=>a.sort((x,y)=>nombre(x).localeCompare(nombre(y),'es'));
  const desorden=u=>{
    const r=[];
    if(!u.rol||!clasico[u.rol])r.push('Perfil sin identificar');
    if((A.sede(u)||u.rol==='Aliado')&&!A.asignadas(u).length)r.push('Concesionario sin sede');
    if(A.asignadas(u).some(id=>!todas().some(s=>s.id===id)))r.push('Sede no disponible');
    if(!A.admin(u)&&A.tablero(u)==='global')r.push('Dashboard global');
    if(!A.admin(u)&&u.rol!=='Aliado'&&!u.suspendido&&!A.permisos(u).length)r.push('Sin módulos');
    if(!A.admin(u)&&A.permisos(u).includes('perm_delete'))r.push('Eliminación general');
    if(control?.sinCuenta?.includes(u.uid))r.push('Sin cuenta de acceso');
    if(control?.inhabilitadas?.includes(u.uid))r.push('Cuenta inhabilitada');
    if(control?.correoDistinto?.includes(u.uid))r.push('Correo diferente');
    return r;
  };
  const pendientes=()=>personas.filter(u=>desorden(u).length);
  let ultimos=[];
  function inicio(){
    if(!isAdminUser()||legado)return '';
    const uid=S.currentUser.uid;
    if(owner!==uid){tabla=false;perm=detalle=aviso='';ultimos=[];owner=uid;personas=[];seleccion='';edit=control=null;invitaciones=[];tab='Usuarios';filtro='Todos';texto=fRol=fSede='';}
    setTimeout(()=>{if(!root()||!seguro())return; if(edit||detalle){pintar();return;} cargar();},0);
    return '<div id="au-root" class="au" onclick="Usuarios26.click(event)" onchange="Usuarios26.change(event)" oninput="Usuarios26.input(event)"><div class="au-card au-pad">Cargando equipo…</div></div>';
  }
  async function cargar(){
    if(edit)return;
    if(window.__pgVistaEquipo){
      personas=sort(window.__pgEquipoUsuarios||[]);invitaciones=[];pintar();return;
    }
    const turno=++gen;
    try{
      const [usuarios,inv]=await Promise.all([db.collection('usuarios').get({source:'server'}),db.collection('invitaciones').where('usado','==',false).get()]);
      if(!seguro()||turno!==gen||!root())return;
      personas=sort(usuarios.docs.map(d=>({...d.data(),uid:d.id})));
      _usersCache=personas;
      invitaciones=inv;
      if(typeof _cargarRolesPermisosFirestore==='function')_cargarRolesPermisosFirestore();
      if(!find(seleccion))seleccion=(personas.find(u=>!A.admin(u)&&!u.suspendido&&!u.eliminado)||personas[0]||{}).uid;
      pintar();
      if(tab==='Auditoría')contrastar();
    }catch(e){if(root()&&turno===gen)root().innerHTML='<div class="au-pad">No se pudo cargar el equipo. '+boton('Reintentar','refresh')+'</div>';}
  }
  async function contrastar(){
    const turno=gen;
    if(window.__pgVistaEquipo){error='Revisión en vivo disponible desde tu sesión de administrador.';pintar();return;}
    error='Revisando cuentas…';
    const historial=db.collection('logs').where('action','==','acceso_actualizado').get()
      .then(s=>s.docs.map(x=>x.data()).sort((a,b)=>String(b.timestamp).localeCompare(String(a.timestamp))).slice(0,10)).catch(()=>null);
    pintar();
    try{
      if(auth.currentUser.uid!==owner)throw Error();
      const token=await auth.currentUser.getIdToken();
      const r=await fetch(WA_URL_EQUIPO,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({accion:'auditoriaAccesos'})});
      const j=await r.json();
      if(!r.ok||!j.ok||!Array.isArray(j.sinFicha))throw Error();
      if(!seguro()||gen!==turno)return;
      control=j;error='';
    }catch(e){if(gen===turno)error='No se pudo consultar Firebase Authentication. La revisión de cuentas está incompleta.';}
    const lista=await historial;
    if(!seguro()||turno!==gen)return;
    ultimos=lista;
    if(tab==='Auditoría')pintar();
  }
  const glyph=(d)=>'<svg class="au-glyph" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+d+'</svg>';
  const lupa=glyph('<circle cx="10.5" cy="10.5" r="7.2"/><path d="m16 16 5 5"/>');
  const candado=glyph('<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>');
  const ojo=glyph('<path d="M2 12Q12-3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>');
  const consultas={
    eliminar:['Eliminar pagos',u=>A.accion(u,'pagos','eliminar')],
    global:['Ver el Dashboard global',u=>A.tablero(u)==='global'],
    modificar:['Modificar créditos',u=>A.accion(u,'creditos','editar')],
    crear:['Crear solicitudes',u=>A.accion(u,'creditos','crear')],
    pagar:['Registrar pagos',u=>A.accion(u,'pagos','crear')],
    contratos:['Consultar contratos',u=>A.ver(u,'contratos')],
    ganancias:['Ver Finanzas',u=>A.ver(u,'reportes')],
    ...Object.fromEntries(Object.entries(A.extras).map(([k,t])=>[k,[t,u=>A.especial(u,k)]])),
    usuarios:['Administrar accesos',u=>A.admin(u)]
  };
  const bloqueado=u=>u.suspendido||u.eliminado||u.rol==='Aliado'||!u.rol||control?.sinCuenta?.includes(u.uid)||control?.inhabilitadas?.includes(u.uid);
  const opcionesRoles=()=>[...new Set([...Object.keys(ROLES_INFO),...personas.map(u=>u.rol).filter(Boolean)])].filter(x=>x!=='admin');
  let tabla=false,perm='',original='',inicial=null,aviso='',detalle='',devolver=null;
  function base(){
    return '<div class="au-heading"><div class="au-top"><h1>Equipo y accesos</h1>'+boton('＋ Nuevo usuario','invite','primary')+'</div>'+
      '<nav aria-label="Equipo" class="au-tabs">'+['Usuarios','Perfiles','Auditoría'].map((t,i)=>boton(icon(['users','cumplimiento','centro'][i])+t+(i===0?' <em>'+personas.length+'</em>':''),'tab',tab===t?'on':'',t,'aria-pressed="'+(tab===t)+'"')).join('')+'</nav></div>';
  }
  function filtrados(){
    const q=norm(texto).trim();
    return personas.filter(u=>{
      if(filtro==='Activos'&&estado(u)!=='Activo'||filtro==='Suspendidos'&&!u.suspendido||filtro==='Por revisar'&&!desorden(u).length)return false;
      if(fRol&&(u.rol==='admin'?'Administrador':u.rol)!==fRol)return false;
      const global=!A.asignadas(u).length&&!A.sede(u)&&u.rol!=='Aliado';
      if(fSede&&(fSede==='*'?!global:!global&&!A.asignadas(u).includes(fSede)))return false;
      if(perm&&(bloqueado(u)||!consultas[perm][1](u)))return false;
      return !q||norm([u.nombre,u.email,u.cargo,rol(u),u.rol,...A.asignadas(u).map(sedeNombre)].join(' ')).includes(q);
    });
  }
  const lapiz=glyph('<path d="M15 5l4 4M4 20l4-1L21 6l-3-3L5 16z"/>');
  function compacto(u){
    const lectura=soloLectura(u),d=A.tablero(u),accion=lectura?'Ver ficha':'Editar acceso';
    const sedes=alcance(u),titulo=[nombre(u),u.email,estado(u),rol(u),sedes,'Dashboard '+A.tableros[d]].filter(Boolean).join(' · ');
    const meta=rol(u)+' · '+sedes;
    return '<div class="au-user au-tile'+(u.suspendido||u.eliminado?' au-inactive':'')+'">'+
      boton(avatar(u)+'<span class="au-texto"><strong>'+E(nombre(u))+'</strong><small>'+E(meta)+'</small></span>'+
        (d==='ninguno'?'':'<span class="au-dash-icon" title="Dashboard · '+E(A.tableros[d])+'">'+icon('dash')+'</span>'),
        'select','au-person',u.uid,'title="'+E(titulo)+'" aria-label="'+E(titulo)+'"')+
      boton(lectura?ojo:lapiz,lectura?'select':'edit','au-pencil',u.uid,'aria-label="'+E(accion+' de '+nombre(u))+'" title="'+accion+'"')+'</div>';
  }
  function filas(){
    const datos=filtrados();
    if(!datos.length)return '<div class="au-pad au-card">Sin resultados. '+boton('Quitar filtros','clear','link')+'</div>';
    if(!tabla)return '<div class="au-book">'+datos.map(compacto).join('')+'</div>';
    return '<div class="au-cols au-hd"><span>Usuario</span><span>Perfil</span><span>Sedes</span><span>Dashboard</span><span>Estado</span><span></span></div>'+
      datos.map(u=>{
        const d=A.tablero(u);
        return '<div class="au-cols au-user'+(edit?.uid===u.uid?' picked':'')+'">'+
          boton(avatar(u)+'<span>'+E(nombre(u))+'</span>','select','au-person',u.uid,'title="'+E(u.email||nombre(u))+'"')+
          '<span>'+E(rol(u))+'</span><span>'+E(alcance(u))+'</span><span class="au-db">'+(d==='ninguno'?candado:icon('dash'))+E(({sedes:'Sus sedes',propio:'Sus ventas'})[d]||A.tableros[d])+'</span>'+badge(u)+
          boton(soloLectura(u)?'Ver ficha ›':'Editar acceso ›',soloLectura(u)?'select':'edit','link',u.uid)+'</div>';
      }).join('')+'<div class="au-row au-pad"><small>'+datos.length+' usuarios</small></div>';
  }
  function lista(){
    const util='<select id="au-extra" aria-label="¿Quién puede…?" class="'+(perm?'on':'')+'">'+opcion('','¿Quién puede…?',perm)+Object.entries(consultas).map(([k,[t]])=>opcion(k,t,perm)).join('')+'</select>';
    return '<div class="au-directory'+(tabla?' au-table':'')+'"><div class="au-filtros"><div>'+lupa+'<input type="search" aria-label="Buscar usuarios" id="au-text" placeholder="Buscar por nombre o correo" value="'+E(texto)+'"></div>'+
      '<select aria-label="Perfil" id="au-frol">'+opcion('','Todos los perfiles',fRol)+opcionesRoles().map(k=>opcion(k,rol({rol:k}),fRol)).join('')+'</select>'+
      '<select aria-label="Sede" id="au-fsede">'+opcion('','Todas las sedes',fSede)+opcion('*','Acceso global',fSede)+todas().map(x=>opcion(x.id,x.nombre,fSede)).join('')+'</select>'+
      '<select aria-label="Estado" id="au-estado">'+['Todos','Activos','Suspendidos','Por revisar','Invitados'].map(t=>opcion(t,t==='Todos'?'Estado':t==='Invitados'?'Invitados ('+(invitaciones.size||0)+')':t,filtro)).join('')+'</select>'+util+'</div>'+
      (perm?'<small class="au-caption">Cuentas activas con este permiso según su configuración. Se conservan los límites de cada operación y sede. '+boton('Quitar ×','perm','link','')+'</small>':'')+
      (filtro==='Invitados'?'<div class="au-card" id="invites-list"></div>':'<div id="au-rows" class="'+(tabla?'au-card':'')+'">'+filas()+'</div>')+'</div>'+
      '<div class="au-row au-tools"><div class="au-flex">'+(filtro==='Invitados'?'':boton(tabla?'Vista compacta':'Ver tabla','layout','link'))+boton('Actualizar','refresh','link')+'</div>'+
      (!tabla&&filtro!=='Invitados'?'<small class="au-legend"><i></i>Activo <i></i>Inactivo '+icon('dash')+'Con Dashboard</small>':'')+boton('Opciones avanzadas','legacy','link')+'</div>';
  }
  function resumen(u){
    const permite=[],limites=[];
    for(const [m,k,txt] of [['clientes','ver','Consultar clientes'],['creditos','crear','Crear solicitudes'],['creditos','editar',A.sede(u)?'Editar solicitudes pendientes':'Editar créditos'],['pagos','crear','Registrar pagos'],['pagos','eliminar','Eliminar pagos']]){
      (A.accion(u,m,k)?permite:limites).push(txt);
    }
    for(const k of Object.keys(A.extras))(A.especial(u,k)?permite:limites).push(A.extras[k]);
    return '<div class="au-row">Perfil <b>'+E(rol(u))+'</b></div><div class="au-row">Sedes asignadas '+boton(E(alcance(u))+' ›','assigned','link',u.uid)+'</div>'+
      '<div class="au-note">'+icon('dash')+' Dashboard <b>'+E(A.tablero(u)==='sedes'?'Solo sus '+A.asignadas(u).length+' sedes':A.tableros[A.tablero(u)])+'</b></div>'+
      (u.suspendido||u.eliminado?'<p>Cuenta inactiva. Se muestra la configuración guardada.</p>':'')+
      '<h3><span class="au-check">✓</span> Puede hacer</h3><p>'+E(permite.join(' · ')||'Sin acciones comerciales')+'</p>'+
      (limites.length?'<h3>Restringido</h3><p>'+E(limites.join(' · '))+'</p>':'')+
      (A.sede(u)?'<p>La consulta por cédula exacta conserva su acceso especial.</p>':'');
  }
  function ficha(u){
    if(!u)return '<div class="au-card au-pad">Selecciona un usuario</div>';
    return '<aside class="au-card au-pad"><div class="au-person">'+avatar(u)+'<div><h2>'+E(nombre(u))+'</h2>'+badge(u)+'</div></div>'+
      '<div class="au-flex au-mainops">'+boton('Ver como '+E(nombre(u).split(' ')[0]),'preview','primary',u.uid)+
      (soloLectura(u)?'':boton('Editar acceso','edit','',u.uid))+'</div>'+resumen(u)+
      '<div class="au-foot">'+boton('Ver historial','history','link',u.uid)+boton('Copiar configuración','copy','link',u.uid)+boton('Ficha y acciones','panel','link',u.uid)+'</div></aside>';
  }
  function seguridad(){
    return '<div class="au-card au-pad"><div class="au-row"><h2>Accesos por revisar</h2>'+boton('Actualizar revisión','refresh')+'</div><p>Estas señales requieren revisión. No suspenden cuentas ni cambian permisos.</p>'+
      pendientes().map(u=>'<div class="au-row">'+boton(E(nombre(u)),'select','link',u.uid)+'<span>'+E(desorden(u).join(' · '))+'</span></div>').join('')+
      '<h3>Cuentas con correo sin ficha de equipo</h3><p>El inicio normal del panel exige una ficha. Comprueba la identidad antes de invitar a alguien.</p>'+
      (error?'<p>'+E(error)+'</p>':(control?.sinFicha||[]).map(x=>'<div class="au-row">'+E(x.email)+'<small>'+(x.inhabilitada?'Inhabilitada':'Sin ficha')+'</small></div>').join('')||'Sin diferencias')+
      '<h3>Últimos cambios en Editar acceso</h3>'+
      (ultimos===null?'<p>No se pudo consultar la bitácora.</p>':ultimos.map(l=>{
        const u=find(l.target);
        return '<div class="au-row">'+(u?boton(E(nombre(u)),'history','link',u.uid):'Cuenta anterior')+'<span>'+E(l.userName)+' · '+E(new Date(l.timestamp).toLocaleString('es-VE'))+'</span></div>';
      }).join('')||'<p>Aún no hay cambios registrados desde este editor.</p>')+'</div>';
  }
  function agrupado(){
    return '<div class="au-card au-pad"><div class="au-row"><h2>Perfiles de trabajo</h2>'+boton('Configurar perfiles','roles')+'</div>'+
      '<p>Selecciona un perfil para consultar sus módulos y las personas asignadas. Los permisos individuales se revisan en Editar acceso.</p>'+
      Object.keys(ROLES_INFO).map(k=>{
        const gente=personas.filter(u=>u.rol===k||k==='Administrador'&&u.rol==='admin');
        const base={rol:k,permisos:ROL_PERMISOS[k]||[]};
        const modulos=['dash',...principales,...otros(),'aprobaciones','recursos'].filter(m=>A.ver(base,m)).map(etiqueta);
        return '<details class="au-group"><summary>'+E(rol(base))+' <em>'+gente.length+'</em></summary><p>'+E(ROLES_INFO[k].desc)+'</p>'+
          (modulos.length?'<p><b>Módulos</b> · '+E(modulos.join(', '))+'</p>':'')+
          gente.map(u=>boton(E(nombre(u)),'select','link',u.uid)).join('')+'</details>';
      }).join('')+'</div>';
  }
  function iniciar(u){
    if(!u||soloLectura(u))return;
    original=comparar(u);aviso=detalle='';devolver=document.activeElement;
    edit=JSON.parse(JSON.stringify(u));
    if(edit.rol==='admin')edit.rol='Administrador';
    edit.permisos=A.permisos(u).slice();
    edit.concesionarios=A.asignadas(u).slice();
    edit.accesoPanel={version:1,dashboard:A.tablero(u),acciones:{},especiales:{},...edit.accesoPanel};
    all=!edit.concesionarios.length&&!A.sede(u);
    edit.accesoPanel.operaciones=A.operaciones(u);
    inicial=JSON.parse(JSON.stringify(borrador()));
    sub='';
    pintar();
  }
  const marcada=v=>v?' checked':'';
  const off=v=>v?' disabled':'';
  const check=(key,txt,valor,bloq=false)=>'<label><input type="checkbox" data-key="'+E(key)+'" aria-label="'+E(txt)+'"'+marcada(valor)+off(bloq)+'>'+E(txt)+'</label>';
  const tipoSede=u=>!A.asignadas(u).length&&!A.sede(u)&&u.rol!=='Aliado';
  function panelSedes(u,global,lectura){
    const lista=todas(),ids=A.asignadas(u);
    for(const id of ids)if(!lista.some(x=>x.id===id))lista.push({id,nombre:'Sede no disponible · '+id});
    const n=global?lista.length:lista.filter(s=>ids.includes(s.id)).length;
    const nota=global?'Incluye automáticamente las sedes futuras.':!n?'Sin sedes. Elige al menos una para guardar.':n===lista.length?'Todas las actuales. Las nuevas se asignan a mano.':(lista.length-n)+' sin asignar. Las nuevas se asignan a mano.';
    const botones=lectura||A.admin(u)?'':global?
      boton('Elegir sedes','manual','link'):
      boton('Seleccionar todas','allSites','link','',off(!lista.length||n===lista.length))+boton('Quitar selección','noSites','link','',off(!ids.length));
    return '<section class="au-sedes"><div class="au-sedes-top">'+tituloCol('Sedes',n+' de '+lista.length)+botones+'</div>'+
      '<div class="au-pares">'+lista.map(s=>check('s:'+s.id,s.nombre,global||ids.includes(s.id),global)).join('')+'</div>'+
      '<small class="'+(!n?'au-warn':'')+'">'+nota+'</small></section>';
  }
  const tituloCol=(t,n='')=>'<h3>'+t+(n?'<em>'+n+'</em>':'')+'</h3>';
  function matriz(u){
    const admin=A.admin(u),externo=A.sede(u);
    const filas=principales.map(m=>{
      const nombre=etiqueta(m);
      return '<div class="au-grid"><span>'+E(nombre)+'</span>'+['ver','crear','editar','eliminar'].map(k=>{
        if(k!=='ver'&&m==='contratos')return '<span title="Se gestiona desde el crédito">—</span>';
        const fijo=admin||(m==='pagos'&&k==='editar')||(k==='eliminar'&&['motos','pagos'].includes(m)&&!A.permisos(u).includes('perm_delete'))||externo&&(k==='ver'?m!=='contratos':k==='eliminar'||m==='pagos')||k!=='ver'&&!A.ver(u,m);
        return '<input type="checkbox" aria-label="'+E(nombre+' · '+k)+'" data-key="'+k+':'+m+'"'+marcada(A.accion(u,m,k))+off(fijo)+'>';
      }).join('')+'</div>';
    }).join('');
    return '<section class="au-acciones">'+tituloCol('Permisos por módulo')+
      '<div class="au-grid au-hd"><span>Módulo</span><span>Ver</span><span>Crear</span><span>Editar</span><span>Eliminar</span></div>'+filas+
      tituloCol('Permisos especiales')+'<div class="au-pares">'+Object.entries(A.extras).map(([k,t])=>{
        const fijo=admin||k==='imprimir'&&!A.ver(u,'contratos')||k==='aprobar'&&(externo||!A.ver(u,'creditos')&&!qvTiene(u,'aprobaciones'))||k==='seriales'&&(!A.accion(u,'creditos','editar')||(!A.ver(u,'motos')&&u.rol!=='Empleado'))||k==='exportar'&&externo;
        return check('e:'+k,t,A.especial(u,k),fijo);
      }).join('')+
      check('ver:perm_delete','Eliminación general',admin||!externo&&A.permisos(u).includes('perm_delete'),admin||externo)+
      check('ver:perm_condiciones','Cambiar condiciones',admin||!externo&&A.permisos(u).includes('perm_condiciones'),admin||externo||!A.ver(u,'catalogo'))+'</div>'+
      '<small>'+(admin?'Administración tiene acceso completo.':externo?'Puede consultar por cédula exacta en otras sedes. Solo edita solicitudes pendientes.':!A.ver(u,'motos')&&u.rol==='Empleado'?'Seriales solo en créditos sin firmar de sus sedes.':'Solo Administración puede editar pagos. Para eliminar pagos o motos se requiere eliminación general.')+'</small></section>';
  }
  function modulos(u){
    const lista=[...otros(),'recursos'].sort((a,b)=>etiqueta(a).localeCompare(etiqueta(b),'es'));
    const activos=lista.filter(m=>A.ver(u,m)).length;
    return '<section class="au-modulos">'+tituloCol('Otros módulos',activos+' de '+lista.length)+
      '<div class="au-pares">'+lista.map(m=>check('ver:'+m,etiqueta(m),A.ver(u,m),A.admin(u)||A.sede(u)||m==='recursos')).join('')+'</div>'+
      '<small>'+(A.sede(u)?'El perfil de concesionario incluye Calculadora. Los demás módulos de esta lista y el Dashboard están bloqueados.':'La marca indica acceso. Algunos módulos no aparecen en el menú.')+'</small></section>';
  }
  function principal(u,lectura){
    const externo=A.sede(u),admin=A.admin(u),global=lectura?tipoSede(u):all;
    const op=!global&&!u.concesionarios.length&&u.accesoPanel.operaciones!=='propio'?'sedes':A.operaciones(u);
    const dash=Object.entries(A.tableros).filter(([k])=>k==='ninguno'||k==='propio'||(op!=='propio'&&(k==='global'?(global||admin):!global))).map(([k,n])=>opcion(k,n,A.tablero(u))).join('');
    const selector=(id,t,opts,fijo=false)=>'<label>'+t+'<select id="'+id+'" name="'+id+'"'+off(fijo)+'>'+opts+'</select></label>';
    return '<fieldset class="au-work"'+off(lectura||ocupado)+'><div class="au-controls">'+
      selector('au-profile','Perfil de trabajo',opcionesRoles().filter(r=>r!=='Aliado').map(r=>opcion(r,rol({rol:r}),u.rol)).join(''))+
      selector('au-mode','Asignación de sedes',opcion('lista','Selección manual',global?'':'lista')+(externo?'':opcion('todas','Todas las actuales y futuras',global?'todas':'')),externo||admin)+
      selector('au-op','Créditos y contratos',(admin?'':opcion('propio','Solo los propios',op))+opcion(global?'global':'sedes',global?'Toda la empresa':'Los de sus sedes',op),admin)+
      selector('au-dash','Dashboard',dash,externo||admin)+'</div>'+
      '<div class="au-sections">'+panelSedes(u,global,lectura)+matriz(u)+modulos(u)+'</div></fieldset>';
  }
  function perfilBase(){
    const r=edit.rol,base={rol:r,permisos:ROL_PERMISOS[r]||[]};
    const modulos=u=>[...new Set(['dash',...principales,...otros(),'aprobaciones','recursos'].filter(k=>A.ver(u,k)).map(etiqueta))];
    const asignados=modulos(edit),pred=modulos(base);
    const lista=a=>a.map(x=>'<li>'+E(x)+'</li>').join('');
    return '<h2>'+E(rol(edit))+'</h2><p>'+E(ROLES_INFO[r]?.desc||'')+'</p><h3>Módulos del perfil</h3><ul class="au-list">'+lista(pred)+'</ul>'+
      '<h3>Diferencias de esta cuenta</h3><ul>'+ (lista(asignados.filter(x=>!pred.includes(x)).map(x=>'Adicional · '+x))+lista(pred.filter(x=>!asignados.includes(x)).map(x=>'Sin acceso · '+x))||'<li>Mismos módulos que el perfil</li>')+'</ul>'+
      boton('Restablecer permisos del perfil','reset','link');
  }
  function editor(persona){
    const lectura=!!persona;
    const u=lectura?{...persona,rol:persona.rol==='admin'?'Administrador':persona.rol,concesionarios:A.asignadas(persona),accesoPanel:A.config(persona)||{}}:borrador();
    const cambios=lectura?[]:diferencias(u),cambio=cambios.length>0;
    const sinSedes=!lectura&&!all&&!u.concesionarios.length;
    const confirmar=sub==='confirmar';
    const nombreCorto=nombre(u).trim().split(/\s+/)[0];
    const estadoEdicion=lectura?'Solo lectura':ocupado?'Guardando…':sinSedes?'Selecciona al menos una sede para guardar.':
      confirmar?'Revisa los cambios antes de confirmar.':cambio?'Cambios sin guardar · '+cambios.length:'Marca o desmarca las casillas para modificar el acceso.';
    const botones=lectura?
      boton('Ver historial','history','link',u.uid)+boton('Copiar configuración','copy','link',u.uid)+boton('Ficha y acciones','panel','link',u.uid)+
      (soloLectura(u)?boton('Cerrar','cancel','primary'):boton('Editar acceso','edit','primary',u.uid)):
      confirmar?boton('Volver a editar','return','','',off(ocupado))+boton(ocupado?'Guardando…':'Confirmar y guardar','confirmSave','primary','',off(ocupado)):
      sub?boton('Volver al acceso','return','primary'):
      boton('Ver perfil base','preset','link')+boton('Cancelar','cancel')+boton(ocupado?'Guardando…':'Guardar cambios','save','primary','',off(ocupado||!cambio||sinSedes));
    return '<header>'+avatar(u)+'<div class="au-who"><small>'+(lectura?'Acceso actual':confirmar?'Confirmar cambios':sub?'Perfil base':'Editando accesos')+'</small><h2>'+E(nombre(u))+'</h2></div>'+badge(u)+
      boton(ojo+'Ver como '+E(nombreCorto),'preview','au-open',u.uid,off(ocupado||sinSedes||u.suspendido||u.eliminado))+
      boton('×','cancel','au-close','','aria-label="Cerrar"')+'</header>'+
      '<div class="au-body">'+(confirmar?revision(u,cambios):sub?perfilBase():principal(u,lectura))+'</div>'+
      (aviso?'<div class="au-error" role="alert">'+E(aviso)+'</div>':'')+
      '<footer><small role="status" class="'+(cambio?'au-warn':'')+'">'+((u.suspendido||u.eliminado?'Cuenta inactiva · ':'')+estadoEdicion)+'</small>'+botones+'</footer>';
  }
  function pintar(){
    if(!root()||!seguro())return;
    const viejo=$id('au-dialog'),scroll=viejo?.querySelector('.au-body')?.scrollTop||0;
    const antes=viejo?.dataset.state;
    const activo=document.activeElement;
    const foco=activo?.dataset.key||activo?.id||'';
    if(viejo?.open)viejo.close();
    root().innerHTML=base()+(tab==='Usuarios'?lista():tab==='Auditoría'?seguridad():agrupado());
    if($id('invites-list'))_usersRenderInvites(invitaciones);
    if(edit||detalle){
      const dialog=document.createElement('dialog');
      const fichaActual=detalle?find(detalle):null,aliado=fichaActual?.rol==='Aliado';
      dialog.className='au-drawer'+(aliado?'':' au-access')+(edit?' au-editando':'');
      dialog.id='au-dialog';
      dialog.dataset.state=detalle?'detalle':sub||'edit';
      dialog.setAttribute('aria-label',detalle?'Detalle de usuario':'Editar acceso');
      dialog.innerHTML=aliado?'<header><h2>Detalle del usuario</h2>'+boton('×','cancel','au-close','','aria-label="Cerrar"')+'</header><div class="au-body">'+ficha(find(detalle))+(aviso?'<div class="au-error">'+E(aviso)+'</div>':'')+'</div>':editor(fichaActual);
      dialog.oncancel=ev=>{ev.preventDefault();if(ocupado)return;if(sub)sub='';else cancelar();pintar();};
      dialog.onclick=ev=>{if(ev.target!==dialog||ocupado)return;
        const r=dialog.getBoundingClientRect();
        if(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom){cancelar();pintar();}};
      root().appendChild(dialog);dialog.showModal();
      if(dialog.dataset.state===antes){
        if(foco)Array.from(dialog.querySelectorAll('input,select')).find(x=>(x.dataset.key||x.id)===foco)?.focus({preventScroll:true});
        dialog.querySelector('.au-body').scrollTop=scroll;
      }
    }else if(viejo && devolver){
      Array.from(root().querySelectorAll('[data-au]')).find(x=>x.dataset.au===devolver.dataset.au&&x.dataset.val===devolver.dataset.val)?.focus({preventScroll:true});
      devolver=null;
    }
  }
  function cancelar(){edit=inicial=null;sub=detalle=aviso='';}
  function fallo(msg){aviso=msg;pintar();}
  function marcar(m,on){
    const p=new Set(edit.permisos);
    if((m==='redes'||m==='redescob')&&!p.has('redes')&&!p.has('redescob')){
      for(const red of ['redes','redescob'])if(A.ver(edit,red))p.add(red);
    }
    const ks=({pagos:['pagos','cobranza'],reportes:['reportes','conta'],contratos:A.sede(edit)?['contratos_sede']:['contratos']})[m]||[m];
    ks.forEach(k=>on?p.add(k):p.delete(k));
    if(!on&&m==='perm_delete')for(const mod of ['pagos','motos'])delete edit.accesoPanel.acciones[mod+'_eliminar'];
    if(!on&&m==='catalogo')p.delete('perm_condiciones');
    if(m==='motos'&&on)p.delete('perm_seriales_sede');
    if(!on&&m==='creditos'){p.delete('aprobaciones');p.delete('perm_seriales_sede');}
    edit.permisos=Array.from(p);
    if(m==='redes'||m==='redescob')edit.permisos=permisosConCanales(edit.permisos);
  }
  function reset(r){
    if(!confirm('¿Aplicar los permisos predeterminados de '+rol({rol:r})+'? Se reemplazarán las excepciones de este borrador.')){pintar();return;}
    sub='';edit.rol=r;
    edit.permisos=(ROL_PERMISOS[r]||[]).slice();
    if(A.sede(edit))all=false;
    if(A.admin(edit))all=true;
    edit.accesoPanel={version:1,operaciones:all?'global':'sedes',acciones:{},especiales:{},dashboard:edit.permisos.includes('dash')?(all?'global':'sedes'):'ninguno'};
    pintar();
  }
  function change(ev){
    if(!edit||ocupado||sub||ev.target.matches(':disabled'))return;
    const x=ev.target,p=edit.accesoPanel;aviso='';
    if(x.id==='au-profile')return reset(x.value);
    if(x.name==='au-mode'){
      if(all&&x.value==='lista'&&!edit.concesionarios.length)edit.concesionarios=todas().map(s=>s.id);
      all=x.value==='todas';
      if(p.operaciones!=='propio')p.operaciones=all?'global':'sedes';
      if(p.dashboard==='global'&&!all)p.dashboard='sedes';
      if(p.dashboard==='sedes'&&all){p.dashboard='ninguno';marcar('dash',false);}
    }else if(x.name==='au-op'){
      p.operaciones=x.value;
      if(p.operaciones==='propio'&&p.dashboard!=='ninguno')p.dashboard='propio';
    }else if(x.id==='au-dash'){
      p.dashboard=x.value;marcar('dash',x.value!=='ninguno');
    }else if(x.dataset.key){
      const [k,...rest]=x.dataset.key.split(':'),m=rest.join(':'),on=x.checked;
      if(k==='s')edit.concesionarios=on?[...new Set(edit.concesionarios.concat([m]))]:edit.concesionarios.filter(id=>id!==m);
      else if(k==='ver')marcar(m,on);
      else if(k==='e'){
        p.especiales[m]=on;
        if(m==='seriales')marcar('perm_seriales_sede',on&&!A.ver(edit,'motos'));
        if(m==='aprobar')marcar('aprobaciones',on);
      }else p.acciones[m+'_'+k]=on;
    }else return;
    // Al volver a la selección inicial respeta también los permisos heredados.
    if(!diferencias(borrador()).length){
      edit=JSON.parse(JSON.stringify(inicial));all=tipoSede(inicial);
    }
    pintar();
  }
  function input(ev){
    const x=ev.target;
    if(x.id==='au-text'){texto=x.value;if(filtro==='Invitados'){filtro='Todos';pintar();$id('au-text').focus();return;}if($id('au-rows'))$id('au-rows').innerHTML=filas();}
  }
  function borrador(){
    return {...edit,concesionarios:all?[]:edit.concesionarios.slice()};
  }
  function comparar(u){
    const a=u.accesoPanel||{};
    return JSON.stringify([u.rol||'',A.permisos(u).slice().sort(),A.asignadas(u).slice().sort(),a.version,a.dashboard,a.operaciones,
      Object.entries(a.acciones||{}).sort(),Object.entries(a.especiales||{}).sort(),!!u.suspendido,!!u.eliminado]);
  }
  // Compara lo que ve el administrador. La transacción usa comparar() para
  // detectar cambios concurrentes, incluidos los campos internos.
  function diferencias(u){
    const lista=[];
    const cambio=(campo,a,b)=>{if(a!==b)lista.push([campo,a,b]);};
    cambio('Perfil',rol(inicial),rol(u));
    cambio('Asignación de sedes',tipoSede(inicial)?'Actuales y futuras':'Manual',all?'Actuales y futuras':'Manual');
    const antes=A.asignadas(inicial),ahora=A.asignadas(u);
    for(const id of new Set([...antes,...ahora,...todas().map(s=>s.id)])){
      cambio(sedeNombre(id),tipoSede(inicial)||antes.includes(id),all||ahora.includes(id));
    }
    cambio('Créditos y contratos',A.alcances[A.operaciones(inicial)],A.alcances[A.operaciones(u)]);
    cambio('Dashboard',A.tableros[A.tablero(inicial)],A.tableros[A.tablero(u)]);
    for(const m of [...principales,...otros(),'recursos']){
      cambio(etiqueta(m),A.ver(inicial,m),A.ver(u,m));
      if(principales.includes(m)&&m!=='contratos'&&A.ver(inicial,m)&&A.ver(u,m))
        for(const k of ['crear','editar','eliminar'])cambio(etiqueta(m)+' · '+k,A.accion(inicial,m,k),A.accion(u,m,k));
    }
    for(const [k,n] of Object.entries(A.extras))cambio(n,A.especial(inicial,k),A.especial(u,k));
    for(const [k,n] of [['perm_delete','Eliminación general'],['perm_condiciones','Cambiar condiciones']])
      cambio(n,A.permisos(inicial).includes(k),A.permisos(u).includes(k));
    return lista;
  }
  function revision(u,cambios){
    const texto=v=>E(typeof v==='boolean'?(v?'Sí':'No'):v);
    return '<section class="au-card au-pad au-review"><h2>Revisar cambios</h2><p>'+E([rol(u),alcance(u),'Dashboard · '+A.tableros[A.tablero(u)]].join(' · '))+'</p>'+
      '<div class="au-diff"><b>Acceso</b><b>Antes</b><b>Ahora</b></div>'+
      cambios.map(([t,a,b])=>'<div class="au-diff"><span>'+E(t)+'</span><span>'+texto(a)+'</span><b>'+texto(b)+'</b></div>').join('')+
      (A.admin(u)||u.permisos.includes('users')?'<p>Incluye acceso al módulo Usuarios.</p>':'')+
      (u.permisos.includes('perm_delete')?'<p>Incluye eliminación general, sujeta a las excepciones marcadas.</p>':'')+
      (!A.admin(u)&&A.operaciones(u)!=='global'?'<p>El alcance limita créditos, contratos y sus pagos en el panel. Los demás módulos conservan sus propios permisos.</p>':'')+'</section>';
  }
  async function guardar(confirmado=false){
    if(ocupado||!edit||!seguro()||soloLectura(edit))return;
    const d=borrador(),ant=find(d.uid);
    if(!ant||!db||!seguro()){fallo('No se pudo comprobar la sesión. Vuelve a abrir Usuarios.');return;}
    if(sub!==(confirmado?'confirmar':'')||!diferencias(d).length)return;
    if(!all&&!d.concesionarios.length){fallo('Selecciona al menos una sede.');return;}
    if((A.sede(d)&&all)||d.concesionarios.length>30){fallo('Selecciona entre 1 y 30 sedes.');return;}
    if(d.concesionarios.some(id=>!todas().some(x=>x.id===id))){fallo('Revisa las sedes que ya no están disponibles.');return;}
    if(d.permisos.includes('perm_seriales_sede')&&!A.ver(d,'motos')&&!d.concesionarios.length){fallo('Para corregir seriales sin acceso a Motocicletas debes elegir las sedes.');return;}
    if(d.rol!=='Empleado')d.permisos=d.permisos.filter(k=>k!=='perm_seriales_sede');
    d.accesoPanel.operaciones=A.operaciones(d);
    d.accesoPanel.dashboard=A.tablero(d);
    const delta={rol:d.rol,permisos:d.permisos,concesionarios:d.concesionarios,accesoPanel:d.accesoPanel};
    if(!confirmado){sub='confirmar';aviso='';pintar();return;}
    aviso='';
    ocupado=true;pintar();
    try{
      const sesion=owner,ref=db.collection('usuarios').doc(d.uid),log=db.collection('logs').doc();
      await db.runTransaction(async tx=>{
        const snap=await tx.get(ref);
        if(!seguro()||sesion!==owner||!snap.exists||comparar(snap.data())!==original)throw Error('cambio');
        tx.update(ref,delta);
        const antes={rol:ant.rol||'',permisos:A.permisos(ant),concesionarios:A.asignadas(ant),accesoPanel:ant.accesoPanel||null};
        tx.set(log,{id:log.id,timestamp:(relojPagasi.ahora()||{}).iso||new Date().toISOString(),uid:sesion,userName:nombre(S.currentUser),
          action:'acceso_actualizado',modulo:'users',target:d.uid,detalle:{antes,ahora:delta}});
      });
      if(!seguro()||owner!==sesion)return;
      Object.assign(ant,delta);seleccion=d.uid;cancelar();
      toast('Acceso actualizado y registrado en el historial.','success');
    }catch(e){
      aviso=e.message==='cambio'?'La ficha cambió en otra sesión. Cancela y actualiza antes de editar.':
        e.code==='permission-denied'?'Firebase rechazó el cambio. Revisa que tu cuenta siga siendo administradora.':
        'No se confirmó el cambio. Revisa la conexión y vuelve a intentar.';
    }
    finally{ocupado=false;pintar();}
  }
  function modal(titulo,u,html){
    setMicon('detalle');$id('mtt').textContent=titulo;$id('msb').textContent=nombre(u);
    $id('modal-box').className='modal modal-lg';$id('mbd').innerHTML='<div class="au">'+html+'</div>';
    $id('mft').innerHTML='<button class="btn btn-g" onclick="closeM()">Cerrar</button>';
    $id('ov').style.display='flex';
  }
  async function historial(u){
    try{
      const snap=await db.collection('logs').where('target','==',u.uid).get();
      if(!seguro()||!root())return;
      const datos=snap.docs.map(x=>x.data()).sort((a,b)=>String(b.timestamp).localeCompare(String(a.timestamp))).slice(0,80);
      modal('Historial de la cuenta',u,datos.map(l=>{
        const d=l.detalle||{};
        const cambios=l.action==='acceso_actualizado'&&d.ahora&&d.antes?'<details><summary>Ver cambios</summary>'+[d.antes,d.ahora].map((x,i)=>'<p><b>'+(i?'Después':'Antes')+'</b> · '+E(rol(x))+' · Operaciones '+E(A.alcances[A.operaciones(x)])+' · Dashboard '+E(A.tableros[A.tablero(x)])+'</p><p>'+E(A.asignadas(x).map(sedeNombre).join(', ')||alcance(x))+'</p><p>'+E(A.permisos(x).map(etiqueta).join(', '))+'</p><p>'+E(Object.entries({...x.accesoPanel?.acciones,...x.accesoPanel?.especiales}).map(([k,v])=>k+' '+(v?'sí':'no')).join(', '))+'</p>').join('')+'</details>':'';
        return '<div class="au-row"><div><b>'+E(String(l.action).replace(/_/g,' '))+'</b><small>'+E(l.userName)+'</small>'+cambios+'</div>'+E(new Date(l.timestamp).toLocaleString('es-VE'))+'</div>';
      }).join('')||'Sin actividad registrada.');
    }catch(e){toast('No se pudo leer el historial.','error');}
  }
  function regresar(){legado=false;cancelar();nav('users');}
  function click(ev){
    const b=ev.target.closest('[data-au]');
    if(!b||!seguro()||ocupado)return;
    const k=b.dataset.au,v=b.dataset.val,u=find(v);
    if(k==='preset'){sub=k;aviso='';pintar();return;}
    if(k==='return'){sub=aviso='';pintar();return;}
    if(k==='layout'){tabla=!tabla;pintar();return;}
    if(k==='perm'){perm=perm===v?'':v;if(filtro==='Invitados')filtro='Todos';pintar();return;}
    if(k==='clear'){perm=texto=fRol=fSede='';filtro='Todos';pintar();return;}
    if(k==='panel'||k==='history'||k==='assigned'||k==='copy'){cancelar();pintar();}
    if(k==='refresh'){cargar();return;}
    if(k==='invite'){openInviteUser();return;}
    if(k==='panel'){openUserPanel(v);return;}
    if(k==='legacy'||k==='roles'){legado=true;S.usersTab=k==='roles'?'roles':'usuarios';nav('users');return;}
    if(k==='history'){historial(u);return;}
    if(k==='assigned'){modal('Sedes asignadas',u,(A.asignadas(u).length?A.asignadas(u).map(sedeNombre):A.sede(u)||u.rol==='Aliado'?[]:todas().map(s=>s.nombre)).sort().map(s=>'<div class="au-row">'+E(s)+'</div>').join('')||'Sin sedes');return;}
    if(k==='copy'){
      if(A.admin(u)||u.rol==='Aliado'){toast('Los perfiles de administración y aliados se gestionan individualmente.','info');return;}
      modal('Copiar permisos y perfil',u,'<p>Selecciona la persona que recibirá la configuración. Se conservan sus sedes. Podrás revisar antes de guardar.</p><select id="au-destino">'+opcion('','Elegir usuario','')+personas.filter(x=>!soloLectura(x)&&!A.admin(x)&&x.uid!==u.uid&&A.sede(x)===A.sede(u)).map(x=>opcion(x.uid,nombre(x),'')).join('')+'</select>');
      const copia=document.createElement('button');copia.className='btn btn-p';copia.textContent='Revisar copia';
      copia.onclick=()=>{
        const x=find($id('au-destino').value);if(!x)return;
        closeM();iniciar(x);edit.rol=u.rol;edit.permisos=A.permisos(u).slice();
        edit.accesoPanel=JSON.parse(JSON.stringify(A.config(u)||{version:1,acciones:{},especiales:{},dashboard:A.tablero(u)}));
        if(edit.accesoPanel.operaciones!=='propio')edit.accesoPanel.operaciones=all?'global':'sedes';
        if(edit.accesoPanel.dashboard==='sedes'&&all){edit.accesoPanel.dashboard='ninguno';marcar('dash',false);}
        if(['sedes','global'].includes(edit.accesoPanel.dashboard))edit.accesoPanel.dashboard=all?'global':'sedes';
        pintar();
      };
      $id('mft').appendChild(copia);return;
    }
    if(k==='edit'){iniciar(u);return;}
    if(k==='reset'){reset(edit.rol);return;}
    if(k==='save'||k==='confirmSave'){guardar(k==='confirmSave');return;}
    if(['allSites','noSites','manual'].includes(k)){
      if(!edit||sub||A.admin(edit)||soloLectura(edit))return;
      const ids=todas().map(s=>s.id);
      if(k==='allSites'&&ids.length>30){fallo('La selección manual admite hasta 30 sedes.');return;}
      if(k==='manual'){
        if(!all)return;
        all=false;
        if(edit.accesoPanel.operaciones!=='propio')edit.accesoPanel.operaciones='sedes';
        if(edit.accesoPanel.dashboard==='global')edit.accesoPanel.dashboard='sedes';
      }
      edit.concesionarios=k==='noSites'?[]:ids;
      aviso='';pintar();return;
    }
    if(k==='cancel')cancelar();
    if(k==='preview'&&edit&&!all&&!edit.concesionarios.length){fallo('Elige al menos una sede para ver la simulación.');return;}
    if(k==='preview'){
      const d=edit?borrador():u;
      if(!d||!find(d.uid))return;
      if(control?.sinCuenta?.includes(d.uid)||control?.inhabilitadas?.includes(d.uid)){fallo('Esta cuenta no tiene acceso activo.');return;}
      const pendiente=edit&&diferencias(d).length>0;
      VistaEquipo.abrir(pendiente?d:find(d.uid),personas,pendiente,fallo);return;
    }
    if(k==='select'){aviso='';detalle=v;devolver=b;}
    if(k==='tab'){tab=v;if(tab==='Auditoría'){contrastar();return;}}
    pintar();
  }
  function cambio(ev){
    const x=ev.target;
    if(['au-frol','au-fsede','au-estado','au-extra'].includes(x.id)){
      if(filtro==='Invitados'&&x.id!=='au-estado')filtro='Todos';
      if(x.id==='au-frol')fRol=x.value;
      if(x.id==='au-fsede')fSede=x.value;
      if(x.id==='au-estado')filtro=x.value;
      if(x.id==='au-extra')perm=x.value;
      if(filtro==='Invitados'){
        perm=texto=fRol=fSede='';
        if(x.id!=='au-estado')filtro='Todos';
      }
      pintar();return;
    }
    change(ev);
  }
  return {inicio,click,change:cambio,input,regresar,cargar,clasico:()=>legado,activo:()=>!!root()&&seguro()};
})();
