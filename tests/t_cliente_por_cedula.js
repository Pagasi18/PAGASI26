// Pruebas del servicio con registros ficticios. Ninguna conexión a producción.
const assert = require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm');
const { normalizar, variantes, buscar } = require('../functions/lib/cliente-cedula');
const ok=(mensaje,v)=>{assert(v,mensaje);console.log('OK   '+mensaje);};
function base(filas){
  let contador;
  const lecturas=[];
  const db={
    collection(nombre){
      lecturas.push(nombre);
      if(nombre==='limitesConsultaCedula') return {doc:uid=>({uid})};
      assert.equal(nombre,'clientes');
      return {where(k,op,vs){
        assert.equal(k,'cedula');assert.equal(op,'in');assert(vs.length<=30);
        return {select(...campos){
          assert.deepEqual(campos.slice(0,4),['id','nombre','cedula','eliminado']);
          if(campos.length>4){
            for(const clave of ['tel','wa','fecha_nacimiento','ingreso','fiador_ci','ref1.nom','ref2.tel','dir','cashea_nivel'])
              assert(campos.includes(clave),clave);
            assert(!campos.some(k=>/^(documentos|contratos|pagos|notas|score|aml_|ref[12]$|concesionarioId)/.test(k)));
          }
          return {get:async()=>({docs:filas.filter(x=>vs.includes(x.cedula)).map(x=>({id:x.key||String(x.id),data:()=>x}))})};
        }};
      }};
    },
    runTransaction:fn=>fn({get:async ref=>({data:()=>contador}),set:(ref,d)=>{contador=d;}})
  };
  return {db,lecturas,total:()=>contador};
}
(async()=>{
  const quien={empresa:'26',rol:'Vendedor Concesionario',uid:'vendedor',sedes:['A']};
  const ficha={id:870,cedula:'V-12345678',nombre:'Persona Ejemplo',concesionarioId:'B',tel:'privado',score:400,contratos:['solo B']};
  const x=base([ficha,{...ficha,id:871,eliminado:true},{...ficha,id:900,cedula:'E-12345678'}]);
  for(const entrada of ['12345678','v12345678','V-12.345.678','V 12 345 678']){
    const r=await buscar(x.db,quien,entrada);
    assert.deepEqual(r,{cliente:{id:870,nombre:'Persona Ejemplo',cedula:'V-12345678'}});
    ok('Cédula completa '+entrada+' devuelve solo identidad e identificador',true);
  }
  ok('Una E no se confunde con una V',(await buscar(x.db,quien,'E-12345678')).cliente.id===900);
  const datos={tel:'04120000000',wa:'04120000001',email:'demo@example.org',rif:'V-00000000-1',
    fecha_nacimiento:'1990-04-02',ciudad:'Mérida',dir:'Calle de ejemplo',empresa:'Ejemplo',ingreso:800,
    dependientes:0,ingreso_exacto:false,fiador_nom:'Fiador Ejemplo',cashea_nivel:'2',
    ref1:{nom:'Referencia Uno',rel:'Familiar'},ref2:{nom:'Referencia Dos',tel:'04120000003'}};
  const detalle=base([{...ficha,...datos,notas:'solo interno',aml_listas:{},documentos:[{}],pagos:[{}],
    cuenta_digitos:'123456780001',cargo:{contrato:'oculto'},ref1:{...datos.ref1,contrato:'oculto'}}]);
  const consulta=(q,ci)=>buscar(detalle.db,q,ci,Date.now(),true);
  const perfil=await consulta(quien,'V-12.345.678');
  assert.deepEqual(perfil.cliente,{id:870,nombre:ficha.nombre,cedula:ficha.cedula,perfil:{...datos,cuenta_digitos:'0001'}});
  ok('La búsqueda explícita trae el perfil y ambas referencias sin documentos, notas internas ni operaciones',true);
  assert.equal((await consulta(quien,'1234567')).cliente,null);
  await assert.rejects(consulta({...quien,sedes:[]},ficha.cedula),e=>e.status===403);
  await assert.rejects(consulta({...quien,rol:'Aliado'},ficha.cedula),e=>e.status===403);
  await assert.rejects(buscar(base([ficha,{...ficha,id:2}]).db,quien,ficha.cedula,Date.now(),true),e=>e.status===409);
  ok('El perfil también exige sede, rol y cédula exacta y única',true);
  ok('Un número incompleto no coincide por prefijo',!(await buscar(x.db,quien,'1234567')).cliente);
  ok('No lee contratos, pagos, documentos ni créditos',x.lecturas.every(k=>['clientes','limitesConsultaCedula'].includes(k)));
  ok('No guarda cédulas en el control de frecuencia',!JSON.stringify(x.total()).includes('12345678'));
  const bloqueada=async (db,u,v,codigo)=>assert.rejects(buscar(db,u,v),e=>e.status===codigo);
  const y=base([]);
  for(const u of [null,{...quien,empresa:'18'},{...quien,sedes:[]},{...quien,rol:'Aliado'},{...quien,rol:'Vendedor'}])
    await bloqueada(y.db,u,'12345678',403);
  for(const v of ['JOSE', '1234','12*345678', 'V-123.45','1234567890','04121234567',{},['12345678'],'V-00000000'])
    await bloqueada(y.db,quien,v,400);
  ok('No consulta con un rol ajeno, sin sede, por nombre, por teléfono, por lista o por comodín',!y.lecturas.length);
  await bloqueada(base([ficha,{...ficha,id:2,cedula:'12345678'}]).db,quien,'V-12345678',409);
  ok('Ante dos fichas vigentes deriva a Administración',true);
  const web=base([{key:'WEB-12345678',cedula:'v12345678',nombre:'Cliente Web'}]);
  ok('Las fichas sin id usan la clave del documento',(await buscar(web.db,quien,'12345678')).cliente.id==='WEB-12345678');
  const z=base([]);
  for(let i=0;i<20;i++) await buscar(z.db,quien,'12345678',10000);
  await assert.rejects(buscar(z.db,quien,'12345678',10000),e=>e.status===429);
  await buscar(z.db,quien,'12345678',70000);
  ok('El límite por cuenta se aplica entre instancias y permite volver a intentar',z.total().porMinuto===1);
  ok('Las variantes respetan la nacionalidad',variantes(normalizar('E12345678')).every(v=>/^e/i.test(v)));
  const contexto={
    AbortController, setTimeout, clearTimeout, WA_URL_EQUIPO:'local',
    document:{getElementById:()=>({style:{display:'block'}})},
    S:{currentUser:quien,clientes:[]}, auth:{currentUser:{uid:quien.uid,getIdToken:async()=>'prueba'}},
    window:{confirm:()=>true},WZ:{ci:'V-12345678',nom:'Persona Ejemplo',clienteSel:''}
  };
  const respuesta={id:ficha.id,nombre:ficha.nombre,cedula:ficha.cedula};
  let devolver=respuesta;
  contexto.fetch=async()=>({ok:true,json:async()=>({ok:true,cliente:devolver})});
  vm.runInNewContext(fs.readFileSync(require.resolve('../logic/cliente-cedula.js'),'utf8'),contexto);
  const servicio=contexto.ClienteCedula, verificar=()=>servicio.verificar(contexto.WZ,undefined);
  for(const entrada of [...variantes(ficha.cedula),'E-00123456','12*34','V-00000'])
    assert.equal(servicio.normalizar(String(entrada)),normalizar(String(entrada)));
  ok('La pantalla y el servidor interpretan los mismos formatos',true);
  contexto.WZ.nom='Otra persona';
  await assert.rejects(verificar(),/confirma al titular/);
  contexto.WZ.nom=ficha.nombre;
  contexto.window.confirm=()=>false;
  ok('Al escribir la cédula a mano no vincula sin confirmación',(await verificar())===false && !contexto.WZ.clienteSel);
  contexto.window.confirm=()=>true;
  ok('Confirma la ficha sin copiarla al listado',(await verificar()).id===ficha.id && !contexto.S.clientes.length);
  devolver=null;
  await assert.rejects(verificar(),/ficha cambió/);
  contexto.WZ={nom:'Persona nueva',ci:'V-99999999'};
  ok('Una selección anterior no queda en la siguiente solicitud',(await verificar())===null && !servicio.elegido(ficha.id));
  contexto.fetch=async()=>{throw Error('sin red');};
  await assert.rejects(verificar(),/verificar la cédula/);
  ok('Sin respuesta del servidor queda bloqueada el alta',true);
})().catch(e=>{console.error(e);process.exitCode=1;});
