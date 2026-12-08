// MW JOYERÍA — Apartados: renderizado y utilidades comunes a los 3
// controladores por rol (Staff/Encargado/Admin).
//
// Se carga como <script> global igual que los tres, así que las
// funciones de aquí abajo referencian variables declaradas en el
// archivo del controlador de cada página (`ventanas`, `filtroEstado`,
// `terminoBusqueda`, `filasExpandidas`, `MENSAJE_WHATSAPP_VENCIDO`) y
// funciones que sí difieren por rol y por eso se quedaron en cada
// controlador (`agregarEventosFilas`, `abrirModalNuevaVentana`,
// `abrirModalConfirmarDeposito`, `abrirModalLiquidar`) — todas
// resueltas en tiempo de ejecución vía el ámbito global compartido
// entre <script> clásicos, no en tiempo de declaración.
//
// La diferencia real entre roles es solo el flujo de autorización
// (Staff pide usuario/contraseña de nuevo; Encargado/Admin muestran un
// modal de confirmación con mensaje dinámico) — eso permanece en
// cada controlador.

function guardarVentanas() {
  guardarVentanasApartado(ventanas);
}

// usuarioNombre es una copia del nombre al abrir la ventana: si la persona
// tiene cuenta y después le cambiaron el nombre, aquí se pone el actual (y
// se guarda una sola vez, para que también se vea así en el resto del
// portal). Las ventanas de clientas sin cuenta se quedan como están.
function sincronizarNombresVentanas() {
  if (typeof obtenerPersonaPorId !== "function" || typeof nombreCompletoPersona !== "function") return;
  let huboCambios = false;
  ventanas.forEach(v => {
    const persona = v.usuarioId ? obtenerPersonaPorId(v.usuarioId) : null;
    const nombreActual = persona ? nombreCompletoPersona(persona).trim() : "";
    if (nombreActual && nombreActual !== v.usuarioNombre) {
      v.usuarioNombre = nombreActual;
      huboCambios = true;
    }
  });
  if (huboCambios) guardarVentanas();
}

// BUG reportado tras lanzar a producción: la fila de detalle de cada
// pieza mostraba un cuadro morado con el texto literal "MW" en vez de
// la foto real del producto — mismo criterio de ruta que ya usa
// normalizarImagenProducto() en staff/encargado/admin-catalogo.js (esta
// página también vive a dos niveles de /portal/).
function normalizarImagenApartadoPanel(imagen) {
  if (!imagen) return '../../assets/images/isotipo-morado.png';
  if (imagen.startsWith('../assets/')) return `../../${imagen.slice(3)}`;
  return imagen;
}

// Staff/Encargado/Admin ven el precio etiqueta de cada pieza (no el
// precio emprendedora con el que se cobra). Piezas apartadas antes de
// guardarlo: el del catálogo actual; si el producto ya no existe, el
// precio de la pieza.
function precioEtiquetaPiezaPanel(pieza) {
  if (Number(pieza.precioEtiqueta) > 0) return Number(pieza.precioEtiqueta);
  const producto = typeof obtenerCatalogoStaffStorage === 'function'
    ? obtenerCatalogoStaffStorage().find(p => p.id === pieza.productoId)
    : null;
  return Number(producto?.precioEtiqueta) || Number(pieza.total) || 0;
}

function fotoPiezaApartadoPanel(pieza) {
  const producto = typeof obtenerCatalogoStaffStorage === 'function'
    ? obtenerCatalogoStaffStorage().find(p => p.id === pieza.productoId)
    : null;
  return normalizarImagenApartadoPanel(producto && typeof fotoPrincipalProducto === 'function' ? fotoPrincipalProducto(producto) : producto?.imagen);
}

function descripcionPiezaApartadoPanel(pieza) {
  const producto = typeof obtenerCatalogoStaffStorage === 'function'
    ? obtenerCatalogoStaffStorage().find(p => p.id === pieza.productoId)
    : null;
  return String(producto?.descripcion || '').trim();
}

// LOG-11 de la auditoría: expandir la fila para ver sus piezas ya
// cuenta como "revisar" el cambio que la clienta hizo — quita el aviso
// de la fila sin necesitar un botón aparte. Se llama desde los 3
// controladores (staff/encargado/admin-apartados.js) justo al
// EXPANDIR (nunca al colapsar).
function marcarCambioClienteRevisado(ventanaId) {
  const v = ventanas.find(x => x.id === ventanaId);
  if (v && v.cambioClienteSinRevisar) {
    delete v.cambioClienteSinRevisar;
    guardarVentanas();
  }
}


// ============================================================
// EVENTOS
// ============================================================

function configurarEventos() {

  document.getElementById("statusSelect")?.addEventListener("change", (e) => {
    filtroEstado = e.target.value;
    renderTabla();
  });

  document.getElementById("searchInput")?.addEventListener("input", (e) => {
    terminoBusqueda = e.target.value.trim().toLowerCase();
    renderTabla();
  });

  document.getElementById("modalOverlay")?.addEventListener("click", (e) => {
    if (e.target.id === "modalOverlay") cerrarModal();
  });

  document.getElementById("nuevaVentanaBtn")?.addEventListener("click", abrirModalNuevaVentana);

}


// ============================================================
// FILTROS
// ============================================================

// Liga directa a una ventana (?ventana=ID), por ejemplo desde "¿Dónde
// está la pieza?" del catálogo: se muestra y se abre aunque esté cerrada,
// para poder descancelar una pieza quitada.
const VENTANA_DE_LIGA = new URLSearchParams(window.location.search).get("ventana");
let ventanaDeLigaAbierta = false;

function obtenerVentanasFiltradas() {

  if (VENTANA_DE_LIGA && !ventanaDeLigaAbierta && ventanas.some(v => v.id === VENTANA_DE_LIGA)) {
    ventanaDeLigaAbierta = true;
    filasExpandidas.add(VENTANA_DE_LIGA);
  }

  return ventanas.filter(v => {

    if (v.id === VENTANA_DE_LIGA && filtroEstado === "todos" && !terminoBusqueda) return true;

    // "Quitar de la vista" solo oculta la fila — la ventana, su historial
    // y su crédito siguen intactos, y se pueden ver con el filtro
    // "Quitadas de la vista".
    // Una pieza cancelada que sigue en su bolsita física es algo
    // pendiente: esa ventana se muestra aunque esté cerrada o quitada
    // de la vista, hasta que alguien confirme que ya se sacó.
    const pendienteBolsita = v.apartados.some(piezaPendienteDeSacarDeBolsita);

    if (filtroEstado === "ocultas") {
      if (!v.ocultaEnPanel) return false;
    } else if (!pendienteBolsita) {
      if (v.ocultaEnPanel) return false;

      // Una ventana cerrada sin depósito que conservar ya no tiene nada
      // pendiente para Staff — no se muestra (el registro sigue viviendo
      // en los datos, solo no se renderiza como fila).
      if (v.estado === "cerrada" && v.resolucionDeposito !== "credito") return false;
    }

    // "Vencida" = activas que ya pasaron su fecha y siguen pendientes de
    // gestionar (vencer es solo un aviso: la ventana sigue activa hasta
    // que Staff la liquida o la desaparta).
    const coincideEstado = filtroEstado === "todos" || filtroEstado === "ocultas" ||
      (filtroEstado === "vencida" ? v.estado === "activa" && ventanaEstaVencida(v) : v.estado === filtroEstado);

    const texto = [v.usuarioNombre, ...v.apartados.map(p => p.producto)].join(" ").toLowerCase();
    const coincideBusqueda = !terminoBusqueda || texto.includes(terminoBusqueda);

    return coincideEstado && coincideBusqueda;

  });

}


// ============================================================
// TABLA
// ============================================================

function renderTabla() {

  const tbody = document.getElementById("apartadosTableBody");
  if (!tbody) return;

  const filtradas = obtenerVentanasFiltradas();

  if (!filtradas.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="empty-cell">
          <div class="empty-state">
            <div class="empty-icon"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9L12 2z"/></svg></span></div>
            <strong>No se encontraron ventanas de pedido</strong>
            <span>Prueba con otro filtro o búsqueda.</span>
          </div>
        </td>
      </tr>
    `;
  } else {
    tbody.innerHTML = filtradas.map(crearFilaVentana).join("");
  }

  actualizarContador(filtradas.length);
  agregarEventosFilas();
  agregarEventosComunesFilas();
  wirearZoomFotos(tbody);

}

// Bolsita, "quitar de la vista"/"volver a mostrar" y "quitar pieza"
// quedan en Actividad con el nombre de quien lo hizo. Cada controlador
// decide cómo se confirma (pedirConfirmacionPanelRol /
// confirmarQuitarPiezaRol): Encargado/Admin con un modal de
// confirmación (su cuenta ya es individual); Staff con usuario/
// contraseña, porque su cuenta es compartida y solo así se sabe qué
// persona lo hizo. onConfirmar recibe al empleado identificado.
function agregarEventosComunesFilas() {

  document.querySelectorAll("[data-bolsita-pieza]").forEach(btn => {
    btn.addEventListener("click", () => confirmarBolsitaPieza(btn.dataset.ventana, btn.dataset.bolsitaPieza));
  });

  document.querySelectorAll("[data-cambiar-vencimiento]").forEach(btn => {
    btn.addEventListener("click", () => abrirModalCambiarVencimiento(btn.dataset.cambiarVencimiento));
  });

  document.querySelectorAll("[data-fechas-ventana]").forEach(btn => {
    btn.addEventListener("click", () => abrirModalFechasVentana(btn.dataset.fechasVentana));
  });

  document.querySelectorAll("[data-agregar-excedente]").forEach(btn => {
    btn.addEventListener("click", () => abrirModalAgregarExcedente(btn.dataset.agregarExcedente));
  });

  document.querySelectorAll("[data-descancelar-pieza]").forEach(btn => {
    btn.addEventListener("click", () => confirmarDescancelarPieza(btn.dataset.ventana, btn.dataset.descancelarPieza));
  });

  document.querySelectorAll("[data-ocultar-pieza]").forEach(btn => {
    btn.addEventListener("click", () => confirmarOcultarPieza(btn.dataset.ventana, btn.dataset.ocultarPieza));
  });

  document.querySelectorAll("[data-sacar-bolsita]").forEach(btn => {
    btn.addEventListener("click", () => confirmarSacarDeBolsita(btn.dataset.ventana, btn.dataset.sacarBolsita));
  });

  document.querySelectorAll("[data-ocultar-ventana]").forEach(btn => {
    btn.addEventListener("click", () => confirmarOcultarVentana(btn.dataset.ocultarVentana, true));
  });

  document.querySelectorAll("[data-mostrar-ventana]").forEach(btn => {
    btn.addEventListener("click", () => confirmarOcultarVentana(btn.dataset.mostrarVentana, false));
  });

  document.querySelectorAll("[data-quitar-pieza]").forEach(btn => {
    btn.addEventListener("click", () => abrirModalQuitarPieza(btn.dataset.ventana, btn.dataset.quitarPieza));
  });

  document.querySelectorAll("[data-pedir-comprobante]").forEach(btn => {
    btn.addEventListener("click", () => iniciarPedirComprobante(btn.dataset.pedirComprobante));
  });

  document.querySelectorAll("[data-no-deposito]").forEach(btn => {
    btn.addEventListener("click", () => confirmarNoDeposito(btn.dataset.noDeposito));
  });

}

// wa.me necesita el número con lada de país: los teléfonos de 10 dígitos
// se guardan sin ella, así que se les antepone 52 (México).
function numeroWhatsapp(telefono) {
  const digitos = String(telefono || "").replace(/\D/g, "");
  if (digitos.length === 10) return "52" + digitos;
  return digitos.length > 10 ? digitos : "";
}

function mensajeComprobanteDeposito(v) {
  const nombre = String(v.usuarioNombre || "").trim().split(/\s+/)[0];
  return `¡Hola${nombre ? `, ${nombre}` : ""}! Vimos que seleccionaste piezas en la página, pero todavía no recibimos tu comprobante de depósito. Te recordamos que, para asegurar tus piezas, es necesario un depósito mínimo de $${depositoFaltanteVentana(v)}. Cuando lo tengas, envíanos tu comprobante por aquí. ¡Quedamos al pendiente!`;
}

// Staff se identifica primero (cuenta compartida); Encargado/Admin pasan
// directo (sinConfirmacion). Lo que queda en Actividad es abrir el enlace.
function iniciarPedirComprobante(ventanaId) {

  const v = ventanas.find(x => x.id === ventanaId);
  if (!v) return;

  if (!numeroWhatsapp(v.telefono)) {
    mostrarToast(`${v.usuarioNombre} no tiene un teléfono válido registrado.`);
    return;
  }

  pedirConfirmacionPanelRol({
    ventanaId,
    titulo: "Pedir comprobante por WhatsApp",
    mensaje: `Identifícate para enviarle a ${escapeHTML(v.usuarioNombre)} el recordatorio de su comprobante de depósito.`,
    sinConfirmacion: true,
    onConfirmar: (empleado) => abrirModalComprobanteWhatsapp(ventanaId, empleado)
  });

}

function abrirModalComprobanteWhatsapp(ventanaId, empleado) {

  const v = ventanas.find(x => x.id === ventanaId);
  if (!v) return;

  const mensaje = mensajeComprobanteDeposito(v);
  const enlace = `https://wa.me/${numeroWhatsapp(v.telefono)}?text=${encodeURIComponent(mensaje)}`;

  const overlay = document.getElementById("modalOverlay");
  const box = document.getElementById("modalBox");

  box.innerHTML = `
    <button class="modal-close" onclick="cerrarModal()">×</button>
    <div class="auth-icon">↗</div>
    <h3>Pedir comprobante por WhatsApp</h3>
    <div class="modal-context">
      <span>Emprendedora/Líder</span><strong>${escapeHTML(v.usuarioNombre)}</strong>
      <span>Teléfono</span><strong>${escapeHTML(v.telefono || "")}</strong>
    </div>
    <label>Mensaje</label>
    <div class="modal-note" style="white-space:pre-wrap;">${escapeHTML(mensaje)}</div>
    <a class="btn btn-primary" style="width:100%;display:grid;place-items:center;text-decoration:none;margin-top:12px;" href="${escapeAttribute(enlace)}" target="_blank" rel="noopener" id="abrirWhatsappComprobanteBtn">Abrir WhatsApp</a>
  `;

  overlay.classList.add("open");

  document.getElementById("abrirWhatsappComprobanteBtn").addEventListener("click", () => {
    v.auditoria.push(registrarAuditoriaVentana("Se le pidió el comprobante de depósito por WhatsApp", empleado));
    registrarActividadApartadosRol({ accion: "pedir_comprobante_whatsapp", descripcion: `Pidió por WhatsApp el comprobante de depósito a ${v.usuarioNombre}` }, empleado);
    guardarVentanas();
    cerrarModal();
    renderTabla();
  });

}

function confirmarNoDeposito(ventanaId) {

  const v = ventanas.find(x => x.id === ventanaId);
  if (!v) return;

  const piezas = obtenerPiezasActivas(v).length;

  pedirConfirmacionPanelRol({
    ventanaId,
    titulo: "No depositó",
    mensaje: `Se cancelará el pedido de ${escapeHTML(v.usuarioNombre)} porque no se recibió su depósito. ${piezas === 1 ? "Su pieza regresa" : `Sus ${piezas} piezas regresan`} al inventario, desaparece${piezas === 1 ? "" : "n"} de su portal y le llegará una notificación con el motivo.`,
    textoBoton: "Cancelar pedido",
    peligrosa: true,
    onConfirmar: (empleado) => ejecutarNoDeposito(ventanaId, empleado)
  });

}

function ejecutarNoDeposito(ventanaId, empleado) {

  const v = ventanas.find(x => x.id === ventanaId);
  if (!v || v.estado !== "pendiente_deposito") return;

  const piezas = cancelarVentanaSinDeposito(v, empleado);

  if (typeof agregarNotificacion === "function") {
    agregarNotificacion({
      texto: `Cancelamos tu pedido porque no recibimos tu depósito mínimo de $${depositoMinimoVentana(v)}. Tus piezas quedaron liberadas; si todavía las quieres, puedes volver a seleccionarlas desde el catálogo.`,
      link: "apartados",
      paraId: v.usuarioId,
      rolDestino: "emprendedora_lider"
    });
  }

  registrarActividadApartadosRol({
    accion: "cancelar_por_no_deposito",
    descripcion: `Canceló el pedido de ${v.usuarioNombre} porque no depositó (${piezas.length} pieza${piezas.length === 1 ? "" : "s"} regresaron al inventario)`
  }, empleado);

  filasExpandidas.delete(v.id);
  guardarVentanas();
  actualizarResumen();
  renderTabla();
  mostrarToast(`Pedido de ${v.usuarioNombre} cancelado por falta de depósito.`);

}

function abrirConfirmacionPanel({ titulo, mensaje, textoBoton, peligrosa, onConfirmar }) {

  const overlay = document.getElementById("modalOverlay");
  const box = document.getElementById("modalBox");

  box.innerHTML = `
    <button class="modal-close" onclick="cerrarModal()">×</button>
    <div class="auth-icon ${peligrosa ? "danger" : ""}">${peligrosa ? "!" : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 12l5 5L20 6"/></svg>'}</div>
    <h3>${titulo}</h3>
    <p class="modal-sub">${mensaje}</p>
    <div style="display:flex;gap:10px;margin-top:14px;">
      <button class="btn btn-outline" style="flex:1;" type="button" onclick="cerrarModal()">Cancelar</button>
      <button class="btn ${peligrosa ? "btn-danger" : "btn-primary"}" style="flex:1;" type="button" id="confirmarPanelBtn">${textoBoton}</button>
    </div>
  `;

  overlay.classList.add("open");

  document.getElementById("confirmarPanelBtn").addEventListener("click", () => {
    cerrarModal();
    onConfirmar();
  });

}

function confirmarBolsitaPieza(ventanaId, piezaId) {

  const v = ventanas.find(x => x.id === ventanaId);
  const pieza = v?.apartados.find(p => p.id === piezaId);
  if (!pieza) return;

  pedirConfirmacionPanelRol(pieza.enBolsita
    ? {
      ventanaId,
      titulo: "Quitar marca de bolsita",
      mensaje: `"${escapeHTML(pieza.producto)}" de ${escapeHTML(v.usuarioNombre)} dejará de aparecer como guardada en su bolsita.`,
      textoBoton: "Quitar marca",
      peligrosa: true,
      onConfirmar: (empleado) => alternarBolsitaPieza(ventanaId, piezaId, empleado)
    }
    : {
      ventanaId,
      titulo: "Guardar en bolsita",
      mensaje: `¿Confirmas que "${escapeHTML(pieza.producto)}" de ${escapeHTML(v.usuarioNombre)} ya está guardada en su bolsita física en el local?`,
      textoBoton: "Sí, ya está guardada",
      onConfirmar: (empleado) => alternarBolsitaPieza(ventanaId, piezaId, empleado)
    });

}

// ============================================================
// CAMBIAR FECHA DE VENCIMIENTO — plazo normal, plazo foránea o fecha
// personalizada (ver cambiarVencimientoVentana en apartados-modelo.js).
// Encargado/Admin confirman con el botón del modal; Staff además se
// identifica con usuario/contraseña (pedirConfirmacionPanelRol).
// ============================================================

// ============================================================
// FECHAS DEL APARTADO (clic en la celda de Vencimiento)
// ============================================================
// Pedido del Staff: ver cuándo se abrió la ventana, cuándo se apartó
// cada pieza y cuándo se confirmó el pago (depósito y liquidación).

function abrirModalFechasVentana(ventanaId) {

  const v = ventanas.find(x => x.id === ventanaId);
  if (!v) return;
  const f = fechasVentana(v);
  const fecha = (iso) => iso ? formatearFechaHora(iso) : "—";
  const fila = (titulo, valor, extra = "") => `<div class="fechas-fila"><span>${titulo}</span><strong>${valor}</strong>${extra ? `<small>${extra}</small>` : ""}</div>`;
  const nombrePago = { liquidacion: "Liquidación", excedente_aplicado: "Excedente aplicado", ajuste_descancelar: "Ajuste al descancelar" };
  const estadoPieza = { activa: "En pedido", liquidada: "Liquidada", cancelada: "Quitada" };

  const piezas = f.piezas.map(p => `
    <li class="fechas-pieza">
      <div class="fechas-pieza-cabeza"><strong>${escapeHTML(p.producto || "Pieza")}</strong><span class="status ${p.estado === "liquidada" ? "status-active" : p.estado === "cancelada" ? "status-cancelled" : "status-pending"}">${estadoPieza[p.estado] || escapeHTML(p.estado || "")}</span></div>
      ${fila("Se pidió", fecha(p.apartada))}
      ${p.pagos.map(x => fila(nombrePago[x.tipo] || "Pago", fecha(x.fecha), `$${Number(x.monto).toLocaleString("es-MX")} MXN${x.metodo ? ` · ${x.metodo === "transferencia" ? "transferencia" : x.metodo === "local" ? "en local" : escapeHTML(x.metodo)}` : ""}${x.referencia ? ` · ref. ${escapeHTML(x.referencia)}` : ""}`)).join("")}
      ${p.liquidada ? "" : p.estado === "activa" ? fila("Pago", "Pendiente") : ""}
      ${p.quitada ? fila("Se quitó", fecha(p.quitada)) : ""}
    </li>`).join("");

  const overlay = document.getElementById("modalOverlay");
  const box = document.getElementById("modalBox");
  box.innerHTML = `
    <button class="modal-close" onclick="cerrarModal()">×</button>
    <h3>Fechas del pedido</h3>
    <p class="modal-sub">${escapeHTML(v.usuarioNombre)} · ${obtenerReglaCategoria(v.categoria).etiqueta}</p>
    <div class="fechas-ventana">
      ${fila("Abrió su ventana", fecha(f.apertura))}
      ${f.requiereDeposito ? fila("Depósito confirmado", v.estado === "pendiente_deposito" ? "Pendiente" : fecha(f.depositoConfirmado), f.depositoConfirmado && f.depositoUsuario ? `por ${escapeHTML(f.depositoUsuario)}` : "") : ""}
      ${f.excedentes.map(x => fila("Excedente agregado", fecha(x.fecha), `${escapeHTML(x.texto.replace(/^Excedente de depósito agregado: /, ""))}${x.usuario ? ` · por ${escapeHTML(x.usuario)}` : ""}`)).join("")}
      ${fila("Vencimiento", f.vencimiento ? fecha(f.vencimiento) : "Sin vencimiento")}
    </div>
    <h4 class="fechas-subtitulo">Piezas (${f.piezas.length})</h4>
    <ul class="fechas-piezas">${piezas || '<li class="fechas-vacio">Sin piezas</li>'}</ul>
    <button class="btn btn-outline" style="width:100%;margin-top:12px;" type="button" onclick="cerrarModal()">Cerrar</button>
  `;
  overlay.classList.add("open");

}

// ============================================================
// AGREGAR EXCEDENTE A UNA VENTANA ACTIVA
// ============================================================

function abrirModalAgregarExcedente(ventanaId) {

  const v = ventanas.find(x => x.id === ventanaId);
  if (!v || v.estado !== "activa") return;

  const overlay = document.getElementById("modalOverlay");
  const box = document.getElementById("modalBox");
  box.innerHTML = `
    <button class="modal-close" onclick="cerrarModal()">×</button>
    <h3>Agregar excedente</h3>
    <p class="modal-sub">${escapeHTML(v.usuarioNombre)} ya tiene su pedido activo con $${Number(v.depositoApartadoDisponible || 0)} MXN de depósito. Anota el dinero que mandó de más: se suma a su depósito como excedente y después lo puedes aplicar a sus piezas con "Aplicar excedente". El vencimiento no cambia.</p>

    <label for="excedenteMonto">Monto recibido</label>
    <input id="excedenteMonto" type="number" min="1" step="0.01" placeholder="Ej. 300">

    <label for="excedenteMetodo">Método de pago</label>
    <select id="excedenteMetodo" style="width:100%;height:42px;border:1px solid #ddd5e3;border-radius:7px;padding:0 12px;color:var(--mw-heading-d);">
      <option value="">Selecciona una opción</option>
      <option value="transferencia">Transferencia</option>
      <option value="local">Pago en local</option>
    </select>

    <label for="excedenteReferencia">Número de referencia</label>
    <input id="excedenteReferencia" type="text" placeholder="Obligatoria para transferencia">

    <div id="excedenteError" class="auth-error" style="display:none;"></div>
    <button class="btn btn-primary" style="width:100%;" type="button" id="continuarExcedenteBtn">Continuar</button>
  `;
  overlay.classList.add("open");
  document.getElementById("excedenteMonto").focus();

  document.getElementById("continuarExcedenteBtn").addEventListener("click", async () => {
    const monto = Number(document.getElementById("excedenteMonto").value);
    const metodo = document.getElementById("excedenteMetodo").value;
    const referencia = document.getElementById("excedenteReferencia").value.trim();
    const error = document.getElementById("excedenteError");
    const mostrarError = (texto) => { error.style.display = "block"; error.textContent = texto; };

    if (!Number.isFinite(monto) || monto <= 0) return mostrarError("Escribe el monto recibido.");
    if (!metodo) return mostrarError("Selecciona el método de pago.");
    if (metodo === "transferencia" && !referencia) return mostrarError("La referencia es obligatoria para una transferencia.");
    if (metodo === "transferencia" && typeof referenciaYaUsada === "function" && await referenciaYaUsada(referencia)) return mostrarError("Ese número de referencia ya existe.");

    pedirConfirmacionPanelRol({
      ventanaId,
      titulo: "Agregar excedente",
      mensaje: `Vas a sumar $${monto} MXN al depósito de "${escapeHTML(v.usuarioNombre)}" como excedente.`,
      textoBoton: "Sí, agregar",
      onConfirmar: (empleado) => ejecutarAgregarExcedente(ventanaId, { monto, metodo, referencia: referencia || null }, empleado)
    });
  });

}

function ejecutarAgregarExcedente(ventanaId, datos, empleado) {

  const v = ventanas.find(x => x.id === ventanaId);
  if (!v) return;
  const r = agregarExcedenteDeposito(v, datos, empleado);
  if (!r.ok) { mostrarToast(r.error); return; }

  if (typeof agregarNotificacion === "function") {
    agregarNotificacion({
      texto: `Recibimos $${r.monto} más para tu pedido: ya quedaron en tu depósito.`,
      link: "apartados",
      paraId: v.usuarioId,
      rolDestino: "emprendedora_lider"
    });
  }
  registrarActividadApartadosRol({
    accion: "agregar_excedente_deposito",
    descripcion: `Excedente de $${r.monto} agregado al depósito de ${v.usuarioNombre}`
  }, empleado);

  guardarVentanas();
  actualizarResumen();
  renderTabla();
  cerrarModal();
  mostrarToast(`Excedente de $${r.monto} agregado.`);

}

function abrirModalCambiarVencimiento(ventanaId) {

  const v = ventanas.find(x => x.id === ventanaId);
  if (!v || v.estado !== "activa") return;

  const formato = (iso) => iso ? new Date(iso).toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "sin fecha";
  const opcion = (modo) => {
    const regla = obtenerReglaCategoria(modo);
    return `
      <label class="liquidar-opcion">
        <input type="radio" name="modoVencimiento" value="${modo}" ${v.categoria === modo ? "checked" : ""}>
        <span><strong>Plazo ${regla.etiqueta.toLowerCase()} (${regla.dias} días)</strong><small>Vence el ${formato(calcularNuevoVencimientoVentana(v, modo))}</small></span>
      </label>`;
  };
  const hoy = new Date();
  const hoyISO = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;

  const overlay = document.getElementById("modalOverlay");
  const box = document.getElementById("modalBox");

  box.innerHTML = `
    <button class="modal-close" onclick="cerrarModal()">×</button>
    <h3>Cambiar fecha de vencimiento</h3>
    <p class="modal-sub">${escapeHTML(v.usuarioNombre)} · hoy vence el ${formato(v.fechaVencimiento)}${v.fechaInicio ? ` · depósito confirmado el ${formato(v.fechaInicio)}` : ""}</p>

    <label>Nueva fecha</label>
    <div class="vencimiento-opciones">
      ${opcion("normal")}
      ${opcion("foranea")}
      <label class="liquidar-opcion">
        <input type="radio" name="modoVencimiento" value="personalizada">
        <span><strong>Fecha personalizada</strong><small>Vence al final del día que elijas</small></span>
      </label>
    </div>
    <input type="date" id="vencimientoPersonalizado" min="${hoyISO}" style="display:none;margin-top:8px;">

    <div class="modal-note" id="vencimientoNota" style="margin-top:12px;">Elegir plazo normal o foránea también cambia la categoría del pedido. Los días se cuentan desde que se confirmó el depósito.</div>
    <div id="vencimientoError" class="auth-error" style="display:none;"></div>

    <div style="display:flex;gap:10px;margin-top:14px;">
      <button class="btn btn-outline" style="flex:1;" type="button" onclick="cerrarModal()">Cancelar</button>
      <button class="btn btn-primary" style="flex:1;" type="button" id="guardarVencimientoBtn">Guardar</button>
    </div>
  `;

  overlay.classList.add("open");

  const fechaInput = document.getElementById("vencimientoPersonalizado");
  box.querySelectorAll('input[name="modoVencimiento"]').forEach(r => r.addEventListener("change", () => {
    fechaInput.style.display = r.value === "personalizada" && r.checked ? "" : "none";
    if (r.value === "personalizada" && r.checked) fechaInput.focus();
  }));

  document.getElementById("guardarVencimientoBtn").addEventListener("click", () => {
    const modo = box.querySelector('input[name="modoVencimiento"]:checked')?.value;
    const fechaISO = fechaInput.value;
    const error = document.getElementById("vencimientoError");
    const mostrarError = (texto) => { error.style.display = "block"; error.textContent = texto; };

    if (!modo) return mostrarError("Elige el plazo o una fecha personalizada.");
    const nueva = calcularNuevoVencimientoVentana(v, modo, fechaISO);
    if (!nueva) return mostrarError("Elige la fecha personalizada.");
    if (new Date(nueva).getTime() <= Date.now()) return mostrarError("Esa fecha ya pasó. Elige una de hoy en adelante, o usa una fecha personalizada.");

    pedirConfirmacionPanelRol({
      ventanaId,
      titulo: "Cambiar fecha de vencimiento",
      mensaje: `El pedido de ${escapeHTML(v.usuarioNombre)} vencerá el ${formato(nueva)}.`,
      textoBoton: "Cambiar fecha",
      sinConfirmacion: true, // Encargado/Admin ya confirmaron en este modal; Staff igual se identifica
      onConfirmar: (empleado) => ejecutarCambioVencimiento(ventanaId, { modo, fechaISO }, empleado)
    });
  });

}

function ejecutarCambioVencimiento(ventanaId, datos, empleado) {

  const v = ventanas.find(x => x.id === ventanaId);
  if (!v) return;

  const resultado = cambiarVencimientoVentana(v, datos, empleado);
  if (!resultado.ok) { mostrarToast(resultado.error); return; }

  const fechaTexto = new Date(resultado.nueva).toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
  if (typeof agregarNotificacion === "function") {
    agregarNotificacion({
      texto: `La fecha de vencimiento de tu pedido cambió: ahora vence el ${fechaTexto}.`,
      link: "apartados",
      paraId: v.usuarioId,
      rolDestino: "emprendedora_lider"
    });
  }
  registrarActividadApartadosRol({ accion: "cambiar_vencimiento", descripcion: `Cambió la fecha de vencimiento del pedido de ${v.usuarioNombre} al ${fechaTexto} (${resultado.motivo})` }, empleado);

  guardarVentanas();
  cerrarModal();
  renderTabla();
  mostrarToast(`Fecha de vencimiento cambiada por ${empleado.nombre}.`);

}

// Pieza cancelada (o quitada del apartado) que estaba guardada en su
// bolsita física: alguien tiene que sacarla y regresarla — queda
// pendiente hasta que se confirma.
function piezaPendienteDeSacarDeBolsita(pieza) {
  return pieza.estado === "cancelada" && !!pieza.enBolsita && !pieza.sacadaDeBolsita;
}

// DESCANCELAR (descancelarPiezaQuitada en apartados-modelo.js): la pieza
// quitada volvió a llegar. Cada rol confirma a su manera (Staff con
// usuario/contraseña), igual que sacar de la bolsita.
function confirmarDescancelarPieza(ventanaId, piezaId) {

  const v = ventanas.find(x => x.id === ventanaId);
  const pieza = v?.apartados.find(p => p.id === piezaId);
  if (!pieza || !pieza.retiro || pieza.estado !== "cancelada") return;

  const reabre = v.estado === "cerrada"
    ? " El pedido estaba cerrado: se reabre y, si su depósito quedó como crédito, vuelve a ser su depósito."
    : "";
  pedirConfirmacionPanelRol({
    ventanaId,
    titulo: "Descancelar pieza",
    mensaje: `"${escapeHTML(pieza.producto)}" vuelve al pedido de ${escapeHTML(v.usuarioNombre)} y se descuenta una pieza de la existencia del catálogo (primero súmala en el catálogo si acaba de llegar).${reabre} Le llegará un aviso.`,
    textoBoton: "Sí, descancelar",
    onConfirmar: (empleado) => ejecutarDescancelarPieza(ventanaId, piezaId, empleado)
  });

}

async function ejecutarDescancelarPieza(ventanaId, piezaId, empleado) {

  const v = ventanas.find(x => x.id === ventanaId);
  if (!v) return;

  const r = await descancelarPiezaQuitada(v, piezaId, empleado);
  if (!r.ok) { mostrarToast(r.error); return; }

  if (typeof agregarNotificacion === "function") {
    agregarNotificacion({
      texto: `¡Buenas noticias! "${r.pieza.producto}" volvió a tu pedido.`,
      link: "apartados",
      paraId: v.usuarioId,
      rolDestino: "emprendedora_lider"
    });
  }
  registrarActividadApartadosRol({
    accion: "descancelar_pieza_apartado",
    descripcion: `Descanceló ${r.pieza.producto} en el pedido de ${v.usuarioNombre}${r.reabierta ? " (pedido reabierto)" : ""}`
  }, empleado);

  guardarVentanas();
  if (typeof actualizarResumen === "function") actualizarResumen();
  renderTabla();

  const vencida = typeof ventanaEstaVencida === "function" && ventanaEstaVencida(v);
  mostrarToast(
    `Pieza descancelada por ${empleado.nombre}.` +
    (r.creditoFaltante > 0 ? ` Ojo: $${r.creditoFaltante} de su crédito ya se habían usado.` : "") +
    (vencida ? " Su fecha de vencimiento ya pasó: cámbiala si hace falta." : "")
  );

}

// × en una pieza cancelada: deja de verse para todos (panel del equipo,
// BRILLO y "Canceladas recientemente" de la e/l). No se borra nada: queda
// en la auditoría. Si todavía está en su bolsita, primero hay que sacarla.
function piezaOcultaDeLaVista(pieza) {
  return !!(pieza && pieza.estado === "cancelada" && pieza.ocultaDeLaVista);
}

function confirmarOcultarPieza(ventanaId, piezaId) {

  const v = ventanas.find(x => x.id === ventanaId);
  const pieza = v?.apartados.find(p => p.id === piezaId);
  if (!pieza || pieza.estado !== "cancelada" || piezaPendienteDeSacarDeBolsita(pieza)) return;

  pedirConfirmacionPanelRol({
    ventanaId,
    titulo: "Quitar de la vista",
    mensaje: `¿Quitar de la vista "${escapeHTML(pieza.producto)}" (cancelada) del pedido de ${escapeHTML(v.usuarioNombre)}? Ya no aparecerá en la página ni en BRILLO para nadie; queda en el historial del pedido.`,
    textoBoton: "Sí, quitar de la vista",
    onConfirmar: (empleado) => {
      const actual = ventanas.find(x => x.id === ventanaId);
      const p = actual?.apartados.find(x => x.id === piezaId);
      if (!p || p.estado !== "cancelada") return;
      p.ocultaDeLaVista = { fecha: new Date().toISOString(), usuario: empleado.nombre };
      actual.auditoria.push(registrarAuditoriaVentana(`${p.producto}: pieza cancelada quitada de la vista`, empleado));
      registrarActividadApartadosRol({ accion: "ocultar_pieza_cancelada", descripcion: `Quitó de la vista ${p.producto} (cancelada) del pedido de ${actual.usuarioNombre}` }, empleado);
      guardarVentanas();
      renderTabla();
      mostrarToast(`Pieza quitada de la vista por ${empleado.nombre}.`);
    }
  });

}

function confirmarSacarDeBolsita(ventanaId, piezaId) {

  const v = ventanas.find(x => x.id === ventanaId);
  const pieza = v?.apartados.find(p => p.id === piezaId);
  if (!pieza || !piezaPendienteDeSacarDeBolsita(pieza)) return;

  pedirConfirmacionPanelRol({
    ventanaId,
    titulo: "Sacar de la bolsita",
    mensaje: `¿Confirmas que "${escapeHTML(pieza.producto)}" de ${escapeHTML(v.usuarioNombre)} ya se sacó de su bolsita física?`,
    textoBoton: "Sí, ya se sacó",
    onConfirmar: (empleado) => marcarSacadaDeBolsita(ventanaId, piezaId, empleado)
  });

}

function marcarSacadaDeBolsita(ventanaId, piezaId, empleado) {

  const v = ventanas.find(x => x.id === ventanaId);
  const pieza = v?.apartados.find(p => p.id === piezaId);
  if (!pieza || !piezaPendienteDeSacarDeBolsita(pieza)) return;

  pieza.sacadaDeBolsita = { fecha: new Date().toISOString(), usuario: empleado.nombre };
  v.auditoria.push(registrarAuditoriaVentana(`${pieza.producto}: se sacó de la bolsita física (pieza cancelada)`, empleado));
  registrarActividadApartadosRol({ accion: "sacar_de_bolsita", descripcion: `Sacó ${pieza.producto} de la bolsita física (pieza cancelada del pedido de ${v.usuarioNombre})` }, empleado);

  guardarVentanas();
  renderTabla();
  mostrarToast(`Sacada de la bolsita por ${empleado.nombre}.`);

}

function confirmarOcultarVentana(ventanaId, ocultar) {

  const v = ventanas.find(x => x.id === ventanaId);
  if (!v) return;

  pedirConfirmacionPanelRol(ocultar
    ? {
      ventanaId,
      titulo: "Quitar de la vista",
      mensaje: `La ventana de ${escapeHTML(v.usuarioNombre)} dejará de aparecer en la tabla. No se borra nada: podrás consultarla en el filtro "Quitadas de la vista".`,
      textoBoton: "Quitar de la vista",
      peligrosa: true,
      onConfirmar: (empleado) => alternarVentanaOculta(ventanaId, true, empleado)
    }
    : {
      ventanaId,
      titulo: "Volver a mostrar",
      mensaje: `La ventana de ${escapeHTML(v.usuarioNombre)} volverá a aparecer en la tabla.`,
      textoBoton: "Volver a mostrar",
      onConfirmar: (empleado) => alternarVentanaOculta(ventanaId, false, empleado)
    });

}

const MOTIVO_QUITAR_PIEZA_DEFAULT = "Sin existencia disponible";

function abrirModalQuitarPieza(ventanaId, piezaId) {

  const v = ventanas.find(x => x.id === ventanaId);
  const pieza = v ? obtenerPiezasActivas(v).find(p => p.id === piezaId) : null;
  if (!pieza) return;

  const esUltima = obtenerPiezasActivas(v).length === 1;
  const notaCierre = esUltima
    ? (v.depositoApartadoDisponible > 0
      ? ` Es su última pieza activa: la ventana se cerrará y su depósito de $${v.depositoApartadoDisponible} MXN se guardará como crédito.`
      : " Es su última pieza activa: la ventana se cerrará.")
    : "";

  const overlay = document.getElementById("modalOverlay");
  const box = document.getElementById("modalBox");

  box.innerHTML = `
    <button class="modal-close" onclick="cerrarModal()">×</button>
    <div class="auth-icon danger">!</div>
    <h3>Quitar pieza del pedido</h3>
    <p class="modal-sub">"${escapeHTML(pieza.producto)}" se quitará del pedido de ${escapeHTML(v.usuarioNombre)} y le llegará una notificación con el motivo.${notaCierre}</p>

    <label for="motivoQuitarPieza">Motivo</label>
    <textarea id="motivoQuitarPieza" rows="2" style="width:100%;">${escapeHTML(MOTIVO_QUITAR_PIEZA_DEFAULT)}</textarea>

    <div class="modal-note">La existencia del catálogo no cambia. Si el inventario está mal, corrígelo en Catálogo.</div>

    <div id="quitarPiezaError" class="auth-error" style="display:none;"></div>

    <div style="display:flex;gap:10px;margin-top:14px;">
      <button class="btn btn-outline" style="flex:1;" type="button" onclick="cerrarModal()">Cancelar</button>
      <button class="btn btn-danger" style="flex:1;" type="button" id="confirmarQuitarPiezaBtn">Quitar pieza</button>
    </div>
  `;

  overlay.classList.add("open");

  document.getElementById("confirmarQuitarPiezaBtn").addEventListener("click", () => {
    const motivo = document.getElementById("motivoQuitarPieza").value.trim();
    if (!motivo) {
      const error = document.getElementById("quitarPiezaError");
      error.style.display = "block";
      error.textContent = "Escribe el motivo.";
      return;
    }
    confirmarQuitarPiezaRol(ventanaId, piezaId, motivo);
  });

}

function notificarPiezaQuitada(v, pieza, motivo) {
  if (typeof agregarNotificacion !== "function") return;
  agregarNotificacion({
    texto: `Quitamos "${pieza.producto}" de tu pedido. Motivo: ${motivo.replace(/[.\s]+$/, "")}.`,
    link: "apartados",
    paraId: v.usuarioId,
    rolDestino: "emprendedora_lider"
  });
}

function alternarBolsitaPieza(ventanaId, piezaId, empleado) {

  const v = ventanas.find(x => x.id === ventanaId);
  const pieza = v?.apartados.find(p => p.id === piezaId);
  if (!pieza) return;

  if (pieza.enBolsita) {
    delete pieza.enBolsita;
    v.auditoria.push(registrarAuditoriaVentana(`${pieza.producto}: se quitó la marca de "guardada en bolsita"`, empleado));
    registrarActividadApartadosRol({ accion: "quitar_marca_bolsita", descripcion: `Quitó la marca de bolsita a ${pieza.producto} (pedido de ${v.usuarioNombre})` }, empleado);
  } else {
    pieza.enBolsita = { fecha: new Date().toISOString(), usuario: empleado.nombre };
    v.auditoria.push(registrarAuditoriaVentana(`${pieza.producto}: guardada en la bolsita física`, empleado));
    registrarActividadApartadosRol({ accion: "guardar_en_bolsita", descripcion: `Guardó ${pieza.producto} en la bolsita física (pedido de ${v.usuarioNombre})` }, empleado);
  }

  guardarVentanas();
  renderTabla();
  mostrarToast(pieza.enBolsita ? `Marcada en bolsita por ${empleado.nombre}.` : `Marca de bolsita quitada por ${empleado.nombre}.`);

}

function alternarVentanaOculta(ventanaId, ocultar, empleado) {

  const v = ventanas.find(x => x.id === ventanaId);
  if (!v) return;

  if (ocultar) {
    v.ocultaEnPanel = { fecha: new Date().toISOString(), usuario: empleado.nombre };
    v.auditoria.push(registrarAuditoriaVentana("Ventana quitada de la vista", empleado));
    registrarActividadApartadosRol({ accion: "quitar_ventana_de_vista", descripcion: `Quitó de la vista la ventana de ${v.usuarioNombre}` }, empleado);
  } else {
    delete v.ocultaEnPanel;
    v.auditoria.push(registrarAuditoriaVentana("Ventana devuelta a la vista", empleado));
    registrarActividadApartadosRol({ accion: "mostrar_ventana_en_vista", descripcion: `Volvió a mostrar la ventana de ${v.usuarioNombre}` }, empleado);
  }

  filasExpandidas.delete(v.id);
  guardarVentanas();
  renderTabla();
  mostrarToast(ocultar
    ? 'Ventana quitada de la vista. Puedes verla en el filtro "Quitadas de la vista".'
    : "La ventana volvió a la vista.");

}


function crearFilaVentana(v) {

  const estado = obtenerEstadoVentana(v);
  const categoria = obtenerReglaCategoria(v.categoria);
  const expandida = filasExpandidas.has(v.id);
  const vencidaAviso = v.estado === "activa" && ventanaEstaVencida(v);
  const piezasActivas = obtenerPiezasActivas(v);
  const sinBolsita = piezasActivas.filter(p => !p.enBolsita).length;
  const porSacarDeBolsita = v.apartados.filter(piezaPendienteDeSacarDeBolsita).length;

  return `
    <tr class="ventana-row">
      <td>
        <button type="button" class="client-cell" style="border:0;background:transparent;text-align:left;cursor:pointer;padding:0;width:100%;" data-toggle="${v.id}">
          <div>
            <strong>${escapeHTML(v.usuarioNombre)}</strong>
            <small>${escapeHTML(v.telefono || "")}</small>
            <small style="color:var(--mw-accent-text);font-weight:600;">${expandida ? "▾" : "▸"} Ver piezas (${v.apartados.length})</small>
            ${piezasActivas.length ? (sinBolsita
              ? `<small style="display:block;margin-top:3px;color:var(--mw-aviso-texto);font-weight:600;">${sinBolsita} de ${piezasActivas.length} sin guardar en bolsita</small>`
              : `<small style="display:block;margin-top:3px;color:#3f7a2a;font-weight:600;">✓ Todas en bolsita</small>`) : ""}
            ${porSacarDeBolsita ? `<small style="display:block;margin-top:3px;color:#b94d4d;background:#fdecec;border-radius:6px;padding:2px 6px;font-weight:600;">⚠ ${porSacarDeBolsita} pieza${porSacarDeBolsita === 1 ? "" : "s"} cancelada${porSacarDeBolsita === 1 ? "" : "s"} sigue${porSacarDeBolsita === 1 ? "" : "n"} en bolsita</small>` : ""}
            ${v.cambioClienteSinRevisar ? `<small style="display:block;margin-top:3px;color:#9a6a00;background:#fff4da;border-radius:6px;padding:2px 6px;font-weight:600;">⚠ ${escapeHTML(v.cambioClienteSinRevisar.texto)} — sin revisar</small>` : ""}
          </div>
        </button>
      </td>

      <td><span class="status status-cancelled">${categoria.etiqueta}</span></td>

      <td>
        <div class="deposit-cell">
          <span class="dot ${v.depositoApartadoDisponible > 0 ? "dot-blue" : "dot-yellow"}"></span>
          <div>
            <strong>${categoria.requiereDeposito ? `$${v.depositoApartadoDisponible} MXN` : "No requiere"}</strong>
            <small>${obtenerDescripcionDeposito(v)}</small>
          </div>
        </div>
      </td>

      <td>
        <span class="status ${estado.clase}">${estado.texto}</span>
        ${v.resolucionDeposito ? `<small style="display:block;margin-top:4px;color:var(--mwv-766d83);">${obtenerTextoResolucion(v.resolucionDeposito)}</small>` : ""}
        ${vencidaAviso ? `<small style="display:block;margin-top:4px;color:var(--mw-error-texto);"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3.5L2.5 20h19L12 3.5z"/><path d="M12 9.5v5"/><circle cx="12" cy="17" r="0.75" fill="currentColor" stroke="none"/></svg></span> Vencida — pendiente de gestionar</small>` : ""}
      </td>

      <td>
        <button type="button" class="vencimiento-fechas-btn" data-fechas-ventana="${v.id}" title="Ver las fechas del pedido">${obtenerTextoVencimiento(v)} <small>Ver fechas</small></button>
        ${v.vencimientoAjustado ? `<small style="display:block;margin-top:3px;color:var(--mwv-766d83);">${v.vencimientoAjustado.modo === "personalizada" ? "Fecha personalizada" : `Plazo ${obtenerReglaCategoria(v.vencimientoAjustado.modo).etiqueta.toLowerCase()}`} · ${escapeHTML(v.vencimientoAjustado.usuario || "")}</small>` : ""}
        ${v.estado === "activa" ? `<button type="button" class="action-btn detail-action cambiar-vencimiento-btn" data-cambiar-vencimiento="${v.id}">Cambiar fecha</button>` : ""}
      </td>

      <td>
        <div class="actions-stack">
          ${obtenerAccionesVentana(v)}
        </div>
      </td>
    </tr>

    ${expandida ? crearFilaDetalle(v) : ""}
  `;

}


function crearFilaDetalle(v) {

  // Las canceladas que el equipo quitó de la vista (×) ya no se listan
  // (siguen en la auditoría de la ventana).
  const visibles = v.apartados.filter(p => !piezaOcultaDeLaVista(p));
  const ocultas = v.apartados.length - visibles.length;
  const piezas = (!visibles.length ? "<small>Sin piezas</small>" : visibles.map(p => {

    const estadoPieza = obtenerEstadoPieza(p.estado);
    const foto = fotoPiezaApartadoPanel(p);
    const generica = /isotipo-morado\.png/.test(foto);
    const descripcion = descripcionPiezaApartadoPanel(p);

    // Solo las piezas activas siguen apartadas en el local; una liquidada
    // o cancelada conserva su marca de bolsita (si la tuvo) pero ya no se
    // puede cambiar.
    const bolsita = p.estado === "activa"
      ? `<button type="button" class="action-btn ${p.enBolsita ? "primary-action" : "detail-action"} bolsita-btn" data-ventana="${v.id}" data-bolsita-pieza="${p.id}" title="${p.enBolsita ? "Clic para quitar la marca" : "Marcar cuando la pieza ya esté guardada en su bolsita en el local"}">${p.enBolsita ? "✓ En bolsita" : "Guardar en bolsita"}</button>
         <button type="button" class="action-btn danger-action bolsita-btn" data-ventana="${v.id}" data-quitar-pieza="${p.id}" title="Quitar esta pieza del pedido (por ejemplo, si ya no hay existencia)">× Quitar pieza</button>`
      : piezaPendienteDeSacarDeBolsita(p)
        ? `<button type="button" class="action-btn primary-action bolsita-btn" data-ventana="${v.id}" data-sacar-bolsita="${p.id}" title="Clic cuando la pieza ya se haya sacado de su bolsita física">Confirmar que se sacó de la bolsita</button>`
        : p.sacadaDeBolsita
          ? `<span class="status status-active">✓ Sacada de la bolsita</span>`
          : (p.enBolsita ? `<span class="status status-active">✓ Estuvo en bolsita</span>` : "");

    const elegidaParaPagar = p.estado === "activa" && v.fechaDeclaracionPago && Array.isArray(v.piezasDeclaradasPago) && v.piezasDeclaradasPago.includes(p.id);

    const quitarDeVista = p.estado === "cancelada" && !piezaPendienteDeSacarDeBolsita(p)
      ? `<button type="button" class="pieza-quitar-vista" data-ventana="${v.id}" data-ocultar-pieza="${p.id}" title="Quitar de la vista esta pieza cancelada" aria-label="Quitar de la vista ${escapeAttribute(p.producto)}">×</button>`
      : "";

    return `
      <div class="piece-cell" style="margin-bottom:10px;align-items:flex-start;position:relative;">
        ${quitarDeVista}
        <div class="piece-thumb"><img src="${foto}" alt="${escapeAttribute(p.producto)}" style="width:100%;height:100%;object-fit:cover;border-radius:8px;${generica ? 'opacity:.35;' : ''}" ${generica ? '' : `data-zoom="${escapeAttribute(foto)}" data-zoom-alt="${escapeAttribute(p.producto)}"`}></div>
        <div style="flex:1;">
          <strong>${escapeHTML(p.producto)}</strong>
          <small>${escapeHTML([p.colorOro, descripcion, p.variante].filter(Boolean).join(" · "))} · Precio etiqueta $${precioEtiquetaPiezaPanel(p).toLocaleString("es-MX")} MXN</small>
          <div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
            <span class="status ${estadoPieza.clase}">${estadoPieza.texto}</span>
            ${elegidaParaPagar ? `<span class="pieza-elegida-persona">Avisó que la pagó</span>` : ""}
            ${bolsita}
          </div>
          ${p.enBolsita ? `<small style="display:block;margin-top:4px;color:var(--mwv-766d83);">En bolsita desde ${formatearFechaHora(p.enBolsita.fecha)} · ${escapeHTML(p.enBolsita.usuario || "")}</small>` : ""}
          ${piezaPendienteDeSacarDeBolsita(p) ? `<small style="display:block;margin-top:4px;color:#b94d4d;font-weight:600;">Se canceló y sigue en su bolsita: sácala y confirma aquí.</small>` : ""}
          ${p.sacadaDeBolsita ? `<small style="display:block;margin-top:4px;color:var(--mwv-766d83);">Sacada de la bolsita ${formatearFechaHora(p.sacadaDeBolsita.fecha)} · ${escapeHTML(p.sacadaDeBolsita.usuario || "")}</small>` : ""}
          ${p.retiro ? `<small style="display:block;margin-top:4px;color:#b94d4d;">Quitada del pedido: ${escapeHTML(p.retiro.motivo)} · ${escapeHTML(p.retiro.usuario || "")} · ${formatearFechaHora(p.retiro.fecha)}</small>` : ""}
          ${p.retiro && p.estado === "cancelada" && v.estado !== "vencida" ? `<button class="action-btn descancelar-btn" data-descancelar-pieza="${p.id}" data-ventana="${v.id}" style="margin-top:6px;"><span>↺</span> Descancelar (llegó de nuevo)</button>` : ""}
          ${p.descancelada ? `<small style="display:block;margin-top:4px;color:var(--mwv-766d83);">Descancelada ${formatearFechaHora(p.descancelada.fecha)} · ${escapeHTML(p.descancelada.usuario || "")}</small>` : ""}
        </div>
      </div>
    `;

  }).join("")) + (ocultas ? `<small class="piezas-ocultas-nota">${ocultas} pieza${ocultas === 1 ? "" : "s"} cancelada${ocultas === 1 ? "" : "s"} quitada${ocultas === 1 ? "" : "s"} de la vista (quedan en el historial).</small>` : "");

  const auditoria = v.auditoria.slice().reverse().map(a => `
    <div class="log-box" style="margin-bottom:8px;">
      <strong>${escapeHTML(a.texto)}</strong>
      <small>${escapeHTML(a.usuario)} · ${formatearFechaHora(a.fecha)}</small>
    </div>
  `).join("");

  return `
    <tr class="expand-row">
      <td colspan="6" style="padding:16px 20px;">

        <div class="eyebrow" style="margin-bottom:8px;">Piezas del pedido</div>
        ${piezas}

        <div class="eyebrow" style="margin:14px 0 8px;">Historial de la ventana</div>
        ${auditoria || "<small>Sin movimientos registrados.</small>"}

      </td>
    </tr>
  `;

}


// ============================================================
// ACCIONES DISPONIBLES POR VENTANA
// ============================================================

function obtenerAccionesVentana(v) {

  let html = "";

  if (v.estado === "pendiente_deposito") {
    html += `<button class="action-btn primary-action" data-confirmar-deposito="${v.id}"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 12l5 5L20 6"/></svg></span> Confirmar depósito</button>`;
    html += `<button class="action-btn detail-action" data-pedir-comprobante="${v.id}"><span>↗</span> Pedir comprobante por WhatsApp</button>`;
    html += `<button class="action-btn danger-action" data-no-deposito="${v.id}"><span>×</span> No depositó</button>`;
  }

  if (v.estado === "pendiente_aprobacion") {
    html += `<button class="action-btn primary-action" data-aprobar-vip="${v.id}"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 12l5 5L20 6"/></svg></span> Aprobar pedido VIP</button>`;
  }

  if (v.estado === "activa") {

    if (obtenerPiezasActivas(v).length) {
      // Pedido tras lanzar a producción: cuando la propia Emprendedora/
      // Líder ya avisó que pagó todo (botón "Ya envié mi comprobante" en
      // js/apartados.js, que marca v.fechaDeclaracionPago), este MISMO
      // botón se marca como "Ya pagó todo" para que S/E/A lo note sin
      // tener que abrir la fila — sigue abriendo el mismo modal de
      // Liquidar de siempre, exactamente la misma acción, solo cambia la
      // etiqueta como aviso visual.
      // Con el carrito, la persona puede haber avisado que pagó solo
      // algunas piezas — la etiqueta dice cuántas.
      const declaradas = v.fechaDeclaracionPago ? piezasDeclaradasActivas(v).length : 0;
      const activas = obtenerPiezasActivas(v).length;
      const etiquetaLiquidar = !v.fechaDeclaracionPago
        ? 'Liquidar pedido'
        : (declaradas && declaradas < activas ? `Ya pagó ${declaradas} de ${activas} piezas` : 'Ya pagó todo');
      html += `<button class="action-btn primary-action" data-liquidar-ventana="${v.id}"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 12l5 5L20 6"/></svg></span> ${etiquetaLiquidar}</button>`;
      html += `<button class="action-btn danger-action" data-cancelar-ventana="${v.id}"><span>×</span> Cancelar pedido</button>`;
      // LOG-06 de la auditoría: antes el excedente del depósito (lo que
      // pasa de $50) quedaba congelado junto con el piso hasta cerrar
      // toda la ventana. Si hay excedente Y saldo pendiente en alguna
      // pieza activa, se puede aplicar ahora mismo, sin esperar al cierre.
      if (Number(v.depositoExcedente) > 0 && obtenerPiezasActivas(v).some(p => p.saldo > 0)) {
        html += `<button class="action-btn detail-action" data-aplicar-excedente="${v.id}"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 2v20M17 7a5 5 0 0 0-5-2 4 4 0 0 0 0 8 4 4 0 0 1 0 8 5 5 0 0 1-5-2"/></svg></span> Aplicar excedente ($${v.depositoExcedente} MXN)</button>`;
      }
    }

    // Pedido del Staff: si ya con la ventana activa manda más dinero, se
    // suma a su depósito como excedente (ver agregarExcedenteDeposito).
    if (obtenerReglaCategoria(v.categoria).requiereDeposito) {
      html += `<button class="action-btn detail-action" data-agregar-excedente="${v.id}"><span>＋</span> Agregar excedente</button>`;
    }

    if (ventanaEstaVencida(v)) {
      html += `<button class="action-btn detail-action" data-whatsapp-ventana="${v.id}"><span>↗</span> Contactar por Whatsapp</button>`;
      html += `<button class="action-btn danger-action" data-desapartar-ventana="${v.id}"><span>×</span> Liberar pedido</button>`;
    }

  }

  // "vencida" es el estado final tras Desapartar; "cerrada" tras liquidar
  // o cancelar — en ambos ya no queda nada pendiente con la ventana.
  if (v.estado === "cerrada" || v.estado === "vencida") {
    html += v.ocultaEnPanel
      ? `<button class="action-btn detail-action" data-mostrar-ventana="${v.id}"><span>↺</span> Volver a mostrar</button>`
      : `<button class="action-btn detail-action" data-ocultar-ventana="${v.id}"><span>×</span> Quitar de la vista</button>`;
  }

  return html;

}


// ============================================================
// LIQUIDAR APARTADO (CARRITO) — la elección de qué hacer con el
// depósito (si aplica) ya vive DENTRO de abrirModalLiquidar, porque
// depende de si la selección de piezas termina cubriendo TODAS las
// activas o no — antes se preguntaba aquí, antes de saber qué se iba
// a pagar, porque el apartado solo se podía liquidar completo.
// ============================================================

// ============================================================
// LIQUIDAR: ¿PAGA TODO O SOLO ALGUNAS PIEZAS?
// ============================================================
//
// Desde el carrito de "Mis apartados" (js/apartados.js) la
// Emprendedora/Líder elige qué piezas paga y al avisar "Ya envié mi
// comprobante" quedan en v.piezasDeclaradasPago. El modal de Liquidar
// de Staff/Encargado/Admin (abrirModalLiquidar en cada
// *-apartados.js) primero pregunta si está pagando todo el apartado o
// solo algunas piezas, y muestra cuáles eligió ella.

// Piezas todavía activas que la persona eligió al avisar que pagó.
function piezasDeclaradasActivas(v) {
  const ids = new Set(Array.isArray(v.piezasDeclaradasPago) ? v.piezasDeclaradasPago : []);
  return obtenerPiezasActivas(v).filter(p => ids.has(p.id));
}

function _textoPiezaLiquidar(p) {
  return escapeHTML(p.producto) + (p.variante ? ` · ${escapeHTML(p.variante)}` : "");
}

function htmlEleccionPiezasLiquidar(v, piezasActivas) {
  const declaradas = v.fechaDeclaracionPago ? piezasDeclaradasActivas(v) : [];
  const idsDeclarados = new Set(declaradas.map(p => p.id));
  const primerNombre = escapeHTML(String(v.usuarioNombre || "").trim().split(" ")[0] || "la clienta");
  const totalTodo = piezasActivas.reduce((suma, p) => suma + Number(p.saldo || 0), 0);
  const unaPieza = piezasActivas.length < 2;

  const eligioTodo = declaradas.length && declaradas.length === piezasActivas.length;
  const avisoPersona = v.fechaDeclaracionPago ? `
    <div class="liquidar-aviso-persona">
      <strong>${escapeHTML(v.usuarioNombre)} avisó que ya pagó el ${formatearFechaHora(v.fechaDeclaracionPago)}</strong>
      ${declaradas.length ? `
        <span>Eligió pagar ${eligioTodo ? "todo su pedido" : `${declaradas.length} de ${piezasActivas.length} piezas`}:</span>
        <ul>${declaradas.map(p => `<li>${_textoPiezaLiquidar(p)} — $${p.saldo} MXN</li>`).join("")}</ul>
      ` : `<span>No indicó qué piezas.</span>`}
      ${Number(v.montoDeclaradoPago) > 0 ? `<span>Dice haber transferido: <strong>$${v.montoDeclaradoPago} MXN</strong></span>` : ""}
      <small>Informativo — confirma con el depósito que de verdad se recibió.</small>
    </div>
  ` : "";

  const sugerida = declaradas.length ? (eligioTodo ? "todo" : "algunas") : "";

  return `
    ${avisoPersona}
    <label>¿Qué está pagando?</label>
    <div class="liquidar-opciones">
      <label class="liquidar-opcion">
        <input type="radio" name="alcanceLiquidar" value="todo" ${sugerida === "todo" ? "checked" : ""}>
        <span><strong>Todo el pedido</strong><small>${piezasActivas.length} pieza${piezasActivas.length === 1 ? "" : "s"} · $${totalTodo} MXN</small></span>
      </label>
      <label class="liquidar-opcion${unaPieza ? " deshabilitada" : ""}">
        <input type="radio" name="alcanceLiquidar" value="algunas" ${sugerida === "algunas" ? "checked" : ""} ${unaPieza ? "disabled" : ""}>
        <span><strong>Solo algunas piezas</strong><small>${unaPieza ? "Solo tiene una pieza" : "Eliges cuáles abajo"}</small></span>
      </label>
    </div>

    <div id="piezasLiquidarBloque" style="display:none;">
      <label id="piezasLiquidarTitulo">Piezas a liquidar</label>
      <div id="piezasLiquidarLista" class="piezas-liquidar-lista">
        ${piezasActivas.map(p => `
          <label class="pieza-liquidar-row">
            <input type="checkbox" data-pieza-liquidar="${p.id}">
            <span class="pieza-liquidar-info">${_textoPiezaLiquidar(p)}${idsDeclarados.has(p.id) ? `<span class="pieza-elegida-persona">La eligió ${primerNombre}</span>` : ""}</span>
            <strong>$${p.saldo} MXN</strong>
          </label>
        `).join("")}
      </div>
    </div>
  `;
}

// Conecta la pregunta "¿Qué está pagando?" con la lista de piezas.
// alCambiar = el recalcular del modal (monto, depósito, pago). El resto
// del formulario (#liquidarResto) se muestra hasta que se elige una
// opción.
function wirearEleccionPiezasLiquidar(box, v, piezasActivas, alCambiar) {
  const idsDeclarados = new Set(piezasDeclaradasActivas(v).map(p => p.id));
  const casillas = Array.from(box.querySelectorAll("[data-pieza-liquidar]"));
  const bloque = box.querySelector("#piezasLiquidarBloque");
  const titulo = box.querySelector("#piezasLiquidarTitulo");
  const resto = box.querySelector("#liquidarResto");

  const aplicar = (marcarDeNuevo) => {
    const alcance = alcanceLiquidarElegido(box);
    if (bloque) bloque.style.display = alcance ? "" : "none";
    if (resto) resto.style.display = alcance ? "" : "none";
    casillas.forEach((cb) => {
      const id = cb.getAttribute("data-pieza-liquidar");
      if (alcance === "todo") cb.checked = true;
      else if (alcance === "algunas" && marcarDeNuevo) cb.checked = idsDeclarados.size < piezasActivas.length && idsDeclarados.has(id);
      cb.disabled = alcance === "todo";
    });
    if (titulo) titulo.textContent = alcance === "todo" ? "Piezas que se liquidan" : "Marca las piezas que está pagando";
    alCambiar();
  };

  box.querySelectorAll('input[name="alcanceLiquidar"]').forEach(r => r.addEventListener("change", () => aplicar(true)));
  casillas.forEach(cb => cb.addEventListener("change", alCambiar));
  aplicar(true);
}

function alcanceLiquidarElegido(box) {
  return box.querySelector('input[name="alcanceLiquidar"]:checked')?.value || "";
}

function iniciarLiquidacionVentana(ventanaId) {

  const v = ventanas.find(x => x.id === ventanaId);
  if (!v || !obtenerPiezasActivas(v).length) return;

  abrirModalLiquidar(v);

}


// ============================================================
// CONTACTO WHATSAPP (ventana vencida)
// ============================================================

function abrirContactoWhatsapp(v) {

  if (!v) return;

  const overlay = document.getElementById("modalOverlay");
  const box = document.getElementById("modalBox");

  const numero = numeroWhatsapp(v.telefono);
  const enlace = numero ? `https://wa.me/${numero}?text=${encodeURIComponent(MENSAJE_WHATSAPP_VENCIDO)}` : "#";

  box.innerHTML = `
    <button class="modal-close" onclick="cerrarModal()">×</button>
    <div class="auth-icon">↗</div>
    <h3>Contactar por Whatsapp</h3>
    <p class="modal-sub">El pedido de ${escapeHTML(v.usuarioNombre)} venció. Si no responde, usa "Liberar pedido" para cerrarlo y liberar las piezas.</p>
    <div class="modal-context">
      <span>Emprendedora</span><strong>${escapeHTML(v.usuarioNombre)}</strong>
      <span>Teléfono</span><strong>${escapeHTML(v.telefono || "Sin teléfono")}</strong>
    </div>
    ${numero ? `<a class="btn btn-primary" style="width:100%;display:grid;place-items:center;text-decoration:none;" href="${enlace}" target="_blank" rel="noopener">Abrir Whatsapp</a>` : '<p class="auth-error">Esta persona no tiene un número de teléfono válido.</p>'}
  `;

  overlay.classList.add("open");

}


// ============================================================
// ESTADOS Y TEXTOS
// ============================================================

function obtenerEstadoVentana(v) {

  const estados = {
    pendiente_deposito: { texto: "Pendiente de depósito", clase: "status-pending" },
    pendiente_aprobacion: { texto: "Pendiente de aprobación VIP", clase: "status-pending" },
    activa: { texto: "Activa", clase: "status-active" },
    vencida: { texto: "Vencida", clase: "status-expired" },
    cerrada: { texto: "Cerrada", clase: "status-cancelled" }
  };

  return estados[v.estado] || { texto: v.estado, clase: "" };

}

function obtenerEstadoPieza(estado) {

  const estados = {
    activa: { texto: "Activa", clase: "status-active" },
    liquidada: { texto: "Liquidada", clase: "status-active" },
    cancelada: { texto: "Cancelada", clase: "status-cancelled" }
  };

  return estados[estado] || { texto: estado, clase: "" };

}

function obtenerDescripcionDeposito(v) {

  const regla = obtenerReglaCategoria(v.categoria);
  const conReferencia = (texto) => v.referenciaDeposito ? `${texto} · Ref: ${escapeHTML(v.referenciaDeposito)}` : texto;

  if (!regla.requiereDeposito) return v.estado === "pendiente_aprobacion" ? "Esperando aprobación VIP" : "Categoría VIP";
  if (v.estado === "pendiente_deposito") return `Esperando depósito de $${depositoFaltanteVentana(v)}`;
  if (v.estado === "vencida" || v.estado === "cerrada") return conReferencia("Ventana finalizada");

  // LOG-06: el piso de $50 (congelado hasta el cierre) y el excedente
  // (usable en cualquier pago mientras siga activa) se muestran por
  // separado solo cuando de verdad hay excedente — si no, el texto de
  // siempre ("Depósito confirmado"/"Crédito reutilizado") ya basta.
  const base = v.metodoDeposito === "credito_anterior" ? "Crédito reutilizado" : conReferencia("Depósito confirmado");
  if (Number(v.depositoExcedente) > 0) {
    return `${base} · Piso $${v.depositoPiso} + excedente $${v.depositoExcedente}`;
  }
  return base;

}

function obtenerTextoResolucion(resolucion) {

  const textos = {
    aplicado: "Depósito aplicado a la compra",
    credito: "Depósito guardado como crédito",
    perdido: "Depósito perdido por vencimiento",
    no_aplica: "Sin depósito que resolver",
    sin_deposito: "Cancelada: no depositó"
  };

  return textos[resolucion] || "";

}

function obtenerTextoVencimiento(v) {

  if (!v.fechaVencimiento) return "Sin vencimiento";

  const fecha = new Date(v.fechaVencimiento).toLocaleDateString("es-MX", { day: "numeric", month: "short" });

  return v.estado === "vencida" || ventanaEstaVencida(v) ? `Venció el ${fecha}` : fecha;

}

function formatearFechaHora(iso) {

  return new Date(iso).toLocaleString("es-MX", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

}


// ============================================================
// RESUMEN
// ============================================================

function actualizarResumen() {

  const valores = {
    ventanasActivas: ventanas.filter(v => v.estado === "activa").length,
    piezasActivas: ventanas.reduce((total, v) => total + obtenerPiezasActivas(v).length, 0),
    ventanasVencidas: ventanas.filter(v => v.estado === "activa" && ventanaEstaVencida(v)).length,
    ventanasPendientes: ventanas.filter(v => v.estado === "pendiente_deposito").length
  };

  const tarjetas = document.querySelectorAll(".stat-card .stat-num");
  const orden = ["ventanasActivas", "piezasActivas", "ventanasVencidas", "ventanasPendientes"];

  tarjetas.forEach((el, i) => {
    if (orden[i]) el.textContent = valores[orden[i]];
  });

}

function actualizarContador(total) {

  const resultCount = document.getElementById("resultCount");
  if (resultCount) resultCount.textContent = `${total} ventana${total === 1 ? "" : "s"} de pedido`;

}


// ============================================================
// UTILIDADES
// ============================================================

function cerrarModal() {
  document.getElementById("modalOverlay")?.classList.remove("open");
}



// ============================================================
// EN VIVO — lo que cambie BRILLO MW u otro dispositivo (depósitos,
// liquidaciones, ventanas nuevas…) se pinta aquí sin recargar la página.
// Ver _primeraRespuestaEnVivo() en apartados-firestore-sync.js.
// ============================================================

window.addEventListener("mw:apartados-actualizados", () => {
  if (!document.getElementById("apartadosTableBody")) return;
  ventanas = obtenerVentanasApartado();
  actualizarResumen();
  renderTabla();
});
