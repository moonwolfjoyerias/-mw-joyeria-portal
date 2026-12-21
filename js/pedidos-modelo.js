// MW JOYERÍA — Carrito y Pedidos pagados (e/l y Staff/Encargado/Admin)
//
// Dinámica de pedidos (nov 2026):
// 1. La e/l elige piezas en el Catálogo → van a su CARRITO
//    (carritos/{personaId}). No se descuenta existencia ni se avisa a
//    nadie. El carrito se vacía solo al terminar el día.
// 2. Cuando termina de elegir, en Mi pedido escoge:
//    - APARTAR: las piezas pasan a su apartado con las reglas de siempre
//      (depósito, ventana) — ver apartarCarrito en js/apartados.js.
//    - PAGAR: transfiere y sube su comprobante. Las piezas se le guardan
//      (se descuenta la existencia) y nace un pedido en pedidosPagados
//      "Por confirmar". La foto del comprobante vive aparte, en
//      comprobantesPedidos/{id}, para no cargarla en cada lista.
// 3. Staff/Encargado/Admin lo siguen en Pedidos → Pagados (aquí y en
//    BRILLO): Confirmar pago (Encargado/Admin: registra la venta en la
//    "Caja en línea" de BRILLO y cuenta como su compra) o Rechazar
//    (tiene hasta el fin del día para subir otro comprobante; si no,
//    las piezas regresan al catálogo). Después: guardar en bolsita
//    (normal) o empaquetar (foránea) → dejar en la caja de pagados /
//    enviar con guía → entregado.
// Un apartado que se liquida también pasa a Pagados (ya pagado).

const CARRITOS_COLECCION = 'carritos';
const PEDIDOS_PAGADOS_COLECCION = 'pedidosPagados';
const COMPROBANTES_PEDIDOS_COLECCION = 'comprobantesPedidos';

// Estados de un pedido pagado (mismo texto en BRILLO: src/pedidos/pagados.ts).
const ESTADOS_PEDIDO_PAGADO = {
  esperando_bolsita: { texto: 'Esperando confirmación en bolsita', clase: 'status-pending' },
  pago_disponible: { texto: 'Listo para pagar', clase: 'status-active' },
  por_confirmar: { texto: 'Por confirmar pago', clase: 'status-pending' },
  en_caja: { texto: 'Pago confirmado · generando tu ticket', clase: 'status-pending' },
  rechazado: { texto: 'Comprobante rechazado', clase: 'status-cancelled' },
  confirmado: { texto: 'Pago confirmado', clase: 'status-active' },
  en_bolsita: { texto: 'En bolsita · caja de pagados', clase: 'status-active' },
  empaquetado: { texto: 'Empaquetado', clase: 'status-active' },
  enviado: { texto: 'Enviado', clase: 'status-active' },
  entregado: { texto: 'Entregado', clase: 'status-closed' },
  vencido: { texto: 'Sin comprobante · piezas liberadas', clase: 'status-closed' },
  cancelado: { texto: 'Cancelado', clase: 'status-closed' }
};
const ESTADOS_PEDIDO_TERMINADOS = ['entregado', 'vencido', 'cancelado'];

// Día de la tienda (San Luis Potosí), 'AAAA-MM-DD'.
function hoyTiendaISO(fecha) {
  try { return new Date(fecha || Date.now()).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }); }
  catch (e) { return new Date(fecha || Date.now()).toISOString().slice(0, 10); }
}

function _idPedido(prefijo) {
  return `${prefijo}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
}

function _sesionPedidos() {
  return typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
}
function _esInternaPedidos() {
  const s = _sesionPedidos();
  return !!(s && s.tipo === 'interna');
}
function _miPersonaIdPedidos() {
  return (typeof obtenerIdPersonaActualPortal === 'function' && obtenerIdPersonaActualPortal()) || '';
}
function _quienPedidos() {
  const s = _sesionPedidos() || {};
  return { nombre: s.nombre || s.usuarioNombre || s.usuario || 'Equipo MW', rol: s.rol || '', uid: s.uid || '' };
}
function _avisarCambioPedidos(nombre) {
  window.dispatchEvent(new CustomEvent(nombre));
}

// ============================================================
// CARRITO
// ============================================================
let CARRITO_CACHE = { piezas: [], dia: hoyTiendaISO() };
let _carritoCancelar = null;

const carritoRepoListo = (async () => {
  const personaId = _miPersonaIdPedidos();
  if (!personaId || _esInternaPedidos()) return;
  if (typeof dbFirestore === 'undefined' || !dbFirestore) {
    try { CARRITO_CACHE = JSON.parse(localStorage.getItem('mw_carrito_' + personaId)) || CARRITO_CACHE; } catch (e) { /* sin carrito local */ }
    _limpiarCarritoViejo();
    return;
  }
  await new Promise((resolve) => {
    let primera = true;
    _carritoCancelar = dbFirestore.collection(CARRITOS_COLECCION).doc(personaId).onSnapshot((doc) => {
      CARRITO_CACHE = doc.exists ? { piezas: [], ...doc.data() } : { piezas: [], dia: hoyTiendaISO() };
      const vacio = _limpiarCarritoViejo();
      if (vacio && doc.exists) _guardarCarrito(); // se vació por ser de otro día
      if (primera) { primera = false; resolve(); }
      _avisarCambioPedidos('mw:carrito-actualizado');
    }, () => { if (primera) { primera = false; resolve(); } });
  });
})();

// El carrito es del día: si es de otro día, se vacía.
function _limpiarCarritoViejo() {
  const hoy = hoyTiendaISO();
  if (CARRITO_CACHE.dia !== hoy) {
    const habia = (CARRITO_CACHE.piezas || []).length > 0;
    CARRITO_CACHE = { piezas: [], dia: hoy };
    return habia;
  }
  if (!Array.isArray(CARRITO_CACHE.piezas)) CARRITO_CACHE.piezas = [];
  return false;
}

async function _guardarCarrito() {
  const personaId = _miPersonaIdPedidos();
  if (!personaId) return;
  const datos = { personaId, dia: CARRITO_CACHE.dia || hoyTiendaISO(), piezas: CARRITO_CACHE.piezas || [], actualizadoEn: new Date().toISOString() };
  if (typeof dbFirestore === 'undefined' || !dbFirestore) {
    try { localStorage.setItem('mw_carrito_' + personaId, JSON.stringify(datos)); } catch (e) { /* noop */ }
    _avisarCambioPedidos('mw:carrito-actualizado');
    return;
  }
  _avisarCambioPedidos('mw:carrito-actualizado');
  await dbFirestore.collection(CARRITOS_COLECCION).doc(personaId).set(datos);
}

function obtenerCarrito() {
  _limpiarCarritoViejo();
  return CARRITO_CACHE.piezas || [];
}

function cantidadEnCarrito(productoId) {
  return obtenerCarrito().filter(p => p.productoId === productoId).length;
}

// Existencia de una variante según el catálogo cargado.
function _stockVariantePedidos(productoId, varianteId) {
  const catalogo = typeof obtenerCatalogoStaffStorage === 'function' ? obtenerCatalogoStaffStorage() : [];
  const p = catalogo.find(x => x.id === productoId);
  const v = p && (p.variantes || []).find(x => x.id === varianteId);
  return { producto: p || null, variante: v || null, stock: v ? Number(v.stock) || 0 : 0 };
}

// Cada pieza del carrito con si todavía se puede (la existencia no se
// guarda mientras está en el carrito: otra persona pudo ganarla).
function piezasCarritoConDisponibilidad() {
  const usados = new Map();
  return obtenerCarrito().map((pieza) => {
    const { producto, stock } = _stockVariantePedidos(pieza.productoId, pieza.varianteId);
    const clave = `${pieza.productoId}|${pieza.varianteId}`;
    const n = (usados.get(clave) || 0) + 1;
    usados.set(clave, n);
    return { ...pieza, disponible: !!producto && n <= stock };
  });
}

function agregarAlCarrito(producto, variante) {
  if (!producto || !variante) return { ok: false, error: 'Elige color y talla.' };
  const enCarrito = obtenerCarrito().filter(p => p.productoId === producto.id && p.varianteId === variante.id).length;
  if (enCarrito >= (Number(variante.stock) || 0)) return { ok: false, error: 'Ya tienes en tu carrito todas las piezas disponibles de esta opción.' };
  const pieza = {
    id: _idPedido('C'),
    productoId: producto.id,
    varianteId: variante.id,
    producto: producto.nombre,
    variante: typeof etiquetaVariante === 'function' ? etiquetaVariante(variante) : '',
    colorOro: producto.colorOro || '',
    material: producto.material || '',
    categoria: producto.categoria || '',
    codigo: producto.codigo || '',
    precioEtiqueta: Number(producto.precioEtiqueta) || 0,
    total: Number(typeof precioConDescuento === 'function' ? precioConDescuento(producto) : producto.precioEtiqueta) || 0,
    agregadoEn: new Date().toISOString()
  };
  CARRITO_CACHE.piezas = [...obtenerCarrito(), pieza];
  CARRITO_CACHE.dia = hoyTiendaISO();
  _guardarCarrito();
  return { ok: true, pieza };
}

function quitarDelCarrito(piezaIds) {
  const ids = new Set([].concat(piezaIds));
  CARRITO_CACHE.piezas = obtenerCarrito().filter(p => !ids.has(p.id));
  return _guardarCarrito();
}

// La última que agregó de ese modelo.
function quitarUnaDelCarrito(productoId) {
  const ultima = obtenerCarrito().filter(p => p.productoId === productoId).pop();
  if (ultima) quitarDelCarrito(ultima.id);
  return ultima || null;
}

// ============================================================
// ENVÍO DE FORÁNEAS (Configuración → Pedidos)
// ============================================================
function costoEnvioForanea() {
  const v = typeof obtenerValorVigente === 'function' ? obtenerValorVigente('pedidos', 'envio_foranea') : undefined;
  return typeof v === 'number' && v >= 0 ? v : null; // null = sin configurar
}
function envioGratisDesde() {
  const v = typeof obtenerValorVigente === 'function' ? obtenerValorVigente('pedidos', 'envio_gratis_desde') : undefined;
  return typeof v === 'number' && v > 0 ? v : 4000;
}
// { envio, gratis, sinConfigurar }
function calcularEnvioPedido(categoria, subtotal) {
  if (categoria !== 'foranea') return { envio: 0, gratis: false, sinConfigurar: false, aplica: false };
  if (subtotal >= envioGratisDesde()) return { envio: 0, gratis: true, sinConfigurar: false, aplica: true };
  const costo = costoEnvioForanea();
  return { envio: costo || 0, gratis: false, sinConfigurar: costo === null, aplica: true };
}

// ============================================================
// PEDIDOS PAGADOS
// ============================================================
let PEDIDOS_PAGADOS_CACHE = [];

const pedidosPagadosRepoListo = (async () => {
  if (typeof dbFirestore === 'undefined' || !dbFirestore) return;
  const sesion = _sesionPedidos();
  if (!sesion) return;
  const interna = sesion.tipo === 'interna';
  const personaId = _miPersonaIdPedidos();
  if (!interna && !personaId) return;
  const consulta = interna
    ? dbFirestore.collection(PEDIDOS_PAGADOS_COLECCION)
    : dbFirestore.collection(PEDIDOS_PAGADOS_COLECCION).where('personaId', '==', personaId);
  await new Promise((resolve) => {
    let primera = true;
    consulta.onSnapshot((snap) => {
      PEDIDOS_PAGADOS_CACHE = snap.docs.map(d => ({ ...d.data(), id: d.id }))
        .sort((a, b) => String(b.creadoEn || '').localeCompare(String(a.creadoEn || '')));
      if (primera) { primera = false; resolve(); }
      _avisarCambioPedidos('mw:pedidos-pagados-actualizados');
      if (typeof verificarPagoDisponiblePedido === 'function') verificarPagoDisponiblePedido();
      revisarPedidosVencidos();
    }, () => { if (primera) { primera = false; resolve(); } });
  });
})();

function obtenerPedidosPagados() {
  return PEDIDOS_PAGADOS_CACHE;
}

let _pedidoPagoModalId = '';

async function verificarPagoDisponiblePedido() {
  const personaId = _miPersonaIdPedidos();
  if (!personaId || typeof document === 'undefined') return;
  const pedido = PEDIDOS_PAGADOS_CACHE.find(p => p.personaId === personaId && p.estado === 'pago_disponible');
  if (!pedido || pedido.id === _pedidoPagoModalId) return;
  if (typeof configuracionListo !== 'undefined') await configuracionListo;
  if (!PEDIDOS_PAGADOS_CACHE.some(p => p.id === pedido.id && p.estado === 'pago_disponible')) return;
  _pedidoPagoModalId = pedido.id;
  abrirModalPagoDisponiblePedido(pedido);
}

function datosBancariosPedidoHTML(concepto) {
  const d = typeof DATOS_BANCARIOS_EJEMPLO !== 'undefined'
    ? DATOS_BANCARIOS_EJEMPLO
    : { banco: '', titular: '', clabe: '' };
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return `
    <div class="bank-details-box">
      <div class="copy-field"><span><span class="cf-label">Banco</span><span class="cf-value">${esc(d.banco)}</span></span></div>
      <div class="copy-field"><span><span class="cf-label">Titular</span><span class="cf-value">${esc(d.titular)}</span></span></div>
      <div class="copy-field"><span><span class="cf-label">CLABE</span><span class="cf-value">${esc(d.clabe)}</span></span><button type="button" data-copy-pedido="${esc(d.clabe)}">Copiar</button></div>
      <div class="copy-field"><span><span class="cf-label">Concepto</span><span class="cf-value">${esc(concepto)}</span></span></div>
    </div>`;
}

function abrirModalPagoDisponiblePedido(pedido) {
  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box) return;
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  box.innerHTML = `
    <button class="modal-close" data-close-pedido aria-label="Cerrar">&times;</button>
    <div class="confirm-box">
      <div class="check-circle"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6L9 17l-5-5"/></svg></div>
      <h3>¡Tus piezas ya están confirmadas!</h3>
      <p class="modal-sub">Todas las piezas de este pedido están guardadas en tu bolsita. Ya puedes realizar tu pago.</p>
    </div>
    <div class="pago-resumen">
      <div><span>Piezas</span><span>${_montoTexto(pedido.subtotal)}</span></div>
      ${Number(pedido.envio) > 0 ? `<div><span>Envío</span><span>${_montoTexto(pedido.envio)}</span></div>` : ''}
      <div class="pago-total"><span>Total a pagar</span><strong>${_montoTexto(pedido.total)}</strong></div>
    </div>
    ${pedido.envioPorConfirmar ? '<p class="modal-sub">El equipo te confirmará el costo del envío.</p>' : ''}
    <label class="saldo-favor-usar" id="pagoSaldoCaja" hidden>
      <input type="checkbox" id="pagoUsarSaldo">
      <span>Usar mi saldo a favor (<strong id="pagoSaldoDisponible"></strong>)<br><span class="modal-sub" id="pagoSaldoTexto"></span></span>
    </label>
    <div id="pagoTransferencia">
    ${datosBancariosPedidoHTML(pedido.personaNombre || 'Tu nombre completo')}
    <label class="comprobante-foto" for="pagoDisponibleFoto">
      <input type="file" id="pagoDisponibleFoto" accept="image/*">
      <span class="comprobante-foto-vista" id="pagoDisponibleFotoVista">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M4 7h3l2-2h6l2 2h3v12H4z"/><circle cx="12" cy="13" r="3.5"/></svg>
        <span>Subir foto o captura de tu comprobante</span>
      </span>
    </label>
    <label class="comprobante-ref">Número de referencia o rastreo (opcional)
      <input type="text" id="pagoDisponibleRef" maxlength="60" autocomplete="off" placeholder="Ej. 0123456789">
    </label>
    </div>
    <p class="error-comprobante" id="pagoDisponibleError" hidden></p>
    <button type="button" class="btn btn-primary" style="width:100%;" id="pagoDisponibleEnviar" disabled>Enviar comprobante</button>`;
  overlay.classList.add('open');
  box.querySelector('[data-close-pedido]').addEventListener('click', () => overlay.classList.remove('open'));
  box.querySelectorAll('[data-copy-pedido]').forEach(btn => btn.addEventListener('click', () => {
    navigator.clipboard?.writeText(btn.getAttribute('data-copy-pedido')).catch(() => {});
    const texto = btn.textContent;
    btn.textContent = 'Copiado';
    setTimeout(() => { btn.textContent = texto; }, 1500);
  }));
  let foto = '';
  const input = box.querySelector('#pagoDisponibleFoto');
  const vista = box.querySelector('#pagoDisponibleFotoVista');
  const error = box.querySelector('#pagoDisponibleError');
  const enviar = box.querySelector('#pagoDisponibleEnviar');
  // Saldo a favor: si lo usa y alcanza para todo, ya no sube comprobante.
  const cajaSaldo = box.querySelector('#pagoSaldoCaja');
  const usarSaldo = box.querySelector('#pagoUsarSaldo');
  const total = Number(pedido.total) || 0;
  let saldo = 0;
  const montoSaldo = () => (usarSaldo.checked ? Math.round(Math.min(saldo, total) * 100) / 100 : 0);
  const pintarSaldo = () => {
    cajaSaldo.hidden = !(saldo > 0);
    if (!(saldo > 0)) usarSaldo.checked = false;
    box.querySelector('#pagoSaldoDisponible').textContent = _montoTexto(saldo);
    const usa = montoSaldo();
    const resto = Math.round((total - usa) * 100) / 100;
    box.querySelector('#pagoSaldoTexto').textContent = usa > 0
      ? (resto > 0 ? `Se usan ${_montoTexto(usa)} de tu saldo. Transfiere solo ${_montoTexto(resto)}.` : `Tu saldo cubre todo el pedido: no necesitas transferir.`)
      : 'Márcalo para pagar con tu saldo; el equipo lo confirma.';
    box.querySelector('#pagoTransferencia').hidden = usa > 0 && resto <= 0;
    enviar.textContent = usa > 0 && resto <= 0 ? 'Pagar con mi saldo a favor' : 'Enviar comprobante';
    enviar.disabled = !(usa > 0 && resto <= 0) && !foto;
  };
  usarSaldo.addEventListener('change', pintarSaldo);
  if (typeof alCambiarMiSaldoFavor === 'function') alCambiarMiSaldoFavor(n => { if (!box.contains(cajaSaldo)) return; saldo = Number(n) || 0; pintarSaldo(); });
  input.addEventListener('change', async () => {
    error.hidden = true;
    try {
      foto = await prepararFotoComprobante(input.files[0]);
      vista.innerHTML = `<img src="${esc(foto)}" alt="Tu comprobante"><span>Cambiar foto</span>`;
      enviar.disabled = false;
      pintarSaldo();
    } catch (e) {
      foto = '';
      error.textContent = e.message;
      error.hidden = false;
      enviar.disabled = true;
    }
  });
  enviar.addEventListener('click', async () => {
    const conSaldo = montoSaldo();
    const soloSaldo = conSaldo > 0 && conSaldo >= total;
    if (!foto && !soloSaldo) return;
    enviar.disabled = true;
    enviar.textContent = 'Enviando…';
    const ahora = new Date().toISOString();
    const ref = soloSaldo ? '' : String(box.querySelector('#pagoDisponibleRef').value || '').trim().slice(0, 60);
    try {
      const lote = dbFirestore.batch();
      if (!soloSaldo) lote.set(dbFirestore.collection(COMPROBANTES_PEDIDOS_COLECCION).doc(pedido.id), { personaId: pedido.personaId, fotoUrl: foto, subidoEn: ahora });
      lote.update(dbFirestore.collection(PEDIDOS_PAGADOS_COLECCION).doc(pedido.id), {
        estado: 'por_confirmar',
        comprobante: { referencia: ref, subidoEn: ahora, ...(conSaldo > 0 ? { saldoSolicitado: conSaldo } : {}) },
        historial: [...(pedido.historial || []), { estado: 'por_confirmar', por: pedido.personaNombre, rol: 'emprendedora_lider', en: ahora, nota: soloSaldo ? `Pagó con su saldo a favor (${_montoTexto(conSaldo)})` : conSaldo > 0 ? `Envió el comprobante y usa ${_montoTexto(conSaldo)} de su saldo a favor` : 'Envío el comprobante después de confirmar su bolsita' }],
        actualizadoEn: ahora
      });
      await lote.commit();
      overlay.classList.remove('open');
    } catch (e) {
      error.textContent = 'No se pudo enviar. Revisa tu conexión e inténtalo otra vez.';
      error.hidden = false;
      pintarSaldo();
    }
  });
}

function _historial(estado, nota) {
  const q = _quienPedidos();
  return { estado, por: q.nombre, rol: q.rol, en: new Date().toISOString(), ...(nota ? { nota } : {}) };
}

function _notificarEquipoPedidos(texto, persona) {
  if (typeof agregarNotificacion !== 'function') return;
  const query = persona ? `?pagados=1&buscar=${encodeURIComponent(persona)}` : '?pagados=1';
  agregarNotificacion({ texto, link: `staff-apartados.html${query}`, rolDestino: 'staff', origen: 'emprendedora_lider' });
}
function _notificarPersonaPedido(pedido, texto) {
  if (typeof agregarNotificacion !== 'function' || !pedido.personaId) return;
  agregarNotificacion({ texto, link: 'apartados', paraId: pedido.personaId, rolDestino: 'emprendedora_lider', origen: 'interno' });
}

function _montoTexto(n) {
  return `$${Number(n || 0).toLocaleString('es-MX', { maximumFractionDigits: 2 })}`;
}

// Comprobante: foto JPEG reducida (data URL) — mismo criterio que las
// fotos de perfil (js/foto-perfil.js): solo JPEG en base64, < 250 KB.
function esComprobanteValido(url) {
  return typeof url === 'string' && url.length < 250000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(url);
}

// Reduce una foto elegida a JPEG de máximo 1400 px, bajando calidad hasta caber.
function prepararFotoComprobante(archivo) {
  return new Promise((resolve, reject) => {
    if (!archivo || !/^image\//.test(archivo.type)) { reject(new Error('Elige una foto (JPG o PNG) de tu comprobante.')); return; }
    const lector = new FileReader();
    lector.onerror = () => reject(new Error('No se pudo leer la foto.'));
    lector.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('No se pudo abrir la foto.'));
      img.onload = () => {
        let lado = 1400;
        for (let intento = 0; intento < 6; intento++) {
          const escala = Math.min(1, lado / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * escala));
          c.height = Math.max(1, Math.round(img.height * escala));
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          for (const q of [0.8, 0.65, 0.5]) {
            const url = c.toDataURL('image/jpeg', q);
            if (url.length < 240000) { resolve(url); return; }
          }
          lado = Math.round(lado * 0.75);
        }
        reject(new Error('La foto es demasiado pesada. Prueba con una captura de pantalla.'));
      };
      img.src = lector.result;
    };
    lector.readAsDataURL(archivo);
  });
}

// La e/l paga su carrito: guarda las piezas (descuenta existencia una por
// una — las reglas solo dejan a una e/l tocar un producto a la vez) y
// crea el pedido. Si alguna ya no está, se regresan las que sí se
// guardaron y no se crea nada.
async function crearPedidoPagado({ piezas }) {
  const personaId = _miPersonaIdPedidos();
  if (!personaId) return { ok: false, error: 'No se pudo identificar tu cuenta. Vuelve a iniciar sesión.' };
  if (!piezas.length) return { ok: false, error: 'Tu carrito está vacío.' };
  const persona = typeof obtenerPersonaPorId === 'function' ? obtenerPersonaPorId(personaId) : null;
  const categoria = persona?.categoria || 'normal';
  const subtotal = Math.round(piezas.reduce((s, p) => s + Number(p.total || 0), 0) * 100) / 100;
  const envio = calcularEnvioPedido(categoria, subtotal);

  const guardadas = [];
  for (const pieza of piezas) {
    const r = typeof descontarStockVariante === 'function' ? await descontarStockVariante(pieza.productoId, pieza.varianteId) : { ok: true };
    if (!r.ok) {
      for (const g of guardadas) if (typeof restaurarStockVariante === 'function') await restaurarStockVariante(g.productoId, g.varianteId);
      return { ok: false, error: `"${pieza.producto}" (${pieza.variante}) ya no está disponible. Quítala de tu carrito e inténtalo otra vez.`, piezaId: pieza.id };
    }
    guardadas.push(pieza);
  }

  const ahora = new Date().toISOString();
  const id = _idPedido('PG');
  const nombre = (typeof obtenerNombrePersonaActualPortal === 'function' && obtenerNombrePersonaActualPortal()) || persona?.nombre || '';
  const pedido = {
    id,
    personaId,
    personaNombre: nombre,
    usuario: persona?.usuario || '',
    tipoPersona: persona?.tipo === 'lider' ? 'lider' : 'emprendedora',
    telefono: persona?.telefono || '',
    categoria,
    origen: 'carrito',
    piezas: piezas.map(p => ({
      id: p.id, productoId: p.productoId, varianteId: p.varianteId, producto: p.producto, variante: p.variante,
      colorOro: p.colorOro || '', material: p.material || '', categoria: p.categoria || '', codigo: p.codigo || '',
      precioEtiqueta: Number(p.precioEtiqueta) || 0, total: Number(p.total) || 0
    })),
    subtotal,
    envio: envio.envio,
    envioGratis: envio.gratis,
    envioPorConfirmar: envio.sinConfigurar,
    total: Math.round((subtotal + envio.envio) * 100) / 100,
    estado: 'esperando_bolsita',
    historial: [{ estado: 'esperando_bolsita', por: nombre, rol: 'emprendedora_lider', en: ahora, nota: 'Piezas reservadas desde el carrito' }],
    dia: hoyTiendaISO(),
    creadoEn: ahora,
    actualizadoEn: ahora
  };
  try {
    await dbFirestore.collection(PEDIDOS_PAGADOS_COLECCION).doc(id).set(pedido);
  } catch (error) {
    for (const g of guardadas) if (typeof restaurarStockVariante === 'function') await restaurarStockVariante(g.productoId, g.varianteId);
    return { ok: false, error: 'No se pudo enviar tu pago. Revisa tu conexión e inténtalo de nuevo; tus piezas siguen en tu carrito.' };
  }
  await quitarDelCarrito(piezas.map(p => p.id));
  _notificarEquipoPedidos(`${nombre} apartó ${piezas.length} pieza${piezas.length === 1 ? '' : 's'} para pagar (${_montoTexto(pedido.total)}) — confírmalas en bolsita antes de habilitar el pago.`, nombre);
  return { ok: true, pedido };
}

// Lo que paga con saldo a favor y lo que transfiere en un pedido (el saldo
// que ya pidió usar se conserva al mandar otro comprobante).
function montosPagoPedido(pedido) {
  const total = r2Pedidos(Number(pedido?.total) || 0);
  const saldo = r2Pedidos(Math.min(total, Math.max(0, Number(pedido?.comprobante?.saldoSolicitado) || 0)));
  return { total, saldo, transfiere: r2Pedidos(total - saldo) };
}

// Comprobante rechazado: la e/l sube otro (hasta el fin del día del rechazo).
// Conserva el saldo a favor que ya había pedido usar (BRILLO cobra
// total − saldoSolicitado) y revisa en una transacción que el pedido siga
// rechazado (si el equipo ya lo cambió, no se sobrescribe).
const TEXTO_PEDIDO_CAMBIO = 'Este pedido ya cambió, recarga la página.';
async function reenviarComprobantePedido(pedido, { fotoUrl, referencia }) {
  if (pedido.estado !== 'rechazado') return { ok: false, error: 'Este pedido ya no espera comprobante.' };
  if (pedidoRechazoVencido(pedido)) return { ok: false, error: 'Se terminó el plazo para mandar otro comprobante.' };
  if (!esComprobanteValido(fotoUrl)) return { ok: false, error: 'Sube la foto de tu comprobante.' };
  const ahora = new Date().toISOString();
  const nombre = pedido.personaNombre;
  let cambio = false;
  try {
    const ref = dbFirestore.collection(PEDIDOS_PAGADOS_COLECCION).doc(pedido.id);
    await dbFirestore.runTransaction(async (tx) => {
      const d = await tx.get(ref);
      if (!d.exists || d.data().estado !== 'rechazado') { cambio = true; return; }
      const actual = d.data();
      const saldoSolicitado = Number(actual.comprobante?.saldoSolicitado) || 0;
      tx.set(dbFirestore.collection(COMPROBANTES_PEDIDOS_COLECCION).doc(pedido.id), { personaId: pedido.personaId, fotoUrl, subidoEn: ahora });
      tx.update(ref, {
        estado: 'por_confirmar',
        comprobante: { referencia: String(referencia || '').trim().slice(0, 60), subidoEn: ahora, ...(saldoSolicitado > 0 ? { saldoSolicitado } : {}) },
        historial: [...(actual.historial || []), { estado: 'por_confirmar', por: nombre, rol: 'emprendedora_lider', en: ahora, nota: saldoSolicitado > 0 ? `Mandó otro comprobante (sigue usando ${_montoTexto(saldoSolicitado)} de su saldo a favor)` : 'Mandó otro comprobante' }],
        actualizadoEn: ahora
      });
    });
  } catch (error) {
    return { ok: false, error: 'No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.' };
  }
  if (cambio) return { ok: false, error: TEXTO_PEDIDO_CAMBIO };
  const { saldo, transfiere } = montosPagoPedido(pedido);
  _notificarEquipoPedidos(`${nombre} mandó otro comprobante de pago (${_montoTexto(transfiere)}${saldo > 0 ? ` + ${_montoTexto(saldo)} de su saldo a favor` : ''}) — revisa y confirma.`, nombre);
  return { ok: true };
}

function pedidoRechazoVencido(pedido) {
  if (pedido.estado !== 'rechazado' || !pedido.rechazo) return false;
  return hoyTiendaISO() > (pedido.rechazo.plazo || hoyTiendaISO(pedido.rechazo.en));
}

// Rechazado y sin otro comprobante al terminar el día: las piezas
// regresan al catálogo. Lo hace quien vea el pedido primero (la e/l o el
// equipo); la transacción evita regresarlas dos veces.
let _revisandoVencidos = false;
async function revisarPedidosVencidos() {
  if (_revisandoVencidos || typeof dbFirestore === 'undefined' || !dbFirestore || typeof restaurarStockVariante !== 'function') return;
  const vencidos = PEDIDOS_PAGADOS_CACHE.filter(pedidoRechazoVencido);
  if (!vencidos.length) return;
  _revisandoVencidos = true;
  try {
    for (const p of vencidos) {
      const ref = dbFirestore.collection(PEDIDOS_PAGADOS_COLECCION).doc(p.id);
      const ok = await dbFirestore.runTransaction(async (tx) => {
        const d = await tx.get(ref);
        if (!d.exists || d.data().estado !== 'rechazado') return false;
        const ahora = new Date().toISOString();
        tx.update(ref, {
          estado: 'vencido',
          historial: [...(d.data().historial || []), { estado: 'vencido', por: 'Sistema', rol: '', en: ahora, nota: 'No llegó otro comprobante a tiempo' }],
          actualizadoEn: ahora
        });
        return true;
      }).catch(() => false);
      if (ok && typeof restaurarStockVariante === 'function') {
        for (const pieza of p.piezas || []) await restaurarStockVariante(pieza.productoId, pieza.varianteId);
      }
    }
  } finally {
    _revisandoVencidos = false;
  }
}

// La e/l cancela su propio pedido, solo antes de pagar: mientras se revisa
// en bolsita, mientras espera su comprobante o con el comprobante rechazado.
// Las piezas regresan al catálogo (menos las que en la revisión resultó que
// no teníamos). Con comprobante enviado o ya pagado, lo cancela la tienda
// desde BRILLO (ahí se abona lo pagado como saldo a favor).
const ESTADOS_CANCELABLES_PERSONA = ['esperando_bolsita', 'pago_disponible', 'rechazado'];
function puedeCancelarPedidoPropio(pedido) {
  return !!pedido && pedido.origen === 'carrito' && !pedido.venta && ESTADOS_CANCELABLES_PERSONA.includes(pedido.estado);
}

async function cancelarPedidoPropio(pedido, motivo) {
  if (!puedeCancelarPedidoPropio(pedido)) return { ok: false, error: 'Este pedido ya no se puede cancelar desde aquí. Si ya pagaste, pídelo a la tienda.' };
  if (typeof dbFirestore === 'undefined' || !dbFirestore) return { ok: false, error: 'Sin conexión. Inténtalo de nuevo.' };
  const ref = dbFirestore.collection(PEDIDOS_PAGADOS_COLECCION).doc(pedido.id);
  const texto = String(motivo || '').trim().slice(0, 200);
  let piezas = [];
  try {
    const ok = await dbFirestore.runTransaction(async (tx) => {
      const d = await tx.get(ref);
      if (!d.exists || !puedeCancelarPedidoPropio(d.data())) return false;
      const ahora = new Date().toISOString();
      const nota = texto || 'Lo canceló ella misma';
      const quien = _quienPedidos();
      piezas = (d.data().piezas || []).filter(x => !x.bolsita || x.bolsita.estado !== 'no');
      tx.update(ref, {
        estado: 'cancelado',
        cancelacion: { motivo: nota, por: pedido.personaNombre || quien.nombre, rol: 'emprendedora_lider', en: ahora, abono: 0 },
        historial: [...(d.data().historial || []), { estado: 'cancelado', por: pedido.personaNombre || quien.nombre, rol: 'emprendedora_lider', en: ahora, nota }],
        actualizadoEn: ahora
      });
      return true;
    });
    if (!ok) return { ok: false, error: 'Este pedido cambió (quizá ya lo revisó la tienda). Vuelve a cargar la página.' };
  } catch (error) {
    return { ok: false, error: 'No se pudo cancelar. Revisa tu conexión e inténtalo de nuevo.' };
  }
  if (typeof restaurarStockVariante === 'function') {
    for (const pieza of piezas) await restaurarStockVariante(pieza.productoId, pieza.varianteId);
  }
  _notificarEquipoPedidos(`${pedido.personaNombre} canceló su pedido (${_montoTexto(pedido.total)}, ${piezas.length} pieza${piezas.length === 1 ? '' : 's'})${texto ? `: ${texto}` : ''}. Las piezas regresaron al catálogo; si ya estaban en su bolsita, regrésalas a su lugar.`, pedido.personaNombre);
  return { ok: true, piezas: piezas.length };
}

async function leerComprobantePedido(pedidoId) {
  try {
    const d = await dbFirestore.collection(COMPROBANTES_PEDIDOS_COLECCION).doc(pedidoId).get();
    return d.exists && esComprobanteValido(d.data().fotoUrl) ? d.data().fotoUrl : '';
  } catch (e) {
    return '';
  }
}

// ---------- Equipo: rechazar, avanzar ----------
async function rechazarPagoPedido(pedido, motivo) {
  if (pedido.estado !== 'por_confirmar') return { ok: false, error: 'Este pago ya se revisó.' };
  const ahora = new Date().toISOString();
  const q = _quienPedidos();
  const rechazo = { motivo: String(motivo || '').trim().slice(0, 200) || 'El comprobante no es válido', por: q.nombre, en: ahora, plazo: hoyTiendaISO() };
  // En transacción: si mientras tanto se confirmó (aquí o en BRILLO), no se pisa.
  const ref = dbFirestore.collection(PEDIDOS_PAGADOS_COLECCION).doc(pedido.id);
  try {
    await dbFirestore.runTransaction(async (tx) => {
      const d = await tx.get(ref);
      if (!d.exists || d.data().estado !== 'por_confirmar') throw new Error('YA_REVISADO');
      tx.update(ref, { estado: 'rechazado', rechazo, historial: [...(d.data().historial || []), _historial('rechazado', rechazo.motivo)], actualizadoEn: ahora });
    });
  } catch (e) {
    if (e && e.message === 'YA_REVISADO') return { ok: false, error: 'Este pago ya se revisó (quizá desde BRILLO). Recarga la lista.' };
    return { ok: false, error: 'No se pudo guardar. Revisa tu conexión.' };
  }
  _notificarPersonaPedido(pedido, `Tu comprobante de pago (${_montoTexto(pedido.total)}) no se pudo validar: ${rechazo.motivo}. Sube otro hoy antes de las 11:59 p.m. o tus piezas regresarán al catálogo.`);
  return { ok: true };
}

// Pasos después de confirmar el pago.
const PASOS_PEDIDO_PAGADO = {
  en_bolsita: { desde: ['confirmado'], soloCategoria: 'no_foranea', boton: 'Guardar en bolsita', aviso: 'Tu pedido pagado ya está en tu bolsita, en la caja de pagados del local. ¡Pasa por él cuando quieras!' },
  empaquetado: { desde: ['confirmado'], soloCategoria: 'foranea', boton: 'Empaquetar', aviso: null },
  enviado: { desde: ['empaquetado'], soloCategoria: 'foranea', boton: 'Marcar enviado', aviso: null },
  entregado: { desde: ['en_bolsita', 'enviado'], boton: 'Ya se entregó', aviso: null }
};

function pasosDisponiblesPedido(pedido) {
  const foranea = pedido.categoria === 'foranea';
  return Object.entries(PASOS_PEDIDO_PAGADO)
    .filter(([, paso]) => paso.desde.includes(pedido.estado))
    .filter(([, paso]) => !paso.soloCategoria || (paso.soloCategoria === 'foranea') === foranea)
    .map(([estado, paso]) => ({ estado, ...paso }));
}

// ============================================================
// CONFIRMAR EN BOLSITA, PIEZA POR PIEZA
// ============================================================
// Cada pieza se marca "en bolsita" o "no la tenemos". Cuando ya se revisaron
// todas: las que no estaban salen del pedido, se recalculan subtotal, envío y
// total, y se habilita el pago (o se cancela si no quedó ninguna).
function _terminarRevisionBolsita(datos, ahora) {
  const piezas = datos.piezas || [];
  if (piezas.some(x => !x.bolsita)) return { piezas };
  const quedan = piezas.filter(x => x.bolsita.estado === 'ok');
  const quitadas = piezas.filter(x => x.bolsita.estado === 'no');
  const subtotal = r2Pedidos(quedan.reduce((s, x) => s + (Number(x.total) || 0), 0));
  const envio = quedan.length ? calcularEnvioPedido(datos.categoria, subtotal) : { envio: 0, gratis: false, sinConfigurar: false };
  const total = r2Pedidos(subtotal + envio.envio);
  const nota = quitadas.length ? `No estaban: ${quitadas.map(x => x.producto).join(', ')}` : 'Todas las piezas fueron confirmadas en bolsita';
  const estado = quedan.length ? 'pago_disponible' : 'cancelado';
  return {
    piezas: quedan,
    terminado: true,
    cambios: {
      estado,
      piezas: quedan,
      ...(quitadas.length ? { piezasQuitadas: [...(datos.piezasQuitadas || []), ...quitadas] } : {}),
      subtotal, envio: envio.envio, envioGratis: !!envio.gratis, envioPorConfirmar: !!envio.sinConfigurar, total,
      bolsitaConfirmadaEn: ahora,
      historial: [...(datos.historial || []), _historial(estado, nota)]
    },
    quitadas, total, estado
  };
}

async function _revisarPiezasBolsita(pedido, decidir) {
  if (pedido.estado !== 'esperando_bolsita') return { ok: false, error: 'Este pedido ya no está esperando confirmación en bolsita.' };
  if (!dbFirestore) return { ok: false, error: 'No se pudo guardar. Revisa tu conexión.' };
  const ahora = new Date().toISOString();
  const q = _quienPedidos();
  const ref = dbFirestore.collection(PEDIDOS_PAGADOS_COLECCION).doc(pedido.id);
  let fin = null;
  try {
    await dbFirestore.runTransaction(async (tx) => {
      const actual = await tx.get(ref);
      if (!actual.exists || actual.data().estado !== 'esperando_bolsita') throw new Error('CAMBIO');
      const datos = actual.data();
      const piezas = (datos.piezas || []).map(x => {
        const d = decidir(x);
        return d && !x.bolsita ? { ...x, bolsita: { estado: d, por: q.nombre, en: ahora } } : x;
      });
      fin = _terminarRevisionBolsita({ ...datos, piezas }, ahora);
      tx.update(ref, fin.terminado ? { ...fin.cambios, actualizadoEn: ahora } : { piezas, actualizadoEn: ahora });
    });
  } catch (e) {
    if (e && e.message === 'CAMBIO') return { ok: false, error: 'Este pedido cambió. Revisa la lista.' };
    return { ok: false, error: 'No se pudo guardar. Revisa tu conexión.' };
  }
  if (fin && fin.terminado) {
    const quitadasTexto = fin.quitadas.length ? ` ${fin.quitadas.length === 1 ? 'Esta pieza no estaba disponible y se quitó' : 'Estas piezas no estaban disponibles y se quitaron'} de tu pedido: ${fin.quitadas.map(x => x.producto).join(', ')}.` : '';
    _notificarPersonaPedido(pedido, fin.estado === 'cancelado'
      ? `Lo sentimos: ninguna de las piezas de tu pedido estaba disponible, así que se canceló.${quitadasTexto}`
      : `¡Tus piezas ya están confirmadas en bolsita! Puedes pagar ${_montoTexto(fin.total)} ahora.${quitadasTexto}`);
  }
  return { ok: true, terminado: !!(fin && fin.terminado), estado: fin && fin.estado };
}

/** Confirma una pieza en bolsita ('ok') o la marca como no disponible ('no'). */
function revisarPiezaBolsitaPedido(pedido, piezaId, decision) {
  return _revisarPiezasBolsita(pedido, x => (x.id === piezaId ? decision : null));
}

/** "Confirmar todas en bolsita": las que falten por revisar quedan confirmadas. */
function confirmarPiezasEnBolsitaPedido(pedido) {
  return _revisarPiezasBolsita(pedido, () => 'ok');
}

/** Solo Admin: deja en 0 la existencia de una pieza que no se encontró al preparar un pedido. */
async function dejarStockEnCeroPorFaltante(pieza) {
  if (!dbFirestore || !pieza.productoId || !pieza.varianteId) return { ok: false, error: 'Esta pieza no está ligada a un producto.' };
  try {
    return await dbFirestore.runTransaction(async (tx) => {
      const ref = dbFirestore.collection(CATALOGO_COLECCION_FIRESTORE).doc(String(pieza.productoId));
      const doc = await tx.get(ref);
      if (!doc.exists) return { ok: false, error: 'Ese producto ya no existe.' };
      const datos = doc.data();
      const variantes = Array.isArray(datos.variantes) ? datos.variantes : [];
      const v = variantes.find(x => x.id === pieza.varianteId);
      if (!v) return { ok: false, error: 'Esa variante ya no existe.' };
      const antes = Number(v.stock) || 0;
      if (antes <= 0) return { ok: true };
      const nuevas = variantes.map(x => (x.id === pieza.varianteId ? { ...x, stock: 0 } : x));
      const cambio = { variantes: nuevas, disponible: nuevas.some(x => (Number(x.stock) || 0) > 0) };
      tx.update(ref, cambio);
      const quien = (typeof obtenerSesionActiva === 'function' && obtenerSesionActiva()?.nombre) || 'Página';
      const ahora = new Date();
      tx.set(dbFirestore.collection('brilloMovimientosStock').doc(`${ahora.getTime()}_${pieza.productoId}_${pieza.varianteId}_${Math.random().toString(36).slice(2, 7)}`), {
        productoId: String(pieza.productoId), varianteId: String(pieza.varianteId), producto: String(datos.nombre || ''),
        variante: typeof etiquetaVariante === 'function' ? etiquetaVariante(v) : '', codigo: String(datos.codigo || ''),
        tipo: 'ajuste', cantidad: -antes, antes, despues: 0, motivo: 'Conteo físico', nota: 'No se encontró al preparar un pedido pagado', por: quien, fecha: ahora.toISOString()
      });
      if (typeof escribirProductoEnResumenDesdeTransaccion === 'function') escribirProductoEnResumenDesdeTransaccion(tx, pieza.productoId, { ...datos, ...cambio });
      if (typeof actualizarVarianteEnCacheLocal === 'function') actualizarVarianteEnCacheLocal(pieza.productoId, pieza.varianteId, 0);
      return { ok: true };
    });
  } catch (e) {
    return { ok: false, error: 'No se pudo cambiar la existencia. Revisa tu conexión.' };
  }
}

async function avanzarPedidoPagado(pedido, estado, datos = {}) {
  const paso = PASOS_PEDIDO_PAGADO[estado];
  if (!paso || !paso.desde.includes(pedido.estado)) return { ok: false, error: 'Ese paso ya no aplica a este pedido.' };
  const ahora = new Date().toISOString();
  const cambios = { estado, actualizadoEn: ahora };
  let nota = '';
  if (estado === 'enviado') {
    const paqueteria = String(datos.paqueteria || '').trim().slice(0, 40);
    const guia = String(datos.guia || '').trim().slice(0, 60);
    if (!guia) return { ok: false, error: 'Escribe el número de guía.' };
    cambios.envioInfo = { paqueteria, guia, en: ahora, por: _quienPedidos().nombre };
    nota = `${paqueteria} ${guia}`.trim();
  }
  // En transacción: solo si sigue en el estado que se ve en pantalla.
  const ref = dbFirestore.collection(PEDIDOS_PAGADOS_COLECCION).doc(pedido.id);
  try {
    await dbFirestore.runTransaction(async (tx) => {
      const d = await tx.get(ref);
      if (!d.exists || d.data().estado !== pedido.estado) throw new Error('CAMBIO');
      cambios.historial = [...(d.data().historial || []), _historial(estado, nota)];
      tx.update(ref, cambios);
    });
  } catch (e) {
    if (e && e.message === 'CAMBIO') return { ok: false, error: 'Este pedido cambió (quizá desde BRILLO). Revisa la lista.' };
    return { ok: false, error: 'No se pudo guardar. Revisa tu conexión.' };
  }
  if (estado === 'en_bolsita') _notificarPersonaPedido(pedido, paso.aviso);
  if (estado === 'enviado') _notificarPersonaPedido(pedido, `¡Tu pedido va en camino! ${cambios.envioInfo.paqueteria ? cambios.envioInfo.paqueteria + ', ' : ''}guía ${cambios.envioInfo.guia}.`);
  return { ok: true };
}

// ---------- Confirmar pago: venta en la "Caja en línea" de BRILLO ----------
// Mismo documento que arma BRILLO (src/pedidos/ventaEnLinea.ts):
// brilloVentas/{folio} con caja 'en_linea', folio y orden de la tienda
// (brilloContadores), su compra para Plan MW (comprasBrillo/vt__folio) y
// el ticket en su historial (brilloTicketsPersona). La existencia ya se
// descontó cuando subió el comprobante.
const IVA_TASA_PEDIDOS = 0.16;
const OPERACION_VENTA_PEDIDOS = 200;
const r2Pedidos = n => Math.round(Number(n || 0) * 100) / 100;

function lineasVentaPedido(pedido) {
  const lineas = (pedido.piezas || []).map((p) => {
    const precioEtiqueta = Number(p.precioEtiqueta) || Number(p.total) || 0;
    const precio = Number(p.total) || 0;
    return {
      productoId: p.productoId || null, varianteId: p.varianteId || null,
      descripcion: [p.producto, p.variante].filter(Boolean).join(' '), nombre: p.producto || '',
      categoria: p.categoria || '', colorOro: p.colorOro || '', variante: p.variante || '', codigo: p.codigo || '',
      material: p.material || '', cantidad: 1, precioEtiqueta,
      descuentoAplicado: precioEtiqueta > 0 ? Math.round((1 - precio / precioEtiqueta) * 100) : 0,
      precioUnitario: precio, importe: precio, esServicio: false
    };
  });
  if (Number(pedido.envio) > 0) {
    lineas.push({
      productoId: null, varianteId: null, descripcion: 'Envío (paquetería)', nombre: 'Envío', categoria: '', colorOro: '', variante: '',
      codigo: '', material: '', cantidad: 1, precioEtiqueta: Number(pedido.envio), descuentoAplicado: 0,
      precioUnitario: Number(pedido.envio), importe: Number(pedido.envio), esServicio: true, tipoServicio: 'envio'
    });
  }
  return lineas;
}

function totalesVentaPedido(lineas) {
  const total = r2Pedidos(lineas.reduce((s, l) => s + l.importe, 0));
  const totalEtiqueta = r2Pedidos(lineas.reduce((s, l) => s + l.precioEtiqueta * l.cantidad, 0));
  const baseSinIva = r2Pedidos(total / (1 + IVA_TASA_PEDIDOS));
  return {
    piezas: lineas.filter(l => !l.esServicio).reduce((s, l) => s + l.cantidad, 0),
    totalEtiqueta, total, descuentoMayoreo: r2Pedidos(totalEtiqueta - total),
    baseSinIva, iva: r2Pedidos(total - baseSinIva),
    totalSouvenirs: r2Pedidos(lineas.filter(l => l.material === 'souvenirs').reduce((s, l) => s + l.importe, 0))
  };
}

// Lo que cuenta como su compra (Plan MW, recompensas): piezas, sin envío.
function compraDeVentaPedido(lineas) {
  let normal = 0;
  let souvenir = 0;
  lineas.forEach((l) => {
    if (l.esServicio) return;
    if (l.material === 'souvenirs') souvenir += l.importe; else normal += l.importe;
  });
  return { normal: r2Pedidos(normal), souvenir: r2Pedidos(souvenir) };
}

function esAdminPedidos() {
  const s = _sesionPedidos();
  return !!(s && s.tipo === 'interna' && s.rol === 'admin');
}

function puedeConfirmarPagos() {
  const s = _sesionPedidos();
  return !!(s && s.tipo === 'interna' && ['staff', 'encargado', 'admin'].includes(s.rol));
}

async function confirmarPagoPedido(pedido, { referencia, montoRecibido } = {}) {
  if (!puedeConfirmarPagos()) return { ok: false, error: 'Solo el equipo de la tienda confirma pagos (registran la venta).' };
  if (pedido.estado !== 'por_confirmar') return { ok: false, error: 'Este pago ya se revisó.' };
  const q = _quienPedidos();
  const fechaDia = hoyTiendaISO();
  const lineas = lineasVentaPedido(pedido);
  const totales = totalesVentaPedido(lineas);
  // Lo que pidió pagar con su saldo a favor; el resto, por transferencia.
  const saldoUsado = Math.min(totales.total, r2Pedidos(Number(pedido.comprobante?.saldoSolicitado) || 0));
  const porTransferir = r2Pedidos(totales.total - saldoUsado);
  const ref = porTransferir > 0 ? String(referencia ?? pedido.comprobante?.referencia ?? '').trim() : '';
  const refNorm = ref.replace(/\s+/g, '').toUpperCase();
  // Sin referencia no se puede saber si esa transferencia ya se registró antes.
  if (porTransferir > 0 && refNorm.length < 4) return { ok: false, error: 'Escribe la referencia (o clave de rastreo) de la transferencia: evita registrar la misma transferencia dos veces.' };
  // Lo que de verdad depositó: si pagó de más, lo que sobra va a su saldo a favor.
  const recibido = porTransferir <= 0 ? 0 : montoRecibido == null ? porTransferir : r2Pedidos(Number(montoRecibido));
  if (porTransferir > 0 && (!Number.isFinite(recibido) || recibido <= 0)) return { ok: false, error: 'Escribe el monto que depositó.' };
  if (recibido < porTransferir) return { ok: false, error: `Depositó menos de lo que faltaba (${_montoTexto(porTransferir)}). Si falta dinero, rechaza el comprobante con el motivo.` };
  const excedente = r2Pedidos(recibido - porTransferir);
  const saldoRef = excedente > 0 || saldoUsado > 0 ? dbFirestore.collection('brilloSaldos').doc(pedido.personaId) : null;
  const pedidoRef = dbFirestore.collection(PEDIDOS_PAGADOS_COLECCION).doc(pedido.id);
  const recibosRef = dbFirestore.collection('brilloContadores').doc('recibos');
  const ordenesRef = dbFirestore.collection('brilloContadores').doc('ordenes');
  const indiceRef = dbFirestore.collection('brilloTicketsPersona').doc(`${pedido.personaId}__${fechaDia.slice(0, 7)}`);
  const refPagoRef = refNorm ? dbFirestore.collection('brilloReferenciasPago').doc(`transferencia_${refNorm}`) : null;
  try {
    const venta = await dbFirestore.runTransaction(async (tx) => {
      const actual = await tx.get(pedidoRef);
      const recibos = await tx.get(recibosRef);
      const ordenes = await tx.get(ordenesRef);
      const indice = await tx.get(indiceRef);
      const usada = refPagoRef ? await tx.get(refPagoRef) : null;
      const saldoSnap = saldoRef ? await tx.get(saldoRef) : null;
      if (!actual.exists || actual.data().estado !== 'por_confirmar') throw new Error('YA_REVISADO');
      if (usada && usada.exists) throw new Error('REF_USADA:' + (usada.data().folio || '?'));
      const numero = Number(recibos.exists ? recibos.data().siguiente : 1) || 1;
      const orden = Number(ordenes.exists ? ordenes.data().siguiente : 1) || 1;
      const folio = `${fechaDia.slice(2, 4)}-${OPERACION_VENTA_PEDIDOS}-${String(numero).padStart(6, '0')}`;
      const ahora = new Date().toISOString();
      const saldoAntes = Number(saldoSnap && saldoSnap.exists ? saldoSnap.data().saldo : 0) || 0;
      if (saldoUsado > saldoAntes + 0.001) throw new Error('SIN_SALDO:' + saldoAntes);
      const saldoFinal = r2Pedidos(saldoAntes - saldoUsado + excedente);
      const v = {
        id: folio, folio, orden, caja: 'en_linea', turnoId: 'en_linea', fechaDia, fechaLocal: ahora,
        cliente: { tipo: pedido.tipoPersona === 'lider' ? 'lider' : 'emprendedora', personaId: pedido.personaId, nombre: pedido.personaNombre, membresia: pedido.usuario || null },
        lineas, totales,
        pagos: [
          ...(saldoUsado > 0 ? [{ metodo: 'saldo_favor', monto: saldoUsado }] : []),
          ...(recibido > 0 ? [{ metodo: 'transferencia', monto: recibido, ...(refNorm ? { referencia: refNorm } : {}) }] : [])
        ],
        recibido: r2Pedidos(recibido + saldoUsado), cambio: 0,
        ...(excedente > 0 ? { excedenteASaldo: excedente } : {}),
        ...(excedente > 0 || saldoUsado > 0 ? { saldoAFavor: { usado: saldoUsado, guardado: excedente, saldoFinal } } : {}),
        cobradoPor: { uid: q.uid, nombre: q.nombre, rol: q.rol },
        equipo: 'Página', estado: 'completada', origen: 'en_linea', pedidoId: pedido.id,
        comentarios: `Pedido en línea ${pedido.id}`
      };
      tx.set(dbFirestore.collection('brilloVentas').doc(folio), { ...v, fecha: firebase.firestore.FieldValue.serverTimestamp() });
      tx.set(recibosRef, { siguiente: numero + 1 }, { merge: true });
      tx.set(ordenesRef, { siguiente: orden + 1 }, { merge: true });
      const compra = compraDeVentaPedido(lineas);
      if (compra.normal + compra.souvenir > 0) {
        tx.set(dbFirestore.collection('comprasBrillo').doc(`vt__${folio}`), {
          tipo: 'venta', folio, personaId: pedido.personaId, personaNombre: pedido.personaNombre, ...compra,
          estado: 'confirmada', fechaCuenta: ahora, origen: 'brillo', por: q.nombre, porRol: q.rol, en: ahora
        });
      }
      const previos = indice.exists ? (indice.data().tickets || []) : [];
      tx.set(indiceRef, {
        personaId: pedido.personaId, mes: fechaDia.slice(0, 7),
        tickets: [...previos, {
          folio, fechaDia, fechaLocal: ahora, total: totales.total, estado: 'completada',
          piezas: lineas.map(l => ({ productoId: l.productoId, codigo: l.codigo, nombre: l.nombre, variante: l.variante, cantidad: l.cantidad, importe: l.importe })),
          cambioFisico: 0, garantias: [], origen: 'en_linea'
        }]
      });
      if (refPagoRef) tx.set(refPagoRef, { metodo: 'transferencia', referencia: refNorm, monto: recibido, folio, fechaDia, fecha: firebase.firestore.FieldValue.serverTimestamp() });
      if (saldoRef) tx.set(saldoRef, { personaId: pedido.personaId, personaNombre: pedido.personaNombre, saldo: saldoFinal, actualizadoEn: ahora, ...(saldoUsado > 0 ? { ultimoMovimiento: `${folio}__uso` } : {}) }, { merge: true });
      if (saldoUsado > 0) tx.set(dbFirestore.collection('brilloSaldoMovimientos').doc(`${folio}__uso`), { personaId: pedido.personaId, tipo: 'uso', monto: saldoUsado, folio, fecha: ahora, por: q.nombre });
      if (excedente > 0) tx.set(dbFirestore.collection('brilloSaldoMovimientos').doc(`${folio}__excedente`), { personaId: pedido.personaId, tipo: 'abono', origen: 'excedente', monto: excedente, folio, fecha: ahora, por: q.nombre });
      tx.update(pedidoRef, {
        estado: 'confirmado',
        venta: { folio, en: ahora, por: q.nombre },
        historial: [...(actual.data().historial || []), { estado: 'confirmado', por: q.nombre, rol: q.rol, en: ahora, nota: `Venta ${folio} · Caja en línea` }],
        actualizadoEn: ahora
      });
      return v;
    });
    _notificarPersonaPedido(pedido, `¡Tu pago de ${_montoTexto(pedido.total)} quedó confirmado! Ticket ${venta.folio}. ${saldoUsado > 0 ? `Se usaron ${_montoTexto(saldoUsado)} de tu saldo a favor. ` : ''}${excedente > 0 ? `Depositaste ${_montoTexto(excedente)} de más: quedaron como tu saldo a favor. ` : ''}${pedido.categoria === 'foranea' ? 'Te avisamos cuando tu paquete vaya en camino.' : 'Te avisamos cuando esté en tu bolsita, en la caja de pagados.'}`);
    return { ok: true, venta, excedente };
  } catch (error) {
    const m = String(error && error.message || '');
    if (m.startsWith('SIN_SALDO:')) return { ok: false, error: `Pidió pagar ${_montoTexto(saldoUsado)} con su saldo a favor, pero ya solo tiene ${_montoTexto(m.split(':')[1])}. Rechaza el pago con ese motivo.` };
    if (m === 'YA_REVISADO') return { ok: false, error: 'Este pago ya se revisó (quizá desde BRILLO). Recarga la lista.' };
    if (m.startsWith('REF_USADA:')) return { ok: false, error: `Esa referencia de transferencia ya se registró antes (folio ${m.split(':')[1]}). Revisa el comprobante.` };
    return { ok: false, error: 'No se pudo confirmar el pago. Revisa tu conexión e inténtalo otra vez.' };
  }
}

// ---------- Mandar a Caja X ----------
// El equipo revisa el comprobante y lo manda a una caja de BRILLO; ahí el
// cajero termina la venta y el ticket (una sola vez). Ya no se registra la
// venta en la Caja en línea: así la compra no queda doble cuando la e/l
// recoge sus piezas.
const CAJAS_PEDIDOS = [{ id: 'caja1', nombre: 'Caja 1' }, { id: 'caja2', nombre: 'Caja 2' }];

async function mandarPagoACaja(pedido, caja, { referencia, montoRecibido } = {}) {
  if (!puedeConfirmarPagos()) return { ok: false, error: 'Solo el equipo de la tienda confirma pagos.' };
  if (pedido.estado !== 'por_confirmar') return { ok: false, error: 'Este pago ya se revisó.' };
  const nombreCaja = (CAJAS_PEDIDOS.find(c => c.id === caja) || {}).nombre || caja;
  const q = _quienPedidos();
  const totales = totalesVentaPedido(lineasVentaPedido(pedido));
  const saldoUsado = Math.min(totales.total, r2Pedidos(Number(pedido.comprobante?.saldoSolicitado) || 0));
  const porTransferir = r2Pedidos(totales.total - saldoUsado);
  const refNorm = porTransferir > 0 ? String(referencia ?? pedido.comprobante?.referencia ?? '').replace(/\s+/g, '').toUpperCase() : '';
  if (porTransferir > 0 && refNorm.length < 4) return { ok: false, error: 'Escribe la referencia (o clave de rastreo) de la transferencia: evita registrar la misma transferencia dos veces.' };
  const recibido = porTransferir <= 0 ? 0 : montoRecibido == null ? porTransferir : r2Pedidos(Number(montoRecibido));
  if (porTransferir > 0 && (!Number.isFinite(recibido) || recibido <= 0)) return { ok: false, error: 'Escribe el monto que depositó.' };
  if (recibido < porTransferir) return { ok: false, error: `Depositó menos de lo que faltaba (${_montoTexto(porTransferir)}). Si falta dinero, rechaza el comprobante con el motivo.` };
  const pedidoRef = dbFirestore.collection(PEDIDOS_PAGADOS_COLECCION).doc(pedido.id);
  const refPagoRef = refNorm ? dbFirestore.collection('brilloReferenciasPago').doc(`transferencia_${refNorm}`) : null;
  try {
    await dbFirestore.runTransaction(async (tx) => {
      const actual = await tx.get(pedidoRef);
      const usada = refPagoRef ? await tx.get(refPagoRef) : null;
      if (!actual.exists || actual.data().estado !== 'por_confirmar') throw new Error('YA_REVISADO');
      if (usada && usada.exists) throw new Error('REF_USADA:' + (usada.data().folio || '?'));
      const ahora = new Date().toISOString();
      tx.update(pedidoRef, {
        estado: 'en_caja',
        enCaja: { caja, referencia: refNorm, monto: recibido, por: q.nombre, en: ahora },
        historial: [...(actual.data().historial || []), { estado: 'en_caja', por: q.nombre, rol: q.rol, en: ahora, nota: `Mandado a ${nombreCaja}` }],
        actualizadoEn: ahora
      });
    });
    _notificarPersonaPedido(pedido, `¡Tu pago de ${_montoTexto(pedido.total)} quedó confirmado! En un momento se genera tu ticket.`);
    return { ok: true, nombreCaja };
  } catch (error) {
    const m = String(error && error.message || '');
    if (m === 'YA_REVISADO') return { ok: false, error: 'Este pago ya se revisó (quizá desde BRILLO). Recarga la lista.' };
    if (m.startsWith('REF_USADA:')) return { ok: false, error: `Esa referencia de transferencia ya se registró antes (folio ${m.split(':')[1]}). Revisa el comprobante.` };
    return { ok: false, error: 'No se pudo mandar a la caja. Revisa tu conexión e inténtalo otra vez.' };
  }
}

// ---------- Apartado liquidado → Pagados ----------
// Las piezas ya se pagaron en el apartado (y ya cuentan como compra): el
// pedido nace confirmado y sigue los pasos de bolsita/empaque y entrega.
async function crearPagadoDesdeApartado(ventana, piezas) {
  if (!piezas || !piezas.length || typeof dbFirestore === 'undefined' || !dbFirestore) return;
  const persona = typeof obtenerPersonaPorId === 'function' ? obtenerPersonaPorId(ventana.usuarioId) : null;
  const categoria = ventana.categoria === 'foranea' ? 'foranea' : (persona?.categoria === 'foranea' ? 'foranea' : 'normal');
  const ahora = new Date().toISOString();
  const id = `PA-${ventana.id}-${piezas.map(p => p.id).join('').slice(-12)}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
  const q = _quienPedidos();
  const subtotal = r2Pedidos(piezas.reduce((s, p) => s + Number(p.total || 0), 0));
  const pedido = {
    id, personaId: ventana.usuarioId, personaNombre: ventana.usuarioNombre || '', usuario: persona?.usuario || '',
    tipoPersona: persona?.tipo === 'lider' ? 'lider' : 'emprendedora', telefono: ventana.telefono || persona?.telefono || '',
    categoria, origen: 'apartado', ventanaId: ventana.id,
    piezas: piezas.map(p => ({ id: p.id, productoId: p.productoId || null, varianteId: p.varianteId || null, producto: p.producto || '', variante: p.variante || '', colorOro: p.colorOro || '', material: p.material || '', precioEtiqueta: Number(p.precioEtiqueta) || 0, total: Number(p.total) || 0 })),
    subtotal, envio: 0, envioGratis: false, total: subtotal,
    // Normal: directo a la caja de pagados solo si todas ya estaban en su bolsita.
    estado: categoria === 'foranea' ? 'confirmado' : piezas.every(p => !!p.enBolsita) ? 'en_bolsita' : 'confirmado',
    historial: [{ estado: 'confirmado', por: q.nombre, rol: q.rol, en: ahora, nota: `Apartado ${ventana.id} liquidado` }],
    dia: hoyTiendaISO(), creadoEn: ahora, actualizadoEn: ahora
  };
  try {
    await dbFirestore.collection(PEDIDOS_PAGADOS_COLECCION).doc(id).set(pedido);
  } catch (e) { /* si falla, el apartado ya quedó liquidado igual */ }
}
