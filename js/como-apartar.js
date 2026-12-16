// MW JOYERÍA — /como-apartar: el video del tutorial solo se muestra si ya
// existe (assets/tutorial/como-apartar.mp4); mientras, "Video próximamente".
(function () {
  const video = document.getElementById('tutoVideo');
  const pronto = document.getElementById('tutoVideoPronto');
  if (!video || !pronto) return;
  const mostrar = () => { video.hidden = false; pronto.hidden = true; };
  video.addEventListener('loadedmetadata', mostrar, { once: true });
  if (video.readyState >= 1) mostrar();
})();
