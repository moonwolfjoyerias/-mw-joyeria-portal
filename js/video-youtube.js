// MW JOYERÍA — Videos de YouTube sin cargar el reproductor al abrir la página.
//
// En el HTML va solo la miniatura con un botón de play (un <a> a YouTube, que
// también funciona sin JavaScript):
//
//   <div class="yt-video yt-vertical" data-youtube="ID" data-titulo="Título del video">
//     <a class="yt-portada" href="https://youtu.be/ID" target="_blank" rel="noopener" aria-label="Ver el video: …">
//       <img src="https://i.ytimg.com/vi/ID/hqdefault.jpg" loading="lazy" alt="…" width="480" height="360">
//       <span class="yt-play" aria-hidden="true"></span>
//     </a>
//   </div>
//
// Al tocarla se cambia por el iframe de youtube-nocookie.com (autoplay, sin
// videos relacionados de otros canales). yt-vertical = 9:16; sin ella, 16:9.
(function () {
  const ID_VALIDO = /^[A-Za-z0-9_-]{6,20}$/;

  function reproducir(caja) {
    const id = caja.dataset.youtube || '';
    if (!ID_VALIDO.test(id) || caja.querySelector('iframe')) return false;
    const iframe = document.createElement('iframe');
    iframe.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`;
    iframe.title = caja.dataset.titulo ? `Video: ${caja.dataset.titulo}` : 'Video de MW Joyería';
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture';
    iframe.allowFullscreen = true;
    iframe.setAttribute('allowfullscreen', '');
    iframe.loading = 'eager';
    caja.replaceChildren(iframe);
    caja.classList.add('yt-reproduciendo');
    iframe.focus();
    return true;
  }

  function iniciar(raiz = document) {
    raiz.querySelectorAll('.yt-video[data-youtube] .yt-portada').forEach((portada) => {
      if (portada.dataset.ytListo) return;
      portada.dataset.ytListo = '1';
      portada.addEventListener('click', (e) => {
        // Ctrl/⌘ + clic o clic medio: que abra YouTube como cualquier enlace.
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
        if (reproducir(portada.closest('.yt-video'))) e.preventDefault();
      });
    });
  }

  window.MWVideoYoutube = { iniciar, reproducir };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => iniciar());
  else iniciar();
})();
