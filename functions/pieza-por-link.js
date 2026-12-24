// MW JOYERÍA — Pieza por link (/apartar?l=<token>).
//
// Piezas que están en el inventario pero NO en el catálogo
// (mostrarEnCatalogo false): el equipo manda su foto al grupo de WhatsApp
// con un link para apartarla. BRILLO crea linksPieza/{token}
// ({ productoId, activo, creadoPor, creadoEn, apagadoPor?, apagadoEn? });
// la e/l no puede leer esa colección (reglas: solo personal interno), así
// que la página pregunta aquí, con su sesión de e/l.
//
// Devuelve SOLO lo necesario para mostrarla y apartarla (nunca costo,
// notas, ultimaAccion ni otros datos internos). Apartar usa la callable
// apartarPieza de siempre (stock-pedidos.js), que no mira mostrarEnCatalogo.
const { ErrorMW, precioEL } = require('./stock-pedidos');

const NO_DISPONIBLE = 'Esta pieza ya no está disponible';
const ROLES_EL = ['emprendedora', 'lider'];
/** Token del link: 16 a 64 letras, números, - o _ (aleatorio; no es el productoId). */
const tokenValido = t => typeof t === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(t);
const etiquetaVariante = v => [v && v.color, v && v.talla].filter(Boolean).join(' · ') || 'Única';
/** Foto que se puede mandar a la página: incrustada (data:image) o con URL https. */
const fotoMostrable = s => (typeof s === 'string' && /^(data:image\/|https:\/\/)/i.test(s) ? s : '');

async function sesionEL(db, uid) {
  if (!uid) throw new ErrorMW('unauthenticated', 'Inicia sesión para ver esta pieza.');
  const u = await db.collection('users').doc(uid).get();
  const p = u.exists ? u.data() : null;
  if (!p || !ROLES_EL.includes(p.rol) || p.activa === false || !p.personaId) {
    throw new ErrorMW('permission-denied', 'Este link es para emprendedoras y líderes.');
  }
}

/** La pieza como la necesita la página (sin datos internos). */
function piezaPublica(id, prod, foto) {
  const variantes = (Array.isArray(prod.variantes) ? prod.variantes : [])
    .map(v => ({ id: String(v.id), etiqueta: etiquetaVariante(v), color: String(v.color || ''), talla: String(v.talla || ''), stock: Math.max(0, Number(v.stock) || 0) }))
    .filter(v => v.stock > 0);
  const precioEtiqueta = Math.round((Number(prod.precioEtiqueta) || 0) * 100) / 100;
  return {
    id, nombre: String(prod.nombre || ''), categoria: String(prod.categoria || ''), subcategoria: String(prod.subcategoria || ''),
    material: String(prod.material || ''), colorOro: String(prod.colorOro || ''),
    foto, precioEtiqueta, precioEl: precioEL(prod), variantes
  };
}

/** Callable: data { token } → { ok: true, pieza } o error "Esta pieza ya no está disponible". */
async function piezaPorLink(db, uid, data = {}) {
  await sesionEL(db, uid);
  const token = data && data.token;
  if (!tokenValido(token)) throw new ErrorMW('not-found', NO_DISPONIBLE);
  const link = await db.collection('linksPieza').doc(token).get();
  const l = link.exists ? link.data() : null;
  if (!l || l.activo !== true || !l.productoId) throw new ErrorMW('not-found', NO_DISPONIBLE);
  const id = String(l.productoId);
  const s = await db.collection('productos').doc(id).get();
  if (!s.exists) throw new ErrorMW('not-found', NO_DISPONIBLE);
  const prod = s.data();
  let foto = '';
  const mini = await db.collection('productosMiniaturas').doc(id).get();
  if (mini.exists) foto = fotoMostrable(mini.data().src);
  if (!foto && Array.isArray(prod.galeria) && prod.galeria[0]) foto = fotoMostrable(prod.galeria[0].src);
  if (!foto) foto = fotoMostrable(prod.imagen);
  const pieza = piezaPublica(id, prod, foto);
  if (!pieza.variantes.length) throw new ErrorMW('not-found', NO_DISPONIBLE);
  return { ok: true, pieza };
}

module.exports = { piezaPorLink, piezaPublica, tokenValido, NO_DISPONIBLE };
