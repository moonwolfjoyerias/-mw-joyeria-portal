// MW JOYERÍA — Mi cuenta (emprendedora / líder): casilla para recibir o no
// por WhatsApp los avisos de piezas nuevas que manda BRILLO (Cloud
// Function enviarPiezasNuevas). Guarda personas/{id}.avisosPiezasNuevas:
// false al desmarcar y true al volver a marcar; sin el campo cuenta como
// true. firestore.rules ya deja que la propia persona escriba ese campo.

(function () {
  const ID = 'avisosPiezasNuevasCasilla';

  function quiereAvisos(persona) {
    return !persona || persona.avisosPiezasNuevas !== false;
  }

  async function esperarSesion() {
    for (let i = 0; i < 24; i++) {
      const s = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
      if (s) return s;
      await new Promise(r => setTimeout(r, 250));
    }
    return null;
  }

  async function leer(personaId) {
    if (typeof dbFirestore !== 'undefined' && dbFirestore) {
      try {
        const d = await dbFirestore.collection('personas').doc(personaId).get();
        return d.exists ? d.data() : null;
      } catch (e) { /* sin conexión: se usa lo que ya está en memoria */ }
    }
    return typeof obtenerPersonas === 'function' ? (obtenerPersonas().find(p => p.id === personaId) || null) : null;
  }

  async function guardar(personaId, valor) {
    if (typeof dbFirestore !== 'undefined' && dbFirestore) {
      await dbFirestore.collection('personas').doc(personaId).update({ avisosPiezasNuevas: valor });
      return;
    }
    // Modo demo / vista previa: solo en este dispositivo.
    if (typeof obtenerPersonas === 'function' && typeof guardarPersonas === 'function') {
      const personas = obtenerPersonas();
      const p = personas.find(x => x.id === personaId);
      if (p) { p.avisosPiezasNuevas = valor; guardarPersonas(personas); }
    }
  }

  function pintar(tarjeta, marcado) {
    const caja = document.createElement('div');
    caja.className = 'profile-field avisos-piezas-campo';
    caja.innerHTML = `
      <label class="avisos-piezas" for="${ID}">
        <input type="checkbox" id="${ID}" ${marcado ? 'checked' : ''}>
        <span>Quiero recibir por WhatsApp los avisos de piezas nuevas</span>
      </label>
      <p class="avisos-piezas-estado" id="${ID}Estado" role="status" aria-live="polite"></p>`;
    tarjeta.appendChild(caja);
    return caja;
  }

  async function iniciar() {
    const tarjeta = document.querySelector('.profile-card');
    if (!tarjeta || document.getElementById(ID)) return;
    const sesion = await esperarSesion();
    const personaId = sesion && sesion.tipo === 'persona' && sesion.personaId;
    if (!personaId) return;
    const persona = await leer(personaId);
    const caja = pintar(tarjeta, quiereAvisos(persona));
    const casilla = caja.querySelector('input');
    const estado = caja.querySelector('.avisos-piezas-estado');
    casilla.addEventListener('change', async () => {
      const valor = casilla.checked;
      casilla.disabled = true;
      estado.textContent = 'Guardando…';
      try {
        await guardar(personaId, valor);
        estado.textContent = valor ? 'Listo: te avisaremos de las piezas nuevas 💜' : 'Listo: ya no te mandaremos avisos de piezas nuevas.';
      } catch (e) {
        casilla.checked = !valor;
        estado.textContent = 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.';
      }
      casilla.disabled = false;
    });
  }

  window.MWAvisosPiezas = { quiereAvisos };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
