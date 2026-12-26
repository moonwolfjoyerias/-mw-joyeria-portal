// MW JOYERÍA — apartar.html: link único de una pieza (?p=<productoId>) o
// de una pieza fuera del catálogo (?l=<token>, ver js/apartar-destino.js).
// Con sesión → catálogo de su rol con el modal de Apartar abierto.
// Sin sesión → guarda el destino 30 min y manda a iniciar sesión.

(function () {
  const ESPERA_SESION_MS = 6000;

  // Cuenta del equipo: auth-guard ya cerró la sesión y muestra el aviso de BRILLO; no se navega.
  const equipoFuera = () => typeof _sesionEquipoSacada !== 'undefined' && _sesionEquipoSacada;
  function ir(ruta) { if (!equipoFuera()) window.location.replace(ruta); }

  function decidir() {
    const params = new URLSearchParams(window.location.search);
    // ?l=<token>: pieza que no está en el catálogo, solo por link (linksPieza).
    const l = params.get('l') || '';
    const p = params.get('p') || '';
    const porLink = tokenLinkValido(l);
    if (!porLink && !idPiezaValido(p)) { ir('catalogo-publico'); return; }

    const conSesion = () => {
      const sesion = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
      return sesion && (porLink ? rutaLinkPorRol(sesion.rol, l) : rutaApartarPorRol(sesion.rol, p));
    };
    const aLogin = () => {
      const texto = document.getElementById('apartarTexto');
      if (texto) texto.textContent = 'Inicia sesión para apartar tu pieza 💜';
      if (porLink) guardarDestinoLink(l); else guardarDestinoTrasLogin(p);
      setTimeout(() => ir('login'), 900);
    };

    const ruta = conSesion();
    if (ruta) { ir(ruta); return; }

    // Con Firebase la sesión guardada se recupera de forma asíncrona (otra
    // pestaña o el navegador de WhatsApp no tienen sessionStorage): se
    // espera la primera respuesta y a que auth-guard arme la sesión.
    if (typeof authFirebase !== 'undefined' && authFirebase) {
      let resuelto = false;
      authFirebase.onAuthStateChanged(user => {
        if (resuelto) return;
        if (!user || user.isAnonymous) { resuelto = true; aLogin(); return; }
        const inicio = Date.now();
        const revisar = () => {
          const r = conSesion();
          if (r) { resuelto = true; ir(r); return; }
          if (Date.now() - inicio > ESPERA_SESION_MS) { resuelto = true; aLogin(); return; }
          setTimeout(revisar, 150);
        };
        revisar();
      });
      return;
    }
    aLogin();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', decidir);
  else decidir();
})();
