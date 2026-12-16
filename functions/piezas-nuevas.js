// Avisos de piezas nuevas por WhatsApp (callable enviarPiezasNuevas, index.js).
//
// BRILLO elige 5 o 10 piezas y a quién mandarlas; aquí se valida todo, se
// arma el carrusel (plantillas mw_piezas_nuevas_5 / _10, ver plantillas.js)
// y se manda uno por uno. Todo lo que toca Firestore o Meta llega por
// parámetro (`deps`) para poder probarlo sin red (piezas-nuevas.test.js).

const { numeroWhatsapp, textoVariable } = require('./whatsapp');

const ROLES_PUEDEN_ENVIAR = ['staff', 'encargado', 'admin'];
const AUDIENCIAS = ['todas', 'lideres', 'emprendedoras', 'compraron30', 'compraron60'];
const PAUSA_ENTRE_MENSAJES_MS = 350;
// Códigos de Meta de "vas muy rápido / límite de mensajes": se detiene el envío.
const CODIGOS_LIMITE = new Set([4, 80007, 130429, 131048, 131056, 613]);

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const precio2 = (n) => r2(n).toFixed(2);
const idValido = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(id);

/** Error de validación (lo convierte index.js en HttpsError). */
class ErrorPiezas extends Error {
  constructor(codigo, mensaje) { super(mensaje); this.codigo = codigo; }
}

function puedeEnviar(perfil) {
  return !!perfil && ROLES_PUEDEN_ENVIAR.includes(perfil.rol) && perfil.activa !== false;
}

/** Exactamente 5 o 10 ids válidos y sin repetir. Regresa el mensaje de error o null. */
function errorProductoIds(ids) {
  if (!Array.isArray(ids)) return 'Faltan las piezas (productoIds).';
  if (ids.length !== 5 && ids.length !== 10) return `Elige exactamente 5 o 10 piezas (llegaron ${ids.length}).`;
  const malo = ids.find(id => !idValido(id));
  if (malo !== undefined) return `El id de pieza "${String(malo).slice(0, 40)}" no es válido.`;
  const repetido = ids.find((id, i) => ids.indexOf(id) !== i);
  if (repetido) return `La pieza ${repetido} viene repetida.`;
  return null;
}

/** Existencia total de la pieza (suma de sus variantes; productos viejos sin variantes usan `stock`). */
function existencia(producto) {
  if (Array.isArray(producto.variantes)) return producto.variantes.reduce((t, v) => t + Math.max(0, Number(v && v.stock) || 0), 0);
  return Math.max(0, Number(producto.stock) || 0);
}

/** Mismo precio que ve la e/l en el catálogo (precioConDescuento de js/catalogo-variantes-modelo.js). */
function precioParaTi(producto) {
  const precio = Number(producto.precioEtiqueta) || 0;
  const descuento = Number(producto.descuento) || 0;
  return r2(precio * (1 - descuento / 100));
}

/** Por qué una pieza no se puede mandar (o null si está bien). `foto` = src de su primera foto. */
function motivoPiezaInvalida(producto, foto) {
  if (!producto) return 'no existe en el catálogo';
  if (producto.mostrarEnCatalogo === false) return 'no está visible en el catálogo';
  if (existencia(producto) <= 0) return 'no tiene existencia';
  if (!foto) return 'no tiene foto';
  if (!(Number(producto.precioEtiqueta) > 0)) return 'no tiene precio etiqueta';
  return null;
}

/** Fecha "YYYY-MM-DD" en San Luis Potosí, `dias` antes de `ahora`. */
function fechaHaceDias(dias, ahora = Date.now()) {
  return new Date(ahora - dias * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
}

/** personaIds con al menos una compra confirmada (comprasBrillo) desde `desde` (YYYY-MM-DD). */
function compraronDesde(compras, desde) {
  const ids = new Set();
  for (const c of compras || []) {
    if (c && c.estado === 'confirmada' && c.personaId && String(c.fechaCuenta || '') >= desde) ids.add(String(c.personaId));
  }
  return ids;
}

/**
 * A quién se manda. Siempre: e/l activas, teléfono válido de México y sin
 * avisosPiezasNuevas === false. `compras` solo se usa en compraron30/60.
 */
function destinatarios(personas, audiencia, { compras = [], ahora = Date.now() } = {}) {
  if (!AUDIENCIAS.includes(audiencia)) throw new ErrorPiezas('invalid-argument', `Audiencia no válida: ${audiencia}.`);
  const tipos = audiencia === 'lideres' ? ['lider'] : audiencia === 'emprendedoras' ? ['emprendedora'] : ['emprendedora', 'lider'];
  const conCompra = audiencia === 'compraron30' ? compraronDesde(compras, fechaHaceDias(30, ahora))
    : audiencia === 'compraron60' ? compraronDesde(compras, fechaHaceDias(60, ahora)) : null;
  return (personas || []).filter(p => p && p.id
    && tipos.includes(p.tipo)
    && p.estado === 'activa'
    && p.avisosPiezasNuevas !== false
    && numeroWhatsapp(p.telefono)
    && (!conCompra || conCompra.has(String(p.id))));
}

function primerNombre(persona) {
  const n = String((persona && persona.nombre) || '').trim().split(/\s+/)[0] || '';
  return n ? n[0].toUpperCase() + n.slice(1).toLowerCase() : 'Hola';
}

/** Datos de una tarjeta: nombre (máx. 60), precios con 2 decimales y el sufijo del botón. */
function datosTarjeta(producto) {
  const nombre = String(producto.nombre || 'Pieza nueva').replace(/\s+/g, ' ').trim();
  return {
    variables: [nombre.length > 60 ? `${nombre.slice(0, 59).trimEnd()}…` : nombre, precio2(producto.precioEtiqueta), precio2(precioParaTi(producto))],
    boton: `apartar?p=${producto.id}`
  };
}

/** Componentes del mensaje (envío): cuerpo de arriba + una tarjeta por pieza con su foto ya subida. */
function componentesCarrusel({ persona, piezas }) {
  return [
    { type: 'body', parameters: [primerNombre(persona), String(piezas.length)].map(t => ({ type: 'text', text: textoVariable(t) })) },
    {
      type: 'carousel',
      cards: piezas.map((pz, i) => {
        const t = datosTarjeta(pz.producto);
        return {
          card_index: i,
          components: [
            { type: 'header', parameters: [{ type: 'image', image: { id: pz.mediaId } }] },
            { type: 'body', parameters: t.variables.map(v => ({ type: 'text', text: textoVariable(v, 60) })) },
            { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: t.boton }] }
          ]
        };
      })
    }
  ];
}

/** Número para el registro: solo los últimos 4 dígitos. */
const telefonoOculto = (tel) => `•••${String(tel || '').replace(/\D/g, '').slice(-4)}`;

const esLimite = (error) => !!error && (CODIGOS_LIMITE.has(Number(error.codigoMeta)) || Number(error.status) === 429);

/**
 * Todo el envío. deps:
 *   perfil(uid) → users/{uid} | null
 *   productos(ids) → Map id → producto
 *   fotoPrincipal(producto) → src (data URL o https) | ''
 *   personas() → [persona]            compras() → [comprasBrillo]
 *   subirFoto(src) → mediaId (convierte a JPG y sube a WhatsApp)
 *   enviar({ para, plantilla, componentes }) → id del mensaje (lanza con status/codigoMeta)
 *   guardarRegistro(registro) → id
 *   esperar(ms), ahora()
 */
async function enviarPiezasNuevas({ uid, data }, deps) {
  const perfil = uid ? await deps.perfil(uid) : null;
  if (!uid) throw new ErrorPiezas('unauthenticated', 'Inicia sesión de nuevo.');
  if (!puedeEnviar(perfil)) throw new ErrorPiezas('permission-denied', 'Solo Staff, Encargado o Administración pueden mandar avisos de piezas nuevas.');

  const ids = data && data.productoIds;
  const errIds = errorProductoIds(ids);
  if (errIds) throw new ErrorPiezas('invalid-argument', errIds);
  const audiencia = data && data.audiencia;
  if (!AUDIENCIAS.includes(audiencia)) throw new ErrorPiezas('invalid-argument', `Audiencia no válida. Usa: ${AUDIENCIAS.join(', ')}.`);

  const productos = await deps.productos(ids);
  const piezas = [];
  for (const id of ids) {
    const producto = productos.get(id);
    const foto = producto ? await deps.fotoPrincipal(producto) : '';
    const motivo = motivoPiezaInvalida(producto, foto);
    if (motivo) throw new ErrorPiezas('failed-precondition', `La pieza ${producto && producto.nombre ? `"${producto.nombre}" (${id})` : id} ${motivo}.`);
    piezas.push({ producto: { ...producto, id }, foto });
  }

  const ahora = deps.ahora ? deps.ahora() : Date.now();
  const necesitaCompras = audiencia === 'compraron30' || audiencia === 'compraron60';
  const lista = destinatarios(await deps.personas(), audiencia, { compras: necesitaCompras ? await deps.compras() : [], ahora });
  if (data.soloContar === true) return { destinatarios: lista.length };
  if (!lista.length) throw new ErrorPiezas('failed-precondition', 'No hay a quién mandarlo con esa audiencia.');

  // Una sola subida de cada foto por envío.
  for (const pz of piezas) pz.mediaId = await deps.subirFoto(pz.foto);

  const plantilla = ids.length === 5 ? 'mw_piezas_nuevas_5' : 'mw_piezas_nuevas_10';
  let enviados = 0;
  const fallidos = [];
  let detenido = null;
  for (let i = 0; i < lista.length; i++) {
    const persona = lista[i];
    try {
      await deps.enviar({ para: numeroWhatsapp(persona.telefono), plantilla, componentes: componentesCarrusel({ persona, piezas }) });
      enviados++;
    } catch (error) {
      if (esLimite(error)) {
        detenido = { motivo: 'Meta pidió esperar (límite de envío)', faltaron: lista.length - i };
        break;
      }
      fallidos.push({ personaId: String(persona.id), telefono: telefonoOculto(persona.telefono), motivo: String((error && error.message) || error).slice(0, 200) });
    }
    if (i < lista.length - 1 && deps.esperar) await deps.esperar(PAUSA_ENTRE_MENSAJES_MS);
  }

  const registro = {
    por: { uid, nombre: String(perfil.nombre || perfil.usuario || '') },
    rol: perfil.rol,
    fecha: new Date(ahora).toISOString(),
    productoIds: ids,
    audiencia,
    plantilla,
    destinatarios: lista.length,
    enviados,
    fallidos,
    ...(detenido ? { detenido } : {})
  };
  const id = await deps.guardarRegistro(registro);
  return { id, ...registro };
}

module.exports = {
  AUDIENCIAS, ROLES_PUEDEN_ENVIAR, ErrorPiezas, puedeEnviar, errorProductoIds, existencia, precioParaTi,
  motivoPiezaInvalida, destinatarios, compraronDesde, fechaHaceDias, datosTarjeta, componentesCarrusel,
  primerNombre, telefonoOculto, esLimite, enviarPiezasNuevas
};
