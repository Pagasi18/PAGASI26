// Una venta puede pertenecer a la sede aunque la ficha del titular se haya
// creado en otra. Usar solo la información de la venta, sin copiar la ficha.
function creditosDelVendedor(){
  if(!isVendedorConcesionarioRole() || !hasModuleAccess('creditos')) return [];
  const sedes=S.currentUser.concesionarios;
  if(!Array.isArray(sedes) || !sedes.length) return [];
  return (S.creds||[]).filter(c=>c && c.id && !c.eliminado && !c.rechazadoEn &&
    c.concesionarioId && sedes.includes(c.concesionarioId) &&
    (!S.concesionarioActivo || c.concesionarioId===S.concesionarioActivo) &&
    ['activo','mora','completado','pendiente_revision'].includes(c.estado));
}

function creditosConFichaExterna(){
  const ventas=creditosDelVendedor();
  if(!ventas.length) return [];
  const locales=new Set(_concFiltrarClientes(S.clientes||[]).filter(x=>!x.eliminado).map(x=>String(x.id)));
  return ventas.filter(c=>c.clientePorCedula && c.clienteId!=null && !locales.has(String(c.clienteId)));
}

function totalClientesVinculados(){
  return new Set(creditosConFichaExterna().map(c=>String(c.clienteId))).size;
}

function tarjetasCreditosSede(vista,q=''){
  let filas=vista==='clientes'?creditosConFichaExterna():creditosDelVendedor();
  if(!filas.length) return '';
  const estado=S.clienteEstadoFiltro||'todos';
  const normalizar=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  const busca=normalizar(q);
  if(vista==='clientes'){
    filas=filas.filter(c=>
      (estado==='todos'||estado===c.estado||(estado==='activo'&&c.estado==='mora')) &&
      (!busca || normalizar([c.cli,c.id,c.modelo,(c.wizardDraft||{}).ci].join(' ')).includes(busca)));
  }else if(vista==='creditos'){
    if(!busca || (S.credTab||'todos')!=='todos') return '';
    filas=filas.filter(c=>normalizar(c.id)===busca);
  }
  if(!filas.length) return '';
  filas.sort((a,b)=>String(b.fecha||'').localeCompare(String(a.fecha||'')) || String(b.id).localeCompare(String(a.id), 'es',{numeric:true}));
  const conContrato=new Set(typeof _contratosDeSede==='function' ? _contratosDeSede().map(c=>c.id) : []);
  const titulo=vista==='clientes'?'Clientes con crédito en esta sede':vista==='creditos'?'Crédito de mi sede':'Créditos recientes de mi sede';
  const mostrar=vista==='motos'?filas.slice(0,3):filas;
  const verTodos=filas.length>mostrar.length?'<button type="button" class="btn btn-g btn-xs" onclick="setCredTab(\'todos\')">Ver todos</button>':'';
  return '<section class="card" style="margin-bottom:14px"><div class="ch"><div class="ct">'+titulo+'</div>'+verTodos+'</div>'+
    mostrar.map(c=>{
      const id=pgEsc(c.id), pendiente=c.estado==='pendiente_revision';
      const ver=vista==='creditos'?'':'<button type="button" class="btn btn-g btn-sm" data-id="'+id+'" onclick="abrirCreditoSede(this.dataset.id)">Ver crédito</button>';
      const contrato=conContrato.has(c.id)?'<button type="button" class="btn btn-p btn-sm" data-id="'+id+'" onclick="verContratoById(this.dataset.id)">Ver contrato</button>':'';
      return '<div style="padding:12px 16px;border-top:1px solid var(--rim);display:flex;gap:10px;align-items:center;flex-wrap:wrap">'+
        '<div style="flex:1 1 220px;min-width:0;overflow-wrap:anywhere"><b style="color:var(--p1)">'+id+'</b> · '+pgEsc(c.cli)+'<div style="font-size:12px;margin-top:4px;color:var(--ink2)">'+
        pgEsc(c.modelo)+' · '+pgEsc(c.fecha)+' · '+(pendiente?'En revisión':c.estado==='completado'?'Completado':'Aprobado')+'</div></div>'+ver+contrato+'</div>';
    }).join('')+'</section>';
}

// El enlace solo selecciona una fila ya autorizada. Si la primera carga
// estaba incompleta, recuperar ese documento con la sesión y reglas actuales.
async function abrirCreditoSede(id){
  if(!isVendedorConcesionarioRole() || !hasModuleAccess('creditos') || !/^(M|CRED)-\d{1,12}$/.test(id)) return;
  const uid=S.currentUser.uid;
  const vigente=()=>S.currentUser && S.currentUser.uid===uid && isVendedorConcesionarioRole() && hasModuleAccess('creditos');
  const buscar=()=>creditosDelVendedor().find(c=>c.id===id);
  if(!buscar() && db){
    try{
      const foto=await db.collection('creditos').doc(id).get({source:'server'});
      if(!vigente()) return;
      const c=foto.exists && foto.data();
      if(c && c.id===id && !c.eliminado && (S.currentUser.concesionarios||[]).includes(c.concesionarioId) &&
        (!S.concesionarioActivo || c.concesionarioId===S.concesionarioActivo) && !S.creds.some(x=>x.id===id)){
        S.creds=S.creds.concat([mapCred(c)]);
      }
    }catch(e){
      if(vigente()) toast(e.code==='permission-denied'?'Crédito no disponible en esta sede.':'No se pudo consultar el crédito. Revisa la conexión.','error');
      return;
    }
  }
  if(!vigente()) return;
  if(!buscar()){toast('Crédito no disponible en esta sede.','info');return;}
  S.credTab='todos';
  S.credFiltro=id;
  nav('creditos');
}

function abrirEnlaceCreditoSede(){
  const id=new URLSearchParams(location.search).get('credito');
  if(!id || !/^(M|CRED)-\d{1,12}$/.test(id)) return;
  if(isVendedorConcesionarioRole()) return abrirCreditoSede(id);
  if(isAdminUser() && hasModuleAccess('creditos') && (S.creds||[]).some(c=>c.id===id && !c.eliminado && _concPasaFiltro(c))){
    S.credTab='todos';
    S.credFiltro=id;
    nav('creditos');
  }
}
