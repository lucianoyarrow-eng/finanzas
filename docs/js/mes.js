import { crear } from './dom.js';
import { refrescar, leerAnio } from './datos.js';
import { hoy, MESES } from './formato.js';

const VIGENCIA_MS = 60000;
const FLECHAS = { anterior: 'M15 4l-8 8 8 8', siguiente: 'M9 4l8 8-8 8' };
const [anio, mes] = hoy().split('-').map(Number);

/** Mes en pantalla, compartido por Resumen, Movimientos y Distribución. */
export const visible = { anio, mes };

/**
 * Selector de mes y carga de datos de una vista. Muestra primero la copia guardada
 * y luego la actualiza; si falla, dice de cuándo son los datos.
 */
export function vistaMensual(vista, { pintar, alFallarToken, hayLocales = () => false }) {
  const flecha = (tipo) => {
    const b = crear('button', { type: 'button', 'aria-label': `Mes ${tipo}`, class: tipo });
    b.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="${FLECHAS[tipo]}" fill="none" stroke="currentColor" stroke-width="2"/></svg>`;
    return b;
  };
  const select = crear('select', { 'aria-label': 'Mes' }, ...MESES.map((n, i) => crear('option', { value: i + 1 }, n)));
  const anioTexto = crear('span', { class: 'anio' });
  const [antes, despues] = [flecha('anterior'), flecha('siguiente')];
  vista.querySelector('.selector-mes').append(antes, crear('label', {}, select, anioTexto), despues);
  const texto = crear('p', { class: 'nota', role: 'status' });
  const boton = crear('button', { type: 'button', class: 'enlace' }, 'Actualizar');
  vista.querySelector('.pie').append(texto, boton);

  select.addEventListener('change', () => ir(visible.anio, Number(select.value)));
  antes.addEventListener('click', () => ir(...(visible.mes === 1 ? [visible.anio - 1, 12] : [visible.anio, visible.mes - 1])));
  despues.addEventListener('click', () => ir(...(visible.mes === 12 ? [visible.anio + 1, 1] : [visible.anio, visible.mes + 1])));
  boton.addEventListener('click', () => actualizar(true));

  function repintar() {
    select.value = visible.mes;
    anioTexto.textContent = visible.anio;
    const cargado = !!leerAnio(visible.anio) || hayLocales();
    vista.querySelector('.datos').hidden = !cargado;
    if (cargado) pintar();
  }
  function ir(a, m) {
    visible.anio = a;
    visible.mes = m;
    repintar();
    actualizar();
  }
  function estado(t, reintentar = false) {
    texto.textContent = t;
    boton.textContent = reintentar ? 'Reintentar' : 'Actualizar';
    boton.hidden = t === 'Actualizando…';
  }
  async function actualizar(forzar) {
    const pedido = visible.anio;
    const datos = leerAnio(pedido);
    if (!forzar && datos && Date.now() - datos.actualizado < VIGENCIA_MS) return estado('');
    estado('Actualizando…');
    try {
      await refrescar(pedido);
      if (pedido !== visible.anio) return;
      repintar();
      estado('');
    } catch (err) {
      if (err.codigo === 'TOKEN') return alFallarToken(err);
      if (pedido !== visible.anio) return;
      estado(datos ? `${err.message} Ves los datos guardados ${cuando(datos.actualizado)}.` : `No se pudieron traer tus datos. ${err.message}`, true);
    }
  }
  function cuando(ms) {
    const d = new Date(ms);
    const hora = d.toLocaleTimeString('es-PE', { hour: 'numeric', minute: '2-digit' });
    return hoy(d) === hoy() ? `hoy a las ${hora}` : `el ${d.toLocaleDateString('es-PE', { day: 'numeric', month: 'long' })}`;
  }
  return { ir, repintar, mostrar() { repintar(); actualizar(); } };
}
