// MW JOYERÍA — Repositorio de Catálogo (Fase 2: Firebase)
//
// Punto único de lectura/escritura para TODO lo que hoy comparte la
// clave localStorage "mw_staff_catalogo_demo": el catálogo de mayoreo
// público (catalogo.js), las 3 páginas de gestión
// (staff/encargado/admin-catalogo.js) y el descuento/restauración de
// stock que usa Apartados (obtenerCatalogoStaffStorage/
// guardarCatalogoStaffStorage en catalogo-variantes-modelo.js).
//
// Se carga DESPUÉS de js/firebase-init.js y del *-catalogo-ejemplo.js
// de cada página (para tener la semilla de respaldo si hace falta) y
// ANTES de catalogo-variantes-modelo.js y de cualquier controlador de
// catálogo — ver el <script> de cada página.
//
// Los consumidores siguen leyendo de forma SÍNCRONA (misma API de
// siempre) contra `CATALOGO_CACHE`, un arreglo en memoria que este
// archivo llena de forma asíncrona apenas se carga (desde Firestore si
// hay config real, si no desde localStorage igual que siempre). Cada
// página espera una vez la promesa `catalogoRepoListo` antes de su
// primer render — igual que ya hace solicitudes-modelo.js con sus
// consultas — así nunca se pinta con el arreglo todavía vacío.
//
// Nota (DUP-01 y DUP-02 de la auditoría, ya corregidos): llegó a haber
// DOS semillas distintas con el mismo nombre CATALOGO_EJEMPLO —catalogo-
// productos-ejemplo.js (catálogo público, forma antigua sin variantes)
// y staff-catalogo-ejemplo.js (gestión Staff/Encargado/Admin, ya en
// forma de variantes)— y admin-portal.html era la única página que
// todavía cargaba la antigua, con su propio conteo leído directo de
// localStorage en vez de esperar a `catalogoRepoListo`. Ahora las 11
// páginas que usan catálogo cargan la MISMA semilla
// (staff-catalogo-ejemplo.js) antes de este archivo, así que si
// Firestore arranca vacío, cualquiera que sea la primera página
// visitada siembra la colección "productos" con la misma forma.
// catalogo-productos-ejemplo.js se eliminó del proyecto al quedar sin
// ninguna página que lo cargara.

const CATALOGO_STORAGE_KEY = 'mw_staff_catalogo_demo';
const CATALOGO_COLECCION_FIRESTORE = 'productos';
const CATALOGO_META_COLECCION = 'catalogoMeta';
const CATALOGO_META_DOC_ID = 'estado';

// Resumen del catálogo (ver "RESUMEN DEL CATÁLOGO" abajo).
const CATALOGO_RESUMEN_COLECCION = 'catalogoResumen';
const CATALOGO_RESUMEN_META_DOC_ID = 'resumen';
const CATALOGO_RESUMEN_PARTES_MIN = 10;
const CATALOGO_RESUMEN_BYTES_POR_PARTE = 400000; // cada documento de Firestore admite ~1 MB

// Campos de foto: nunca van en `productos` ni en el resumen — las fotos
// viven en productosFotos/productosMiniaturas (ver "FOTOS DE PRODUCTO"
// en js/catalogo-variantes-modelo.js). `fotosEditadas` lo pone el
// formulario de producto cuando se guardó la galería.
const CAMPOS_FOTO_PRODUCTO = ['galeria', 'imagen', 'fotosEditadas'];
const MINIATURA_LADO_MAX = 360; // px
const MINIATURA_CALIDAD = 0.7;

let CATALOGO_CACHE = [];

// Opción A acordada para convivir con BRILLO MW (el sistema de caja e
// inventario, repositorio brillomw), que también agrega y edita
// productos en esta misma colección: esta página ya NO reescribe el
// catálogo completo en cada guardado. Recuerda cómo estaba cada producto
// en el servidor la última vez que lo leyó o lo guardó (aquí, como texto
// con las claves ordenadas) y en cada guardado:
// - escribe SOLO los productos que cambiaron en esta página;
// - borra SOLO los que esta página tenía y ya no están (eliminados aquí);
// - NUNCA toca un producto que no conoce (por ejemplo, uno que BRILLO
//   agregó después de que se abrió esta página).
// Así un guardado de aquí no deshace ni borra lo que se hizo en BRILLO.
let _catalogoEnServidor = new Map();

// fotosIds de cada producto según el servidor — el resto de la página
// trabaja con copias que pueden no traerlo (ver productoLigero).
const _fotosIdsEnServidor = new Map();

// { partes, generadoEn } si el resumen del catálogo ya existe.
let _resumenCatalogo = null;
// Productos que vienen en el resumen que leyó esta página.
let _idsEnResumen = new Set();

function _hayFuncionesFotos() {
  return typeof _galeriasProducto !== 'undefined';
}

// El producto tal como se guarda en `productos` y en el resumen: sin
// fotos, con los ids de su galería.
function productoLigero(producto) {
  const ligero = {};
  Object.keys(producto).forEach((campo) => {
    if (!CAMPOS_FOTO_PRODUCTO.includes(campo) && producto[campo] !== undefined) ligero[campo] = producto[campo];
  });
  const id = String(producto.id);
  if (producto.fotosEditadas && Array.isArray(producto.galeria)) ligero.fotosIds = producto.galeria.map(f => f.id);
  else if (_fotosIdsEnServidor.has(id)) ligero.fotosIds = _fotosIdsEnServidor.get(id);
  return ligero;
}

function _recordarCatalogoEnServidor(productos) {
  productos.forEach((p) => {
    const id = String(p.id);
    if (Array.isArray(p.fotosIds)) _fotosIdsEnServidor.set(id, p.fotosIds);
    // Fotos que todavía vienen dentro del documento: ya están en memoria.
    if (_hayFuncionesFotos() && !_galeriasProducto.has(id)) {
      const embebidas = fotosEmbebidasProducto(p);
      if (embebidas.length) _galeriasProducto.set(id, embebidas);
    }
  });
  _catalogoEnServidor = new Map(productos.map(p => [String(p.id), textoEstableFirestore(productoLigero(p))]));
}

function catalogoSemillaLocal() {
  return (typeof CATALOGO_EJEMPLO !== 'undefined' ? CATALOGO_EJEMPLO : []).map(p => ({ ...p }));
}

function catalogoDesdeLocalStorage() {
  try {
    const guardado = JSON.parse(localStorage.getItem(CATALOGO_STORAGE_KEY));
    if (Array.isArray(guardado)) return guardado;
  } catch (error) {
    // sigue abajo
  }
  return catalogoSemillaLocal();
}

// Revisión de cuota de Firestore: "Mis apartados" de Emprendedora/Líder
// solo usa el catálogo para la foto/material de SUS piezas apartadas —
// antes leía el catálogo completo (con 3,000 piezas, 3,000 lecturas por
// visita). Ahí se leen solo esos productos, uno por uno. En cualquier
// otra página regresa null y se carga el catálogo completo como siempre.
async function _productosDeMisApartados() {
  if (!/\/portal\/(emprendedora|lider)\/(emprendedora|lider)-apartados(\.html)?$/.test(window.location.pathname)) return null;
  if (typeof apartadosRepoListo === 'undefined' || typeof obtenerVentanasApartado !== 'function') return null;
  await apartadosRepoListo;
  // En una pestaña nueva la sesión llega un momento después de cargar.
  const inicio = Date.now();
  while (!(typeof obtenerSesionActiva === 'function' && obtenerSesionActiva()) && Date.now() - inicio < 15000) {
    await new Promise(r => setTimeout(r, 150));
  }
  const miId = typeof obtenerIdPersonaActualPortal === 'function' ? obtenerIdPersonaActualPortal() : null;
  const ids = new Set();
  obtenerVentanasApartado()
    .filter(v => v.usuarioId === miId)
    .forEach(v => (v.apartados || []).forEach(p => { if (p.productoId) ids.add(String(p.productoId)); }));
  // Y las de su CARRITO (js/pedidos-modelo.js): sin esto, Mi pedido no
  // encontraba esos productos y marcaba todo el carrito "Ya no está
  // disponible" aunque sí hubiera existencia.
  if (miId) {
    try {
      const carrito = await dbFirestore.collection('carritos').doc(String(miId)).get();
      if (carrito.exists) (carrito.data().piezas || []).forEach(p => { if (p && p.productoId) ids.add(String(p.productoId)); });
    } catch (error) { /* sin carrito: solo lo apartado */ }
  }
  const docs = await Promise.all([...ids].map(id => dbFirestore.collection(CATALOGO_COLECCION_FIRESTORE).doc(id).get()));
  return docs.filter(d => d.exists).map(d => ({ ...d.data(), id: d.id }));
}

// Catálogo de Staff/Encargado/Admin: ahí sí se lee la colección completa
// (para editarla) y, de paso, se mantiene al día el resumen.
function _esPaginaGestionCatalogo() {
  return /\/portal\/(admin|encargado|staff)\/(admin|encargado|staff)-catalogo(\.html)?$/.test(window.location.pathname);
}

// Revisión completa del catálogo: como mucho una vez al día (la hace la
// primera persona de Staff/Encargado/Admin que abre su Catálogo).
const CATALOGO_REVISION_CADA_MS = 24 * 60 * 60 * 1000;
function _tocaRevisionCompletaCatalogo(resumen) {
  const t = Date.parse(resumen && resumen.generadoEn);
  return !Number.isFinite(t) || Date.now() - t > CATALOGO_REVISION_CADA_MS;
}

async function _leerCatalogoCompleto() {
  const snap = await dbFirestore.collection(CATALOGO_COLECCION_FIRESTORE).get();
  if (!snap.empty) return snap.docs.map(d => ({ ...d.data(), id: d.id }));
  // Colección vacía: puede ser la primera vez que este proyecto de
  // Firestore recibe catálogo, O alguien borró todo a propósito.
  // catalogoMeta/estado distingue los dos casos — solo se siembra
  // si ese marcador nunca se ha creado.
  const meta = await dbFirestore.collection(CATALOGO_META_COLECCION).doc(CATALOGO_META_DOC_ID).get();
  if (meta.exists) return [];
  const semilla = catalogoSemillaLocal();
  await guardarCatalogoRepo(semilla);
  return semilla;
}

async function cargarCatalogoRepo() {
  if (dbFirestore) {
    try {
      const soloSusPiezas = await _productosDeMisApartados();
      if (soloSusPiezas) {
        CATALOGO_CACHE = soloSusPiezas;
        _recordarCatalogoEnServidor(CATALOGO_CACHE);
        return CATALOGO_CACHE;
      }
      if (_esPaginaPublicaCatalogo()) {
        const publico = await _leerCatalogoPublico();
        if (publico) {
          CATALOGO_CACHE = publico;
          return CATALOGO_CACHE;
        }
        // Sin catálogo público todavía: el resumen, como antes.
      }
      if (_esPaginaGestionCatalogo()) {
        await _cargarMetaCatalogoPublicoParaEscribir();
        // Lo normal: leer el resumen (~12 lecturas). La lectura completa de
        // `productos` (una por producto) solo se hace si el resumen no
        // existe o lleva más de un día sin revisarse; esa revisión corrige
        // el resumen y saca fotos que vengan dentro del producto.
        const resumenGestion = await _leerMetaResumenCatalogo();
        if (resumenGestion && !_tocaRevisionCompletaCatalogo(resumenGestion)) {
          _resumenCatalogo = resumenGestion;
          CATALOGO_CACHE = await _leerCatalogoDesdeResumen(resumenGestion);
          _recordarCatalogoEnServidor(CATALOGO_CACHE);
          return CATALOGO_CACHE;
        }
        const inicioLectura = new Date().toISOString();
        CATALOGO_CACHE = await _leerCatalogoCompleto();
        _recordarCatalogoEnServidor(CATALOGO_CACHE);
        // Sin esperar: la página se pinta ya; esto corre detrás.
        _optimizarCatalogoEnServidor(inicioLectura);
        return CATALOGO_CACHE;
      }
      const resumen = await _leerMetaResumenCatalogo();
      if (resumen) {
        _resumenCatalogo = resumen;
        CATALOGO_CACHE = await _leerCatalogoDesdeResumen(resumen);
      } else {
        // Todavía no hay resumen (nadie de Staff/Encargado/Admin ha
        // abierto su Catálogo desde este cambio): lectura completa.
        CATALOGO_CACHE = await _leerCatalogoCompleto();
      }
      _recordarCatalogoEnServidor(CATALOGO_CACHE);
    } catch (error) {
      // La consulta falló (reglas, red) — NO se rellena con lo que haya
      // en local: eso podría resucitar productos ya eliminados en otro
      // dispositivo (mismo problema ya corregido en cuentas-firestore-
      // sync.js / personas-firestore-sync.js / apartados-firestore-
      // sync.js). Se avisa y se deja vacío en vez de mostrar datos que
      // podrían estar mal.
      if (typeof mostrarToast === 'function') {
        mostrarToast('No se pudo cargar el catálogo desde el servidor. Revisa tu conexión y vuelve a cargar la página.');
      }
      CATALOGO_CACHE = [];
    }
  } else {
    CATALOGO_CACHE = catalogoDesdeLocalStorage();
    try { localStorage.setItem(CATALOGO_STORAGE_KEY, JSON.stringify(CATALOGO_CACHE)); } catch (error) { /* noop */ }
  }
  return CATALOGO_CACHE;
}

// ============================================================
// RESUMEN DEL CATÁLOGO
// ============================================================
//
// Cuota de Firestore: leer `productos` completo cuesta una lectura por
// producto (con miles de piezas, miles de lecturas en CADA visita al
// catálogo). El resumen guarda todos los productos (ya sin fotos)
// repartidos en unos pocos documentos — catalogoResumen/p0, p1, … — así
// que abrir el catálogo cuesta ~12 lecturas sin importar cuántas piezas
// haya. catalogoMeta/resumen dice en cuántas partes está y desde cuándo.
//
// Quién lo mantiene al día:
// - cada guardado de esta página (sincronizarCatalogoConFirestore);
// - cada apartado/cancelación (descontar/restaurarStockVariante, en la
//   misma transacción que la existencia);
// - el Catálogo de Staff/Encargado/Admin, que al abrirse lee
//   `productos` completo y corrige el resumen (_optimizarCatalogoEnServidor).
// BRILLO todavía escribe solo en `productos`: lo que agrega o edita
// (trae ultimaAccion.fecha) se suma al leer con una consulta de "lo
// nuevo desde generadoEn"; lo que vende o elimina se refleja la próxima
// vez que alguien abre el Catálogo de Staff/Encargado/Admin.

function parteResumenCatalogo(productoId, partes) {
  const texto = String(productoId);
  let hash = 0;
  for (let i = 0; i < texto.length; i++) hash = (hash * 31 + texto.charCodeAt(i)) >>> 0;
  return 'p' + (hash % (partes || _resumenCatalogo.partes));
}

function _rutaEnResumen(...campos) {
  return new firebase.firestore.FieldPath('productos', ...campos);
}

async function _leerMetaResumenCatalogo() {
  const doc = await dbFirestore.collection(CATALOGO_META_COLECCION).doc(CATALOGO_RESUMEN_META_DOC_ID).get();
  return doc.exists && doc.data().partes ? doc.data() : null;
}

async function _leerCatalogoDesdeResumen(resumen) {
  const partes = Array.from({ length: resumen.partes }, (_, i) => 'p' + i);
  const docs = await Promise.all(partes.map(p => dbFirestore.collection(CATALOGO_RESUMEN_COLECCION).doc(p).get()));
  const porId = new Map();
  docs.forEach((doc) => {
    if (!doc.exists) return;
    Object.entries(doc.data().productos || {}).forEach(([id, p]) => porId.set(id, { ...p, id }));
  });
  _idsEnResumen = new Set(porId.keys());
  // Lo agregado/editado (por ejemplo desde BRILLO) después de armar el resumen.
  if (resumen.generadoEn) {
    try {
      const snap = await dbFirestore.collection(CATALOGO_COLECCION_FIRESTORE)
        .where('ultimaAccion.fecha', '>', resumen.generadoEn).get();
      snap.docs.forEach(d => porId.set(d.id, { ...d.data(), id: d.id }));
    } catch (error) {
      // Sin esa consulta se muestra el resumen tal cual.
    }
  }
  // Mismo orden que daba la colección completa (por id).
  return [...porId.values()].sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
}

// Escribe (o borra, con ligero = null) un producto en su parte del resumen.
function _escribirEnResumen(lote, id, ligero) {
  if (!_resumenCatalogo) return;
  const ref = dbFirestore.collection(CATALOGO_RESUMEN_COLECCION).doc(parteResumenCatalogo(id));
  const valor = ligero === null ? firebase.firestore.FieldValue.delete() : ligero;
  lote.set(ref, { productos: { [id]: valor } }, { mergeFields: [_rutaEnResumen(id)] });
}

// Dentro de la transacción de existencia (descontar/restaurarStockVariante):
// refleja en el resumen el producto tal como quedó. Staff/Encargado/Admin
// escriben el producto completo; Emprendedora/Líder solo pueden tocar
// `variantes` de un producto que ya esté en el resumen (ver reglas de
// catalogoResumen en firestore.rules).
function escribirProductoEnResumenDesdeTransaccion(tx, productoId, datosProducto) {
  if (!_resumenCatalogo) return;
  const id = String(productoId);
  const ref = dbFirestore.collection(CATALOGO_RESUMEN_COLECCION).doc(parteResumenCatalogo(id));
  const sesion = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
  if (sesion && sesion.tipo === 'interna') {
    const valor = datosProducto ? productoLigero({ ...datosProducto, id }) : firebase.firestore.FieldValue.delete();
    tx.set(ref, { productos: { [id]: valor } }, { mergeFields: [_rutaEnResumen(id)] });
    _escribirEnCatalogoPublico(tx, id, datosProducto ? { ...datosProducto, id } : null);
    return;
  }
  if (!datosProducto || !_idsEnResumen.has(id)) return;
  tx.set(ref, { productos: { [id]: { variantes: datosProducto.variantes } }, ultimoCambio: id },
    { mergeFields: [_rutaEnResumen(id, 'variantes'), 'ultimoCambio'] });
}

// Miniatura (JPEG chico) de una foto en data URL. '' si no se pudo.
function _miniaturaDeFoto(src) {
  if (!src) return Promise.resolve('');
  if (!src.startsWith('data:')) return Promise.resolve(src); // ruta (fotos de ejemplo): ya es ligera
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve('');
    img.onload = () => {
      const escala = Math.min(1, MINIATURA_LADO_MAX / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * escala));
      canvas.height = Math.max(1, Math.round(img.height * escala));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      try { resolve(canvas.toDataURL('image/jpeg', MINIATURA_CALIDAD)); } catch (error) { resolve(''); }
    };
    img.src = src;
  });
}

// Lotes de escritura que no pasen del tamaño que acepta Firestore por envío.
function _crearLotesPorTamano() {
  const lotes = [];
  let actual = null;
  return {
    agregar(bytes, fn) {
      if (!actual || actual.ops >= 400 || actual.bytes + bytes > 3000000) {
        actual = { lote: dbFirestore.batch(), ops: 0, bytes: 0, alConfirmar: [] };
        lotes.push(actual);
      }
      actual.ops += fn(actual.lote);
      actual.bytes += bytes;
      return actual;
    },
    lotes
  };
}

// Corre al abrir el Catálogo de Staff/Encargado/Admin (cuenta interna,
// que es quien puede escribir fotos y resumen):
// 1. Saca las fotos que todavía vengan dentro de `productos` (todos los
//    productos de antes de este cambio, y los que agregue BRILLO) a
//    productosFotos + productosMiniaturas, y deja en el producto solo
//    `fotosIds`. Es de una sola vez por producto.
// 2. Corrige el resumen contra lo que se acaba de leer de `productos`.
async function _optimizarCatalogoEnServidor(inicioLectura) {
  if (!_hayFuncionesFotos()) return;
  try {
    await _sacarFotosDeProductos();
    await _reconstruirResumenCatalogo(inicioLectura);
  } catch (error) {
    console.warn('No se pudo optimizar el catálogo en el servidor:', error);
  }
}

async function _sacarFotosDeProductos() {
  const productos = dbFirestore.collection(CATALOGO_COLECCION_FIRESTORE);
  const fotos = dbFirestore.collection(FOTOS_PRODUCTO_COLECCION);
  const miniaturas = dbFirestore.collection(MINIATURAS_PRODUCTO_COLECCION);
  const borrar = firebase.firestore.FieldValue.delete;
  const lotes = _crearLotesPorTamano();
  let movidos = 0;

  const porMover = CATALOGO_CACHE.filter(p => fotosEmbebidasProducto(p).length).length;
  if (porMover > 20 && typeof mostrarToast === 'function') {
    mostrarToast(`Optimizando las fotos de ${porMover} productos para que el catálogo cargue rápido… deja esta página abierta unos minutos.`);
  }

  for (const p of CATALOGO_CACHE) {
    const id = String(p.id);
    const embebidas = fotosEmbebidasProducto(p);
    const traeCamposFoto = p.galeria !== undefined || p.imagen !== undefined;
    if (!embebidas.length) {
      // Sin fotos: se marca (fotosIds: []) para que nadie intente
      // descargarlas, y se quitan los campos de foto vacíos.
      if (Array.isArray(p.fotosIds) && !traeCamposFoto) continue;
      const cambios = traeCamposFoto ? { galeria: borrar(), imagen: borrar() } : {};
      if (!Array.isArray(p.fotosIds)) cambios.fotosIds = [];
      const fotosIds = Array.isArray(p.fotosIds) ? p.fotosIds : [];
      lotes.agregar(200, (lote) => { lote.update(productos.doc(id), cambios); return 1; })
        .alConfirmar.push(() => { delete p.galeria; delete p.imagen; p.fotosIds = fotosIds; });
      continue;
    }
    // Un producto ya optimizado al que BRILLO le agregó fotos: se suman
    // a las que ya tenía en productosFotos (BRILLO no las ve).
    let galeria = embebidas;
    if (Array.isArray(p.fotosIds) && p.fotosIds.length) {
      _galeriasProducto.delete(id);
      const previas = await cargarGaleriaProducto(id);
      const idsPrevios = new Set(previas.map(f => f.id));
      galeria = [...previas, ...embebidas.filter(f => !idsPrevios.has(f.id))];
    }
    const miniatura = await _miniaturaDeFoto(galeria[0].src);
    const fotosIds = galeria.map(f => f.id);
    const bytes = galeria.reduce((s, f) => s + String(f.src).length, 0) + miniatura.length;
    lotes.agregar(bytes, (lote) => {
      lote.set(fotos.doc(id), { galeria });
      lote.set(miniaturas.doc(id), { src: miniatura });
      lote.update(productos.doc(id), { galeria: borrar(), imagen: borrar(), fotosIds });
      return 3;
    }).alConfirmar.push(() => {
      _galeriasProducto.set(id, galeria);
      _miniaturasProducto.set(id, miniatura);
      delete p.galeria; delete p.imagen; p.fotosIds = fotosIds;
      movidos++;
    });
  }

  for (const { lote, alConfirmar } of lotes.lotes) {
    await lote.commit();
    alConfirmar.forEach((fn) => fn());
  }
  CATALOGO_CACHE.forEach((p) => {
    const id = String(p.id);
    if (Array.isArray(p.fotosIds)) _fotosIdsEnServidor.set(id, p.fotosIds);
    if (_catalogoEnServidor.has(id)) _catalogoEnServidor.set(id, textoEstableFirestore(productoLigero(p)));
  });
  if (movidos) console.info(`Catálogo: fotos de ${movidos} producto(s) separadas del producto.`);
  if (porMover > 20 && typeof mostrarToast === 'function') mostrarToast('Listo: catálogo optimizado.');
}

async function _reconstruirResumenCatalogo(inicioLectura) {
  const ligeros = new Map(CATALOGO_CACHE.map(p => [String(p.id), productoLigero(p)]));
  const bytes = [...ligeros.values()].reduce((s, p) => s + JSON.stringify(p).length, 0);
  const meta = await _leerMetaResumenCatalogo();
  const partes = Math.max(CATALOGO_RESUMEN_PARTES_MIN, Math.ceil(bytes / CATALOGO_RESUMEN_BYTES_POR_PARTE), (meta && meta.partes) || 0);

  const coleccion = dbFirestore.collection(CATALOGO_RESUMEN_COLECCION);
  const docs = await Promise.all(Array.from({ length: partes }, (_, i) => coleccion.doc('p' + i).get()));
  const actuales = new Map(docs.map(d => [d.id, d.exists ? (d.data().productos || {}) : {}]));

  // Diferencias por parte: lo que falta o cambió, y lo que sobra.
  const cambios = new Map(); // parte → Map(id → ligero | null)
  const anotar = (parte, id, valor) => {
    if (!cambios.has(parte)) cambios.set(parte, new Map());
    cambios.get(parte).set(id, valor);
  };
  ligeros.forEach((ligero, id) => {
    const parte = parteResumenCatalogo(id, partes);
    const actual = actuales.get(parte)[id];
    if (!actual || textoEstableFirestore(actual) !== textoEstableFirestore(ligero)) anotar(parte, id, ligero);
  });
  actuales.forEach((productos, parte) => {
    Object.keys(productos).forEach((id) => {
      if (!ligeros.has(id) || parteResumenCatalogo(id, partes) !== parte) anotar(parte, id, null);
    });
  });

  // Lo que ya estaba en el resumen y cambió se vuelve a leer justo antes
  // de escribir: un apartado hecho mientras esta página cargaba ya
  // descontó la existencia en el resumen y no se debe regresar.
  const releer = [];
  cambios.forEach((porId, parte) => porId.forEach((valor, id) => {
    if (valor && actuales.get(parte)[id]) releer.push(id);
  }));
  const frescos = await Promise.all(releer.map(id => dbFirestore.collection(CATALOGO_COLECCION_FIRESTORE).doc(id).get()));
  frescos.forEach((doc) => {
    const parte = parteResumenCatalogo(doc.id, partes);
    if (doc.exists) cambios.get(parte).set(doc.id, productoLigero({ ...doc.data(), id: doc.id }));
    else cambios.get(parte).set(doc.id, null);
  });

  const lote = dbFirestore.batch();
  cambios.forEach((porId, parte) => {
    const datos = { productos: {} };
    porId.forEach((valor, id) => { datos.productos[id] = valor === null ? firebase.firestore.FieldValue.delete() : valor; });
    lote.set(coleccion.doc(parte), datos, { mergeFields: [...porId.keys()].map(id => _rutaEnResumen(id)) });
  });
  const nuevaMeta = { partes, generadoEn: inicioLectura };
  lote.set(dbFirestore.collection(CATALOGO_META_COLECCION).doc(CATALOGO_RESUMEN_META_DOC_ID), nuevaMeta);
  await lote.commit();
  _resumenCatalogo = nuevaMeta;
  _idsEnResumen = new Set(ligeros.keys());
  // El catálogo público se rehace junto con el resumen (solo si ya existe).
  try { await regenerarCatalogoPublico(CATALOGO_CACHE); } catch (error) { console.warn('No se pudo rehacer el catálogo público:', error); }
}

// ============================================================
// CATÁLOGO PÚBLICO
// ============================================================
//
// catalogoResumen trae TODOS los productos con todos sus campos (~2.3 MB
// con 3,500 piezas) y las páginas públicas (catalogo-publico, catalogo-vivo,
// colecciones) solo muestran unas cientos. catalogoPublico/p0, p1… guarda
// SOLO las piezas que esas páginas muestran (mostrarEnCatalogo y con
// existencia) y SOLO los campos que usan — nunca ultimaAccion, fechaAlta,
// grupoAronium, costos ni la existencia exacta (cada variante disponible
// va con stock: 1). catalogoMeta/publico dice en cuántas partes está.
//
// Se mantiene en los mismos momentos que el resumen (guardados del
// catálogo, apartados/cancelaciones hechos por Staff/Encargado/Admin y la
// revisión diaria del Catálogo de gestión), pero SOLO si ya existe: se
// crea con el botón "Regenerar catálogo público" de Admin → Catálogo. Si
// no existe o está vacío, las páginas públicas leen el resumen como antes.
// Escritura solo para cuentas internas (ver firestore.rules).
//
// "Más recientes primero" sin fecha de alta: `orden` es solo la posición
// (1 = la más vieja) al regenerar; una pieza que entra después no trae
// `orden` y se pone primero (es la más nueva).
const CATALOGO_PUBLICO_COLECCION = 'catalogoPublico';
const CATALOGO_PUBLICO_META_DOC_ID = 'publico';
const CATALOGO_PUBLICO_BYTES_POR_PARTE = 250000;
// Campos que usan catalogo-publico.html, js/catalogo-vivo.js y js/colecciones.js.
const CAMPOS_PRODUCTO_PUBLICO = ['nombre', 'descripcion', 'categoria', 'subcategoria', 'material', 'colorOro', 'precioEtiqueta', 'codigo', 'disponible', 'fotosIds'];
const ORDEN_PRODUCTO_PUBLICO_NUEVO = Number.MAX_SAFE_INTEGER;

// { partes, generadoEn, total } si el catálogo público ya existe.
let _metaCatalogoPublico = null;

function _esPaginaPublicaCatalogo() {
  return /\/(catalogo-publico|catalogo-vivo|colecciones)(\.html)?$/.test(window.location.pathname);
}

function _variantesConExistencia(producto) {
  const variantes = Array.isArray(producto.variantes)
    ? producto.variantes
    : [{ id: 'unica', colorOro: producto.colorOro || '', talla: producto.talla || '', stock: producto.stock || 0 }];
  return variantes.filter(v => v && Number(v.stock) > 0);
}

// ¿La ven las páginas públicas? Las mismas que hoy filtran: se muestra en
// catálogo y tiene existencia (las agotadas no se pintan en ninguna).
function productoEsPublico(producto) {
  return !!producto && producto.mostrarEnCatalogo !== false && _variantesConExistencia(producto).length > 0;
}

// La pieza tal como va en catalogoPublico (null si no se muestra).
function productoPublico(producto) {
  if (!productoEsPublico(producto)) return null;
  const publico = {};
  CAMPOS_PRODUCTO_PUBLICO.forEach((campo) => {
    const valor = producto[campo];
    if (valor !== undefined && valor !== null && valor !== '') publico[campo] = valor;
  });
  const id = String(producto.id);
  if (publico.fotosIds === undefined && _fotosIdsEnServidor.has(id)) publico.fotosIds = _fotosIdsEnServidor.get(id);
  const variantes = _variantesConExistencia(producto);
  if (publico.colorOro === undefined && variantes[0] && variantes[0].colorOro) publico.colorOro = variantes[0].colorOro;
  publico.variantes = variantes.map((v) => {
    const variante = { id: String(v.id ?? 'unica'), stock: 1 };
    if (v.color) variante.color = v.color;
    if (v.talla) variante.talla = v.talla;
    if (v.fotoId) variante.fotoId = v.fotoId;
    return variante;
  });
  return publico;
}

async function _leerMetaCatalogoPublico() {
  const doc = await dbFirestore.collection(CATALOGO_META_COLECCION).doc(CATALOGO_PUBLICO_META_DOC_ID).get();
  return doc.exists && doc.data().partes ? doc.data() : null;
}

// Para las páginas públicas: las piezas de catalogoPublico, o null si no
// existe o está vacío (entonces se lee el resumen, como antes).
async function _leerCatalogoPublico() {
  const meta = await _leerMetaCatalogoPublico();
  if (!meta || !(Number(meta.total) > 0)) return null;
  const docs = await Promise.all(Array.from({ length: meta.partes }, (_, i) => dbFirestore.collection(CATALOGO_PUBLICO_COLECCION).doc('p' + i).get()));
  const porId = new Map();
  docs.forEach((doc) => {
    if (!doc.exists) return;
    Object.entries(doc.data().productos || {}).forEach(([id, p]) => porId.set(id, { ...p, id }));
  });
  if (!porId.size) return null;
  // Lo agregado/editado en `productos` después de regenerarlo (igual que el resumen).
  if (meta.generadoEn) {
    try {
      const snap = await dbFirestore.collection(CATALOGO_COLECCION_FIRESTORE)
        .where('ultimaAccion.fecha', '>', meta.generadoEn).get();
      snap.docs.forEach((d) => {
        const publico = productoPublico({ ...d.data(), id: d.id });
        if (publico) porId.set(d.id, { ...publico, orden: (porId.get(d.id) || {}).orden, id: d.id });
        else porId.delete(d.id);
      });
    } catch (error) {
      // Sin esa consulta se muestra el catálogo público tal cual.
    }
  }
  return [...porId.values()].map(p => (typeof p.orden === 'number' ? p : { ...p, orden: ORDEN_PRODUCTO_PUBLICO_NUEVO }));
}

// Escribe (o quita) una pieza en su parte del catálogo público. Sin
// catálogo público todavía no hace nada (se crea con el botón de Admin).
// Nunca toca `orden` (lo pone solo la regeneración).
function _escribirEnCatalogoPublico(escritor, id, producto) {
  if (!_metaCatalogoPublico) return;
  const sesion = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
  if (sesion && sesion.tipo !== 'interna') return; // solo cuentas internas escriben aquí
  const idTexto = String(id);
  const ref = dbFirestore.collection(CATALOGO_PUBLICO_COLECCION).doc(parteResumenCatalogo(idTexto, _metaCatalogoPublico.partes));
  const publico = producto ? productoPublico({ ...producto, id: idTexto }) : null;
  if (!publico) {
    escritor.set(ref, { productos: { [idTexto]: firebase.firestore.FieldValue.delete() } }, { mergeFields: [_rutaEnResumen(idTexto)] });
    return;
  }
  // Campo por campo (así no se pierde `orden`); un campo que ya no trae
  // la pieza se borra.
  const campos = [...CAMPOS_PRODUCTO_PUBLICO, 'variantes'];
  const datos = {};
  campos.forEach((c) => { datos[c] = publico[c] !== undefined ? publico[c] : firebase.firestore.FieldValue.delete(); });
  escritor.set(ref, { productos: { [idTexto]: datos } }, { mergeFields: campos.map(c => _rutaEnResumen(idTexto, c)) });
}

// Arma el catálogo público completo desde `productos` (la lista que ya
// tiene la página) y lo reemplaza. crear: true lo crea si no existe (el
// botón de Admin); si no, solo lo rehace cuando ya existe.
async function regenerarCatalogoPublico(productos = CATALOGO_CACHE, { crear = false } = {}) {
  if (!dbFirestore) return { ok: false, error: 'Sin conexión con el servidor.' };
  const metaActual = await _leerMetaCatalogoPublico();
  if (!metaActual && !crear) return { ok: true, total: 0, omitido: true };
  const marca = typeof marcaAltaProducto === 'function' ? marcaAltaProducto : () => 0;
  const visibles = productos
    .map(p => ({ p, publico: productoPublico(p) }))
    .filter(x => x.publico)
    // Empates: en la lista de siempre (por id) gana el id menor, así que
    // ese lleva el `orden` mayor.
    .sort((a, b) => (marca(a.p) - marca(b.p)) || (String(a.p.id) < String(b.p.id) ? 1 : -1));
  const bytes = visibles.reduce((s, x) => s + JSON.stringify(x.publico).length, 0);
  const partes = Math.max(1, Math.ceil(bytes / CATALOGO_PUBLICO_BYTES_POR_PARTE));
  const porParte = Array.from({ length: partes }, () => ({}));
  visibles.forEach(({ p, publico }, i) => {
    const id = String(p.id);
    porParte[Number(parteResumenCatalogo(id, partes).slice(1))][id] = { ...publico, orden: i + 1 };
  });
  const coleccion = dbFirestore.collection(CATALOGO_PUBLICO_COLECCION);
  const lote = dbFirestore.batch();
  porParte.forEach((productosParte, i) => lote.set(coleccion.doc('p' + i), { productos: productosParte }));
  // Partes que sobran de una versión más grande: se vacían.
  for (let i = partes; i < ((metaActual && metaActual.partes) || 0); i++) lote.delete(coleccion.doc('p' + i));
  const meta = { partes, total: visibles.length, generadoEn: new Date().toISOString() };
  lote.set(dbFirestore.collection(CATALOGO_META_COLECCION).doc(CATALOGO_PUBLICO_META_DOC_ID), meta);
  await lote.commit();
  _metaCatalogoPublico = meta;
  return { ok: true, total: visibles.length, partes, kb: Math.round(bytes / 1024) };
}

// Las páginas de gestión (cuentas internas) necesitan saber si existe y en
// cuántas partes está, para mantenerlo al día al guardar.
async function _cargarMetaCatalogoPublicoParaEscribir() {
  const sesion = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
  if (sesion && sesion.tipo !== 'interna') return;
  try { _metaCatalogoPublico = await _leerMetaCatalogoPublico(); } catch (error) { _metaCatalogoPublico = null; }
}

// Recibe el catálogo completo (mismo contrato de siempre para todos los
// controladores): guarda siempre en localStorage como caché/respaldo, y
// si hay Firestore real, envía SOLO las diferencias contra lo que esta
// página sabe que hay en el servidor — ver _catalogoEnServidor arriba.
//
// Cada controlador llama esto sin esperar (varios clics seguidos —
// borrar, agregar — disparan varias llamadas casi al mismo tiempo). Si
// cada una leyera Firestore y escribiera por su cuenta, podrían
// terminar en cualquier orden y la más lenta pisaría el resultado de
// una más reciente. `_colaGuardadoCatalogo` fuerza a que se ejecuten
// una a la vez, en el mismo orden en que se llamaron.
let _colaGuardadoCatalogo = Promise.resolve();

async function guardarCatalogoRepo(catalogo) {
  CATALOGO_CACHE = catalogo;
  try {
    // Con Firestore, la copia local va sin fotos (no cabrían).
    localStorage.setItem(CATALOGO_STORAGE_KEY, JSON.stringify(dbFirestore ? catalogo.map(productoLigero) : catalogo));
  } catch (error) { /* noop */ }

  if (!dbFirestore) return;

  // Nunca queda en estado "rechazada": si un guardado falla, ya se avisó
  // dentro de sincronizarCatalogoConFirestore (mostrarToast) — que quede
  // rechazada aquí solo bloquearía en silencio los guardados siguientes
  // de la cola y generaría un error sin manejar en la consola, ya que
  // ningún controlador espera ni atrapa el resultado de esta llamada.
  const tarea = _colaGuardadoCatalogo.then(() => sincronizarCatalogoConFirestore(catalogo).catch(() => {}));
  _colaGuardadoCatalogo = tarea;
  return tarea;
}

async function sincronizarCatalogoConFirestore(catalogo) {
  const coleccion = dbFirestore.collection(CATALOGO_COLECCION_FIRESTORE);
  const borrar = firebase.firestore.FieldValue.delete;
  const batch = dbFirestore.batch();
  const escritos = new Map();
  const borrados = [];
  const fotosEscritas = [];
  // Fotos que van en su propio documento (galerías grandes): se escriben antes, en sus propios lotes.
  const fotosAparte = [];
  const galeriaAparte = id => dbFirestore.collection(FOTOS_GALERIA_COLECCION).doc(id);

  for (const producto of catalogo) {
    const id = String(producto.id);

    // Fotos: solo si el formulario de producto guardó la galería y es
    // distinta de la que hay en el servidor.
    let fotosCambiaron = false;
    if (producto.fotosEditadas && Array.isArray(producto.galeria) && _hayFuncionesFotos()) {
      const galeria = producto.galeria.filter(f => f && f.src);
      const enServidor = _galeriasProducto.get(id);
      if (!enServidor || textoEstableFirestore(enServidor) !== textoEstableFirestore(galeria)) {
        fotosCambiaron = true;
        const miniatura = galeria.length ? await _miniaturaDeFoto(galeria[0].src) : '';
        // Las fotos que ya no están (si estaban aparte) se borran.
        const idsNuevos = new Set(galeria.map(f => f.id));
        (_fotosIdsEnServidor.get(id) || []).filter(f => !idsNuevos.has(f)).forEach(f => batch.delete(galeriaAparte(idFotoGaleria(id, f))));
        if (galeria.length) {
          const reparto = repartirGaleriaProducto(galeria);
          reparto.aparte.forEach(f => fotosAparte.push({ ref: galeriaAparte(idFotoGaleria(id, f.id)), datos: { productoId: id, fotoId: f.id, src: f.src } }));
          batch.set(dbFirestore.collection(FOTOS_PRODUCTO_COLECCION).doc(id), reparto.indice);
          batch.set(dbFirestore.collection(MINIATURAS_PRODUCTO_COLECCION).doc(id), { src: miniatura });
        } else {
          batch.delete(dbFirestore.collection(FOTOS_PRODUCTO_COLECCION).doc(id));
          batch.delete(dbFirestore.collection(MINIATURAS_PRODUCTO_COLECCION).doc(id));
        }
        fotosEscritas.push({ producto, id, galeria, miniatura });
      }
    }

    const ligero = productoLigero(producto);
    const texto = textoEstableFirestore(ligero);
    if (!fotosCambiaron && _catalogoEnServidor.get(id) === texto) continue; // sin cambios en esta página
    // merge: no borra campos que esta página no conoce (por ejemplo,
    // fotos que BRILLO haya puesto dentro del producto y que el Catálogo
    // de Staff/Encargado/Admin todavía no separa).
    batch.set(coleccion.doc(id), fotosCambiaron ? { ...ligero, galeria: borrar(), imagen: borrar() } : ligero, { merge: true });
    _escribirEnResumen(batch, id, ligero);
    _escribirEnCatalogoPublico(batch, id, ligero);
    escritos.set(id, texto);
  }

  const idsNuevos = new Set(catalogo.map(p => String(p.id)));
  _catalogoEnServidor.forEach((texto, id) => {
    if (!idsNuevos.has(id)) {
      batch.delete(coleccion.doc(id)); // lo eliminó esta página
      if (_hayFuncionesFotos()) {
        batch.delete(dbFirestore.collection(FOTOS_PRODUCTO_COLECCION).doc(id));
        batch.delete(dbFirestore.collection(MINIATURAS_PRODUCTO_COLECCION).doc(id));
        (_fotosIdsEnServidor.get(id) || []).forEach(f => batch.delete(galeriaAparte(idFotoGaleria(id, f))));
      }
      _escribirEnResumen(batch, id, null);
      _escribirEnCatalogoPublico(batch, id, null);
      borrados.push(id);
    }
  });

  // Sella que este proyecto ya tuvo catálogo real — así una colección
  // vacía después de esto se sabe que es a propósito, no "sin sembrar".
  batch.set(dbFirestore.collection(CATALOGO_META_COLECCION).doc(CATALOGO_META_DOC_ID), { inicializado: true }, { merge: true });
  try {
    // Primero las fotos aparte (lotes de ~5 MB); si algo falla, el índice no
    // se escribe y la galería anterior sigue completa.
    for (let i = 0; i < fotosAparte.length;) {
      const lote = dbFirestore.batch();
      let peso = 0;
      for (; i < fotosAparte.length && (peso === 0 || peso + fotosAparte[i].datos.src.length < 5000000); i++) {
        lote.set(fotosAparte[i].ref, fotosAparte[i].datos);
        peso += fotosAparte[i].datos.src.length;
      }
      await lote.commit();
    }
    await batch.commit();
    fotosEscritas.forEach(({ producto, id, galeria, miniatura }) => {
      _galeriasProducto.set(id, galeria);
      _miniaturasProducto.set(id, miniatura);
      _fotosIdsEnServidor.set(id, galeria.map(f => f.id));
      producto.fotosIds = galeria.map(f => f.id);
    });
    escritos.forEach((texto, id) => _catalogoEnServidor.set(id, texto));
    borrados.forEach(id => _catalogoEnServidor.delete(id));
  } catch (error) {
    // Firestore aplica el batch completo o nada: si un solo producto
    // falla (ej. una foto demasiado pesada), NINGÚN cambio de este
    // guardado se aplica. Antes esto quedaba como una promesa rechazada
    // sin manejar — visible solo en la consola del navegador — y parecía
    // que "no pasó nada". Avisamos con un mensaje que sí se ve en pantalla.
    if (typeof mostrarToast === 'function') {
      mostrarToast('No se pudo guardar el catálogo: ' + (error && error.message ? error.message : 'error desconocido') + '. Ningún cambio de este guardado se aplicó.');
    }
    throw error;
  }
}

// Reduce cualquier foto de producto a un tamaño que quepa cómodo en un
// documento de Firestore (límite de ~1 MB por campo). Las fotos de
// Catálogo van embebidas directo en el producto (nunca se suben a
// Storage — ver js/firebase-init.js), así que una foto de cámara/
// celular sin comprimir (varios MB) puede tumbar el guardado COMPLETO
// del catálogo, no solo ese producto (Firestore aplica cada lote de
// escritura completo o nada). Usar SIEMPRE esto al leer un <input
// type="file"> de foto de producto, en vez de FileReader directo.
const CATALOGO_IMAGEN_LADO_MAX = 900; // px del lado más largo
const CATALOGO_IMAGEN_CALIDAD = 0.72;

function comprimirImagenAProductoDataURL(archivo) {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onerror = () => reject(lector.error || new Error('No se pudo leer el archivo'));
    lector.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('No se pudo leer la imagen'));
      img.onload = () => {
        let { width, height } = img;
        if (width >= height && width > CATALOGO_IMAGEN_LADO_MAX) {
          height = Math.round(height * (CATALOGO_IMAGEN_LADO_MAX / width));
          width = CATALOGO_IMAGEN_LADO_MAX;
        } else if (height > width && height > CATALOGO_IMAGEN_LADO_MAX) {
          width = Math.round(width * (CATALOGO_IMAGEN_LADO_MAX / height));
          height = CATALOGO_IMAGEN_LADO_MAX;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', CATALOGO_IMAGEN_CALIDAD));
      };
      img.src = lector.result;
    };
    lector.readAsDataURL(archivo);
  });
}

// Cada página espera esto UNA vez antes de su primer render.
const catalogoRepoListo = cargarCatalogoRepo();
