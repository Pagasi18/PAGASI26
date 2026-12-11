'use strict';

const { createHmac } = require('node:crypto');

const URL = 'https://pagasi26-bot.pagasi-bot.workers.dev/imprenta-automatica';

function imprentaHka({ secreto, fetchApi = fetch, reloj = Date.now }) {
  async function enviar(ambiente, accion, datos = {}) {
    const marca = String(reloj());
    const cuerpo = JSON.stringify({ ambiente, accion, ...datos });
    const firma = createHmac('sha256', secreto()).update(marca + '\n' + cuerpo).digest('hex');
    const r = await fetchApi(URL, {
      method: 'POST', signal: AbortSignal.timeout(25000), body: cuerpo,
      headers: { 'Content-Type': 'application/json', 'X-Pagasi-Fecha': marca, 'X-Pagasi-Firma': firma }
    });
    if (!r.ok) throw new Error('El servidor de imprenta respondió HTTP ' + r.status + '.');
    return r.json();
  }
  const info = d => d.documento.DocumentoElectronico.Encabezado.IdentificacionDocumento;
  const resultado = r => r.respuesta?.estado || r.respuesta?.resultado || r.respuesta || {};
  const numeroControl = r => String(resultado(r).numeroControl || '');
  const confirmar = (r, d) => {
    const id = info(d);
    const dato = resultado(r), identidad = String(dato.transaccionId || '');
    if ((identidad && identidad !== id.TransaccionId) || (dato.numeroDocumento && Number(dato.numeroDocumento) !== Number(id.NumeroDocumento))) {
      return { estado: 'requiere_revision', mensaje: 'HKA devolvió otra transacción para el mismo número.' };
    }
    return { estado: d.modo === 'produccion' ? 'emitida' : 'emitida_demo', numeroControl: numeroControl(r) };
  };
  return {
    ultimo: (ambiente, serie) => enviar(ambiente, 'ultimo', { serie }),
    async emitir(d) {
      const r = await enviar(d.modo, 'emitir', { serie: info(d).Serie, documento: d.documento.DocumentoElectronico });
      if (String(r.respuesta?.codigo) === '200' && numeroControl(r)) return confirmar(r, d);
      if (['201', '204', '500'].includes(String(r.respuesta?.codigo)) || r.http >= 500) {
        return { estado: 'por_confirmar', mensaje: 'Se consultará la misma factura en HKA.' };
      }
      return { estado: 'requiere_revision', mensaje: 'HKA rechazó la factura (' + (r.respuesta?.codigo || r.http) + ').' };
    },
    async consultar(d) {
      const id = info(d);
      const r = await enviar(d.modo, 'estado', { serie: id.Serie, numero: id.NumeroDocumento });
      if (!numeroControl(r) || !resultado(r).transaccionId) {
        return { estado: 'por_confirmar', mensaje: 'HKA todavía no confirma esta transacción.' };
      }
      return confirmar(r, d);
    }
  };
}

module.exports = { imprentaHka };
