// MW JOYERÍA — Datos del árbol de equipo (la verdad para rangos, comisiones y boletos)
//
// El árbol vive en BRILLO, dentro de la Firebase de MW (la misma de la
// página). Ya NO se lee de mi-equipo (gala-mw-2026), que dejó de
// actualizarse el 4 de diciembre de 2026. Este archivo lee el árbol y
// expone sus resultados por persona del portal (window.ArbolMW), para que
// el resto de la página (Mi cuenta, Inicio, Plan MW, ascensos, comisiones,
// rifa) use esos números en vez de calcularlos con sus propias compras.
//
// De dónde sale, según quién tiene la sesión (users/{uid}):
// - Personal interno (staff, encargado, admin): brilloArbol/arbol, el árbol
//   completo ({ value: JSON de la lista }).
// - Emprendedora o líder: resumenEquipo/{personaId}, que BRILLO arma para
//   cada cuenta con `arbol`: ella (raíz, leaderId null) y su subárbol, en el
//   mismo formato. Sin resumen, vacío (sinDatos) o sin `arbol`: lista vacía.
// - Sin sesión o con error: arbolMWListo se resuelve en false.
//
// - A cada e/l se le encuentra en el árbol por el vínculo que pone Admin
//   en BRILLO (portalPersonaId); si no tiene, por su usuario igual a la
//   "Membresía", y si no, por su nombre completo.
// - Quien NO esté en el árbol sigue con los cálculos de siempre de la página.
// - arbolMWListo se resuelve con la primera lectura (o a los 6 s, para no
//   dejar la página colgada sin internet); personas-ejemplo.js lo espera
//   junto con personasRepoListo, así todas las páginas ya lo tienen al pintar.
//
// Los cálculos son copia fiel de BRILLO src/arbol/modelo.ts (que a su vez
// copió los de mi-equipo/index.html). Si cambia uno, cambia el otro.
(function () {
  const ROLES_INTERNOS = ['staff', 'encargado', 'admin'];

  const TASAS = {
    1: { sinRango: 10, plata: 10, oro: 10, diamante: 10, corona: 10 },
    2: { sinRango: 5, plata: 10, oro: 10, diamante: 10, corona: 10 },
    3: { sinRango: 0, plata: 0, oro: 5, diamante: 5, corona: 5 },
    4: { sinRango: 0, plata: 0, oro: 0, diamante: 2, corona: 3 },
    5: { sinRango: 0, plata: 0, oro: 0, diamante: 0, corona: 1 }
  };
  const RANGOS = [
    { key: 'corona', label: 'Corona', activas: 30, produccion: 180000, compraLider: 3000, calificadas: 15 },
    { key: 'diamante', label: 'Diamante', activas: 15, produccion: 75000, compraLider: 3000, calificadas: 9 },
    { key: 'oro', label: 'Oro', activas: 10, produccion: 52500, compraLider: 1500, calificadas: 6 },
    { key: 'plata', label: 'Plata', activas: 5, produccion: 22500, compraLider: 1500, calificadas: 3 }
  ];
  const SIN_RANGO = { key: 'sinRango', label: 'Sin rango' };
  const POR_KEY = { sinRango: SIN_RANGO, plata: RANGOS[3], oro: RANGOS[2], diamante: RANGOS[1], corona: RANGOS[0] };
  const ORDEN = { sinRango: 0, plata: 1, oro: 2, diamante: 3, corona: 4 };
  const TOPE_LINEA = 0.5, MIN_ACTIVA = 500, MIN_CALIFICADA = 1500, IVA = 0.16;
  // Plan 2027 (igual que BRILLO): desde el mes 2027-01 todo se calcula por MES
  // completo (sin P1/P2). Lo decide el MES de los puntos/comisiones, nunca la
  // fecha de pago. Hasta 2026-12 todo sigue igual.
  const INICIO_MENSUAL = '2027-01', MIN_CALIFICADA_MES = 3000;
  const COMPRA_MES = { sinRango: 3000, plata: 3000, oro: 3000, diamante: 6000, corona: 6000 };
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  // Claves del árbol ↔ claves de la página (RANGOS_MW).
  const A_PAGINA = { sinRango: 'sin_rango', plata: 'plata', oro: 'oro', diamante: 'diamante', corona: 'corona' };

  // Reglas vigentes del mes k (Configuración de Admin; igual que reglasPlan() de BRILLO).
  // Sin configuración se usan los valores de arriba.
  function reglas(k) {
    const fecha = k ? `${k}-01` : undefined;
    const n = (tipo, parametro, d) => {
      const v = typeof obtenerValorVigente === 'function' ? obtenerValorVigente(tipo, parametro, fecha) : undefined;
      return typeof v === 'number' && Number.isFinite(v) ? v : d;
    };
    const tasas = {};
    [1, 2, 3, 4, 5].forEach(nivel => {
      tasas[nivel] = {};
      Object.keys(A_PAGINA).forEach(rk => { tasas[nivel][rk] = n('comision', `nivel${nivel}_${A_PAGINA[rk]}`, TASAS[nivel][rk]); });
    });
    const mensual = !!k && k >= INICIO_MENSUAL;
    const compraMes = {};
    Object.keys(A_PAGINA).forEach(rk => { compraMes[rk] = mensual ? n('rango', `${A_PAGINA[rk]}_compra_mes`, COMPRA_MES[rk]) : COMPRA_MES[rk]; });
    return {
      mensual,
      calificadaMes: mensual ? n('plan', 'calificada_min_mes', MIN_CALIFICADA_MES) : MIN_CALIFICADA_MES,
      compraMes,
      activaMes: n('plan', 'activa_min_mes', MIN_ACTIVA),
      calificadaP1: n('plan', 'calificada_min_p1', MIN_CALIFICADA), calificadaP2: n('plan', 'calificada_min_p2', MIN_CALIFICADA),
      topeLinea: n('plan', 'tope_linea_fuerte', TOPE_LINEA * 100) / 100,
      rangos: RANGOS.map(r => Object.assign({}, r, {
        activas: n('rango', `${r.key}_personas`, r.activas), produccion: n('rango', `${r.key}_produccion`, r.produccion),
        compraLider: mensual ? compraMes[r.key] : n('rango', `${r.key}_compra`, r.compraLider), calificadas: n('rango', `${r.key}_calificado`, r.calificadas)
      })),
      tasas
    };
  }

  let miembros = [];
  let cargado = false;
  let cache = new Map();
  let hijosCache = null;

  const mesKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const etiquetaMes = k => { const [y, m] = k.split('-').map(Number); const n = MESES[m - 1]; return n ? `${n[0].toUpperCase()}${n.slice(1)} ${y}` : k; };
  const mesAnterior = k => { const [y, m] = k.split('-').map(Number); return mesKey(new Date(y, m - 2, 1)); };
  const mesSiguiente = k => { const [y, m] = k.split('-').map(Number); return mesKey(new Date(y, m, 1)); };
  const piso = n => { if (n === null || n === undefined || n === '') return null; const x = Number(n); return Number.isNaN(x) ? null : Math.floor(x); };
  const normalizar = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const memo = (clave, f) => { if (!cache.has(clave)) cache.set(clave, f()); return cache.get(clave); };

  function puntosDelMes(m, k) {
    if (!m) return null;
    if (m.pointsHistory && m.pointsHistory[k]) return m.pointsHistory[k];
    if (m.pointsMonthKey && m.pointsMonthKey === k) return { p1: piso(m.pointsP1), p2: piso(m.pointsP2) };
    return null;
  }
  function puntos(m, k) {
    const p = puntosDelMes(m, k);
    return { p1: p && p.p1 != null ? p.p1 : 0, p2: p && p.p2 != null ? p.p2 : 0 };
  }
  function hijosDe() {
    if (hijosCache) return hijosCache;
    const h = new Map();
    miembros.forEach(m => { if (m.leaderId) { if (!h.has(m.leaderId)) h.set(m.leaderId, []); h.get(m.leaderId).push(m); } });
    hijosCache = h;
    return h;
  }
  function conLinea(raiz) {
    return memo('linea|' + raiz, () => {
      const h = hijosDe();
      const prof = new Map([[raiz, 0]]);
      const cola = [raiz];
      while (cola.length) {
        const id = cola.shift();
        (h.get(id) || []).forEach(x => { if (!prof.has(x.id)) { prof.set(x.id, prof.get(id) + 1); cola.push(x.id); } });
      }
      return prof;
    });
  }
  function mesesConPuntos() {
    return memo('meses', () => {
      const s = new Set([mesKey(new Date())]);
      miembros.forEach(m => { if (m.pointsHistory) Object.keys(m.pointsHistory).forEach(k => s.add(k)); if (m.pointsMonthKey) s.add(m.pointsMonthKey); });
      return Array.from(s).sort().reverse();
    });
  }

  // Rango que se recalifica en el mes k (igual que getMonthlyRankInfo de mi-equipo).
  function rangoDelMes(liderId, k) {
    return memo('rango|' + liderId + '|' + k, () => {
      const lider = miembros.find(m => m.id === liderId);
      const h = hijosDe();
      const vistos = new Set([liderId]);
      const R = reglas(k);
      let activas = 0, activasP1 = 0, activasP2 = 0, calificadasP1 = 0, calificadasP2 = 0;
      const lines = (h.get(liderId) || []).map(directa => {
        let p1 = 0, p2 = 0, personas = 0;
        const propia = puntos(directa, k);
        const pila = [directa];
        while (pila.length) {
          const m = pila.pop();
          if (vistos.has(m.id)) continue;
          vistos.add(m.id);
          personas++;
          const p = puntos(m, k);
          p1 += p.p1; p2 += p.p2;
          // Activa: ≥500 sumando P1 + P2 del mes.
          if (p.p1 + p.p2 >= R.activaMes) { activas++; if (p.p1 > 0) activasP1++; if (p.p2 > 0) activasP2++; }
          if (R.mensual) {
            // Mensual: calificada con ≥3,000 sumando el mes (cuenta igual en "P1" y "P2").
            if (p.p1 + p.p2 >= R.calificadaMes) { calificadasP1++; calificadasP2++; }
          } else {
            if (p.p1 >= R.calificadaP1) calificadasP1++;
            if (p.p2 >= R.calificadaP2) calificadasP2++;
          }
          (h.get(m.id) || []).forEach(c => pila.push(c));
        }
        const p1SinLider = p1 - propia.p1, p2SinLider = p2 - propia.p2;
        return { id: directa.id, nombre: directa.fullName, personas, p1, p2, total: p1 + p2, totalSinLider: p1SinLider + p2SinLider, p1SinLider };
      }).sort((a, b) => b.total - a.total);
      // Calificadas: se piden en CADA periodo (P1 y P2 por su lado); cuenta el menor.
      const calificadas = Math.min(calificadasP1, calificadasP2);
      const propia = puntos(lider, k);
      const produccionP1 = lines.reduce((s, l) => s + l.p1, 0);
      const produccionP2 = lines.reduce((s, l) => s + l.p2, 0);
      const validaP1 = lines.reduce((s, l, i) => (i !== 0 ? s + l.p1 : s + (l.p1 - l.p1SinLider) + l.p1SinLider * R.topeLinea), 0);
      const validaMes = lines.reduce((s, l, i) => (i !== 0 ? s + l.total : s + (l.total - l.totalSinLider) + l.totalSinLider * R.topeLinea), 0);
      const evaluaciones = R.rangos.map(r => {
        if (R.mensual) {
          // Mensual: producción del mes (regla del 50% igual) y compra del mes completo.
          const valorCompra = propia.p1 + propia.p2;
          const okProduccion = validaMes >= r.produccion;
          const em = { rango: r, validaMes, consolidaEn: okProduccion ? 'mes' : null, soloUnPeriodo: false, valorCompra, okProduccion, okActivas: activas >= r.activas, okCalificadas: calificadasP1 >= r.calificadas, okCompra: valorCompra >= r.compraLider };
          em.califica = em.okProduccion && em.okActivas && em.okCalificadas && em.okCompra;
          return em;
        }
        const consolidaEn = validaP1 >= r.produccion ? 1 : (validaMes >= r.produccion ? 2 : null);
        const soloUnPeriodo = r.key === 'diamante' || r.key === 'corona';
        const valorCompra = soloUnPeriodo ? Math.max(propia.p1, propia.p2) : Math.min(propia.p1, propia.p2);
        const e = { rango: r, validaMes, consolidaEn, soloUnPeriodo, valorCompra, okProduccion: consolidaEn !== null, okActivas: activas >= r.activas, okCalificadas: calificadasP1 >= r.calificadas && calificadasP2 >= r.calificadas, okCompra: valorCompra >= r.compraLider };
        e.califica = e.okProduccion && e.okActivas && e.okCalificadas && e.okCompra;
        return e;
      });
      const ganadora = evaluaciones.find(e => e.califica) || null;
      return { lines, activas, activasP1, activasP2, calificadas, calificadasP1, calificadasP2, compraP1: propia.p1, compraP2: propia.p2, produccionP1, produccionP2, produccion: produccionP1 + produccionP2, validaMes, lineaMasFuerte: lines[0] || null, evaluaciones, consolidaEn: ganadora ? ganadora.consolidaEn : null, rango: ganadora ? ganadora.rango : SIN_RANGO, mensual: R.mensual, compraMes: propia.p1 + propia.p2 };
    });
  }
  const rangoManual = (m, k) => (m && m.manualRank && POR_KEY[m.manualRank[k]] ? m.manualRank[k] : null);

  // El mejor rango logrado (calculado o capturado a mano) hasta ese mes, y en qué mes.
  function rangoHistorico(id, hasta) {
    return memo('hist|' + id + '|' + hasta, () => {
      const lider = miembros.find(m => m.id === id);
      if (!lider) return { rango: SIN_RANGO, mesKey: null };
      const meses = new Set(mesesConPuntos());
      if (lider.manualRank) Object.keys(lider.manualRank).forEach(k => meses.add(k));
      let mejor = SIN_RANGO, mejorMes = null;
      Array.from(meses).sort().forEach(k => {
        if (k > hasta) return;
        const man = rangoManual(lider, k);
        if (man && ORDEN[man] > ORDEN[mejor.key]) { mejor = POR_KEY[man]; mejorMes = k; }
        const calc = rangoDelMes(id, k).rango;
        if (ORDEN[calc.key] > ORDEN[mejor.key]) { mejor = calc; mejorMes = k; }
      });
      return { rango: mejor, mesKey: mejorMes };
    });
  }

  // Comisiones del mes k: con el rango recalificado el mes anterior (o el capturado a mano para k).
  function comisionesDelMes(id, k) {
    return memo('com|' + id + '|' + k, () => {
      const lider = miembros.find(m => m.id === id);
      let info = rangoDelMes(id, mesAnterior(k));
      const man = rangoManual(lider, k);
      if (man) info = Object.assign({}, info, { rango: POR_KEY[man] });
      const propia = puntos(lider, k);
      const prof = conLinea(id);
      const equipo = miembros.filter(m => prof.has(m.id) && m.id !== id).map(m => Object.assign({ id: m.id, nombre: m.fullName, linea: prof.get(m.id) }, puntos(m, k)));
      const RK = reglas(k);
      const TK = RK.tasas;
      if (RK.mensual) {
        // Plan 2027: una sola comisión por mes; cobra si su compra del mes llega al mínimo de su rango.
        const minMes = RK.compraMes[info.rango.key];
        const compra = propia.p1 + propia.p2;
        const gated = compra < minMes;
        const tasaM = linea => (linea <= 5 ? (TK[linea][info.rango.key] || 0) : 0);
        const detalleM = equipo.map(t => Object.assign({}, t, { tasa: tasaM(t.linea), comisionP1: gated ? 0 : ((t.p1 + t.p2) * tasaM(t.linea) / 100) / (1 + IVA), comisionP2: 0 }));
        const calculada = detalleM.reduce((s, t) => s + t.comisionP1, 0);
        const marca = lider && lider.sinAcompanamiento && lider.sinAcompanamiento[k];
        const sinAcompanamiento = marca && String(marca.motivo || '').trim() ? { motivo: String(marca.motivo).trim() } : null;
        const lineasM = Array.from(new Set(detalleM.map(t => t.linea))).sort((a, b) => a - b).map(l => {
          const filas = detalleM.filter(t => t.linea === l).sort((a, b) => a.nombre.localeCompare(b.nombre));
          return { linea: l, tasa: tasaM(l), filas, puntos: filas.reduce((s, t) => s + t.p1 + t.p2, 0), comision: filas.reduce((s, t) => s + t.comisionP1, 0) };
        });
        // periodo1 = el mes; periodo2 = 0 (así lo que suma P1 + P2 sigue dando el total).
        return { info, esManual: !!man, mensual: true, periodo1: calculada, periodo2: 0, total: sinAcompanamiento ? 0 : calculada, totalCalculado: calculada, sinAcompanamiento, gated, gated1: gated, gated2: false, minCompra: minMes, compraMes: compra, compraP1: propia.p1, compraP2: propia.p2, lineas: lineasM };
      }
      const min = (info.rango.key === 'diamante' || info.rango.key === 'corona') ? 3000 : MIN_CALIFICADA;
      const gated1 = propia.p1 < min, gated2 = propia.p2 < min;
      const tasa = linea => (linea <= 5 ? (TK[linea][info.rango.key] || 0) : 0);
      // Comisión neta (sin IVA) por persona y periodo.
      const neta = (pts, linea, gated) => (gated ? 0 : (pts * tasa(linea) / 100) / (1 + IVA));
      const detalle = equipo.map(t => Object.assign({}, t, { tasa: tasa(t.linea), comisionP1: neta(t.p1, t.linea, gated1), comisionP2: neta(t.p2, t.linea, gated2) }));
      const p1 = detalle.reduce((s, t) => s + t.comisionP1, 0), p2 = detalle.reduce((s, t) => s + t.comisionP2, 0);
      const lineas = Array.from(new Set(detalle.map(t => t.linea))).sort((a, b) => a - b).map(l => {
        const filas = detalle.filter(t => t.linea === l).sort((a, b) => a.nombre.localeCompare(b.nombre));
        return { linea: l, tasa: tasa(l), filas, puntos: filas.reduce((s, t) => s + t.p1 + t.p2, 0), comision: filas.reduce((s, t) => s + t.comisionP1 + t.comisionP2, 0) };
      });
      return { info, esManual: !!man, mensual: false, periodo1: p1, periodo2: p2, total: p1 + p2, totalCalculado: p1 + p2, sinAcompanamiento: null, gated1, gated2, minCompra: min, compraP1: propia.p1, compraP2: propia.p2, lineas };
    });
  }
  const tasasTexto = (k, mk) => { const T = reglas(mk).tasas; const t = [1, 2, 3, 4, 5].map(l => T[l][k]).filter(r => r > 0); return t.length ? t.map(r => r + '%').join(' – ') : 'Ninguno'; };
  // Un boleto al llegar a 3,000 puntos en el mes y uno más por cada 1,000.
  const boletos = total => (total < 3000 ? 0 : Math.floor((total - 3000) / 1000) + 1);

  // ---------- persona del portal → persona del árbol ----------
  function miembroDePersona(persona) {
    if (!cargado || !persona) return null;
    return memo('persona|' + persona.id, () => {
      const vinculada = miembros.find(m => m.portalPersonaId === persona.id);
      if (vinculada) return vinculada;
      const libres = miembros.filter(m => !m.portalPersonaId);
      const u = String(persona.usuario || '').trim().toUpperCase();
      if (u) {
        const porCodigo = libres.filter(m => String(m.clientCode || '').trim().toUpperCase() === u);
        if (porCodigo.length === 1) return porCodigo[0];
      }
      const nombre = typeof nombreCompletoPersona === 'function' ? nombreCompletoPersona(persona) : [persona.nombre, persona.apellidos].filter(Boolean).join(' ');
      const n = normalizar(nombre);
      const porNombre = n ? libres.filter(m => normalizar(m.fullName) === n) : [];
      return porNombre.length === 1 ? porNombre[0] : null;
    });
  }

  // ---------- API para el resto de la página ----------
  window.ArbolMW = {
    // Utilidades y cálculos crudos (la tarjeta "Árbol de tu equipo" los usa).
    RANGOS, SIN_RANGO, POR_KEY, ORDEN, TOPE_LINEA, MIN_ACTIVA, MIN_CALIFICADA,
    mesKey, etiquetaMes, mesAnterior, mesSiguiente, normalizar, puntos, conLinea, hijosDe, mesesConPuntos,
    rangoDelMes, rangoHistorico, comisionesDelMes, tasasTexto, boletos,
    reglas, INICIO_MENSUAL,
    /** Plan 2027: ¿el mes se calcula completo (sin P1/P2)? Lo decide el mes, no la fecha de pago. */
    esMensual: k => reglas(k).mensual,
    _cargar(lista) { cargar(lista); },
    _limpiarCache() { cache = new Map(); },
    get miembros() { return miembros; },
    get cargado() { return cargado; },
    miembroDePersona,
    aPagina: k => A_PAGINA[k] || 'sin_rango',

    // Lo mismo que calcularStatsRangoLider(persona, mes) pero con los puntos del árbol.
    statsRango(persona, k) {
      const m = miembroDePersona(persona);
      if (!m) return null;
      const r = rangoDelMes(m.id, k);
      return {
        personasActivas: r.activas,
        produccionGrupalMes: r.produccion,
        personasCalificadas: r.calificadas,
        activasP1: r.activasP1, activasP2: r.activasP2,
        calificadasP1: r.calificadasP1, calificadasP2: r.calificadasP2,
        compraPersonalPeriodo1: r.compraP1,
        compraPersonalPeriodo2: r.compraP2,
        produccionValidaRango: r.validaMes,
        // Plan 2027: mes completo (sin P1/P2) y la compra del mes.
        mensual: r.mensual,
        compraPersonalMes: r.compraMes,
        deArbol: true
      };
    },
    // Rango recalificado en ese mes (clave de la página).
    rangoMes(persona, k) { const m = miembroDePersona(persona); return m ? A_PAGINA[rangoDelMes(m.id, k).rango.key] : null; },
    // Rango vigente en ese mes: el recalificado el mes anterior, o el que Admin capturó a mano.
    comisionesPersona(persona, k) { const m = miembroDePersona(persona); return m ? comisionesDelMes(m.id, k) : null; },
    rangoVigente(persona, k) {
      const m = miembroDePersona(persona);
      if (!m) return null;
      const c = comisionesDelMes(m.id, k);
      return { rangoKey: A_PAGINA[c.info.rango.key], esManual: c.esManual, mesBase: mesAnterior(k) };
    },
    // Mejor rango logrado hasta ese mes (clave de la página) y el mes en que lo logró.
    rangoHistoricoPersona(persona, hasta) {
      const m = miembroDePersona(persona);
      if (!m) return null;
      const h = rangoHistorico(m.id, hasta || mesKey(new Date()));
      return { rangoKey: A_PAGINA[h.rango.key], label: h.rango.label, mesKey: h.mesKey };
    },
    // Boletos de rifa de ese mes según los puntos del árbol.
    boletosMes(persona, k) { const m = miembroDePersona(persona); if (!m) return null; const p = puntos(m, k); return boletos(p.p1 + p.p2); },
    puntosMes(persona, k) { const m = miembroDePersona(persona); return m ? puntos(m, k) : null; },
    // Rango a mostrar en su portal: el mayor entre el registrado en la página y el que ya calificó en el árbol.
    rangoMostrar(persona) {
      const registrado = (persona && persona.rangoActualKey) || 'sin_rango';
      const h = this.rangoHistoricoPersona(persona);
      if (!h) return registrado;
      const orden = ['sin_rango', 'plata', 'oro', 'diamante', 'corona'];
      return orden.indexOf(h.rangoKey) > orden.indexOf(registrado) ? h.rangoKey : registrado;
    }
  };

  // ---------- carga ----------
  let resolver;
  window.arbolMWListo = new Promise(r => { resolver = r; });
  setTimeout(() => resolver(false), 6000);

  // Pone la lista leída (del árbol completo o del resumen) y avisa.
  function cargar(lista) {
    miembros = (Array.isArray(lista) ? lista : []).filter(m => m && typeof m.id === 'string').map(m => Object.assign({}, m, { fullName: String(m.fullName || '') }));
    cache = new Map();
    hijosCache = null;
    const primera = !cargado;
    cargado = true;
    resolver(true);
    if (!primera) window.dispatchEvent(new CustomEvent('mw:arbol-actualizado'));
  }
  // Plan 2027: "No hizo acompañamiento" de la persona del resumen (raíz). El
  // resumen no lo trae en `arbol`, sino en meses[].comision.sinAcompanamiento.
  function conMarcasDelResumen(d) {
    const marcas = {};
    (Array.isArray(d.meses) ? d.meses : []).forEach(m => {
      const s = m && m.modo === 'mensual' && m.comision && m.comision.sinAcompanamiento;
      if (s && String(s.motivo || '').trim()) marcas[m.mes] = { motivo: String(s.motivo) };
    });
    if (!Object.keys(marcas).length) return d.arbol;
    return d.arbol.map(x => (x && x.leaderId === null ? Object.assign({}, x, { sinAcompanamiento: marcas }) : x));
  }
  function textoALista(valor) {
    try { const l = JSON.parse(valor || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; }
  }

  function arrancar() {
    if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length || typeof firebase.firestore !== 'function' || typeof firebase.auth !== 'function') { resolver(false); return; }
    let db, auth;
    try { db = firebase.firestore(); auth = firebase.auth(); } catch (e) { resolver(false); return; }
    let cortar = null;
    let turno = 0;
    auth.onAuthStateChanged(async user => {
      const mio = ++turno;
      if (cortar) { try { cortar(); } catch (e) { /* ya cortado */ } cortar = null; }
      if (!user) {
        // Cerró sesión: no se queda en memoria el árbol de la cuenta anterior.
        if (cargado) cargar([]);
        resolver(false);
        return;
      }
      let perfil = null;
      try {
        const s = await db.collection('users').doc(user.uid).get();
        perfil = s.exists ? s.data() : null;
      } catch (e) { perfil = null; }
      if (mio !== turno) return; // cambió la sesión mientras se leía el perfil
      if (!perfil || !perfil.rol || perfil.activa === false) { resolver(false); return; }

      if (ROLES_INTERNOS.includes(perfil.rol)) {
        cortar = db.collection('brilloArbol').doc('arbol').onSnapshot(
          s => cargar(s.exists ? textoALista(s.data().value) : []),
          () => resolver(false)
        );
      } else {
        const personaId = String(perfil.personaId || user.uid);
        cortar = db.collection('resumenEquipo').doc(personaId).onSnapshot(
          s => {
            const d = s.exists ? s.data() : null;
            cargar(d && !d.sinDatos && Array.isArray(d.arbol) ? conMarcasDelResumen(d) : []);
          },
          () => resolver(false)
        );
      }
    });
  }
  arrancar();
})();

// Si Admin cambia las reglas, se recalcula lo que ya estaba en memoria.
window.addEventListener('mw:configuracion-actualizada', () => { if (window.ArbolMW && typeof window.ArbolMW._limpiarCache === 'function') window.ArbolMW._limpiarCache(); });
