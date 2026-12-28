// Todo lo que se guarda en este dispositivo. El token vive aquí y en ningún otro lugar.
const PREFIJO = 'finanzas.';

export function leer(clave) {
  try {
    return JSON.parse(localStorage.getItem(PREFIJO + clave));
  } catch {
    return null;
  }
}
export const escribir = (clave, valor) => localStorage.setItem(PREFIJO + clave, JSON.stringify(valor));
export const quitar = (clave) => localStorage.removeItem(PREFIJO + clave);
