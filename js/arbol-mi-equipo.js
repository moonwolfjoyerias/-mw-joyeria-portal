// MW JOYERÍA — Árbol de tu equipo (Emprendedoras y Líderes), con los datos de mi-equipo
//
// Cada e/l ve SU rama del árbol de "mi-equipo" (la misma base que ya usan:
// proyecto gala-mw-2026, documento arbolEquipo/team-tree-v2), con sus
// puntos por periodo, resumen por línea, su auditoría de rango y el Excel
// de su equipo (los boletos de rifa se ven en Mi cuenta). Solo lee: lo edita
// Administración en BRILLO o en mi-equipo.
//
// Se encuentra a la persona por el vínculo que pone Administración en BRILLO
// (portalPersonaId); si no tiene, por su usuario (MW####) igual a la
// "Membresía" de mi-equipo, y si no, por su nombre completo. Los cálculos son
// copia de mi-equipo/index.html (y de BRILLO src/arbol/modelo.ts): si
// cambia uno, cambian los tres.
(function () {
  // Todos los cálculos viven en js/arbol-datos.js (window.ArbolMW).
  const A = () => window.ArbolMW;
  const etiquetaMes = k => A().etiquetaMes(k);
  const mesSiguiente = k => A().mesSiguiente(k);
  const mesAnterior = k => A().mesAnterior(k);
  const normalizar = s => A().normalizar(s);
  const puntos = (m, k) => A().puntos(m, k);
  const conLinea = id => A().conLinea(id);
  const hijosDe = () => A().hijosDe();
  // Cuentas dadas de baja (marca que pone BRILLO en el resumen): no se muestran en el árbol ni en
  // las listas, pero sus puntos siguen contando igual en líneas, rango y comisiones.
  const esBaja = m => !!(m && m.baja === true);
  const mesesConPuntos = () => A().mesesConPuntos();
  const rangoDelMes = (id, k) => A().rangoDelMes(id, k);
  const comisionesDelMes = (id, k) => A().comisionesDelMes(id, k);
  const tasasTexto = k => A().tasasTexto(k);

  let yo = null;
  let mk = null;
  let zoom = 1;
  let coincidencias = [];
  let iCoincidencia = 0;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const pts = n => Math.round(n).toLocaleString('es-MX');
  const mxn = n => '$' + (Math.round(n * 100) / 100).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function buscarme() {
    const id = typeof obtenerIdPersonaActualPortal === 'function' ? obtenerIdPersonaActualPortal() : null;
    const p = id && typeof obtenerPersonaPorId === 'function' ? obtenerPersonaPorId(id) : null;
    return p ? A().miembroDePersona(p) : null;
  }

  // ---------- pintar ----------
  const caja = () => document.getElementById('arbolMiEquipoCard');

  function pintar() {
    const el = caja();
    if (!el) return;
    if (!yo) {
      pintarLineas();
      el.innerHTML = `<div class="org-tree-card-header"><h3>Árbol de tu equipo</h3></div>
        <p class="hint">Todavía no encontramos tu lugar en el árbol. Pide a Administración que vincule tu cuenta con tu membresía.</p>`;
      return;
    }
    const meses = mesesConPuntos();
    if (!meses.includes(mk)) mk = meses[0];
    const p = puntos(yo, mk);
    const total = p.p1 + p.p2;
    const prof = conLinea(yo.id);
    const equipo = A().miembros.filter(m => prof.has(m.id) && m.id !== yo.id && !esBaja(m)).length;
    const r = rangoDelMes(yo.id, mk);
    const vig = comisionesDelMes(yo.id, mk);
    const mensual = A().esMensual(mk);
    // Son SUS compras personales (puntos propios), no las del equipo.
    const txt = window.ComisionesPeriodo ? window.ComisionesPeriodo.etiquetasComprasPropias(mensual)
      : (mensual ? { mes: 'Tus compras del mes' } : { p1: 'Tus compras del Periodo 1 (1 al 15)', p2: 'Tus compras del Periodo 2 (16 al fin de mes)', mes: 'Tus compras del mes' });
    el.innerHTML = `
      <div class="org-tree-card-header">
        <h3>Árbol de tu equipo</h3>
        <label class="arbol-me-mes">Mes <select id="arbolMeMes">${meses.map(k => `<option value="${k}" ${k === mk ? 'selected' : ''}>${etiquetaMes(k)}</option>`).join('')}</select></label>
      </div>
      <div class="arbol-me-cifras">
        ${mensual ? '' : `<div><span>${esc(txt.p1)}</span><b>${pts(p.p1)}</b></div>
        <div><span>${esc(txt.p2)}</span><b>${pts(p.p2)}</b></div>`}
        <div><span>${esc(txt.mes)}</span><b>${pts(total)}</b></div>
        ${equipo ? `<div><span>Personas en tu equipo</span><b>${equipo}</b></div>` : ''}
        <div><span>Tu rango vigente en ${etiquetaMes(mk)}</span><b>${esc(vig.info.rango.label)}</b></div>
        <div><span>Rango que vas logrando en ${etiquetaMes(mk)}</span><b>${esc(r.rango.label)}${!mensual && r.consolidaEn ? ` <small>(consolidado en P${r.consolidaEn})</small>` : ''}</b></div>
        ${mensual && vig.sinAcompanamiento ? `<div><span>Comisión de ${etiquetaMes(mk)}</span><b>$0 <small>(no hizo acompañamiento: ${esc(vig.sinAcompanamiento.motivo)})</small></b></div>` : ''}
      </div>
      <p class="hint">Tu rango vigente es el que calificaste en ${etiquetaMes(mesAnterior(mk))}${vig.esManual ? ' (asignado por Administración)' : ''}: con él se pagan tus comisiones de ${etiquetaMes(mk)}. Lo que logres en ${etiquetaMes(mk)} será tu rango de ${etiquetaMes(mesSiguiente(mk))}${mensual ? ' (desde enero 2027 todo se mide en el mes completo).' : '; si lo cumples en el Periodo 1 (al día 15) queda consolidado desde ahí.'}</p>
      ${equipo ? `
      <div class="arbol-me-acciones">
        ${document.getElementById('nivelesGrid') ? '' : '<button type="button" class="btn btn-outline" id="arbolMeLineas">Resumen por línea</button>'}
        <button type="button" class="btn btn-outline" id="arbolMeAuditoria">Mi auditoría de rango</button>
        <button type="button" class="btn btn-primary" id="arbolMeExcel">Descargar Excel de mi equipo</button>
      </div>
      <div class="tree-toolbar arbol-me-barra">
        <input type="text" id="arbolMeBuscar" placeholder="Buscar por nombre...">
        <span class="arbol-me-nav" id="arbolMeNav" style="display:none;"><button type="button" class="secondary" id="arbolMeAnt" aria-label="Anterior">‹</button> <span id="arbolMeCuenta"></span> <button type="button" class="secondary" id="arbolMeSig" aria-label="Siguiente">›</button></span>
        <span class="arbol-me-zoom"><button type="button" class="secondary" id="arbolMeMenos" aria-label="Reducir">－</button> <span id="arbolMeZoom">${Math.round(zoom * 100)}%</span> <button type="button" class="secondary" id="arbolMeMas" aria-label="Ampliar">＋</button></span>
      </div>
      <div class="org-tree-wrap arbol-me-lienzo" id="arbolMeLienzo"><div id="arbolMeArbol" style="zoom:${zoom}">${arbolHtml()}</div></div>` : '<p class="hint">Todavía no tienes personas debajo de ti en el árbol.</p>'}`;
    conectar();
    pintarLineas();
  }

  function arbolHtml() {
    const h = hijosDe();
    const prof = conLinea(yo.id);
    // Hijas visibles: si una está dada de baja, en su lugar van sus hijas (solo en la vista).
    const visibles = id => (h.get(id) || []).flatMap(x => (esBaja(x) ? visibles(x.id) : [x]));
    const nodo = (m, d) => {
      const p = puntos(m, mk);
      const linea = d === 0 ? 0 : prof.get(m.id) || d;
      const hs = visibles(m.id).slice().sort((a, b) => a.fullName.localeCompare(b.fullName));
      const html = `<div class="org-node ${d === 0 ? 'self' : `lvl-${((linea - 1) % 5) + 1}`}" data-nombre="${esc(normalizar(m.fullName))}">
        <span class="on-name">${esc(m.fullName)}</span>
        <span class="on-tag">${d === 0 ? 'Tú' : `Línea ${linea}`}</span>
        <span class="on-points">${A().esMensual(mk) ? `Mes ${pts(p.p1 + p.p2)}` : `P1 ${pts(p.p1)} · P2 ${pts(p.p2)}`}</span></div>`;
      return hs.length ? `<li>${html}<ul>${hs.map(x => nodo(x, d + 1)).join('')}</ul></li>` : `<li>${html}</li>`;
    };
    return `<div class="org-tree"><ul>${nodo(yo, 0)}</ul></div>`;
  }

  function conectar() {
    const $ = id => document.getElementById(id);
    $('arbolMeMes') && $('arbolMeMes').addEventListener('change', e => { mk = e.target.value; pintar(); });
    if (!$('arbolMeLienzo')) return;
    $('arbolMeLineas') && $('arbolMeLineas').addEventListener('click', () => abrirLineas());
    $('arbolMeAuditoria').addEventListener('click', abrirAuditoria);
    $('arbolMeExcel').addEventListener('click', descargarExcel);
    const ponerZoom = z => { zoom = Math.min(1.6, Math.max(0.4, +z.toFixed(2))); $('arbolMeArbol').style.zoom = zoom; $('arbolMeZoom').textContent = `${Math.round(zoom * 100)}%`; };
    $('arbolMeMenos').addEventListener('click', () => ponerZoom(zoom - 0.1));
    $('arbolMeMas').addEventListener('click', () => ponerZoom(zoom + 0.1));
    $('arbolMeBuscar').addEventListener('input', e => buscar(e.target.value));
    $('arbolMeAnt').addEventListener('click', () => irA(iCoincidencia - 1));
    $('arbolMeSig').addEventListener('click', () => irA(iCoincidencia + 1));
    const lienzo = $('arbolMeLienzo');
    requestAnimationFrame(() => { lienzo.scrollLeft = (lienzo.scrollWidth - lienzo.clientWidth) / 2; });
  }

  function buscar(texto) {
    const nodos = Array.from(document.querySelectorAll('#arbolMeArbol .org-node'));
    nodos.forEach(n => n.classList.remove('match', 'match-active'));
    const q = normalizar(texto);
    coincidencias = q ? nodos.filter(n => (n.getAttribute('data-nombre') || '').includes(q)) : [];
    coincidencias.forEach(n => n.classList.add('match'));
    document.getElementById('arbolMeNav').style.display = q ? '' : 'none';
    if (q && !coincidencias.length) document.getElementById('arbolMeCuenta').textContent = 'Sin resultados';
    if (coincidencias.length) irA(0);
  }
  function irA(i) {
    if (!coincidencias.length) return;
    iCoincidencia = (i + coincidencias.length) % coincidencias.length;
    coincidencias.forEach(n => n.classList.remove('match-active'));
    const n = coincidencias[iCoincidencia];
    n.classList.add('match-active');
    n.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    document.getElementById('arbolMeCuenta').textContent = `${iCoincidencia + 1} / ${coincidencias.length}`;
  }

  function modal(html, extra) {
    const overlay = document.getElementById('modalOverlay');
    const box = document.getElementById('modalBox');
    if (!overlay || !box) return;
    box.className = 'modal-box modal-box-xwide' + (extra ? ' ' + extra : '');
    box.innerHTML = `<button type="button" class="modal-close" id="arbolMeCerrar" aria-label="Cerrar">×</button>${html}`;
    window.MWFotoPerfil?.pintarEn(box);
    overlay.classList.add('open');
    const cerrar = () => { overlay.classList.remove('open'); box.className = 'modal-box'; };
    document.getElementById('arbolMeCerrar').addEventListener('click', cerrar);
    overlay.addEventListener('click', e => { if (e.target === overlay) cerrar(); }, { once: true });
  }

  function nivelesDeYo() {
    const prof = conLinea(yo.id);
    const niveles = new Map();
    A().miembros.forEach(m => { const d = prof.get(m.id); if (!d) return; if (!niveles.has(d)) niveles.set(d, []); niveles.get(d).push(m); });
    return niveles;
  }
  const visiblesDe = lista => (lista || []).filter(m => !esBaja(m));
  const bajasDe = lista => (lista || []).filter(esBaja);

  // Tarjetas "Línea 1…N" de Mi equipo (líderes): el resumen por línea del árbol.
  function pintarLineas() {
    const grid = document.getElementById('nivelesGrid');
    if (!grid) return;
    if (!yo) { grid.innerHTML = ''; return; }
    const niveles = nivelesDeYo();
    const totalPersonas = Array.from(niveles.values()).reduce((suma, lista) => suma + visiblesDe(lista).length, 0);
    const totalEl = document.getElementById('totalPersonasArbol');
    if (totalEl) totalEl.textContent = pts(totalPersonas);
    const maximo = Math.max(5, ...Array.from(niveles.keys()));
    grid.innerHTML = Array.from({ length: maximo }, (_, i) => i + 1).map(d => {
      const lista = niveles.get(d) || [];
      const total = lista.reduce((s, m) => { const p = puntos(m, mk); return s + p.p1 + p.p2; }, 0);
      return `<button type="button" class="team-level-card" style="text-align:left; cursor:pointer; width:100%;" data-linea="${d}">
        <div class="icon-circle"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="3.5"/><path d="M4 20c0-4 4-6 8-6s8 2 8 6"/></svg></div>
        <h4>Línea ${d}</h4>
        <span class="tl-count">${visiblesDe(lista).length}</span>
        <span class="tl-sub">Personas · ${pts(total)} pts · toca para ver</span>
      </button>`;
    }).join('');
    grid.querySelectorAll('[data-linea]').forEach(b => b.addEventListener('click', () => abrirLineas(Number(b.getAttribute('data-linea')))));
  }

  // "JUANA MARIA DEL CARMEN" → "Juana Maria del Carmen" (los códigos MW se quedan como están).
  const MENORES = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e']);
  const nombreBonito = n => String(n || '').trim().split(/\s+/).map((w, i) => {
    if (/\d/.test(w)) return w.toUpperCase();
    const l = w.toLocaleLowerCase('es-MX');
    return i > 0 && MENORES.has(l) ? l : l.charAt(0).toLocaleUpperCase('es-MX') + l.slice(1);
  }).join(' ');
  // Separa la membresía que a veces viene pegada al nombre ("… GRIMALDO MW25057").
  const separarCodigo = n => {
    const partes = String(n || '').trim().split(/\s+/);
    const codigo = partes.filter(w => /^\(?MW[\d-]+\)?$/i.test(w)).map(w => w.replace(/[()]/g, '').toUpperCase());
    return { nombre: nombreBonito(partes.filter(w => !/^\(?MW[\d-]+\)?$/i.test(w)).join(' ')), codigo: codigo[0] || '' };
  };
  const iniciales = n => nombreBonito(n).split(' ').filter(w => !/\d/.test(w) && !MENORES.has(w)).slice(0, 2).map(w => w[0]).join('');

  function bloqueLinea(d, todas, conTitulo) {
    const conPuntos = l => l.map(m => Object.assign({ m }, puntos(m, mk))).map(f => Object.assign(f, { total: f.p1 + f.p2 }));
    const filas = conPuntos(visiblesDe(todas)).sort((a, b) => b.total - a.total || a.m.fullName.localeCompare(b.m.fullName));
    // Las dadas de baja no se nombran, pero sus puntos siguen en el total de la línea.
    const bajas = conPuntos(bajasDe(todas));
    const sumar = (l, k) => l.reduce((s, f) => s + f[k], 0);
    const total = sumar(filas, 'total') + sumar(bajas, 'total');
    const conCompra = filas.filter(f => f.total > 0).length;
    const maximo = Math.max(1, ...filas.map(f => f.total));
    const num = (v, clase) => `<span class="lm-num${v ? '' : ' cero'}${clase ? ' ' + clase : ''}">${pts(v)}</span>`;
    const mensual = A().esMensual(mk);
    const cifras = (p1, p2, t) => (mensual ? `<span class="lm-cifra"><small>Mes</small>${num(t, 'total')}</span>`
      : `<span class="lm-cifra"><small>P1</small>${num(p1)}</span>
            <span class="lm-cifra"><small>P2</small>${num(p2)}</span>
            <span class="lm-cifra"><small>Total</small>${num(t, 'total')}</span>`);
    return `<section class="lm-bloque">
      ${conTitulo ? `<h4 class="lm-titulo-linea">Línea ${d}</h4>` : ''}
      <div class="lm-resumen">
        <div><span>Personas</span><b>${filas.length}</b></div>
        <div><span>Puntos de la línea</span><b>${pts(total)}</b></div>
        <div><span>Con compras este mes</span><b>${conCompra} de ${filas.length}</b></div>
      </div>
      <div class="lm-encabezado" aria-hidden="true">${mensual ? '<span>Persona</span><span>Puntos del mes</span>' : '<span>Persona</span><span>P1</span><span>P2</span><span>Total</span>'}</div>
      <ul class="lm-lista">${filas.map(f => `
        <li class="lm-fila${f.total ? '' : ' sin-compra'}">
          <span class="lm-avatar" aria-hidden="true"${f.m.portalPersonaId ? ` data-foto-persona="${esc(f.m.portalPersonaId)}"` : ''}${(separarCodigo(f.m.fullName).codigo || f.m.clientCode) ? ` data-foto-usuario="${esc(separarCodigo(f.m.fullName).codigo || f.m.clientCode)}"` : ''}>${esc(iniciales(f.m.fullName))}</span>
          <span class="lm-persona">
            <span class="lm-nombre">${esc(separarCodigo(f.m.fullName).nombre)}${(separarCodigo(f.m.fullName).codigo || f.m.clientCode) ? ` <span class="lm-codigo">${esc(separarCodigo(f.m.fullName).codigo || f.m.clientCode)}</span>` : ''}</span>
            <span class="lm-barra" aria-hidden="true"><span style="width:${Math.round((f.total / maximo) * 100)}%"></span></span>
          </span>
          <span class="lm-cifras">
            ${cifras(f.p1, f.p2, f.total)}
          </span>
        </li>`).join('')}${bajas.length ? `
        <li class="lm-fila lm-bajas">
          <span class="lm-avatar" aria-hidden="true">·</span>
          <span class="lm-persona"><span class="lm-nombre">${bajas.length === 1 ? 'Una cuenta dada de baja' : `${bajas.length} cuentas dadas de baja`}</span></span>
          <span class="lm-cifras">
            ${cifras(sumar(bajas, 'p1'), sumar(bajas, 'p2'), sumar(bajas, 'total'))}
          </span>
        </li>` : ''}</ul>
    </section>`;
  }

  function abrirLineas(soloLinea) {
    const niveles = nivelesDeYo();
    const lineas = Array.from(niveles.keys()).filter(d => !soloLinea || d === soloLinea).sort((a, b) => a - b);
    const html = lineas.map(d => bloqueLinea(d, niveles.get(d), !soloLinea)).join('');
    modal(`<div class="lm-cabeza"><h3>${soloLinea ? `Línea ${soloLinea}` : 'Resumen por línea'}</h3>
      <p class="modal-sub">${esc(separarCodigo(yo.fullName).nombre)} · ${etiquetaMes(mk)}</p></div>
      ${html || '<p class="hint">Todavía no hay personas en esta línea.</p>'}`, 'linea-modal');
  }

  function abrirAuditoria() {
    const info = rangoDelMes(yo.id, mk);
    const hist = A().rangoHistorico(yo.id, mk).rango;
    const vig = comisionesDelMes(yo.id, mk);
    const M = info.mensual;
    const R = A().reglas(mk);
    const ok = b => (b ? '<span class="arbol-me-ok">✓</span>' : '<span class="arbol-me-no">✗</span>');
    const dato = (t, v) => `<div><span>${t}</span><b>${v}</b></div>`;
    const filas = info.evaluaciones.map(e => `<tr class="${e.rango.key === info.rango.key ? 'arbol-me-gana' : ''}">
      <td><b>${e.rango.label}</b></td>
      <td>${ok(e.okProduccion)} ${pts(e.validaMes)} / ${pts(e.rango.produccion)}</td>
      <td>${ok(e.okActivas)} ${info.activas} / ${e.rango.activas}<br><small>≥500 sumando el mes</small></td>
      <td>${ok(e.okCalificadas)} ${info.calificadas} / ${e.rango.calificadas}<br><small>${M ? `≥${pts(R.calificadaMes)} en el mes` : `P1: ${info.calificadasP1} · P2: ${info.calificadasP2} (en cada periodo)`}</small></td>
      <td>${ok(e.okCompra)} ${mxn(e.valorCompra)} / ${mxn(e.rango.compraLider)}<br><small>${M ? 'compra del mes completo' : e.soloUnPeriodo ? 'el mayor de P1 o P2' : 'el menor de P1 y P2'}</small></td>
      <td>${e.rango.key === info.rango.key ? '<b class="arbol-me-ok">Recalifica</b>' : (e.califica ? 'También cumple' : '<span class="arbol-me-no">No</span>')}</td></tr>`).join('');
    const lineas = info.lines.map((l, i) => {
      const propia = l.total - l.totalSinLider;
      return `<tr><td>${esc(l.nombre)}${i === 0 ? ' <small>(más fuerte)</small>' : ''}</td><td>${l.personas}</td>${M ? '' : `<td>${pts(l.p1)}</td><td>${pts(l.p2)}</td>`}<td><b>${pts(l.total)}</b></td><td>${pts(i === 0 ? propia + l.totalSinLider * A().TOPE_LINEA : l.total)}</td></tr>`;
    }).join('');
    modal(`<h3>Mi auditoría de rango</h3><p class="modal-sub">${esc(yo.fullName)} — ${etiquetaMes(mk)}</p>
      <div class="arbol-me-cifras">
        ${dato('Rango histórico', hist.label)}
        ${dato('Rango recalificado este mes', info.rango.label + (!M && info.consolidaEn ? ` (consolida en P${info.consolidaEn})` : ''))}
        ${dato('Producción mensual', pts(info.produccion) + ' pts')}
        ${M ? `${dato(`Activas del mes (≥${pts(R.activaMes)} en el mes)`, `${info.activas}`)}
        ${dato(`Calificadas del mes (≥${pts(R.calificadaMes)} en el mes)`, `${info.calificadas}`)}
        ${dato('Compra personal del mes', mxn(info.compraMes))}` : `${dato(`Activas del mes (≥${A().MIN_ACTIVA} sumando P1 + P2)`, `${info.activas}<br><small>de ellas compraron en P1: ${info.activasP1} · en P2: ${info.activasP2}</small>`)}
        ${dato(`Calificadas (≥${A().MIN_CALIFICADA}, en cada periodo)`, `${info.calificadas}<br><small>P1: ${info.calificadasP1} · P2: ${info.calificadasP2}</small>`)}
        ${dato('Compra personal P1 / P2', `${mxn(info.compraP1)} / ${mxn(info.compraP2)}`)}`}
        ${dato('Puntos válidos para rango', pts(info.validaMes) + ' pts')}
        ${dato(`Niveles que cobra desde ${etiquetaMes(mesSiguiente(mk))}`, tasasTexto(info.rango.key, mesSiguiente(mk)))}
        ${dato(`Comisión de ${etiquetaMes(mk)} (neto sin IVA)`, `${mxn(vig.total)} · rango vigente ${vig.info.rango.label}${vig.esManual ? ' (asignado)' : ''}${vig.sinAcompanamiento ? ` · no hizo acompañamiento: ${esc(vig.sinAcompanamiento.motivo)}` : ''}`)}
      </div>
      <p class="hint">El rango recalificado en ${etiquetaMes(mk)} se aplica a las comisiones de ${etiquetaMes(mesSiguiente(mk))}. La línea más fuerte cuenta 100% de la compra de quien la encabeza y 50% de su equipo; las demás líneas cuentan completas.</p>
      <div class="arbol-me-tabla"><table><thead><tr><th>Rango</th><th>Producción válida</th><th>Activas</th><th>Calificadas</th><th>Compra personal</th><th>Resultado</th></tr></thead><tbody>${filas}</tbody></table></div>
      <h4>Producción por líneas</h4>
      ${info.lines.length ? `<div class="arbol-me-tabla"><table><thead><tr><th>Patrocinada directa</th><th>Personas</th>${M ? '' : '<th>P1</th><th>P2</th>'}<th>Producción</th><th>Válidos para rango</th></tr></thead><tbody>${lineas}</tbody></table></div>` : '<p class="hint">No tienes patrocinadas directas.</p>'}`, 'modal-box-pantalla');
  }

  // js/exportar-xlsx.js se baja la primera vez que se toca (cargar-herramienta.js).
  async function descargarExcel() {
    if (!window.MWExcel && typeof cargarHerramientaMW === 'function') {
      try { await cargarHerramientaMW('exportar-xlsx'); } catch (e) { if (typeof mostrarToast === 'function') mostrarToast('No se pudo preparar el Excel. Revisa tu conexión e inténtalo de nuevo.'); return; }
    }
    if (!window.MWExcel) return;
    const prof = conLinea(yo.id);
    const todas = A().miembros.filter(m => prof.has(m.id) && m.id !== yo.id);
    const hoyX = new Date().toLocaleDateString('es-MX', { day: '2-digit', month: 'long', year: 'numeric' });
    const archivo = `equipo-${yo.fullName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-')}-${mk}.xlsx`;
    if (A().esMensual(mk)) {
      // Plan 2027: puntos del mes completo (sin P1/P2).
      const filasM = todas.filter(m => !esBaja(m))
        .sort((a, b) => prof.get(a.id) - prof.get(b.id) || a.fullName.localeCompare(b.fullName))
        .map(m => { const p = puntos(m, mk); return [m.fullName, `Línea ${prof.get(m.id)}`, p.p1 + p.p2]; });
      const bajasM = todas.filter(esBaja).map(m => puntos(m, mk));
      const filaBajasM = bajasM.length ? [[`Cuentas dadas de baja (${bajasM.length})`, '', bajasM.reduce((s, p) => s + p.p1 + p.p2, 0)]] : [];
      MWExcel.descargar({
        nombre: 'Equipo', sinEncabezado: true, columnas: [{ ancho: 28 }, { ancho: 12 }, { ancho: 16 }],
        filas: [
          ['Líder', yo.fullName], ['Mes consultado', `${etiquetaMes(mk)} (mes completo)`], ['Generado', hoyX], ['Personas en el equipo', filasM.length], [],
          ['Nombre completo', 'Línea', 'Puntos del mes'], ...filasM, ...filaBajasM, [], ['TOTAL', '', filasM.concat(filaBajasM).reduce((s, f) => s + f[2], 0)]
        ]
      }, archivo);
      return;
    }
    const filas = todas.filter(m => !esBaja(m))
      .sort((a, b) => prof.get(a.id) - prof.get(b.id) || a.fullName.localeCompare(b.fullName))
      .map(m => { const p = puntos(m, mk); return [m.fullName, `Línea ${prof.get(m.id)}`, p.p1, p.p2, p.p1 + p.p2]; });
    // Las dadas de baja van juntas y sin nombre: el TOTAL no cambia.
    const bajas = todas.filter(esBaja).map(m => puntos(m, mk));
    const filaBajas = bajas.length ? [[`Cuentas dadas de baja (${bajas.length})`, '', bajas.reduce((s, p) => s + p.p1, 0), bajas.reduce((s, p) => s + p.p2, 0), bajas.reduce((s, p) => s + p.p1 + p.p2, 0)]] : [];
    const suma = i => filas.concat(filaBajas).reduce((s, f) => s + f[i], 0);
    const hoy = new Date().toLocaleDateString('es-MX', { day: '2-digit', month: 'long', year: 'numeric' });
    MWExcel.descargar({
      nombre: 'Equipo',
      sinEncabezado: true,
      columnas: [{ ancho: 28 }, { ancho: 12 }, { ancho: 16 }, { ancho: 16 }, { ancho: 10 }],
      filas: [
        ['Líder', yo.fullName], ['Mes consultado', etiquetaMes(mk)], ['Generado', hoy], ['Personas en el equipo', filas.length], [],
        ['Nombre completo', 'Línea', 'Puntos Periodo 1', 'Puntos Periodo 2', 'Total'],
        ...filas, ...filaBajas, [], ['TOTAL', '', suma(2), suma(3), suma(4)]
      ]
    }, `equipo-${yo.fullName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-')}-${mk}.xlsx`);
  }

  // ---------- arranque ----------
  document.addEventListener('DOMContentLoaded', async () => {
    const el = caja();
    if (!el) return;
    el.innerHTML = '<p class="hint">Cargando el árbol de tu equipo…</p>';
    if (typeof personasRepoListo !== 'undefined') { try { await personasRepoListo; } catch (e) { /* sigue */ } }
    const ok = window.arbolMWListo ? await window.arbolMWListo : false;
    if (!ok || !A() || !A().cargado) { el.innerHTML = '<p class="hint">No se pudo cargar el árbol de tu equipo. Revisa tu conexión.</p>'; return; }
    mk = A().mesKey(new Date());
    const refrescar = () => { yo = buscarme(); pintar(); };
    refrescar();
    window.addEventListener('mw:arbol-actualizado', refrescar);
  });
})();
