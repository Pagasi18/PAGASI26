// Edición de una venta existente. Preparar y confirmar una sola vez, fuera de
// runTransaction: Firestore puede repetir su función si hubo otra escritura.
var EdicionCredito = (function(){
  'use strict';
  const ant = 'Anticipos en concesionarios';
  const identificadores = ['placa','vin','serialMotor','serialChasis'];
  const etiquetas = { placa:'Placa', vin:'VIN', serialMotor:'Serial del motor', serialChasis:'Serial del chasis' };
  const id = v => v == null ? '' : String(v);
  const clave = v => _datoReal(v).toUpperCase().replace(/[^A-Z0-9]/g,'');
  const inicial = p => p.esInicial || p.tipoOperacion === 'inicial_credito' || /^Inicial · /.test(p.concepto||'');
  const vigente = v => v && !v.eliminado;
  const igual = (a,b) => {
    if(a === b) return true;
    if(!a || !b || typeof a!=='object' || typeof b!=='object') return false;
    if(typeof a.isEqual==='function') return a.isEqual(b);
    return Array.isArray(a)===Array.isArray(b) && Object.keys(a).length===Object.keys(b).length &&
      Object.keys(a).every(k=>igual(a[k],b[k]));
  };
  function exigir(ok, texto){
    if(!ok) throw Object.assign(new Error(texto),{edicion:true});
  }
  function centavos(v){
    exigir(v !== null && v !== '' && Number.isSafeInteger(Math.round(Number(v)*100)) && Number(v)>=0,
      'Revisa los montos del plan y de la compra.');
    return Math.round(Number(v)*100);
  }
  const usd = n => '$'+(n/100).toFixed(2);
  const choque = 'Los datos cambiaron. Cierra la edición y vuelve a abrir el crédito.';
  const revisar = 'El pago, el depósito o la compra no tienen una correspondencia única. Administración debe conciliarlos antes de guardar.';
  const ahora = (a,b) => Object.keys(b).reduce((u,k)=>{
    if(b[k]!==undefined && !igual(a[k],b[k])) u[k]=b[k];
    return u;
  },{});
  function unico(filas){
    exigir(filas.length===1,revisar);
    return filas[0];
  }
  function validarModelo(m, pedido, actual){
    const elegido = String(pedido||'').trim();
    if(!m || !elegido || elegido===String(m.modelo||'').trim()) return m && m.modelo || elegido || actual;
    exigir(hasModuleAccess('motos'),'Necesitas permiso de Inventario para corregir el modelo. No se guardó el cambio.');
    return elegido;
  }

  const seriales=['vin','serialMotor','serialChasis'];
  function permisoSede(user,c,n,moto){
    const sede=c.concesionarioId;
    return user && user.rol==='Empleado' && !user.eliminado && !user.suspendido &&
      Array.isArray(user.permisos) && user.permisos.includes('perm_seriales_sede') && user.permisos.includes('creditos') &&
      sede && Array.isArray(user.concesionarios) && user.concesionarios.includes(sede) &&
      (!S.concesionarioActivo || S.concesionarioActivo===sede) && sede===n.concesionarioId &&
      vigente(c) && !c.contratoFirmado && !n.contratoFirmado &&
      ['activo','mora','pendiente_revision'].includes(c.estado) && c.estado===n.estado &&
      vigente(moto) && moto.creditoId===c.id && moto.concesionarioId===sede &&
      id(moto.id)===id(c.motoId) && id(n.motoId)===id(c.motoId);
  }
  function revisarSeriales(c,n,moto,user){
    const cambios=seriales.filter(k=>clave(n[k])!==clave(c[k]));
    if(!cambios.length) return [];
    if(typeof Acceso26!=='undefined' && Acceso26.config(user))
      exigir(Acceso26.especial(user,'seriales'),'Tu perfil no permite corregir seriales.');
    if(user.rol==='Vendedor Concesionario' && c.estado!=='pendiente_revision')
      exigir(false,'La solicitud ya se aprobó. Pide la corrección a Administración.');
    for(const k of cambios){
      exigir(clave(n[k]) || !clave(c[k]) || id(n.motoId)!==id(c.motoId),
        etiquetas[k]+': no se puede sustituir un serial por un valor vacío.');
      if(moto && !hasModuleAccess('motos')){
        exigir(permisoSede(user,c,n,moto),etiquetas[k]+' de '+c.id+': solo puedes corregirlo con permiso de Motocicletas o de seriales para un crédito sin firmar de tu sede.');
      }
    }
    return cambios;
  }
  function validarPasoMoto(c,form){
    if(!c) return;
    const n=Object.assign({},c,{motoId:form.motoInvId||c.motoId,concesionarioId:form.concesionarioId||c.concesionarioId});
    if(!n.motoId) return;
    const m=local('motos',n.motoId);
    for(const k of seriales) n[k]=form[k] || (id(n.motoId)===id(c.motoId)?c[k]:m && m[k]);
    revisarSeriales(c,n,m,S.currentUser);
  }

  // Un pago dividido conserva sus cuentas y referencias. La persona que
  // verificó los soportes elige los importes, sin prorrateos automáticos.
  function repartir(pagos, objetivo, pedir){
    const importes = pagos.map(p=>centavos(p.monto));
    if(importes.reduce((a,b)=>a+b,0)===objetivo) return importes;
    exigir(pagos.length>0,revisar);
    if(pagos.length===1) return [objetivo];
    let resto=objetivo;
    for(let i=0;i<pagos.length-1;i++){
      const p=pagos[i];
      const respuesta=pedir('Inicial dividida · '+p.parteInicial+' · '+(p.cuenta||p.metodo)+
        '\nTotal '+usd(objetivo)+'. Indica el importe comprobado de esta parte en USD. El resto irá a la última parte.',String(p.monto));
      if(respuesta===null) return null;
      const monto=respuesta.trim().replace(',','.');
      exigir(/^\d+(\.\d{1,2})?$/.test(monto) && centavos(monto)>0 && centavos(monto)<resto,
        'Revisa el reparto. Cada parte debe ser positiva y juntas deben sumar la inicial.');
      importes[i]=centavos(monto);
      resto-=importes[i];
    }
    importes[importes.length-1]=resto;
    return importes;
  }

  // Aplicar las cuotas ya pagadas al calendario nuevo, sin reescribir
  // abonos, referencias, fechas de cobro ni importes de cuotas históricas.
  function calendario(c,pagos,hoy,anterior){
    const abonos=pagos.filter(p=>!inicial(p));
    const r=CreditoLedger.generarEstadoCredito(c,abonos,{today:hoy,diasGracia:0});
    const ingresado=CreditoLedger.pagosAplicables(c.id,abonos).reduce((s,p)=>s+centavos(p.monto),0);
    // Un crédito importado puede traer cuotas cubiertas sin sus comprobantes
    // individuales. Nunca convertir esas cuotas en deuda al cambiar el plan.
    const historial=(anterior.pagosRegistrados||[]).reduce((s,a)=>s+centavos(a.montoPagado),0);
    exigir(historial<=ingresado && (!anterior.pagado ||
      CreditoLedger.generarEstadoCredito(anterior,abonos,{today:hoy}).cuotasPagadas>=Number(anterior.pagado)),
      'Faltan pagos para reconstruir las cuotas ya cubiertas. Revisa el historial antes de cambiar el plan.');
    exigir(centavos(r.totalPagado)===ingresado && r.totalCuotas>0 &&
      centavos(r.saldoPendiente+r.totalPagado)===centavos(c.total),
      'El plan no cubre exactamente los pagos y cargos existentes. Revisa el plazo, la cuota y los cargos.');
    const estado=r.estado==='completado'?'completado':r.moraDias>(PLAN.diasGracia==null?5:PLAN.diasGracia)?'mora':'activo';
    const u={pagado:r.cuotasPagadas,saldoProxCuota:r.saldoProxCuota,estado:estado,mora:r.moraDias,
      fechaCompletado:estado==='completado'?(c.fechaCompletado||hoy):null,
      pagosRegistrados:r.aplicaciones.map(a=>({cuota:a.cuota,montoPagado:a.monto,fecha:a.fecha,pagoId:a.pagoId,tipo:a.tipo}))};
    if(r.moraDias>0) u.tuvoMoraHistorica=true;
    if(typeof _notaCobranzaSeLimpia==='function' && _notaCobranzaSeLimpia(c,u.pagado,r.totalCuotas,estado)) u.cobranzaStatus='';
    return u;
  }

  function impacto(c,n){
    const cambia=k=>id(c[k])!==id(n[k]);
    const importes=['ini','fin','precioBaseReal','precio'].some(k=>centavos(c[k]||0)!==centavos(n[k]||0));
    const sede=cambia('concesionarioId'), fecha=cambia('fecha'), unidad=cambia('motoId');
    const plan=['cuotaQ','totalCuotas','total','plazo'].some(k=>centavos(c[k]||0)!==centavos(n[k]||0));
    const descripcion=cambia('modelo') || cambia('vin');
    return {importes,sede,fecha,unidad,plan,descripcion,
      caja:importes||sede||fecha, compra:importes||sede||fecha||descripcion||unidad};
  }

  // La compra automática de la solicitud usa dos fuentes: el dinero de la
  // inicial y el saldo de la sede. Una compra previa de stock es independiente.
  function preparar(o,datos){
    const {c,u,sello,user}=o, n=Object.assign({},c,u), f=impacto(c,n);
    const pendiente=c.estado==='pendiente_revision', admin=['Administrador','admin'].includes(user.rol);
    const cambios=[], avisos=[], eventos=[], depositos=[];
    const quien=user.nombre||user.email||'Administrador';
    const evento=(accion,modulo,target,detalle)=>eventos.push({accion,modulo,target:id(target),detalle});
    const editar=(col,doc,patch)=>{
      const delta=ahora(doc,patch);
      if(Object.keys(delta).length) cambios.push({col,doc,delta});
    };
    const ajustar=(col,doc,monto,extras)=>{
      const patch=Object.assign({},extras);
      if(monto!==centavos(doc.monto)){
        exigir(!doc.montoBs && (!doc.moneda || doc.moneda==='USD'),
          'Este registro incluye otra moneda. Revisa el importe original y la tasa en Administración.');
        Object.assign(patch,{monto:monto/100,montoAnterior:doc.monto});
      }
      if(f.fecha && doc.fecha===c.fecha) patch.fecha=n.fecha;
      if(Object.keys(ahora(doc,patch)).length) editar(col,doc,Object.assign(patch,
        {editadoEn:sello.iso,editadoPor:quien,editadoDesde:'credito'}));
    };
    const moto=datos.moto, previa=datos.previa;
    const propia=!!(moto && (moto.creadaEnCredito===c.id || (!f.unidad && c.motoCreadaEnSolicitud)));
    exigir(!c.eliminado && (o.corta || (!c.contratoFirmado && ['activo','mora','pendiente_revision'].includes(c.estado))),
      'El crédito ya está firmado o cerrado. Revisa su estado antes de editarlo.');
    if(f.caja && (!pendiente || propia)) exigir(admin,'Solo Administración puede cambiar importes, fechas o sedes que afectan la caja.');
    if(f.importes) exigir(centavos(n.ini)+centavos(n.fin)===centavos(n.precioBaseReal) && centavos(n.fin)>0,
      'La inicial más el financiamiento deben coincidir con el precio de la moto y dejar saldo por financiar.');
    if(f.sede) exigir(n.concesionarioId,'Selecciona la sede correcta.');
    if(f.fecha){
      exigir(!c.contratoFirmado && !c.eliminado && ['activo','mora','pendiente_revision'].includes(c.estado),
        'Una fecha con contrato firmado o crédito cerrado requiere revisión de Administración.');
      exigir(/^\d{4}-\d{2}-\d{2}$/.test(n.fecha) && n.fecha<=sello.fecha,'Revisa la fecha del crédito.');
      exigir(c.estado===n.estado,'Modifica la fecha por separado. El estado se recalcula según las cuotas y los pagos.');
      if(typeof _contratoVersionDe==='function' && (_contratoVersionDe(c)!==_contratoVersionDe(n) ||
         (_contratoVersionDe(c)==='ga' && typeof _gaVarianteDe==='function' && _gaVarianteDe(c)!==_gaVarianteDe(n))))
        avisos.push('La nueva fecha cambia el formato del contrato sin firmar. Revisa la vista previa antes de imprimirlo.');
      avisos.push('También cambiará la fecha de los movimientos automáticos de la venta que coincidan con el día original. Las cuotas cobradas conservan su fecha.');
    }
    if(f.unidad && previa){
      exigir(!c.motoCreadaEnSolicitud && previa.creadaEnCredito!==c.id,
        'Esta moto tiene una compra propia del crédito. Verifica la unidad y su compra en Inventario antes de sustituirla.');
      exigir((!previa.creditoId || id(previa.creditoId)===c.id) && !previa.eliminado &&
        !(S.creds||[]).some(x=>x.id!==c.id && id(x.motoId)===id(previa.id) && esCreditoVigenteParaInventario(x)),choque);
      editar('motos',previa,{estado:'disponible',cliente:null,creditoId:null});
    }
    if(n.motoId) exigir(vigente(moto),'No se encontró la moto vinculada. Revisa Inventario.');
    if(moto && propia) exigir(!moto.creadaEnCredito || moto.creadaEnCredito===c.id,revisar);
    if(propia && !f.importes && (f.plan || f.caja)){
      exigir(centavos(moto.ini)===centavos(c.ini) && centavos(moto.fin)===centavos(c.fin),
        'La compra anterior y el crédito ya tienen importes distintos. Administración debe verificar los soportes antes de cambiar el plan.');
    }
    if(!moto && f.caja) exigir(!c.motoCreadaEnSolicitud && !c.motoPendiente,'Falta la moto de la venta. Verifica el vínculo en Inventario.');
    const modeloCambia=moto && n.modelo!==moto.modelo;
    if(moto && !o.corta){
      const nuevosSeriales=revisarSeriales(c,n,moto,user);
      if(nuevosSeriales.length){
        evento('seriales_corregidos','creditos',c.id,{motoId:moto.id,campos:nuevosSeriales,
          antes:Object.fromEntries(nuevosSeriales.map(k=>[k,c[k]||''])),
          ahora:Object.fromEntries(nuevosSeriales.map(k=>[k,n[k]||'']))});
      }
      exigir(!moto.creditoId || id(moto.creditoId)===c.id,'La moto ya está vinculada a otro crédito.');
      if(f.unidad) exigir(moto.estado==='disponible' && !moto.creditoId,'La moto seleccionada ya no está disponible.');
      const otros=(S.creds||[]).filter(x=>x.id!==c.id && id(x.motoId)===id(moto.id) && esCreditoVigenteParaInventario(x));
      exigir(!otros.length,'La misma moto está en otro crédito ('+otros.map(x=>x.id).join(', ')+'). Revisa Inventario.');
      const m={creditoId:c.id,cliente:n.cli||null,estado:'financiada'};
      if(f.sede || f.unidad) m.concesionarioId=n.concesionarioId;
      if(f.sede) evento('moto_sigue_al_credito','motos',moto.id,{credito:c.id,antes:moto.concesionarioId||'',ahora:n.concesionarioId});
      if(modeloCambia){
        exigir(hasModuleAccess('motos'),'Necesitas permiso de Inventario para corregir el modelo.');
        Object.assign(m,{modelo:n.modelo,modeloAnterior:moto.modelo||'',modeloCorregidoEn:sello.iso,
          modeloCorregidoPor:quien,modeloCorregidoDesde:c.id});
        evento('moto_modelo_corregido','motos',moto.id,{credito:c.id,antes:moto.modelo||'',ahora:n.modelo});
        avisos.push('Confirma en el acta que la moto '+motoNum(moto)+' es '+n.modelo+' (antes '+(moto.modelo||'sin modelo')+').');
      }
      for(const k of ['marca','color','anio','gpsNum',...identificadores]){
        const toca=k==='placa'?o.placa:clave(n[k])!==clave(c[k]);
        if(!toca || !clave(n[k])) continue;
        if(identificadores.includes(k)){
          if(f.unidad && clave(n[k])===clave(moto[k])) continue;
          const duplicada=(S.motos||[]).some(x=>vigente(x)&&id(x.id)!==id(moto.id)&&clave(x[k])===clave(n[k])) ||
            (S.creds||[]).some(x=>x.id!==c.id&&esCreditoVigenteParaInventario(x)&&clave(x[k])===clave(n[k]));
          exigir(!duplicada,etiquetas[k]+' ya figura en otra moto o crédito. Revisa Inventario antes de guardar.');
          if(clave(n[k])===clave(moto[k])) continue;
          if(k==='placa'){
            if(placaClave(moto.placa)) Object.assign(m,placaRastro(moto.placa,'crédito '+c.id),{placaCorregidaEn:sello.iso});
            evento('placa_corregida','motos',moto.id,{credito:c.id,antes:moto.placa||'',ahora:n.placa,desde:'solicitud'});
          } else {
            avisos.push(etiquetas[k]+' en Inventario: '+(moto[k]||'sin dato')+' → '+n[k]+'. Verifica el acta.');
          }
        }
        m[k]=n[k];
      }
      if(placaClave(c.placa)!==placaClave(n.placa)) evento('placa_corregida','creditos',c.id,{antes:c.placa||'',ahora:n.placa||'',desde:'Editar solicitud'});
      if(f.importes || f.plan || f.unidad){
        const total=Math.round((n.total-CreditoLedger.cargosTotal(n))*100)/100;
        Object.assign(m,{ini:n.ini,fin:n.fin,cuotaQ:n.cuotaQ,cuotaM:n.cuotaM,total,plazo:n.plazo,totalCuotas:n.totalCuotas,
          totalPagado:Math.round((Number(n.ini)+total)*100)/100,planModo:n.planModo});
        if(propia) Object.assign(m,{precio:n.precioBaseReal,precioBaseReal:n.precioBaseReal});
        if(typeof planCatalogoCampos==='function') Object.assign(n,planCatalogoCampos(n.precioBaseReal,n.ini,n.plazo,n.cuotaQ));
      }
      editar('motos',moto,m);
    }

    const pagos=datos.pagos, iniciales=pagos.filter(p=>vigente(p)&&inicial(p))
      .sort((a,b)=>parseInt(a.parteInicial,10)-parseInt(b.parteInicial,10));

    const movs=datos.movimientos.filter(vigente);
    if(!pendiente && (f.importes || f.fecha || f.plan) && ['activo','mora'].includes(c.estado)){
      Object.assign(n,calendario(n,pagos,sello.fecha,c));
      if(n.pagado!==c.pagado && pagos.some(p=>!inicial(p)&&vigente(p)))
        avisos.push('Cuotas cubiertas con los abonos existentes: '+n.pagado+'. Saldo de la próxima: '+usd(centavos(n.saldoProxCuota))+'.');
    }
    if(f.compra && (propia || !pendiente)){
      const activos=datos.egresos.filter(vigente);
      const retiros=movs.filter(d=>d.tipoOperacion==='compra_moto' && id(d.motoIdRef)===id(n.motoId));
      const compra=propia && (activos.length || retiros.length || !pendiente);
      const partes=pendiente ? [{cuenta:c.inicialCuenta,monto:c.ini}] : iniciales;
      const ajusta=f.caja;
      if(!pendiente){
        exigir(iniciales.every(p=>p.estado==='confirmado'),revisar);
        exigir(!ajusta || iniciales.length || (!centavos(n.ini)&&!centavos(c.ini)),revisar);
        if(iniciales.length>1 || iniciales.some(p=>p.parteInicial) || (c.inicialPartes||[]).length>1){
          exigir(iniciales.length>1 && (c.inicialPartes||[]).length===iniciales.length &&
            iniciales.every((p,i)=>p.parteInicial===(i+1)+' de '+iniciales.length &&
              c.inicialPartes[i].cuenta===(p.cuenta||p.metodo) && centavos(c.inicialPartes[i].monto)===centavos(p.monto)),revisar);
        }
      }
      const importes=partes.map(p=>centavos(p.monto));
      const cobrado=importes.reduce((s,v)=>s+v,0);
      const corrige=centavos(n.ini||0)!==centavos(c.ini||0);
      exigir(!ajusta || corrige || cobrado===centavos(c.ini),
        'La inicial ya tenía una diferencia. Confirma el monto recibido con Administración antes de modificar el plan.');
      const nuevos=corrige?repartir(partes,centavos(n.ini),o.pedir):importes;
      if(!nuevos) return null;
      if(corrige && !pendiente){
        avisos.push('Inicial recibida. Confirma el comprobante antes de sustituir el importe del pago y su depósito.');
        if(n.inicialPartes && n.inicialPartes.length){
          n.inicialPartes=n.inicialPartes.map((p,i)=>Object.assign({},p,{monto:nuevos[i]/100}));
        }
      }
      const usados=new Set();
      const linea=(mov,valor,esAnt)=>{
        exigir(mov.tipo==='retiro' && !mov.reversoCreado && !usados.has(mov.id),revisar);
        const eg=unico(activos.filter(e=>id(e.id)===id(mov.conceptoEgreso)));
        exigir(eg.origenAuto==='compra_moto' && centavos(mov.monto)===centavos(eg.monto) && eg.fecha===mov.fecha &&
          (esAnt || eg.forma===mov.cuentaOrigen),revisar);
        usados.add(mov.id);
        const pu={},mu={};
        if(esAnt && f.sede){
          mu.concesionarioId=n.concesionarioId;
          pu.forma=_mpagoNombreCuenta('ANT:'+n.concesionarioId);
        }
        if(f.descripcion){
          const parte=(String(eg.concepto||'').match(/ \(parte \d+\/\d+\)$/)||[''])[0];
          pu.concepto='Compra de moto · '+(n.modelo||'')+(n.vin?' · VIN '+n.vin:'')+' ('+motoNum(moto)+')'+parte;
          mu.concepto='Egreso · '+pu.concepto;
        }
        ajustar('egresos',eg,valor,pu);
        ajustar('movimientos',mov,valor,mu);
      };
      partes.forEach((p,i)=>{
        const cuenta=p.cuenta||p.metodo;
        if(!pendiente){
          const dep=unico(movs.filter(d=>d.conceptoPago===p.id));
          depositos.push(dep.id);
          exigir(cuenta && dep.tipo==='deposito' && (!dep.creditoId || dep.creditoId===c.id) &&
            (!dep.conceptoCredito || dep.conceptoCredito===c.id) && dep.fecha===p.fecha &&
            centavos(dep.monto)===importes[i] && dep.cuentaDestino===cuenta && !dep.reversoCreado,revisar);
          if(f.fecha && p.fecha!==c.fecha) avisos.push('El pago del '+p.fecha+' y su depósito conservan esa fecha.');
          if(corrige) avisos.push((p.parteInicial||'Pago')+' · '+cuenta+' · '+p.fecha+': '+usd(importes[i])+' → '+usd(nuevos[i]));
          const deposito={};
          if(f.descripcion) deposito.concepto='Inicial · '+n.cli+' · '+n.id+' ('+(n.modelo||'')+')'+(p.parteInicial?' · parte '+p.parteInicial:'');
          if(f.sede && dep.concesionarioId) deposito.concesionarioId=n.concesionarioId;
          ajustar('pagos',p,nuevos[i],f.sede?{concesionarioId:n.concesionarioId}:{});
          ajustar('movimientos',dep,nuevos[i],deposito);
        }
        if(compra && (importes[i] || nuevos[i] || retiros.some(r=>r.cuentaOrigen===cuenta))){
          const retiro=unico(retiros.filter(r=>r.cuentaOrigen===cuenta && centavos(r.monto)===importes[i] && !usados.has(r.id)));
          linea(retiro,nuevos[i],false);
        }
      });
      if(compra){
        const anticipo=unico(retiros.filter(r=>r.cuentaOrigen===ant));
        exigir(anticipo.concesionarioId===c.concesionarioId && activos.length===retiros.length &&
          new Set(retiros.map(r=>id(r.conceptoEgreso))).size===retiros.length,revisar);
        const anterior=centavos(anticipo.monto);
        exigir(centavos(moto.ini)===cobrado && centavos(moto.fin)===anterior &&
          anterior+cobrado===centavos(moto.precioBaseReal||moto.precio),revisar);
        const nuevo=f.importes?centavos(n.fin):anterior;
        if(f.sede || nuevo!==anterior) avisos.push('Descuento del anticipo de la sede: '+usd(anterior)+' → '+usd(nuevo)+'. Se actualizarán también los egresos y retiros de la moto.');
        linea(anticipo,nuevo,true);
        exigir(retiros.length===usados.size,revisar);
      }
    }
    if(n.wizardDraft && !o.corta){
      n.wizardDraft=Object.assign({},n.wizardDraft,{motoModelo:n.modelo,motoInvId:n.motoId,
        ini:n.ini,precio:n.precio,precioBaseReal:n.precioBaseReal,cuota:n.cuotaQ,plazo:n.plazo});
      for(const [campo,alias] of [['vin','wz_vin'],['serialMotor','wz_serial_motor'],['serialChasis','wz_serial_chasis']]){
        n.wizardDraft[campo]=n.wizardDraft[alias]=n[campo]||'';
      }
      if(n.inicialPartes && n.inicialPartes.length>1) n.wizardDraft.iniExtras=n.inicialPartes.slice(1);
    }
    const resumen=doc=>({ini:doc.ini,fin:doc.fin,precioBaseReal:doc.precioBaseReal,cuotaQ:doc.cuotaQ,
      totalCuotas:doc.totalCuotas,fecha:doc.fecha,modelo:doc.modelo,motoId:doc.motoId,sede:doc.concesionarioId});
    editar('creditos',c,n);
    const ajustes=cambios.filter(t=>['pagos','egresos','movimientos'].includes(t.col)).map(t=>
      ({coleccion:t.col,id:t.doc.id,antes:t.doc.monto,ahora:t.delta.monto==null?t.doc.monto:t.delta.monto}));
    const retiro=movs.find(m=>m.cuentaOrigen===ant && m.tipoOperacion==='compra_moto');
    evento('credito_editado','creditos',c.id,{antes:resumen(c),ahora:resumen(n),ajustes,
      pagoIds:iniciales.map(p=>p.id),depositoIds:depositos,motoDoc:id(n.motoId),anticipoId:retiro?retiro.id:null});
    return {n,cambios,eventos,avisos};
  }

  const bolsa={creditos:'creds',clientes:'clientes',motos:'motos',pagos:'pagos',egresos:'egresos',movimientos:'movimientos'};
  const local=(col,key)=>(S[bolsa[col]]||[]).find(r=>id(r.id)===id(key));
  const ref=(col,key)=>db.collection(col).doc(id(key));

  // Las consultas por vínculo se hacen contra el servidor. La transacción
  // relee sus documentos antes de escribir y rechaza una vista desactualizada.
  async function cargar(o){
    const {c,u}=o, n=Object.assign({},c,u), f=impacto(c,n);
    const pendientes=c.estado==='pendiente_revision';
    const lee=async(col,k,v)=>{
      if(!db) return (S[bolsa[col]]||[]).filter(d=>id(d[k])===id(v));
      const tipos=k==='motoIdRef' && /^\d+$/.test(id(v))?[Number(v),id(v)]:null;
      const s=await db.collection(col).where(k,tipos?'in':'==',tipos||v).get({source:'server'});
      return s.docs.map(d=>{
        const obj=d.data();
        exigir(id(obj.id)===d.id,revisar);
        return obj;
      });
    };
    const copiaMoto=k=>k && local('motos',k) && Object.assign({},local('motos',k));
    const moto=copiaMoto(n.motoId);
    if(!o.corta && moto) revisarSeriales(c,n,moto,o.user);
    const previa=f.unidad && copiaMoto(c.motoId);
    if(f.unidad && c.motoId) exigir(previa,choque);
    const propia=moto && (moto.creadaEnCredito===c.id || (!f.unidad && c.motoCreadaEnSolicitud));
    if(pendientes && propia && f.compra && o.user.rol==='Vendedor Concesionario')
      exigir(false,'Pide a Administración revisar la compra de esta moto antes de modificar la solicitud.');
    const [pagos,egresos,retiros]=await Promise.all([
      (f.compra||f.plan) && !pendientes ? lee('pagos','cred',c.id):[],
      propia && f.compra ? lee('egresos','motoIdRef',moto.id):[],
      propia && f.compra ? lee('movimientos','motoIdRef',moto.id):[]
    ]);
    const depositos=f.compra?await Promise.all(pagos.filter(p=>vigente(p)&&inicial(p)).map(p=>lee('movimientos','conceptoPago',p.id))):[];
    const movimientos=[...new Map(retiros.concat(...depositos).map(d=>[d.id,d])).values()];
    return {moto,previa,pagos,egresos, movimientos};
  }
  function comprobar(actual,doc,campos){
    exigir(actual && campos.every(k=>igual(actual[k],doc[k])),choque);
  }
  function transaccion(o,d,plan){
    const {c,user,sello,cliente,clienteAntes,catalogo}=o;
    const logs=plan.eventos.map(e=>{
      const destino=db.collection('logs').doc();
      return {destino,valor:{id:destino.id,timestamp:sello.iso,uid:user.uid,userName:user.nombre||user.email||'',
        userEmail:user.email||'',action:e.accion,modulo:e.modulo,target:e.target,detalle:JSON.parse(JSON.stringify(e.detalle))}};
    });
    const principal=logs[logs.length-1].destino.id;
    const cred=plan.cambios.find(t=>t.col==='creditos');
    if(cred) cred.delta.edicionId=principal;
    const lecturas=new Map();
    function agregar(col,doc,campos){
      if(!doc) return;
      const destino=ref(col,doc.id);
      lecturas.set(destino.path,{destino,doc,campos});
    }
    agregar('creditos',c,[...new Set(['id','estado','eliminado','contratoFirmado','edicionId','ini','fin','precioBaseReal','cuotaQ',
      'totalCuotas','fecha','pagado','pagosRegistrados','cargos','total','cuota','plazo','motoCreadaEnSolicitud','motoId','concesionarioId','clienteId','modelo',...Object.keys(cred?cred.delta:{})])]);
    agregar('motos',d.moto);
    agregar('motos',d.previa);
    d.pagos.forEach(p=>agregar('pagos',p));
    d.egresos.forEach(e=>agregar('egresos',e));
    d.movimientos.forEach(m=>agregar('movimientos',m));
    const clienteDelta=cliente && ahora(clienteAntes||{},cliente);
    return db.runTransaction(async tx=>{
      await Promise.all(Array.from(lecturas.values(),async l=>{
        const snap=await tx.get(l.destino);
        const actual=snap.data();
        if(l.campos) comprobar(actual,l.doc,l.campos);
        else exigir(igual(actual,l.doc),choque);
      }));
      if(plan.eventos.some(e=>e.accion==='seriales_corregidos') && !hasModuleAccess('motos')){
        const actual=(await tx.get(ref('usuarios',user.uid))).data();
        exigir(permisoSede(actual,c,plan.n,d.moto),'Cambió el permiso de seriales o la sede. Vuelve a abrir el crédito.');
      }
      if(cliente){
        const snap=await tx.get(ref('clientes',cliente.id));
        if(clienteAntes) comprobar(snap.data(),clienteAntes,Object.keys(clienteDelta).filter(k=>k!=='score_indexa'));
        else exigir(!snap.exists,choque);
      }
      if(catalogo){
        const cat=await tx.get(ref('config','catalogo'));
        exigir(igual((cat.data()||{}).items||[],catalogo.antes),choque);
      }
      exigir(o.vigente(),choque);
      for(const t of plan.cambios) tx.update(ref(t.col,t.doc.id),t.delta);
      if(cliente && Object.keys(clienteDelta).length) tx.set(ref('clientes',cliente.id),clienteDelta,{merge:true});
      if(catalogo) tx.set(ref('config','catalogo'),{items:catalogo.items,version:3},{merge:true});
      logs.forEach(l=>tx.set(l.destino,l.valor));
    });
  }
  function reflejar(o,plan){
    for(const {col,doc,delta} of plan.cambios){
      const fila=local(col,doc.id);
      if(fila) Object.assign(fila,delta);
      const actual=Object.assign({},doc,delta);
      if(col==='motos' && db) upsertMotoCache(actual);
      if(!db){
        // Adaptador del simulador sin Firestore.
        if(col==='creditos') DB.updateCred(doc.id,delta);
        else DB[{motos:'saveMoto',movimientos:'saveMovimiento',pagos:'savePago',egresos:'saveEgreso'}[col]](actual);
      }
    }
    if(o.cliente){
      const fila=local('clientes',o.cliente.id);
      if(fila) Object.assign(fila,ahora(o.clienteAntes||{},o.cliente));
      else S.clientes.push(o.cliente);
      if(!db) DB.saveCliente(o.cliente);
    }
    if(o.catalogo){
      CATALOGO.push(o.catalogo.items[o.catalogo.items.length-1]);
      try{ localStorage.setItem('pagasi_catalogo_config',JSON.stringify(CATALOGO)); }catch(e){}
    }
    for(const e of plan.eventos){
      if(!db) logActividad(e.accion,e.modulo,e.target,e.detalle);
      if(e.accion==='placa_corregida' && e.modulo==='motos')
        toast('Placa '+e.detalle.ahora+': quedó también en la ficha de la moto '+motoNum({id:e.target})+(e.detalle.antes?' (antes '+e.detalle.antes+')':''),'success');
    }
  }
  async function guardar(opts){
    const user=S.currentUser||{};
    const o=Object.assign({user,pedir:(txt,def)=>window.prompt(txt,def)},opts);
    exigir(db || (!FIREBASE_READY && !auth),'No hay conexión para confirmar la operación.');
    if(user.rol==='Vendedor Concesionario'){
      exigir(o.c.estado==='pendiente_revision','La solicitud ya se aprobó. Pide la corrección a Administración.');
    }
    if(!o.corta && o.c.motoId && !hasModuleAccess('motos')){
      exigir(id(o.c.motoId)===id(o.u.motoId===undefined?o.c.motoId:o.u.motoId),'Para cambiar de unidad pide ayuda a Motocicletas.');
    }
    const datos=await cargar(o);
    if(!o.vigente()) return false;
    const plan=preparar(o,datos);
    if(!plan) return false;
    const difs=_wzDiffSensible(o.c,plan.n);
    if(o.c.fecha!==plan.n.fecha) difs.push({etiqueta:'Fecha',antes:o.c.fecha,ahora:plan.n.fecha});
    if(id(o.c.motoId)!==id(plan.n.motoId)) difs.push({etiqueta:'Moto de inventario',antes:o.c.motoId,ahora:plan.n.motoId});
    if((difs.length || plan.avisos.length) && !_wzConfirmarCambios(difs,o.c.id,plan.avisos)) return false;
    if(!o.vigente()) return false;
    if(db) await transaccion(o,datos,plan);
    try{ reflejar(o,plan); }
    catch(e){ console.error('Refrescar edición',e); toast('Se guardó en el servidor. Recarga la página para ver todos los cambios.','info'); }
    return true;
  }
  function error(e,credito){
    // Solo el motivo y la referencia. Nunca enviar formularios ni datos del cliente.
    if(credito && typeof logActividad==='function') logActividad('edicion_no_confirmada','creditos',credito,
      {motivo:e.edicion?String(e.message).split(':')[0].slice(0,150):(e.code||'sin_codigo')});
    const texto=e.edicion?e.message:e.code==='permission-denied'?
      'Revisa los permisos o si hay un pago reservado para facturación.':'Revisa tu conexión y vuelve a abrir el crédito antes de reintentar.';
    alert('No se pudo confirmar la edición completa. '+texto);
  }
  return {guardar,preparar,validarModelo,validarPasoMoto,error};
})();
