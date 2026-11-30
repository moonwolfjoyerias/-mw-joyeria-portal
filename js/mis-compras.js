// MW JOYERÍA — Mis compras (Emprendedora / Líder)
//
// Al abrir solo se ve lo de hoy, sin cargar todo el historial:
//  1. Resumen: lo que lleva en la quincena y en el mes (lo que cuenta para su
//     rango, comisiones, rifa y constancia). Desde la quincena del 1 de
//     diciembre de 2026 sale de lo que registra BRILLO (caja, pedidos en
//     línea confirmados y apartados liquidados; lo pagado sin souvenirs);
//     antes, del registro de Aronium que carga la tienda.
//  2. Sus pedidos en curso (pagados por la página) con su estado.
//  3. El buscador de compras (js/mis-tickets.js): por pieza, código, ticket
//     y fechas. Solo lee al buscar.
//  4. Quincenas anteriores (Aronium): plegado; se pinta al abrirlo.

const INICIO_PUNTOS_BRILLO_MIS_COMPRAS = '2026-12';

document.addEventListener('DOMContentLoaded', async () => {
  if (typeof comprasAroniumListo !== 'undefined') await comprasAroniumListo;
  if (typeof comprasBrilloListo !== 'undefined') await comprasBrilloListo;
  if (typeof pedidosPagadosRepoListo !== 'undefined') await pedidosPagadosRepoListo;
  renderMisCompras();
  window.addEventListener('mw:compras-brillo-actualizadas', renderMisCompras);
  window.addEventListener('mw:pedidos-pagados-actualizados', renderPedidosMisCompras);
});

function fmtMoneyMisCompras(n) {
  return '$' + Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function _diaTiendaMisCompras(iso) {
  try { return new Date(iso || Date.now()).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }); } catch (e) { return ''; }
}

function _personaMisCompras() {
  const sesion = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
  return sesion && sesion.personaId ? sesion.personaId : null;
}

// Lo que cuenta de cada registro de BRILLO (igual que BRILLO src/compras/puntos.ts).
function _montoQueCuentaMisCompras(r) {
  if (r.estado !== 'confirmada' || !r.fechaCuenta) return 0;
  if (r.tipo === 'venta') return Math.max(0, Number(r.normal) || 0);
  if (r.tipo === 'apartado') return Math.max(0, Number(r.monto) || 0);
  return 0;
}

// { quincena, mes, etiquetaQuincena, fuente }
function resumenPuntosMisCompras(personaId) {
  const hoy = _diaTiendaMisCompras();
  const mk = hoy.slice(0, 7);
  const periodo = Number(hoy.slice(8, 10)) <= 15 ? 1 : 2;
  const nombreMes = new Date(`${mk}-15T12:00:00`).toLocaleDateString('es-MX', { month: 'long' });
  const ultimo = new Date(Number(mk.slice(0, 4)), Number(mk.slice(5, 7)), 0).getDate();
  const etiquetaQuincena = periodo === 1 ? `1 al 15 de ${nombreMes}` : `16 al ${ultimo} de ${nombreMes}`;
  if (mk >= INICIO_PUNTOS_BRILLO_MIS_COMPRAS) {
    let quincena = 0; let mes = 0;
    const registros = typeof registrosComprasBrilloPersona === 'function' ? registrosComprasBrilloPersona(personaId) : [];
    registros.forEach(r => {
      const monto = _montoQueCuentaMisCompras(r);
      if (!monto) return;
      const dia = _diaTiendaMisCompras(r.fechaCuenta);
      if (dia.slice(0, 7) !== mk) return;
      mes += monto;
      if ((Number(dia.slice(8, 10)) <= 15 ? 1 : 2) === periodo) quincena += monto;
    });
    return { quincena, mes, etiquetaQuincena, fuente: 'brillo' };
  }
  const mias = (typeof COMPRAS_ARONIUM_MIAS !== 'undefined' && COMPRAS_ARONIUM_MIAS) || {};
  const q = mias[`${mk}-p${periodo}`];
  const p1 = Number((mias[`${mk}-p1`] || {}).cuenta || 0);
  const p2 = Number((mias[`${mk}-p2`] || {}).cuenta || 0);
  return { quincena: Number((q || {}).cuenta || 0), mes: p1 + p2, etiquetaQuincena, fuente: 'aronium' };
}

function renderMisCompras() {
  const personaId = _personaMisCompras();
  const resumen = document.getElementById('misComprasResumen');
  if (resumen && personaId) {
    const r = resumenPuntosMisCompras(personaId);
    resumen.innerHTML = `
      <div class="mis-compras-resumen">
        <div class="mis-compras-dato">
          <span>Esta quincena</span>
          <strong>${fmtMoneyMisCompras(r.quincena)}</strong>
          <small>${r.etiquetaQuincena}</small>
        </div>
        <div class="mis-compras-dato">
          <span>Este mes</span>
          <strong>${fmtMoneyMisCompras(r.mes)}</strong>
          <small>${r.fuente === 'brillo' ? 'Tienda, pedidos en línea y apartados' : 'Registro de la tienda'}</small>
        </div>
      </div>
      <p class="cfg-card-sub mis-compras-nota">Cuenta lo que pagas (con tu descuento, sin souvenirs) en la tienda, en tus pedidos en línea ya confirmados y en tus apartados liquidados. Es lo que suma para tu rango, comisiones, rifa y constancia.</p>
      <div id="misComprasPedidos"></div>`;
    renderPedidosMisCompras();
  }
  renderAnterioresMisCompras();
}

function renderPedidosMisCompras() {
  const cont = document.getElementById('misComprasPedidos');
  const personaId = _personaMisCompras();
  if (!cont || !personaId) return;
  const terminados = typeof ESTADOS_PEDIDO_TERMINADOS !== 'undefined' ? ESTADOS_PEDIDO_TERMINADOS : ['entregado', 'vencido', 'cancelado'];
  const estados = typeof ESTADOS_PEDIDO_PAGADO !== 'undefined' ? ESTADOS_PEDIDO_PAGADO : {};
  const pedidos = (typeof obtenerPedidosPagados === 'function' ? obtenerPedidosPagados() : [])
    .filter(p => p.personaId === personaId && !terminados.includes(p.estado));
  const link = (typeof PORTAL_LINKS !== 'undefined' && PORTAL_LINKS.apartados) ? `${PORTAL_LINKS.apartados}#pagados` : '#';
  cont.innerHTML = `
    <div class="cfg-card mis-compras-pedidos">
      <h3 class="cfg-card-title">Mis pedidos en curso</h3>
      ${pedidos.length ? `<ul class="mis-tickets-lista">${pedidos.map(p => {
        const e = estados[p.estado] || { texto: p.estado, clase: 'status-pending' };
        const piezas = (p.piezas || []).length;
        const fecha = p.creadoEn ? new Date(p.creadoEn).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '';
        return `<li><a class="mis-ticket" href="${link}">
          <span><strong>Pedido del ${fecha}</strong><small>${piezas} pieza${piezas === 1 ? '' : 's'}${p.venta && p.venta.folio ? ` · Ticket ${escapeHTML(p.venta.folio)}` : ''}</small></span>
          <span class="mis-pedido-derecha"><span class="status ${e.clase}">${escapeHTML(e.texto)}</span><strong>${fmtMoneyMisCompras(p.total)}</strong></span>
        </a></li>`;
      }).join('')}</ul>` : '<p class="cfg-card-sub" style="margin:0;">No tienes pedidos en curso. Cuando pagues un pedido en línea, aquí verás su estado.</p>'}
    </div>`;
}

// ---------- Quincenas anteriores (Aronium), plegado ----------

function etiquetaQuincenaMisCompras(clave) {
  const [anio, mes, sub] = clave.split('-');
  const nombreMes = new Date(Number(anio), Number(mes) - 1, 1).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
  return `${sub === 'p1' ? '1ª' : '2ª'} quincena de ${nombreMes}`;
}

function fechaCortaMisCompras(iso) {
  if (!iso) return '';
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
}

function renderAnterioresMisCompras() {
  const wrap = document.getElementById('misComprasContenido');
  if (!wrap) return;
  const mias = (typeof COMPRAS_ARONIUM_MIAS !== 'undefined' && COMPRAS_ARONIUM_MIAS) || {};
  const claves = [...new Set([...(typeof quincenasAroniumImportadas === 'function' ? quincenasAroniumImportadas() : []), ...Object.keys(mias)])].sort().reverse();
  if (!claves.length) { wrap.innerHTML = ''; return; }
  wrap.innerHTML = `
    <details class="cfg-card mis-compras-anteriores">
      <summary>Quincenas anteriores (registro de la tienda)</summary>
      <div class="compras-quincenas" data-pendiente="1"></div>
    </details>`;
  const det = wrap.querySelector('details');
  det.addEventListener('toggle', () => {
    const lista = det.querySelector('[data-pendiente]');
    if (!det.open || !lista) return;
    lista.removeAttribute('data-pendiente');
    lista.innerHTML = claves.map(clave => {
      const q = mias[clave];
      if (!q) {
        return `<div class="compra-quincena"><div class="compra-quincena-cabeza"><h3>${etiquetaQuincenaMisCompras(clave)}</h3><span class="compra-quincena-monto">${fmtMoneyMisCompras(0)}</span></div></div>`;
      }
      const pagos = q.pagos || {};
      const formas = typeof FORMAS_PAGO_QUE_CUENTAN !== 'undefined' ? FORMAS_PAGO_QUE_CUENTAN : [];
      const etiquetas = typeof ETIQUETAS_FORMAS_PAGO !== 'undefined' ? ETIQUETAS_FORMAS_PAGO : {};
      const cuentan = formas.filter(f => pagos[f]).map(f => `<span>${etiquetas[f] || f}: <strong>${fmtMoneyMisCompras(pagos[f])}</strong></span>`);
      return `
        <div class="compra-quincena">
          <div class="compra-quincena-cabeza">
            <h3>${etiquetaQuincenaMisCompras(clave)} <span class="aronium-meta">${fechaCortaMisCompras(q.desde)} al ${fechaCortaMisCompras(q.hasta)}</span></h3>
            <span class="compra-quincena-monto">${fmtMoneyMisCompras(q.cuenta)}</span>
          </div>
          ${cuentan.length ? `<div class="compra-quincena-desglose">${cuentan.join('')}</div>` : ''}
        </div>`;
    }).join('');
  });
}
