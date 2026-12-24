// MW JOYERÍA — Comportamiento compartido del portal privado
// Se usa en el dashboard de cada rol. Depende de que existan (si aplican
// en la página) los elementos con estos IDs/clases, y de los arrays de
// datos de ejemplo (NOTIFICACIONES_EJEMPLO, EVENTOS_EJEMPLO).

document.addEventListener('DOMContentLoaded', async () => {
  // Lo que no depende de datos va primero: en celular con poca señal el
  // menú (hamburguesa), el perfil y los modales deben funcionar desde el
  // primer momento, aunque Firebase todavía esté cargando (antes el menú
  // no aparecía hasta que llegaban apartados y notificaciones).
  const seguro = (fn) => { try { fn(); } catch (e) { /* una parte no debe tumbar las demás */ } };
  seguro(initSidebarMovil);
  seguro(initProfileMenu);
  seguro(initTemaMenu);
  seguro(initModal);
  seguro(initResumenDatePill);
  seguro(initTablasMovil);
  seguro(initMiCarritoForanea);
  seguro(renderEventos);
  seguro(initEventsScroll);
  // FASE 2 (Firebase): el badge de notificaciones de Admin (dentro de
  // initNotifPanel → admin-comun.js) revisa apartados vencidos — espera
  // a que la caché tenga datos reales antes de calcular ese conteo.
  try { if (typeof apartadosRepoListo !== 'undefined') await apartadosRepoListo; } catch (e) { /* sigue con lo que haya */ }
  try { if (typeof notificacionesRepoListo !== 'undefined') await notificacionesRepoListo; } catch (e) { /* sigue con lo que haya */ }
  seguro(initNotifPanel);
});

// ---------- Foráneas: "Mis apartados" se llama "Mi carrito" ----------
// Pedido del negocio: para las Emprendedoras/Líderes con etiqueta
// Foránea, el menú, los enlaces y el título de la página dicen "Mi
// carrito". Se recuerda en este navegador (para que no parpadee y para
// las páginas que no cargan las personas) y se confirma con su cuenta.
function initMiCarritoForanea() {
  if (!/\/portal\/(emprendedora|lider)\//.test(window.location.pathname)) return;
  const id = typeof obtenerIdPersonaActualPortal === 'function' ? obtenerIdPersonaActualPortal() : '';
  const clave = `mw-mi-carrito:${id}`;
  let recordado = null;
  try { recordado = localStorage.getItem(clave); } catch (e) { /* sin almacenamiento */ }
  if (recordado === '1') aplicarNombreMiCarrito(true);

  const revisar = () => {
    const persona = typeof obtenerPersonaPorId === 'function' ? obtenerPersonaPorId(id) : null;
    if (!persona) return;
    const foranea = persona.categoria === 'foranea';
    try { localStorage.setItem(clave, foranea ? '1' : '0'); } catch (e) { /* sin almacenamiento */ }
    aplicarNombreMiCarrito(foranea);
  };
  if (typeof personasRepoListo !== 'undefined') personasRepoListo.then(revisar).catch(() => {});
  else revisar();
}

function aplicarNombreMiCarrito(foranea) {
  const cambiar = (texto) => foranea
    ? texto.replace(/Mi pedido/g, 'Mi carrito').replace(/mi pedido/g, 'mi carrito')
    : texto.replace(/Mi carrito/g, 'Mi pedido').replace(/mi carrito/g, 'mi pedido');
  const enNodosDeTexto = (el) => {
    const recorrido = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let nodo;
    while ((nodo = recorrido.nextNode())) {
      const nuevo = cambiar(nodo.nodeValue);
      if (nuevo !== nodo.nodeValue) nodo.nodeValue = nuevo;
    }
  };
  document.querySelectorAll('a[href*="-apartados"]').forEach(enNodosDeTexto);
  if (/-apartados(\.html)?$/.test(window.location.pathname)) {
    const h1 = document.querySelector('.portal-header h1');
    if (h1) enNodosDeTexto(h1);
    document.title = cambiar(document.title);
  }
}

// ---------- UI-01 de la auditoría: menú lateral colapsable en móvil ----------
// Antes, en una pantalla angosta, .sidebar se apilaba COMPLETA (los
// 10-15 enlaces del menú) arriba de .main-content en los 5 roles —
// había que desplazarse por todo el menú antes de llegar al contenido
// de cada página. Se agrega aquí (una sola vez, para las 44 páginas del
// portal que cargan este archivo) un botón de hamburguesa que colapsa
// <nav> dentro de .sidebar; la regla de qué se ve en cada ancho vive en
// css/styles.css (.sidebar nav / .sidebar.sidebar-abierta nav).
// Celular, o tablet en vertical: menú arriba y tablas como tarjetas
// (mismo media que css/styles.css).
const MEDIA_COMPACTA_PORTAL = '(max-width: 720px), (max-width: 1100px) and (orientation: portrait)';
function esPantallaCompactaPortal() {
  return typeof window.matchMedia === 'function' ? window.matchMedia(MEDIA_COMPACTA_PORTAL).matches : window.innerWidth <= 720;
}

function initSidebarMovil() {
  const sidebar = document.querySelector('.sidebar');
  const nav = sidebar?.querySelector('nav');
  const brand = sidebar?.querySelector('.brand-link');
  if (!sidebar || !nav || !brand) return;

  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = 'sidebar-toggle';
  boton.setAttribute('aria-label', 'Abrir/cerrar menú');
  boton.setAttribute('aria-expanded', 'false');
  boton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M3 12h18M3 18h18"/></svg>';
  boton.addEventListener('click', () => {
    const abierta = sidebar.classList.toggle('sidebar-abierta');
    boton.setAttribute('aria-expanded', String(abierta));
  });
  brand.after(boton);

  // Si cambia de tamaño (o al navegar a otra página del portal) nunca
  // debe quedar "abierta" heredada en un ancho donde ya no aplica.
  window.addEventListener('resize', () => {
    if (!esPantallaCompactaPortal()) sidebar.classList.remove('sidebar-abierta');
  });
}

// ---------- Tablas como tarjetas en celular ----------
// En una pantalla angosta las tablas del portal (Catálogo con 11
// columnas, Calendario, Solicitudes, Actividad staff…) obligaban a
// desplazarse de lado y solo se veían las primeras 1-2 columnas. Aquí se
// copia el encabezado de cada columna a data-label en cada celda, para
// que css/styles.css (table.tabla-tarjetas) pinte cada fila como una
// tarjeta "Etiqueta: valor" en celular; en escritorio se ve igual que
// antes. Las tablas se repintan desde JS (filtros, Firestore en vivo),
// por eso se vuelven a revisar cada vez que cambia el DOM (o cuando una
// pestaña oculta se muestra). Solo se convierten las tablas que NO caben
// a lo ancho (las que ya caben, como las de Comisiones, se quedan como
// tabla); para excluir una a propósito, agrégale la clase "sin-tarjetas".
const ANCHO_MAX_TABLAS_TARJETA = 720;

function initTablasMovil() {
  let pendiente = false;
  const etiquetarTodas = () => {
    pendiente = false;
    if (!esPantallaCompactaPortal()) return;
    document.querySelectorAll('.main-content table:not(.sin-tarjetas):not(.tabla-tarjetas)').forEach(etiquetarTablaMovil);
    document.querySelectorAll('.main-content table.tabla-tarjetas').forEach(etiquetarFilasTablaMovil);
  };
  const programar = () => {
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(etiquetarTodas);
  };
  etiquetarTodas();
  new MutationObserver(programar).observe(document.body, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'],
  });
  window.addEventListener('resize', programar);
}

function etiquetarTablaMovil(tabla) {
  const contenedor = tabla.parentElement;
  // Oculta (pestaña no activa) → ancho 0; se revisa otra vez cuando se muestre.
  if (!contenedor || !tabla.offsetWidth) return;
  // scrollWidth del contenedor: en tablas de ancho fijo (Apartados) la
  // tabla mide lo mismo que su contenedor y lo que se sale son las celdas.
  const anchoContenido = Math.max(tabla.offsetWidth, contenedor.scrollWidth);
  // Con 6 columnas o más se pasa a tarjetas aunque "quepa": en tablet
  // vertical las palabras se partían letra por letra para caber.
  const columnas = tabla.tHead?.rows[0]?.cells.length || tabla.rows[0]?.cells.length || 0;
  if (columnas < 6 && anchoContenido <= contenedor.clientWidth + 2) return;
  tabla.classList.add('tabla-tarjetas');
  etiquetarFilasTablaMovil(tabla);
}

function etiquetarFilasTablaMovil(tabla) {
  const encabezados = [...tabla.querySelectorAll('thead th')].map(th => th.textContent.trim());

  tabla.querySelectorAll('tbody tr').forEach((tr) => {
    const celdas = [...tr.children];
    // Fila de agrupación o de "sin resultados" (una sola celda con colspan).
    // (Se revisa antes de agregar la clase: classList.add dispara el
    // MutationObserver aunque la clase ya exista → ciclo sin fin.)
    if (celdas.length === 1) {
      if (!celdas[0].classList.contains('celda-completa')) celdas[0].classList.add('celda-completa');
      return;
    }
    let columna = 0;
    celdas.forEach((td) => {
      if (!td.hasAttribute('data-label')) td.setAttribute('data-label', encabezados[columna] || '');
      columna += Number(td.getAttribute('colspan')) || 1;
    });
  });
}

// ---------- Iniciales a partir de un nombre ----------
// Ej. "María Camila" → "MC". Reutilizable en cualquier burbuja de
// perfil (encabezado, tarjeta de Mi cuenta, avatares en tablas) para
// que dejen de estar escritas a mano — solo hace falta pasarle el
// nombre real de la cuenta cuando exista.
function obtenerInicialesPerfil(nombre) {
  return String(nombre || '').trim().split(/\s+/).slice(0, 2).map(p => p.charAt(0).toUpperCase()).join('');
}

// ---------- Nombre de la persona con sesión abierta (Emprendedora/Líder) ----------
// Antes esto siempre devolvía a 'me-emprendedora' / 'me-lider' (los
// registros de ejemplo de js/personas-ejemplo.js), sin importar quién
// hubiera iniciado sesión de verdad. Ahora usa la sesión real que crea
// js/auth-login.js (ver js/auth-guard.js) — se usa para que las
// notificaciones a Staff/Encargado digan explícitamente de quién se trata en
// vez de un genérico "una emprendedora" (ver js/catalogo.js, js/apartados.js).
function obtenerNombrePersonaActualPortal() {
  const sesion = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
  if (sesion && sesion.tipo === 'persona' && sesion.nombre) return sesion.nombre;

  // Respaldo si por algún motivo no hay sesión (no debería pasar: el
  // guardia de js/auth-guard.js ya manda a login.html antes de esto).
  if (typeof obtenerPersonaPorId !== 'function') return null;
  const esLider = window.location.pathname.includes('/portal/lider/');
  const persona = obtenerPersonaPorId(esLider ? 'me-lider' : 'me-emprendedora');
  if (!persona) return null;
  return typeof nombreCompletoPersona === 'function' ? nombreCompletoPersona(persona) : persona.nombre;
}

// ---------- Id real (personas-ejemplo.js) de la persona con sesión abierta ----------
// El id real de la sesión (sesion.personaId), NO un slug derivado del
// nombre — 'me-lider'/'me-emprendedora' no son slugs de sus nombres de
// display ("Líder"/"Claudia Ramírez"), así que usar slugUsuarioId(nombre)
// aquí generaría un id distinto al persona.id real, rompiendo el cruce
// con el perfil de Admin y entre páginas (Catálogo/Apartar vs. Mis
// apartados). Úsalo en vez de slugUsuarioId() para todo lo que necesite
// identificar a la persona real (ventanas de apartado, crédito, etc.).
function obtenerIdPersonaActualPortal() {
  const sesion = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
  if (sesion && sesion.tipo === 'persona' && sesion.personaId) return sesion.personaId;
  const esLider = window.location.pathname.includes('/portal/lider/');
  return esLider ? 'me-lider' : 'me-emprendedora';
}

// ---------- Fecha del día (pill "Resumen operativo" en Apartados) ----------
function initResumenDatePill() {
  const el = document.getElementById('summaryDate');
  if (!el) return;
  const texto = new Date().toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });
  el.textContent = texto.charAt(0).toUpperCase() + texto.slice(1);
}

// FEAT-03 pedida tras lanzar a producción: un aviso de lista de deseos
// "ya está disponible" trae productoId (ver agregarNotificacion en
// notificaciones-modelo.js) — se agrega como ?apartar=<id> a la URL ya
// resuelta por PORTAL_LINKS, para que catalogo.js abra el modal de
// Apartar directo en ese producto en vez de solo llevarla al catálogo.
// Los avisos guardados traen "pagina.html?…" (la Cloud Function de
// notificaciones push los lee así); al mostrarlos se quita el .html para
// que la dirección quede limpia, igual que el resto de la página.
function sinExtensionHtml(link) {
  return typeof link === 'string' ? link.replace(/\.html(?=[?#]|$)/, '') : link;
}

function resolverHrefNotificacion(n) {
  const base = sinExtensionHtml((typeof PORTAL_LINKS !== 'undefined' && PORTAL_LINKS[n.link]) || n.link);
  if (!n.productoId) return base;
  return `${base}${base.includes('?') ? '&' : '?'}apartar=${encodeURIComponent(n.productoId)}`;
}

// ---------- Campana de notificaciones ----------
// Cada rol solo ve su propia bandeja (Emprendedora/Líder, Staff o Encargado),
// detectada automáticamente por la URL — ver obtenerRolPortalActual()
// en notificaciones-modelo.js. Admin es la única excepción: en vez de
// una bandeja filtrada, ve las tres divididas (renderNotificacionesAdminAgrupadas
// en admin-comun.js, si esta página la cargó).
function initNotifPanel() {
  const bell = document.getElementById('notifBell');
  const panel = document.getElementById('notifPanel');
  const badge = document.getElementById('notifBadge');
  if (!bell || !panel) return;

  renderNotifPanelPropio(panel, badge);
  wireNotifBellToggle(bell, panel);
}

// NOTIF-04 de la auditoría: separado de initNotifPanel para poder
// repintar la campana cada vez que llega algo nuevo por la suscripción
// en vivo de notificaciones-firestore-sync.js (ver
// actualizarPanelNotificacionesEnVivo más abajo) sin volver a enganchar
// el clic de abrir/cerrar — wireNotifBellToggle no es idempotente
// (apila un listener nuevo cada vez que se llama), así que solo se
// llama UNA vez, desde initNotifPanel.
function renderNotifPanelPropio(panel, badge) {
  if (typeof renderNotificacionesAdminAgrupadas === 'function') {
    renderNotificacionesAdminAgrupadas(panel, badge);
    return;
  }

  // Si la página cargó js/notificaciones-modelo.js, la lista puede
  // crecer en vivo (por ejemplo, al aprobar/rechazar una Solicitud de
  // inscripción) y se filtra por la bandeja del rol actual. Si no, se
  // mantiene el arreglo estático de siempre (ya solo tiene ejemplos de
  // la bandeja de Emprendedora/Líder).
  const rolActual = typeof obtenerRolPortalActual === 'function' ? obtenerRolPortalActual() : null;
  let notificaciones;
  if (typeof obtenerNotificacionesPorRol === 'function' && rolActual) {
    notificaciones = obtenerNotificacionesPorRol(rolActual);
  } else if (typeof obtenerNotificacionesCompartidas === 'function') {
    notificaciones = obtenerNotificacionesCompartidas();
  } else if (typeof NOTIFICACIONES_EJEMPLO !== 'undefined') {
    notificaciones = rolActual ? NOTIFICACIONES_EJEMPLO.filter(n => (n.rolDestino || 'emprendedora_lider') === rolActual) : NOTIFICACIONES_EJEMPLO;
  } else {
    notificaciones = [];
  }

  const noLeidas = notificaciones.filter(n => !n.leida).length;

  if (badge) {
    if (noLeidas > 0) { badge.textContent = noLeidas; badge.style.display = 'flex'; }
    else { badge.style.display = 'none'; }
  }

  if (notificaciones.length > 0) {
    panel.innerHTML = '<div class="notif-header"><span>Notificaciones</span><button type="button" class="notif-borrar-todas" data-notif-borrar-todas>Borrar todas</button></div>' +
      notificaciones.map(n => `
        <div class="notif-item-row">
          <a class="notif-item" data-notif-id="${n.id}" href="${resolverHrefNotificacion(n)}" style="${n.leida ? 'opacity:0.6;' : ''}">${n.texto}</a>
          <button type="button" class="notif-delete-btn" data-notif-delete="${n.id}" aria-label="Borrar notificación" title="Borrar">&times;</button>
        </div>
      `).join('');
  } else {
    panel.innerHTML = '<div class="notif-empty">No tienes notificaciones nuevas.</div>';
  }
}

// Llamada desde notificaciones-firestore-sync.js cada vez que la
// suscripción en vivo trae un cambio — vuelve a pintar la campana con
// los datos ya actualizados en NOTIFICACIONES_CACHE, sin esperar a que
// la persona refresque la página.
function actualizarPanelNotificacionesEnVivo() {
  const panel = document.getElementById('notifPanel');
  const badge = document.getElementById('notifBadge');
  if (!panel) return;
  renderNotifPanelPropio(panel, badge);
}

// Abrir/cerrar el panel al hacer clic en la campana — se reutiliza tal
// cual para el panel agrupado de Admin.
function wireNotifBellToggle(bell, panel) {
  bell.addEventListener('click', (e) => {
    e.stopPropagation();
    closeProfileMenu();
    panel.classList.toggle('open');
  });
  document.addEventListener('click', (e) => {
    if (!panel.contains(e.target) && e.target !== bell) panel.classList.remove('open');
  });
}

// ---------- Menú de perfil ----------
function closeProfileMenu() {
  const menu = document.getElementById('profileMenu');
  if (menu) menu.classList.remove('open');
}

function initProfileMenu() {
  const btn = document.getElementById('profileBtn');
  const menu = document.getElementById('profileMenu');
  if (!btn || !menu) return;

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const notifPanel = document.getElementById('notifPanel');
    if (notifPanel) notifPanel.classList.remove('open');
    menu.classList.toggle('open');
  });
  document.addEventListener('click', (e) => {
    if (!menu.contains(e.target) && e.target !== btn) menu.classList.remove('open');
  });
}

// ---------- Tema (claro/oscuro) en la burbuja de perfil ----------
// El botón/opciones se inyectan aquí (no se escriben a mano en las 46
// páginas del portal) porque todas comparten el mismo #profileMenu —
// aplicar el tema en sí (antes de pintar la página) vive en
// js/auth-guard.js, que se carga primero.
function initTemaMenu() {
  const menu = document.getElementById('profileMenu');
  if (!menu || typeof establecerTema !== 'function') return;

  const bloque = document.createElement('div');
  bloque.className = 'profile-menu-tema';
  bloque.innerHTML = `
    <span class="profile-menu-tema-label">Tema</span>
    <div class="profile-menu-tema-opciones">
      <button type="button" data-tema-opcion="claro">Claro</button>
      <button type="button" data-tema-opcion="oscuro">Oscuro</button>
    </div>
  `;

  const cerrarSesionLink = menu.querySelector('a.danger');
  if (cerrarSesionLink) menu.insertBefore(bloque, cerrarSesionLink);
  else menu.appendChild(bloque);

  const marcarOpcionActiva = () => {
    const actual = obtenerTemaGuardado();
    bloque.querySelectorAll('[data-tema-opcion]').forEach(btn => {
      btn.classList.toggle('activo', btn.getAttribute('data-tema-opcion') === actual);
    });
  };
  marcarOpcionActiva();

  bloque.querySelectorAll('[data-tema-opcion]').forEach(btn => {
    btn.addEventListener('click', () => {
      establecerTema(btn.getAttribute('data-tema-opcion'));
      marcarOpcionActiva();
    });
  });
}

// "Cambiar teléfono": revisa que nadie más en MW tenga ese WhatsApp
// (telefonoDisponible en el servidor; las reglas de Firestore también lo
// cuidan) y lo guarda ya en 10 dígitos en personas/{id}.
function prepararCambioTelefono(box, overlay) {
  const input = box.querySelector('#inputTelefono');
  const error = box.querySelector('#telefonoError');
  const btn = box.querySelector('#telefonoGuardar');
  const mostrar = t => { error.textContent = t; error.hidden = !t; };
  const repetido = typeof TELEFONO_REPETIDO_MW === 'string' ? TELEFONO_REPETIDO_MW
    : 'Ese número ya está registrado en MW. Si es correcto, escríbenos al 444 810 0805.';
  btn.addEventListener('click', async () => {
    let tel = String(input.value || '').replace(/\D/g, '');
    if (tel.length === 13 && tel.startsWith('521')) tel = tel.slice(3);
    else if (tel.length === 12 && tel.startsWith('52')) tel = tel.slice(2);
    if (tel.length !== 10) { mostrar('Tu WhatsApp debe tener 10 dígitos (sin el +52).'); return; }
    mostrar('');
    const personaId = obtenerIdPersonaActualPortal();
    btn.disabled = true; btn.textContent = 'Guardando…';
    try {
      if (typeof telefonoDisponibleMW === 'function' && (await telefonoDisponibleMW(tel, personaId)) === false) {
        mostrar(repetido); return;
      }
      if (typeof dbFirestore === 'undefined' || !dbFirestore) { mostrar('Vista de prueba: este cambio no se guarda.'); return; }
      await dbFirestore.collection('personas').doc(personaId).update({ telefono: tel });
      overlay.classList.remove('open');
      if (typeof mostrarToast === 'function') mostrarToast('Tu WhatsApp se actualizó.');
    } catch (err) {
      mostrar(err && err.code === 'permission-denied' ? repetido : 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      btn.disabled = false; btn.textContent = 'Guardar';
    }
  });
}

// ---------- Modal (cambiar teléfono / foto de perfil) ----------
function initModal() {
  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box) return;

  const templates = {
    telefono: `
      <button class="modal-close" data-close>&times;</button>
      <h3>Cambiar teléfono</h3>
      <p class="modal-sub">Actualiza tu WhatsApp: por ahí te llegan tus tickets y avisos.</p>
      <label for="inputTelefono">Nuevo WhatsApp (10 dígitos)</label>
      <input type="tel" id="inputTelefono" inputmode="tel" autocomplete="tel" placeholder="444 000 0000">
      <p class="contacto-error" id="telefonoError" role="alert" hidden></p>
      <button type="button" class="btn btn-primary" style="width:100%;" id="telefonoGuardar">Guardar</button>
    `,
  };

  document.querySelectorAll('[data-modal]').forEach((trigger) => {
    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      const key = trigger.getAttribute('data-modal');
      box.innerHTML = templates[key] || '';
      if (key === 'telefono') prepararCambioTelefono(box, overlay);
      overlay.classList.add('open');
      closeProfileMenu();
    });
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.hasAttribute('data-close')) {
      overlay.classList.remove('open');
    }
  });
}

// ---------- Utilidad de fechas (compartida) ----------
const MESES_CORTOS = ['ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','OCT','NOV','DIC'];
const DIAS_CORTOS = ['DOM','LUN','MAR','MIÉ','JUE','VIE','SÁB'];

function formatearFechaCorta(fechaISO) {
  const [y, m, d] = fechaISO.split('-').map(Number);
  const fecha = new Date(y, m - 1, d);
  return {
    dia: String(d).padStart(2, '0'),
    mes: MESES_CORTOS[m - 1],
    diaSemana: DIAS_CORTOS[fecha.getDay()],
  };
}

// ---------- Próximos eventos ----------
function renderEventos() {
  const row = document.getElementById('eventsRow');
  if (!row) return;

  // Igual que las notificaciones más arriba: se intenta primero el
  // calendario real (refleja altas/ediciones/bajas hechas desde el
  // módulo de Calendario) y solo se cae al arreglo de ejemplo si esta
  // página no cargó eventos-modelo.js.
  let eventos;
  if (typeof cargarEventosCompartidos === 'function') {
    eventos = cargarEventosCompartidos();
  } else if (typeof EVENTOS_EJEMPLO !== 'undefined') {
    eventos = EVENTOS_EJEMPLO;
  } else {
    return;
  }

  const hoyStr = new Date().toISOString().slice(0, 10);
  const proximos = eventos
    .filter(ev => ev.fecha >= hoyStr)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));

  row.innerHTML = proximos.map((ev) => {
    const { dia, mes, diaSemana } = formatearFechaCorta(ev.fecha);
    return `
    <div class="event-card">
      <div class="event-date-box">
        <span class="mes">${mes}</span>
        <span class="dia">${dia}</span>
        <span class="dia-semana">${diaSemana}</span>
      </div>
      <div class="event-photo"></div>
      <div class="event-body">
        <h4>${ev.titulo}</h4>
        <div class="event-meta">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>
          ${ev.hora}
        </div>
        <div class="event-meta">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 21s7-7.58 7-12a7 7 0 10-14 0c0 4.42 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>
          ${ev.lugarTexto}
        </div>
        <a class="event-link" href="${(typeof PORTAL_LINKS !== 'undefined' && PORTAL_LINKS.calendario) || 'calendario.html'}">Ver detalles →</a>
      </div>
    </div>
  `;
  }).join('');
}

function initEventsScroll() {
  const btn = document.getElementById('eventsScrollBtn');
  const row = document.getElementById('eventsRow');
  if (!btn || !row) return;
  btn.addEventListener('click', () => {
    row.scrollBy({ left: 320, behavior: 'smooth' });
  });
}

// ---------- Toast (aviso flotante reutilizable) ----------
function mostrarToast(mensaje) {
  let toast = document.getElementById('appToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'appToast';
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = mensaje;
  toast.classList.add('show');
  clearTimeout(toast._timer);
  // Los mensajes largos (errores con explicación) se quedan más tiempo
  // para alcanzar a leerlos: 3 s mínimo, hasta 8 s.
  const duracion = Math.min(8000, Math.max(3000, String(mensaje || '').length * 60));
  toast._timer = setTimeout(() => toast.classList.remove('show'), duracion);
}
