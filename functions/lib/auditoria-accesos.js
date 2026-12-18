'use strict';
// Sólo devuelve excepciones. Las cuentas anónimas y las sesiones de clientes
// no son usuarios del panel. No se guardan credenciales ni copias del directorio.
async function revisarCuentas(quien, auth, db) {
  if (!quien || !quien.admin || quien.empresa!=='26') throw Object.assign(Error('Acceso restringido'),{status:403});
  const fichas=await db.collection('usuarios').select('email').get();
  const pendientes=new Map(fichas.docs.map(d=>[d.id,d.data().email]));
  const sinFicha=[], inhabilitadas=[], correoDistinto=[];
  let token;
  do {
    const pagina=await auth.listUsers(1000,token);
    for(const u of pagina.users){
      if(pendientes.has(u.uid)){
        const correo=pendientes.get(u.uid);
        if(u.disabled) inhabilitadas.push(u.uid);
        if(correo && correo.toLowerCase()!==(u.email||'').toLowerCase()) correoDistinto.push(u.uid);
        pendientes.delete(u.uid);
      } else if(u.email) sinFicha.push({email:u.email,inhabilitada:!!u.disabled});
    }
    token=pagina.pageToken;
  } while(token);
  return {sinFicha,sinCuenta:Array.from(pendientes.keys()),inhabilitadas,correoDistinto};
}
module.exports={revisarCuentas};
