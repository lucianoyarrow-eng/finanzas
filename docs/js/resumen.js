import { refrescar, leerAnio, calcularMes } from './datos.js';
import { enSoles, hoy, MESES } from './formato.js';

const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const VIGENCIA_MS = 60000;

function crear(etiqueta, atributos = {}, ...hijos) {
  const e = document.createElement(etiqueta);
  Object.entries(atributos).forEach(([k, v]) => e.setAttribute(k, v));
  e.append(...hijos);
  return e;
}
function svg(etiqueta, atributos, texto) {
  const e = document.createElementNS(NS, etiqueta);
  Object.entries(atributos).forEach(([k, v]) => e.setAttribute(k, v));
  if (texto !== undefined) e.textContent = texto;
  return e;
}

export function iniciarResumen({ alFallarToken }) {
  const [a, m] = hoy().split('-').map(Number);
  const ver = { anio: a, mes: m };

  $('mes').append(...MESES.map((nombre, i) => crear('option', { value: i + 1 }, nombre)));
  $('mes').addEventListener('change', (e) => ir(ver.anio, Number(e.target.value)));
  $('mes-anterior').addEventListener('click', () => ir(...(ver.mes === 1 ? [ver.anio - 1, 12] : [ver.anio, ver.mes - 1])));
  $('mes-siguiente').addEventListener('click', () => ir(...(ver.mes === 12 ? [ver.anio + 1, 1] : [ver.anio, ver.mes + 1])));
  $('actualizar').addEventListener('click', () => actualizar(true));

  function ir(anio, mes) {
    ver.anio = anio;
    ver.mes = mes;
    pintar();
    actualizar();
  }

  async function actualizar(forzar) {
    const anio = ver.anio;
    const datos = leerAnio(anio);
    if (!forzar && datos && Date.now() - datos.actualizado < VIGENCIA_MS) return estado('');
    estado('Actualizando…');
    try {
      await refrescar(anio);
      if (anio !== ver.anio) return;
      pintar();
      estado('');
    } catch (err) {
      if (err.codigo === 'TOKEN') return alFallarToken(err);
      if (anio !== ver.anio) return;
      estado(datos ? `${err.message} Ves los datos guardados ${cuando(datos.actualizado)}.` : `No se pudieron traer tus datos. ${err.message}`, true);
    }
  }

  function estado(texto, reintentar = false) {
    $('resumen-estado').textContent = texto;
    $('actualizar').textContent = reintentar ? 'Reintentar' : 'Actualizar';
    $('actualizar').hidden = texto === 'Actualizando…';
  }

  function cuando(ms) {
    const d = new Date(ms);
    const hora = d.toLocaleTimeString('es-PE', { hour: 'numeric', minute: '2-digit' });
    return hoy(d) === hoy() ? `hoy a las ${hora}` : `el ${d.toLocaleDateString('es-PE', { day: 'numeric', month: 'long' })}`;
  }

  /* ---------- Pintar ---------- */
  function pintar() {
    $('mes').value = ver.mes;
    $('anio-visible').textContent = ver.anio;
    const cargado = !!leerAnio(ver.anio);
    $('resumen-datos').hidden = !cargado;
    if (!cargado) return;

    const r = calcularMes(ver.anio, ver.mes);
    $('disponible').textContent = enSoles(r.disponible);
    $('disponible').style.fontSize = '';
    const largo = $('disponible').textContent.length;
    if (largo > 9) $('disponible').style.fontSize = Math.floor(88 * 9 / largo) + 'px';
    $('disponible-nota').textContent = r.paraGastar === null ? 'Ingresos menos gastos' : `De ${enSoles(r.paraGastar)} para gastar`;
    $('ingresado').textContent = enSoles(r.ingresado);
    $('gastado').textContent = enSoles(r.gastado);
    pintarRanking(r.categorias);
    pintarTendencia();
  }

  function pintarRanking(categorias) {
    $('ranking-vacio').hidden = categorias.length > 0;
    $('ranking-vacio').textContent = `Sin gastos en ${MESES[ver.mes - 1].toLowerCase()}.`;
    $('ranking').replaceChildren(...categorias.map(({ nombre, monto }) => {
      const barra = crear('span', { class: 'barra-valor' });
      barra.style.width = `${Math.max(monto / categorias[0].monto * 100, 0.8)}%`;
      return crear('li', {}, crear('span', {}, nombre), crear('span', { class: 'valor' }, enSoles(monto)), barra);
    }));
  }

  function pintarTendencia() {
    const meses = MESES.map((nombre, i) => ({ nombre, ...calcularMes(ver.anio, i + 1) }));
    const actual = meses[ver.mes - 1];
    $('tendencia-titulo').textContent = `Ingresos y gastos de ${ver.anio}`;
    $('tendencia-mes').textContent = actual.nombre;
    $('tendencia-ingresos').textContent = enSoles(actual.ingresado);
    $('tendencia-gastos').textContent = enSoles(actual.gastado);
    dibujar(meses);
    $('tabla-anual').replaceChildren(...meses.map((x) => crear('tr', {},
      crear('th', { scope: 'row' }, x.nombre.slice(0, 3)),
      ...[x.ingresado, x.gastado, x.balance].map((n) => crear('td', {}, enSoles(n).slice(3))))));
  }

  function dibujar(meses) {
    const lienzo = $('tendencia');
    const ancho = lienzo.clientWidth;
    if (!ancho) return;
    const alto = 190, arriba = 8, abajo = 26, izq = 40;
    const plano = alto - arriba - abajo;
    const { tope, paso } = escala(Math.max(...meses.flatMap((x) => [x.ingresado, x.gastado])));
    const y = (v) => arriba + plano * (1 - v / tope);
    const banda = (ancho - izq) / 12;
    const grosor = Math.min(24, (banda - 8) / 2);
    const s = svg('svg', { width: ancho, height: alto, role: 'group', 'aria-label': 'Ingresos y gastos por mes. Toca un mes para verlo.' });

    const x0 = izq + banda * (ver.mes - 1);
    s.append(svg('rect', { class: 'banda', x: x0, y: 0, width: banda, height: alto }));
    for (let v = 0; v <= tope + paso / 2; v += paso) {
      s.append(svg('line', { class: 'guia', x1: izq, x2: ancho, y1: y(v), y2: y(v) }));
      s.append(svg('text', { class: 'eje', x: izq - 8, y: y(v) + 4, 'text-anchor': 'end' }, compacto(v)));
    }
    meses.forEach((x, i) => {
      const centro = izq + banda * (i + 0.5);
      const g = svg('g', { class: 'mes', role: 'button', tabindex: 0, 'data-mes': i + 1, 'aria-pressed': i + 1 === ver.mes,
        'aria-label': `${x.nombre}: ingresos ${enSoles(x.ingresado)}, gastos ${enSoles(x.gastado)}` });
      if (x.ingresado > 0) g.append(columna('ingreso', centro - 1 - grosor, y(x.ingresado), grosor, y(0)));
      if (x.gastado > 0) g.append(columna('gasto', centro + 1, y(x.gastado), grosor, y(0)));
      g.append(svg('text', { class: 'eje', x: centro, y: alto - 8, 'text-anchor': 'middle' }, x.nombre[0]));
      g.append(svg('rect', { class: 'toque', x: izq + banda * i, y: 0, width: banda, height: alto }));
      s.append(g);
    });
    const conFoco = lienzo.contains(document.activeElement);
    lienzo.replaceChildren(s);
    if (conFoco) s.querySelector(`[data-mes="${ver.mes}"]`).focus({ preventScroll: true });
  }

  /** Columna con la punta redondeada y la base recta sobre el eje. */
  function columna(clase, x, y, w, base) {
    const h = Math.max(base - y, 1.5);
    const r = Math.min(3, w / 2, h);
    return svg('path', { class: clase, d: `M${x} ${base}V${base - h + r}Q${x} ${base - h} ${x + r} ${base - h}H${x + w - r}Q${x + w} ${base - h} ${x + w} ${base - h + r}V${base}Z` });
  }

  function escala(maximo) {
    if (!(maximo > 0)) return { tope: 100, paso: 50 };
    const base = 10 ** Math.floor(Math.log10(maximo / 3));
    const paso = [1, 2, 5, 10].map((k) => k * base).find((p) => maximo / p <= 4);
    return { tope: Math.ceil(maximo / paso) * paso, paso };
  }
  const compacto = (v) => (v >= 10000 ? `${+(v / 1000).toFixed(1)}k` : v >= 1 || v === 0 ? v.toLocaleString('es-PE') : v.toFixed(2));

  const elegir = (e) => {
    const mes = Number(e.target.closest('[data-mes]')?.dataset.mes);
    if (mes) ir(ver.anio, mes);
  };
  $('tendencia').addEventListener('click', elegir);
  $('tendencia').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); elegir(e); }
  });
  new ResizeObserver(() => { if (!$('resumen').hidden && leerAnio(ver.anio)) pintarTendencia(); }).observe($('resumen'));

  return { mostrar() { pintar(); actualizar(); } };
}
