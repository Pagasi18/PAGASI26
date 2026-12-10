'use strict';

const URL = 'https://demoemisionv2.thefactoryhka.com.ve/api/';

function imprentaDemo({ credenciales, fetchApi = fetch }) {
  let sesion;
  async function post(ruta, cuerpo, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const r = await fetchApi(URL + ruta, { method: 'POST', headers, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(20000) });
    return { http: r.status, datos: await r.json() };
  }
  async function token() {
    if (sesion && Date.now() < sesion.vence) return sesion.token;
    const claves = credenciales();
    if (!claves.usuario || !claves.clave) throw new Error('Faltan las credenciales de la imprenta de pruebas.');
    const r = await post('Autenticacion', claves);
    if (!r.datos.token || r.http !== 200) throw new Error('La imprenta de pruebas no aceptó la autenticación.');
    sesion = { token: r.datos.token, vence: Date.now() + 11 * 3600000 };
    return sesion.token;
  }
  async function peticion(ruta, cuerpo) {
    let r = await post(ruta, cuerpo, await token());
    if (r.http === 401) { sesion = null; r = await post(ruta, cuerpo, await token()); }
    return r;
  }
  const identificacion = d => d.documento.DocumentoElectronico.Encabezado.IdentificacionDocumento;
  const control = r => String((r.resultado || {}).numeroControl || r.numeroControl || '');
  const mensaje = (estado, texto) => ({ estado, mensaje: texto });
  return {
    async emitir(d) {
      let clave;
      try { clave = await token(); }
      catch (e) { return mensaje('requiere_revision', e.message); }
      let r = await post('Emision', { documentoElectronico: d.documento.DocumentoElectronico }, clave);
      if (r.http === 401) { sesion = null; r = await peticion('Emision', { documentoElectronico: d.documento.DocumentoElectronico }); }
      if (String(r.datos.codigo) === '200' && control(r.datos)) return { estado: 'emitida_demo', numeroControl: control(r.datos) };
      if (String(r.datos.codigo) === '201' || r.http >= 500 || String(r.datos.codigo) === '204') {
        return mensaje('por_confirmar', 'Se consultará el número en la imprenta de pruebas.');
      }
      return mensaje('requiere_revision', `La imprenta de pruebas rechazó el documento (${r.datos.codigo || r.http}).`);
    },
    async consultar(d) {
      const id = identificacion(d);
      const r = await peticion('EstadoDocumento', { serie: id.Serie, tipoDocumento: id.TipoDocumento, numeroDocumento: id.NumeroDocumento });
      const datos = r.datos.resultado || r.datos;
      if (!control(r.datos)) return mensaje('por_confirmar', 'La imprenta todavía no confirma el número de control.');
      if (String(datos.transaccionId || '') !== String(id.TransaccionId)) {
        return mensaje('requiere_revision', 'La respuesta no identifica la misma transacción de prueba.');
      }
      return { estado: 'emitida_demo', numeroControl: control(r.datos) };
    }
  };
}

module.exports = { imprentaDemo };
