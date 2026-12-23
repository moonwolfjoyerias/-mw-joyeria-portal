// MW JOYERÍA — Datos de contacto obligatorios (Emprendedora / Líder)
//
// La primera vez que entra una e/l a la que le falta su correo o su
// WhatsApp, se le pide en una ventana que cubre todo el portal: no puede
// usar nada hasta guardarlos. Si su teléfono vino de la carga de Aronium
// (aroniumClienteIds), además debe confirmar que ese número es su WhatsApp.
// Se guarda en personas/{id}: correo, telefono, whatsappConfirmado.
// El correo es solo dato de contacto: sigue entrando con su usuario MW.
(function () {
  if (!/\/portal\/(emprendedora|lider)\//.test(window.location.pathname)) return;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CORREO_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  // 10 dígitos de México (quita +52, 52 o 1 al inicio).
  function normalizarWhatsapp(texto) {
    let d = String(texto || '').replace(/\D/g, '');
    if (d.length === 13 && d.startsWith('521')) d = d.slice(3);
    else if (d.length === 12 && d.startsWith('52')) d = d.slice(2);
    return d;
  }

  function faltaContacto(p) {
    if (!p) return false;
    const correo = String(p.correo || '').trim();
    const tel = normalizarWhatsapp(p.telefono);
    const importada = Array.isArray(p.aroniumClienteIds) && p.aroniumClienteIds.length > 0;
    return !CORREO_OK.test(correo) || tel.length !== 10 || (importada && p.whatsappConfirmado !== true);
  }

  function bloquear(personaId, p) {
    if (document.getElementById('contactoObligatorio')) return;
    document.body.classList.add('contacto-pendiente');
    const tel = normalizarWhatsapp(p.telefono);
    const correo = String(p.correo || '').trim();
    const nombre = String(p.nombre || '').split(' ')[0];
    const caja = document.createElement('div');
    caja.id = 'contactoObligatorio';
    caja.className = 'contacto-obligatorio';
    caja.setAttribute('role', 'dialog');
    caja.setAttribute('aria-modal', 'true');
    caja.setAttribute('aria-labelledby', 'contactoTitulo');
    caja.innerHTML = `
      <form class="contacto-caja" novalidate>
        <h2 id="contactoTitulo">${nombre ? `¡Hola, ${esc(nombre)}!` : '¡Hola!'} Completa tus datos</h2>
        <p>Para usar tu portal necesitamos tu correo y tu WhatsApp. Por ahí te avisamos de tus pedidos, apartados y comisiones.</p>
        <label>Correo electrónico
          <input type="email" id="contactoCorreo" autocomplete="email" inputmode="email" value="${esc(correo)}" required>
        </label>
        <label>Escribe tu correo otra vez
          <input type="email" id="contactoCorreo2" autocomplete="off" inputmode="email" value="${esc(correo)}" required>
        </label>
        <label>Tu número de WhatsApp (10 dígitos)
          <input type="tel" id="contactoWhatsapp" autocomplete="tel" inputmode="tel" value="${esc(tel)}" placeholder="444 123 4567" required>
        </label>
        ${tel ? '<p class="contacto-nota">Revisa que este sea tu WhatsApp; si no, corrígelo.</p>' : ''}
        <p class="contacto-error" id="contactoError" role="alert" hidden></p>
        <button type="submit" class="btn btn-primary" id="contactoGuardar">Guardar y entrar</button>
        <a class="contacto-salir danger" href="../../login">Cerrar sesión</a>
      </form>`;
    document.body.appendChild(caja);
    const form = caja.querySelector('form');
    caja.querySelector('.contacto-salir').addEventListener('click', () => { if (typeof cerrarSesion === 'function') cerrarSesion(); });
    const error = caja.querySelector('#contactoError');
    const mostrar = t => { error.textContent = t; error.hidden = !t; };
    setTimeout(() => caja.querySelector(correo ? '#contactoWhatsapp' : '#contactoCorreo').focus(), 50);
    // Que no se pueda escapar con el teclado hacia el portal de atrás.
    caja.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const f = [...caja.querySelectorAll('input, button, a')];
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const c1 = caja.querySelector('#contactoCorreo').value.trim().toLowerCase();
      const c2 = caja.querySelector('#contactoCorreo2').value.trim().toLowerCase();
      const w = normalizarWhatsapp(caja.querySelector('#contactoWhatsapp').value);
      if (!CORREO_OK.test(c1)) return mostrar('Escribe un correo válido, como nombre@gmail.com.');
      if (c1 !== c2) return mostrar('Los dos correos no son iguales. Revísalos.');
      if (w.length !== 10) return mostrar('Tu WhatsApp debe tener 10 dígitos (sin el +52).');
      mostrar('');
      const btn = caja.querySelector('#contactoGuardar');
      btn.disabled = true; btn.textContent = 'Guardando…';
      try {
        if (typeof telefonoDisponibleMW === 'function' && (await telefonoDisponibleMW(w, personaId)) === false) {
          btn.disabled = false; btn.textContent = 'Guardar y entrar';
          return mostrar(TELEFONO_REPETIDO_MW);
        }
        await dbFirestore.collection('personas').doc(personaId).update({
          correo: c1, telefono: w, whatsappConfirmado: true, contactoConfirmadoEn: new Date().toISOString()
        });
        caja.remove();
        document.body.classList.remove('contacto-pendiente');
        window.dispatchEvent(new CustomEvent('mw:contacto-guardado'));
      } catch (err) {
        btn.disabled = false; btn.textContent = 'Guardar y entrar';
        // Las reglas también rechazan un número que ya es de otra persona.
        mostrar(err && err.code === 'permission-denied' && typeof TELEFONO_REPETIDO_MW === 'string'
          ? TELEFONO_REPETIDO_MW : 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.');
      }
    });
  }

  async function revisar() {
    let sesion = null;
    for (let i = 0; i < 20 && !sesion; i++) {
      sesion = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
      if (!sesion) await new Promise(r => setTimeout(r, 250));
    }
    const personaId = sesion && sesion.tipo === 'persona' && sesion.personaId;
    if (!personaId || typeof dbFirestore === 'undefined' || !dbFirestore) return;
    // Mientras se revisa, el portal queda tapado (si los datos ya están, se destapa al instante).
    document.body.classList.add('contacto-revisando');
    try {
      const doc = await dbFirestore.collection('personas').doc(personaId).get();
      const p = doc.exists ? doc.data() : null;
      if (faltaContacto(p)) bloquear(personaId, p);
    } catch (e) { /* sin conexión: no se bloquea */ }
    document.body.classList.remove('contacto-revisando');
  }

  window.MWContacto = { faltaContacto, normalizarWhatsapp };
  // Se revisa cuando Firebase ya restauró la sesión (antes no se puede leer su perfil).
  let revisado = false;
  const unaVez = () => {
    if (revisado) return;
    revisado = true;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', revisar);
    else revisar();
  };
  if (typeof authFirebase !== 'undefined' && authFirebase) {
    authFirebase.onAuthStateChanged(user => { if (user && !user.isAnonymous) setTimeout(unaVez, 0); });
  } else unaVez();
})();
