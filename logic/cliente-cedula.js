// Identidad mínima, privada del formulario abierto. Las fichas de otra sede
// no se agregan a S.clientes, a sus búsquedas locales ni a su caché.
var ClienteCedula = (function(){
  'use strict';
  const seleccion = new WeakMap();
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
  function texto(){
    return '<button type="button" id="wz_ci_buscar" class="btn btn-p" style="flex:none;min-height:40px;padding:8px 12px" onclick="ClienteCedula.buscar()">Buscar cédula</button>';
  }
  function ayuda(){
    return '<div id="wz_ci_resultado" role="status" aria-live="polite" style="font-size:12px;color:var(--ink2);line-height:1.5;margin-top:7px">'+pista+'</div>';
  }
  const pista='Por nombre ves tu sede. Para buscar en todo PAGASI 26, escribe la cédula completa y pulsa Buscar cédula.';
  function limpiar(){
    seleccion.delete(WZ);
    invalidar();
  }
  function invalidar(){
    const zona=el('wz_ci_resultado');
    if(zona) zona.textContent=pista;
    const b=el('wz_ci_buscar');
    if(b){ b.disabled=false; b.textContent='Buscar cédula'; }
    actual=null;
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
    const b=el('wz_ci_buscar'), estado=el('wz_ci_resultado');
    if(b){
      b.style.display=WZ.clienteSel?'none':'';
      const campo=el('wz_cli_search');
      campo.oninput=function(){ invalidar(); _wzCliSearch(); };
      campo.onkeydown=function(e){
        if(e.key==='Enter' && !e.isComposing){ e.preventDefault(); buscar(); }
      };
    }
    if(estado && WZ.clienteSel) estado.textContent=c?'Cliente vinculado. Confirma con él los datos de esta solicitud. Su ficha original se conserva.':'Cliente de tu sede.';
    if(c){
      for(const campo of ['wz_nom','wz_ci']) if(el(campo)) el(campo).readOnly=true;
      const chip=el('wz_cli_chip');
      if(chip && window._wzEditando) chip.querySelector('button').style.display='none';
    }
  }
  const errorRed='No se pudo verificar la cédula. Revisa la conexión y vuelve a intentarlo.';
  async function consultar(ci){
    const sesion=auth && auth.currentUser;
    if(!sesion || sesion.uid!==S.currentUser.uid) throw new Error('Vuelve a iniciar sesión para verificar la cédula.');
    const ctrl=new AbortController();
    const reloj=setTimeout(()=>ctrl.abort(),15000);
    try{
      const token=await sesion.getIdToken();
      const r=await fetch(WA_URL_EQUIPO,{method:'POST',cache:'no-store',signal:ctrl.signal,
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({accion:'clientePorCedula',cedula:ci})});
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
      return {id:c.id,nombre:c.nombre,cedula:ci};
    }catch(e){ throw e.controlado?e:new Error(errorRed); }
    finally{ clearTimeout(reloj); }
  }
  let actual=null;
  async function buscar(){
    const campo=el('wz_cli_search'), b=el('wz_ci_buscar'), zona=el('wz_ci_resultado');
    if(!disponible() || !b || !campo || !zona || b.disabled || WZ.clienteSel) return;
    _wzCliBlur();
    const ci=normalizar(campo.value);
    if(!ci){ zona.textContent='Escribe la cédula completa, por ejemplo V-12345678 o E-12345678.'; return; }
    const form=WZ, uid=S.currentUser.uid, peticion={};
    actual=peticion;
    const vigente=()=>actual===peticion && WZ===form && disponible() && S.currentUser.uid===uid &&
      el('wz_ci_buscar')===b && !form.clienteSel && ci===normalizar(campo.value) && el('wz-overlay').style.display!=='none';
    b.disabled=true; b.textContent='Buscando…'; zona.textContent='Consultando PAGASI 26…';
    try{
      const c=await consultar(ci);
      if(!vigente()) return;
      if(!c){zona.textContent='No se encontró esa cédula. Verifica el número antes de registrar un cliente nuevo.';return;}
      const usar=document.createElement('button');
      usar.type='button'; usar.className='btn btn-g'; usar.style.cssText='margin-top:5px;width:100%;white-space:normal';
      zona.textContent=c.nombre+' · '+c.cedula;
      usar.textContent='Usar este cliente';
      usar.onclick=function(){
        if(!vigente()) return;
        const local=(S.clientes||[]).find(x=>!x.eliminado && misma(x.id,c.id));
        if(!local) seleccion.set(form,c);
        actual=null;
        _wzCliPick(c.id);
      };
      zona.appendChild(usar);
    }catch(e){ if(vigente()) zona.textContent=e.message; }
    finally{ if(actual===peticion){b.disabled=false; b.textContent='Buscar cédula';} }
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
        throw new Error('La cédula ya tiene ficha. Vuelve al paso 1, pulsa Buscar cédula y confirma al titular.');
      if(!window.confirm('Ya existe '+c.nombre+' · '+ci+'. ¿Vincular esta solicitud a su ficha sin modificarla?')) return false;
      seleccion.set(form,c);
      form.clienteSel=form.wz_cliente_sel=String(c.id); form.nom=form.wz_nom=c.nombre;
      return c;
    }finally{ guardando.delete(form); }
  }
  return {disponible,texto,ayuda,limpiar,invalidar,elegido,pintar,buscar,verificar,normalizar};
})();
