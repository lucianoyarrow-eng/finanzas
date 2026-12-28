export const $ = (id) => document.getElementById(id);

export function crear(etiqueta, atributos = {}, ...hijos) {
  const e = document.createElement(etiqueta);
  Object.entries(atributos).forEach(([k, v]) => e.setAttribute(k, v));
  e.append(...hijos);
  return e;
}

/** Interpreta lo escrito en un campo de monto: "1,234.50", "12,5" o "12.5". Devuelve NaN si no es un monto. */
export function leerMonto(texto) {
  let t = texto.trim().replace(/^S\/\s*/i, '').replace(/\s/g, '');
  if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.');
  t = t.replace(/,/g, '');
  return /^\d{1,7}(\.\d{0,2})?$|^\.\d{1,2}$/.test(t) ? Number(t) : NaN;
}

/** Llena un <select>. Si el valor actual ya no está en la lista, lo agrega para no perderlo. */
export function opciones(select, lista, valor) {
  const todas = valor && !lista.includes(valor) ? lista.concat(valor) : lista;
  select.replaceChildren(...todas.map((x) => crear('option', { value: x }, x)));
  if (valor) select.value = valor;
}

/** Formulario que muestra "Guardando…", no se envía dos veces y nunca falla en silencio. */
export function formulario(form, enviar) {
  const boton = form.querySelector('[type=submit]');
  const error = form.querySelector('.error');
  const normal = boton.textContent;
  let ocupado = false;
  const mostrarError = (texto = '') => { error.textContent = texto; error.hidden = !texto; };
  async function correr(fn, texto) {
    if (ocupado) return;
    ocupado = true;
    mostrarError();
    boton.textContent = texto;
    try { await fn(); } catch (err) { mostrarError(err.message); } finally { ocupado = false; boton.textContent = normal; }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); correr(enviar, 'Guardando…'); });
  return { limpiar: () => mostrarError(), correr };
}
