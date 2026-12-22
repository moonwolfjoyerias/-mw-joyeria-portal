// MW JOYERÍA — Buscador del catálogo: sinónimos y palabras que se ignoran.
//
// Para editar: agrega una línea a SINONIMOS_BUSQUEDA (las palabras de una
// misma línea cuentan igual) o una palabra a PALABRAS_IGNORADAS_BUSQUEDA.
// Se escriben como sea (con acentos o mayúsculas); se comparan sin acentos,
// sin mayúsculas y en singular.
//
// ⚠️ BRILLO tiene una COPIA de este archivo (src/pagina/busquedaSinonimos.ts,
// "Contestar con link de búsqueda"): si cambias algo aquí, cámbialo igual
// allá para que las dos cuenten las mismas piezas.

const SINONIMOS_BUSQUEDA = [
  ['niño', 'niña', 'infantil', 'bebé'],
  ['hombre', 'caballero'],
  ['mujer', 'dama'],
  ['virgen', 'guadalupe', 'religioso'],
  ['cruz', 'cruces'],
  ['búho', 'buho'],
  ['dije', 'colgante'],
  ['cadena', 'cadenas'],
  ['pulsera', 'esclava', 'brazalete'],
  ['arete', 'aretes', 'broquel'],
  ['premium', 'oro laminado premium']
];

const PALABRAS_IGNORADAS_BUSQUEDA = [
  'tienen', 'tienes', 'tendran', 'tendras', 'tendra', 'hay', 'habra', 'para', 'de', 'del', 'la', 'el', 'los', 'las',
  'un', 'una', 'unos', 'unas', 'buen', 'buenos', 'buena', 'buenas', 'dia', 'dias', 'tarde', 'tardes', 'noche', 'noches',
  'hola', 'que', 'con', 'en', 'por', 'favor', 'gracias', 'me', 'mi', 'su', 'algo', 'alguna', 'alguno', 'algun',
  'pieza', 'piezas', 'busco', 'buscan', 'quiero', 'disponible', 'disponibles', 'si', 'como', 'tipo', 'a', 'al'
];

/** Sin acentos ni mayúsculas (la ñ se queda como n). */
function normalizarBusqueda(texto) {
  return String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Singular sencillo: "pulseras" → "pulsera", "collares" → "collar", "cruces" → "cruz". */
function singularBusqueda(w) {
  if (w.length > 4 && /[nlrdz]es$/.test(w)) return w.slice(0, -2);
  if (w.length > 4 && /ces$/.test(w)) return w.slice(0, -3) + 'z';
  if (w.length > 3 && w.endsWith('s')) return w.slice(0, -1);
  return w;
}

const _ignoradasBusqueda = new Set(PALABRAS_IGNORADAS_BUSQUEDA.map(normalizarBusqueda));
const _gruposBusqueda = SINONIMOS_BUSQUEDA.map(g => [...new Set(g.map(x => singularBusqueda(normalizarBusqueda(x).trim())))]);

/** Las alternativas de una palabra (ella misma y sus sinónimos), ya normalizadas. */
function sinonimosDe(palabra) {
  const w = singularBusqueda(normalizarBusqueda(palabra));
  const grupo = _gruposBusqueda.find(g => g.includes(w));
  return grupo ? grupo : [w];
}

/**
 * Lo que se busca. "y", "o" y las comas separan piezas distintas ("dije de
 * cruz y medalla de la Virgen" = dos búsquedas). En cada una, la pieza debe
 * cumplir TODAS sus palabras (cada palabra con sus sinónimos).
 *   palabras: las que quedaron, tal como se escribieron (para mostrar y para el link).
 *   partes: [[ [alternativas de la palabra 1], [de la palabra 2], … ], …]
 */
function interpretarBusqueda(texto) {
  const partesTexto = String(texto || '').replace(/[¿?¡!.;:"“”«»()]/g, ' ').split(/,|\s+y\s+|\s+o\s+/i);
  const partes = [];
  const palabras = [];
  partesTexto.forEach((parte) => {
    const grupos = [];
    const vistas = new Set();
    parte.split(/\s+/).filter(Boolean).forEach(original => {
      const w = normalizarBusqueda(original).replace(/[^a-z0-9ñ#-]/g, '');
      if (!w || _ignoradasBusqueda.has(w)) return;
      const alternativas = sinonimosDe(w);
      const llave = alternativas.join('|');
      if (vistas.has(llave)) return;
      vistas.add(llave);
      grupos.push(alternativas);
      palabras.push(original.replace(/[^\p{L}\p{N}#-]/gu, ''));
    });
    if (grupos.length) {
      if (partes.length && palabras.length > grupos.length) palabras.splice(palabras.length - grupos.length, 0, 'y');
      partes.push(grupos);
    }
  });
  return { partes, palabras, texto: palabras.join(' ') };
}

/** ¿El texto de la pieza cumple la búsqueda? (vacía = sí) */
function coincideBusqueda(textoPieza, busqueda) {
  if (!busqueda || !busqueda.partes.length) return true;
  const donde = normalizarBusqueda(textoPieza);
  return busqueda.partes.some(grupos => grupos.every(alternativas => alternativas.some(a => donde.includes(a))));
}
