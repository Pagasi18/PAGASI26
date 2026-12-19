// Perfil privado del formulario abierto. Las fichas de otra sede
// no se agregan a S.clientes, a sus búsquedas locales ni a su caché.
var ClienteCedula = (function(){
  'use strict';
  const seleccion = new WeakMap();
  const consultada = new WeakMap();
  const guardando = new WeakSet();
  const el = id => document.getElementById(id);
  const vendedor = () => !!S.currentUser && S.currentUser.rol==='Vendedor Concesionario';
  const disponible = () => vendedor() && !window._wzEditando;
  const misma = (x,y) => x!=null && y!=null && String(x)===String(y);
  function normalizar(valor){
    if(typeof valor!=='string' || valor.length>24) return '';
    const m=valor.trim().toUpperCase().match(/^(?:([VEJGP])[ -]?)?(\d{5,9}|\d{1,3}(?:[. ]\d{3}){1,2})$/);
    if(!m) return '';
    const numero=m[2].replace(/[. ]/g,'');
    return numero.length<5 || /^0+$/.test(numero) ? '' : (m[1]||'V')+'-'+numero;
  }
  function ayuda(){
    return '<div id="wz_ci_resultado" role="status" aria-live="polite" style="font-size:12px;color:var(--ink2);line-height:1.5;margin-top:7px">'+pista+'</div>';
  }
  const pista='Busca por nombre o apellido en tus sedes. Para consultar en todo PAGASI 26, escribe la cédula completa.';
  const grupos=[
    ['Datos personales',{nombre:'Nombre',cedula:'Cédula',rif:'RIF',nacionalidad:'Nacionalidad',
      fecha_nacimiento:'Nacimiento',tel:'Teléfono',wa:'WhatsApp',email:'Correo',emergencia:'Contacto de emergencia',
      conocio:'Cómo nos conoció',pep:'Cargo público o familiar',pep_detalle:'Detalle del cargo o parentesco'}],
    ['Residencia',{estado_ubi:'Estado',ciudad:'Ciudad',dir:'Dirección',vivienda:'Vivienda',tiempo_dir:'Antigüedad',
      terremoto_afectado:'Afectado por el terremoto',terremoto_danos:'Daños'}],
    ['Empleo e ingresos',{trabajo:'Empleo',empresa:'Empresa',cargo:'Cargo',tel_trabajo:'Teléfono laboral',
      dir_trabajo:'Dirección laboral',antiguedad:'Antigüedad laboral',ingreso:'Ingreso mensual (USD)',
      ingreso_rango:'Rango de ingresos',ingreso_exacto:'Ingreso confirmado',ingreso_familiar:'Ingreso familiar (USD)',
      ingreso_comprobante:'Comprobante',dia_cobro:'Día de cobro',remesas:'Remesas',dependientes:'Dependientes'}],
    ['Información declarada',{historial:'Historial crediticio',deudas:'Deudas activas',deuda_mensual:'Otras deudas al mes (USD)',
      banco_estado:'Cuenta bancaria',banco_nombre:'Banco',banco_cobro:'Banco de cobro',cuenta_digitos:'Cuenta (últimos 4)',ahorro:'Ahorros'}],
    ['Cashea',{cashea:'Tiene Cashea',cashea_nivel:'Nivel',cashea_estado:'Estado',cashea_linea:'Línea (USD)',
      cashea_deuda:'Deuda activa',cashea_monto:'Monto (USD)',cashea_cuotas_pend:'Cuotas pendientes',
      cashea_compras_activas:'Compras en curso',cashea_prox_monto:'Próxima cuota (USD)',cashea_verificado:'Verificación',cashea_obs:'Observaciones'}],
    ['Fiador registrado',{fiador:'Tiene fiador',fiador_nom:'Nombre',fiador_ci:'Cédula',fiador_tel:'Teléfono',
      fiador_rel:'Relación',fiador_dir:'Dirección',fiador_ing:'Ingreso (USD)',fiador_rif:'RIF',fiador_email:'Correo'}],
    ['Preferencias',{uso_moto:'Uso de la moto',moto_previa:'Moto previa',moto_interes_modelo:'Modelo de interés',
      moto_interes_sede:'Sede de interés',inicial_rango:'Inicial disponible'}]
  ];
  const camposRef={nom:'Nombre',ci:'Cédula',tel:'Teléfono',rel:'Relación',obs:'Observación'};
  function mostrarValor(k,v){
    if(k==='fecha_nacimiento') return String(v).replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3/$2/$1');
    if(k==='tiempo_dir') return ['','Menos de 1 año','1 a 3 años','3 a 5 años','Más de 5 años'][v]||v;
    if(k==='antiguedad') return ({1:'Menos de 6 meses',2:'6 meses a 1 año',3:'1 a 3 años',5:'Más de 3 años'})[v]||v;
    if(k==='inicial_rango' && typeof INICIAL_RANGOS!=='undefined') return INICIAL_RANGOS[v]||v;
    if(k==='ingreso' && v===0) return '0';
    if(k==='banco_cobro' && v==='bdv') return 'Banco de Venezuela';
    if(k==='cashea_estado' && v==='al_dia') return 'Al día';
    if(v===true || v==='si') return 'Sí';
    if(v===false || v==='no') return 'No';
    return _perfilEtiqueta(k,v) || _casheaEtiqueta(k,v) || String(v).replace(/_/g,' ');
  }
  function mostrarPerfil(zona,c,solicitud=false){
    // Solo texto, incluso para campos libres que provienen del formulario web.
    const detalle=document.createElement('details');
    detalle.style.cssText='margin-top:8px;border:1px solid var(--rim);border-radius:10px;background:var(--surf2);padding:0 12px';
    const titulo=document.createElement('summary');
    titulo.textContent=solicitud?'Perfil del cliente en esta solicitud':'Ver ficha completa';
    detalle.open=solicitud;
    titulo.style.cssText='padding:11px 0;cursor:pointer;font-weight:700;color:var(--p1)';
    detalle.appendChild(titulo);
    function seccion(nombre,campos,datos){
      if(!datos) return;
      const lista=document.createElement('dl');
      lista.style.cssText='display:grid;grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);gap:6px 12px;margin:4px 0 12px;overflow-wrap:anywhere';
      for(const [k,etiqueta] of Object.entries(campos)){
        const v=datos[k];
        if(v==null || v==='') continue;
        const dt=document.createElement('dt'),dd=document.createElement('dd');
        dt.textContent=etiqueta;
        dd.textContent=mostrarValor(k,v);
        dd.style.cssText='margin:0;color:var(--ink);font-weight:600';
        lista.append(dt,dd);
      }
      if(!lista.children.length) return;
      const h=document.createElement('strong');
      h.style.cssText='display:block;padding-top:8px;border-top:1px solid var(--rim);color:var(--ink)';
      h.textContent=nombre;
      detalle.append(h,lista);
    }
    grupos.forEach(([nombre,campos])=>seccion(nombre,campos,c));
    seccion('Referencia 1',camposRef,c.ref1);
    seccion('Referencia 2',camposRef,c.ref2);
    zona.appendChild(detalle);
    if(!solicitud && typeof HistorialCedula!=='undefined') HistorialCedula.agregar(zona,c);
  }
  function limpiar(){
    seleccion.delete(WZ);
    consultada.delete(WZ);
    invalidar();
  }
  function invalidar(){
    const zona=el('wz_ci_resultado');
    if(zona) zona.textContent=pista;
    clearTimeout(espera);
    actual=null;
  }
  function escribir(){
    invalidar();
    const campo=el('wz_cli_search'), zona=el('wz_ci_resultado');
    const n=_wzCliSearch();
    if(!campo||!zona||!campo.value.trim()||!disponible()||WZ.clienteSel)return;
    const ci=normalizar(campo.value);
    if(!ci||window.__pgVistaEquipo){
      if(!n)zona.textContent=window.__pgVistaEquipo?'Sin coincidencias en esta vista. La consulta en línea requiere la sesión del vendedor.':
        'Sin coincidencias en tus sedes. Prueba otro nombre, apellido o la cédula completa.';
      return;
    }
    if(!n)zona.textContent='Buscando coincidencias…';
    const form=WZ,uid=S.currentUser.uid;
    espera=setTimeout(()=>{
      if(form===WZ&&campo===el('wz_cli_search')&&uid===S.currentUser?.uid&&normalizar(campo.value)===ci)buscar();
    },650);
  }
  function elegido(id){
    const c=seleccion.get(WZ);
    if(c && misma(c.id,id)) return c;
    const base=window._wzBaseEdicion;
    if(base && base.id===window._wzEditando && base.clientePorCedula && misma(base.clienteId,id)){
      return {id:base.clienteId,nombre:base.cli,cedula:(base.wizardDraft||{}).ci||''};
    }
    return null;
  }
  function pintar(){
    const c=elegido(WZ.clienteSel);
    const estado=el('wz_ci_resultado');
    if(estado && WZ.clienteSel){
      estado.textContent=c?'Se cargó la ficha. Confirma los datos con el cliente. Los cambios se guardan solo en esta solicitud.':'Cliente de tu sede.';
      const ficha=consultada.get(WZ);
      if(ficha && misma(ficha.id,WZ.clienteSel)) mostrarPerfil(estado,ficha);
    }
    if(c){
      for(const campo of ['wz_nom','wz_ci']) if(el(campo)) el(campo).readOnly=true;
      const chip=el('wz_cli_chip');
      if(chip && window._wzEditando) chip.querySelector('button').style.display='none';
    }
  }
  const errorRed='No se pudo verificar la cédula. Revisa la conexión y vuelve a intentarlo.';
  async function consultar(ci,conPerfil=false){
    const sesion=auth && auth.currentUser;
    if(!sesion || sesion.uid!==S.currentUser.uid) throw new Error('Vuelve a iniciar sesión para verificar la cédula.');
    const ctrl=new AbortController();
    const reloj=setTimeout(()=>ctrl.abort(),15000);
    try{
      const token=await sesion.getIdToken();
      const r=await fetch(WA_URL_EQUIPO,{method:'POST',cache:'no-store',signal:ctrl.signal,
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({accion:'clientePorCedula',cedula:ci,conPerfil})});
      const j=await r.json();
      if(!r.ok || j.ok!==true){
        const msg={401:'Vuelve a iniciar sesión.',403:'Verifica tu sede con Administración.',
          409:'Esa cédula requiere revisión de Administración. No crees otra ficha.',
          429:'Se alcanzó el límite de consultas. Intenta más tarde o consulta con Administración.'};
        throw Object.assign(new Error(msg[r.status]||errorRed),{controlado:true});
      }
      if(j.cliente===null) return null;
      const c=j.cliente;
      if(!c || !c.id || !c.nombre || c.cedula!==ci) throw new Error(errorRed);
      if(conPerfil && (!c.perfil || typeof c.perfil!=='object' || Array.isArray(c.perfil))) throw new Error(errorRed);
      const ficha={id:c.id,nombre:c.nombre,cedula:ci};
      if(conPerfil){
        for(const [,campos] of grupos) for(const k of Object.keys(campos)){
          if(!(k in ficha) && c.perfil[k]!=null) ficha[k]=c.perfil[k];
        }
        for(const k of ['ref1','ref2']) if(c.perfil[k]) ficha[k]=c.perfil[k];
      }
      return ficha;
    }catch(e){ throw e.controlado?e:new Error(errorRed); }
    finally{ clearTimeout(reloj); }
  }
  let actual=null,espera;
  async function buscar(){
    clearTimeout(espera);
    const campo=el('wz_cli_search'),zona=el('wz_ci_resultado');
    if(!disponible() || window.__pgVistaEquipo || !campo || !zona || WZ.clienteSel || el('wz-overlay')?.style.display==='none')return;
    const ci=normalizar(campo.value);
    if(!ci){_wzCliSearch();return;}
    if(actual?.campo===campo && actual.ci===ci)return;
    const form=WZ, uid=S.currentUser.uid, peticion={campo,ci};
    actual=peticion;
    const vigente=()=>actual===peticion && WZ===form && disponible() && S.currentUser.uid===uid &&
      el('wz_cli_search')===campo && !form.clienteSel && ci===normalizar(campo.value) && el('wz-overlay')?.style.display!=='none';
    zona.textContent='Consultando PAGASI 26…';
    try{
      const c=await consultar(ci,true);
      if(!vigente()) return;
      if(!c){zona.textContent='No se encontró esa cédula. Verifica el número antes de registrar un cliente nuevo.';return;}
      _wzCliBlur();
      const usar=document.createElement('button');
      usar.type='button'; usar.className='btn btn-g'; usar.style.cssText='margin-top:5px;width:100%;white-space:normal';
      zona.textContent='';
      const titular=document.createElement('strong'), contacto=document.createElement('div');
      titular.textContent=c.nombre+' · '+c.cedula;
      contacto.style.cssText='overflow-wrap:anywhere;margin-top:3px';
      contacto.textContent=[c.tel,c.wa && c.wa!==c.tel?'WhatsApp '+c.wa:'',c.email,c.ciudad].filter(Boolean).join(' · ');
      zona.append(titular,contacto);
      usar.textContent='Usar este cliente';
      usar.onclick=function(){
        if(!vigente()) return;
        const local=(S.clientes||[]).find(x=>!x.eliminado && misma(x.id,c.id));
        consultada.set(form,c);
        if(!local) seleccion.set(form,c);
        actual=null;
        _wzCliPick(c.id);
      };
      zona.appendChild(usar);
      mostrarPerfil(zona,c);
    }catch(e){ if(vigente()){actual=null;zona.textContent=e.message;} }
  }
  // Verificar de nuevo antes del alta, también si se escribió la cédula a
  // mano. Un fallo del servicio nunca se interpreta como "cliente nuevo".
  async function verificar(form,edicion){
    const vinculo=elegido(form.clienteSel);
    if(edicion && window._wzBaseEdicion && window._wzBaseEdicion.clientePorCedula){
      if(!vinculo || form.nom!==vinculo.nombre || normalizar(form.ci)!==normalizar(vinculo.cedula))
        throw new Error('La identidad del titular cambió. Vuelve a abrir la solicitud.');
      return vinculo;
    }
    if(!vendedor()) return null;
    if(edicion && !vinculo) return null;
    const ci=normalizar(form.ci);
    const uid=S.currentUser.uid;
    if(guardando.has(form)) return false;
    if(!ci) throw new Error('Verifica la cédula completa del cliente en el paso 1.');
    guardando.add(form);
    try{
      const c=await consultar(ci);
      if(edicion!==window._wzEditando || WZ!==form || ci!==normalizar(form.ci) ||
          !vendedor() || S.currentUser.uid!==uid || el('wz-overlay').style.display==='none') return false;
      if(vinculo){
        if(!c || !misma(c.id,vinculo.id) || c.nombre!==vinculo.nombre || ci!==vinculo.cedula ||
            form.nom.trim()!==c.nombre) throw new Error('La ficha cambió. Verifica con Administración antes de continuar.');
        return c;
      }
      if(!c){
        if(form.clienteSel) throw new Error('La cédula no coincide con el cliente seleccionado. Revisa el paso 1.');
        return null;
      }
      const local=(S.clientes||[]).find(x=>!x.eliminado && misma(c.id,x.id) && normalizar(String(x.cedula))===ci);
      if(local && misma(form.clienteSel,c.id)) return null;
      if(form.clienteSel || String(form.nom||'').trim().toUpperCase()!==c.nombre.toUpperCase())
        throw new Error('La cédula ya tiene ficha. Vuelve al paso 1, escribe la cédula completa en el buscador y confirma al titular.');
      if(!window.confirm('Ya existe '+c.nombre+' · '+ci+'. ¿Vincular esta solicitud a su ficha sin modificarla?')) return false;
      seleccion.set(form,c);
      form.clienteSel=form.wz_cliente_sel=String(c.id); form.nom=form.wz_nom=c.nombre;
      return c;
    }finally{ guardando.delete(form); }
  }
  return {disponible,ayuda,escribir,limpiar,invalidar,elegido,pintar,buscar,verificar,normalizar,
    mostrarSolicitud:(zona,c)=>mostrarPerfil(zona,c,true)};
})();
