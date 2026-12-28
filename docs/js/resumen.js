import { $, crear } from './dom.js';
import { leerAnio, leerConfig, calcularMes, gastoVariable, esFijo, refrescar } from './datos.js';
import { enSoles, hoy, MESES } from './formato.js';
import { vistaMensual, visible } from './mes.js';

const NS = 'http://www.w3.org/2000/svg';

function svg(etiqueta, atributos, texto) {
  const e = document.createElementNS(NS, etiqueta);
  Object.entries(atributos).forEach(([k, v]) => e.setAttribute(k, v));
  if (texto !== undefined) e.textContent = texto;
  return e;
}

export function iniciarResumen({ alFallarToken, alElegirCategoria }) {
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
    pintarDiario(r.disponible);
    pintarRanking(r.categorias);
    pintarPie(r.categorias.filter((c) => !esFijo(c.nombre)));
    pintarComparacion();
    pintarTendencia();
  }

  function pintarRanking(categorias) {
    $('ranking-vacio').hidden = categorias.length > 0;
    $('ranking-vacio').textContent = `Sin gastos en ${MESES[ver.mes - 1].toLowerCase()}.`;
    $('ranking').replaceChildren(...categorias.map(({ nombre, monto }) => {
      const barra = crear('span', { class: 'barra-valor' });
      barra.style.width = `${Math.max(monto / categorias[0].monto * 100, 0.8)}%`;
      const b = crear('button', { type: 'button', 'aria-label': `${nombre}, ${enSoles(monto)}. Ver sus gastos` },
        crear('span', {}, nombre), crear('span', { class: 'valor' }, enSoles(monto)), barra);
      b.addEventListener('click', () => alElegirCategoria(nombre));
      return crear('li', {}, b);
    }));
  }

  /* ---------- Gráfico de pie ---------- */
  /** El color sale del orden en Config, no del monto: cada categoría conserva el suyo todos los meses. */
  function colorDe(nombre) {
    const lista = leerConfig().categorias.filter((c) => c !== 'Otros' && !esFijo(c));
    const i = lista.indexOf(nombre);
    return `var(--pie-${i >= 0 && i < 11 ? i + 1 : 'otros'})`;
  }

  /** Porcentajes enteros que siempre suman 100: lo que falta va a los que más perdieron al redondear. */
  function porcentajes(montos, total) {
    const exactos = montos.map((m) => m / total * 100);
    const enteros = exactos.map(Math.floor);
    const falta = 100 - enteros.reduce((a, b) => a + b, 0);
    exactos.map((x, i) => [x - enteros[i], i]).sort((a, b) => b[0] - a[0]).slice(0, falta).forEach(([, i]) => enteros[i]++);
    return enteros;
  }

  function pintarPie(categorias) {
    $('reparto').hidden = !categorias.length;
    if (!categorias.length) return;
    const total = categorias.reduce((s, c) => s + Math.round(c.monto * 100), 0) / 100;
    const partes = porcentajes(categorias.map((c) => c.monto), total);
    const texto = (i) => (partes[i] ? `${partes[i]}%` : '<1%');
    const r = 104, lado = 2 * (r + 34), c = lado / 2;
    const punto = (vuelta, radio) => [c + radio * Math.sin(vuelta * 2 * Math.PI), c - radio * Math.cos(vuelta * 2 * Math.PI)];
    const s = svg('svg', { width: lado, height: lado, role: 'img',
      'aria-label': 'Gasto por categoría: ' + categorias.map((x, i) => `${x.nombre} ${texto(i)}`).join(', ') });
    let desde = 0;
    categorias.forEach((x, i) => {
      const hasta = desde + x.monto / total;
      const forma = categorias.length === 1 ? svg('circle', { cx: c, cy: c, r })
        : svg('path', { d: `M${c} ${c}L${punto(desde, r).join(' ')}A${r} ${r} 0 ${hasta - desde > 0.5 ? 1 : 0} 1 ${punto(hasta, r).join(' ')}Z` });
      forma.style.fill = colorDe(x.nombre);
      forma.addEventListener('click', () => alElegirCategoria(x.nombre));
      s.append(forma);
      // En las partes muy delgadas el número chocaría con el vecino: queda solo en la lista.
      if (partes[i] >= 4) {
        const [tx, ty] = punto((desde + hasta) / 2, r + 19);
        s.append(svg('text', { x: tx, y: ty }, texto(i)));
      }
      desde = hasta;
    });
    $('pie-total').textContent = enSoles(total);
    $('pie-gasto').replaceChildren(s);
    $('pie-claves').replaceChildren(...categorias.map((x, i) => {
      const clave = crear('i', { class: 'clave' });
      clave.style.background = colorDe(x.nombre);
      return crear('li', {}, clave, crear('span', {}, x.nombre), crear('b', {}, texto(i)));
    }));
  }

  /* ---------- Por día ---------- */
  /** Solo tiene sentido en el mes en curso. */
  function pintarDiario(disponible) {
    const [anio, mes, dia] = hoy().split('-').map(Number);
    $('diario').hidden = ver.anio !== anio || ver.mes !== mes;
    if ($('diario').hidden) return;
    const quedan = new Date(anio, mes, 0).getDate() - dia + 1;
    // Hacia abajo: redondear a favor haría gastar más de lo que hay.
    $('diario-cifra').textContent = enSoles(disponible > 0 ? Math.floor(Math.round(disponible * 100) / quedan) / 100 : 0);
    $('diario-nota').textContent = disponible <= 0 ? 'Ya no te queda disponible este mes.'
      : quedan === 1 ? 'Es lo que puedes gastar hoy, último día del mes.' : `Es lo que puedes gastar cada día. Quedan ${quedan} días, contando hoy.`;
  }

  /* ---------- Comparación con el mes anterior ---------- */
  let pidiendo = null;
  let fallo = null;
  function pintarComparacion() {
    const [anioAntes, mesAntes] = ver.mes === 1 ? [ver.anio - 1, 12] : [ver.anio, ver.mes - 1];
    const [anio, mes, dia] = hoy().split('-').map(Number);
    const sinTerminar = ver.anio === anio && ver.mes === mes && dia < 30;
    const nombres = [MESES[ver.mes - 1], MESES[mesAntes - 1]];
    const antes = nombres[1].toLowerCase();
    $('comparacion-titulo').textContent = `Gasto comparado con ${antes}`;
    const listo = !!leerAnio(anioAntes);
    $('comparacion').hidden = !listo;
    if (!listo) {
      $('comparacion-cifra').textContent = '';
      $('comparacion-nota').textContent = fallo === anioAntes ? `No se pudieron traer los datos de ${antes} de ${anioAntes}. Toca Actualizar cuando tengas internet.` : `Trayendo ${antes} de ${anioAntes}…`;
      if (fallo !== anioAntes) traer(anioAntes);
      return;
    }
    const datos = [gastoVariable(ver.anio, ver.mes), gastoVariable(anioAntes, mesAntes)];
    const dif = Math.round((datos[0].total - datos[1].total) * 100) / 100;
    const hayAntes = datos[1].total > 0;
    $('comparacion-cifra').textContent = !hayAntes ? '' : dif === 0 ? 'Gastaste lo mismo' : `${enSoles(Math.abs(dif))} ${dif > 0 ? 'más' : 'menos'}`;
    $('comparacion-nota').textContent = (hayAntes ? '' : `No hay gastos en ${antes} para comparar. `)
      + 'Del 1 al 30 de cada mes, sin ahorro ni inversiones.' + (sinTerminar ? ` ${nombres[0]} todavía no termina.` : '');
    $('comparacion').replaceChildren(...datos.map((d, i) => crear('div', {},
      crear('h3', {}, nombres[i]), crear('p', { class: 'total' }, enSoles(d.total)),
      crear('p', { class: 'nota top' }, d.categorias.length ? 'Top 3 de categorías' : 'Sin gastos'),
      crear('ol', { 'aria-label': `Las 3 categorías con más gasto en ${nombres[i].toLowerCase()}` },
        ...d.categorias.slice(0, 3).map((c) => crear('li', {}, crear('span', {}, c.nombre), crear('span', { class: 'valor' }, enSoles(c.monto))))))));
  }
  /** En enero hace falta diciembre, que está en la copia del año anterior. */
  async function traer(anio) {
    if (pidiendo === anio) return;
    pidiendo = anio;
    try {
      await refrescar(anio);
      fallo = null;
    } catch (err) {
      if (err.codigo === 'TOKEN') return alFallarToken(err);
      fallo = anio;
    } finally {
      pidiendo = null;
    }
    if (!$('resumen').hidden) vista.repintar();
  }
  $('resumen').querySelector('.pie button').addEventListener('click', () => { fallo = null; pintarSiHayDatos(); });
  const pintarSiHayDatos = () => { if (leerAnio(ver.anio)) pintarComparacion(); };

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

  return { mostrar() { fallo = null; vista.mostrar(); }, repintar: vista.repintar };
}
