// MW JOYERÍA — Link único para apartar una pieza: /apartar?p=<productoId>,
// link de una pieza que NO está en el catálogo: /apartar?l=<token>
// (linksPieza, lo crea BRILLO; la pieza la entrega functions/pieza-por-link.js)
// y link de búsqueda: /buscar?q=<texto> (el catálogo ya filtrado; lo manda
// Staff desde BRILLO para contestar en el grupo de WhatsApp).
//
// Lo usan apartar.html (decide a dónde mandar) y js/auth-login.js (después
// de iniciar sesión, si alguien llegó desde ese link). Sin sesión, el
// destino se guarda en localStorage 30 minutos ('mw_destinoTrasLogin') y
// al entrar se borra y se manda directo al catálogo con el modal de
// Apartar abierto (js/catalogo.js lee ?apartar=).

const DESTINO_TRAS_LOGIN_KEY = 'mw_destinoTrasLogin';
const DESTINO_TRAS_LOGIN_MS = 30 * 60 * 1000;

// Catálogo de cada rol (abre el modal de Apartar con ?apartar=). Las cuentas
// del equipo (staff, encargado, admin) ya no entran a la página: trabajan en
// BRILLO (ver auth-guard.js).
const CATALOGO_POR_ROL = {
  emprendedora: { ruta: 'portal/emprendedora/emprendedora-catalogo', apartar: true },
  lider: { ruta: 'portal/lider/lider-catalogo', apartar: true },
};

function idPiezaValido(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(id);
}

// Ruta (relativa a la raíz del sitio) del catálogo de ese rol con la pieza; null si el rol no existe.
function rutaApartarPorRol(rol, productoId) {
  const c = CATALOGO_POR_ROL[rol];
  if (!c) return null;
  if (!c.apartar || !idPiezaValido(productoId)) return c.ruta;
  return `${c.ruta}?apartar=${encodeURIComponent(productoId)}`;
}

// Token de linksPieza: 16 a 64 letras, números, - o _ (aleatorio; no es el productoId).
function tokenLinkValido(t) {
  return typeof t === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(t);
}

// Catálogo de ese rol mostrando la pieza del link (?l=); null si el rol no existe.
function rutaLinkPorRol(rol, token) {
  const c = CATALOGO_POR_ROL[rol];
  if (!c) return null;
  if (!c.apartar || !tokenLinkValido(token)) return c.ruta;
  return `${c.ruta}?l=${encodeURIComponent(token)}`;
}

function guardarDestinoLink(token, ahora = Date.now(), almacen = globalThis.localStorage) {
  if (!tokenLinkValido(token)) return false;
  try {
    almacen.setItem(DESTINO_TRAS_LOGIN_KEY, JSON.stringify({ ruta: 'link', l: token, hasta: ahora + DESTINO_TRAS_LOGIN_MS }));
    return true;
  } catch (e) {
    return false;
  }
}

// Texto de búsqueda válido: de 1 a 80 caracteres, sin caracteres de control.
const BUSQUEDA_MAX = 80;
function textoBusquedaValido(q) {
  if (typeof q !== 'string') return false;
  const t = q.trim();
  return t.length > 0 && t.length <= BUSQUEDA_MAX && !/[\u0000-\u001f\u007f<>]/.test(t);
}

// Catálogo de ese rol con el buscador lleno (?q=); null si el rol no existe.
function rutaBuscarPorRol(rol, q) {
  const c = CATALOGO_POR_ROL[rol];
  if (!c) return null;
  if (!textoBusquedaValido(q)) return c.ruta;
  return `${c.ruta}?q=${encodeURIComponent(q.trim())}`;
}

function guardarDestinoBusqueda(q, ahora = Date.now(), almacen = globalThis.localStorage) {
  if (!textoBusquedaValido(q)) return false;
  try {
    almacen.setItem(DESTINO_TRAS_LOGIN_KEY, JSON.stringify({ ruta: 'buscar', q: q.trim(), hasta: ahora + DESTINO_TRAS_LOGIN_MS }));
    return true;
  } catch (e) {
    return false;
  }
}

function guardarDestinoTrasLogin(productoId, ahora = Date.now(), almacen = globalThis.localStorage) {
  if (!idPiezaValido(productoId)) return false;
  try {
    almacen.setItem(DESTINO_TRAS_LOGIN_KEY, JSON.stringify({ ruta: 'apartar', p: productoId, hasta: ahora + DESTINO_TRAS_LOGIN_MS }));
    return true;
  } catch (e) {
    return false;
  }
}

// Lee y BORRA el destino guardado: { ruta: 'apartar', p }, { ruta: 'link', l } o { ruta: 'buscar', q } si sigue vigente y es válido; si no, null.
function tomarDestinoGuardado(ahora = Date.now(), almacen = globalThis.localStorage) {
  let crudo = null;
  try {
    crudo = almacen.getItem(DESTINO_TRAS_LOGIN_KEY);
    if (crudo !== null) almacen.removeItem(DESTINO_TRAS_LOGIN_KEY);
  } catch (e) {
    return null;
  }
  if (!crudo) return null;
  try {
    const d = JSON.parse(crudo);
    if (!d || typeof d.hasta !== 'number' || d.hasta < ahora || d.hasta > ahora + DESTINO_TRAS_LOGIN_MS) return null;
    if (d.ruta === 'apartar' && idPiezaValido(d.p)) return { ruta: 'apartar', p: d.p };
    if (d.ruta === 'buscar' && textoBusquedaValido(d.q)) return { ruta: 'buscar', q: d.q.trim() };
    if (d.ruta === 'link' && tokenLinkValido(d.l)) return { ruta: 'link', l: d.l };
    return null;
  } catch (e) {
    return null;
  }
}

// Solo el de apartar (compatibilidad): el id de la pieza o null. También lo borra.
function tomarDestinoTrasLogin(ahora = Date.now(), almacen = globalThis.localStorage) {
  const d = tomarDestinoGuardado(ahora, almacen);
  return d && d.ruta === 'apartar' ? d.p : null;
}

// Después de iniciar sesión: a dónde ir si había un destino guardado (o null para seguir como siempre).
function rutaTrasLoginConDestino(rol, ahora = Date.now(), almacen = globalThis.localStorage) {
  const d = tomarDestinoGuardado(ahora, almacen);
  if (!d) return null;
  if (d.ruta === 'link') return rutaLinkPorRol(rol, d.l);
  return d.ruta === 'buscar' ? rutaBuscarPorRol(rol, d.q) : rutaApartarPorRol(rol, d.p);
}
