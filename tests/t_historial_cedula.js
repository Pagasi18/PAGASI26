const assert=require('node:assert/strict');
const {historial}=require('../functions/lib/historial-cedula');
const ok=s=>console.log('OK   '+s);
const vendedor={empresa:'26',rol:'Vendedor Concesionario',uid:'vc',sedes:['A'],permisos:['clientes']};
const pedido={cedula:'V-00000012',clienteId:12};
const cliente={id:12,nombre:'Persona',cedula:pedido.cedula,concesionarioId:'B',notas:'Nota de ficha',
  documentos:[{id:'rif',name:'rif.pdf',path:'clientes/12/docs/rif.pdf',url:'privado'},
    {id:'ajeno',path:'clientes/45/docs/otro.pdf'},{id:'ruta',path:'clientes/12/docs/..'},{url:'https://ejemplo.invalid'}]};
const base={clienteId:'12',cli:cliente.nombre,estado:'activo',concesionarioId:'B',motoId:8,fecha:'2026-12-01'};
const filas={clientes:[cliente],creditos:[
  {...base,id:'M-1',notas:'Nota de crédito',clientePorCedula:true,wizardDraft:{ci:pedido.cedula,obs:'oculto'},docsContrato:{facturaNum:'abc',extra:'oculto'},
    documentos:[{label:'Local',url:'data:application/pdf;base64,JVBERi0='}]},
  {...base,id:'M-2',clienteId:12,estado:'completado'},
  {...base,id:'M-3',clienteId:45,notas:'ajeno'}, {...base,id:'M-4',estado:'pendiente_revision'},
  {...base,id:'M-5',rechazadoEn:'hoy'},{...base,id:'M-6',eliminado:true},{...base,id:'M-7',wizardDraft:{ci:'V-00000045'}}
], pagos:[{cred:'M-1',monto:35,fecha:'2026-12-13',cuenta:'privado'},{cred:'M-2',monto:23,anulado:true},
  {cred:'M-1',eliminado:true},{cred:'M-3',monto:70},{cred:'M-4',monto:89}],
  concesionarios:[{id:'B',nombre:'Otra sede',anticipos:['oculto']}],motos:[{id:8,modelo:'Prueba',costo:'oculto'}]};
const db={
  runTransaction:fn=>fn({get:async()=>({data:()=>({})}),set(){}}),
  collection(col){
    if(col==='limitesConsultaCedula')return {doc:uid=>({uid})};
    assert(filas[col],col);
    return {
      doc:id=>({get:async()=>({data:()=>filas[col].find(x=>String(x.id)===id)})}),
      where:(k,op,vs)=>({select:()=>({get:async()=>{
        assert.equal(op,'in'); assert(vs.length<=30);
        return {docs:filas[col].filter(x=>vs.includes(x[k])).map(x=>({id:String(x.id),data:()=>({...x})}))};
      }})})
    };
  }
};
const bucket=()=>({file:ruta=>{
  assert.equal(ruta,'clientes/12/docs/rif.pdf');
  return {getMetadata:async()=>[{size:'5'}],download:async()=>[Buffer.from('local')]};
}});
const consultar=(opts={},usuario=vendedor)=>historial(db,usuario,{...pedido,...opts},bucket);
(async()=>{
 const h=(await consultar()).historial;
 assert.deepEqual(h.contratos.map(x=>x.credito.id),['M-1','M-2']);
 assert.equal(h.contratos[0].sede.nombre,'Otra sede'); assert.equal(h.contratos[0].moto.modelo,'Prueba');
 assert.equal(h.contratos[0].credito.docsContrato.facturaNum,'abc');
 assert(!JSON.stringify(h).match(/privado|oculto|ajeno|base64|clientes\/|https:/));
 ok('Solo contratos del titular por ID numérico o texto, sin homónimos, pendientes, rechazados ni borrados');
 assert.deepEqual(h.pagos.map(p=>p.monto),[35,23]);
 assert.equal(h.pagos[1].estado,'anulado');
 assert.deepEqual(h.notas.map(n=>n.texto),['Nota de ficha','Nota de crédito']);
 ok('Pagos del contrato correcto y notas de ficha y de crédito');
 assert.equal(h.documentos.length,2);
 for(const [i,d] of h.documentos.entries())
   assert.equal((await consultar({archivo:d.llave})).bytes.toString(),i?'%PDF-':'local');
 await assert.rejects(consultar({archivo:'clientes/45/docs/otro.pdf'}),e=>e.status===404);
 ok('Abre adjuntos propios y rechaza rutas externas o ajenas');
 for(const o of [{clienteId:45},{cedula:'0000001'},{cedula:'Persona'},{cedula:'E-00000012'}])
   await assert.rejects(consultar(o),e=>[400,409].includes(e.status));
 for(const u of [null,{...vendedor,empresa:'18'},{...vendedor,rol:'Aliado'},{...vendedor,sedes:[]}])
   await assert.rejects(consultar({archivo:h.documentos[0].llave},u),e=>e.status===403);
 filas.clientes.push({...cliente,id:91});
 await assert.rejects(consultar(),e=>e.status===409);
 ok('Revalida permisos, identidad y duplicados al consultar y al abrir archivos');
})().catch(e=>{console.error(e);process.exitCode=1;});
