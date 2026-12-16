// Ejecutar con los emuladores de Storage y Firestore. Solo datos de prueba.
const fs=require('node:fs'), path=require('node:path');
const {initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing');
const {doc,setDoc}=require('firebase/firestore');
const {ref,uploadBytes,getMetadata,listAll,deleteObject,getDownloadURL}=require('firebase/storage');
const rules=file=>fs.readFileSync(path.join(__dirname,'../..',file),'utf8');
const puerto=(variable,defecto)=>Number((process.env[variable]||'').split(':')[1]||defecto);
(async()=>{
 const env=await initializeTestEnvironment({
  projectId:'demo-pagasi-archivos',
  firestore:{host:'127.0.0.1',port:puerto('FIRESTORE_EMULATOR_HOST',8080),rules:rules('firestore.rules')},
  storage:{host:'127.0.0.1',port:puerto('FIREBASE_STORAGE_EMULATOR_HOST',9199),rules:rules('storage.rules')}
 });
 try{
  await env.withSecurityRulesDisabled(async ctx=>{
   const db=ctx.firestore(), put=(k,v)=>setDoc(doc(db,k),v);
   const vc={rol:'Vendedor Concesionario',permisos:['clientes','creditos','contratos_sede'],concesionarios:['A']};
   await put('usuarios/equipo',{rol:'Administrador'});
   await put('usuarios/vc',vc);
   await put('usuarios/otra',{...vc,concesionarios:['B']});
   await put('usuarios/suspendido',{...vc,suspendido:true});
   await put('usuarios/aliado',{...vc,rol:'Aliado'});
   await put('clientes/1',{concesionarioId:'A'});
   await put('clientes/2',{concesionarioId:'B'});
   await put('clientes/3',{nombre:'Sin sede'});
   await put('creditos/vinculado',{clienteId:2,concesionarioId:'A',clientePorCedula:true});
  });
  const app=uid=>env.authenticatedContext(uid,{firebase:{sign_in_provider:'password'}}).storage();
  const equipo=app('equipo'), a=app('vc'), b=app('otra');
  const subir=(s,k)=>uploadBytes(ref(s,k),new Uint8Array([1,2,3]));
  const archivo=id=>'clientes/'+id+'/documentos/wz_doc_contrato_1.pdf';
  for(const id of [1,2,3]) await assertSucceeds(subir(equipo,archivo(id)));
  await assertSucceeds(getDownloadURL(ref(a,archivo(1))));
  await assertSucceeds(getMetadata(ref(b,archivo(2))));
  await assertSucceeds(listAll(ref(equipo,'clientes')));
  await assertFails(listAll(ref(a,'clientes')));
  await assertFails(listAll(ref(a,'')));
  await assertFails(getDownloadURL(ref(a,archivo(2))));
  await assertFails(getMetadata(ref(a,archivo(3))));
  await assertFails(subir(a,archivo(2)));
  await assertFails(deleteObject(ref(a,archivo(2))));
  await assertFails(getMetadata(ref(app('suspendido'),archivo(1))));
  await assertFails(getMetadata(ref(app('aliado'),archivo(1))));
  await assertSucceeds(subir(a,'clientes/1/perfil/foto.jpg'));
  const temp='clientes/TMP-solicitudes/vc/TMP-1/docs/cedula.jpg';
  await assertSucceeds(subir(a,temp));
  await assertSucceeds(getDownloadURL(ref(a,temp)));
  await assertSucceeds(getMetadata(ref(equipo,temp)));
  await assertFails(getMetadata(ref(b,temp)));
  await assertFails(subir(b,temp));
  console.log('OK · Acceso por sede, sin listados, sin acceso por vínculo, adjuntos propios y roles restringidos');
 } finally{ await env.cleanup(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
