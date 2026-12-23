// MW JOYERÍA — Dashboard de Líder (Inicio)
// Depende de RANGOS_MW (lider-ejemplo.js). Antes también leía
// LIDER_EJEMPLO/EQUIPO_NIVELES_EJEMPLO — BUG reportado tras lanzar a
// producción: cualquier líder real veía el equipo/producción/rango de
// la cuenta de ejemplo en vez de los suyos (en blanco/cero si todavía
// no tiene rango asignado). Ahora usa el registro real de la persona
// con sesión abierta (personas-ejemplo.js), mismo patrón que ya usa
// js/lider-cuenta.js y js/mi-equipo.js para lo mismo.

let miPersonaLider = null;

document.addEventListener('DOMContentLoaded', async () => {
  if (typeof personasRepoListo !== 'undefined') await personasRepoListo;

  const idActual = typeof obtenerIdPersonaActualPortal === 'function' ? obtenerIdPersonaActualPortal() : null;
  miPersonaLider = idActual && typeof obtenerPersonaPorId === 'function' ? obtenerPersonaPorId(idActual) : null;

  renderRankHero();
  renderStatCards();
  renderProgresoRango();
  renderEquipoNiveles();

  document.getElementById('verBeneficiosBtn')?.addEventListener('click', abrirModalBeneficios);
});

// Rango y stats reales de la líder con sesión abierta — nunca null:
// stats en cero y 'sin_rango' si todavía no se le ha asignado nada
// (mismos valores por defecto que ya pone crearPersonaEjemplo()).
function miRangoActualKeyLider() {
  if (miPersonaLider && window.ArbolMW) return window.ArbolMW.rangoMostrar(miPersonaLider);
  return miPersonaLider?.rangoActualKey || 'sin_rango';
}

// BUG reportado tras lanzar a producción: aunque ya no leía
// LIDER_EJEMPLO, seguía leyendo persona.stats — un campo estático que
// nadie recalcula. Ahora usa el mismo motor real que Mi cuenta/Admin
// (calcularStatsRangoLider en compras-modelo.js, a partir del equipo y
// las compras liquidadas de verdad), así Inicio y Mi cuenta nunca
// pueden mostrar números distintos para la misma líder.
function misStatsLider() {
  if (miPersonaLider && typeof calcularStatsRangoLider === 'function') {
    const mesKey = typeof mesKeyActualComprasModelo === 'function' ? mesKeyActualComprasModelo() : new Date().toISOString().slice(0, 7);
    const subPeriodo = typeof subPeriodoActualComprasModelo === 'function' ? subPeriodoActualComprasModelo() : (new Date().getDate() <= 15 ? 'p1' : 'p2');
    return calcularStatsRangoLider(miPersonaLider, mesKey, subPeriodo);
  }
  return miPersonaLider?.stats || {
    personasActivas: 0,
    produccionGrupalMes: 0,
    personasCalificadas: 0,
    compraPersonalPeriodo1: 0,
    compraPersonalPeriodo2: 0
  };
}

// Tabla de referencia: qué gana cada rango (comisión por nivel de
// equipo + bono al alcanzarlo) — a diferencia de renderProgresoRango(),
// que solo muestra el avance de ESTA líder, aquí se listan TODOS los
// rangos para que sepa qué hay más adelante en el Plan MW.
function abrirModalBeneficios() {
  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box) return;

  const rangosConBeneficio = RANGOS_MW.filter(r => r.key !== 'sin_rango');

  box.innerHTML = `
    <button class="modal-close" data-close>&times;</button>
    <h3>Beneficios por rango</h3>
    <p class="modal-sub">Lo que gana cada rango del Plan MW — comisión por nivel de tu equipo y el bono al alcanzarlo.</p>
    <div style="overflow-x:auto;margin-top:0.8rem;">
      <table style="width:100%;border-collapse:collapse;font-size:0.88rem;">
        <thead>
          <tr style="text-align:left;border-bottom:1px solid var(--mw-border);">
            <th style="padding:0.5rem 0.6rem;">Rango</th>
            <th style="padding:0.5rem 0.6rem;">Nivel 1</th>
            <th style="padding:0.5rem 0.6rem;">Nivel 2</th>
            <th style="padding:0.5rem 0.6rem;">Nivel 3</th>
            <th style="padding:0.5rem 0.6rem;">Nivel 4</th>
            <th style="padding:0.5rem 0.6rem;">Nivel 5</th>
            <th style="padding:0.5rem 0.6rem;">Bono al subir</th>
          </tr>
        </thead>
        <tbody>
          ${rangosConBeneficio.map(r => {
            const pct = (typeof COMISIONES_PCT !== 'undefined' && COMISIONES_PCT[r.key]) || [0, 0, 0, 0, 0];
            const bono = (typeof BONOS_RANGO !== 'undefined' && BONOS_RANGO[r.key]) || 0;
            const esActual = r.key === miRangoActualKeyLider();
            return `
              <tr style="border-bottom:1px solid var(--mw-border);${esActual ? 'background:var(--mw-lilac-soft);' : ''}">
                <td style="padding:0.5rem 0.6rem;font-weight:600;">${r.label}${esActual ? ' <span style="font-weight:400;color:var(--mw-accent-text);">(tú)</span>' : ''}</td>
                ${pct.map(p => `<td style="padding:0.5rem 0.6rem;">${p > 0 ? p + '%' : '—'}</td>`).join('')}
                <td style="padding:0.5rem 0.6rem;">${fmtMoney(bono)}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
    <p class="modal-sub" style="margin-top:0.8rem;">Los niveles son las generaciones de tu red (hasta 5 niveles hacia abajo).</p>
    <p class="modal-sub">El bono por rango se otorga una sola vez: la primera vez que alcanzas ese rango. Si bajas y vuelves a alcanzarlo, no se vuelve a pagar.</p>
    <p class="modal-sub">Tu rango más alto queda como reconocimiento permanente, pero tu comisión de cada mes se calcula según el rango que realmente cumples ese mes — si un mes no te recalificas, tu comisión de ese mes se calcula con un rango menor.</p>
  `;
  box.classList.add('modal-box-wide');
  overlay.classList.add('open');

  const cerrar = () => {
    overlay.classList.remove('open');
    box.classList.remove('modal-box-wide');
  };
  box.querySelector('[data-close]')?.addEventListener('click', cerrar);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) cerrar(); }, { once: true });
}

// Un rango desconocido o todavía sin calcular (ej. una líder sin compras
// en el periodo) cuenta como "Sin Rango" — antes daba -1 y la página
// tronaba al leer RANGOS_MW[-1].label, dejando secciones sin pintar.
function idxRango(key) {
  return Math.max(0, RANGOS_MW.findIndex(r => r.key === key));
}

function fmtMoney(n) {
  return `$${n.toLocaleString('es-MX')}`;
}
// Producción grupal (requisito de rango) se mide en "puntos", no en
// pesos (Plan MW, Sección 1) — aunque hoy 1 punto = 1 peso de compra,
// nunca se le pone signo de $.
function fmtPuntos(n) {
  return `${Math.round(n).toLocaleString('es-MX')} puntos`;
}
// Misma regla que js/plan-mw-admin.js → cumpleCompraPersonalRango: Plata
// y Oro exigen $1,500 en AMBOS periodos; Diamante y Corona, $3,000 pero
// solo en el periodo de consolidación (el mayor de los dos). Copiada
// aquí (no importada) porque esta página todavía usa datos de ejemplo
// desconectados del motor real de Plan MW — ver nota de arquitectura.
function cumpleCompraPersonalRangoLider(rangoKey, p1, p2, montoRequerido) {
  const soloUnPeriodo = rangoKey === 'diamante' || rangoKey === 'corona';
  const valorComparado = soloUnPeriodo ? Math.max(p1, p2) : Math.min(p1, p2);
  return { cumple: valorComparado >= montoRequerido, soloUnPeriodo };
}

// Requisito de un rango: el de Configuración de Admin (rango_{key}_personas,
// _produccion, _compra, _calificado) si existe; si no, el de RANGOS_MW.
function requisitoRangoLider(rango, campo, parametro) {
  const v = typeof obtenerValorVigente === 'function' ? obtenerValorVigente('rango', `${rango.key}_${parametro}`) : undefined;
  return typeof v === 'number' && Number.isFinite(v) ? v : rango[campo];
}

function renderRankHero() {
  const idx = idxRango(miRangoActualKeyLider());
  const rango = RANGOS_MW[idx];
  const sinRango = rango.key === 'sin_rango';
  const esUltimo = idx === RANGOS_MW.length - 1;
  const siguiente = esUltimo ? null : RANGOS_MW[idx + 1];
  setText('rankHeroLabel', sinRango ? 'Aún sin rango' : rango.label);
  setText('rankHeroNote', siguiente
    ? `${sinRango ? 'Tu primera meta' : 'Siguiente meta'}: ${siguiente.label}`
    : 'Estás en el rango más alto');
  const hero = document.getElementById('rankHero');
  if (hero) hero.classList.toggle('rank-hero--sin-rango', sinRango);
}

// Texto único de la compra personal (mismo en la tarjeta y en la lista de
// requisitos): Plata y Oro la piden en cada periodo; Diamante y Corona
// solo en el periodo de consolidación.
function textoPeriodoCompraLider(rangoKey) {
  return rangoKey === 'diamante' || rangoKey === 'corona' ? 'en el periodo de consolidación' : 'en cada periodo';
}

// Tarjeta "Compra personal": lo que lleva ESTE periodo contra lo que pide
// el siguiente rango (o el suyo, si ya está en el más alto).
function datosCompraPersonalLider(stats, idx, subPeriodo) {
  const meta = RANGOS_MW[Math.min(idx + 1, RANGOS_MW.length - 1)];
  const lleva = subPeriodo === 'p2' ? (stats.compraPersonalPeriodo2 || 0) : (stats.compraPersonalPeriodo1 || 0);
  return { lleva, pide: requisitoRangoLider(meta, 'compra', 'compra'), meta, mantener: idx === RANGOS_MW.length - 1 };
}

function renderStatCards() {
  const stats = misStatsLider();
  const { personasActivas, produccionGrupalMes, personasCalificadas } = stats;
  setText('statPersonas', personasActivas);
  setText('statProduccion', fmtPuntos(produccionGrupalMes));
  setText('statCalificado', personasCalificadas);
  const subPeriodo = typeof subPeriodoActualComprasModelo === 'function' ? subPeriodoActualComprasModelo() : (new Date().getDate() <= 15 ? 'p1' : 'p2');
  const c = datosCompraPersonalLider(stats, idxRango(miRangoActualKeyLider()), subPeriodo);
  setText('statCompra', fmtMoney(Math.round(c.lleva)));
  setText('statCompraMeta', `de ${fmtMoney(c.pide)} ${c.mantener ? 'para mantener' : 'para'} ${c.meta.label}, ${textoPeriodoCompraLider(c.meta.key)}`);
}

// Estado de cada punto de la línea Sin Rango → … → Corona según el rango
// que la persona TIENE (no según la producción): ✓ solo en los ya
// alcanzados, la meta resaltada y los demás vacíos.
function estadosLineaRangos(idxActual, total) {
  return Array.from({ length: total }, (_, i) => {
    if (i === 0 && idxActual === 0) return 'actual';
    if (i <= idxActual) return 'alcanzado';
    if (i === idxActual + 1) return 'meta';
    return 'pendiente';
  });
}

function renderProgresoRango() {
  const idxActual = idxRango(miRangoActualKeyLider());
  const esUltimo = idxActual === RANGOS_MW.length - 1;
  const siguiente = esUltimo ? null : RANGOS_MW[idxActual + 1];
  const { personasActivas, produccionGrupalMes, personasCalificadas, compraPersonalPeriodo1, compraPersonalPeriodo2 } = misStatsLider();

  // Línea de tiempo (todos los rangos, avance según producción grupal acumulada)
  const nodesWrap = document.getElementById('rankNodes');
  const estados = estadosLineaRangos(idxActual, RANGOS_MW.length);
  const iconos = {
    alcanzado: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6L9 17l-5-5"/></svg>',
    actual: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="12" cy="12" r="4.5"/></svg>',
    meta: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9L12 2z"/></svg>',
    pendiente: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="4"/></svg>'
  };
  const clases = { alcanzado: 'reached', actual: 'current', meta: 'goal', pendiente: '' };
  nodesWrap.innerHTML = RANGOS_MW.map((r, i) => `
      <div class="timeline-node ${clases[estados[i]]}">
        <div class="node-circle">${iconos[estados[i]]}</div>
        <span class="node-label">${r.label}<br>${fmtPuntos(r.produccion)}</span>
        ${estados[i] === 'meta' ? '<span class="node-tag">Tu meta</span>' : ''}
      </div>
    `).join('');

  // La barra llega al rango que tiene y avanza dentro del tramo hacia la
  // meta según su producción grupal (solo dibujo; no cambia el rango).
  const tramo = 100 / (RANGOS_MW.length - 1);
  const avanceTramo = siguiente && siguiente.produccion > RANGOS_MW[idxActual].produccion
    ? Math.max(0, Math.min(1, (produccionGrupalMes - RANGOS_MW[idxActual].produccion) / (siguiente.produccion - RANGOS_MW[idxActual].produccion)))
    : 0;
  const pctFill = Math.min(100, idxActual * tramo + avanceTramo * tramo * 0.95);
  document.getElementById('rankFill').style.width = `${pctFill}%`;

  const tituloProgreso = document.getElementById('progresoTitulo');
  const subProgreso = document.getElementById('progresoSub');
  if (siguiente) {
    tituloProgreso.innerHTML = `Progreso hacia ${siguiente.label.toUpperCase()} <span class="icon-inline"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9L12 2z"/></svg></span>`;
    const faltante = Math.max(0, siguiente.produccion - produccionGrupalMes);
    subProgreso.textContent = faltante > 0
      ? `Te faltan ${fmtPuntos(faltante)} de producción grupal para alcanzar ${siguiente.label}.`
      : `¡Ya cumples la producción grupal para ${siguiente.label}! Revisa los demás requisitos abajo.`;
  } else {
    tituloProgreso.innerHTML = '¡Estás en el rango más alto! <span class="icon-inline"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9L12 2z"/></svg></span>';
    subProgreso.textContent = 'Sigue así para mantenerte en Corona el próximo mes.';
  }

  // Checklist de los otros 3 requisitos, comparados contra el SIGUIENTE rango
  const checklist = document.getElementById('rankChecklist');
  // En el rango más alto no hay "Siguiente rango": se oculta el panel.
  document.getElementById('progresoRango')?.classList.toggle('sin-siguiente', !siguiente);
  if (!siguiente) {
    checklist.innerHTML = '';
    return;
  }

  const compra = cumpleCompraPersonalRangoLider(siguiente.key, compraPersonalPeriodo1, compraPersonalPeriodo2, siguiente.compra);
  const items = [
    {
      label: 'Personas activas',
      cumple: personasActivas >= siguiente.personas,
      valores: `${personasActivas} / ${siguiente.personas}`,
    },
    {
      label: `Compra personal (${textoPeriodoCompraLider(siguiente.key)})`,
      cumple: compra.cumple,
      valores: `${fmtMoney(compraPersonalPeriodo1)} y ${fmtMoney(compraPersonalPeriodo2)} / ${fmtMoney(siguiente.compra)}`,
    },
    {
      label: 'Equipo calificado',
      cumple: personasCalificadas >= siguiente.calificado,
      valores: `${personasCalificadas} / ${siguiente.calificado} personas`,
    },
  ];

  checklist.innerHTML = items.map(it => `
    <div class="check-item ${it.cumple ? 'met' : 'unmet'}">
      <span class="check-icon">
        ${it.cumple
          ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6L6 18M6 6l12 12"/></svg>'}
      </span>
      <span class="check-label">${it.label}</span>
      <span class="check-values">${it.valores}</span>
    </div>
  `).join('');

  // Panel de siguiente rango (beneficios)
  setText('nextRankLabel', siguiente.label.toUpperCase());
}

// Mismo cálculo por niveles que ya usa js/mi-equipo.js
// (calcularDescendenciaPersona) — nunca un arreglo de ejemplo aparte.
function calcularEquipoNivelesLider() {
  const niveles = [1, 2, 3, 4, 5].map(nivel => ({ nivel, personasActivas: 0, nombres: [] }));
  if (!miPersonaLider || typeof calcularDescendenciaPersona !== 'function') return niveles;

  const { conNivel } = calcularDescendenciaPersona(miPersonaLider.id);
  conNivel.forEach(({ persona, nivel }) => {
    if (nivel < 1 || nivel > 5 || persona.estado !== 'activa') return;
    const n = niveles[nivel - 1];
    n.personasActivas += 1;
    n.nombres.push(nombreCompletoPersona(persona));
  });
  return niveles;
}

function renderEquipoNiveles() {
  const wrap = document.getElementById('equipoNivelesGrid');
  wrap.innerHTML = calcularEquipoNivelesLider().map(n => {
    const avatares = n.nombres.slice(0, 4).map(nom => {
      const iniciales = nom.split(' ').map(p => p[0]).join('').toUpperCase();
      return `<span class="tl-avatar">${iniciales}</span>`;
    }).join('');
    const extra = n.nombres.length > 4 ? `<span class="tl-avatar more">+${n.nombres.length - 4}</span>` : '';
    const contenidoAvatares = n.personasActivas > 0
      ? `<div class="tl-avatars">${avatares}${extra}</div>`
      : `<span class="tl-empty">Sin integrantes todavía</span>`;

    return `
      <div class="team-level-card">
        <div class="icon-circle">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="3.5"/><path d="M4 20c0-4 4-6 8-6s8 2 8 6"/></svg>
        </div>
        <h4>Nivel ${n.nivel}</h4>
        <span class="tl-count">${n.personasActivas}</span>
        <span class="tl-sub">Personas activas</span>
        ${contenidoAvatares}
      </div>
    `;
  }).join('');
}
