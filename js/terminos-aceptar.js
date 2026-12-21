// MW JOYERÍA — Aceptar los Términos y Condiciones de Distribución (e/l).
//
// Se carga en el <head> de TODAS las páginas de portal/emprendedora/* y
// portal/lider/*, justo después de js/auth-guard.js y de
// js/terminos-texto.js. Al abrir cualquier página: si la sesión es de una
// emprendedora o líder y su persona (personas/{personaId}) no tiene
// terminosAceptados.version === TERMINOS_VERSION, la página queda tapada por
// un aviso que no se puede cerrar hasta aceptar. Staff, Encargado y Admin no
// lo ven (sus páginas no cargan este archivo, y aquí también se revisa el rol).
//
// Mientras se revisa, la página no se ve (mismo patrón que auth-guard.js:
// solo queda visible el "Cargando…"). Al aceptar se guarda:
//   personas/{personaId}.terminosAceptados = { version, aceptadoEn, uid, dispositivo }
//   terminosAceptaciones/{personaId}_{version} = { personaId, nombre, version, aceptadoEn, uid }
// (el segundo es el historial: una versión nueva crea otro documento).

const TERMINOS_ACEPTACIONES_COLECCION = 'terminosAceptaciones';
const TERMINOS_ESPERA_GUARDADO_MS = 15000;

// ¿Esta persona tiene que aceptar la versión vigente?
function terminosNecesitaAceptar(persona, version) {
  const t = persona && persona.terminosAceptados;
  return !(t && typeof t === 'object' && t.version === version);
}

// Lo que se guarda (sin la hora: la pone el servidor, o la fecha local en modo demo).
function terminosDatosAceptacion({ personaId, nombre, uid, dispositivo, version }) {
  return {
    persona: { version, uid: uid || '', dispositivo: String(dispositivo || '').slice(0, 200) },
    registro: { personaId: String(personaId), nombre: String(nombre || '').slice(0, 160), version, uid: uid || '' },
    idRegistro: `${personaId}_${version}`
  };
}

(function () {
  if (typeof document === 'undefined' || typeof window === 'undefined') return; // pruebas en node
  const carpeta = (window.location.pathname.match(/\/portal\/([a-z]+)\//) || [])[1];
  if (carpeta !== 'emprendedora' && carpeta !== 'lider') return;
  // Cuenta del equipo: auth-guard ya cerró la sesión y muestra el aviso de BRILLO.
  if (typeof _sesionEquipoSacada !== 'undefined' && _sesionEquipoSacada) return;
  if (typeof TERMINOS_VERSION === 'undefined' || typeof TERMINOS_HTML === 'undefined') {
    console.warn('Términos: falta js/terminos-texto.js en esta página.');
    return;
  }

  const raiz = document.documentElement;
  const estilo = document.createElement('style');
  estilo.id = 'mwTerminosEstilo';
  estilo.textContent = `
    html.mw-terminos-revisando body > *:not(#mwTerminos):not(#mwTerminosCargando):not(#mwAvisoEquipoBrillo) { visibility: hidden !important; }
    html.mw-terminos-bloqueado, html.mw-terminos-bloqueado body { overflow: hidden !important; overscroll-behavior: none; }
    #mwTerminosCargando { visibility: visible; position: fixed; inset: 0; z-index: 2147483000; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; background: #F8F4EF; color: #5E1A8A; font: 600 15px Poppins, system-ui, sans-serif; }
    #mwTerminosCargando span:first-child { width: 34px; height: 34px; border-radius: 50%; border: 3px solid #e4d6f7; border-top-color: #5E1A8A; animation: mwTerGira .8s linear infinite; }
    @keyframes mwTerGira { to { transform: rotate(360deg); } }
    #mwTerminos { visibility: visible; position: fixed; inset: 0; z-index: 2147483000; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(32, 12, 46, .78); font-family: Poppins, system-ui, sans-serif; color: #2A2230; }
    #mwTerminos * { box-sizing: border-box; }
    .mw-ter-caja { background: #fff; border-radius: 22px; box-shadow: 0 24px 60px rgba(0,0,0,.35); width: min(440px, 100%); padding: 32px 26px 28px; text-align: center; transition: width 220ms cubic-bezier(.23,1,.32,1); }
    .mw-ter-icono { width: 64px; height: 64px; border-radius: 50%; background: #F1EBFA; color: #5E1A8A; display: grid; place-items: center; margin: 0 auto 16px; }
    .mw-ter-icono svg { width: 30px; height: 30px; }
    .mw-ter-linea { width: 44px; height: 2px; background: #CB924F; border: 0; margin: 0 auto 16px; }
    .mw-ter-caja h2 { font-family: Cinzel, Georgia, serif; color: #5E1A8A; font-size: 1.35rem; line-height: 1.25; margin: 0 0 12px; text-wrap: balance; }
    .mw-ter-caja p { margin: 0 0 22px; line-height: 1.6; font-size: .98rem; color: #3d2a4d; }
    .mw-ter-btn { display: inline-flex; align-items: center; justify-content: center; width: 100%; min-height: 48px; border-radius: 999px; border: 0; background: #5E1A8A; color: #fff; font: 600 1rem Poppins, system-ui, sans-serif; cursor: pointer; padding: 0 22px; transition: transform 160ms cubic-bezier(.23,1,.32,1), background 160ms ease; }
    .mw-ter-btn:active:not(:disabled) { transform: scale(.97); }
    .mw-ter-btn:disabled { background: #c9bfd3; cursor: not-allowed; }
    .mw-ter-btn:focus-visible, .mw-ter-check input:focus-visible { outline: 3px solid #C5ABF6; outline-offset: 3px; }
    .mw-ter-caja.leyendo { width: min(860px, 100%); height: min(100%, 100dvh - 32px); padding: 0; text-align: left; display: flex; flex-direction: column; overflow: hidden; }
    .mw-ter-cabeza { padding: 22px 26px 14px; border-bottom: 1px solid #ece4f4; flex-shrink: 0; }
    .mw-ter-cabeza h2 { margin: 0; font-size: 1.25rem; }
    .mw-ter-cabeza small { display: block; margin-top: 4px; color: #6B6270; font-size: .8rem; }
    .mw-ter-texto { flex: 1; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; padding: 20px 26px 28px; }
    .mw-ter-texto p, .mw-ter-texto li { font-size: .95rem; line-height: 1.7; color: #2A2230; margin: 0 0 12px; text-align: left; }
    .mw-ter-texto .terminos-doc-titulo { font-family: Cinzel, Georgia, serif; color: #5E1A8A; font-size: 1.15rem; margin: 0 0 4px; text-align: center; }
    .mw-ter-texto .terminos-doc-nivel { text-align: center; color: #9A6A2E; letter-spacing: .12em; margin-bottom: 18px; }
    .mw-ter-texto .terminos-punto { font-size: 1rem; color: #5E1A8A; margin: 22px 0 8px; font-weight: 600; }
    .mw-ter-texto .terminos-incisos { list-style: none; padding: 0 0 0 14px; margin: 0 0 12px; border-left: 2px solid #C5ABF6; }
    .mw-ter-texto .terminos-incisos li { margin-bottom: 6px; }
    .mw-ter-texto .terminos-declaracion { margin-top: 22px; padding: 14px 16px; background: #F8F4EF; border-radius: 12px; }
    .mw-ter-texto .terminos-firma { text-align: center; color: #5E1A8A; margin-top: 18px; }
    .mw-ter-aceptar { margin-top: 26px; padding-top: 22px; border-top: 1px solid #ece4f4; }
    .mw-ter-check { display: flex; align-items: flex-start; gap: 12px; min-height: 44px; cursor: pointer; font-size: 1rem; font-weight: 500; color: #2A2230; margin-bottom: 16px; }
    .mw-ter-check input { width: 24px; height: 24px; margin: 1px 0 0; flex-shrink: 0; accent-color: #5E1A8A; }
    .mw-ter-error { color: #a3272f; background: #fbe7e9; border-radius: 10px; padding: 10px 12px; font-size: .9rem; margin: 12px 0 0 !important; }
    .mw-ter-dudas { font-size: .82rem !important; color: #6B6270 !important; text-align: center !important; margin: 14px 0 0 !important; }
    .mw-ter-dudas a { color: #5E1A8A; font-weight: 600; }
    @media (max-width: 640px) {
      #mwTerminos.paso-texto { padding: 0; }
      .mw-ter-caja.leyendo { width: 100%; height: 100%; border-radius: 0; }
      .mw-ter-cabeza { padding: max(16px, env(safe-area-inset-top, 0px)) 18px 12px; }
      .mw-ter-texto { padding: 16px 18px max(24px, env(safe-area-inset-bottom, 0px)); }
    }
    @media (prefers-reduced-motion: reduce) { .mw-ter-caja, .mw-ter-btn { transition: none; } #mwTerminosCargando span:first-child { animation: none; } }
  `;
  (document.head || raiz).appendChild(estilo);
  raiz.classList.add('mw-terminos-revisando');

  const cuandoHayBody = (f) => (document.body ? f() : document.addEventListener('DOMContentLoaded', f, { once: true }));
  cuandoHayBody(() => {
    if (!raiz.classList.contains('mw-terminos-revisando') || document.getElementById('mwTerminosCargando')) return;
    const c = document.createElement('div');
    c.id = 'mwTerminosCargando';
    c.setAttribute('role', 'status');
    c.innerHTML = '<span></span><span>Cargando…</span>';
    document.body.appendChild(c);
  });

  function liberar() {
    raiz.classList.remove('mw-terminos-revisando', 'mw-terminos-bloqueado');
    document.getElementById('mwTerminosCargando')?.remove();
    document.getElementById('mwTerminos')?.remove();
    document.querySelectorAll('[data-mw-terminos-inert]').forEach(el => { el.removeAttribute('inert'); el.removeAttribute('data-mw-terminos-inert'); });
    document.removeEventListener('keydown', alTeclear, true);
  }

  const esperar = (ms) => new Promise(r => setTimeout(r, ms));
  async function esperarSesion() {
    for (let i = 0; i < 80; i++) { // hasta ~20 s (Firebase restaura la sesión de forma asíncrona)
      const s = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
      if (s) return s;
      await esperar(250);
    }
    return null;
  }
  function esperarUsuarioFirebase() {
    if (typeof authFirebase === 'undefined' || !authFirebase) return Promise.resolve(null);
    if (authFirebase.currentUser) return Promise.resolve(authFirebase.currentUser);
    return new Promise(resolve => {
      const corte = authFirebase.onAuthStateChanged(u => { if (u) { corte(); resolve(u); } });
      setTimeout(() => resolve(authFirebase.currentUser || null), 15000);
    });
  }
  function personasDemo() {
    try { return JSON.parse(localStorage.getItem('mw_admin_personas_demo')) || []; } catch (e) { return []; }
  }
  async function leerPersona(personaId) {
    if (typeof dbFirestore !== 'undefined' && dbFirestore) {
      const d = await dbFirestore.collection('personas').doc(String(personaId)).get();
      return d.exists ? { ...d.data(), id: d.id } : null;
    }
    const lista = typeof obtenerPersonas === 'function' ? obtenerPersonas() : personasDemo();
    return lista.find(p => String(p.id) === String(personaId)) || null;
  }

  async function guardar(personaId, nombre) {
    const usuario = typeof authFirebase !== 'undefined' && authFirebase ? authFirebase.currentUser : null;
    const datos = terminosDatosAceptacion({ personaId, nombre, uid: usuario ? usuario.uid : '', dispositivo: navigator.userAgent, version: TERMINOS_VERSION });
    if (typeof dbFirestore !== 'undefined' && dbFirestore) {
      const hora = firebase.firestore.FieldValue.serverTimestamp();
      const lote = dbFirestore.batch();
      const ref = dbFirestore.collection('personas').doc(String(personaId));
      lote.update(ref, { terminosAceptados: { ...datos.persona, aceptadoEn: hora } });
      lote.set(dbFirestore.collection(TERMINOS_ACEPTACIONES_COLECCION).doc(datos.idRegistro), { ...datos.registro, aceptadoEn: hora });
      await Promise.race([
        lote.commit(),
        esperar(TERMINOS_ESPERA_GUARDADO_MS).then(() => { throw new Error('tiempo agotado'); })
      ]);
      await refrescarPersonaEnPagina(ref, personaId);
      return;
    }
    // Modo demo (sin Firebase): solo en este navegador.
    const ahora = new Date().toISOString();
    const lista = typeof obtenerPersonas === 'function' ? obtenerPersonas() : personasDemo();
    const p = lista.find(x => String(x.id) === String(personaId));
    if (p) p.terminosAceptados = { ...datos.persona, aceptadoEn: ahora };
    if (typeof guardarPersonas === 'function') guardarPersonas(lista);
    else localStorage.setItem('mw_admin_personas_demo', JSON.stringify(lista));
    try {
      const hist = JSON.parse(localStorage.getItem('mw_terminos_aceptaciones_demo') || '{}');
      if (!hist[datos.idRegistro]) hist[datos.idRegistro] = { ...datos.registro, aceptadoEn: ahora };
      localStorage.setItem('mw_terminos_aceptaciones_demo', JSON.stringify(hist));
    } catch (e) { /* sin historial local */ }
  }

  // La página guarda a la persona completa (sin mezclar campos): se deja su
  // copia en memoria al día para que un guardado posterior no borre la aceptación.
  async function refrescarPersonaEnPagina(ref, personaId) {
    try {
      if (typeof PERSONAS_CACHE === 'undefined' || !Array.isArray(PERSONAS_CACHE)) return;
      const d = await ref.get();
      if (!d.exists) return;
      const i = PERSONAS_CACHE.findIndex(p => String(p.id) === String(personaId));
      const financiero = i >= 0 && typeof separarCamposFinancieroPersona === 'function' ? separarCamposFinancieroPersona(PERSONAS_CACHE[i]).financiero : {};
      const persona = { ...d.data(), id: d.id, ...financiero };
      if (i >= 0) PERSONAS_CACHE[i] = persona; else PERSONAS_CACHE.push(persona);
      if (typeof _personasEnServidor !== 'undefined' && typeof _textoPublicoPersona === 'function') _personasEnServidor.set(String(personaId), _textoPublicoPersona(persona));
    } catch (e) { /* se queda como estaba */ }
  }

  // ---------- aviso ----------
  function alTeclear(e) {
    const modal = document.getElementById('mwTerminos');
    if (!modal) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return; }
    if (e.key !== 'Tab') return;
    const f = [...modal.querySelectorAll('button:not([disabled]), input, a[href]')].filter(el => el.offsetParent !== null);
    if (!f.length) return;
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && (i === f.length - 1 || i === -1)) { e.preventDefault(); f[0].focus(); }
  }

  function bloquear(personaId, nombre) {
    raiz.classList.remove('mw-terminos-revisando');
    raiz.classList.add('mw-terminos-bloqueado');
    document.getElementById('mwTerminosCargando')?.remove();
    // Lo de atrás no se puede usar (ni con teclado ni con lector de pantalla).
    [...document.body.children].forEach(el => {
      if (el.id === 'mwTerminos' || el.tagName === 'SCRIPT' || el.hasAttribute('inert')) return;
      el.setAttribute('inert', ''); el.setAttribute('data-mw-terminos-inert', '');
    });
    const modal = document.createElement('div');
    modal.id = 'mwTerminos';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'mwTerminosTitulo');
    modal.innerHTML = `
      <div class="mw-ter-caja">
        <div class="mw-ter-icono" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M10 13h6M10 17h4"/></svg></div>
        <hr class="mw-ter-linea">
        <h2 id="mwTerminosTitulo">Lee y firma nuestros términos y condiciones</h2>
        <p>Antes de continuar, lee los Términos y Condiciones de Distribución de MW Joyería. Al final podrás aceptarlos.</p>
        <button type="button" class="mw-ter-btn" id="mwTerminosLeer">Leer términos y condiciones</button>
      </div>`;
    // Ni clic afuera ni Esc cierran el aviso.
    modal.addEventListener('click', e => { if (e.target === modal) e.stopPropagation(); });
    document.body.appendChild(modal);
    document.addEventListener('keydown', alTeclear, true);
    modal.querySelector('#mwTerminosLeer').addEventListener('click', () => mostrarTexto(modal, personaId, nombre));
    setTimeout(() => modal.querySelector('#mwTerminosLeer')?.focus(), 50);
  }

  function mostrarTexto(modal, personaId, nombre) {
    modal.classList.add('paso-texto');
    const caja = modal.querySelector('.mw-ter-caja');
    caja.classList.add('leyendo');
    caja.innerHTML = `
      <div class="mw-ter-cabeza">
        <h2 id="mwTerminosTitulo">${TERMINOS_TITULO}</h2>
        <small>Versión ${TERMINOS_VERSION} · Desliza hasta abajo para aceptar</small>
      </div>
      <div class="mw-ter-texto" id="mwTerminosTexto" tabindex="0">
        ${TERMINOS_HTML}
        <div class="mw-ter-aceptar">
          <label class="mw-ter-check"><input type="checkbox" id="mwTerminosCasilla"> <span>He leído y acepto los términos y condiciones</span></label>
          <button type="button" class="mw-ter-btn" id="mwTerminosAceptar" disabled>Aceptar</button>
          <p class="mw-ter-error" id="mwTerminosError" role="alert" hidden></p>
          <p class="mw-ter-dudas">Si tienes dudas, escríbenos por WhatsApp al <a href="https://wa.me/524448100805" target="_blank" rel="noopener">444 810 0805</a></p>
        </div>
      </div>`;
    const casilla = caja.querySelector('#mwTerminosCasilla');
    const boton = caja.querySelector('#mwTerminosAceptar');
    const error = caja.querySelector('#mwTerminosError');
    casilla.addEventListener('change', () => { boton.disabled = !casilla.checked; });
    boton.addEventListener('click', async () => {
      if (!casilla.checked) return;
      boton.disabled = true; casilla.disabled = true;
      boton.textContent = 'Guardando…';
      error.hidden = true;
      try {
        await guardar(personaId, nombre);
        liberar();
      } catch (e) {
        console.error('Términos: no se pudo guardar la aceptación', e);
        error.textContent = 'No se pudo guardar tu aceptación. Revisa tu conexión e inténtalo de nuevo.';
        error.hidden = false;
        boton.textContent = 'Aceptar';
        casilla.disabled = false;
        boton.disabled = !casilla.checked;
      }
    });
    setTimeout(() => caja.querySelector('#mwTerminosTexto')?.focus(), 50);
  }

  async function revisar() {
    const sesion = await esperarSesion();
    // Solo emprendedoras y líderes (Staff/Encargado/Admin nunca lo ven).
    if (!sesion || sesion.tipo !== 'persona' || (sesion.rol !== 'emprendedora' && sesion.rol !== 'lider')) { liberar(); return; }
    if (!sesion.personaId) {
      console.warn('Términos: la sesión no tiene personaId; no se pide aceptar los términos.', sesion);
      liberar();
      return;
    }
    await esperarUsuarioFirebase();
    let persona = null;
    try { persona = await leerPersona(sesion.personaId); } catch (e) { console.warn('Términos: no se pudo leer la persona', e); }
    if (persona && !terminosNecesitaAceptar(persona, TERMINOS_VERSION)) { liberar(); return; }
    const nombre = persona ? [persona.nombre, persona.apellidos].filter(Boolean).join(' ') : (sesion.nombre || '');
    cuandoHayBody(() => bloquear(sesion.personaId, nombre));
  }

  window.MWTerminos = { necesitaAceptar: terminosNecesitaAceptar, version: TERMINOS_VERSION };
  revisar().catch(e => { console.error('Términos:', e); liberar(); });
})();
