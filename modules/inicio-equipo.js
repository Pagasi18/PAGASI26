// Inicio operativo. El alcance se obtiene de Acceso26 también en «Ver como».
var InicioEquipo=(()=>{
  'use strict';
  const e=v=>pgEsc(v);
  const mayus=s=>s.charAt(0).toUpperCase()+s.slice(1);
  const dia=(iso,n=0)=>{
    const d=parseFechaLocal(iso);
    d.setDate(d.getDate()+n);
    return d;
  };
  const fecha=c=>String(c.fecha||'').slice(0,10);
  const corta=iso=>/^\d{4}-\d\d-\d\d$/.test(iso)?dia(iso).toLocaleDateString('es-VE',{day:'numeric',month:'short'}).replace('.',''):'—';
  const icono=(k,color)=>`<span class="ie-icon ${color}" aria-hidden="true">${pgNavIcon(k)}</span>`;
  const flecha='<svg aria-hidden="true" class="ie-arrow" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m7 4 6 6-6 6"/></svg>';
  const puede=k=>hasModuleAccess(k) && Acceso26.ver(S.currentUser,k);
  const sede=id=>(S.concesionarios||[]).find(s=>s.id===id)?.nombre||'';
  function cabecera(u,seleccion,hoy){
    const nombre=String(u.nombre||'').trim().split(/\s+/)[0].toLocaleLowerCase('es');
    const n=Acceso26.asignadas(u).length;
    const ambito=seleccion?sede(seleccion)||'Sede seleccionada':n===1?sede(u.concesionarios[0])||'Mi sede':n?'Mis '+n+' sedes':'Todas las sedes';
    const lunes=1-(dia(hoy).getDay()||7);
    const semana=Array.from({length:7},(_,i)=>{
      const d=dia(hoy,lunes+i);
      return `<span ${lunes+i===0?'aria-current="date"':''}>${['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'][i]}<b>${d.getDate()}</b></span>`;
    }).join('');
    const fechaLarga=dia(hoy).toLocaleDateString('es-VE',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
    return `<header class="ie-hero">
      <div><time datetime="${hoy}">${mayus(fechaLarga)}</time>
      <h1>¡Hola${nombre?', '+e(mayus(nombre)):''}!</h1>
      <div class="ie-scope">${[u.cargo||u.rol,Acceso26.tablero(u)==='propio'?'Solo mis ventas':'',ambito].filter(Boolean).map(t=>'<span>'+e(t)+'</span>').join('')}</div></div>
      <div class="ie-week" aria-label="Esta semana">${semana}</div>
    </header>`;
  }
  function indicador(k,color,titulo,total,nota){
    return `<div class="ie-card ie-kpi">${icono(k,color)}<div>${titulo}<strong>${total}</strong><small>${nota}</small></div></div>`;
  }
  function tiposGraficos(){
    if(!puede('dash'))return [];
    const tipos=['creditos'];
    const fin=puede('reportes');
    if(fin||puede('pagos'))tipos.push('cuotas');
    if(fin){
      tipos.push('ingresos');
      // Un gasto de la sede no identifica al vendedor.
      if(Acceso26.tablero(S.currentUser)!=='propio')tipos.push('egresos');
    }
    if(fin||puede('pagos'))tipos.push('programados');
    return tipos;
  }
  function graficos(tareas){
    if(typeof _datosLienzo!=='function')return tareas;
    const tipos=tiposGraficos();
    const serie=tipos.filter(t=>t!=='programados');
    const fila=serie.length>1?`<div class="ie-charts" style="--ie-cols:${serie.length}">${serie.map(tarjetaGraficoDash).join('')}</div>`:'';
    const par=tipos.includes('programados')?'programados':serie[0];
    const nota=tipos.includes('egresos')&&(S.concesionarioActivo||Acceso26.asignadas(S.currentUser).length)?
      '<div class="ie-note">Los egresos incluyen solo gastos identificados con la sede y compras vinculadas a sus créditos, sin las iniciales.</div>':'';
    return fila+nota+`<div class="ie-grid">${tareas}${par?tarjetaGraficoDash(par):''}</div>`;
  }
  // Las compras automáticas antiguas y actuales guardan motoIdRef, sin sede.
  // Solo atribuirlas cuando existe un único crédito que identifica esa sede.
  // La vista previa recibe exclusivamente los campos necesarios para sumar.
  function comprasDeSedes(u){
    if(!Acceso26.ver(u,'reportes')||!['sedes','global'].includes(Acceso26.tablero(u)))return [];
    const porMoto=new Map();
    for(const c of S.creds||[]){
      if(!c?.motoId||c.eliminado||c.rechazadoEn||['cancelado','rechazado','pendiente_revision'].includes(c.estado))continue;
      const k=String(c.motoId);
      porMoto.set(k,porMoto.has(k)?null:c);
    }
    const compras=[];
    for(const g of S.egresos||[]){
      if(!g||g.eliminado||g.concesionarioId||g.origenAuto!=='compra_moto'||!g.motoIdRef)continue;
      const c=porMoto.get(String(g.motoIdRef));
      if(!c?.concesionarioId||!Acceso26.credito(u,c))continue;
      const {id,fecha,monto,motoIdRef,origenAuto}=g;
      compras.push({id,fecha,monto,motoIdRef,origenAuto,concesionarioId:c.concesionarioId});
    }
    return compras;
  }
  // Recalcular el alcance en cada cambio de período, incluso si está vacío.
  function datosGrafico(tipo){
    if(!tiposGraficos().includes(tipo))return {filas:[],creditos:[]};
    const u=S.currentUser,seleccion=S.concesionarioActivo;
    const creditos=Acceso26.ventas(u,seleccion).filter(c=>!c.rechazadoEn&&c.estado!=='rechazado'&&c.estado!=='pendiente_revision');
    if(tipo==='creditos'||tipo==='programados')return {filas:creditos,creditos};
    const enVista=x=>Acceso26.deSede(u,x)&&(!seleccion||x.concesionarioId===seleccion);
    if(tipo==='egresos'){
      const sinSedes=Acceso26.tablero(u)==='sedes'&&!Acceso26.asignadas(u).length;
      if(sinSedes)return {filas:[],creditos};
      const filas=(S.egresos||[]).filter(enVista);
      if(seleccion||Acceso26.asignadas(u).length){
        const compras=window.__pgVistaEquipo?S.comprasInicio||[]:comprasDeSedes(u);
        filas.push(...compras.filter(enVista));
      }
      return {filas,creditos};
    }
    const pagos=Acceso26.pagosDeCreditos(S.pagos||[],creditos).filter(p=>!p.concesionarioId||enVista(p));
    return {filas:pagos,creditos};
  }
  function pintar(){
    const cont=document.querySelector('#cnt .ie-home');
    if(!cont||typeof _datosLienzo!=='function')return;
    const dibujar={creditos:renderCredChart,cuotas:renderDashCuotasChart,ingresos:renderDashChart,egresos:renderDashEgrChart,programados:renderDashCobrospChart};
    for(const tarjeta of cont.querySelectorAll('[data-grafico]')){
      if(typeof Chart==='undefined'){
        tarjeta.querySelector('canvas').parentElement.textContent='Gráfico no disponible. Actualiza la página para volver a cargarlo.';
      }else dibujar[tarjeta.dataset.grafico]();
    }
  }
  function abrir(id){
    const u=S.currentUser;
    if(!puede('dash')||!puede('creditos'))return;
    const c=Acceso26.ventas(u,S.concesionarioActivo).find(x=>String(x.id)===id && Acceso26.credito(u,x));
    if(c)openAmort(c.id);
    else toast('Este crédito ya no está disponible en tu vista.','info');
  }
  function fila(c,detalle){
    const vinculo=puede('creditos')&&Acceso26.credito(S.currentUser,c);
    const etiqueta=vinculo?'button':'div';
    const attrs=vinculo?`type="button" data-credito="${e(c.id)}" onclick="InicioEquipo.abrir(this.dataset.credito)"`:'';
    return `<${etiqueta} class="ie-row" ${attrs}><b>${e(c.id)}</b>${detalle}${vinculo?flecha:''}</${etiqueta}>`;
  }
  function recientes(ventas){
    const mas=puede('creditos')?`<button type="button" class="ie-link" onclick="setCredTab('todos')">Ver créditos ${flecha}</button>`:'';
    return `<section class="ie-card ie-sales"><div class="ie-title"><h2>Ventas recientes</h2>${mas}</div>
      ${ventas.length?ventas.slice(0,10).map(c=>{
        const estado=['recuperado','recuperada'].includes(c.estado)?'Recuperado':c.estado==='completado'?'Completado':c.estado==='mora'||c.mora>0?'En mora':'Activo';
        const tono=estado==='En mora'?'ie-red':estado==='Activo'?'ie-green':'ie-blue';
        return fila(c,`<span class="ie-model">${e(c.modelo||'Sin modelo')}</span><span class="ie-store">${e(sede(c.concesionarioId)||'—')}</span>
          <span class="ie-pill ${tono}">${estado}</span><time>${corta(fecha(c))}</time>`);
      }).join(''):'<p class="ie-empty">Todavía no hay ventas registradas en esta vista.</p>'}
    </section>`;
  }
  // No montar cientos de filas ocultas cada vez que se actualiza un crédito.
  let gruposActivos=new Map();
  function desplegar(el){
    if(!el.open||!el.isConnected||!puede('dash'))return;
    const contenido=gruposActivos.get(el.dataset.grupo);
    const lista=el.querySelector('.ie-list');
    if(contenido && !lista.childElementCount)lista.innerHTML=contenido();
  }
  function grupo(k,color,titulo,items,detalle){
    const head=icono(k,color)+`<span>${titulo}</span><b class="${items.length?color:''}">${items.length}</b>`;
    if(!items.length)return `<div class="ie-line">${head}</div>`;
    gruposActivos.set(k,()=>items.map(detalle).join(''));
    const abierto=document.querySelector('.ie-todo details[data-grupo="'+k+'"][open]');
    return `<details data-grupo="${k}" ontoggle="InicioEquipo.desplegar(this)" ${abierto?'open':''}><summary class="ie-line">${head}${flecha}</summary>
      <div class="ie-list"></div></details>`;
  }
  // Solo tareas reales asignadas explícitamente. No inicializar la caché de
  // ejemplos del Centro de trabajo ni copiar sus comentarios al dashboard.
  async function consultarTareas(u){
    if(!Acceso26.ver(u,'centro')||!Acceso26.ver(u,'dash')||!u.email)return [];
    try{
      const snap=await db.collection('tareas').where('asignadoEmail','==',u.email).get();
      return snap.docs.flatMap(doc=>{
        const t=doc.data();
        if(doc.id.startsWith('WT-DEMO-')||t.asignadoEmail!==u.email||t.eliminado||t.archivado||t.estado==='completada'||t.concesionarioId&&!Acceso26.deSede(u,t))return [];
        return [{titulo:t.titulo||'Tarea',fecha:t.fecha||'',concesionarioId:t.concesionarioId||''}];
      });
    }catch(_){return null;}
  }
  let carga;
  function misTareas(u,seleccion,hoy){
    if(!puede('centro')||!u.email)return '';
    const resumen=lista=>{
      if(!lista)return '<p class="ie-empty">No se pudieron consultar tus tareas.</p>';
      const tareas=lista.filter(t=>!t.concesionarioId||Acceso26.deSede(u,t)&&(!seleccion||t.concesionarioId===seleccion))
        .sort((a,b)=>String(a.fecha||'9999').localeCompare(String(b.fecha||'9999')));
      const vencidas=tareas.filter(t=>t.fecha&&t.fecha<hoy).length;
      return grupo('centro','ie-purple','Mis tareas'+(vencidas?' · '+vencidas+(vencidas===1?' vencida':' vencidas'):''),tareas,t=>
        `<div class="ie-row"><span>${e(t.titulo)}</span><time>${!t.fecha?'Sin fecha':t.fecha===hoy?'Hoy':corta(t.fecha)}</time></div>`);
    };
    if(window.__pgVistaEquipo)return resumen(S.tareasInicio);
    const clave=JSON.stringify([u.uid,u.email,u.concesionarios]);
    if(carga?.clave!==clave || Date.now()-carga.inicio>60000){
      carga={clave,inicio:Date.now(),peticion:consultarTareas(u)};
    }
    const actual=carga;
    if(actual.lista!==undefined)return resumen(actual.lista);
    actual.peticion.then(lista=>{
      actual.lista=lista;
      const el=document.getElementById('ie-tareas');
      if(el&&carga===actual&&S.page==='dash'&&S.currentUser===u&&puede('dash')&&puede('centro')&&S.concesionarioActivo===seleccion)el.innerHTML=resumen(lista);
    });
    return '<div id="ie-tareas" aria-live="polite"><p class="ie-empty">Consultando tus tareas…</p></div>';
  }
  function pendientes(u,seleccion,hoy,vigentes,revision){
    const grupos=[];
    const detalle=c=>fila(c,`<span>${e(c.modelo||'')}</span><time>${corta(fecha(c))}</time>`);
    const cobros=puede('cobranza')||puede('pagos');
    if(cobros){
      const compromisos=vigentes.filter(c=>c.fechaCompromiso===hoy);
      grupos.push(grupo('cobranza','ie-blue','Compromisos para hoy',compromisos,detalle));
    }
    grupos.push(grupo('aprobaciones','ie-amber','Créditos en revisión',revision,detalle));
    if(puede('motos')&&puede('creditos')){
      const faltantes=vigentes.filter(c=>c.motoPendiente&&!c.motoId);
      grupos.push(grupo('motos','ie-purple','Motos por vincular',faltantes,detalle));
    }
    if(cobros||puede('creditos')){
      const mora=vigentes.filter(c=>c.mora>0||c.estado==='mora').sort((a,b)=>(b.mora||0)-(a.mora||0));
      grupos.push(grupo('notif','ie-red','Créditos en mora',mora,c=>fila(c,`<span>${e(c.modelo||'')}</span><time>${c.mora>0?e(c.mora)+(Number(c.mora)===1?' día':' días'):'En mora'}</time>`)));
    }
    return `<section class="ie-card ie-todo"><div class="ie-title"><h2>Pendientes</h2></div>
      ${misTareas(u,seleccion,hoy)}${grupos.join('')}</section>`;
  }
  function html(u,seleccion){
    gruposActivos=new Map();
    if(Acceso26.tablero(u)==='ninguno')return '';
    const hoy=hoyLocalISO(),mes=hoy.slice(0,7);
    const creditos=Acceso26.ventas(u,seleccion).filter(c=>!c.rechazadoEn && c.estado!=='rechazado');
    const revision=creditos.filter(c=>c.estado==='pendiente_revision');
    const vigentes=creditos.filter(c=>c.estado==='activo'||c.estado==='mora');
    const completados=creditos.filter(c=>c.estado==='completado');
    const ventas=vigentes.concat(completados,creditos.filter(c=>c.estado==='recuperado'||c.estado==='recuperada')).sort((a,b)=>fecha(b).localeCompare(fecha(a))||String(b.id).localeCompare(String(a.id),'es',{numeric:true}));
    const delMes=ventas.filter(c=>fecha(c).startsWith(mes)&&fecha(c)<=hoy);
    const deHoy=delMes.filter(c=>fecha(c)===hoy).length;
    const alDia=vigentes.filter(c=>c.estado==='activo'&&!(c.mora>0)).length;
    const indicadores=[
      indicador('metricas','ie-blue','Ventas del mes',delMes.length,deHoy+' hoy'),
      indicador('creditos','ie-purple','Créditos',creditos.length,revision.length+' en revisión'),
      indicador('pagos','ie-green','Vigentes',vigentes.length,alDia+' al día'),
      indicador('aprobaciones','ie-amber','Completados',completados.length,'Histórico')
    ].join('');
    return `<div class="ie-home">${cabecera(u,seleccion,hoy)}
      <div class="ie-metrics">${indicadores}</div>
      ${graficos(pendientes(u,seleccion,hoy,vigentes,revision))}
      ${recientes(ventas)}
    </div>`;
  }
  return {html,abrir,desplegar,consultarTareas,pintar,datosGrafico,comprasDeSedes};
})();
