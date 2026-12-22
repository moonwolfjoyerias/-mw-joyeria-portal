// MW JOYERÍA — Mi lista de deseos (Emprendedora/Líder)
//
// Antes esto era un prototipo aislado: SOLICITUDES_EJEMPLO se
// reiniciaba en cada carga de página y "Enviar solicitud" nunca
// guardaba nada real — ni siquiera en localStorage de este navegador.
// Ahora usa el mismo modelo real que ya administra Staff/Encargado/
// Admin (js/lista-deseos-modelo.js + js/lista-deseos-firestore-sync.js):
// "Enviar solicitud" crea una solicitud real con destinatario
// "emprendedora" y tu propio personaId — visible de inmediato en la
// pantalla de Lista de deseos de Staff/Encargado/Admin, en cualquier
// dispositivo.
//
// Foto de lo que busca (opcional, por pieza): se reduce en el celular a
// 400 px y menos de 40 KB y va APARTE en listaDeseosFotos (js/deseos-fotos.js);
// la pieza solo guarda fotoId. Mientras escribe, "¿Es alguna de estas? Ya la
// tenemos" sugiere hasta 6 piezas del catálogo público (por palabras).

document.addEventListener('DOMContentLoaded', async () => {
  if (typeof listaDeseosRepoListo !== 'undefined') await listaDeseosRepoListo;

  renderSolicitudes();
  initFormulario();
  cargarMisFotos();

  document.addEventListener('click', (e) => {
    document.querySelectorAll('.sc-menu.open').forEach(menu => {
      if (!menu.contains(e.target) && e.target.getAttribute('data-menu-btn') === null) {
        menu.classList.remove('open');
      }
    });
  });
});

function esLiderPortalDeseos() {
  return window.location.pathname.includes('/portal/lider/');
}

function miIdentidadDeseos() {
  return {
    id: typeof obtenerIdPersonaActualPortal === 'function' ? obtenerIdPersonaActualPortal() : null,
    nombre: typeof obtenerNombrePersonaActualPortal === 'function' ? obtenerNombrePersonaActualPortal() : null,
    rol: esLiderPortalDeseos() ? 'lider' : 'emprendedora'
  };
}

function obtenerSolicitudesPropias() {
  const { id } = miIdentidadDeseos();
  return (typeof obtenerListaDeseos === 'function' ? obtenerListaDeseos() : [])
    .filter(s => s.personaId === id)
    .sort((a, b) => (b.fechaCreacion || '').localeCompare(a.fechaCreacion || ''));
}

// Fotos de sus deseos (id → src) y la foto que está por enviar.
let misFotosDeseos = new Map();
let fotoPorEnviar = null;

async function cargarMisFotos() {
  const { id } = miIdentidadDeseos();
  try {
    misFotosDeseos = typeof leerMisFotosDeseos === 'function' ? await leerMisFotosDeseos(id) : new Map();
  } catch (e) {
    misFotosDeseos = new Map();
  }
  renderSolicitudes();
}

function rutaApartarDeseo(productoId) {
  const base = typeof PORTAL_LINKS !== 'undefined' ? PORTAL_LINKS.catalogo : '../catalogo.html';
  return `${base}?apartar=${encodeURIComponent(productoId)}`;
}

// "¿Es alguna de estas? Ya la tenemos": piezas del catálogo público que coinciden por palabras.
let turnoSugerencias = 0;
async function mostrarSugerencias(texto) {
  const caja = document.getElementById('deseoSugerencias');
  if (!caja || typeof coincidenciasCatalogoDeseo !== 'function') return;
  const turno = ++turnoSugerencias;
  if (palabrasDeseo(texto).length === 0) { caja.hidden = true; caja.innerHTML = ''; return; }
  const catalogo = await catalogoPublicoParaDeseos();
  if (turno !== turnoSugerencias) return;
  const piezas = coincidenciasCatalogoDeseo(texto, catalogo);
  if (!piezas.length) { caja.hidden = true; caja.innerHTML = ''; return; }
  caja.hidden = false;
  caja.innerHTML = `
    <p class="ds-titulo">¿Es alguna de estas? Ya la tenemos</p>
    <div class="ds-lista">
      ${piezas.map(p => `
        <a class="ds-pieza" href="${rutaApartarDeseo(p.id)}">
          <span class="ds-foto" data-mini="${escapeHTMLDeseos(p.id)}"></span>
          <span class="ds-nombre">${escapeHTMLDeseos(p.nombre || 'Pieza')}</span>
          <span class="ds-cat">${escapeHTMLDeseos([p.categoria, p.colorOro].filter(Boolean).join(' · '))}</span>
        </a>`).join('')}
    </div>`;
  caja.querySelectorAll('[data-mini]').forEach(async el => {
    const src = typeof miniaturaPiezaDeseo === 'function' ? await miniaturaPiezaDeseo(el.getAttribute('data-mini')) : '';
    if (src && /^(data:image\/|https:\/\/)/.test(src)) el.innerHTML = `<img src="${src}" alt="" loading="lazy">`;
  });
}

function initFormulario() {
  const textarea = document.getElementById('deseoDescripcion');
  const counter = document.getElementById('charCounter');
  const form = document.getElementById('deseoForm');
  const fileInput = document.getElementById('deseoFoto');
  const dzText = document.getElementById('dzText');
  const dzSub = document.getElementById('dzSub');
  const vista = document.getElementById('deseoFotoVista');
  const zona = document.getElementById('deseoFotoZona');
  const quitar = document.getElementById('deseoFotoQuitar');

  const ponerFoto = (src) => {
    fotoPorEnviar = src;
    if (vista) { vista.hidden = !src; if (src) vista.src = src; else vista.removeAttribute('src'); }
    if (zona) zona.classList.toggle('con-foto', !!src);
    if (dzText) dzText.textContent = src ? 'Cambiar foto' : 'Agregar foto de lo que buscas';
    if (dzSub) dzSub.textContent = src ? 'Lista para enviar' : 'Con la cámara o de tu galería';
    if (quitar) quitar.hidden = !src;
  };

  let espera = null;
  if (textarea && counter) {
    textarea.addEventListener('input', () => {
      counter.textContent = `${textarea.value.length}/500`;
      clearTimeout(espera);
      espera = setTimeout(() => mostrarSugerencias(textarea.value), 300);
    });
  }

  if (fileInput) {
    fileInput.addEventListener('change', async () => {
      const archivo = fileInput.files && fileInput.files[0];
      if (!archivo) return;
      if (dzText) dzText.textContent = 'Preparando foto…';
      const src = typeof reducirFotoDeseo === 'function' ? await reducirFotoDeseo(archivo) : null;
      fileInput.value = '';
      if (!src) { ponerFoto(fotoPorEnviar); mostrarToast('No se pudo leer esa foto. Prueba con otra.'); return; }
      ponerFoto(src);
    });
  }
  if (quitar) quitar.addEventListener('click', () => ponerFoto(null));

  // Desde el catálogo sin resultados ("Agrégalo a tu lista de deseos"): ?deseo=<texto> ya escrito.
  const deseoDesdeUrl = (new URLSearchParams(window.location.search).get('deseo') || '').trim().slice(0, 500);
  if (deseoDesdeUrl && textarea) {
    textarea.value = deseoDesdeUrl;
    if (counter) counter.textContent = `${textarea.value.length}/500`;
    mostrarSugerencias(textarea.value);
    textarea.focus();
  }

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const desc = textarea.value.trim();
      if (!desc) {
        textarea.style.borderColor = '#B3312C';
        textarea.focus();
        return;
      }
      textarea.style.borderColor = '';

      const { id, nombre, rol } = miIdentidadDeseos();
      const foto = fotoPorEnviar;
      const resultado = typeof crearSolicitudListaDeseos === 'function'
        ? crearSolicitudListaDeseos({
          destinatario: 'emprendedora',
          personaId: id,
          piezas: [{ producto: desc, cantidad: 1, conFoto: !!foto }],
          creadoPorId: id,
          creadoPorNombre: nombre,
          creadoPorRol: rol
        })
        : { ok: false, error: 'No se pudo conectar con Lista de deseos.' };

      if (!resultado.ok) {
        mostrarToast(resultado.error || 'No se pudo enviar tu solicitud.');
        return;
      }

      let aviso = 'Tu solicitud fue enviada — nuestro equipo la revisará pronto';
      const pieza = resultado.solicitud.piezas[0];
      if (foto && pieza && pieza.fotoId) {
        try {
          await guardarFotoDeseo({ personaId: id, deseoId: resultado.solicitud.id, piezaId: pieza.id, src: foto });
          misFotosDeseos.set(pieza.fotoId, foto);
        } catch (err) {
          // Sin foto guardada, la pieza no debe apuntar a una foto que no existe.
          if (typeof quitarFotoPiezaListaDeseos === 'function') quitarFotoPiezaListaDeseos(resultado.solicitud.id, pieza.id);
          aviso = 'Tu solicitud fue enviada, pero la foto no se pudo guardar.';
        }
      }

      form.reset();
      ponerFoto(null);
      if (counter) counter.textContent = '0/500';
      mostrarSugerencias('');
      renderSolicitudes();
      mostrarToast(aviso);
    });
  }
}

async function quitarFotoDeMiDeseo(deseoId, piezaId) {
  if (typeof quitarFotoPiezaListaDeseos !== 'function') return;
  const r = quitarFotoPiezaListaDeseos(deseoId, piezaId);
  if (!r.ok) { mostrarToast(r.error); return; }
  try {
    await borrarFotoDeseo(r.fotoId);
  } catch (e) {
    // La pieza ya no apunta a la foto; si no se pudo borrar, el equipo la puede quitar.
  }
  misFotosDeseos.delete(r.fotoId);
  renderSolicitudes();
  mostrarToast('Foto quitada');
}

function renderSolicitudes() {
  const grid = document.getElementById('solicitudesGrid');
  if (!grid) return;

  const solicitudes = obtenerSolicitudesPropias();

  if (solicitudes.length === 0) {
    grid.innerHTML = '<p style="color:var(--mw-text-muted); grid-column:1/-1;">Aún no has enviado ninguna solicitud.</p>';
    return;
  }

  grid.innerHTML = solicitudes.map((s) => {
    const cfg = ESTADOS_DESEOS[s.estado] || { label: s.estado, mensaje: '' };
    const badgeClase = (typeof BADGE_ESTADOS_LISTA_DESEOS !== 'undefined' && BADGE_ESTADOS_LISTA_DESEOS[s.estado]) || 'badge-pendiente';
    const pieza = s.piezas && s.piezas[0];
    const descripcion = pieza ? pieza.producto : '';
    const titulo = descripcion.length > 40 ? descripcion.slice(0, 40) + '…' : descripcion;
    const fotoSrc = pieza && pieza.fotoId ? misFotosDeseos.get(pieza.fotoId) : (s.fotoReferencia || null);
    const fotoSegura = fotoSrc && /^data:image\/(jpeg|png|webp)/.test(fotoSrc) ? fotoSrc : null;
    return `
      <div class="ld-solicitud-card" data-id="${s.id}">
        <div class="sc-top">
          <span class="badge ${badgeClase}">${cfg.label}</span>
          ${s.estado === 'pendiente' ? `
          <button class="sc-menu-btn" data-menu-btn="${s.id}" aria-label="Más opciones">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><circle cx="12" cy="6" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="18" r="1.6"/></svg>
          </button>
          <div class="sc-menu" id="menu-${s.id}">
            <button data-cancelar="${s.id}">Cancelar solicitud</button>
          </div>
          ` : ''}
        </div>
        ${fotoSegura ? `
        <div class="sc-foto-deseo">
          <img src="${fotoSegura}" alt="Tu foto de lo que buscas" loading="lazy">
          ${s.estado === 'pendiente' && pieza && pieza.fotoId ? `<button type="button" class="deseo-foto-quitar" data-quitar-foto="${s.id}" data-pieza="${pieza.id}">Quitar foto</button>` : ''}
        </div>` : ''}
        <div class="sc-body">
          <h4>${escapeHTMLDeseos(titulo)}</h4>
          <p class="sc-desc">${escapeHTMLDeseos(descripcion)}</p>
          <div class="sc-fecha">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>
            ${formatearFechaDeseos(s.fechaCreacion)}
          </div>
          <div class="sc-status-line">
            <span>${escapeHTMLDeseos(cfg.mensaje)}</span>
            ${cfg.cta ? `<a class="mini-btn" href="${typeof PORTAL_LINKS !== 'undefined' ? PORTAL_LINKS.catalogo : '../catalogo.html'}">Ver en catálogo</a>` : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');

  grid.querySelectorAll('[data-menu-btn]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-menu-btn');
      document.querySelectorAll('.sc-menu.open').forEach(m => { if (m.id !== `menu-${id}`) m.classList.remove('open'); });
      document.getElementById(`menu-${id}`).classList.toggle('open');
    });
  });
  grid.querySelectorAll('[data-quitar-foto]').forEach(btn => {
    btn.addEventListener('click', () => quitarFotoDeMiDeseo(btn.getAttribute('data-quitar-foto'), btn.getAttribute('data-pieza')));
  });
  grid.querySelectorAll('[data-cancelar]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-cancelar');
      const { id: miId, nombre, rol } = miIdentidadDeseos();
      actualizarEstadoListaDeseos(id, 'cancelada', { usuarioId: miId, usuarioNombre: nombre, usuarioRol: rol });
      renderSolicitudes();
      mostrarToast('Solicitud cancelada');
    });
  });
}

function formatearFechaDeseos(iso) {
  if (!iso) return '';
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return '';
  const fechaTexto = fecha.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
  const horaTexto = fecha.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
  return `${fechaTexto} · ${horaTexto}`;
}

function escapeHTMLDeseos(texto) {
  return escapeHTML(texto);
}

// En vivo: si Staff cambia el estado de una solicitud (en la página o en
// BRILLO MW), esta vista se actualiza sola, sin recargar.
window.addEventListener('mw:lista-deseos-actualizada', () => {
  if (typeof renderSolicitudes === 'function') renderSolicitudes();
});
