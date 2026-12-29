/* ==========================================================================
   MW JOYERÍA — "Tus comisiones a la fecha": elegir mes y periodo
   (portal/lider/lider-mi-cuenta.html, js/lider-cuenta.js).

   NO calcula comisiones: solo elige qué parte mostrar de lo que ya calcula
   ArbolMW.comisionesPersona (js/arbol-datos.js):
   - Hasta diciembre 2026 (quincenas): Periodo 1 = p1 y comisionP1 de cada
     persona; Periodo 2 = p2 y comisionP2. Total de cada uno = periodo1 /
     periodo2, que sumados dan el total del mes de siempre.
   - Desde enero 2027 (mensual): un solo periodo, el mes completo (p1 + p2,
     comisionP1; comisionP2 siempre es 0).
   Todo puro: se prueba con node --test (scripts/comisiones-periodo.test.mjs).
   ========================================================================== */
(function (raiz) {
  'use strict';
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  // Primer mes con comisiones del árbol en el portal.
  const PRIMER_MES = '2026-11';
  const mesKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const nombreMes = mk => { const [y, m] = mk.split('-').map(Number); return `${MESES[m - 1] || mk} ${y}`; };
  const etiquetaMes = mk => { const t = nombreMes(mk); return t.charAt(0).toUpperCase() + t.slice(1); };
  const mensualPorOmision = mk => mk >= '2027-01';

  /** Meses que se pueden elegir: desde noviembre 2026 y con datos (más el mes en curso), del más nuevo al más viejo. */
  function mesesParaElegir(mesesConDatos, ahora = new Date()) {
    const s = new Set((mesesConDatos || []).filter(k => k >= PRIMER_MES));
    const hoy = mesKey(ahora);
    if (hoy >= PRIMER_MES) s.add(hoy);
    return Array.from(s).sort().reverse();
  }

  /** Mes por omisión: el mes en curso (si está en la lista), si no el más nuevo. */
  function mesPorOmision(meses, ahora = new Date()) {
    const hoy = mesKey(ahora);
    return meses.includes(hoy) ? hoy : (meses[0] || hoy);
  }

  /** Opciones del selector "Periodo" (vacío desde enero 2027: el mes es un solo periodo). */
  function periodosDeMes(mk, esMensual = mensualPorOmision) {
    if (esMensual(mk)) return [];
    return [
      { id: 'p1', etiqueta: 'Periodo 1 (1 al 15) · se paga el 20' },
      { id: 'p2', etiqueta: 'Periodo 2 (16 al fin de mes) · se paga el 5 del mes siguiente' }
    ];
  }

  /** Periodo por omisión: el que va en curso; si el mes ya pasó, el último cerrado (P2); si no ha llegado, P1. Null si es mensual. */
  function periodoPorOmision(mk, ahora = new Date(), esMensual = mensualPorOmision) {
    if (esMensual(mk)) return null;
    const hoy = mesKey(ahora);
    if (mk < hoy) return 'p2';
    if (mk > hoy) return 'p1';
    return ahora.getDate() <= 15 ? 'p1' : 'p2';
  }

  /** Texto del sello mensual (sin selector de periodo). */
  const TEXTO_MES_COMPLETO = 'Mes completo · se paga el 5 del mes siguiente';

  /** "el Periodo 1 de diciembre 2026" | "el mes de enero 2027" (para "Calculado con tu rango vigente … sobre las compras de tu equipo en …"). */
  function textoPeriodo(mk, periodo) {
    if (!periodo) return `el mes de ${nombreMes(mk)}`;
    return `el Periodo ${periodo === 'p2' ? 2 : 1} de ${nombreMes(mk)}`;
  }

  /**
   * Lo que se ve del ticket con el periodo elegido. `c`: lo que regresa
   * comisionesPersona. `periodo`: 'p1' | 'p2' (quincenas) o null (mensual).
   * Cada línea: puntos y comisión SOLO de ese periodo; cada persona igual.
   */
  function vistaPeriodo(c, periodo) {
    if (!c) return null;
    const mensual = !!c.mensual || !periodo;
    const ptsDe = f => (mensual ? (f.p1 || 0) + (f.p2 || 0) : periodo === 'p2' ? (f.p2 || 0) : (f.p1 || 0));
    const comDe = f => (mensual ? (f.comisionP1 || 0) + (f.comisionP2 || 0) : periodo === 'p2' ? (f.comisionP2 || 0) : (f.comisionP1 || 0));
    const lineas = (c.lineas || []).map(l => {
      const filas = l.filas.map(f => ({ id: f.id, nombre: f.nombre, puntos: ptsDe(f), comision: comDe(f) }));
      return { linea: l.linea, tasa: l.tasa, filas, puntos: filas.reduce((s, f) => s + f.puntos, 0), comision: filas.reduce((s, f) => s + f.comision, 0) };
    });
    // Total: el del mes (mensual, ya con "sin acompañamiento") o el del periodo elegido.
    const total = mensual ? c.total : periodo === 'p2' ? c.periodo2 : c.periodo1;
    // Compra mínima: solo el aviso del periodo elegido.
    const avisoCompra = mensual
      ? (c.gated ? { periodo: null, compra: c.compraMes, minimo: c.minCompra } : null)
      : periodo === 'p2'
        ? (c.gated2 ? { periodo: 'p2', compra: c.compraP2, minimo: c.minCompra } : null)
        : (c.gated1 ? { periodo: 'p1', compra: c.compraP1, minimo: c.minCompra } : null);
    return { mensual, periodo: mensual ? null : periodo, lineas, total, avisoCompra };
  }

  /** Textos de "Árbol de tu equipo" (js/arbol-mi-equipo.js): son SUS compras personales, no las del equipo. */
  function etiquetasComprasPropias(mensual) {
    return mensual
      ? { mes: 'Tus compras del mes' }
      : { p1: 'Tus compras del Periodo 1 (1 al 15)', p2: 'Tus compras del Periodo 2 (16 al fin de mes)', mes: 'Tus compras del mes' };
  }

  raiz.ComisionesPeriodo = { PRIMER_MES, TEXTO_MES_COMPLETO, mesesParaElegir, mesPorOmision, periodosDeMes, periodoPorOmision, textoPeriodo, vistaPeriodo, etiquetaMes, etiquetasComprasPropias };
})(typeof window !== 'undefined' ? window : globalThis);
