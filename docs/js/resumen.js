import { $, crear } from './dom.js';
import { leerAnio, calcularMes } from './datos.js';
import { enSoles, hoy, MESES } from './formato.js';
import { vistaMensual, visible } from './mes.js';

const NS = 'http://www.w3.org/2000/svg';

function svg(etiqueta, atributos, texto) {
  const e = document.createElementNS(NS, etiqueta);
  Object.entries(atributos).forEach(([k, v]) => e.setAttribute(k, v));
  if (texto !== undefined) e.textContent = texto;
  return e;
}

export function iniciarResumen({ alFallarToken }) {
  const vista = vistaMensual($('resumen'), { pintar, alFallarToken });
  const ver = visible;
  const ir = vista.ir;

  function pintar() {
    const r = calcularMes(ver.anio, ver.mes);
    $('disponible').textContent = enSoles(r.disponible);
    $('disponible').style.fontSize = '';
    const largo = $('disponible').textContent.length;
    if (largo > 9) $('disponible').style.fontSize = Math.floor(66 * 9 / largo) + 'px';
    $('disponible-nota').textContent = r.paraGastar === null ? 'Ingresos menos gastos' : `De ${enSoles(r.paraGastar)} para gastar`;
    $('abrir-distribucion').textContent = r.paraGastar === null ? 'Distribuir el mes' : 'Cambiar distribución';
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
    dibujar($('tendencia'), meses, 'Barras de ingresos y gastos por mes.', columnas(meses));
    dibujar($('lineas'), meses, 'Líneas de ingresos y gastos durante el año.', lineas(meses));
    $('tabla-anual').replaceChildren(...meses.map((x) => crear('tr', {},
      crear('th', { scope: 'row' }, x.nombre.slice(0, 3)),
      ...[x.ingresado, x.gastado, x.balance].map((n) => crear('td', {}, enSoles(n).slice(3))))));
  }

  /** Ejes, mes elegido y zonas de toque. Lo usan los dos gráficos: misma escala y mismas posiciones. */
  function dibujar(lienzo, meses, descripcion, marcas) {
    const ancho = lienzo.clientWidth;
    if (!ancho) return;
    const alto = 190, arriba = 8, abajo = 26, izq = 40;
    const { tope, paso } = escala(Math.max(...meses.flatMap((x) => [x.ingresado, x.gastado])));
    const y = (v) => arriba + (alto - arriba - abajo) * (1 - v / tope);
    const banda = (ancho - izq) / 12;
    const centro = (i) => izq + banda * (i + 0.5);
    const s = svg('svg', { width: ancho, height: alto, role: 'group', 'aria-label': `${descripcion} Toca un mes para verlo.` });

    s.append(svg('rect', { class: 'banda', x: izq + banda * (ver.mes - 1), y: 0, width: banda, height: alto }));
    for (let v = 0; v <= tope + paso / 2; v += paso) {
      s.append(svg('line', { class: 'guia', x1: izq, x2: ancho, y1: y(v), y2: y(v) }));
      s.append(svg('text', { class: 'eje', x: izq - 8, y: y(v) + 4, 'text-anchor': 'end' }, compacto(v)));
    }
    s.append(...marcas({ y, centro, banda }));
    meses.forEach((x, i) => {
      const g = svg('g', { class: 'mes', role: 'button', tabindex: 0, 'data-mes': i + 1, 'aria-pressed': i + 1 === ver.mes,
        'aria-label': `${x.nombre}: ingresos ${enSoles(x.ingresado)}, gastos ${enSoles(x.gastado)}` });
      g.append(svg('text', { class: 'eje', x: centro(i), y: alto - 8, 'text-anchor': 'middle' }, x.nombre[0]));
      g.append(svg('rect', { class: 'toque', x: izq + banda * i, y: 0, width: banda, height: alto }));
      s.append(g);
    });
    const conFoco = lienzo.contains(document.activeElement);
    lienzo.replaceChildren(s);
    if (conFoco) s.querySelector(`[data-mes="${ver.mes}"]`).focus({ preventScroll: true });
  }

  const columnas = (meses) => ({ y, centro, banda }) => {
    const grosor = Math.min(24, (banda - 8) / 2);
    return meses.flatMap((x, i) => [
      x.ingresado > 0 && columna('ingreso', centro(i) - 1 - grosor, y(x.ingresado), grosor, y(0)),
      x.gastado > 0 && columna('gasto', centro(i) + 1, y(x.gastado), grosor, y(0))
    ].filter(Boolean));
  };

  /** Puntos unidos por líneas. Ingresos lleva punto lleno y gastos punto hueco: no dependen solo del color. */
  const lineas = (meses) => ({ y, centro }) => {
    const conDatos = meses.flatMap((x, i) => (x.ingresado || x.gastado ? [i] : []));
    if (!conDatos.length) return [];
    // Ni antes del primer dato ni en meses que aún no llegan: caerían a cero sin que sea cierto.
    const [anio, mes] = hoy().split('-').map(Number);
    const fin = Math.max(conDatos.at(-1), ver.anio < anio ? 11 : ver.anio === anio ? mes - 1 : 0);
    const tramo = meses.map((x, i) => ({ ...x, i })).slice(conDatos[0], fin + 1);
    const series = [['gasto', 'gastado'], ['ingreso', 'ingresado']];
    return [
      ...series.map(([clase, campo]) => svg('polyline', { class: `linea-${clase}`, points: tramo.map((x) => `${centro(x.i)},${y(x[campo])}`).join(' ') })),
      ...series.flatMap(([clase, campo]) => tramo.map((x) => svg('circle', { class: `punto-${clase}`, cx: centro(x.i), cy: y(x[campo]), r: 4.5 })))
    ];
  };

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
  [$('tendencia'), $('lineas')].forEach((lienzo) => {
    lienzo.addEventListener('click', elegir);
    lienzo.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); elegir(e); }
    });
  });
  new ResizeObserver(() => { if (!$('resumen').hidden && leerAnio(ver.anio)) pintarTendencia(); }).observe($('resumen'));

  return { mostrar: vista.mostrar, repintar: vista.repintar };
}
