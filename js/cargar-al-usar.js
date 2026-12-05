// MW JOYERÍA — Librerías que se descargan solo cuando se usan.
//
// html2canvas y jsPDF (~560 KB juntas) solo sirven para generar un PDF o un
// comprobante; antes se bajaban al abrir la página aunque nadie generara
// nada. Ahora la función que genera el PDF espera cargarLibreriasPdf() justo
// antes de usarlas (la primera vez tarda lo que tarda bajarlas; después ya
// están). Si no se pueden bajar, la función sigue igual que antes: avisa
// "No se pudo generar…".
const _scriptsAlUsar = new Map();

function cargarScriptAlUsar(src) {
  if (!_scriptsAlUsar.has(src)) {
    _scriptsAlUsar.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => { _scriptsAlUsar.delete(src); reject(new Error('No se pudo cargar ' + src)); };
      document.head.appendChild(s);
    }));
  }
  return _scriptsAlUsar.get(src);
}

function cargarLibreriasPdf() {
  return Promise.all([
    typeof html2canvas !== 'undefined' ? null : cargarScriptAlUsar('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'),
    typeof window.jspdf !== 'undefined' ? null : cargarScriptAlUsar('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js')
  ]).catch(() => {});
}
