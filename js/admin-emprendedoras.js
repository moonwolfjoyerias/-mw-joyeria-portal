// MW JOYERÍA — Admin: Emprendedoras / Líderes
//
// Centro único de gestión de personas para Administración: buscar,
// filtrar, consultar el perfil completo (Información, Compras,
// Apartados, Plan MW y — si es Líder — Equipo y Rango) y editar.
//
// Reutiliza:
// - js/personas-ejemplo.js — registro de personas (nuevo, ver ese archivo).
// - js/apartados-modelo.js + js/staff-apartados-ejemplo.js — MISMAS
//   ventanas de apartado que usan Staff/Encargado/Admin, sin datos paralelos.
// - js/lider-ejemplo.js (RANGOS_MW) — MISMOS umbrales de rango reales.
// - js/admin-comun.js — abrirAutorizacionAdmin / registrarAuditoriaAdmin.
//
// Fase 2 (Firebase): el registro de personas ya sincroniza con
// Firestore — ver js/personas-firestore-sync.js.

let personaSeleccionadaId = null;
let modoEdicionPersona = false;
let liderSeleccionadoEdicion = null; // { id, nombre } mientras se edita
let equipoAutocompleteSeleccionado = null;

document.addEventListener('DOMContentLoaded', async () => {

  if (typeof apartadosRepoListo !== 'undefined') await apartadosRepoListo;
  if (typeof personasRepoListo !== 'undefined') await personasRepoListo;

  if (typeof procesarCierresMensualesPlanMWTodas === 'function') procesarCierresMensualesPlanMWTodas();
  verificarAscensosPendientes();
  verificarRecompensasConstancia();
  renderFiltroLideres();
  renderFiltroRangos();
  aplicarBusquedaPersonas();
  inicializarEventosPersonas();

  // Enlace directo a un perfil (usado por "Ver perfil completo" desde
  // Admin → Plan MW, y por las notificaciones de rango/constancia/
  // apartados): admin-emprendedoras-lideres.html?persona=ID&tab=TAB
  const paramsUrl = new URLSearchParams(window.location.search);
  const idDesdeUrl = paramsUrl.get('persona');
  const tabDesdeUrl = paramsUrl.get('tab');
  if (idDesdeUrl && obtenerPersonaPorId(idDesdeUrl)) {
    seleccionarPersonaAdmin(idDesdeUrl);
    const tabsValidas = ['info', 'compras', 'apartados', 'planmw', 'equipo'];
    if (tabDesdeUrl && tabsValidas.includes(tabDesdeUrl) && document.querySelector(`.profile-tab-btn[data-tab="${tabDesdeUrl}"]`)) {
      cambiarTabPerfil(tabDesdeUrl);
    }
  }

});

// ============================================================
// FILTROS
// ============================================================

function renderFiltroLideres() {
  const select = document.getElementById('filterLider');
  if (!select) return;
  const lideres = obtenerPersonas().filter(p => p.tipo === 'lider');
  select.innerHTML = `<option value="">Todas las líderes</option>` +
    lideres.map(l => `<option value="${l.id}">${escapeHTMLPersonas(nombreCompletoPersona(l))}</option>`).join('');
}

function renderFiltroRangos() {
  const select = document.getElementById('filterRango');
  if (!select) return;
  select.innerHTML = `<option value="">Todos los rangos</option>` +
    RANGOS_MW.map(r => `<option value="${r.key}">${r.label}</option>`).join('');
}

function inicializarEventosPersonas() {

  document.getElementById('personaSearchInput')?.addEventListener('input', aplicarBusquedaPersonas);
  document.getElementById('filterTipo')?.addEventListener('change', aplicarBusquedaPersonas);
  document.getElementById('filterEstado')?.addEventListener('change', aplicarBusquedaPersonas);
  document.getElementById('filterCategoria')?.addEventListener('change', aplicarBusquedaPersonas);
  document.getElementById('filterLider')?.addEventListener('change', aplicarBusquedaPersonas);
  document.getElementById('filterRango')?.addEventListener('change', aplicarBusquedaPersonas);

  document.getElementById('modalOverlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'modalOverlay') cerrarModalPersonas();
  });

}

function aplicarBusquedaPersonas() {

  const texto = (document.getElementById('personaSearchInput')?.value || '').toLowerCase().trim();
  const tipo = document.getElementById('filterTipo')?.value || '';
  const estado = document.getElementById('filterEstado')?.value || '';
  const categoria = document.getElementById('filterCategoria')?.value || '';
  const liderId = document.getElementById('filterLider')?.value || '';
  const rango = document.getElementById('filterRango')?.value || '';

  const personas = obtenerPersonas().filter(p => {

    if (texto) {
      const nombreCompleto = nombreCompletoPersona(p).toLowerCase();
      const coincide =
        nombreCompleto.includes(texto) ||
        (p.usuario || '').toLowerCase().includes(texto) ||
        (p.telefono || '').toLowerCase().includes(texto);
      if (!coincide) return false;
    }

    if (tipo && p.tipo !== tipo) return false;
    if (estado && p.estado !== estado) return false;
    if (categoria && p.categoria !== categoria) return false;
    if (liderId && p.liderId !== liderId) return false;
    if (rango && (p.tipo !== 'lider' || p.rangoActualKey !== rango)) return false;

    return true;

  }).sort((a, b) => nombreCompletoPersona(a).localeCompare(nombreCompletoPersona(b), 'es'));

  renderResultadosPersonas(personas);

}

// ============================================================
// RESULTADOS
// ============================================================

function renderResultadosPersonas(personas) {

  const lista = document.getElementById('personaResultsList');
  const count = document.getElementById('personaResultCount');
  if (!lista) return;

  if (count) count.textContent = `${personas.length} persona${personas.length === 1 ? '' : 's'}`;

  if (!personas.length) {
    lista.innerHTML = `
      <div class="catalog-empty-cell" style="padding:2.5rem 1rem;">
        <strong>No encontramos personas</strong>
        <span>Prueba con otro nombre, usuario o teléfono.</span>
      </div>
    `;
    return;
  }

  const todas = obtenerPersonas();

  lista.innerHTML = personas.map(p => crearTarjetaResultadoPersona(p, todas)).join('');
  window.MWFotoPerfil?.pintarEn(lista);

  lista.querySelectorAll('.persona-result-card[data-ver-perfil]').forEach(card => {
    card.addEventListener('click', () => seleccionarPersonaAdmin(card.getAttribute('data-ver-perfil')));
  });

  lista.querySelectorAll('[data-cambiar-lider-directo]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      abrirModalCambiarLiderDirecto(btn.getAttribute('data-cambiar-lider-directo'));
    });
  });

}

function crearTarjetaResultadoPersona(p, todas) {

  const inicial = (p.nombre || '?').trim().charAt(0).toUpperCase();
  const lider = p.liderId ? todas.find(l => l.id === p.liderId) : null;
  const activa = p.id === personaSeleccionadaId;

  return `
    <div class="persona-result-card ${activa ? 'active' : ''}" data-ver-perfil="${p.id}">
      <span class="persona-result-avatar" data-foto-persona="${escapeHTMLPersonas(p.id)}">${escapeHTMLPersonas(inicial)}</span>
      <span class="persona-result-body">
        <strong>${escapeHTMLPersonas(nombreCompletoPersona(p))}</strong>
        <span class="persona-result-meta">
          <span class="badge">${p.tipo === 'lider' ? 'Líder' : 'Emprendedora'}</span>
          <span class="badge estado-badge ${p.estado}">${ESTADOS_CUENTA_PERSONA[p.estado] || p.estado}</span>
          <span class="badge">${CATEGORIAS_PERSONA[p.categoria] || p.categoria}</span>
          ${p.tipo === 'lider' ? `<span class="badge">${rangoLabel(p.rangoActualKey)}</span>` : ''}
          ${badgeTerminosPersona(p)}
          ${p.ascensoPendiente ? `<span class="badge badge-ascenso"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 19V5"/><path d="M6 11l6-6 6 6"/></svg></span> Sube de rango</span>` : ''}
          ${p.recompensaPendiente ? `<span class="badge badge-ascenso"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="9" width="16" height="11" rx="1"/><path d="M4 9h16M12 9v11"/><path d="M8 9c0-2 1-4 4-4s4 2 4 4"/></svg></span> Recompensa lista</span>` : ''}
        </span>
        <span class="persona-result-meta">
          ${lider ? `Líder: ${escapeHTMLPersonas(nombreCompletoPersona(lider))}` : 'Sin líder asignada'}
          ${p.tipo === 'emprendedora' ? `<button type="button" class="btn-link-ajuste" data-cambiar-lider-directo="${p.id}">Cambiar líder</button>` : ''}
        </span>
      </span>
      <button type="button" class="action-btn detail-action" data-ver-perfil="${p.id}">Ver perfil</button>
    </div>
  `;

}

// ============================================================
// CAMBIAR LÍDER — DIRECTO (Lista A, fusión con mi-equipo)
// ============================================================
//
// Botón adicional en cada tarjeta de emprendedora: mueve su rama en el
// momento, sin pasar por la solicitud de 5 días ni por el formulario
// general de "Editar información" — ambos siguen intactos, esto es
// puramente un atajo directo para Admin.
function abrirModalCambiarLiderDirecto(personaId) {

  const persona = obtenerPersonaPorId(personaId);
  if (!persona) return;

  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box) return;

  let liderElegida = null;

  box.innerHTML = `
    <button class="modal-close" data-close>&times;</button>
    <h3>Cambiar líder de ${escapeHTMLPersonas(nombreCompletoPersona(persona))}</h3>
    <p class="modal-sub">Efecto inmediato — no requiere solicitud ni aprobación. Si tiene equipo propio, se mueve con ella.</p>
    <label for="cambiarLiderDirectoInput">Nueva líder</label>
    <div class="persona-autocomplete" id="cambiarLiderDirectoWrap">
      <input type="text" id="cambiarLiderDirectoInput" autocomplete="off" placeholder="Escribir nombre...">
      <div class="persona-autocomplete-list" id="cambiarLiderDirectoList" hidden></div>
    </div>
    <div id="cambiarLiderDirectoError" class="auth-error" style="display:none;"></div>
    <button class="btn btn-primary" style="width:100%;margin-top:14px;" id="confirmarCambiarLiderDirectoBtn">Cambiar ahora</button>
  `;
  overlay.classList.add('open');

  crearAutocompletePersonas({
    inputEl: document.getElementById('cambiarLiderDirectoInput'),
    listEl: document.getElementById('cambiarLiderDirectoList'),
    obtenerCandidatos: (texto) => obtenerPersonas().filter(p =>
      p.tipo === 'lider' && p.estado !== 'baja' && p.id !== persona.id && nombreCompletoPersona(p).toLowerCase().includes(texto)
    ),
    onSeleccionar: (p) => { liderElegida = { id: p.id, nombre: nombreCompletoPersona(p) }; },
    onLimpiar: () => { liderElegida = null; }
  });

  document.getElementById('confirmarCambiarLiderDirectoBtn')?.addEventListener('click', () => {
    const error = document.getElementById('cambiarLiderDirectoError');
    if (!liderElegida) {
      if (error) { error.textContent = 'Elige a la nueva líder de la lista.'; error.style.display = 'block'; }
      return;
    }

    abrirAutorizacionAdmin({
      titulo: 'Cambiar líder',
      mensaje: `¿Mover a ${escapeHTMLPersonas(nombreCompletoPersona(persona))} a la rama de ${escapeHTMLPersonas(liderElegida.nombre)} ahora mismo? Esta acción quedará registrada.`,
      onConfirmar: () => {
        const resultado = cambiarLiderDirectoAdmin(personaId, {
          liderNuevoId: liderElegida.id,
          ejecutadoPorId: ADMIN_IDENTIDAD?.usuarioId,
          ejecutadoPorNombre: ADMIN_IDENTIDAD?.usuarioNombre
        });
        if (!resultado.ok) {
          if (error) { error.textContent = resultado.error; error.style.display = 'block'; }
          return;
        }
        overlay.classList.remove('open');
        mostrarToastPersonas(`${nombreCompletoPersona(persona)} ahora está en la rama de ${liderElegida.nombre}.`);
        aplicarBusquedaPersonas();
        if (personaSeleccionadaId === personaId) renderDetallePersona();
      }
    });
  });

}

// rangoLabel ahora vive en js/plan-mw-admin.js (reutilizado también por
// admin-plan-mw.js).

// ============================================================
// SELECCIÓN Y PANEL DE DETALLE
// ============================================================

function seleccionarPersonaAdmin(id) {

  personaSeleccionadaId = id;
  modoEdicionPersona = false;
  liderSeleccionadoEdicion = null;

  aplicarBusquedaPersonas();
  renderDetallePersona();

}

// Foto de perfil de la persona (la sube ella desde Mi cuenta). Admin solo
// puede quitarla si no es apropiada — no subir otra por ella.
async function conectarFotoPerfilAdmin(persona) {
  const F = window.MWFotoPerfil;
  const caja = document.getElementById('fotoPerfilAdminAcciones');
  if (!F || !caja) return;
  const url = await F.obtener(persona.id);
  const avatar = caja.closest('.people-detail-header')?.querySelector('.people-detail-avatar');
  if (avatar && url) F.pintar(avatar, url, '', `Foto de ${nombreCompletoPersona(persona)}`);
  if (!url || !caja.isConnected) { caja.hidden = true; return; }
  caja.hidden = false;
  caja.innerHTML = '<button type="button" class="btn btn-outline btn-sm" data-quitar-foto>Quitar foto de perfil</button>';
  caja.querySelector('[data-quitar-foto]').addEventListener('click', () => {
    caja.innerHTML = `<span>¿Quitar la foto de ${escapeHTMLPersonas(persona.nombre)}? Ella podrá subir otra.</span>
      <button type="button" class="btn btn-outline btn-sm" data-no>No</button>
      <button type="button" class="btn btn-primary btn-sm" data-si>Sí, quitar</button>`;
    caja.querySelector('[data-no]').addEventListener('click', () => conectarFotoPerfilAdmin(persona));
    caja.querySelector('[data-si]').addEventListener('click', async (e) => {
      e.target.disabled = true;
      try {
        await F.quitar(persona.id);
        if (avatar) F.pintar(avatar, '', (persona.nombre || '?').trim().charAt(0).toUpperCase(), '');
        caja.hidden = true;
        if (typeof registrarAuditoriaAdmin === 'function') registrarAuditoriaAdmin({ modulo: 'personas', accion: 'quitar_foto_perfil', descripcion: `Foto de perfil de ${nombreCompletoPersona(persona)} quitada por Admin` });
        document.querySelectorAll(`.persona-result-avatar[data-foto-persona="${CSS.escape(String(persona.id))}"]`).forEach(el => F.pintar(el, '', (persona.nombre || '?').trim().charAt(0).toUpperCase(), ''));
        mostrarToast('Se quitó la foto de perfil.');
      } catch (err) {
        mostrarToast('No se pudo quitar la foto: ' + (err && err.message ? err.message : 'intenta de nuevo.'));
        conectarFotoPerfilAdmin(persona);
      }
    });
  });
}

function renderDetallePersona() {

  const empty = document.getElementById('personaDetailEmpty');
  const content = document.getElementById('personaDetailContent');
  if (!empty || !content) return;

  const persona = obtenerPersonaPorId(personaSeleccionadaId);

  if (!persona) {
    empty.hidden = false;
    content.hidden = true;
    return;
  }

  empty.hidden = true;
  content.hidden = false;

  const esLider = persona.tipo === 'lider';
  const inicial = (persona.nombre || '?').trim().charAt(0).toUpperCase();

  content.innerHTML = `
    <div class="people-detail-header">
      <span class="people-detail-avatar" data-foto-persona="${escapeHTMLPersonas(persona.id)}">${escapeHTMLPersonas(inicial)}</span>
      <div>
        <h3>${escapeHTMLPersonas(nombreCompletoPersona(persona))}</h3>
        <div class="fp-quitar-admin" id="fotoPerfilAdminAcciones" hidden></div>
        <div class="people-detail-badges">
          <span class="badge">${esLider ? 'Líder' : 'Emprendedora'}</span>
          <span class="badge estado-badge ${persona.estado}">${ESTADOS_CUENTA_PERSONA[persona.estado] || persona.estado}</span>
          <span class="badge">${CATEGORIAS_PERSONA[persona.categoria] || persona.categoria}</span>
          ${esLider ? `<span class="badge">${rangoLabel(persona.rangoActualKey)}</span>` : ''}
          ${badgeTerminosPersona(persona)}
          ${persona.ascensoPendiente ? `<span class="badge badge-ascenso"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 19V5"/><path d="M6 11l6-6 6 6"/></svg></span> Sube de rango</span>` : ''}
          ${persona.recompensaPendiente ? `<span class="badge badge-ascenso"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="9" width="16" height="11" rx="1"/><path d="M4 9h16M12 9v11"/><path d="M8 9c0-2 1-4 4-4s4 2 4 4"/></svg></span> Recompensa lista</span>` : ''}
          ${persona.solicitudCambioRamaPendiente ? `<span class="badge badge-ascenso" style="background:#fbe7e9;color:#a3272f;">Solicitud de cambio de rama</span>` : ''}
        </div>
      </div>
      <button class="modal-close" type="button" id="cerrarPerfilBtn" style="position:static;">×</button>
    </div>

    <div class="profile-tabs" id="profileTabs">
      <button type="button" class="profile-tab-btn active" data-tab="info">Información</button>
      <button type="button" class="profile-tab-btn" data-tab="compras">Compras</button>
      <button type="button" class="profile-tab-btn" data-tab="apartados">Pedidos</button>
      <button type="button" class="profile-tab-btn" data-tab="planmw">Plan MW</button>
      ${esLider ? `<button type="button" class="profile-tab-btn" data-tab="equipo">Equipo y Rango</button>` : ''}
    </div>

    <div class="profile-section" data-section="info"></div>
    <div class="profile-section" data-section="compras" hidden></div>
    <div class="profile-section" data-section="apartados" hidden></div>
    <div class="profile-section" data-section="planmw" hidden></div>
    ${esLider ? `<div class="profile-section" data-section="equipo" hidden></div>` : ''}

    <div class="profile-actions" id="profileActions"></div>
  `;
  conectarFotoPerfilAdmin(persona);

  document.getElementById('cerrarPerfilBtn')?.addEventListener('click', () => {
    personaSeleccionadaId = null;
    modoEdicionPersona = false;
    aplicarBusquedaPersonas();
    renderDetallePersona();
  });

  content.querySelectorAll('.profile-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => cambiarTabPerfil(btn.getAttribute('data-tab')));
  });

  renderSeccionInfoPersona(persona, false);
  renderSeccionComprasPersona(persona);
  renderSeccionApartadosPersona(persona);
  renderSeccionPlanMWPersona(persona);
  if (esLider) renderSeccionEquipoPersona(persona);

  renderAccionesPerfil(persona);

}

function cambiarTabPerfil(tab) {
  document.querySelectorAll('.profile-tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tab);
  });
  document.querySelectorAll('.profile-section').forEach(sec => {
    sec.hidden = sec.getAttribute('data-section') !== tab;
  });
  // El árbol se dibuja mientras su pestaña está oculta (scrollWidth/
  // clientWidth miden 0 ahí), así que el centrado solo puede calcularse
  // hasta que la pestaña "equipo" realmente se muestra.
  if (tab === 'equipo') centrarArbolEquipoAdmin();
}

function centrarArbolEquipoAdmin() {
  const wrap = document.getElementById('orgTreeContainerAdmin')?.closest('.org-tree-wrap');
  if (!wrap) return;
  requestAnimationFrame(() => {
    wrap.scrollLeft = (wrap.scrollWidth - wrap.clientWidth) / 2;
  });
}

function renderAccionesPerfil(persona) {

  const wrap = document.getElementById('profileActions');
  if (!wrap) return;

  if (!modoEdicionPersona) {
    // Si una líder deja de estar activa (o se da de baja), todo su
    // equipo pasa a su líder superior: este botón lo hace sin tener que
    // cambiar su estado (p. ej. una líder que ya estaba inactiva).
    const equipo = persona.tipo === 'lider'
      ? obtenerPersonas().filter(p => p.liderId === persona.id && p.estado !== 'baja')
      : [];
    wrap.innerHTML = `
      <button class="btn btn-outline" id="editarPerfilBtn" type="button">Editar</button>
      ${equipo.length ? `<button class="btn btn-outline" id="reasignarEquipoBtn" type="button" style="margin-left:auto;">Reasignar su equipo (${equipo.length})</button>` : ''}
    `;
    document.getElementById('editarPerfilBtn')?.addEventListener('click', () => entrarModoEdicionPersona(persona));
    document.getElementById('reasignarEquipoBtn')?.addEventListener('click', () => abrirCompresionEquipoBaja(persona, null, equipo, 'solo'));
    return;
  }

  wrap.innerHTML = `
    <button class="btn btn-primary" id="guardarPerfilBtn" type="button">Guardar cambios</button>
    <button class="btn btn-outline" id="cancelarPerfilBtn" type="button">Cancelar</button>
    ${persona.tipo === 'emprendedora' ? `<button class="btn btn-outline" id="convertirLiderBtn" type="button" style="margin-left:auto;">Convertir en Líder</button>` : ''}
    ${persona.tipo === 'lider' ? `<button class="btn btn-outline" id="convertirEmprendedoraBtn" type="button" style="margin-left:auto;">Convertir en Emprendedora</button>` : ''}
  `;

  document.getElementById('guardarPerfilBtn')?.addEventListener('click', () => guardarInformacionPersona(persona));
  document.getElementById('cancelarPerfilBtn')?.addEventListener('click', () => cancelarEdicionPersona(persona));
  document.getElementById('convertirLiderBtn')?.addEventListener('click', () => abrirConfirmarConvertirLider(persona));
  document.getElementById('convertirEmprendedoraBtn')?.addEventListener('click', () => abrirConfirmarConvertirEmprendedora(persona));

}

// ============================================================
// SECCIÓN: INFORMACIÓN
// ============================================================

// Solo tiene sentido para Líderes (Emprendedoras no cobran comisión) —
// mismos datos que ella captura en su Mi cuenta (js/lider-cuenta.js).
// La carátula (foto o PDF) se resuelve aparte de forma asíncrona (ver
// cargarPreviewCaratulaClabe) porque vive en IndexedDB, no en el
// registro de personas.
function renderDatosBancariosPersonaHTML(persona) {
  const datosBancarios = persona.datosBancarios;
  const tieneDatos = datosBancarios && (datosBancarios.titular || datosBancarios.banco || datosBancarios.clabe);
  return `
    <h4 class="profile-section-title" style="margin-top:18px;">Datos bancarios</h4>
    ${tieneDatos ? `
      <div class="detail-grid">
        <div><span>Titular</span><strong>${escapeHTMLPersonas(datosBancarios.titular) || '—'}</strong></div>
        <div><span>Banco</span><strong>${escapeHTMLPersonas(datosBancarios.banco) || '—'}</strong></div>
        <div><span>CLABE</span><strong>${escapeHTMLPersonas(datosBancarios.clabe) || '—'}</strong></div>
      </div>
      <div class="ine-preview" id="caratulaClabeWrap" style="max-width:320px;">
        <small class="field-help">Carátula de la CLABE</small>
        ${datosBancarios.caratulaClabeUrl
          ? `<div id="caratulaClabeContenido"><p class="bp-sub" style="margin:0;">Cargando…</p></div>`
          : `<p class="bp-sub" style="margin:0;">Todavía no la sube.</p>`}
      </div>
    ` : `<p class="bp-sub">Todavía no registra sus datos bancarios.</p>`}
  `;
}

async function cargarPreviewCaratulaClabe(persona) {
  const url = persona.datosBancarios?.caratulaClabeUrl;
  const contenido = document.getElementById('caratulaClabeContenido');
  if (!url || !contenido) return;

  // Firebase Storage ya entrega una URL directa (resolverSrcDocumento);
  // en modo demo (IndexedDB) se necesita el blob real para saber si es
  // imagen o PDF antes de decidir <img> vs enlace.
  const blob = typeof storageFirebase === 'undefined' || !storageFirebase
    ? await obtenerBlobDocumento(url)
    : null;
  const src = await resolverSrcDocumento(url);

  if (!src) { contenido.innerHTML = '<p class="bp-sub" style="margin:0;">No pudimos cargar la carátula.</p>'; return; }

  const esPdf = blob ? blob.type === 'application/pdf' : false;
  contenido.innerHTML = esPdf
    ? `<a href="${src}" target="_blank" rel="noopener">Ver PDF de la carátula</a>`
    : `<img src="${src}" alt="Carátula de la CLABE" style="max-width:100%;border-radius:6px;">`;
}

function renderSeccionInfoPersona(persona, editando) {

  const sec = document.querySelector('.profile-section[data-section="info"]');
  if (!sec) return;

  if (!editando) {
    const lider = persona.liderId ? obtenerPersonaPorId(persona.liderId) : null;
    sec.innerHTML = `
      <h4 class="profile-section-title">Información</h4>
      <div class="detail-grid">
        <div><span>Nombre</span><strong>${escapeHTMLPersonas(persona.nombre)}</strong></div>
        <div><span>Apellidos</span><strong>${escapeHTMLPersonas(persona.apellidos) || '—'}</strong></div>
        <div><span>Teléfono</span><strong>${escapeHTMLPersonas(persona.telefono) || '—'}</strong></div>
        <div><span>Correo</span><strong>${escapeHTMLPersonas(persona.correo) || '—'}</strong></div>
        <div><span>Usuario</span><strong>${escapeHTMLPersonas(persona.usuario) || '—'}</strong></div>
        <div><span>Fecha de alta</span><strong>${formatearFechaPersonas(persona.fechaAlta)}</strong></div>
        <div><span>Categoría</span><strong>${CATEGORIAS_PERSONA[persona.categoria] || persona.categoria}</strong></div>
        <div><span>Estado de cuenta</span><strong>${ESTADOS_CUENTA_PERSONA[persona.estado] || persona.estado}</strong></div>
        <div><span>Líder actual</span><strong>${lider ? escapeHTMLPersonas(nombreCompletoPersona(lider)) : 'Sin líder asignada'}</strong></div>
        <div><span>Tipo de cuenta</span><strong>${persona.tipo === 'lider' ? 'Líder' : 'Emprendedora'}</strong></div>
      </div>

      ${persona.tipo === 'lider' ? renderDatosBancariosPersonaHTML(persona) : ''}

      ${persona.estado === 'inactiva' ? `
        <div class="ascenso-banner" style="margin-top:16px;">
          <div>
            <strong>Cuenta inactiva</strong>
            <p>No tuvo compra mínima de $500 en 6 meses seguidos (o Admin la marcó así). Puedes reactivarla si ya volvió a comprar o si la marca no aplica.</p>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-primary" id="reactivarCuentaBtn" type="button">Reactivar cuenta</button>
          </div>
        </div>
      ` : ''}

      ${persona.solicitudCambioRamaPendiente ? `
        <div class="ascenso-banner" style="margin-top:16px;">
          <div>
            <strong><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17 3l4 4-4 4"/><path d="M3 11V9a4 4 0 014-4h14"/><path d="M7 21l-4-4 4-4"/><path d="M21 13v2a4 4 0 01-4 4H3"/></svg></span> Solicitud de cambio de rama pendiente</strong>
            <p>${escapeHTMLPersonas(persona.solicitudCambioRamaPendiente.solicitadoPorNombre)} solicitó cambiar a esta persona de ${persona.solicitudCambioRamaPendiente.liderActualId ? escapeHTMLPersonas(nombreCompletoPersona(obtenerPersonaPorId(persona.solicitudCambioRamaPendiente.liderActualId) || {})) : 'sin líder'} a ${escapeHTMLPersonas(nombreCompletoPersona(obtenerPersonaPorId(persona.solicitudCambioRamaPendiente.liderPropuestaId) || {}))}${persona.solicitudCambioRamaPendiente.motivo ? `: "${escapeHTMLPersonas(persona.solicitudCambioRamaPendiente.motivo)}"` : ''}.</p>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-outline" id="rechazarCambioRamaBtn" type="button">Rechazar</button>
            <button class="btn btn-primary" id="confirmarCambioRamaBtn" type="button">Confirmar cambio</button>
          </div>
        </div>
      ` : ''}
    `;

    document.getElementById('reactivarCuentaBtn')?.addEventListener('click', () => {
      const personas = obtenerPersonas();
      const actual = personas.find(p => p.id === persona.id);
      if (!actual) return;
      actual.estado = 'activa';
      // Vuelve a la raíz del árbol (sin líder asignada) en vez de
      // quedar bajo la líder que tenía antes de inactivarse — Admin
      // decide manualmente si hay que asignarle una líder de nuevo.
      actual.liderId = null;
      guardarPersonas(personas);
      registrarAuditoriaAdmin({ modulo: 'personas', accion: 'reactivar_cuenta', descripcion: `${nombreCompletoPersona(actual)} reactivada manualmente por Admin — vuelve a la raíz del árbol, sin líder asignada` });
      aplicarBusquedaPersonas();
      renderDetallePersona();
      mostrarToastPersonas(`${nombreCompletoPersona(actual)} quedó activa de nuevo, sin líder asignada.`);
    });

    document.getElementById('confirmarCambioRamaBtn')?.addEventListener('click', () => abrirConfirmarCambioRama(persona));
    document.getElementById('rechazarCambioRamaBtn')?.addEventListener('click', () => {
      cancelarSolicitudCambioRama(persona.id);
      registrarAuditoriaAdmin({ modulo: 'personas', accion: 'rechazar_solicitud_cambio_rama', descripcion: `Solicitud de cambio de rama de ${nombreCompletoPersona(persona)} rechazada` });
      aplicarBusquedaPersonas();
      renderDetallePersona();
      mostrarToastPersonas('Solicitud de cambio de rama rechazada.');
    });

    if (persona.tipo === 'lider') cargarPreviewCaratulaClabe(persona);

    return;
  }

  liderSeleccionadoEdicion = persona.liderId
    ? { id: persona.liderId, nombre: nombreCompletoPersona(obtenerPersonaPorId(persona.liderId) || {}) }
    : null;

  sec.innerHTML = `
    <h4 class="profile-section-title">Información (editando)</h4>
    <div class="form-grid">
      <div class="form-field">
        <label>Nombre *</label>
        <input id="editNombre" type="text" value="${escapeAttributePersonas(persona.nombre)}">
      </div>
      <div class="form-field">
        <label>Apellidos</label>
        <input id="editApellidos" type="text" value="${escapeAttributePersonas(persona.apellidos)}">
      </div>
      <div class="form-field">
        <label>Teléfono</label>
        <input id="editTelefono" type="text" value="${escapeAttributePersonas(persona.telefono)}">
      </div>
      <div class="form-field">
        <label>Correo</label>
        <input id="editCorreo" type="email" value="${escapeAttributePersonas(persona.correo)}">
      </div>
      <div class="form-field">
        <label>Usuario</label>
        <input id="editUsuario" type="text" value="${escapeAttributePersonas(persona.usuario)}">
      </div>
      <div class="form-field">
        <label>Categoría</label>
        <select id="editCategoria">
          ${Object.entries(CATEGORIAS_PERSONA).map(([key, label]) => `
            <option value="${key}" ${persona.categoria === key ? 'selected' : ''}>${label}</option>
          `).join('')}
        </select>
      </div>
      <div class="form-field">
        <label>Estado de cuenta</label>
        <select id="editEstado">
          ${Object.entries(ESTADOS_CUENTA_PERSONA).map(([key, label]) => `
            <option value="${key}" ${persona.estado === key ? 'selected' : ''}>${label}</option>
          `).join('')}
        </select>
      </div>
      <div class="form-field full">
        <label>Líder actual</label>
        <div class="persona-autocomplete" id="liderAutocompleteWrap">
          <input type="text" id="liderAutocompleteInput" autocomplete="off" placeholder="Escribir nombre..." value="${escapeAttributePersonas(liderSeleccionadoEdicion?.nombre || '')}">
          <div class="persona-autocomplete-list" id="liderAutocompleteList" hidden></div>
        </div>
        <small class="field-help">Deja vacío si no tiene líder asignada.</small>
      </div>
    </div>
  `;

  crearAutocompletePersonas({
    inputEl: document.getElementById('liderAutocompleteInput'),
    listEl: document.getElementById('liderAutocompleteList'),
    obtenerCandidatos: (texto) => obtenerPersonas().filter(p =>
      p.tipo === 'lider' && p.id !== persona.id && nombreCompletoPersona(p).toLowerCase().includes(texto)
    ),
    onSeleccionar: (p) => { liderSeleccionadoEdicion = { id: p.id, nombre: nombreCompletoPersona(p) }; },
    onLimpiar: () => { liderSeleccionadoEdicion = null; }
  });

}

function entrarModoEdicionPersona(persona) {
  modoEdicionPersona = true;
  renderSeccionInfoPersona(persona, true);
  renderAccionesPerfil(persona);
  if (persona.tipo === 'lider') renderSeccionEquipoPersona(persona);
  // Compras/Apartados/Plan MW no tienen nada que editar aquí — se
  // deshabilitan para mantener al usuario en Información o Equipo.
  document.querySelectorAll('.profile-tab-btn').forEach(btn => {
    const tab = btn.getAttribute('data-tab');
    btn.disabled = tab !== 'info' && tab !== 'equipo';
  });
  cambiarTabPerfil('info');
}

function cancelarEdicionPersona(persona) {
  modoEdicionPersona = false;
  liderSeleccionadoEdicion = null;
  renderSeccionInfoPersona(persona, false);
  renderAccionesPerfil(persona);
  if (persona.tipo === 'lider') renderSeccionEquipoPersona(persona);
  document.querySelectorAll('.profile-tab-btn').forEach(btn => { btn.disabled = false; });
}

function guardarInformacionPersona(persona) {

  const nombre = document.getElementById('editNombre')?.value.trim();
  if (!nombre) { mostrarToastPersonas('Escribe el nombre de la persona.'); return; }

  const cambios = {
    nombre,
    apellidos: document.getElementById('editApellidos')?.value.trim() || '',
    telefono: document.getElementById('editTelefono')?.value.trim() || '',
    correo: document.getElementById('editCorreo')?.value.trim() || '',
    usuario: document.getElementById('editUsuario')?.value.trim() || '',
    categoria: document.getElementById('editCategoria')?.value || persona.categoria,
    estado: document.getElementById('editEstado')?.value || persona.estado,
    liderId: liderSeleccionadoEdicion ? liderSeleccionadoEdicion.id : null
  };

  // LOG-03 de la auditoría: dar de baja a una líder con equipo activo
  // debe comprimir ese equipo hacia su líder superior — nunca de forma
  // automática, siempre con Admin confirmando (o cambiando) el destino
  // sugerido. Antes esto no existía: el equipo se quedaba apuntando
  // indefinidamente a una líder ya dada de baja.
  // Lo mismo si pasa de activa a inactiva (ahí Admin puede decidir que
  // su equipo se quede con ella).
  const pasaABaja = persona.estado !== 'baja' && cambios.estado === 'baja';
  const pasaAInactiva = persona.estado === 'activa' && cambios.estado === 'inactiva';
  if (persona.tipo === 'lider' && (pasaABaja || pasaAInactiva)) {
    const equipo = obtenerPersonas().filter(p => p.liderId === persona.id && p.estado !== 'baja');
    if (equipo.length) {
      abrirCompresionEquipoBaja(persona, cambios, equipo, pasaABaja ? 'baja' : 'inactiva');
      return;
    }
  }

  abrirAutorizacionAdmin({
    titulo: 'Guardar cambios',
    mensaje: `Vas a actualizar la información de ${escapeHTMLPersonas(nombreCompletoPersona(persona))}. Esta acción quedará registrada.`,
    onConfirmar: () => {

      const personas = obtenerPersonas();
      const actual = personas.find(p => p.id === persona.id);
      if (!actual) return;

      const categoriaAnterior = actual.categoria || 'normal';
      Object.assign(actual, cambios);
      guardarPersonas(personas);

      registrarAuditoriaAdmin({
        modulo: 'personas',
        accion: 'editar_informacion',
        descripcion: `Información actualizada: ${nombreCompletoPersona(actual)}`
      });

      // Sus apartados abiertos toman la nueva etiqueta con sus reglas
      // (ver sincronizarCategoriaVentanasPersona en apartados-modelo.js).
      if ((cambios.categoria || 'normal') !== categoriaAnterior && typeof sincronizarCategoriaVentanasPersona === 'function') {
        const cambiadas = sincronizarCategoriaVentanasPersona(actual.id, cambios.categoria, { nombre: ADMIN_IDENTIDAD.usuarioNombre });
        if (cambiadas.length) {
          guardarVentanasApartado(obtenerVentanasApartado());
          const etiqueta = (CATEGORIAS_PERSONA[cambios.categoria] || cambios.categoria);
          if (typeof agregarNotificacion === 'function') {
            agregarNotificacion({
              texto: `Tu cuenta ahora es ${etiqueta}: ${cambiadas.length === 1 ? 'tu pedido se actualizó' : `tus ${cambiadas.length} pedidos se actualizaron`} con las condiciones de ${etiqueta}.`,
              link: 'apartados',
              paraId: actual.id,
              rolDestino: 'emprendedora_lider'
            });
          }
          registrarAuditoriaAdmin({
            modulo: 'apartados',
            accion: 'categoria_apartados_persona',
            descripcion: `${cambiadas.length} apartado(s) de ${nombreCompletoPersona(actual)} pasaron a ${etiqueta}`
          });
        }
      }

      modoEdicionPersona = false;
      liderSeleccionadoEdicion = null;

      renderFiltroLideres();
      aplicarBusquedaPersonas();
      renderDetallePersona();

      mostrarToastPersonas(`Cambios guardados por ${ADMIN_IDENTIDAD.usuarioNombre}.`);

    }
  });

}

// LOG-03: paso obligatorio al dar de baja a una líder con equipo activo
// — comprime el equipo hacia el líder inmediato superior (sugerido,
// nunca automático) o hacia quien Admin elija, o lo deja explícitamente
// sin asignar si Admin decide resolverlo después. Nunca toca comisiones,
// constancia ni rifa ya calculadas de ningún periodo anterior — solo
// cambia liderId hacia adelante.
//
// modo: 'baja' (se da de baja), 'inactiva' (pasa a inactiva; puede
// quedarse con su equipo) o 'solo' (solo se reasigna, sin tocar su
// estado; cambios = null).
function abrirCompresionEquipoBaja(persona, cambios, equipo, modo = 'baja') {

  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box) return;

  const superior = persona.liderId ? obtenerPersonaPorId(persona.liderId) : null;
  const superiorValida = !!(superior && superior.tipo === 'lider' && superior.estado !== 'baja');
  const opcionesDestino = obtenerPersonas().filter(p => p.tipo === 'lider' && p.id !== persona.id && p.estado !== 'baja');

  const nombre = escapeHTMLPersonas(nombreCompletoPersona(persona));
  const titulo = modo === 'baja' ? `Dar de baja a ${nombre} — reasignar su equipo`
    : modo === 'inactiva' ? `${nombre} pasa a inactiva — ¿reasignar su equipo?`
    : `Reasignar el equipo de ${nombre}`;
  const motivo = modo === 'baja' ? 'al darla de baja' : modo === 'inactiva' ? 'si ya no está activa' : 'cuando ya no está activa';
  const textoBoton = modo === 'baja' ? 'Dar de baja y reasignar' : modo === 'inactiva' ? 'Guardar cambios' : 'Reasignar equipo';

  box.innerHTML = `
    <button class="modal-close" data-close>&times;</button>
    <h3>${titulo}</h3>
    <p class="modal-sub">${equipo.length} persona${equipo.length === 1 ? '' : 's'} depende${equipo.length === 1 ? '' : 'n'} directamente de ella. Su equipo pasa al líder inmediato superior ${motivo} — confirma o cambia el destino antes de continuar.</p>
    <ul style="max-height:160px;overflow-y:auto;margin:10px 0;padding-left:18px;">
      ${equipo.map(p => `<li>${escapeHTMLPersonas(nombreCompletoPersona(p))}</li>`).join('')}
    </ul>
    <div class="form-field">
      <label>Nuevo líder para este equipo</label>
      <select id="destinoCompresionSelect">
        ${modo === 'inactiva' ? '<option value="__mantener">— Mantener su equipo con ella —</option>' : ''}
        <option value="">— Dejar sin líder por ahora (decidir después) —</option>
        ${opcionesDestino.map(p => `
          <option value="${p.id}" ${superiorValida && p.id === superior.id ? 'selected' : ''}>${escapeHTMLPersonas(nombreCompletoPersona(p))}${superiorValida && p.id === superior.id ? ' (líder superior — sugerida)' : ''}</option>
        `).join('')}
      </select>
      ${!superiorValida ? '<small class="field-help">Esta líder no tenía líder superior activa — elige a quién pasa su equipo, o déjalo sin asignar por ahora.</small>' : ''}
    </div>
    <div class="modal-note"><strong>Administración.</strong> Esta acción quedará registrada a tu nombre.</div>
    <div style="display:flex;gap:10px;margin-top:14px;">
      <button class="btn btn-outline" style="flex:1;" id="compresionCancelarBtn" type="button">Cancelar</button>
      <button class="btn ${modo === 'baja' ? 'btn-danger' : 'btn-primary'}" style="flex:1;" id="compresionConfirmarBtn" type="button">${textoBoton}</button>
    </div>
  `;

  overlay.classList.add('open');
  const cerrar = () => overlay.classList.remove('open');
  box.querySelector('[data-close]')?.addEventListener('click', cerrar);
  document.getElementById('compresionCancelarBtn').addEventListener('click', cerrar);

  document.getElementById('compresionConfirmarBtn').addEventListener('click', () => {

    const valor = document.getElementById('destinoCompresionSelect').value;
    const mantener = valor === '__mantener';
    const destinoId = mantener ? null : (valor || null);

    const personas = obtenerPersonas();
    const actual = personas.find(p => p.id === persona.id);
    if (!actual) { cerrar(); return; }

    if (cambios) Object.assign(actual, cambios);

    let movidos = 0;
    if (!mantener) {
      personas.forEach(p => {
        if (p.liderId === persona.id && p.estado !== 'baja') {
          p.liderId = destinoId;
          movidos++;
        }
      });
    }

    guardarPersonas(personas);

    const nombreDestino = destinoId ? nombreCompletoPersona(obtenerPersonaPorId(destinoId) || {}) : null;
    const resultadoEquipo = mantener ? 'su equipo se queda con ella'
      : `equipo de ${movidos} persona${movidos === 1 ? '' : 's'} ${nombreDestino ? `reasignado a ${nombreDestino}` : 'dejado sin líder asignada (pendiente de decidir)'}`;
    const queLePaso = modo === 'baja' ? 'dada de baja' : modo === 'inactiva' ? 'pasó a inactiva' : 'reasignación de equipo';
    // Cada integrante sabe a qué rama pasó, y la líder que la recibe, a quién recibe.
    if (destinoId && movidos && typeof agregarNotificacion === 'function') {
      const movidas = personas.filter(p => p.liderId === destinoId && equipo.some(m => m.id === p.id));
      movidas.forEach(m => agregarNotificacion({
        texto: `Administración cambió tu equipo — ahora perteneces a la rama de ${nombreDestino}.`,
        link: 'cuenta',
        paraId: m.id,
        rolDestino: 'emprendedora_lider'
      }));
      agregarNotificacion({
        texto: `Se sumaron a tu equipo: ${movidas.map(m => nombreCompletoPersona(m)).join(', ')}.`,
        link: 'equipo',
        paraId: destinoId,
        rolDestino: 'emprendedora_lider'
      });
    }
    registrarAuditoriaAdmin({
      modulo: 'personas',
      accion: modo === 'baja' ? 'baja_lider_comprimir_equipo' : 'reasignar_equipo_lider',
      descripcion: `${nombreCompletoPersona(actual)} ${queLePaso} — ${resultadoEquipo}`
    });

    cerrar();
    modoEdicionPersona = false;
    liderSeleccionadoEdicion = null;

    renderFiltroLideres();
    aplicarBusquedaPersonas();
    renderDetallePersona();

    const textoEquipo = mantener ? 'Su equipo se queda con ella' : `Equipo ${nombreDestino ? `reasignado a ${nombreDestino}` : 'sin líder por ahora'}`;
    mostrarToastPersonas(modo === 'baja' ? `Baja aplicada. ${textoEquipo}.` : modo === 'inactiva' ? `Cambios guardados. ${textoEquipo}.` : `${textoEquipo}.`);

  });

}

// ============================================================
// CONVERTIR EN LÍDER
// ============================================================

function abrirConfirmarConvertirLider(persona) {

  abrirAutorizacionAdmin({
    titulo: 'Convertir en Líder',
    mensaje: `Estás a punto de convertir a ${escapeHTMLPersonas(nombreCompletoPersona(persona))} de Emprendedora a Líder. Esta acción quedará registrada.`,
    onConfirmar: () => {

      const personas = obtenerPersonas();
      const actual = personas.find(p => p.id === persona.id);
      if (!actual) return;

      actual.tipo = 'lider';
      actual.rangoActualKey = actual.rangoActualKey || 'sin_rango';
      actual.stats = actual.stats || {
        personasActivas: 0, produccionGrupalMes: 0, personasCalificadas: 0,
        compraPersonalPeriodo1: 0, compraPersonalPeriodo2: 0
      };

      guardarPersonas(personas);

      registrarAuditoriaAdmin({
        modulo: 'personas',
        accion: 'convertir_lider',
        descripcion: `${nombreCompletoPersona(actual)} fue convertida de Emprendedora a Líder`
      });

      modoEdicionPersona = false;
      liderSeleccionadoEdicion = null;

      renderFiltroLideres();
      aplicarBusquedaPersonas();
      renderDetallePersona();

      mostrarToastPersonas(`${nombreCompletoPersona(actual)} ahora es Líder.`);

    }
  });

}

// ============================================================
// CONVERTIR EN EMPRENDEDORA (descender) — simétrico al anterior.
// Pedido tras lanzar a producción: Admin podía ascender a una
// Emprendedora a Líder, pero no existía el camino contrario. Si la
// líder tiene equipo propio, una Emprendedora nunca puede tener
// equipo — se comprime hacia otra líder primero, mismo criterio que
// ya usa abrirCompresionEquipoBaja (LOG-03) al dar de baja a una
// líder con equipo activo.
// ============================================================

function abrirConfirmarConvertirEmprendedora(persona) {

  const equipo = obtenerPersonas().filter(p => p.liderId === persona.id && p.estado !== 'baja');

  if (equipo.length) {
    abrirCompresionEquipoDescenso(persona, equipo);
    return;
  }

  abrirAutorizacionAdmin({
    titulo: 'Convertir en Emprendedora',
    mensaje: `Estás a punto de convertir a ${escapeHTMLPersonas(nombreCompletoPersona(persona))} de Líder a Emprendedora. Esta acción quedará registrada.`,
    onConfirmar: () => {

      const personas = obtenerPersonas();
      const actual = personas.find(p => p.id === persona.id);
      if (!actual) return;

      actual.tipo = 'emprendedora';
      guardarPersonas(personas);

      registrarAuditoriaAdmin({
        modulo: 'personas',
        accion: 'convertir_emprendedora',
        descripcion: `${nombreCompletoPersona(actual)} fue convertida de Líder a Emprendedora`
      });

      modoEdicionPersona = false;
      liderSeleccionadoEdicion = null;

      renderFiltroLideres();
      aplicarBusquedaPersonas();
      renderDetallePersona();

      mostrarToastPersonas(`${nombreCompletoPersona(actual)} ahora es Emprendedora.`);

    }
  });

}

// Mismo patrón que abrirCompresionEquipoBaja: sugiere el líder superior
// de esta persona como destino del equipo, pero Admin puede cambiarlo
// o dejarlo sin asignar por ahora. No toca rango/stats/historial de la
// persona convertida — si algún día vuelve a ser Líder, su historial
// sigue ahí.
function abrirCompresionEquipoDescenso(persona, equipo) {

  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box) return;

  const superior = persona.liderId ? obtenerPersonaPorId(persona.liderId) : null;
  const superiorValida = !!(superior && superior.tipo === 'lider' && superior.estado !== 'baja');
  const opcionesDestino = obtenerPersonas().filter(p => p.tipo === 'lider' && p.id !== persona.id && p.estado !== 'baja');

  box.innerHTML = `
    <button class="modal-close" data-close>&times;</button>
    <h3>Convertir a ${escapeHTMLPersonas(nombreCompletoPersona(persona))} en Emprendedora — reasignar su equipo</h3>
    <p class="modal-sub">${equipo.length} persona${equipo.length === 1 ? '' : 's'} depende${equipo.length === 1 ? '' : 'n'} directamente de ella. Una Emprendedora no puede tener equipo propio — se comprime hacia otra líder antes de continuar, igual que al dar de baja a una líder. Confirma o cambia el destino.</p>
    <ul style="max-height:160px;overflow-y:auto;margin:10px 0;padding-left:18px;">
      ${equipo.map(p => `<li>${escapeHTMLPersonas(nombreCompletoPersona(p))}</li>`).join('')}
    </ul>
    <div class="form-field">
      <label>Nuevo líder para este equipo</label>
      <select id="destinoDescensoSelect">
        <option value="">— Dejar sin líder por ahora (decidir después) —</option>
        ${opcionesDestino.map(p => `
          <option value="${p.id}" ${superiorValida && p.id === superior.id ? 'selected' : ''}>${escapeHTMLPersonas(nombreCompletoPersona(p))}${superiorValida && p.id === superior.id ? ' (líder superior — sugerida)' : ''}</option>
        `).join('')}
      </select>
      ${!superiorValida ? '<small class="field-help">Esta líder no tenía líder superior activa — elige a quién pasa su equipo, o déjalo sin asignar por ahora.</small>' : ''}
    </div>
    <div class="modal-note"><strong>Administración.</strong> Esta acción quedará registrada a tu nombre.</div>
    <div style="display:flex;gap:10px;margin-top:14px;">
      <button class="btn btn-outline" style="flex:1;" id="descensoCancelarBtn" type="button">Cancelar</button>
      <button class="btn btn-danger" style="flex:1;" id="descensoConfirmarBtn" type="button">Convertir y reasignar equipo</button>
    </div>
  `;

  overlay.classList.add('open');
  const cerrar = () => overlay.classList.remove('open');
  box.querySelector('[data-close]')?.addEventListener('click', cerrar);
  document.getElementById('descensoCancelarBtn').addEventListener('click', cerrar);

  document.getElementById('descensoConfirmarBtn').addEventListener('click', () => {

    const destinoId = document.getElementById('destinoDescensoSelect').value || null;

    const personas = obtenerPersonas();
    const actual = personas.find(p => p.id === persona.id);
    if (!actual) { cerrar(); return; }

    actual.tipo = 'emprendedora';

    let movidos = 0;
    personas.forEach(p => {
      if (p.liderId === persona.id && p.estado !== 'baja') {
        p.liderId = destinoId;
        movidos++;
      }
    });

    guardarPersonas(personas);

    const nombreDestino = destinoId ? nombreCompletoPersona(obtenerPersonaPorId(destinoId) || {}) : null;
    registrarAuditoriaAdmin({
      modulo: 'personas',
      accion: 'convertir_emprendedora_comprimir_equipo',
      descripcion: `${nombreCompletoPersona(actual)} convertida de Líder a Emprendedora — equipo de ${movidos} persona${movidos === 1 ? '' : 's'} ${nombreDestino ? `reasignado a ${nombreDestino}` : 'dejado sin líder asignada (pendiente de decidir)'}`
    });

    cerrar();
    modoEdicionPersona = false;
    liderSeleccionadoEdicion = null;

    renderFiltroLideres();
    aplicarBusquedaPersonas();
    renderDetallePersona();

    mostrarToastPersonas(`${nombreCompletoPersona(actual)} ahora es Emprendedora. Equipo ${nombreDestino ? `reasignado a ${nombreDestino}` : 'sin líder por ahora'}.`);

  });

}

// ============================================================
// SECCIÓN: COMPRAS (derivado de piezas liquidadas en Apartados)
// ============================================================

function ventanasDePersona(persona) {
  return calcularVentanasStaffActuales().filter(v => v.usuarioId === persona.id);
}

function renderSeccionComprasPersona(persona) {

  const sec = document.querySelector('.profile-section[data-section="compras"]');
  if (!sec) return;

  const ventanas = ventanasDePersona(persona);
  const compras = [];

  ventanas.forEach(v => {
    (v.apartados || []).forEach(pieza => {
      // compraLimpiada: Admin limpió el historial de compras de la persona
      // (ver limpiarHistorialComprasPersona) — ya no es "compra".
      if (pieza.estado === 'liquidada' && !pieza.compraLimpiada) compras.push({ ventana: v, pieza });
    });
  });

  const totalAcumulado = compras.reduce((suma, c) => suma + Number(c.pieza.total || 0), 0);
  // Una compra de la página cuenta hasta que BRILLO la confirma (ver
  // js/compras-brillo-firestore-sync.js).
  const estadoBrillo = ({ ventana, pieza }) => typeof confirmacionCompraPiezaBrillo === 'function'
    ? confirmacionCompraPiezaBrillo(ventana.id, pieza, null)
    : { cuenta: true };
  const porConfirmar = compras.filter(c => !estadoBrillo(c).cuenta);
  const totalQueCuenta = totalAcumulado - porConfirmar.reduce((suma, c) => suma + Number(c.pieza.total || 0), 0);

  if (!compras.length) {
    sec.innerHTML = `
      <h4 class="profile-section-title">Compras</h4>
      <div class="catalog-empty-cell" style="padding:2rem 1rem;">
        <strong>Sin compras registradas todavía</strong>
        <span>Aquí aparecerán las piezas que ${escapeHTMLPersonas(persona.nombre)} liquide en Pedidos.</span>
      </div>
    `;
    return;
  }

  sec.innerHTML = `
    <h4 class="profile-section-title">Compras</h4>
    <div class="detail-grid" style="grid-template-columns:1fr 1fr 1fr;margin-bottom:16px;">
      <div><span>Compras liquidadas</span><strong>${compras.length}</strong></div>
      <div><span>Confirmadas en BRILLO (cuentan)</span><strong>$${formatearDineroPersonas(totalQueCuenta)} MXN</strong></div>
      <div><span>Por confirmar en BRILLO</span><strong>${porConfirmar.length}</strong></div>
    </div>
    ${compras.map(({ ventana, pieza }) => `
      <div class="compra-item">
        <div class="compra-item-head">
          <strong>${escapeHTMLPersonas(pieza.producto)}${(() => {
            const e = estadoBrillo({ ventana, pieza });
            if (e.cuenta) return '';
            return e.estado === 'rechazada'
              ? ' <span class="badge badge-correccion">No confirmada en BRILLO</span>'
              : ' <span class="badge badge-pendiente">Por confirmar en BRILLO</span>';
          })()}</strong>
          <strong>$${formatearDineroPersonas(pieza.total)} MXN</strong>
        </div>
        <small>${escapeHTMLPersonas([pieza.colorOro, pieza.variante].filter(Boolean).join(' · ') || 'Sin variante')} · Ventana ${escapeHTMLPersonas(ventana.id)} · ${formatearFechaPersonas(pieza.fechaSolicitud || ventana.fechaInicio)}</small>
      </div>
    `).join('')}
    <div style="display:flex;justify-content:flex-end;margin-top:14px;">
      <button type="button" class="btn btn-danger" id="limpiarComprasPersonaBtn">Limpiar historial de compras</button>
    </div>
  `;

  document.getElementById('limpiarComprasPersonaBtn')?.addEventListener('click', () => {
    abrirAutorizacionAdmin({
      titulo: 'Limpiar historial de compras',
      peligrosa: true,
      mensaje: `Se quitarán las ${compras.length} compra${compras.length === 1 ? '' : 's'} de ${escapeHTMLPersonas(nombreCompletoPersona(persona))} ($${formatearDineroPersonas(totalAcumulado)} MXN). Dejarán de contar para su rango, comisiones, rifa y constancia. Sus pedidos no se borran: siguen apareciendo en la pestaña Pedidos.`,
      onConfirmar: () => limpiarHistorialComprasPersona(persona)
    });
  });

}

// BUG/pedido: limpiar el historial de compras de una e/l (ej. compras de
// prueba que ya están en Firebase). No borra las piezas ni las ventanas
// (son el historial de Apartados y de pagos, y BRILLO también las lee):
// las marca con compraLimpiada, y tanto esta sección como los cálculos de
// compras (js/compras-modelo.js → fechaLiquidacionPieza) dejan de
// tomarlas en cuenta.
function limpiarHistorialComprasPersona(persona) {
  const fecha = new Date().toISOString();
  const por = (typeof ADMIN_IDENTIDAD !== 'undefined' && ADMIN_IDENTIDAD.usuarioNombre) || 'Admin';
  let piezas = 0;
  let total = 0;
  const ventanas = obtenerVentanasApartado().map(v => {
    if (v.usuarioId !== persona.id) return v;
    let cambio = false;
    const apartados = (v.apartados || []).map(pieza => {
      if (pieza.estado !== 'liquidada' || pieza.compraLimpiada) return pieza;
      cambio = true;
      piezas += 1;
      total += Number(pieza.total || 0);
      return { ...pieza, compraLimpiada: { fecha, por } };
    });
    return cambio ? { ...v, apartados } : v;
  });
  if (!piezas) return;

  guardarVentanasApartado(ventanas);
  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({
      modulo: 'personas',
      accion: 'limpiar_historial_compras',
      descripcion: `Limpió el historial de compras de ${nombreCompletoPersona(persona)}: ${piezas} compra${piezas === 1 ? '' : 's'} ($${formatearDineroPersonas(total)} MXN).`
    });
  }
  mostrarToastPersonas(`Historial de compras de ${nombreCompletoPersona(persona)} limpiado.`);
  renderSeccionComprasPersona(persona);

}

// ============================================================
// SECCIÓN: APARTADOS (misma estructura/lógica que Staff/Encargado/Admin)
// ============================================================

function renderSeccionApartadosPersona(persona) {

  const sec = document.querySelector('.profile-section[data-section="apartados"]');
  if (!sec) return;

  const ventanas = ventanasDePersona(persona);

  if (!ventanas.length) {
    sec.innerHTML = `
      <h4 class="profile-section-title">Pedidos</h4>
      <div class="catalog-empty-cell" style="padding:2rem 1rem;">
        <strong>Sin pedidos registrados</strong>
        <span>${escapeHTMLPersonas(persona.nombre)} no tiene ventanas de pedido activas ni anteriores.</span>
      </div>
    `;
    return;
  }

  sec.innerHTML = `
    <h4 class="profile-section-title">Pedidos</h4>
    ${ventanas.map(v => `
      <div class="apartado-item">
        <div class="apartado-item-head">
          <strong>Ventana ${escapeHTMLPersonas(v.id)}</strong>
          <span class="badge">${ESTADOS_VENTANA_MODELO[v.estado] || v.estado}</span>
        </div>
        <small>
          Categoría: ${CATEGORIAS_APARTADO[v.categoria]?.etiqueta || v.categoria}
          · Depósito: $${formatearDineroPersonas(v.depositoApartadoDisponible)} MXN
          ${v.metodoDeposito ? `(${escapeHTMLPersonas(v.metodoDeposito)})` : ''}
          · Ventana desde ${formatearFechaPersonas(v.fechaInicio)}
          ${v.fechaVencimiento ? `hasta ${formatearFechaPersonas(v.fechaVencimiento)}` : ''}
        </small>
        <div class="apartado-piezas">
          ${(v.apartados || []).map(pieza => `
            <div class="apartado-pieza-row">
              <span>${escapeHTMLPersonas(pieza.producto)}${[pieza.colorOro, pieza.variante].filter(Boolean).length ? ` · ${escapeHTMLPersonas([pieza.colorOro, pieza.variante].filter(Boolean).join(' · '))}` : ''}</span>
              <span>$${formatearDineroPersonas(pieza.saldo)} MXN saldo · ${ESTADOS_PIEZA_MODELO[pieza.estado] || pieza.estado}</span>
            </div>
          `).join('') || '<div class="apartado-pieza-row"><span>Sin piezas registradas</span></div>'}
        </div>
      </div>
    `).join('')}
  `;

}

// ============================================================
// SECCIÓN: PLAN MW (Reto de Constancia + boletos de rifa)
// ============================================================

function calcularBoletosRifaPersona(rifa) {
  const { montoAcumuladoMes, meta } = rifa;
  if (montoAcumuladoMes < meta) {
    return { totalBoletos: 0, mensaje: `Faltan $${formatearDineroPersonas(meta - montoAcumuladoMes)} MXN en compras este mes para el boleto de la rifa.` };
  }
  const extra = montoAcumuladoMes - meta;
  const boletosExtra = Math.floor(extra / 1000);
  return { totalBoletos: 1 + boletosExtra, mensaje: `${1 + boletosExtra} boleto${boletosExtra ? 's' : ''} de rifa este mes.` };
}

function renderSeccionPlanMWPersona(persona) {

  const sec = document.querySelector('.profile-section[data-section="planmw"]');
  if (!sec) return;

  const { mesesCumplidos, montoMesActual, metaMes, hitosOtorgados } = persona.constancia;
  const boletos = calcularBoletosRifaPersona(persona.rifa);
  const pctConstancia = Math.min(100, (montoMesActual / metaMes) * 100);
  const pctRifa = Math.min(100, (persona.rifa.montoAcumuladoMes / persona.rifa.meta) * 100);

  sec.innerHTML = `
    <h4 class="profile-section-title">Plan MW</h4>

    <div class="detail-grid" style="grid-template-columns:1fr 1fr;margin-bottom:16px;">
      <div><span>Reto de Constancia — compras cumplidas</span><strong>${mesesCumplidos}</strong></div>
      <div><span>Compra del mes en curso</span><strong>$${formatearDineroPersonas(montoMesActual)} / $${formatearDineroPersonas(metaMes)} MXN</strong></div>
      ${(() => {
        const fechaLogro = typeof obtenerFechaLogroMesActual === 'function' ? obtenerFechaLogroMesActual(persona) : null;
        if (!fechaLogro) return '';
        const texto = new Date(fechaLogro).toLocaleDateString('es-MX', { day: 'numeric', month: 'long' });
        return `<div><span>Llegó a sus $${formatearDineroPersonas(metaMes)} este mes el</span><strong>${texto}</strong></div>`;
      })()}
    </div>
    <div class="timeline-wrap" style="margin-bottom:18px;">
      <div class="timeline-track"><div class="timeline-fill" style="width:${pctConstancia}%"></div></div>
    </div>

    <div class="detail-grid" style="grid-template-columns:1fr 1fr 1fr;margin-bottom:10px;">
      ${HITOS_CONSTANCIA_PERSONA.map(h => {
        const otorgado = (hitosOtorgados || []).some(o => o.meses === h.meses);
        const marca = otorgado ? '<span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 12l5 5L20 6"/></svg></span> ' : (mesesCumplidos >= h.meses ? '<span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg></span> ' : '');
        return `
          <div>
            <span>${h.meses} compras</span>
            <strong>${marca}${h.premio}</strong>
          </div>
        `;
      }).join('')}
    </div>

    ${persona.recompensaPendiente ? `
      <div class="ascenso-banner">
        <div>
          <strong><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="9" width="16" height="11" rx="1"/><path d="M4 9h16M12 9v11"/><path d="M8 9c0-2 1-4 4-4s4 2 4 4"/></svg></span> ¡Cumplió un hito del Reto de Constancia!</strong>
          <p>${persona.recompensaPendiente.meses} compras acumuladas. Confirma la entrega de: ${escapeHTMLPersonas(persona.recompensaPendiente.premio)}.</p>
        </div>
        <button class="btn btn-primary" id="confirmarRecompensaBtn" type="button">Confirmar recompensa</button>
      </div>
    ` : ''}

    <h4 class="profile-section-title" style="margin-top:22px;">Boletos de rifa (mes en curso)</h4>
    <div class="detail-grid" style="grid-template-columns:1fr 1fr;margin-bottom:10px;">
      <div><span>Próximo beneficio</span><strong>${boletos.mensaje}</strong></div>
      <div><span>Compra acumulada del mes</span><strong>$${formatearDineroPersonas(persona.rifa.montoAcumuladoMes)} / $${formatearDineroPersonas(persona.rifa.meta)} MXN</strong></div>
    </div>
    <div class="timeline-wrap">
      <div class="timeline-track"><div class="timeline-fill" style="width:${pctRifa}%"></div></div>
    </div>
  `;

  document.getElementById('confirmarRecompensaBtn')?.addEventListener('click', () => abrirConfirmarRecompensaConstancia(persona, () => {
    aplicarBusquedaPersonas();
    renderDetallePersona();
    mostrarToastPersonas(`Recompensa confirmada para ${nombreCompletoPersona(persona)}.`);
  }));

}

// ============================================================
// SECCIÓN: EQUIPO Y RANGO (solo Líderes)
// ============================================================

function renderSeccionEquipoPersona(persona) {

  const sec = document.querySelector('.profile-section[data-section="equipo"]');
  if (!sec) return;

  const equipo = obtenerPersonas().filter(p => p.liderId === persona.id);

  sec.innerHTML = `
    <h4 class="profile-section-title">Rango</h4>
    ${construirRangoChecklistHTML(persona)}

    <h4 class="profile-section-title" style="margin-top:24px;">Equipo</h4>
    <p class="bp-sub" style="margin-top:-6px;">Toca un nivel para ver nombres, o consulta el árbol completo — igual que lo ve la líder en su propio portal.</p>

    <div class="team-levels-grid" id="nivelesGridAdmin"></div>

    <div class="org-tree-card" style="margin-top:16px;">
      <div class="org-tree-card-header">
        <h3>Árbol del equipo</h3>
      </div>
      <div class="org-tree-wrap">
        <div id="orgTreeContainerAdmin"></div>
      </div>
    </div>

    ${modoEdicionPersona ? `
      <h4 class="profile-section-title" style="margin-top:24px;">Gestionar equipo directo</h4>
      <div class="team-chip-list" id="equipoChipList">
        ${equipo.length
          ? equipo.map(m => `
            <span class="team-chip">
              ${escapeHTMLPersonas(nombreCompletoPersona(m))}
              <button type="button" data-quitar-equipo="${m.id}">×</button>
            </span>
          `).join('')
          : `<span class="team-chip-empty">Sin integrantes directos todavía.</span>`}
      </div>
      <div class="form-field full">
        <label>Agregar integrante</label>
        <div class="persona-autocomplete" id="equipoAutocompleteWrap">
          <input type="text" id="equipoAutocompleteInput" autocomplete="off" placeholder="Escribir nombre...">
          <div class="persona-autocomplete-list" id="equipoAutocompleteList" hidden></div>
        </div>
      </div>
    ` : ''}

    <a class="btn btn-outline" style="display:inline-block;margin-top:16px;" href="admin-comisiones">Ver comisiones →</a>
  `;

  renderNivelesEquipoAdmin(persona);
  renderArbolEquipoAdmin(persona);

  document.getElementById('confirmarAscensoBtn')?.addEventListener('click', () => abrirConfirmarAscensoRango(persona, () => {
    renderFiltroLideres();
    aplicarBusquedaPersonas();
    renderDetallePersona();
    mostrarToastPersonas(`${nombreCompletoPersona(persona)} subió de rango.`);
  }));

  sec.querySelectorAll('[data-quitar-equipo]').forEach(btn => {
    btn.addEventListener('click', () => {
      const integrante = obtenerPersonaPorId(btn.getAttribute('data-quitar-equipo'));
      if (integrante) abrirConfirmarQuitarEquipo(persona, integrante);
    });
  });

  if (modoEdicionPersona) {
    crearAutocompletePersonas({
      inputEl: document.getElementById('equipoAutocompleteInput'),
      listEl: document.getElementById('equipoAutocompleteList'),
      obtenerCandidatos: (texto) => obtenerPersonas().filter(p =>
        p.id !== persona.id && p.liderId !== persona.id && nombreCompletoPersona(p).toLowerCase().includes(texto)
      ),
      onSeleccionar: (p) => abrirConfirmarAgregarEquipo(persona, p),
      limpiarInputAlSeleccionar: true
    });
  }

}

// ============================================================
// EQUIPO: NIVELES + ÁRBOL (misma vista que usa la líder en su propio
// portal — js/mi-equipo.js — pero recorriendo el registro de Admin
// por liderId en vez de EQUIPO_ARBOL_EJEMPLO).
// ============================================================

// Todas las personas cuya cadena de liderId llega hasta raizId,
// con su profundidad (nivel 1 = integrantes directos).
// calcularDescendenciaPersona ahora vive en js/personas-ejemplo.js, para
// que js/comisiones-modelo.js (Admin → Comisiones) use exactamente el
// mismo recorrido de equipo — no un árbol paralelo.

function renderNivelesEquipoAdmin(persona) {

  const grid = document.getElementById('nivelesGridAdmin');
  if (!grid) return;

  const { conNivel } = calcularDescendenciaPersona(persona.id);
  const porNivel = { 1: [], 2: [], 3: [], 4: [], 5: [] };
  conNivel.forEach(({ persona: p, nivel }) => { if (porNivel[nivel]) porNivel[nivel].push(p); });

  grid.innerHTML = [1, 2, 3, 4, 5].map(nivel => `
    <button class="team-level-card" style="text-align:left;cursor:pointer;width:100%;" type="button" data-nivel-admin="${nivel}">
      <div class="icon-circle">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="3.5"/><path d="M4 20c0-4 4-6 8-6s8 2 8 6"/></svg>
      </div>
      <h4>Nivel ${nivel}</h4>
      <span class="tl-count">${porNivel[nivel].length}</span>
      <span class="tl-sub">Personas · toca para ver</span>
    </button>
  `).join('');

  grid.querySelectorAll('[data-nivel-admin]').forEach(btn => {
    const nivel = Number(btn.getAttribute('data-nivel-admin'));
    btn.addEventListener('click', () => abrirModalNivelAdmin(nivel, porNivel[nivel]));
  });

}

function abrirModalNivelAdmin(nivel, personas) {

  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box) return;

  const filas = personas.length
    ? personas.map(p => `
      <div class="equipo-modal-row">
        <span>${escapeHTMLPersonas(nombreCompletoPersona(p))} <span class="badge">${p.tipo === 'lider' ? 'Líder' : 'Emprendedora'}</span>${p.alertaInactividad ? ' <span class="badge team-alert-badge">Sin actividad</span>' : ''}</span>
        <span class="em-puntos">${ESTADOS_CUENTA_PERSONA[p.estado] || p.estado}</span>
      </div>
    `).join('')
    : '<div class="equipo-modal-empty">Todavía no hay integrantes en este nivel.</div>';

  box.style.maxWidth = '';
  box.innerHTML = `
    <button class="modal-close" data-close>&times;</button>
    <h3>Nivel ${nivel}</h3>
    <p class="modal-sub">Personas en este nivel de la estructura.</p>
    <div class="equipo-modal-list">${filas}</div>
  `;
  overlay.classList.add('open');

}

function renderArbolEquipoAdmin(persona) {

  const contenedor = document.getElementById('orgTreeContainerAdmin');
  if (!contenedor) return;

  const { porLider } = calcularDescendenciaPersona(persona.id);

  function metricaNodo(p) {
    if (p.tipo !== 'lider') return `$${formatearDineroPersonas(p.constancia.montoMesActual)} MXN este mes`;
    const produccion = typeof calcularStatsRangoLider === 'function'
      ? calcularStatsRangoLider(p, mesKeyActualComprasModelo(), subPeriodoActualComprasModelo()).produccionGrupalMes
      : p.stats.produccionGrupalMes;
    return `${formatearDineroPersonas(produccion)} puntos`;
  }

  function renderNodo(p, esRaiz, nivel) {
    const lvlClass = esRaiz ? 'self' : `lvl-${((nivel - 1) % 5) + 1}`;
    const hijos = porLider[p.id] || [];
    const nodeHtml = `
      <div class="org-node ${lvlClass}">
        <span class="on-name">${escapeHTMLPersonas(nombreCompletoPersona(p))}${p.alertaInactividad ? ' <span class="badge team-alert-badge">Sin actividad</span>' : ''}</span>
        <span class="on-tag">${esRaiz ? (p.tipo === 'lider' ? 'Líder' : 'Emprendedora') : `Nivel ${nivel}`}</span>
        <span class="on-points">${metricaNodo(p)}</span>
      </div>
    `;
    if (!hijos.length) return `<li>${nodeHtml}</li>`;
    return `<li>${nodeHtml}<ul>${hijos.map(h => renderNodo(h, false, nivel + 1)).join('')}</ul></li>`;
  }

  contenedor.innerHTML = `<div class="org-tree"><ul>${renderNodo(persona, true, 0)}</ul></div>`;

  // Si la pestaña "equipo" ya está visible en este momento (el usuario
  // reabrió el mismo perfil), centra de una vez; si no, cambiarTabPerfil
  // se encarga cuando el usuario la abra.
  centrarArbolEquipoAdmin();

}

// calcularAscensoRango / verificarAscensosPendientes /
// abrirConfirmarAscensoRango ahora viven en js/plan-mw-admin.js, para
// que Admin → Plan MW use exactamente la misma lógica.

function construirRangoChecklistHTML(persona) {

  const { siguiente, items } = calcularAscensoRango(persona);

  const produccionGrupalMes = typeof calcularStatsRangoLider === 'function'
    ? calcularStatsRangoLider(persona, mesKeyActualComprasModelo(), subPeriodoActualComprasModelo()).produccionGrupalMes
    : persona.stats.produccionGrupalMes;

  const nodos = RANGOS_MW.map(r => {
    const alcanzado = produccionGrupalMes >= r.produccion;
    return `
      <div class="timeline-node ${alcanzado ? 'reached' : ''}">
        <div class="node-circle">
          ${alcanzado
            ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6L9 17l-5-5"/></svg>'
            : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="4"/></svg>'}
        </div>
        <span class="node-label">${r.label}</span>
      </div>
    `;
  }).join('');

  const maxProduccion = RANGOS_MW[RANGOS_MW.length - 1].produccion;
  const pctFill = Math.min(100, (produccionGrupalMes / maxProduccion) * 100);

  if (!siguiente) {
    return `
      <div class="rank-progress-main">
        <h3>Rango actual: ${rangoLabel(persona.rangoActualKey).toUpperCase()} <span class="icon-inline"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9L12 2z"/></svg></span></h3>
        <p class="rp-sub">Ya está en el rango más alto.</p>
        <div class="timeline-wrap timeline-dark">
          <div class="timeline-track"><div class="timeline-fill" style="width:${pctFill}%"></div></div>
          <div class="timeline-nodes">${nodos}</div>
        </div>
      </div>
    `;
  }

  return `
    <div class="rank-progress-main">
      <h3>Rango actual: ${rangoLabel(persona.rangoActualKey).toUpperCase()} <span class="icon-inline"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9L12 2z"/></svg></span></h3>
      <p class="rp-sub">Progreso hacia ${siguiente.label.toUpperCase()}</p>
      <div class="timeline-wrap timeline-dark">
        <div class="timeline-track"><div class="timeline-fill" style="width:${pctFill}%"></div></div>
        <div class="timeline-nodes">${nodos}</div>
      </div>
      <div class="rank-checklist">
        ${items.map(it => `
          <div class="check-item ${it.cumple ? 'met' : 'unmet'}">
            <span class="check-icon">
              ${it.cumple
                ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg>'
                : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6L6 18M6 6l12 12"/></svg>'}
            </span>
            <span class="check-label">${it.label}</span>
            <span class="check-values">${it.valores}</span>
          </div>
        `).join('')}
      </div>
    </div>
    ${persona.ascensoPendiente ? `
      <div class="ascenso-banner">
        <div>
          <strong><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 20l5-13"/><path d="M9 7l2 2M13 4l1 2M6 15l2 1"/><circle cx="17" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="19" cy="11" r="1" fill="currentColor" stroke="none"/></svg></span> ¡Lista para subir de rango!</strong>
          <p>Cumple todos los requisitos para ${rangoLabel(persona.ascensoPendiente.rangoKey)}. Confirma su ascenso y prepara sus premios.</p>
        </div>
        <button class="btn btn-primary" id="confirmarAscensoBtn" type="button">Confirmar subida de rango</button>
      </div>
    ` : ''}
  `;

}

// Confirma el cambio de rama de una emprendedora (ver nota de
// arquitectura en personas-ejemplo.js) — solo mueve su liderId, nunca
// hay equipo propio que reasignar (solo aplica a Emprendedoras recién
// inscritas).
function abrirConfirmarCambioRama(persona) {

  const solicitud = persona.solicitudCambioRamaPendiente;
  if (!solicitud) return;

  const liderPropuesta = obtenerPersonaPorId(solicitud.liderPropuestaId);

  abrirAutorizacionAdmin({
    titulo: 'Confirmar cambio de rama',
    mensaje: `${escapeHTMLPersonas(nombreCompletoPersona(persona))} pasará a formar parte del equipo de ${escapeHTMLPersonas(nombreCompletoPersona(liderPropuesta || {}))}. ¿Confirmas el cambio?`,
    onConfirmar: () => {

      const resultado = ejecutarCambioRama(persona.id, {
        ejecutadoPorId: ADMIN_IDENTIDAD?.usuarioId,
        ejecutadoPorNombre: ADMIN_IDENTIDAD?.usuarioNombre
      });

      if (!resultado.ok) { mostrarToastPersonas(resultado.error); return; }

      registrarAuditoriaAdmin({
        modulo: 'personas',
        accion: 'cambio_rama',
        descripcion: `${nombreCompletoPersona(persona)} cambió de rama — ahora en el equipo de ${nombreCompletoPersona(liderPropuesta || {})}`
      });

      aplicarBusquedaPersonas();
      renderFiltroLideres();
      renderDetallePersona();
      mostrarToastPersonas(`${nombreCompletoPersona(persona)} ahora es parte del equipo de ${nombreCompletoPersona(liderPropuesta || {})}.`);

    }
  });

}

function abrirConfirmarAgregarEquipo(lider, integrante) {

  abrirAutorizacionAdmin({
    titulo: 'Agregar integrante',
    mensaje: `Vas a asignar a ${escapeHTMLPersonas(nombreCompletoPersona(integrante))} como integrante del equipo de ${escapeHTMLPersonas(nombreCompletoPersona(lider))}. Esta acción quedará registrada.`,
    onConfirmar: () => {

      const personas = obtenerPersonas();
      const actual = personas.find(p => p.id === integrante.id);
      if (!actual) return;

      actual.liderId = lider.id;
      guardarPersonas(personas);

      registrarAuditoriaAdmin({
        modulo: 'personas',
        accion: 'equipo_agregar',
        descripcion: `${nombreCompletoPersona(actual)} asignada al equipo de ${nombreCompletoPersona(lider)}`
      });

      renderFiltroLideres();
      renderSeccionEquipoPersona(lider);
      mostrarToastPersonas(`${nombreCompletoPersona(actual)} se agregó al equipo.`);

    }
  });

}

function abrirConfirmarQuitarEquipo(lider, integrante) {

  abrirAutorizacionAdmin({
    titulo: 'Quitar integrante',
    peligrosa: true,
    mensaje: `Vas a quitar a ${escapeHTMLPersonas(nombreCompletoPersona(integrante))} del equipo de ${escapeHTMLPersonas(nombreCompletoPersona(lider))}. Quedará sin líder asignada. Esta acción quedará registrada.`,
    onConfirmar: () => {

      const personas = obtenerPersonas();
      const actual = personas.find(p => p.id === integrante.id);
      if (!actual) return;

      actual.liderId = null;
      guardarPersonas(personas);

      registrarAuditoriaAdmin({
        modulo: 'personas',
        accion: 'equipo_quitar',
        descripcion: `${nombreCompletoPersona(actual)} removida del equipo de ${nombreCompletoPersona(lider)}`
      });

      renderFiltroLideres();
      renderSeccionEquipoPersona(lider);
      mostrarToastPersonas(`${nombreCompletoPersona(actual)} se quitó del equipo.`);

    }
  });

}

// ============================================================
// AUTOCOMPLETADO DE PERSONAS (reutilizado por Líder y Equipo)
// ============================================================

// crearAutocompletePersonas() se movió a js/personas-ejemplo.js (LOG-10
// de la auditoría la reutiliza también desde Apartados) — sigue
// funcionando igual aquí, ese archivo ya se carga antes que este.

// ============================================================
// UTILIDADES
// ============================================================

function cerrarModalPersonas() {
  document.getElementById('modalOverlay')?.classList.remove('open');
}

function mostrarToastPersonas(mensaje) {
  // El aviso general (portal-common.js) sí tiene estilo en esta página y
  // queda por encima de los modales; '.mw-toast' solo tenía estilo en
  // Apartados, así que aquí salía como texto suelto al final de la página.
  if (typeof mostrarToast === 'function') { mostrarToast(mensaje); return; }
  let toast = document.getElementById('mwToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'mwToast';
    toast.className = 'mw-toast';
    document.body.appendChild(toast);
  }
  toast.textContent = mensaje;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2800);
}

// formatearDineroPersonas / formatearFechaPersonas / escapeHTMLPersonas /
// escapeAttributePersonas ahora viven en js/personas-ejemplo.js, para
// que admin-plan-mw.js pueda reutilizarlas sin duplicarlas.

// Lo que cambie BRILLO MW u otro dispositivo llega solo (ver
// personas-firestore-sync.js). El perfil abierto solo se vuelve a pintar
// si no se está editando ni hay una ventana abierta, para no perder lo
// que se está escribiendo.
// También cuando BRILLO confirma o cobra una compra (cambian rango, constancia…).
['mw:personas-actualizadas', 'mw:compras-brillo-actualizadas'].forEach(evento => window.addEventListener(evento, () => {
  renderFiltroLideres();
  aplicarBusquedaPersonas();
  const ventanaAbierta = document.getElementById('modalOverlay')?.classList.contains('open');
  if (!modoEdicionPersona && !ventanaAbierta) renderDetallePersona();
}));

// Términos y Condiciones de Distribución (js/terminos-texto.js y
// js/terminos-aceptar.js): si la persona ya aceptó la versión vigente.
function fechaTerminosPersona(valor) {
  if (!valor) return null;
  if (typeof valor.toDate === 'function') return valor.toDate();
  if (typeof valor.seconds === 'number') return new Date(valor.seconds * 1000);
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d;
}

function badgeTerminosPersona(persona) {
  const vigente = typeof TERMINOS_VERSION !== 'undefined' ? TERMINOS_VERSION : null;
  const t = persona && persona.terminosAceptados;
  if (vigente && t && t.version === vigente) {
    const f = fechaTerminosPersona(t.aceptadoEn);
    const fecha = f ? f.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
    return `<span class="badge badge-terminos-ok" title="Términos y Condiciones de Distribución">Términos: aceptados el ${escapeHTMLPersonas(fecha)} (v${escapeHTMLPersonas(String(t.version))})</span>`;
  }
  const previa = t && t.version ? ` · aceptó v${escapeHTMLPersonas(String(t.version))}` : '';
  return `<span class="badge badge-terminos-pendiente" title="Todavía no acepta la versión vigente de los Términos y Condiciones">Términos: pendientes${previa}</span>`;
}
