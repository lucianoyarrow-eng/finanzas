const soles = new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const miles = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 0 });

export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio',
  'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

export const enSoles = (n) => `S/ ${n < 0 ? '−' : ''}${soles.format(Math.abs(n))}`;

/** Muestra lo que se va tecleando sin completar decimales: "1234.5" -> "1,234.5" */
export function montoEnCurso(texto) {
  const [entero, decimales] = texto.split('.');
  return miles.format(Number(entero || 0)) + (decimales === undefined ? '' : '.' + decimales);
}

/** Fecha local del teléfono como AAAA-MM-DD (toISOString daría la fecha en UTC). */
export function hoy(d = new Date()) {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

export function fechaCorta(fecha) {
  const actual = hoy();
  if (fecha === actual) return 'Hoy';
  const [a, m, d] = fecha.split('-').map(Number);
  const ayer = new Date();
  ayer.setDate(ayer.getDate() - 1);
  if (fecha === hoy(ayer)) return 'Ayer';
  const opciones = { day: 'numeric', month: 'short' };
  if (a !== Number(actual.slice(0, 4))) opciones.year = 'numeric';
  return new Intl.DateTimeFormat('es-PE', opciones).format(new Date(a, m - 1, d));
}

/** "Hoy, 28 de diciembre" o "Sábado, 10 de enero" */
export function diaLargo(fecha) {
  const [a, m, d] = fecha.split('-').map(Number);
  const dia = new Date(a, m - 1, d);
  const corta = fechaCorta(fecha);
  const nombre = corta === 'Hoy' || corta === 'Ayer' ? corta : dia.toLocaleDateString('es-PE', { weekday: 'long' });
  return `${nombre[0].toUpperCase()}${nombre.slice(1)}, ${d} de ${MESES[m - 1].toLowerCase()}`;
}
