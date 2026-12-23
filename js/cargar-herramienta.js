// MW JOYERÍA — Herramientas que se usan poco, bajadas al momento de usarlas
//
// Descargar el Excel de Mi equipo o compartir una pieza se usan de vez en
// cuando: en vez de venir en el paquete de la página (y hacer más lenta
// cada visita), se bajan la primera vez que se tocan.
//
//   await cargarHerramientaMW('exportar-xlsx');   // → window.MWExcel
//   await cargarHerramientaMW('compartir-pieza'); // → window.MWCompartirPieza
//
// Las versiones (?v=) las escribe `npm run build` (scripts/build.mjs) entre
// las marcas de abajo, para que el celular no use una copia vieja. No se
// editan a mano.
const MW_HERRAMIENTAS = /* herramientas-inicio */ { 'exportar-xlsx': 'js/exportar-xlsx.js?v=53013328', 'compartir-pieza': 'js/compartir-pieza.js?v=a1dc9b50' } /* herramientas-fin */;

const _herramientasCargando = new Map();

// Raíz del sitio vista desde esta página (las páginas del portal están dos
// carpetas abajo: portal/emprendedora/…, portal/lider/…).
function _raizSitioHerramientas() {
  return /\/portal\/[^/]+\/[^/]*$/.test(window.location.pathname) ? '../../' : '';
}

function cargarHerramientaMW(nombre) {
  const ruta = MW_HERRAMIENTAS[nombre];
  if (!ruta) return Promise.reject(new Error(`Herramienta desconocida: ${nombre}`));
  if (!_herramientasCargando.has(nombre)) {
    _herramientasCargando.set(nombre, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = _raizSitioHerramientas() + ruta;
      s.onload = () => resolve();
      s.onerror = () => {
        _herramientasCargando.delete(nombre); // que se pueda volver a intentar
        reject(new Error(`No se pudo cargar ${nombre}`));
      };
      document.head.appendChild(s);
    }));
  }
  return _herramientasCargando.get(nombre);
}
