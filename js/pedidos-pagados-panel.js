// MW JOYERÍA — Pedidos → Pagados (Staff / Encargado / Admin)
//
// La pestaña "Pagados" de Pedidos: lo que las e/l pagaron por
// transferencia desde su carrito y los apartados ya liquidados. Mismo
// flujo que BRILLO (src/vistas/Pagados.tsx):
//   Por confirmar → [Confirmar pago | Rechazar]
//   Confirmado → normal: Guardar en bolsita (caja de pagados) → Ya se entregó
//                foránea: Empaquetar → Marcar enviado (guía) → Entregado
// Confirmar pago registra la venta en la "Caja en línea" de BRILLO, por
// eso solo lo hacen Encargado y Administración (igual que cobrar).
// Datos y acciones: js/pedidos-modelo.js.

(function () {
  const $ = id => document.getElementById(id);
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pesos = n => `$${Number(n || 0).toLocaleString('es-MX', { maximumFractionDigits: 2 })}`;
  const FILTROS = {
    activos: { texto: 'En curso', f: p => !ESTADOS_PEDIDO_TERMINADOS.includes(p.estado) },
    esperando_bolsita: { texto: 'Esperando bolsita', f: p => p.estado === 'esperando_bolsita' },
    pago_disponible: { texto: 'Listo para pagar', f: p => p.estado === 'pago_disponible' },
    por_confirmar: { texto: 'Por confirmar pago', f: p => p.estado === 'por_confirmar' || p.estado === 'rechazado' },
    en_caja: { texto: 'En caja (falta ticket)', f: p => p.estado === 'en_caja' },
    por_preparar: { texto: 'Por preparar', f: p => p.estado === 'confirmado' || p.estado === 'empaquetado' },
    en_bolsita: { texto: 'En caja de pagados', f: p => p.estado === 'en_bolsita' },
    enviado: { texto: 'Enviados', f: p => p.estado === 'enviado' },
    entregado: { texto: 'Entregados', f: p => p.estado === 'entregado' },
    todos: { texto: 'Todos', f: () => true }
  };
  let filtro = 'activos';
  let busqueda = '';

  function cuenta(f) { return obtenerPedidosPagados().filter(f).length; }

  function elegirTab(tab) {
    document.querySelectorAll('[data-sea-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.seaTab === tab)));
    $('seaPanel-apartados').hidden = tab !== 'apartados';
    $('seaPanel-pagados').hidden = tab !== 'pagados';
    try {
      const u = new URL(window.location.href);
      if (tab === 'pagados') u.searchParams.set('pagados', '1'); else u.searchParams.delete('pagados');
      history.replaceState(null, '', u);
    } catch (e) { /* noop */ }
  }

  function render() {
    const panel = $('seaPanel-pagados');
    if (!panel) return;
    const num = document.querySelector('[data-sea-tab="pagados"] .pestana-num');
    const pendientes = cuenta(p => p.estado === 'por_confirmar');
    if (num) { num.textContent = pendientes; num.hidden = !pendientes; }

    const q = busqueda.trim().toLowerCase();
    const lista = obtenerPedidosPagados()
      .filter(FILTROS[filtro].f)
      .filter(p => !q || [p.personaNombre, p.usuario, p.id, ...(p.piezas || []).map(x => x.producto)].join(' ').toLowerCase().includes(q))
      .sort((a, b) => {
        const prioridad = Number(b.estado === 'esperando_bolsita') - Number(a.estado === 'esperando_bolsita');
        if (prioridad) return prioridad;
        const ordenFecha = String(b.creadoEn || '').localeCompare(String(a.creadoEn || ''));
        return a.estado === 'esperando_bolsita' ? -ordenFecha : ordenFecha;
      });
    const pendientesBolsita = cuenta(p => p.estado === 'esperando_bolsita');

    const resumen = [
      ['Esperando bolsita', cuenta(p => p.estado === 'esperando_bolsita'), 'esperando_bolsita'],
      ['Listo para pagar', cuenta(p => p.estado === 'pago_disponible'), 'pago_disponible'],
      ['Por confirmar pago', cuenta(p => p.estado === 'por_confirmar'), 'por_confirmar'],
      ['En caja (falta ticket)', cuenta(p => p.estado === 'en_caja'), 'en_caja'],
      ['Por preparar', cuenta(p => p.estado === 'confirmado' || p.estado === 'empaquetado'), 'por_preparar'],
      ['En caja de pagados', cuenta(p => p.estado === 'en_bolsita'), 'en_bolsita'],
      ['Enviados', cuenta(p => p.estado === 'enviado'), 'enviado']
    ];
    panel.innerHTML = `
      <section class="stat-cards pagados-resumen">
        ${resumen.map(([t, n, f]) => `<button type="button" class="stat-card pagados-stat ${filtro === f ? 'activo' : ''}" data-filtro-rapido="${f}"><span><small>${t}</small><strong class="stat-num">${n}</strong></span></button>`).join('')}
      </section>
      <div class="section-head"><h2>Pedidos pagados</h2></div>
      ${pendientesBolsita ? `<p class="pagados-nota"><strong>Prioridad:</strong> hay ${pendientesBolsita} pedido${pendientesBolsita === 1 ? '' : 's'} esperando confirmación en bolsita. Estas reservas no vencen; confirma todas sus piezas lo antes posible.</p>` : ''}
      <div class="toolbar">
        <select class="filter-select" id="pagadosFiltro">${Object.entries(FILTROS).map(([k, v]) => `<option value="${k}" ${k === filtro ? 'selected' : ''}>${v.texto}</option>`).join('')}</select>
        <input class="search" id="pagadosBuscar" type="search" placeholder="Buscar por nombre, pieza o folio..." value="${esc(busqueda)}">
      </div>
      ${lista.length ? `<ul class="pagados-lista pagados-equipo">${lista.map(tarjeta).join('')}</ul>` : '<p class="pagados-vacio">No hay pedidos pagados con este filtro.</p>'}
      ${puedeConfirmarPagos() ? '' : '<p class="pagados-nota">Confirmar un pago registra la venta en la Caja en línea de BRILLO: lo hacen Encargado o Administración. Tú puedes preparar, enviar y entregar.</p>'}`;

    panel.querySelector('#pagadosFiltro').addEventListener('change', e => { filtro = e.target.value; render(); });
    const buscar = panel.querySelector('#pagadosBuscar');
    buscar.addEventListener('input', e => { busqueda = e.target.value; render(); const b = $('pagadosBuscar'); b.focus(); b.setSelectionRange(b.value.length, b.value.length); });
    panel.querySelectorAll('[data-filtro-rapido]').forEach(b => b.addEventListener('click', () => { filtro = filtro === b.dataset.filtroRapido ? 'activos' : b.dataset.filtroRapido; render(); }));
    panel.querySelectorAll('[data-pagado-accion]').forEach(b => b.addEventListener('click', () => accion(b.dataset.pagadoId, b.dataset.pagadoAccion)));
    panel.querySelectorAll('[data-pieza-accion]').forEach(b => b.addEventListener('click', () => { b.disabled = true; revisarPieza(b.dataset.pagadoId, b.dataset.piezaId, b.dataset.piezaAccion); }));
    cargarFotos(panel);
  }

  function tarjeta(p) {
    const info = ESTADOS_PEDIDO_PAGADO[p.estado] || { texto: p.estado, clase: '' };
    const foranea = p.categoria === 'foranea';
    const acciones = [];
    if (p.estado === 'esperando_bolsita') {
      const faltan = (p.piezas || []).filter(x => !x.bolsita).length;
      if (faltan > 1) acciones.push(`<button type="button" class="action-btn detail-action" data-pagado-accion="confirmar_bolsita" data-pagado-id="${esc(p.id)}">Confirmar las ${faltan} que faltan</button>`);
    }
    if (p.estado === 'por_confirmar') {
      acciones.push(`<button type="button" class="action-btn primary-action" data-pagado-accion="confirmar" data-pagado-id="${esc(p.id)}">Revisar y mandar a caja</button>`);
      acciones.push(`<button type="button" class="action-btn danger-action" data-pagado-accion="rechazar" data-pagado-id="${esc(p.id)}">Rechazar comprobante</button>`);
    }
    pasosDisponiblesPedido(p).forEach(paso => {
      acciones.push(`<button type="button" class="action-btn ${paso.estado === 'entregado' ? 'detail-action' : 'primary-action'}" data-pagado-accion="${paso.estado}" data-pagado-id="${esc(p.id)}">${esc(paso.boton)}</button>`);
    });
    const fecha = new Date(p.creadoEn).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    return `
      <li class="pagado-tarjeta">
        <div class="pagado-cabeza">
          <div>
            <strong>${esc(p.personaNombre)}</strong>
            <small>${esc(p.usuario || '')}${p.telefono ? ` · ${esc(p.telefono)}` : ''} · ${fecha}</small>
          </div>
          <span class="status ${info.clase}">${esc(info.texto)}</span>
        </div>
        <div class="pagado-etiquetas">
          ${p.estado === 'esperando_bolsita' ? '<span class="badge" style="background:#fff1d6;color:#805600;font-weight:700;">Prioridad · confirmar bolsita</span>' : ''}
          ${foranea ? '<span class="badge">Foránea · envío</span>' : '<span class="badge">Recoge en tienda</span>'}
          <span class="badge">${p.origen === 'apartado' ? 'De su apartado' : 'Pagó su carrito'}</span>
          ${p.venta ? `<span class="badge">Ticket ${esc(p.venta.folio)}</span>` : ''}
        </div>
        <ul class="pagado-piezas-lista">
          ${(p.piezas || []).map(x => piezaHtml(p, x)).join('')}
          ${(p.piezasQuitadas || []).map(x => `<li class="pagado-pieza pieza-quitada"><span class="pagado-pieza-foto" data-foto-producto="${esc(x.productoId || '')}"></span><span class="pagado-pieza-texto"><s>${esc(x.producto)}</s><small>No estaba disponible · se quitó del pedido</small></span><span></span></li>`).join('')}
          ${totalesHtml(p)}
        </ul>
        ${p.comprobante?.referencia ? `<p class="pagado-ref">Referencia: <strong>${esc(p.comprobante.referencia)}</strong></p>` : ''}
        ${Number(p.comprobante?.saldoSolicitado) > 0 ? `<p class="pagado-ref"><strong>Usa ${pesos(Math.min(Number(p.total) || 0, Number(p.comprobante.saldoSolicitado)))} de su saldo a favor</strong></p>` : ''}
        ${p.estado === 'rechazado' ? `<p class="pagado-ref">Rechazado: ${esc(p.rechazo?.motivo || '')}. Puede mandar otro comprobante hoy; si no, las piezas regresan al catálogo.</p>` : ''}
        ${p.envioInfo ? `<p class="pagado-ref">Guía ${esc(p.envioInfo.paqueteria)} <strong>${esc(p.envioInfo.guia)}</strong></p>` : ''}
        ${acciones.length ? `<div class="pagado-acciones">${acciones.join('')}</div>` : ''}
      </li>`;
  }

  // Cada pieza: foto (se agranda), nombre, precio etiqueta (para buscarla) y,
  // si espera bolsita, sus botones para confirmarla una por una.
  function piezaHtml(p, x) {
    const variante = x.variante && x.variante !== 'Única' ? ` · ${esc(x.variante)}` : '';
    const datos = [x.codigo, x.colorOro].filter(Boolean).map(esc).join(' · ');
    let estado = '';
    if (p.estado === 'esperando_bolsita') {
      if (x.bolsita?.estado === 'ok') estado = '<span class="status status-active">En bolsita</span>';
      else if (x.bolsita?.estado === 'no') estado = '<span class="status status-cancelled">No la tenemos</span>';
      else estado = `<span class="pagado-pieza-botones"><button type="button" class="action-btn primary-action" data-pieza-accion="ok" data-pagado-id="${esc(p.id)}" data-pieza-id="${esc(x.id)}">En bolsita</button><button type="button" class="action-btn danger-action" data-pieza-accion="no" data-pagado-id="${esc(p.id)}" data-pieza-id="${esc(x.id)}">No la tenemos</button></span>`;
    }
    return `<li class="pagado-pieza">
      <span class="pagado-pieza-foto" data-foto-producto="${esc(x.productoId || '')}" data-foto-alt="${esc(x.producto)}"></span>
      <span class="pagado-pieza-texto"><strong>${esc(x.producto)}${variante}</strong>${datos ? `<small>${datos}</small>` : ''}${estado}</span>
      <span class="pagado-pieza-precio" title="Precio etiqueta">${pesos(etiquetaPieza(x))}<small>etiqueta</small></span>
    </li>`;
  }

  // Precio etiqueta de la pieza, solo para mostrarlo: el de la pieza o, si no
  // lo trae (pedidos de un apartado liquidado), el del catálogo. Lo que se
  // cobra no cambia (sigue con su descuento).
  function etiquetaPieza(x) {
    const propio = Number(x.precioEtiqueta);
    if (propio > 0) return propio;
    const producto = typeof obtenerCatalogoStaffStorage === 'function' && x.productoId ? obtenerCatalogoStaffStorage().find(c => c.id === x.productoId) : null;
    const delCatalogo = Number(producto && producto.precioEtiqueta);
    return delCatalogo > 0 ? delCatalogo : Number(x.total) || 0;
  }

  // Piezas a precio etiqueta (sin la línea del descuento); el total ya con su descuento (y envío).
  function totalesHtml(p) {
    const etiqueta = (p.piezas || []).reduce((s, x) => s + etiquetaPieza(x), 0);
    const subtotal = Number(p.subtotal ?? (p.piezas || []).reduce((s, x) => s + (Number(x.total) || 0), 0));
    const descuento = Math.round((etiqueta - subtotal) * 100) / 100;
    return `
      ${descuento > 0 ? `<li class="pagado-subtotal"><span>Precio etiqueta</span><span>${pesos(etiqueta)}</span></li>` : ''}
      ${Number(p.envio) > 0 ? `<li class="pagado-subtotal"><span>Envío</span><span>${pesos(p.envio)}</span></li>` : ''}
      ${p.envioPorConfirmar ? '<li class="pagado-subtotal"><span>Envío</span><span>Sin costo configurado</span></li>' : ''}
      <li class="pagado-total"><span>Total a pagar</span><strong>${pesos(p.total)}</strong></li>`;
  }

  // Fotos: miniatura de cada producto; al tocarla se ve en grande.
  function cargarFotos(panel) {
    if (typeof cargarMiniaturaProducto !== 'function') return;
    panel.querySelectorAll('[data-foto-producto]').forEach(el => {
      const id = el.dataset.fotoProducto;
      if (!id) return;
      cargarMiniaturaProducto(id).then(src => {
        if (!src || !el.isConnected) return;
        el.innerHTML = `<img src="${src}" alt="${el.dataset.fotoAlt || ''}" data-zoom="${src}" data-zoom-alt="${el.dataset.fotoAlt || ''}" loading="lazy">`;
        const img = el.querySelector('img');
        img.addEventListener('click', async (e) => {
          e.stopPropagation();
          let grande = src;
          try { if (typeof cargarGaleriaProducto === 'function') grande = (await cargarGaleriaProducto(id))[0]?.src || src; } catch (_) { /* se queda la chica */ }
          if (typeof abrirImagenEnGrande === 'function') abrirImagenEnGrande(grande, el.dataset.fotoAlt || '');
        });
      }).catch(() => {});
    });
  }

  async function revisarPieza(id, piezaId, decision) {
    const p = obtenerPedidosPagados().find(x => x.id === id);
    const pieza = p && (p.piezas || []).find(x => x.id === piezaId);
    if (!p || !pieza) return;
    const r = await revisarPiezaBolsitaPedido(p, piezaId, decision);
    if (!r.ok) { toast(r.error); return; }
    if (r.terminado) toast(r.estado === 'cancelado' ? 'Ninguna pieza estaba disponible: el pedido se canceló y se le avisó.' : 'Pedido revisado: se habilitó el pago y se le avisó.');
    // Solo Admin decide qué pasa con la existencia de la pieza que no estaba.
    if (decision === 'no' && typeof esAdminPedidos === 'function' && esAdminPedidos()) {
      const box = modal(`
        <h2>¿Qué hacemos con su existencia?</h2>
        <p><strong>${esc(pieza.producto)}</strong>${pieza.codigo ? ` (${esc(pieza.codigo)})` : ''} no se encontró al preparar el pedido.</p>
        <p class="muted">Si de verdad ya no hay, déjala en 0 para que nadie más la aparte. Si sí existe pero no la tenían a la mano, deja la existencia como está.</p>
        <div class="modal-actions">
          <button type="button" class="action-btn detail-action" data-close>Dejar la existencia como está</button>
          <button type="button" class="action-btn primary-action" data-stock-cero>Dejar en 0</button>
        </div>`);
      box.querySelector('[data-stock-cero]').addEventListener('click', async () => {
        const r2 = await dejarStockEnCeroPorFaltante(pieza);
        cerrar();
        toast(r2.ok ? 'Listo: la existencia quedó en 0.' : r2.error);
      });
    }
  }

  function modal(html) {
    const box = $('modalBox');
    box.innerHTML = `<button class="modal-close" data-close aria-label="Cerrar">&times;</button>${html}`;
    $('modalOverlay').classList.add('open');
    box.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', cerrar));
    return box;
  }
  function cerrar() { $('modalOverlay').classList.remove('open'); }
  function toast(t) { if (typeof mostrarToast === 'function') mostrarToast(t); }

  async function accion(id, que) {
    const p = obtenerPedidosPagados().find(x => x.id === id);
    if (!p) return;
    if (que === 'confirmar') return revisarPago(p);
    if (que === 'confirmar_bolsita') {
      const r = await confirmarPiezasEnBolsitaPedido(p);
      toast(r.ok ? (r.estado === 'cancelado' ? 'Ninguna pieza estaba disponible: el pedido se canceló.' : 'Piezas confirmadas en bolsita. Se habilitó el pago.') : r.error);
      return;
    }
    if (que === 'ver') return verComprobante(p);
    if (que === 'rechazar') return rechazar(p);
    if (que === 'enviado') return marcarEnviado(p);
    const r = await avanzarPedidoPagado(p, que);
    toast(r.ok ? (que === 'en_bolsita' ? 'Listo: en su bolsita, en la caja de pagados. Se le avisó.' : que === 'entregado' ? 'Pedido entregado.' : 'Listo.') : r.error);
  }

  async function verComprobante(p) {
    const box = modal(`<h3>Comprobante de ${esc(p.personaNombre)}</h3><div class="comprobante-grande">Cargando…</div>`);
    const url = await leerComprobantePedido(p.id);
    box.querySelector('.comprobante-grande').innerHTML = url ? `<img src="${url}" alt="Comprobante de pago">` : 'No se encontró la foto del comprobante.';
  }

  async function revisarPago(p) {
    // Si pidió pagar con su saldo a favor, solo se transfiere lo que falta.
    const conSaldo = Math.min(Number(p.total) || 0, Number(p.comprobante?.saldoSolicitado) || 0);
    const porTransferir = Math.round(((Number(p.total) || 0) - conSaldo) * 100) / 100;
    const box = modal(`
      <h3>Confirmar pago de ${esc(p.personaNombre)} y mandarlo a caja</h3>
      <p class="modal-sub">Total: <strong>${pesos(p.total)}</strong>${Number(p.envio) > 0 ? ` (incluye envío ${pesos(p.envio)})` : ''} · ${p.piezas.length} pieza${p.piezas.length === 1 ? '' : 's'}</p>
      ${conSaldo > 0 ? `<p class="modal-sub">Pidió pagar <strong>${pesos(conSaldo)}</strong> con su <strong>saldo a favor</strong>: se le descuenta al confirmar.${porTransferir > 0 ? ` Por transferencia: <strong>${pesos(porTransferir)}</strong>.` : ' Su saldo cubre todo: no hay transferencia que revisar.'}</p>` : ''}
      <div ${porTransferir > 0 ? '' : 'hidden'}>
      <p class="modal-sub">Revisa el comprobante que te mandó.</p>
      <label class="comprobante-ref">Referencia de la transferencia (obligatoria)
        <input type="text" id="confRef" maxlength="60" value="${esc(p.comprobante?.referencia || '')}" placeholder="Obligatoria: referencia o clave de rastreo">
      </label>
      <label class="comprobante-ref">Monto que depositó
        <input type="text" inputmode="decimal" id="confMonto" value="${porTransferir}">
      </label>
      </div>
      <p class="modal-sub" id="confDeMas" hidden></p>
      <p class="modal-sub">Revisa que el dinero ya esté en la cuenta. Al mandarlo a una caja, el cajero termina la venta y el ticket en BRILLO (ahí puede corregir la referencia). Solo ahí se registra la compra, una vez. Llévale las piezas.</p>
      <p class="error-comprobante" id="confError" hidden></p>
      <div class="carrito-paso-botones">
        <button type="button" class="btn btn-outline" data-close>Cancelar</button>
        ${CAJAS_PEDIDOS.map(c => `<button type="button" class="btn btn-primary" data-caja="${c.id}">Mandar a ${c.nombre}</button>`).join('')}
      </div>`);
    const leerMontoConf = () => {
      const t = String(box.querySelector('#confMonto').value || '').replace(/[$\s,]/g, '');
      const n = Number(t);
      return t && Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
    };
    const avisoDeMas = () => {
      const n = leerMontoConf();
      const d = n == null ? 0 : Math.round((n - porTransferir) * 100) / 100;
      const el = box.querySelector('#confDeMas');
      el.hidden = d === 0 || n == null;
      el.innerHTML = d > 0 ? `Depositó <strong>${pesos(d)}</strong> de más: se guardan como su <strong>saldo a favor</strong>.` : d < 0 ? `Depositó menos del total (faltan ${pesos(-d)}). Si falta dinero, rechaza el comprobante.` : '';
    };
    box.querySelector('#confMonto').addEventListener('input', avisoDeMas);
    box.querySelectorAll('[data-caja]').forEach(b => b.addEventListener('click', async (e) => {
      const montoRecibido = porTransferir > 0 ? leerMontoConf() : 0;
      if (montoRecibido == null) { const err = box.querySelector('#confError'); err.textContent = 'Escribe el monto que depositó, como 1250 o 1250.50.'; err.hidden = false; return; }
      const texto = e.target.textContent;
      box.querySelectorAll('[data-caja]').forEach(x => { x.disabled = true; });
      e.target.textContent = 'Mandando…';
      const r = await mandarPagoACaja(p, b.getAttribute('data-caja'), { referencia: box.querySelector('#confRef').value, montoRecibido });
      if (!r.ok) { const err = box.querySelector('#confError'); err.textContent = r.error; err.hidden = false; box.querySelectorAll('[data-caja]').forEach(x => { x.disabled = false; }); e.target.textContent = texto; return; }
      cerrar();
      toast(`Pago confirmado y mandado a ${r.nombreCaja}: ahí el cajero genera el ticket. Llévale las piezas. Se le avisó a ${p.personaNombre}.`);
    }));
  }

  function rechazar(p) {
    const box = modal(`
      <h3>Rechazar comprobante</h3>
      <p class="modal-sub">${esc(p.personaNombre)} podrá subir otro hoy antes de las 11:59 p.m.; si no, sus piezas regresan al catálogo.</p>
      <label class="comprobante-ref">Motivo (se lo decimos a ella)
        <input type="text" id="rechMotivo" maxlength="200" placeholder="Ej. No se ve el monto / no ha llegado la transferencia">
      </label>
      <p class="error-comprobante" id="rechError" hidden></p>
      <div class="carrito-paso-botones">
        <button type="button" class="btn btn-outline" data-close>Cancelar</button>
        <button type="button" class="btn btn-primary" id="rechBtn">Rechazar</button>
      </div>`);
    box.querySelector('#rechBtn').addEventListener('click', async (e) => {
      e.target.disabled = true;
      const r = await rechazarPagoPedido(p, box.querySelector('#rechMotivo').value);
      if (!r.ok) { const err = box.querySelector('#rechError'); err.textContent = r.error; err.hidden = false; e.target.disabled = false; return; }
      cerrar(); toast('Comprobante rechazado. Se le avisó.');
    });
  }

  function marcarEnviado(p) {
    const box = modal(`
      <h3>Marcar enviado</h3>
      <label class="comprobante-ref">Paquetería
        <select id="envPaq"><option>Estafeta</option><option>FedEx</option><option>Otra</option></select>
      </label>
      <label class="comprobante-ref">Número de guía
        <input type="text" id="envGuia" maxlength="60" autocomplete="off">
      </label>
      <p class="error-comprobante" id="envError" hidden></p>
      <div class="carrito-paso-botones">
        <button type="button" class="btn btn-outline" data-close>Cancelar</button>
        <button type="button" class="btn btn-primary" id="envBtn">Marcar enviado</button>
      </div>`);
    box.querySelector('#envBtn').addEventListener('click', async (e) => {
      e.target.disabled = true;
      const r = await avanzarPedidoPagado(p, 'enviado', { paqueteria: box.querySelector('#envPaq').value, guia: box.querySelector('#envGuia').value });
      if (!r.ok) { const err = box.querySelector('#envError'); err.textContent = r.error; err.hidden = false; e.target.disabled = false; return; }
      cerrar(); toast('Enviado. Se le mandó la guía.');
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const tabs = document.querySelector('.pedidos-sea-tabs');
    if (!tabs) return;
    tabs.addEventListener('click', e => { const b = e.target.closest('[data-sea-tab]'); if (b) elegirTab(b.dataset.seaTab); });
    const params = new URLSearchParams(window.location.search);
    if (params.get('pagados') === '1') {
      elegirTab('pagados');
      if (params.get('buscar')) busqueda = params.get('buscar');
    } else {
      elegirTab('apartados');
    }
    await pedidosPagadosRepoListo;
    render();
    window.addEventListener('mw:pedidos-pagados-actualizados', () => {
      // No repintar mientras escribe en el buscador (perdería el foco).
      if (document.activeElement && document.activeElement.id === 'pagadosBuscar') return render();
      render();
    });
  });
})();
