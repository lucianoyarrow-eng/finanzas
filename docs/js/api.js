import { leer } from './almacen.js';

const ESPERA_MS = 30000;

export class ErrorApi extends Error {
  constructor(codigo, mensaje) {
    super(mensaje);
    this.codigo = codigo;
  }
}

/**
 * Llama a Apps Script. Usa text/plain para que el navegador no haga la consulta previa (preflight),
 * que Apps Script no sabe responder, y sigue la redirección con la que Google entrega la respuesta.
 */
export async function llamar(accion, datos = {}, conexion = leer('conexion')) {
  if (!conexion) throw new ErrorApi('SIN_CONFIG', 'Falta configurar la conexión.');
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), ESPERA_MS);
  let texto;
  try {
    const respuesta = await fetch(conexion.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: conexion.token, accion, datos }),
      redirect: 'follow',
      credentials: 'omit',
      cache: 'no-store',
      signal: control.signal
    });
    texto = await respuesta.text();
  } catch {
    if (control.signal.aborted) throw new ErrorApi('LENTO', 'Google tardó demasiado en responder.');
    if (!navigator.onLine) throw new ErrorApi('SIN_RED', 'No hay internet.');
    throw new ErrorApi('RED', 'No se pudo llegar a Google.');
  } finally {
    clearTimeout(reloj);
  }

  let cuerpo;
  try {
    cuerpo = JSON.parse(texto);
  } catch {
    // Google devuelve una página HTML cuando la implementación no es pública o la URL ya no existe.
    throw new ErrorApi('NO_JSON', 'Google no devolvió datos. Revisa que la URL sea la de la implementación y que el acceso sea "Cualquier usuario".');
  }
  if (!cuerpo.ok) throw new ErrorApi(cuerpo.codigo || 'SERVIDOR', cuerpo.error || 'Error desconocido.');
  return cuerpo.datos;
}
