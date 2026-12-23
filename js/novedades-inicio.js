// MW JOYERÍA — "Nuevas piezas" en el Inicio de Emprendedora/Líder
//
// Pedido: que en el Inicio de las e/l aparezcan las fotos de los
// productos nuevos. Llena el carrusel del banner "Recién llegado"
// (#novedadesCarrusel) con la foto real de las piezas más recientes que
// tienen existencia; si todavía no hay ninguna con foto, el banner se
// queda con sus fondos decorativos de siempre.
//
// De dónde salen (dic-2026): las fotos ya no viven dentro del producto
// (fotosIds → productosMiniaturas/productosFotos), así que leer `productos`
// dejaba el banner sin fotos. Ahora:
// 1. catalogoPublico (las mismas piezas que ven las páginas públicas: solo
//    visibles y con existencia), ordenadas de la más nueva a la más vieja
//    con el mismo criterio que "Recién llegado" (marcaAltaProducto: `orden`;
//    las que no lo traen son las más nuevas).
// 2. De las más nuevas, la miniatura de productosMiniaturas/{id}; se
//    quedan solo las que tienen foto, máximo NOVEDADES_INICIO_MAX.
// 3. El precio de emprendedora (precioConDescuento) se toma de
//    productos/{id} de esas pocas piezas: catalogoPublico no trae el
//    descuento. Si ya no tienen existencia, no se anuncian.
// Cuota de Firestore: unas pocas lecturas (partes de catalogoPublico + ~6
// miniaturas + ~6 productos), guardadas NOVEDADES_INICIO_VIGENCIA_MS en
// este dispositivo para que volver al Inicio no lea nada.
// Tocar una foto abre esa pieza en el catálogo (/apartar?p=…).

const NOVEDADES_INICIO_CONSULTA = 12; // candidatas a revisar (algunas pueden no tener foto)
const NOVEDADES_INICIO_MAX = 6;
const NOVEDADES_INICIO_VIGENCIA_MS = 20 * 60 * 1000;
const NOVEDADES_INICIO_CACHE_KEY = 'mw_novedades_inicio_v2';

function _novedadesDesdeCache() {
  try {
    const guardado = JSON.parse(localStorage.getItem(NOVEDADES_INICIO_CACHE_KEY));
    if (guardado && Array.isArray(guardado.piezas) && Date.now() - guardado.fecha < NOVEDADES_INICIO_VIGENCIA_MS) {
      return guardado.piezas;
    }
  } catch (error) {
    // sigue abajo
  }
  return null;
}

function _guardarNovedadesEnCache(piezas) {
  try {
    localStorage.setItem(NOVEDADES_INICIO_CACHE_KEY, JSON.stringify({ fecha: Date.now(), piezas }));
  } catch (error) {
    // Sin espacio en localStorage (las fotos pesan) — solo no se guarda.
  }
}

// Ruta de la foto vista desde /portal/<rol>/ — mismo criterio que
// normalizarImagenProducto en catalogo.js.
function _rutaFotoNovedad(src) {
  if (src.startsWith('../assets/')) return `../../${src.slice(3)}`;
  return src;
}

// Más nueva primero, igual que "Recién llegado" (catalogo-variantes-modelo.js).
function _marcaNovedad(p) {
  if (typeof marcaAltaProducto === 'function') return marcaAltaProducto(p);
  return typeof p.orden === 'number' ? p.orden : Number.MAX_SAFE_INTEGER;
}

function ordenarNovedades(piezas) {
  return [...piezas].sort((a, b) => (_marcaNovedad(b) - _marcaNovedad(a)) || (String(a.id) < String(b.id) ? 1 : -1));
}

async function _leerCatalogoPublicoNovedades(db) {
  const meta = await db.collection('catalogoMeta').doc('publico').get();
  const partes = meta.exists ? Number(meta.data().partes) || 0 : 0;
  if (!partes) return [];
  const docs = await Promise.all(Array.from({ length: partes }, (_, i) => db.collection('catalogoPublico').doc('p' + i).get()));
  const piezas = [];
  docs.forEach((d) => {
    if (!d.exists) return;
    Object.entries(d.data().productos || {}).forEach(([id, p]) => piezas.push({ ...p, id }));
  });
  // Por si acaso: solo las que se muestran y tienen existencia.
  return piezas.filter(p => p.disponible !== false && (p.variantes || []).some(v => Number(v.stock) > 0));
}

async function _piezasNovedadFirestore(db) {
  const candidatas = ordenarNovedades(await _leerCatalogoPublicoNovedades(db)).slice(0, NOVEDADES_INICIO_CONSULTA);
  const leidas = await Promise.all(candidatas.map(async (p) => {
    const [mini, prod] = await Promise.all([
      db.collection('productosMiniaturas').doc(String(p.id)).get().catch(() => null),
      db.collection('productos').doc(String(p.id)).get().catch(() => null)
    ]);
    const foto = mini && mini.exists ? mini.data().src : '';
    if (!foto) return null;
    // Existencia y precio de emprendedora del producto real; sin él, la pieza pública tal cual.
    const real = prod && prod.exists ? { ...prod.data(), id: p.id } : p;
    if (typeof stockTotalProducto === 'function' && stockTotalProducto(real) <= 0) return null;
    return { id: p.id, nombre: p.nombre || real.nombre || '', precio: precioConDescuento(real), foto };
  }));
  return leidas.filter(Boolean).slice(0, NOVEDADES_INICIO_MAX);
}

// Modo demo: el catálogo de prueba vive en localStorage (con las fotos adentro).
function _piezasNovedadDemo() {
  let productos = [];
  try { productos = JSON.parse(localStorage.getItem('mw_staff_catalogo_demo')) || []; } catch (error) { productos = []; }
  return ordenarNovedades(productos.filter(p => p.mostrarEnCatalogo !== false && stockTotalProducto(p) > 0))
    .map((p) => {
      const foto = typeof fotoPrincipalProducto === 'function' ? fotoPrincipalProducto(p) : '';
      if (!foto || /isotipo-morado\.png/.test(foto)) return null;
      return { id: p.id, nombre: p.nombre || '', precio: precioConDescuento(p), foto: _rutaFotoNovedad(foto) };
    })
    .filter(Boolean)
    .slice(0, NOVEDADES_INICIO_MAX);
}

async function obtenerNovedadesInicio() {
  const enCache = _novedadesDesdeCache();
  if (enCache) return enCache;
  const db = typeof dbFirestore !== 'undefined' ? dbFirestore : null;
  const piezas = db ? await _piezasNovedadFirestore(db) : _piezasNovedadDemo();
  _guardarNovedadesEnCache(piezas);
  return piezas;
}

// Link de la pieza: el mismo de BRILLO (apartar.html manda al catálogo de su rol).
function _linkNovedad(id) {
  return `../../apartar?p=${encodeURIComponent(id)}`;
}

function renderNovedadesInicio(piezas) {
  const carrusel = document.getElementById('novedadesCarrusel');
  if (!carrusel || !piezas.length) return;

  const fondos = [
    'linear-gradient(155deg, var(--mw-lilac-soft) 0%, var(--mw-cream) 55%, var(--mw-gold-soft) 100%)',
    'linear-gradient(155deg, var(--mw-gold-soft) 0%, var(--mw-cream) 55%, var(--mw-lilac-soft) 100%)',
    'linear-gradient(155deg, var(--mw-cream) 0%, var(--mw-lilac-soft) 55%, var(--mw-gold-soft) 100%)'
  ];

  carrusel.innerHTML = piezas.map((p, i) => `
    <div class="carousel-slide novedad-slide${i === 0 ? ' active' : ''}" style="background:${fondos[i % fondos.length]};">
      <a class="novedad-figura" href="${escapeAttribute(_linkNovedad(p.id))}" aria-label="Ver ${escapeAttribute(p.nombre)} en el catálogo">
        <img src="${escapeAttribute(p.foto)}" alt="${escapeAttribute(p.nombre)}" loading="lazy" width="360" height="360">
        <figcaption>
          <span class="novedad-nombre">${escapeHTML(p.nombre)}</span>
          <span class="novedad-precio">$${Number(p.precio).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MXN</span>
        </figcaption>
      </a>
    </div>
  `).join('') + (piezas.length > 1
    ? `<div class="carousel-dots novedad-dots">${piezas.map((_, i) => `<span class="dot${i === 0 ? ' active' : ''}"></span>`).join('')}</div>`
    : '');

  const banner = carrusel.closest('.promo-banner');
  if (banner) banner.classList.add('con-novedades');

  if (typeof initCarousel === 'function') initCarousel(carrusel);
}

document.addEventListener('DOMContentLoaded', async () => {
  if (!document.getElementById('novedadesCarrusel')) return;
  try {
    renderNovedadesInicio(await obtenerNovedadesInicio());
  } catch (error) {
    // Sin novedades (red, cuota, reglas) el banner se queda con sus
    // fondos decorativos — nunca debe tronar el resto del Inicio.
  }
});
