// MW JOYERÍA — Link único para apartar una pieza: /apartar?p=<productoId>
//
// Lo usan apartar.html (decide a dónde mandar) y js/auth-login.js (después
// de iniciar sesión, si alguien llegó desde ese link). Sin sesión, el
// destino se guarda en localStorage 30 minutos ('mw_destinoTrasLogin') y
// al entrar se borra y se manda directo al catálogo con el modal de
// Apartar abierto (js/catalogo.js lee ?apartar=).

const DESTINO_TRAS_LOGIN_KEY = 'mw_destinoTrasLogin';
const DESTINO_TRAS_LOGIN_MS = 30 * 60 * 1000;

// Catálogo de cada rol. Solo el de emprendedora/líder abre el modal de
// Apartar con ?apartar=; los internos (staff, encargado, admin) caen en su
// catálogo sin el parámetro (sus catálogos no lo usan).
const CATALOGO_POR_ROL = {
  emprendedora: { ruta: 'portal/emprendedora/emprendedora-catalogo', apartar: true },
  lider: { ruta: 'portal/lider/lider-catalogo', apartar: true },
  staff: { ruta: 'portal/staff/staff-catalogo', apartar: false },
  encargado: { ruta: 'portal/encargado/encargado-catalogo', apartar: false },
  admin: { ruta: 'portal/admin/admin-catalogo', apartar: false },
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

function guardarDestinoTrasLogin(productoId, ahora = Date.now(), almacen = globalThis.localStorage) {
  if (!idPiezaValido(productoId)) return false;
  try {
    almacen.setItem(DESTINO_TRAS_LOGIN_KEY, JSON.stringify({ ruta: 'apartar', p: productoId, hasta: ahora + DESTINO_TRAS_LOGIN_MS }));
    return true;
  } catch (e) {
    return false;
  }
}

// Lee y BORRA el destino guardado. Regresa el id de la pieza si sigue vigente y es válido; si no, null.
function tomarDestinoTrasLogin(ahora = Date.now(), almacen = globalThis.localStorage) {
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
    if (!d || d.ruta !== 'apartar' || !idPiezaValido(d.p)) return null;
    if (typeof d.hasta !== 'number' || d.hasta < ahora || d.hasta > ahora + DESTINO_TRAS_LOGIN_MS) return null;
    return d.p;
  } catch (e) {
    return null;
  }
}

// Después de iniciar sesión: a dónde ir si había un destino guardado (o null para seguir como siempre).
function rutaTrasLoginConDestino(rol, ahora = Date.now(), almacen = globalThis.localStorage) {
  const p = tomarDestinoTrasLogin(ahora, almacen);
  return p ? rutaApartarPorRol(rol, p) : null;
}
