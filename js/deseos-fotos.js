// MW JOYERÍA — Mi lista de deseos: foto de lo que busca y "¿Es alguna de estas?"
//
// 1) Foto por pieza (opcional): se reduce en el celular a 400 px de lado
//    mayor, JPEG, menos de 40 KB, y se guarda APARTE en
//    listaDeseosFotos/{deseoId}__{piezaId} = { personaId, deseoId, piezaId,
//    src, subidoEn }. En la pieza del deseo solo va `fotoId` (nunca la foto
//    dentro de listaDeseos). Ella la puede quitar mientras esté Pendiente.
// 2) Mientras escribe: hasta 6 piezas del catálogo público (catalogoPublico)
//    que coinciden por palabras (nombre, categoría, color). Solo texto, sin IA.
//
// Las funciones puras (sin DOM ni Firebase) se prueban en
// scripts/deseos-fotos.test.mjs.

const COLECCION_FOTOS_DESEOS = 'listaDeseosFotos';
const FOTO_DESEO_LADO = 400;
const FOTO_DESEO_MAX_BYTES = 40000;
const SUGERENCIAS_DESEO_MAX = 6;

// ---------------------------------------------------------------- puras

/** Id del documento de la foto de una pieza. */
function idFotoDeseo(deseoId, piezaId) {
  return `${deseoId}__${piezaId}`;
}

/** Bytes aproximados de un data URL en base64. */
function bytesDataUrl(src) {
  const i = String(src || '').indexOf(',');
  if (i < 0) return 0;
  const b64 = src.slice(i + 1);
  const relleno = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor(b64.length * 3 / 4) - relleno;
}

/** ¿Sirve como foto de deseo? JPEG en data URL y de menos de 40 KB. */
function fotoDeseoValida(src) {
  return typeof src === 'string' && src.startsWith('data:image/jpeg') && bytesDataUrl(src) > 0 && bytesDataUrl(src) < FOTO_DESEO_MAX_BYTES;
}

/** Medidas para que el lado mayor quede en `lado` px (nunca agranda). */
function medidasFotoDeseo(ancho, alto, lado = FOTO_DESEO_LADO) {
  const escala = Math.min(1, lado / Math.max(ancho, alto, 1));
  return { ancho: Math.max(1, Math.round(ancho * escala)), alto: Math.max(1, Math.round(alto * escala)) };
}

const PALABRAS_VACIAS_DESEO = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'unos', 'unas', 'con', 'sin', 'y', 'o', 'en', 'para', 'por', 'que', 'mas', 'muy', 'tipo', 'como', 'algo', 'pieza', 'quiero', 'busco', 'me', 'mi', 'al', 'a']);

/** Palabras que cuentan: minúsculas, sin acentos, sin palabras vacías. "aretes" y "arete" son la misma. */
function palabrasDeseo(texto) {
  return String(texto || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9ñ]+/)
    .filter(w => w.length >= 3 && !PALABRAS_VACIAS_DESEO.has(w))
    .map(raizPalabraDeseo);
}

/** Raíz simple para comparar singular y plural ("cadenas" → "cadena", "corazones" → "corazon"). */
function raizPalabraDeseo(w) {
  // "collares", "corazones", "luces"→"luz": quitar "es" después de n, l, r, d, z; "aretes", "dijes": solo la "s".
  if (w.length > 4 && /[nlrdz]es$/.test(w)) return w.slice(0, -2);
  if (w.length > 4 && /ces$/.test(w)) return w.slice(0, -3) + 'z';
  if (w.length > 3 && w.endsWith('s')) return w.slice(0, -1);
  return w;
}

/**
 * Hasta `max` piezas del catálogo público que coinciden con lo que escribe.
 * Cuenta las palabras en nombre, categoría, subcategoría y color (el nombre
 * pesa más). Necesita al menos una palabra de la categoría o del nombre.
 */
function coincidenciasCatalogoDeseo(texto, piezas, max = SUGERENCIAS_DESEO_MAX) {
  const buscadas = [...new Set(palabrasDeseo(texto))];
  if (!buscadas.length) return [];
  const resultados = [];
  for (const p of piezas || []) {
    if (!p || !p.id) continue;
    const nombre = new Set(palabrasDeseo(p.nombre));
    const categoria = new Set(palabrasDeseo(`${p.categoria || ''} ${p.subcategoria || ''}`));
    const color = new Set(palabrasDeseo(`${p.colorOro || ''} ${(p.variantes || []).map(v => v.color || '').join(' ')} ${p.material || ''}`));
    let puntos = 0;
    let fuerte = false;
    for (const w of buscadas) {
      if (nombre.has(w)) { puntos += 3; fuerte = true; } else if (categoria.has(w)) { puntos += 2; fuerte = true; } else if (color.has(w)) puntos += 1;
    }
    if (fuerte) resultados.push({ pieza: p, puntos });
  }
  return resultados
    .sort((a, b) => b.puntos - a.puntos || String(a.pieza.nombre || '').localeCompare(String(b.pieza.nombre || ''), 'es'))
    .slice(0, max)
    .map(r => r.pieza);
}

// ---------------------------------------------------------------- navegador

/** Reduce la foto en el aparato: 400 px de lado mayor, JPEG, menos de 40 KB. null si no se pudo. */
function reducirFotoDeseo(archivo) {
  return new Promise(resolve => {
    if (!archivo || !/^image\//.test(archivo.type)) return resolve(null);
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { ancho, alto } = medidasFotoDeseo(img.naturalWidth || img.width, img.naturalHeight || img.height);
      const canvas = document.createElement('canvas');
      const dibujar = () => {
        canvas.width = ancho; canvas.height = alto;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, ancho, alto);
        ctx.drawImage(img, 0, 0, ancho, alto);
      };
      dibujar();
      let calidad = 0.8;
      let datos = canvas.toDataURL('image/jpeg', calidad);
      while (!fotoDeseoValida(datos) && calidad > 0.35) {
        calidad -= 0.1;
        datos = canvas.toDataURL('image/jpeg', calidad);
      }
      // Si aún pesa, más chica (nunca pasa con fotos normales).
      while (!fotoDeseoValida(datos) && ancho > 120) {
        ancho = Math.round(ancho * 0.8); alto = Math.round(alto * 0.8);
        dibujar();
        datos = canvas.toDataURL('image/jpeg', 0.6);
      }
      resolve(fotoDeseoValida(datos) ? datos : null);
    };
    img.src = url;
  });
}

function _dbDeseosFotos() {
  return typeof dbFirestore !== 'undefined' && dbFirestore ? dbFirestore : null;
}

/** Guarda la foto de una pieza. Lanza error si no se pudo. */
async function guardarFotoDeseo({ personaId, deseoId, piezaId, src }) {
  const db = _dbDeseosFotos();
  if (!db) throw new Error('Sin conexión con la base de datos.');
  if (!fotoDeseoValida(src)) throw new Error('La foto no es válida.');
  await db.collection(COLECCION_FOTOS_DESEOS).doc(idFotoDeseo(deseoId, piezaId)).set({
    personaId, deseoId, piezaId, src, subidoEn: new Date().toISOString()
  });
}

/** Sus fotos (id → src). Solo lee las suyas (así lo piden las reglas). */
async function leerMisFotosDeseos(personaId) {
  const db = _dbDeseosFotos();
  if (!db || !personaId) return new Map();
  const snap = await db.collection(COLECCION_FOTOS_DESEOS).where('personaId', '==', personaId).get();
  return new Map(snap.docs.map(d => [d.id, d.data().src]));
}

async function borrarFotoDeseo(fotoId) {
  const db = _dbDeseosFotos();
  if (!db) throw new Error('Sin conexión con la base de datos.');
  await db.collection(COLECCION_FOTOS_DESEOS).doc(fotoId).delete();
}

// Catálogo público (una sola lectura por visita, solo cuando empieza a escribir).
let _catalogoDeseosPromesa = null;
function catalogoPublicoParaDeseos() {
  if (_catalogoDeseosPromesa) return _catalogoDeseosPromesa;
  const db = _dbDeseosFotos();
  if (!db) return Promise.resolve([]);
  _catalogoDeseosPromesa = (async () => {
    const meta = await db.collection('catalogoMeta').doc('publico').get();
    const partes = meta.exists ? Number(meta.data().partes) || 0 : 0;
    const docs = await Promise.all(Array.from({ length: partes }, (_, i) => db.collection('catalogoPublico').doc('p' + i).get()));
    const piezas = [];
    docs.forEach(d => { if (d.exists) Object.entries(d.data().productos || {}).forEach(([id, p]) => piezas.push({ ...p, id })); });
    return piezas;
  })().catch(() => { _catalogoDeseosPromesa = null; return []; });
  return _catalogoDeseosPromesa;
}

const _miniaturasDeseos = new Map();
/** Miniatura de una pieza del catálogo (productosMiniaturas, lectura pública). */
function miniaturaPiezaDeseo(id) {
  if (_miniaturasDeseos.has(id)) return _miniaturasDeseos.get(id);
  const db = _dbDeseosFotos();
  const p = db
    ? db.collection('productosMiniaturas').doc(String(id)).get().then(d => (d.exists && typeof d.data().src === 'string' ? d.data().src : '')).catch(() => '')
    : Promise.resolve('');
  _miniaturasDeseos.set(id, p);
  return p;
}
