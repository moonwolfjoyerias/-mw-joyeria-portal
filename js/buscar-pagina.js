// MW JOYERÍA — buscar.html: link de búsqueda (?q=<texto>, hasta 80 caracteres).
// Con sesión de e/l → su catálogo con el buscador lleno y filtrado.
// Sin sesión → guarda el destino 30 min (ruta 'buscar') y manda a iniciar sesión;
// al entrar, js/auth-login.js la lleva ahí (rutaTrasLoginConDestino).

(function () {
  const ESPERA_SESION_MS = 6000;

  // Cuenta del equipo: auth-guard ya cerró la sesión y muestra el aviso de BRILLO; no se navega.
  const equipoFuera = () => typeof _sesionEquipoSacada !== 'undefined' && _sesionEquipoSacada;
  function ir(ruta) { if (!equipoFuera()) window.location.replace(ruta); }

  function decidir() {
    const q = (new URLSearchParams(window.location.search).get('q') || '').trim();
    if (!textoBusquedaValido(q)) { ir('catalogo-publico'); return; }
    const texto = document.getElementById('apartarTexto');
    if (texto) texto.textContent = `Buscando «${q}» en el catálogo…`;

    const conSesion = () => {
      const sesion = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
      return sesion && rutaBuscarPorRol(sesion.rol, q);
    };
    const aLogin = () => {
      if (texto) texto.textContent = 'Inicia sesión para ver las piezas 💜';
      guardarDestinoBusqueda(q);
      setTimeout(() => ir('login'), 900);
    };

    const ruta = conSesion();
    if (ruta) { ir(ruta); return; }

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
