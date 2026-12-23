// MW JOYERÍA — Existencias, apartados y pedidos de la e/l EN EL SERVIDOR.
//
// Antes el celular de la e/l descontaba y regresaba la existencia
// (productos.variantes y catalogoResumen) y creaba sus pedidos con el
// precio que mandaba su aparato. Ahora lo hacen estas funciones, con la
// sesión revisada (users/{uid} de una e/l activa) y que sea la dueña:
//
//   apartarPieza            agrega una pieza a SU ventana (nueva o existente)
//   quitarDeApartado        quita piezas activas de SU ventana
//   cambiarVarianteApartado cambia la variante de una pieza activa
//   crearPedido             crea el pedido del carrito con precios del catálogo
//   cancelarPedido          cancela SU pedido antes de pagar
//   liberarPedidosVencidos  rechazados sin otro comprobante a tiempo → vencido
//
// Cada una mueve la existencia en productos + catalogoResumen +
// brilloMovimientosStock y escribe la ventana o el pedido en UNA sola
// transacción: dos e/l pidiendo la última pieza al mismo tiempo, solo una
// gana. El precio SIEMPRE sale del producto en Firestore (lo que mande el
// celular se ignora). El personal interno (Staff/Encargado/Admin) y BRILLO
// siguen escribiendo directo (las reglas se los permiten).
//
// Los "manejadores" reciben (db, uid, data) para probarlos en el emulador
// sin el envoltorio de onCall (ver stock-pedidos.test.js).
const { FieldPath } = require('firebase-admin/firestore');

class ErrorMW extends Error {
  constructor(code, message, extra) { super(message); this.code = code; this.extra = extra; }
}

const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
/** Precio de emprendedora/líder: igual que precioConDescuento (js/catalogo-variantes-modelo.js). */
const precioEL = p => r2((Number(p.precioEtiqueta) || 0) * (1 - (Number(p.descuento) || 0) / 100));
const etiquetaVariante = v => [v && v.color, v && v.talla].filter(Boolean).join(' · ') || 'Única';
const hoyTienda = (fecha) => {
  try { return new Date(fecha || Date.now()).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }); }
  catch (e) { return new Date(fecha || Date.now()).toISOString().slice(0, 10); }
};
const texto = (v, max = 300) => String(v == null ? '' : v).trim().slice(0, max);
const ROLES_EL = ['emprendedora', 'lider'];

/** La e/l que llama: { personaId, nombre }. Solo cuentas de e/l activas. */
async function personaQueLlama(db, uid) {
  if (!uid) throw new ErrorMW('unauthenticated', 'Inicia sesión de nuevo.');
  const u = await db.collection('users').doc(uid).get();
  const perfil = u.exists ? u.data() : null;
  if (!perfil || !ROLES_EL.includes(perfil.rol) || perfil.activa === false || !perfil.personaId) {
    throw new ErrorMW('permission-denied', 'Esta acción es solo para cuentas de emprendedora o líder.');
  }
  return { personaId: String(perfil.personaId), nombrePerfil: String(perfil.nombre || '') };
}

// ------------------------------------------------------------ catálogo

/** Igual que parteResumenCatalogo (js/catalogo-firestore-sync.js). */
function parteResumen(productoId, partes) {
  const t = String(productoId);
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
  return 'p' + (h % partes);
}

/**
 * Lee (dentro de la transacción) los productos y las partes del resumen
 * que se van a tocar. Firestore pide leer todo antes de escribir.
 */
async function leerCatalogo(tx, db, productoIds) {
  const ids = [...new Set(productoIds.map(String))];
  const productos = new Map();
  for (const id of ids) {
    const s = await tx.get(db.collection('productos').doc(id));
    productos.set(id, s.exists ? s.data() : null);
  }
  const meta = await tx.get(db.collection('catalogoMeta').doc('resumen'));
  const partes = meta.exists ? Number(meta.data().partes) || 0 : 0;
  const resumen = new Map(); // productoId → ref de la parte (solo si el producto está ahí)
  if (partes) {
    const porParte = new Map();
    ids.forEach(id => { const p = parteResumen(id, partes); porParte.set(p, [...(porParte.get(p) || []), id]); });
    for (const [parte, deEsta] of porParte) {
      const ref = db.collection('catalogoResumen').doc(parte);
      const s = await tx.get(ref);
      const enParte = s.exists ? (s.data().productos || {}) : {};
      deEsta.forEach(id => { if (enParte[id]) resumen.set(id, ref); });
    }
  }
  return { productos, resumen };
}

/**
 * Aplica los cambios de existencia { productoId, varianteId, delta } sobre
 * lo leído. Si alguna variante no alcanza, lanza el error de "ya no hay"
 * (con la pieza) sin escribir nada.
 */
function calcularExistencias(cat, cambios) {
  const nuevas = new Map(); // productoId → variantes nuevas
  const movimientos = [];
  for (const c of cambios) {
    const id = String(c.productoId);
    const datos = cat.productos.get(id);
    if (!datos) throw new ErrorMW('failed-precondition', 'Ese producto ya no existe en el catálogo.', { piezaId: c.piezaId });
    const variantes = nuevas.get(id) || (Array.isArray(datos.variantes) ? datos.variantes.map(v => ({ ...v })) : []);
    const v = variantes.find(x => x.id === c.varianteId);
    if (!v) throw new ErrorMW('failed-precondition', 'Esa variante ya no existe en el catálogo.', { piezaId: c.piezaId });
    const antes = Number(v.stock) || 0;
    if (c.delta < 0 && antes + c.delta < 0) {
      throw new ErrorMW('failed-precondition', `Ya no hay existencia de ${datos.nombre || 'esa pieza'} (${etiquetaVariante(v)}).`, { piezaId: c.piezaId });
    }
    v.stock = antes + c.delta;
    nuevas.set(id, variantes);
    movimientos.push({ id, varianteId: c.varianteId, datos, variante: v, cantidad: c.delta, antes });
  }
  return { nuevas, movimientos };
}

function escribirExistencias(tx, db, cat, calc, quien) {
  const ahora = new Date();
  calc.nuevas.forEach((variantes, id) => {
    const disponible = variantes.some(v => (Number(v.stock) || 0) > 0);
    tx.update(db.collection('productos').doc(id), { variantes, disponible });
    const ref = cat.resumen.get(id);
    if (ref) tx.update(ref, new FieldPath('productos', id, 'variantes'), variantes, new FieldPath('productos', id, 'disponible'), disponible);
  });
  calc.movimientos.forEach((m, i) => {
    tx.set(db.collection('brilloMovimientosStock').doc(`${ahora.getTime()}_${m.id}_${m.varianteId}_${i}_${Math.random().toString(36).slice(2, 7)}`), {
      productoId: m.id, varianteId: String(m.varianteId), producto: String(m.datos.nombre || ''), variante: etiquetaVariante(m.variante),
      codigo: String(m.datos.codigo || ''), tipo: m.cantidad < 0 ? 'apartado' : 'cancelacion_apartado', cantidad: m.cantidad,
      antes: m.antes, despues: m.antes + m.cantidad, nota: 'Desde la página (servidor)', por: quien, fecha: ahora.toISOString()
    });
  });
}

// ------------------------------------------------------------ apartados

const auditoria = (textoAud, usuario) => ({ texto: textoAud, usuario: usuario || 'Sistema', fecha: new Date().toISOString() });

async function leerVentanaPropia(tx, db, ventanaId, personaId, ventanaNueva) {
  if (!ventanaId || !/^[A-Za-z0-9_-]{1,120}$/.test(String(ventanaId))) throw new ErrorMW('invalid-argument', 'Falta el pedido.');
  const ref = db.collection('ventanasApartado').doc(String(ventanaId));
  const s = await tx.get(ref);
  if (s.exists) {
    const v = s.data();
    if (String(v.usuarioId) !== personaId) throw new ErrorMW('permission-denied', 'Ese pedido no es tuyo.');
    return { ref, ventana: { ...v, id: s.id }, nueva: false };
  }
  // Ventana nueva (la arma la página con abrirVentanaApartado): debe ser suya y sin piezas.
  if (!ventanaNueva || String(ventanaNueva.id) !== String(ventanaId) || String(ventanaNueva.usuarioId) !== personaId) {
    throw new ErrorMW('not-found', 'Ese pedido ya no existe. Vuelve a cargar la página.');
  }
  return { ref, ventana: { ...ventanaNueva, apartados: [], auditoria: Array.isArray(ventanaNueva.auditoria) ? ventanaNueva.auditoria : [] }, nueva: true };
}

/**
 * Agrega UNA pieza a su ventana. data: { ventanaId, ventanaNueva?, pieza: { id, productoId, varianteId, ... } }.
 * Precio, precio etiqueta, material y nombre salen del producto.
 */
async function apartarPieza(db, uid, data = {}) {
  const yo = await personaQueLlama(db, uid);
  const p = data.pieza || {};
  if (!p.productoId || !p.varianteId || !p.id) throw new ErrorMW('invalid-argument', 'Falta la pieza.');
  return db.runTransaction(async tx => {
    const { ref, ventana } = await leerVentanaPropia(tx, db, data.ventanaId, yo.personaId, data.ventanaNueva);
    if (['cerrada', 'vencida', 'cancelada'].includes(ventana.estado)) throw new ErrorMW('failed-precondition', 'Este pedido ya no admite piezas nuevas.');
    const apartados = Array.isArray(ventana.apartados) ? ventana.apartados : [];
    if (apartados.some(x => x.id === p.id)) throw new ErrorMW('already-exists', 'Esa pieza ya está en tu pedido.');
    const cat = await leerCatalogo(tx, db, [p.productoId]);
    const calc = calcularExistencias(cat, [{ productoId: p.productoId, varianteId: p.varianteId, delta: -1, piezaId: p.id }]);
    const prod = cat.productos.get(String(p.productoId));
    const variante = (prod.variantes || []).find(v => v.id === p.varianteId);
    const total = precioEL(prod);
    const pieza = {
      ...p,
      id: texto(p.id, 120), productoId: String(p.productoId), varianteId: String(p.varianteId),
      producto: String(prod.nombre || p.producto || ''), variante: etiquetaVariante(variante), colorOro: String(prod.colorOro || ''),
      material: prod.material || null, precioEtiqueta: Number(prod.precioEtiqueta) || null,
      precio: total, total, pagos: [], saldo: total, estado: 'activa', fechaSolicitud: new Date().toISOString()
    };
    const nueva = { ...ventana, apartados: [...apartados, pieza], auditoria: [...(ventana.auditoria || []), auditoria(`Pieza agregada: ${pieza.producto}`, null)] };
    delete nueva.id;
    escribirExistencias(tx, db, cat, calc, ventana.usuarioNombre || yo.nombrePerfil);
    tx.set(ref, nueva);
    return { ok: true, ventana: { ...nueva, id: ref.id }, pieza };
  });
}

/** Quita piezas ACTIVAS de su ventana y regresa su existencia. data: { ventanaId, piezaIds, cambioCliente? } */
async function quitarDeApartado(db, uid, data = {}) {
  const yo = await personaQueLlama(db, uid);
  const ids = Array.isArray(data.piezaIds) ? data.piezaIds.map(String).slice(0, 100) : [];
  if (!ids.length) throw new ErrorMW('invalid-argument', 'Elige qué pieza quitar.');
  return db.runTransaction(async tx => {
    const { ref, ventana, nueva: esNueva } = await leerVentanaPropia(tx, db, data.ventanaId, yo.personaId, null);
    if (esNueva) throw new ErrorMW('not-found', 'Ese pedido ya no existe.');
    const quitar = (ventana.apartados || []).filter(x => ids.includes(x.id) && x.estado === 'activa');
    if (!quitar.length) throw new ErrorMW('failed-precondition', 'Esas piezas ya no están activas en tu pedido.');
    const cat = await leerCatalogo(tx, db, quitar.filter(x => x.productoId && x.varianteId).map(x => x.productoId));
    const cambios = quitar.filter(x => x.productoId && x.varianteId && cat.productos.get(String(x.productoId)))
      .filter(x => (cat.productos.get(String(x.productoId)).variantes || []).some(v => v.id === x.varianteId))
      .map(x => ({ productoId: x.productoId, varianteId: x.varianteId, delta: 1, piezaId: x.id }));
    const calc = calcularExistencias(cat, cambios);
    const fecha = new Date().toISOString();
    const apartados = ventana.apartados.map(x => (ids.includes(x.id) && x.estado === 'activa'
      ? { ...x, estado: 'cancelada', cancelacion: { motivo: 'La quitaste tú', fecha, propia: true } } : x));
    const nueva = { ...ventana, apartados };
    if (data.cambioCliente) nueva.cambioClienteSinRevisar = { texto: texto(data.cambioCliente), fecha };
    delete nueva.id;
    escribirExistencias(tx, db, cat, calc, ventana.usuarioNombre || yo.nombrePerfil);
    tx.set(ref, nueva);
    return { ok: true, ventana: { ...nueva, id: ref.id }, quitadas: quitar.length };
  });
}

/** Cambia la variante de una pieza activa: aparta la nueva y regresa la anterior. data: { ventanaId, piezaId, varianteId } */
async function cambiarVarianteApartado(db, uid, data = {}) {
  const yo = await personaQueLlama(db, uid);
  return db.runTransaction(async tx => {
    const { ref, ventana, nueva: esNueva } = await leerVentanaPropia(tx, db, data.ventanaId, yo.personaId, null);
    if (esNueva) throw new ErrorMW('not-found', 'Ese pedido ya no existe.');
    const pieza = (ventana.apartados || []).find(x => x.id === String(data.piezaId) && x.estado === 'activa');
    if (!pieza || !pieza.productoId) throw new ErrorMW('failed-precondition', 'Esa pieza ya no está activa en tu pedido.');
    if (pieza.varianteId === data.varianteId) return { ok: true, ventana: { ...ventana }, etiqueta: pieza.variante };
    const cat = await leerCatalogo(tx, db, [pieza.productoId]);
    const calc = calcularExistencias(cat, [
      { productoId: pieza.productoId, varianteId: String(data.varianteId), delta: -1, piezaId: pieza.id },
      { productoId: pieza.productoId, varianteId: pieza.varianteId, delta: 1, piezaId: pieza.id }
    ]);
    const variante = (cat.productos.get(String(pieza.productoId)).variantes || []).find(v => v.id === data.varianteId);
    const etiqueta = etiquetaVariante(variante);
    const fecha = new Date().toISOString();
    const apartados = ventana.apartados.map(x => (x.id === pieza.id ? { ...x, varianteId: String(data.varianteId), variante: etiqueta } : x));
    const nueva = { ...ventana, apartados, cambioClienteSinRevisar: { texto: `Cambió "${pieza.producto}" de ${pieza.variante} a ${etiqueta}`, fecha } };
    delete nueva.id;
    escribirExistencias(tx, db, cat, calc, ventana.usuarioNombre || yo.nombrePerfil);
    tx.set(ref, nueva);
    return { ok: true, ventana: { ...nueva, id: ref.id }, etiqueta };
  });
}

// ------------------------------------------------------------ pedidos del carrito

/** Valor vigente de Configuración (configuracionVersiones), igual que obtenerValorVigente. */
async function valorVigente(db, tipo, parametro) {
  const hoy = hoyTienda();
  const s = await db.collection('configuracionVersiones').where('tipo', '==', tipo).where('parametro', '==', parametro).get();
  const v = s.docs.map(d => d.data()).find(x => String(x.vigenteDesde || '') <= hoy && (!x.vigenteHasta || hoy < x.vigenteHasta));
  return v ? v.valor : undefined;
}

/** Igual que calcularEnvioPedido (js/pedidos-modelo.js). */
async function envioPedido(db, categoria, subtotal) {
  if (categoria !== 'foranea') return { envio: 0, gratis: false, sinConfigurar: false };
  const gratisDesde = await valorVigente(db, 'pedidos', 'envio_gratis_desde');
  if (subtotal >= (typeof gratisDesde === 'number' && gratisDesde > 0 ? gratisDesde : 4000)) return { envio: 0, gratis: true, sinConfigurar: false };
  const costo = await valorVigente(db, 'pedidos', 'envio_foranea');
  const c = typeof costo === 'number' && costo >= 0 ? costo : null;
  return { envio: c || 0, gratis: false, sinConfigurar: c === null };
}

const idPedido = () => `PG-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

/**
 * Pedido del carrito. data: { piezas: [{ id, productoId, varianteId }] }.
 * Precios y total con el producto de Firestore; si alguna ya no tiene
 * existencia, no se crea nada (error con piezaId).
 */
async function crearPedido(db, uid, data = {}) {
  const yo = await personaQueLlama(db, uid);
  const piezasIn = Array.isArray(data.piezas) ? data.piezas.slice(0, 100) : [];
  if (!piezasIn.length) throw new ErrorMW('invalid-argument', 'Tu carrito está vacío.');
  if (piezasIn.some(p => !p || !p.productoId || !p.varianteId)) throw new ErrorMW('invalid-argument', 'Hay una pieza sin producto.');
  const personaDoc = await db.collection('personas').doc(yo.personaId).get();
  const persona = personaDoc.exists ? personaDoc.data() : {};
  const categoria = persona.categoria === 'foranea' ? 'foranea' : (persona.categoria || 'normal');
  const nombre = [persona.nombre, persona.apellidos].filter(Boolean).join(' ').trim() || yo.nombrePerfil;
  const id = idPedido();
  return db.runTransaction(async tx => {
    const cat = await leerCatalogo(tx, db, piezasIn.map(p => p.productoId));
    const calc = calcularExistencias(cat, piezasIn.map(p => ({ productoId: p.productoId, varianteId: p.varianteId, delta: -1, piezaId: p.id })));
    const piezas = piezasIn.map(p => {
      const prod = cat.productos.get(String(p.productoId));
      const v = (prod.variantes || []).find(x => x.id === p.varianteId);
      return {
        id: texto(p.id, 120) || `${p.productoId}-${p.varianteId}`, productoId: String(p.productoId), varianteId: String(p.varianteId),
        producto: String(prod.nombre || ''), variante: etiquetaVariante(v), colorOro: String(prod.colorOro || ''), material: String(prod.material || ''),
        categoria: String(prod.categoria || ''), codigo: String(prod.codigo || ''), precioEtiqueta: Number(prod.precioEtiqueta) || 0, total: precioEL(prod)
      };
    });
    const subtotal = r2(piezas.reduce((s, p) => s + p.total, 0));
    const envio = await envioPedido(db, categoria, subtotal);
    const ahora = new Date().toISOString();
    const pedido = {
      id, personaId: yo.personaId, personaNombre: nombre, usuario: String(persona.usuario || ''), tipoPersona: persona.tipo === 'lider' ? 'lider' : 'emprendedora',
      telefono: String(persona.telefono || ''), categoria, origen: 'carrito', piezas, subtotal,
      envio: envio.envio, envioGratis: envio.gratis, envioPorConfirmar: envio.sinConfigurar, total: r2(subtotal + envio.envio),
      estado: 'esperando_bolsita',
      historial: [{ estado: 'esperando_bolsita', por: nombre, rol: 'emprendedora_lider', en: ahora, nota: 'Piezas reservadas desde el carrito' }],
      dia: hoyTienda(), creadoEn: ahora, actualizadoEn: ahora
    };
    escribirExistencias(tx, db, cat, calc, nombre);
    tx.set(db.collection('pedidosPagados').doc(id), pedido);
    return { ok: true, pedido };
  });
}

const ESTADOS_CANCELABLES = ['esperando_bolsita', 'pago_disponible', 'rechazado'];
const cancelable = p => !!p && p.origen === 'carrito' && !p.venta && ESTADOS_CANCELABLES.includes(p.estado);
/** Piezas que regresan al catálogo (menos las que en bolsita resultó que no teníamos). */
const piezasQueRegresan = p => (p.piezas || []).filter(x => x.productoId && x.varianteId && !(x.bolsita && x.bolsita.estado === 'no'));

async function regresarPiezasTx(tx, db, piezas) {
  const cat = await leerCatalogo(tx, db, piezas.map(x => x.productoId));
  const cambios = piezas.filter(x => cat.productos.get(String(x.productoId)) && (cat.productos.get(String(x.productoId)).variantes || []).some(v => v.id === x.varianteId))
    .map(x => ({ productoId: x.productoId, varianteId: x.varianteId, delta: 1, piezaId: x.id }));
  return { cat, calc: calcularExistencias(cat, cambios) };
}

/** La e/l cancela SU pedido antes de pagar. data: { pedidoId, motivo } */
async function cancelarPedido(db, uid, data = {}) {
  const yo = await personaQueLlama(db, uid);
  const ref = db.collection('pedidosPagados').doc(texto(data.pedidoId, 120) || '-');
  return db.runTransaction(async tx => {
    const s = await tx.get(ref);
    if (!s.exists) throw new ErrorMW('not-found', 'Ese pedido ya no existe.');
    const p = s.data();
    if (String(p.personaId) !== yo.personaId) throw new ErrorMW('permission-denied', 'Ese pedido no es tuyo.');
    if (!cancelable(p)) throw new ErrorMW('failed-precondition', 'Este pedido ya no se puede cancelar desde aquí. Si ya pagaste, pídelo a la tienda.');
    const piezas = piezasQueRegresan(p);
    const { cat, calc } = await regresarPiezasTx(tx, db, piezas);
    const ahora = new Date().toISOString();
    const nota = texto(data.motivo, 200) || 'Lo canceló ella misma';
    const por = p.personaNombre || yo.nombrePerfil;
    escribirExistencias(tx, db, cat, calc, por);
    tx.update(ref, {
      estado: 'cancelado',
      cancelacion: { motivo: nota, por, rol: 'emprendedora_lider', en: ahora, abono: 0 },
      historial: [...(p.historial || []), { estado: 'cancelado', por, rol: 'emprendedora_lider', en: ahora, nota }],
      actualizadoEn: ahora
    });
    return { ok: true, piezas: piezas.length };
  });
}

/** Igual que pedidoRechazoVencido (js/pedidos-modelo.js). */
const rechazoVencido = p => p.estado === 'rechazado' && p.rechazo && hoyTienda() > (p.rechazo.plazo || hoyTienda(p.rechazo.en));

/** Sus pedidos rechazados sin otro comprobante a tiempo: vencen y las piezas regresan. */
async function liberarPedidosVencidos(db, uid) {
  const yo = await personaQueLlama(db, uid);
  const s = await db.collection('pedidosPagados').where('personaId', '==', yo.personaId).where('estado', '==', 'rechazado').get();
  let liberados = 0;
  for (const d of s.docs.filter(x => rechazoVencido(x.data()))) {
    const ok = await db.runTransaction(async tx => {
      const actual = await tx.get(d.ref);
      if (!actual.exists || !rechazoVencido(actual.data())) return false;
      const p = actual.data();
      const { cat, calc } = await regresarPiezasTx(tx, db, piezasQueRegresan(p));
      const ahora = new Date().toISOString();
      escribirExistencias(tx, db, cat, calc, 'Sistema');
      tx.update(d.ref, { estado: 'vencido', historial: [...(p.historial || []), { estado: 'vencido', por: 'Sistema', rol: '', en: ahora, nota: 'No llegó otro comprobante a tiempo' }], actualizadoEn: ahora });
      return true;
    });
    if (ok) liberados++;
  }
  return { ok: true, liberados };
}

module.exports = {
  ErrorMW, precioEL, parteResumen,
  apartarPieza, quitarDeApartado, cambiarVarianteApartado, crearPedido, cancelarPedido, liberarPedidosVencidos
};
