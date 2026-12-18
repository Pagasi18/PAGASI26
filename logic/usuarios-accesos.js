// Administración de usuarios. El borrador nunca sustituye la sesión del administrador.
var Usuarios26=(()=>{
  'use strict';
  const A=Acceso26, E=pgEsc, norm=x=>_qvNorm(x), nombre=u=>_qvNombre(u), $id=id=>document.getElementById(id);
  const clasico={Vendedor:'Ventas','Vendedor Concesionario':'Concesionario',Empleado:'Empleado',Gerente:'Gerencia',Cobrador:'Cobranza',Contador:'Contabilidad',Administrador:'Administrador',admin:'Administrador',Aliado:'Aliado'};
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
  function zona(x){
    const ciudad=norm(x.ciudad).trim();
    return x.estado_ubi||x.region||({valera:'Trujillo',merida:'Mérida',tachira:'Táchira','pto la cruz':'Anzoátegui',caracas:'Caracas','el hatillo':'Miranda','santa monica':'Caracas'})[ciudad]||x.ciudad||'Sin ubicación';
  }
  const alcance=u=>A.asignadas(u).length===1?sedeNombre(u.concesionarios[0]):A.asignadas(u).length?u.concesionarios.length+' sedes':A.sede(u)||u.rol==='Aliado'?'Sin asignar':'Todas las sedes';
  let personas=[],invitaciones=[],tab='Usuarios',filtro='Todos',texto='',fRol='',fSede='',seleccion='',edit=null,prev=null,sub='',solo=false,mas=false,query='',openFilters=false,all=false,ocupado=false,legado=false,control=null,error='',gen=0,owner='',previewMod='',grupos=new Set();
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
  const alerta=()=>pendientes().length+(control?.sinFicha?.length||0);
  function inicio(){
    if(!isAdminUser()||legado)return '';
    const uid=S.currentUser.uid;
    if(owner!==uid){owner=uid;personas=[];seleccion='';edit=prev=control=null;invitaciones=[];tab='Usuarios';filtro='Todos';texto=fRol=fSede='';}
    setTimeout(()=>{if(!root()||!seguro())return; if(edit||prev){pintar();return;} cargar();},0);
    return '<div id="au-root" class="au" onclick="Usuarios26.click(event)" onchange="Usuarios26.change(event)" oninput="Usuarios26.input(event)"><div class="au-card au-pad">Cargando equipo…</div></div>';
  }
  async function cargar(){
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
      if(tab==='Seguridad')contrastar();
    }catch(e){if(root()&&turno===gen)root().innerHTML='<div class="au-pad">No se pudo cargar el equipo. '+boton('Reintentar','refresh')+'</div>';}
  }
  async function contrastar(){
    const turno=gen;
    error='Revisando cuentas…';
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
    if(tab==='Seguridad'&&turno===gen)pintar();
  }
  function base(){
    return '<div class="au-top"><h1>Usuarios y accesos</h1><div class="au-flex">'+boton('Opciones','legacy')+boton('＋ Nuevo usuario','invite','primary')+'</div></div>'+
      '<nav class="au-tabs">'+['Usuarios','Perfiles','Sedes','Seguridad'].map((t,i)=>boton(icon(['users','centro','concesionarios','cumplimiento'][i])+t+(i===3&&alerta()?' <em>'+alerta()+'</em>':''),'tab',tab===t?'on':'',t)).join('')+'</nav>';
  }
  function filtrados(){
    return personas.filter(u=>{
      if(filtro==='Activos'&&estado(u)!=='Activo'||filtro==='Suspendidos'&&!u.suspendido||filtro==='Por revisar'&&!desorden(u).length)return false;
      if(fRol&&u.rol!==fRol||fSede&&!A.asignadas(u).includes(fSede)&&!(fSede==='*'&&!A.asignadas(u).length&&!A.sede(u)))return false;
      return norm([u.nombre,u.email,u.cargo,rol(u),u.rol,...A.asignadas(u).map(sedeNombre)].join(' ')).includes(norm(texto).trim());
    });
  }
  function filas(){
    const datos=filtrados();
    if(!datos.some(u=>u.uid===seleccion)) seleccion=datos[0]?.uid||'';
    return '<div class="au-cols au-hd"><span>Usuario</span><span>Perfil</span><span>Sedes</span><span>Estado</span></div><div class="au-scroll">'+datos.map(u=>boton(
      '<span class="au-person">'+avatar(u)+'<span>'+E(nombre(u))+'<small>'+E(u.email)+'</small></span></span><span>'+E(rol(u))+'</span><span>'+E(alcance(u))+'</span>'+badge(u),
      'select','au-cols au-user '+(seleccion===u.uid?'picked':''),u.uid)).join('')+(datos.length?'':'<p class="au-pad">Sin resultados</p>')+'</div><div class="au-row au-pad">'+datos.length+' de '+personas.length+' usuarios'+boton('Actualizar','refresh','link')+'</div>';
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
  function lista(){
    const filtros=['Todos','Activos','Invitados','Suspendidos','Por revisar'];
    return '<div class="au-split"><div class="au-card"><div class="au-pad"><div class="au-flex"><input type="search" aria-label="Buscar usuarios" id="au-text" placeholder="Buscar por nombre, correo o sede" value="'+E(texto)+'">'+boton('Filtros'+(fRol||fSede?' •':''),'filters')+'</div>'+
      (openFilters?'<div class="au-flex au-gap"><select aria-label="Perfil" id="au-frol">'+opcion('','Todos los perfiles',fRol)+Object.keys(ROLES_INFO).map(k=>opcion(k,rol({rol:k}),fRol)).join('')+'</select><select aria-label="Sede" id="au-fsede">'+opcion('','Todas las asignaciones',fSede)+opcion('*','Acceso global',fSede)+todas().map(x=>opcion(x.id,x.nombre,fSede)).join('')+'</select></div>':'')+
      '<div class="au-chips">'+filtros.map(t=>boton(t+(t==='Invitados'?' ('+(invitaciones.size||0)+')':''),'filter',filtro===t?'on':'',t)).join('')+'</div></div>'+
      (filtro==='Invitados'?'<div id="invites-list"></div>':'<div id="au-rows">'+filas()+'</div>')+'</div><div id="au-detail">'+(filtro==='Invitados'?'':ficha(find(seleccion)))+'</div></div>';
  }
  function seguridad(){
    return '<div class="au-card au-pad"><div class="au-row"><h2>Accesos por revisar</h2>'+boton('Actualizar revisión','refresh')+'</div><p>Estas señales requieren revisión. No suspenden cuentas ni cambian permisos.</p>'+
      pendientes().map(u=>'<div class="au-row">'+boton(E(nombre(u)),'select','link',u.uid)+'<span>'+E(desorden(u).join(' · '))+'</span></div>').join('')+
      '<h3>Cuentas con correo sin ficha de equipo</h3><p>El inicio normal del panel exige una ficha. Comprueba la identidad antes de invitar a alguien.</p>'+
      (error?'<p>'+E(error)+'</p>':(control?.sinFicha||[]).map(x=>'<div class="au-row">'+E(x.email)+'<small>'+(x.inhabilitada?'Inhabilitada':'Sin ficha')+'</small></div>').join('')||'Sin diferencias')+'</div>';
  }
  function agrupado(){
    const perfiles=tab==='Perfiles';
    const grupos=perfiles?Object.keys(ROLES_INFO).map(k=>[rol({rol:k}),personas.filter(u=>u.rol===k),ROLES_INFO[k].desc]):todas().map(x=>[x.nombre,personas.filter(u=>A.asignadas(u).includes(x.id)),zona(x)]);
    if(!perfiles)grupos.unshift(['Todas las sedes',personas.filter(u=>!A.asignadas(u).length&&!A.sede(u)&&u.rol!=='Aliado'),'Acceso sin asignación específica']);
    return '<div class="au-card au-pad"><div class="au-row"><h2>'+tab+'</h2>'+boton(perfiles?'Configurar perfiles':'Administrar sedes',perfiles?'roles':'branches')+'</div>'+
      grupos.map(([txt,gente,info])=>'<details class="au-group"><summary>'+E(txt)+' <em>'+gente.length+'</em></summary><p>'+E(info)+'</p>'+gente.map(u=>boton(E(nombre(u)),'select','link',u.uid)).join('')+'</details>').join('')+'</div>';
  }
  function iniciar(u){
    if(!u||soloLectura(u))return;
    edit=JSON.parse(JSON.stringify(u));
    if(edit.rol==='admin')edit.rol='Administrador';
    edit.permisos=A.permisos(u).slice();
    edit.concesionarios=A.asignadas(u).slice();
    edit.accesoPanel={version:1,dashboard:A.tablero(u),acciones:{},especiales:{},...edit.accesoPanel};
    all=!edit.concesionarios.length&&!A.sede(u);
    sub='';prev=null;mas=solo=false;query='';grupos.clear();
    const zonas=[...new Set(todas().filter(s=>edit.concesionarios.includes(s.id)).map(zona))];
    zonas.slice(0,2).forEach(x=>grupos.add(x));
    pintar();
  }
  const marcada=v=>v?' checked':'';
  const off=v=>v?' disabled':'';
  const check=(key,txt,valor,bloq=false)=>'<label><input type="checkbox" data-key="'+E(key)+'" aria-label="'+E(txt)+'"'+marcada(valor)+off(bloq)+'>'+E(txt)+'</label>';
  function gruposSede(){
    const lista=todas(), gruposMapa=new Map();
    for(const id of edit.concesionarios)if(!lista.some(x=>x.id===id))lista.push({id,nombre:'Sede no disponible · '+id,ciudad:'Revisar'});
    for(const s of lista){
      if(solo&&!edit.concesionarios.includes(s.id)||!norm([s.nombre,s.ciudad,zona(s)].join(' ')).includes(norm(query)))continue;
      if(!gruposMapa.has(zona(s)))gruposMapa.set(zona(s),[]);
      gruposMapa.get(zona(s)).push(s);
    }
    return [...gruposMapa].sort(([a],[b])=>a.localeCompare(b,'es')).map(([z,sedes])=>{
      const n=sedes.filter(x=>edit.concesionarios.includes(x.id)).length;
      const abierto=query||solo||grupos.has(z);
      return '<section class="au-group">'+boton('<b>'+(abierto?'⌄':'›')+' &nbsp;'+E(z)+'</b><small>'+n+' de '+sedes.length+'</small>','group','au-branch',z)+
        (abierto?'<div class="au-branches">'+sedes.map(x=>check('s:'+x.id,x.nombre,edit.concesionarios.includes(x.id),false)).join('')+'</div>':'')+'</section>';
    }).join('')||'<p>No hay sedes para este filtro.</p>';
  }
  function panelSedes(){
    if(A.admin(edit))return '<section class="au-card au-pad"><h2>Acceso de administrador</h2><p>Este perfil tiene acceso a todas las sedes. Elige otro perfil para limitarlo.</p></section>';
    return '<section class="au-card au-pad"><div class="au-row"><h2>'+icon('concesionarios')+' Sedes asignadas <em>'+(all?'Todas':edit.concesionarios.length)+'</em></h2>'+
      (all?'':boton(solo?'Ver todas':'Ver seleccionadas','selected','link'))+'</div><div class="au-flex au-modes"><label><input type="radio" name="au-mode" value="lista"'+marcada(!all)+'>Elegir sedes</label>'+
      (!A.sede(edit)?'<label><input type="radio" name="au-mode" value="todas"'+marcada(all)+'>Todas las sedes</label>':'')+'</div>'+
      (all?'<div class="au-note">Incluye las sedes actuales y las que se creen en el futuro.</div>':'<input type="search" id="au-query" aria-label="Buscar sede" placeholder="Buscar sede o estado" value="'+E(query)+'"><div class="au-zones" id="au-zones">'+gruposSede()+'</div>')+'</section>';
  }
  function matriz(){
    const admin=A.admin(edit),externo=A.sede(edit);
    const filas=principales.concat(mas?otros():[]).map(m=>{
      const nombre=etiqueta(m);
      return '<div class="au-grid"><span>'+E(nombre)+'</span>'+['ver','crear','editar','eliminar'].map(k=>{
        if(k!=='ver'&&(m==='contratos'||!principales.includes(m)))return '<span title="Esta acción se gestiona desde su proceso de origen">—</span>';
        const fijo=admin||(m==='pagos'&&k==='editar')||(k==='eliminar'&&['motos','pagos'].includes(m)&&!A.permisos(edit).includes('perm_delete'))||externo&&(k==='ver'?m!=='contratos':k==='eliminar'||m==='pagos')||k!=='ver'&&!A.ver(edit,m);
        return '<input type="checkbox" aria-label="'+E(nombre+' · '+k)+'" data-key="'+k+':'+m+'"'+marcada(A.accion(edit,m,k))+off(fijo)+'>';
      }).join('')+'</div>';
    }).join('');
    return '<section class="au-card au-pad"><div class="au-row"><h2>'+icon('cumplimiento')+' Permisos</h2>'+boton('Restablecer perfil','reset','link')+'</div>'+
      (admin?'<p class="au-warn">Administración incluye acceso completo. Las restricciones individuales no se aplican.</p>':'')+
      '<div class="au-grid au-hd"><span>Módulo</span><span>Ver</span><span>Crear</span><span>Editar</span><span>Eliminar</span></div>'+filas+
      boton(mas?'Ver menos ⌃':'Ver todos los módulos ⌄','more','link')+
      '<h3>Permisos especiales</h3><div class="au-special">'+Object.entries(A.extras).map(([k,t])=>{
        const fijo=admin||k==='imprimir'&&!A.ver(edit,'contratos')||k==='aprobar'&&(externo||!A.ver(edit,'creditos')&&!qvTiene(edit,'aprobaciones'))||k==='seriales'&&(!A.accion(edit,'creditos','editar')||(!A.ver(edit,'motos')&&edit.rol!=='Empleado'))||k==='exportar'&&externo;
        const txt=k==='seriales'&&!A.ver(edit,'motos')?'Seriales solo en créditos sin firmar de sus sedes':t;
        return check('e:'+k,txt,A.especial(edit,k),fijo);
      }).join('')+'</div>'+
      '<div class="au-note au-flex">'+icon('dash')+'<b>Dashboard</b><select aria-label="Dashboard" id="au-dash"'+off(externo||admin)+'>'+
      Object.entries(A.tableros).filter(([k])=>k==='ninguno'||k==='propio'||(k==='global'?(all||admin):!all)).map(([k,n])=>opcion(k,n,A.tablero(borrador()))).join('')+'</select></div>'+
      '<small>Solo Administración puede editar pagos. Eliminar pagos o motos requiere permiso general de eliminación. Las acciones con guion se gestionan en otro módulo.</small></section>';
  }
  function editor(){
    return boton('← Volver a usuarios','cancel','link')+'<div class="au-top"><div class="au-person">'+avatar(edit)+'<div><h2>Editar acceso</h2>'+E(nombre(edit))+'</div>'+badge(edit)+'</div><label>Perfil <select id="au-profile">'+Object.keys(ROLES_INFO).filter(r=>r!=='Aliado').map(r=>opcion(r,rol({rol:r}),edit.rol)).join('')+'</select></label></div>'+
      '<div class="au-split au-edit">'+panelSedes()+matriz()+'</div><div class="au-actions">'+boton('Ver como '+E(nombre(edit).split(' ')[0]),'preview','link',edit.uid)+
      '<small>'+E(all?'Todas las sedes':edit.concesionarios.length+' sedes')+' · Dashboard '+E(A.tableros[A.tablero(borrador())].toLowerCase())+'</small><div class="au-flex">'+boton('Cancelar','cancel')+boton(ocupado?'Guardando…':'✓ Guardar cambios','save','primary','',off(ocupado))+'</div></div>';
  }
  function vista(){
    const u=prev;
    const links=['dash',...principales,'aprobaciones',...otros(),'recursos'].filter(k=>A.ver(u,k));
    if(!links.includes(previewMod))previewMod=links[0];
    const k=previewMod, c=A.datos(u,S.creds||[],'creditos');
    const lista=({creditos:c,clientes:A.datos(u,S.clientes||[],'clientes'),motos:A.datos(u,S.motos||[],'motos'),pagos:A.datos(u,S.pagos||[],'pagos'),contratos:A.datos(u,S.creds||[],'contratos').filter(x=>!x.rechazadoEn&&x.estado!=='pendiente_revision'),aprobaciones:c.filter(x=>x.estado==='pendiente_revision')})[k];
    return '<div class="au-top"><h2>Vista previa · '+E(nombre(u))+'</h2>'+boton('Salir de la vista previa','back')+'</div><div class="au-note">Solo lectura · '+E(alcance(u))+' · Simulación de módulos y ventas con los datos cargados. '+(edit?'Cambios sin guardar.':'')+'</div>'+
      '<div class="au-split au-preview"><div class="au-card au-pad">'+links.map(m=>boton(icon(m)+E(etiqueta(m)),'sample',k===m?'on':'',m)).join('')+'</div><div class="au-card au-pad"><h2>'+E(etiqueta(k)||'Sin módulos')+'</h2>'+
      (k==='dash'?A.dashboard(u,null):lista?'<p>'+lista.filter(x=>!x.eliminado).length+' registros en el alcance seleccionado</p>'+lista.filter(x=>!x.eliminado).slice(0,8).map(x=>'<div class="au-row"><b>'+E(x.id)+'</b><span>'+E(x.modelo||x.nombre||x.fecha)+'</span></div>').join(''):resumen(u))+'</div></div>';
  }
  function pintar(){
    if(!root()||!seguro())return;
    const desp=$id('au-zones')?.scrollTop||0;
    const scroll=root().querySelector('.au-scroll')?.scrollTop||0;
    root().innerHTML=prev?vista():edit?editor():base()+(tab==='Usuarios'?lista():tab==='Seguridad'?seguridad():agrupado());
    if($id('au-zones'))$id('au-zones').scrollTop=desp;
    if(root().querySelector('.au-scroll'))root().querySelector('.au-scroll').scrollTop=scroll;
    if($id('invites-list'))_usersRenderInvites(invitaciones);
  }
  function marcar(m,on){
    const p=new Set(edit.permisos);
    const ks=({pagos:['pagos','cobranza'],reportes:['reportes','conta'],contratos:A.sede(edit)?['contratos_sede']:['contratos']})[m]||[m];
    ks.forEach(k=>on?p.add(k):p.delete(k));
    if(!on&&m==='catalogo')p.delete('perm_condiciones');
    if(m==='motos'&&on)p.delete('perm_seriales_sede');
    if(!on&&m==='creditos'){p.delete('aprobaciones');p.delete('perm_seriales_sede');}
    edit.permisos=Array.from(p);
    if(m==='redes'||m==='redescob')edit.permisos=permisosConCanales(edit.permisos);
  }
  function reset(r){
    if(!confirm('¿Aplicar los permisos predeterminados de '+rol({rol:r})+'? Se reemplazarán las excepciones de este borrador.')){pintar();return;}
    edit.rol=r;
    edit.permisos=(ROL_PERMISOS[r]||[]).slice();
    if(A.sede(edit))all=false;
    if(A.admin(edit))all=true;
    edit.accesoPanel={version:1,acciones:{},especiales:{},dashboard:edit.permisos.includes('dash')?(all?'global':'sedes'):'ninguno'};
    pintar();
  }
  function change(ev){
    if(!edit||ocupado||prev)return;
    const x=ev.target,p=edit.accesoPanel;
    if(x.id==='au-profile')return reset(x.value);
    if(x.name==='au-mode'){
      all=x.value==='todas';
      if(['global','sedes'].includes(p.dashboard))p.dashboard=all?'global':'sedes';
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
    pintar();
  }
  function input(ev){
    const x=ev.target;
    if(x.id==='au-text'){texto=x.value;if($id('au-rows')){$id('au-rows').innerHTML=filas();$id('au-detail').innerHTML=ficha(find(seleccion));}}
    if(x.id==='au-query'){query=x.value;$id('au-zones').innerHTML=gruposSede();}
  }
  function borrador(){
    return {...edit,concesionarios:all?[]:edit.concesionarios.slice()};
  }
  function comparar(u){
    const a=u.accesoPanel||{};
    return JSON.stringify([u.rol||'',A.permisos(u).slice().sort(),A.asignadas(u).slice().sort(),a.version,a.dashboard,
      Object.entries(a.acciones||{}).sort(),Object.entries(a.especiales||{}).sort(),!!u.suspendido,!!u.eliminado]);
  }
  async function guardar(){
    if(ocupado||!edit||!seguro()||soloLectura(edit))return;
    const d=borrador(),ant=find(d.uid);
    if(!ant||!db||!seguro())return;
    if(!all&&!d.concesionarios.length){toast('Selecciona una sede o marca Todas las sedes.','error');return;}
    if(A.sede(d)&&(all||d.concesionarios.length>30)){toast('Selecciona entre 1 y 30 sedes.','error');return;}
    if(d.concesionarios.some(id=>!todas().some(x=>x.id===id))){toast('Revisa las sedes que ya no están disponibles.','error');return;}
    if(d.permisos.includes('perm_seriales_sede')&&!A.ver(d,'motos')&&!d.concesionarios.length){toast('Para corregir seriales sin acceso a Motocicletas debes elegir las sedes.','error');return;}
    if(d.rol!=='Empleado')d.permisos=d.permisos.filter(k=>k!=='perm_seriales_sede');
    const delta={rol:d.rol,permisos:d.permisos,concesionarios:d.concesionarios,accesoPanel:d.accesoPanel};
    const resumen=[nombre(d),rol(d),alcance(d),'Dashboard · '+A.tableros[A.tablero(d)]];
    if(A.admin(d)||d.permisos.includes('users'))resumen.push('Incluye administración de usuarios.');
    if(d.permisos.includes('perm_delete'))resumen.push('Conserva permiso general de eliminación, sujeto a las excepciones marcadas.');
    if(!confirm('¿Guardar este acceso?\n\n'+resumen.join('\n')))return;
    ocupado=true;pintar();
    try{
      const sesion=owner,ref=db.collection('usuarios').doc(d.uid),log=db.collection('logs').doc();
      await db.runTransaction(async tx=>{
        const snap=await tx.get(ref);
        if(!seguro()||sesion!==owner||!snap.exists||comparar(snap.data())!==comparar(ant))throw Error('cambio');
        tx.update(ref,delta);
        const antes={rol:ant.rol||'',permisos:A.permisos(ant),concesionarios:A.asignadas(ant),accesoPanel:ant.accesoPanel||null};
        tx.set(log,{id:log.id,timestamp:(relojPagasi.ahora()||{}).iso||new Date().toISOString(),uid:sesion,userName:nombre(S.currentUser),
          action:'acceso_actualizado',modulo:'users',target:d.uid,detalle:{antes,ahora:delta}});
      });
      if(!seguro()||owner!==sesion)return;
      Object.assign(ant,delta);seleccion=d.uid;edit=null;tab='Usuarios';filtro='Todos';texto=fSede=fRol='';
      toast('Acceso actualizado y registrado en el historial.','success');
    }catch(e){toast(e.message==='cambio'?'La ficha cambió en otra sesión. Cancela y actualiza antes de editar.':'No se confirmó el cambio. Revisa la conexión y vuelve a intentar.','error');}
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
        const cambios=l.action==='acceso_actualizado'&&d.ahora&&d.antes?'<details><summary>Ver cambios</summary>'+[d.antes,d.ahora].map((x,i)=>'<p><b>'+(i?'Después':'Antes')+'</b> · '+E(rol(x))+' · '+E(A.tableros[A.tablero(x)])+'</p><p>'+E(A.asignadas(x).map(sedeNombre).join(', ')||alcance(x))+'</p><p>'+E(A.permisos(x).map(etiqueta).join(', '))+'</p><p>'+E(Object.entries({...x.accesoPanel?.acciones,...x.accesoPanel?.especiales}).map(([k,v])=>k+' '+(v?'sí':'no')).join(', '))+'</p>').join('')+'</details>':'';
        return '<div class="au-row"><div><b>'+E(String(l.action).replace(/_/g,' '))+'</b><small>'+E(l.userName)+'</small>'+cambios+'</div>'+E(new Date(l.timestamp).toLocaleString('es-VE'))+'</div>';
      }).join('')||'Sin actividad registrada.');
    }catch(e){toast('No se pudo leer el historial.','error');}
  }
  function regresar(){legado=false;edit=prev=null;nav('users');}
  function click(ev){
    const b=ev.target.closest('[data-au]');
    if(!b||!seguro()||ocupado)return;
    const k=b.dataset.au,v=b.dataset.val,u=find(v);
    if(k==='refresh'){cargar();return;}
    if(k==='invite'){openInviteUser();return;}
    if(k==='panel'){openUserPanel(v);return;}
    if(k==='branches'){nav('concesionarios');return;}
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
        if(['sedes','global'].includes(edit.accesoPanel.dashboard))edit.accesoPanel.dashboard=all?'global':'sedes';
        pintar();
      };
      $id('mft').appendChild(copia);return;
    }
    if(k==='edit'){iniciar(u);return;}
    if(k==='reset'){reset(edit.rol);return;}
    if(k==='save'){guardar();return;}
    if(k==='cancel'){edit=null;prev=null;}
    if(k==='preview'&&edit&&!all&&!edit.concesionarios.length){toast('Elige al menos una sede para ver la simulación.','info');return;}
    if(k==='preview'){previewMod='';prev=edit?borrador():u;}
    if(k==='sample')previewMod=v;
    if(k==='back')prev=null;
    if(k==='more')mas=!mas;
    if(k==='group'){if(grupos.has(v))grupos.delete(v);else grupos.add(v);}
    if(k==='selected'){solo=!solo;query='';}
    if(k==='filters')openFilters=!openFilters;
    if(k==='filter')filtro=v;
    if(k==='select'){
      if(tab!=='Usuarios'){tab='Usuarios';filtro='Todos';texto=fRol=fSede='';}
      seleccion=v;
    }
    if(k==='tab'){tab=v;if(tab==='Seguridad'){contrastar();return;}}
    pintar();
    if(k==='select' && window.innerWidth<980)$id('au-detail')?.scrollIntoView({block:'start'});
    if(['edit','preview','back','cancel','tab'].includes(k))root()?.scrollIntoView({block:'start'});
  }
  function cambio(ev){
    const x=ev.target;
    if(x.id==='au-frol'||x.id==='au-fsede'){
      if(x.id==='au-frol')fRol=x.value;else fSede=x.value;
      filtro='Todos';pintar();return;
    }
    change(ev);
  }
  return {inicio,click,change:cambio,input,regresar,cargar,clasico:()=>legado,activo:()=>!!root()&&seguro()};
})();
