// El perfil define el punto de partida. Las excepciones se guardan por usuario.
// Las cuentas sin configuración nueva conservan los permisos históricos.
var Acceso26=(()=>{
  'use strict';
  const sede=u=>u.rol==='Vendedor Concesionario';
  const admin=u=>['Administrador','admin'].includes(u.rol);
  const permisos=u=>Array.isArray(u.permisos)?u.permisos:[];
  const asignadas=u=>Array.isArray(u.concesionarios)?u.concesionarios:[];
  const config=u=>u && u.accesoPanel && u.accesoPanel.version===1?u.accesoPanel:null;
  const tipos={clientes:'Clientes',creditos:'Créditos',contratos:'Contratos',motos:'Motocicletas',pagos:'Pagos y cobranza'};
  const extras={imprimir:'Imprimir contratos',aprobar:'Aprobar créditos',seriales:'Corregir seriales',exportar:'Exportar a Excel'};
  const tableros={sedes:'Solo sedes asignadas',propio:'Solo mis ventas',global:'Global',ninguno:'Sin acceso'};
  const alcances={propio:'Solo sus operaciones',sedes:'Operaciones de sus sedes',global:'Toda la empresa'};
  function operaciones(u){
    if(admin(u))return 'global';
    if(config(u)?.operaciones==='propio')return 'propio';
    return asignadas(u).length||sede(u)||u.rol==='Aliado'?'sedes':'global';
  }
  function limitado(u){return !!config(u)?.operaciones&&!admin(u)&&operaciones(u)!=='global';}
  function credito(u,c){
    return deSede(u,c)&&(operaciones(u)!=='propio'||!!u.uid&&c.vendedorUid===u.uid);
  }
  function pagosDeCreditos(lista,creds){
    const ids=new Set(creds.map(c=>String(c.id)));
    return lista.filter(x=>!!(x.cred||x.creditoId)&&ids.has(String(x.cred||x.creditoId)));
  }
  function ver(u,m){
    if(!u || u.rol==='Aliado') return false;
    if(admin(u)) return true;
    if(m==='recursos') return !sede(u);
    if(m==='aprobaciones') return especial(u,'aprobar');
    return qvTiene(u,m);
  }
  function tablero(u){
    if(!ver(u,'dash')) return 'ninguno';
    if(admin(u)) return 'global';
    if(operaciones(u)==='propio')return 'propio';
    const modo=(config(u)||{}).dashboard;
    if(modo==='propio'||modo==='ninguno'||modo==='sedes') return modo;
    return asignadas(u).length?'sedes':'global';
  }
  function especial(u,k){
    if(admin(u)) return true;
    const flags=(config(u)||{}).especiales||{};
    const mod=m=>qvTiene(u,m);
    if(k==='imprimir') return mod('contratos') && flags[k]!==false;
    if(k==='aprobar') return !sede(u) && (mod('creditos')||mod('aprobaciones')) && flags[k]!==false;
    if(k==='seriales') return accion(u,'creditos','editar') && (mod('motos') || (u.rol==='Empleado' && mod('perm_seriales_sede'))) && flags[k]!==false;
    return !sede(u) && flags[k]!==false;
  }
  function accion(u,m,k){
    if(!u) return false;
    if(admin(u)) return true;
    if(k==='ver') return ver(u,m);
    if(!ver(u,m) || m==='contratos') return false;
    if(m==='pagos' && k==='editar') return false;
    if(k==='eliminar' && (sede(u) || (['motos','pagos'].includes(m) && !permisos(u).includes('perm_delete')))) return false;
    const diferencia=((config(u)||{}).acciones||{})[m+'_'+k];
    if(k==='eliminar') return diferencia===undefined?permisos(u).includes('perm_delete'):diferencia===true;
    return diferencia!==false;
  }
  function autorizado(m,k){
    const u=S.currentUser;
    if(!config(u)||admin(u)) return true;
    if(m==='especial'?especial(u,k):accion(u,m,k)) return true;
    toast('Tu perfil no permite esta acción. Consulta con Administración.','error');
    return false;
  }
  function deSede(u,x){
    const a=asignadas(u);
    return !!x && (a.length?a.includes(x.concesionarioId):!sede(u));
  }
  function datos(u,lista,m){
    if(!ver(u,m)) return [];
    const sucursales=asignadas(u);
    if(m==='creditos'||m==='contratos')return lista.filter(c=>credito(u,c));
    if(m==='pagos'&&limitado(u))return pagosDeCreditos(lista,(S.creds||[]).filter(c=>credito(u,c)));
    if(!sucursales.length && !sede(u)) return lista;
    if(m==='clientes' && !sede(u))return lista.filter(x=>x && (!x.concesionarioId || deSede(u,x)));
    if(m==='pagos'){
      const ids=new Set((S.creds||[]).filter(x=>deSede(u,x)).map(x=>x.id));
      return lista.filter(x=>x.cred?ids.has(x.cred):deSede(u,x));
    }
    return lista.filter(x=>deSede(u,x));
  }
  function ventas(u,seleccion){
    const alcance=tablero(u);
    if(alcance==='ninguno' || (alcance==='sedes' && !asignadas(u).length)) return [];
    return (S.creds||[]).filter(c=>!c.eliminado && deSede(u,c) && (!seleccion||c.concesionarioId===seleccion) &&
      (alcance!=='propio'||(u.uid && c.vendedorUid===u.uid)));
  }
  function dashboard(u,seleccion){
    const creditos=ventas(u,seleccion);
    return '<div class="au"><section class="au-card au-pad"><h2>'+pgEsc(tableros[tablero(u)])+'</h2><div class="au-metrics">'+
      [['Créditos',creditos.length],['Activos',creditos.filter(x=>x.estado==='activo').length],['En revisión',creditos.filter(x=>x.estado==='pendiente_revision').length],['Completados',creditos.filter(x=>x.estado==='completado').length]].map(([k,v])=>'<div>'+k+'<strong>'+v+'</strong></div>').join('')+
      '</div><h3>Ventas recientes</h3>'+creditos.sort((a,b)=>String(b.creado||b.fecha).localeCompare(String(a.creado||a.fecha))).slice(0,10).map(c=>'<div class="au-row"><b>'+pgEsc(c.id)+'</b><span>'+pgEsc(c.modelo)+'</span><span>'+pgEsc(c.fecha)+'</span></div>').join('')+'</section></div>';
  }
  function restringido(){
    const u=S.currentUser;
    return !!u && !admin(u) && ['propio','sedes'].includes(tablero(u));
  }
  return {alcances,operaciones,limitado,credito,pagosDeCreditos,sede,admin,permisos,asignadas,config,tipos,extras,tableros,ver,tablero,especial,accion,autorizado,deSede,datos,ventas,dashboard,restringido};
})();
