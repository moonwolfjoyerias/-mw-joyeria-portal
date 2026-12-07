// MW JOYERÍA — Admin: Nómina
//
// Solo aplica a empleados con sueldo (Staff, Encargado, Administrativo) — no
// toca Emprendedoras/Líderes (Comisiones/Plan MW). Reutiliza el mismo
// patrón de edición estilo Excel, autoguardado y trazabilidad que ya
// se construyó para Comisiones (js/admin-comisiones.js) y
// Configuración (js/admin-configuracion.js) — mismas clases CSS
// (.comm-sync-pill → aquí .cfg-sync-pill, .ct-detail-list, etc.).
//
// Quién sale en Nómina lo deciden las cuentas: al abrir esta página se pone
// al día sola con Configuración → Usuarios y permisos → Cuentas (ver
// sincronizarNominaConCuentas). Aquí no se da de alta ni de baja a nadie.

let nomVista = 'lista';
let nomDatosTab = 'empleados';
let nomPeriodoActual = obtenerPeriodoActualNomina();
let nomEmpleadoActualId = null;
let nomPeriodoEnEdicion = null;
let nomPendienteCambios = []; // [{filaId, concepto, campo, valorAnterior, valorNuevo}]
let nomTimerAutoguardado = null;
let nomFiltroTexto = '';
let nomFiltroEstado = 'todos';
let nomFiltroCargo = 'todos';

document.addEventListener('DOMContentLoaded', async () => {

  if (typeof nominaRepoListo !== 'undefined') await nominaRepoListo;
  if (typeof cuentasInternasRepoListo !== 'undefined') await cuentasInternasRepoListo;

  // La prima dominical entra al catálogo una sola vez si todavía no está.
  if (typeof asegurarConceptosFijosNomina === 'function') asegurarConceptosFijosNomina();

  // Nómina = las cuentas activas de Staff, Encargado y Admin. Se pone al día
  // sola (sin preguntar); si falla, la página sigue con lo que hay.
  try {
    if (typeof sincronizarNominaConCuentas === 'function') await sincronizarNominaConCuentas();
  } catch (error) {
    mostrarToast('No se pudo poner Nómina al día con las cuentas: ' + (error && error.message ? error.message : 'error desconocido') + '. Vuelve a cargar la página.');
  }

  renderAvisoSemanasSinPagarNomina();
  revisarBorradorNominaAlCargar();
  renderSelectorPeriodoNomina();
  renderVistaActualNomina();

  document.querySelectorAll('#nomNavPrincipal [data-nom-vista]').forEach(btn => {
    btn.addEventListener('click', () => {
      nomVista = btn.getAttribute('data-nom-vista');
      document.querySelectorAll('#nomNavPrincipal [data-nom-vista]').forEach(b => b.classList.toggle('active', b === btn));
      document.getElementById('nomVistaLista').hidden = nomVista !== 'lista';
      document.getElementById('nomVistaDetalle').hidden = nomVista !== 'detalle';
      document.getElementById('nomVistaDatos').hidden = nomVista !== 'datos';
      renderVistaActualNomina();
    });
  });

  document.getElementById('nomBuscarInput')?.addEventListener('input', (e) => {
    nomFiltroTexto = e.target.value.trim().toLowerCase();
    renderTablaPrincipalNomina();
  });
  document.getElementById('nomFiltroEstado')?.addEventListener('change', (e) => {
    nomFiltroEstado = e.target.value;
    renderTablaPrincipalNomina();
  });
  document.getElementById('nomFiltroCargo')?.addEventListener('change', (e) => {
    nomFiltroCargo = e.target.value;
    renderTablaPrincipalNomina();
  });
  document.getElementById('nomPeriodoSelect')?.addEventListener('change', (e) => {
    nomPeriodoActual = e.target.value;
  });

  document.getElementById('nomRecuperarBtn')?.addEventListener('click', recuperarBorradorNomina);
  document.getElementById('nomDescartarBtn')?.addEventListener('click', () => {
    descartarBorradorNomina();
    document.getElementById('nomRecuperarBanner').hidden = true;
  });

  window.addEventListener('online', () => { actualizarPillNomina(); sincronizarNomina(); });
  window.addEventListener('offline', () => actualizarPillNomina());

});

function renderVistaActualNomina() {
  if (nomVista === 'lista') renderTablaPrincipalNomina();
  else if (nomVista === 'datos') renderVistaDatosNomina();
}

// ============================================================
// AUTOGUARDADO
// ============================================================

function revisarBorradorNominaAlCargar() {
  const borrador = obtenerBorradorNomina();
  if (borrador && borrador.periodo && borrador.cambios?.length) {
    document.getElementById('nomRecuperarBanner').hidden = false;
  }
}

function recuperarBorradorNomina() {
  const borrador = obtenerBorradorNomina();
  if (!borrador) return;

  (borrador.cambios || []).forEach(c => {
    registrarAjusteNomina({
      empleadoId: borrador.empleadoId,
      periodoKey: borrador.periodoKey,
      concepto: c.concepto,
      campo: c.campo,
      valorAnterior: c.valorAnterior,
      valorNuevo: c.valorNuevo,
      usuarioAdminId: ADMIN_IDENTIDAD.usuarioId,
      usuarioAdminNombre: ADMIN_IDENTIDAD.usuarioNombre,
      motivo: 'Recuperado de un borrador local sin sincronizar'
    });
  });
  guardarPeriodoNomina(borrador.periodo);
  descartarBorradorNomina();

  document.getElementById('nomRecuperarBanner').hidden = true;
  mostrarToast('Cambios recuperados y sincronizados.');

  // El borrador pudo haberse guardado antes de recargar la página, así que
  // nomVista/nomEmpleadoActualId ya no reflejan dónde estaba el admin —
  // hay que llevarlo de vuelta al detalle recuperado para que vea el resultado.
  nomEmpleadoActualId = borrador.empleadoId;
  nomPeriodoActual = borrador.periodoKey;
  nomVista = 'detalle';
  document.querySelectorAll('#nomNavPrincipal [data-nom-vista]').forEach(b => b.classList.remove('active'));
  document.getElementById('nomVistaLista').hidden = true;
  document.getElementById('nomVistaDetalle').hidden = false;
  document.getElementById('nomVistaDatos').hidden = true;
  renderVistaDetalleNomina();
}

function programarAutoguardadoNomina() {
  actualizarPillNomina('guardando');
  try {
    guardarBorradorNomina({ empleadoId: nomEmpleadoActualId, periodoKey: nomPeriodoActual, periodo: nomPeriodoEnEdicion, cambios: nomPendienteCambios });
  } catch (error) {
    actualizarPillNomina('error');
    return;
  }
  clearTimeout(nomTimerAutoguardado);
  nomTimerAutoguardado = setTimeout(sincronizarNomina, 600);
}

function sincronizarNomina() {
  if (!navigator.onLine) { actualizarPillNomina(); return; }
  if (!nomPeriodoEnEdicion || !nomPendienteCambios.length) { actualizarPillNomina(); return; }

  nomPendienteCambios.forEach(c => {
    registrarAjusteNomina({
      empleadoId: nomEmpleadoActualId,
      periodoKey: nomPeriodoActual,
      concepto: c.concepto,
      campo: c.campo,
      valorAnterior: c.valorAnterior,
      valorNuevo: c.valorNuevo,
      usuarioAdminId: ADMIN_IDENTIDAD.usuarioId,
      usuarioAdminNombre: ADMIN_IDENTIDAD.usuarioNombre
    });
  });
  nomPendienteCambios = [];
  guardarPeriodoNomina(nomPeriodoEnEdicion);
  descartarBorradorNomina();
  actualizarPillNomina();
  renderResumenTotalesNomina();
}

function actualizarPillNomina(modo) {
  const pill = document.getElementById('nomSyncPill');
  if (!pill) return;

  if (modo === 'error') {
    pill.innerHTML = '<span class="icon-inline"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="12" cy="12" r="7"/></svg></span> Error de sincronización';
    pill.className = 'cfg-sync-pill error';
    return;
  }
  if (!navigator.onLine) {
    pill.innerHTML = '<span class="icon-inline"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="12" cy="12" r="7"/></svg></span> Cambios guardados localmente — esperando conexión';
    pill.className = 'cfg-sync-pill offline';
    return;
  }
  if (modo === 'guardando') {
    pill.innerHTML = '<span class="icon-inline"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="12" cy="12" r="7"/></svg></span> Guardando...';
    pill.className = 'cfg-sync-pill guardando';
    return;
  }
  pill.innerHTML = '<span class="icon-inline"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="12" cy="12" r="7"/></svg></span> Guardado';
  pill.className = 'cfg-sync-pill ok';
}

// ============================================================
// FORMATO
// ============================================================

function fmtMoneyNomina(n) {
  return `$${Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Ya no es una preferencia fija — refleja el estado de la acción de
// una sola vez (ver aplicarDesfaseInicioNomina en nomina-modelo.js).
function etiquetaEstadoDesfaseInicioNomina(empleado) {
  if (!empleado.desfaseInicioEstado) {
    if (typeof esSueldoPorHoraNomina === 'function' && esSueldoPorHoraNomina(empleado)) return 'No disponible: se paga por hora';
    return typeof puedeAplicarDesfaseInicioNomina === 'function' && puedeAplicarDesfaseInicioNomina(empleado)
      ? 'Disponible, sin usar todavía'
      : 'No aplica (entró justo al inicio de la semana de referencia)';
  }
  const { modo, pagado, periodoAplicado } = empleado.desfaseInicioEstado;
  const modoLabel = modo === 'pagar_parcial' ? 'semana incompleta' : 'acumulado a la semana siguiente';
  return pagado
    ? `Ya pagado (${modoLabel})`
    : `Aplicado en ${formatearRangoSemanaNomina(periodoAplicado)}, pendiente de pago (${modoLabel})`;
}

function formatearFechaNomina(fechaISO) {
  if (!fechaISO) return '—';
  const fecha = new Date(fechaISO.length <= 10 ? `${fechaISO}T00:00:00` : fechaISO);
  if (Number.isNaN(fecha.getTime())) return '—';
  return fecha.toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatearFechaHoraNomina(fechaISO) {
  if (!fechaISO) return '—';
  const fecha = new Date(fechaISO);
  if (Number.isNaN(fecha.getTime())) return '—';
  return fecha.toLocaleString('es-MX', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function obtenerInicialesNomina(nombre) {
  return String(nombre || '').trim().split(/\s+/).slice(0, 2).map(p => p.charAt(0).toUpperCase()).join('');
}

// Mapea cada estado del flujo Encargado↔Administración (js/nomina-modelo.js →
// ESTADOS_NOMINA_PERIODO) a la clase de badge y texto que se muestran
// en la tabla principal y en el detalle — un solo lugar para no
// repetir el mapeo cada vez que se pinta un estado.
const NOM_BADGE_ESTADO = {
  pendiente: 'badge-pendiente',
  necesita_validacion_admin: 'badge-revision',
  validado_admin: 'badge-validado',
  correccion_solicitada: 'badge-correccion',
  pagado: 'badge-pagada'
};

function badgeEstadoNominaHTML(estadoNomina) {
  const clase = NOM_BADGE_ESTADO[estadoNomina] || 'badge-pendiente';
  const texto = ESTADOS_NOMINA_PERIODO[estadoNomina] || ESTADOS_NOMINA_PERIODO.pendiente;
  return `<span class="badge ${clase}">${escapeHTMLNomina(texto)}</span>`;
}

function construirAvatarEmpleadoNomina(empleado, estilos = '') {
  const contenido = empleado.fotoUrl
    ? `<img src="${escapeHTMLNomina(empleado.fotoUrl)}" alt="Foto de ${escapeHTMLNomina(empleado.nombre)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`
    : escapeHTMLNomina(obtenerInicialesNomina(empleado.nombre));
  return `<span class="profile-avatar" style="${estilos}overflow:hidden;">${contenido}</span>`;
}

// "Salario base semanal", o para quien cobra por hora "Pago por hora"
// con su semana estimada debajo (ficha del empleado).
function htmlDatoSueldoNomina(empleado) {
  const t = textoSueldoNomina(empleado);
  const estimada = t.semanaEstimada !== null ? `<small style="display:block;font-weight:400;color:var(--mw-text-muted);">Semana estimada: ${fmtMoneyNomina(t.semanaEstimada)}</small>` : '';
  return `<div><span>${t.etiqueta}</span><strong>${fmtMoneyNomina(t.valor)}</strong>${estimada}</div>`;
}

// Columna "Salario" de la tabla de empleados.
function htmlSueldoCortoNomina(empleado) {
  const t = textoSueldoNomina(empleado);
  return t.semanaEstimada === null
    ? fmtMoneyNomina(t.valor)
    : `${fmtMoneyNomina(t.valor)}/hora<small style="display:block;color:var(--mw-text-muted);">Semana estimada: ${fmtMoneyNomina(t.semanaEstimada)}</small>`;
}

function semanaPagadaNomina(periodo) {
  return periodo?.estadoNomina === 'pagado' || periodo?.estadoPago?.estado === 'pagada';
}

function escapeHTMLNomina(texto) {
  return escapeHTML(texto);
}

// ============================================================
// SELECTOR DE PERIODO (toolbar)
// ============================================================

function renderSelectorPeriodoNomina() {
  const select = document.getElementById('nomPeriodoSelect');
  if (!select) return;

  const periodos = [];
  const lunesActual = obtenerLunesDeSemana();
  for (let i = 0; i < 10; i++) {
    const lunes = new Date(lunesActual);
    lunes.setDate(lunes.getDate() - 7 * i);
    periodos.push(periodoKeyDeLunes(lunes));
  }

  select.innerHTML = periodos.map(p => `<option value="${p}">${formatearRangoSemanaNomina(p)}</option>`).join('');
  select.value = nomPeriodoActual;
}

// ============================================================
// VISTA: LISTA PRINCIPAL
// ============================================================

function renderTablaPrincipalNomina() {

  const cont = document.getElementById('nomTablaPrincipalBody');
  if (!cont) return;

  // Solo quien tiene cuenta activa (los que ya no, con semanas sin pagar,
  // salen en el aviso de arriba).
  let empleados = empleadosEnNomina();

  if (nomFiltroCargo !== 'todos') empleados = empleados.filter(e => e.cargo === nomFiltroCargo);

  if (nomFiltroTexto) {
    empleados = empleados.filter(e =>
      e.nombre.toLowerCase().includes(nomFiltroTexto) ||
      e.numeroEmpleado.toLowerCase().includes(nomFiltroTexto) ||
      (CARGOS_NOMINA[e.cargo] || '').toLowerCase().includes(nomFiltroTexto)
    );
  }

  // El estado que se filtra/muestra es el de la nómina del periodo
  // seleccionado (flujo Encargado↔Administración), no el activo/inactivo del
  // empleado — obtenerPeriodoNomina no guarda nada, solo lee/calcula
  // el periodo por defecto si todavía no se ha capturado.
  let filas = empleados.map(e => ({ empleado: e, periodo: obtenerPeriodoNomina(e.id, nomPeriodoActual) }));

  if (nomFiltroEstado !== 'todos') {
    filas = filas.filter(f => (f.periodo?.estadoNomina || 'pendiente') === nomFiltroEstado);
  }

  if (!filas.length) {
    cont.innerHTML = `<tr><td colspan="4" class="catalog-empty-cell">${empleadosEnNomina().length ? 'No se encontraron empleados con ese filtro.' : 'Todavía no hay empleados de nómina. Cada cuenta activa de Staff, Encargado o Admin aparece aquí.'}</td></tr>`;
    return;
  }

  cont.innerHTML = filas.map(({ empleado: e, periodo: p }) => `
    <tr>
      <td><strong>${escapeHTMLNomina(e.nombre)}</strong> <span class="catalog-product-id">${escapeHTMLNomina(e.numeroEmpleado)}</span>${faltaSueldoNomina(e) ? ` <span class="badge badge-pendiente">${FALTA_CAPTURAR_SUELDO_NOMINA}</span>` : ''}</td>
      <td>${escapeHTMLNomina(CARGOS_NOMINA[e.cargo] || e.cargo)}</td>
      <td>${badgeEstadoNominaHTML(p?.estadoNomina || 'pendiente')}</td>
      <td><button class="btn btn-outline" style="width:auto;" data-nom-ver-detalle="${e.id}" type="button">Ver detalles →</button></td>
    </tr>
  `).join('');

  cont.querySelectorAll('[data-nom-ver-detalle]').forEach(btn => {
    btn.addEventListener('click', () => abrirDetalleEmpleadoNomina(btn.getAttribute('data-nom-ver-detalle')));
  });

}

function abrirDetalleEmpleadoNomina(empleadoId) {
  nomEmpleadoActualId = empleadoId;
  nomVista = 'detalle';
  document.querySelectorAll('#nomNavPrincipal [data-nom-vista]').forEach(b => b.classList.remove('active'));
  document.getElementById('nomVistaLista').hidden = true;
  document.getElementById('nomVistaDetalle').hidden = false;
  document.getElementById('nomVistaDatos').hidden = true;
  renderVistaDetalleNomina();
}

// ============================================================
// VISTA: DETALLE DE EMPLEADO
// ============================================================

function renderVistaDetalleNomina() {

  const cont = document.getElementById('nomVistaDetalle');
  const empleado = obtenerEmpleadoNominaPorId(nomEmpleadoActualId);
  if (!cont || !empleado) return;

  nomPeriodoEnEdicion = obtenerPeriodoNomina(empleado.id, nomPeriodoActual);
  nomPendienteCambios = [];

  const semanas = obtenerSemanasDisponibles(empleado.id);
  const estadoNomina = nomPeriodoEnEdicion.estadoNomina || 'pendiente';
  const puedeValidar = estadoNomina === 'necesita_validacion_admin';

  cont.innerHTML = `
    <button class="btn btn-outline" id="nomVolverBtn" style="width:auto;margin-bottom:1rem;" type="button">← Volver a la lista</button>

    <div class="cfg-card" style="margin-bottom:1.1rem;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div>
          <h3 class="cfg-card-title" style="margin-bottom:4px;">Estado de la nómina — ${formatearRangoSemanaNomina(nomPeriodoActual)}</h3>
          ${badgeEstadoNominaHTML(estadoNomina)}
          ${nomPeriodoEnEdicion.validacionEncargado ? `<p class="cfg-card-sub" style="margin-top:8px;">Encargado (${escapeHTMLNomina(nomPeriodoEnEdicion.validacionEncargado.usuarioNombre)}) envió esta nómina a validación el ${formatearFechaHoraNomina(nomPeriodoEnEdicion.validacionEncargado.fecha)}.</p>` : ''}
          ${nomPeriodoEnEdicion.validacionAdmin ? `<p class="cfg-card-sub" style="margin-top:4px;">Validada por ${escapeHTMLNomina(nomPeriodoEnEdicion.validacionAdmin.usuarioNombre)} el ${formatearFechaHoraNomina(nomPeriodoEnEdicion.validacionAdmin.fecha)}.</p>` : ''}
          ${estadoNomina === 'correccion_solicitada' && nomPeriodoEnEdicion.comentarioCorreccion ? `<p class="cfg-card-sub" style="margin-top:4px;"><strong>Comentario enviado a Encargado:</strong> ${escapeHTMLNomina(nomPeriodoEnEdicion.comentarioCorreccion)}</p>` : ''}
        </div>
        ${puedeValidar ? `
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button class="btn btn-outline" id="nomSolicitarCorreccionBtn" type="button" style="width:auto;"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 12a8 8 0 0114-5.3"/><path d="M20 12a8 8 0 01-14 5.3"/><path d="M17 4v4h-4"/><path d="M7 20v-4h4"/></svg></span> Solicitar revisión nuevamente</button>
            <button class="btn btn-primary" id="nomValidarNominaBtn" type="button" style="width:auto;"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 12l5 5L20 6"/></svg></span> Validar</button>
          </div>
        ` : ''}
      </div>
    </div>

    <div class="dash-two-col">
      <div class="cfg-card" style="margin-bottom:0;">
        <div style="display:flex;gap:14px;align-items:center;">
          ${construirAvatarEmpleadoNomina(empleado, 'width:56px;height:56px;font-size:1.2rem;flex-shrink:0;')}
          <div>
            <h3 class="cfg-card-title" style="margin-bottom:4px;">${escapeHTMLNomina(empleado.nombre)}</h3>
            <span class="badge ${empleado.estado === 'activo' ? 'badge-pagada' : 'badge-pendiente'}">${escapeHTMLNomina(CARGOS_NOMINA[empleado.cargo])} · ${escapeHTMLNomina(ESTADOS_EMPLEADO_NOMINA[empleado.estado])}</span>
          </div>
        </div>
        <div class="detail-grid" style="margin-top:14px;">
          <div><span>Número de empleado</span><strong>${escapeHTMLNomina(empleado.numeroEmpleado)}</strong></div>
          <div><span>Fecha de inicio</span><strong>${formatearFechaNomina(empleado.fechaInicio)}</strong></div>
          ${htmlDatoSueldoNomina(empleado)}
          <div><span>Pago por hora extra</span><strong>${fmtMoneyNomina(empleado.pagoHoraExtra)}</strong></div>
          <div><span>Horario</span><strong>${empleado.diasPorSemana || 6} días/semana · ${empleado.horasPorDia || 8} hrs/turno</strong></div>
          <div><span>Desfase de inicio</span><strong>${etiquetaEstadoDesfaseInicioNomina(empleado)}</strong></div>
          ${empleado.fechaBaja ? `<div><span>Fecha de baja</span><strong>${formatearFechaNomina(empleado.fechaBaja)}</strong></div>` : ''}
        </div>
      </div>

      <div class="cfg-card" style="margin-bottom:0;">
        <h3 class="cfg-card-title">Nómina — ${formatearRangoSemanaNomina(nomPeriodoActual)}</h3>
        <p class="cfg-card-sub" id="nomEstadoPagoTexto"></p>

        <div class="cfg-form-grid" style="margin:10px 0;">
          <label>Fecha de pago
            <input type="date" id="nomFechaPagoInput" value="${nomPeriodoEnEdicion.fechaPagoProgramada || ''}">
          </label>
          <label>Método de pago
            <select id="nomMetodoPagoInput">
              <option value="Efectivo" ${nomPeriodoEnEdicion.metodoPago === 'Efectivo' ? 'selected' : ''}>Efectivo</option>
              <option value="Transferencia" ${nomPeriodoEnEdicion.metodoPago === 'Transferencia' ? 'selected' : ''}>Transferencia</option>
              <option value="Depósito" ${nomPeriodoEnEdicion.metodoPago === 'Depósito' ? 'selected' : ''}>Depósito</option>
              <option value="Cheque" ${nomPeriodoEnEdicion.metodoPago === 'Cheque' ? 'selected' : ''}>Cheque</option>
              <option value="Otro" ${nomPeriodoEnEdicion.metodoPago === 'Otro' ? 'selected' : ''}>Otro</option>
            </select>
          </label>
        </div>

        <div class="catalog-table-wrap comm-tabla-wrap">
          <table class="catalog-table" id="nomTablaConceptos">
            <thead><tr><th>Concepto</th><th>Cantidad</th><th>Importe</th><th>Tipo</th><th>Total</th></tr></thead>
            <tbody id="nomTablaConceptosBody"></tbody>
          </table>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px;">
          <button class="btn btn-outline" id="nomAgregarConceptoBtn" type="button" style="width:auto;">+ Agregar concepto</button>
          <button class="btn btn-outline" id="nomDesfaseHorasBtn" type="button" style="width:auto;">+ Desfase de horas</button>
          <button class="btn btn-outline" id="nomPrimaDominicalBtn" type="button" style="width:auto;" ${semanaPagadaNomina(nomPeriodoEnEdicion) ? 'disabled title="Esta semana ya se pagó."' : ''}>+ Prima dominical</button>
        </div>

        <div id="nomResumenTotales" class="nom-resumen-totales"></div>

        <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap;">
          <button class="btn btn-outline" id="nomVerHistorialBtn" type="button" style="width:auto;"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg></span> Historial de ajustes</button>
          <button class="btn btn-outline" id="nomRegistrarPagoBtn" type="button" style="width:auto;" ${estadoNomina !== 'validado_admin' && nomPeriodoEnEdicion.estadoPago?.estado !== 'pagada' ? 'disabled title="Esta nómina debe estar validada por Administración antes de registrar el pago."' : ''}>Registrar pago</button>
          <button class="btn btn-primary" id="nomGenerarPdfBtn" type="button" style="width:auto;"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 2h12v20l-2-1.5L14 22l-2-1.5L10 22l-2-1.5L6 22V2z"/><path d="M9 7h6M9 11h6M9 15h4"/></svg></span> Generar comprobante</button>
        </div>
      </div>
    </div>

    <div class="cfg-card" style="margin-top:1.1rem;">
      <h3 class="cfg-card-title">Historial de semanas</h3>
      <p class="cfg-card-sub">Todas las semanas se conservan, aunque el empleado sea dado de baja.</p>
      <div class="nom-semanas-lista" id="nomHistorialSemanas">
        ${semanas.map(s => {
          const p = obtenerPeriodosNomina()[`${empleado.id}__${s}`];
          return `<button type="button" class="nom-semana-chip ${s === nomPeriodoActual ? 'activa' : ''}" data-nom-semana="${s}">${formatearRangoSemanaNomina(s)} ${p ? badgeEstadoNominaHTML(p.estadoNomina || 'pendiente') : '<span class="badge">Sin capturar</span>'}</button>`;
        }).join('')}
      </div>
    </div>
  `;

  document.getElementById('nomVolverBtn').addEventListener('click', () => {
    nomVista = 'lista';
    document.querySelectorAll('#nomNavPrincipal [data-nom-vista]').forEach(b => b.classList.toggle('active', b.getAttribute('data-nom-vista') === 'lista'));
    document.getElementById('nomVistaLista').hidden = false;
    document.getElementById('nomVistaDetalle').hidden = true;
    renderTablaPrincipalNomina();
  });

  cont.querySelectorAll('[data-nom-semana]').forEach(btn => {
    btn.addEventListener('click', () => {
      nomPeriodoActual = btn.getAttribute('data-nom-semana');
      document.getElementById('nomPeriodoSelect').value = nomPeriodoActual;
      renderVistaDetalleNomina();
    });
  });

  document.getElementById('nomAgregarConceptoBtn').addEventListener('click', abrirModalAgregarConceptoFila);
  document.getElementById('nomDesfaseHorasBtn').addEventListener('click', () => abrirModalDesfaseHoras(empleado));
  document.getElementById('nomPrimaDominicalBtn').addEventListener('click', () => abrirModalPrimaDominical(empleado));
  document.getElementById('nomVerHistorialBtn').addEventListener('click', abrirModalHistorialAjustesNomina);
  document.getElementById('nomRegistrarPagoBtn').addEventListener('click', abrirModalRegistrarPagoNomina);
  document.getElementById('nomGenerarPdfBtn').addEventListener('click', generarComprobanteNomina);
  document.getElementById('nomValidarNominaBtn')?.addEventListener('click', () => confirmarValidarNomina(empleado));
  document.getElementById('nomSolicitarCorreccionBtn')?.addEventListener('click', () => abrirModalSolicitarCorreccionNomina(empleado));

  document.getElementById('nomFechaPagoInput')?.addEventListener('change', (e) => {
    const resultado = actualizarFechaPagoNomina(empleado.id, nomPeriodoActual, e.target.value, { usuarioId: ADMIN_IDENTIDAD.usuarioId, usuarioNombre: ADMIN_IDENTIDAD.usuarioNombre, usuarioRol: 'admin' });
    if (!resultado.ok) { mostrarToast(resultado.error); return; }
    nomPeriodoEnEdicion.fechaPagoProgramada = resultado.periodo.fechaPagoProgramada;
    renderResumenTotalesNomina();
    mostrarToast('Fecha de pago actualizada.');
  });

  document.getElementById('nomMetodoPagoInput')?.addEventListener('change', (e) => {
    const resultado = actualizarMetodoPagoNomina(empleado.id, nomPeriodoActual, e.target.value, { usuarioId: ADMIN_IDENTIDAD.usuarioId, usuarioNombre: ADMIN_IDENTIDAD.usuarioNombre, usuarioRol: 'admin' });
    if (!resultado.ok) { mostrarToast(resultado.error); return; }
    nomPeriodoEnEdicion.metodoPago = resultado.periodo.metodoPago;
    renderResumenTotalesNomina();
    mostrarToast('Método de pago actualizado.');
  });

  renderTablaConceptosNomina();
  renderResumenTotalesNomina();

}

// ============================================================
// VALIDACIÓN Encargado ↔ ADMINISTRACIÓN
// ============================================================

function confirmarValidarNomina(empleado) {
  abrirAutorizacionAdmin({
    titulo: 'Validar nómina',
    mensaje: `Vas a validar la nómina de <strong>${escapeHTMLNomina(empleado.nombre)}</strong> (${escapeHTMLNomina(formatearRangoSemanaNomina(nomPeriodoActual))}). Encargado será notificado y podrá registrarse el pago.`,
    onConfirmar: () => {
      const resultado = validarNominaAdmin(empleado.id, nomPeriodoActual, { usuarioId: ADMIN_IDENTIDAD.usuarioId, usuarioNombre: ADMIN_IDENTIDAD.usuarioNombre });
      if (!resultado.ok) { mostrarToast(resultado.error); return; }
      mostrarToast('Nómina validada.');
      renderVistaDetalleNomina();
    }
  });
}

function abrirModalSolicitarCorreccionNomina(empleado) {

  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box) return;

  box.style.maxWidth = '440px';
  box.innerHTML = `
    <button class="modal-close" data-close>&times;</button>
    <div class="auth-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 12a8 8 0 0114-5.3"/><path d="M20 12a8 8 0 01-14 5.3"/><path d="M17 4v4h-4"/><path d="M7 20v-4h4"/></svg></div>
    <h3>Solicitar revisión nuevamente</h3>
    <p class="modal-sub">${escapeHTMLNomina(empleado.nombre)} · ${escapeHTMLNomina(formatearRangoSemanaNomina(nomPeriodoActual))}</p>
    <label class="cfg-field-label">¿Qué debe corregir Encargado?</label>
    <textarea id="nomCorreccionComentario" rows="4" style="width:100%;border:1px solid var(--mw-border);border-radius:8px;padding:0.6em 0.8em;font-family:inherit;"></textarea>
    <div id="nomCorreccionError" class="auth-error" style="display:none;"></div>
    <div style="display:flex;gap:10px;margin-top:14px;">
      <button class="btn btn-outline" style="flex:1;" id="nomCorreccionCancelarBtn" type="button">Cancelar</button>
      <button class="btn btn-primary" style="flex:1;" id="nomCorreccionConfirmarBtn" type="button">Enviar a Encargado</button>
    </div>
  `;

  overlay.classList.add('open');
  const cerrar = () => overlay.classList.remove('open');
  box.querySelector('[data-close]')?.addEventListener('click', cerrar);
  document.getElementById('nomCorreccionCancelarBtn')?.addEventListener('click', cerrar);

  document.getElementById('nomCorreccionConfirmarBtn')?.addEventListener('click', () => {
    const comentario = document.getElementById('nomCorreccionComentario').value.trim();
    const error = document.getElementById('nomCorreccionError');
    const resultado = solicitarCorreccionNomina(empleado.id, nomPeriodoActual, { usuarioId: ADMIN_IDENTIDAD.usuarioId, usuarioNombre: ADMIN_IDENTIDAD.usuarioNombre, comentario });
    if (!resultado.ok) {
      error.style.display = 'block';
      error.textContent = resultado.error;
      return;
    }
    cerrar();
    mostrarToast('Se solicitó la corrección a Encargado.');
    renderVistaDetalleNomina();
  });

}

function renderTablaConceptosNomina() {

  const body = document.getElementById('nomTablaConceptosBody');
  if (!body || !nomPeriodoEnEdicion) return;

  body.innerHTML = nomPeriodoEnEdicion.conceptos.map(fila => {
    const comisionVenta = !!fila.comisionVentaId || fila.conceptoId === 'comision_venta';
    return `
      <tr data-fila-id="${fila.filaId}">
        <td>${escapeHTMLNomina(fila.nombre)}${comisionVenta ? ' <small class="muted">· Venta</small>' : fila.conceptoId === 'sueldo_base' ? '' : ` <button type="button" class="comm-icon-btn" data-nom-eliminar-fila="${fila.filaId}" title="Eliminar concepto"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/></svg></button>`}</td>
        <td ${comisionVenta ? 'title="La comisión se gestiona desde el ticket de venta."' : `class="nom-celda-editable" data-fila-id="${fila.filaId}" data-campo="cantidad" tabindex="0"`}>${fila.cantidad}</td>
        ${comisionVenta || esFilaSueldoPorHoraNomina(fila)
          ? `<td title="${comisionVenta ? 'La comisión se gestiona desde el ticket de venta.' : 'El pago por hora viene de la ficha del empleado; aquí solo cambian las horas.'}">${fmtMoneyNomina(fila.importe)}</td>`
          : `<td class="nom-celda-editable" data-fila-id="${fila.filaId}" data-campo="importe" tabindex="0">${fmtMoneyNomina(fila.importe)}</td>`}
        <td><span class="badge ${fila.tipo === 'percepcion' ? 'badge-pagada' : 'badge-pendiente'}">${fila.tipo === 'percepcion' ? 'Percepción' : 'Deducción'}</span></td>
        <td><strong>${fmtMoneyNomina(fila.total)}</strong></td>
      </tr>`;
  }).join('');

  body.querySelectorAll('[data-nom-eliminar-fila]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      eliminarFilaConceptoNomina(btn.getAttribute('data-nom-eliminar-fila'));
    });
  });

  wireCeldasEditablesNomina(body);

}

function renderResumenTotalesNomina() {
  const cont = document.getElementById('nomResumenTotales');
  const textoEstado = document.getElementById('nomEstadoPagoTexto');
  if (!cont || !nomPeriodoEnEdicion) return;

  const totales = calcularTotalesPeriodo(nomPeriodoEnEdicion.conceptos);
  Object.assign(nomPeriodoEnEdicion, totales);

  cont.innerHTML = `
    <div class="nom-total-fila"><span>Percepciones</span><strong>${fmtMoneyNomina(totales.totalPercepciones)}</strong></div>
    <div class="nom-total-fila"><span>Deducciones</span><strong>-${fmtMoneyNomina(totales.totalDeducciones)}</strong></div>
    <div class="nom-total-fila nom-total-final"><span>TOTAL A PAGAR</span><strong>${fmtMoneyNomina(totales.totalAPagar)}</strong></div>
  `;

  const estadoPago = nomPeriodoEnEdicion.estadoPago || { estado: 'pendiente' };
  if (textoEstado) {
    textoEstado.textContent = estadoPago.estado === 'pagada'
      ? `Pagada el ${formatearFechaNomina(estadoPago.fechaPago)} por ${estadoPago.registradoPor} — ${fmtMoneyNomina(estadoPago.montoPagado)}`
      : `Periodo pendiente de pago. Fecha de pago programada: ${formatearFechaNomina(nomPeriodoEnEdicion.fechaPagoProgramada)}.`;
  }
}

// ============================================================
// EDICIÓN ESTILO EXCEL (mismo patrón que Comisiones/Configuración)
// ============================================================

function obtenerCeldasEditablesNominaOrdenadas() {
  return Array.from(document.querySelectorAll('#nomTablaConceptosBody [data-fila-id]'))
    .map(tr => Array.from(tr.querySelectorAll('.nom-celda-editable')))
    .flat();
}

function wireCeldasEditablesNomina(body) {
  body.querySelectorAll('.nom-celda-editable').forEach(td => {
    td.addEventListener('click', () => activarEdicionCeldaNomina(td));
    td.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activarEdicionCeldaNomina(td); }
    });
  });
}

function activarEdicionCeldaNomina(td) {
  if (td.querySelector('input')) return;
  const filaId = td.dataset.filaId;
  const campo = td.dataset.campo;
  const fila = nomPeriodoEnEdicion.conceptos.find(f => f.filaId === filaId);
  if (!fila) return;
  if (campo === 'importe' && esFilaSueldoPorHoraNomina(fila)) return;

  td.innerHTML = `<input type="number" step="0.01" value="${fila[campo]}">`;
  const input = td.querySelector('input');
  input.focus();
  input.select();

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      finalizarEdicionCeldaNomina(td, 'commit');
      moverASiguienteCeldaNomina(td);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      finalizarEdicionCeldaNomina(td, 'commit');
      moverASiguienteCeldaNomina(td, e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finalizarEdicionCeldaNomina(td, 'cancel');
    }
  });

  input.addEventListener('blur', () => finalizarEdicionCeldaNomina(td, 'commit'));
}

// Mismo candado de reentrancia que Comisiones/Configuración: reemplazar
// el <input> por texto dispara un 'blur' síncrono sobre el mismo input
// que, sin este candado, volvería a llamar aquí a la mitad de la
// primera mutación del DOM.
function finalizarEdicionCeldaNomina(td, modo) {
  if (td.dataset.cerrando === '1') return;
  const input = td.querySelector('input');
  if (!input) return;

  td.dataset.cerrando = '1';
  try {

    const filaId = td.dataset.filaId;
    const campo = td.dataset.campo;
    const fila = nomPeriodoEnEdicion.conceptos.find(f => f.filaId === filaId);
    if (!fila) return;

    if (modo === 'cancel') {
      pintarCeldaNomina(td, fila[campo], campo);
      return;
    }

    const nuevoValor = parseFloat(input.value);
    if (Number.isNaN(nuevoValor)) {
      pintarCeldaNomina(td, fila[campo], campo);
      return;
    }

    const valorAnterior = fila[campo];
    if (nuevoValor === valorAnterior) {
      pintarCeldaNomina(td, valorAnterior, campo);
      return;
    }

    fila[campo] = nuevoValor;
    fila.total = calcularTotalFilaNomina(fila);
    pintarCeldaNomina(td, nuevoValor, campo);

    const filaTr = td.closest('tr');
    if (filaTr) {
      const tdTotal = filaTr.children[4];
      if (tdTotal) tdTotal.innerHTML = `<strong>${fmtMoneyNomina(fila.total)}</strong>`;
    }

    nomPendienteCambios.push({ filaId, concepto: fila.nombre, campo, valorAnterior, valorNuevo: nuevoValor });
    programarAutoguardadoNomina();
    renderResumenTotalesNomina();

  } finally {
    delete td.dataset.cerrando;
  }
}

function pintarCeldaNomina(td, valor, campo) {
  td.innerHTML = campo === 'importe' ? fmtMoneyNomina(valor) : String(valor);
}

function moverASiguienteCeldaNomina(tdActual, direccion = 1) {
  const celdas = obtenerCeldasEditablesNominaOrdenadas();
  const idx = celdas.indexOf(tdActual);
  if (idx === -1) return;
  const siguiente = celdas[idx + direccion];
  if (siguiente) {
    siguiente.focus();
    activarEdicionCeldaNomina(siguiente);
  }
}

function eliminarFilaConceptoNomina(filaId) {
  const fila = nomPeriodoEnEdicion.conceptos.find(f => f.filaId === filaId);
  if (!fila || fila.comisionVentaId || fila.conceptoId === 'comision_venta') return;

  abrirAutorizacionAdmin({
    titulo: 'Eliminar concepto',
    mensaje: `Vas a eliminar "${escapeHTMLNomina(fila.nombre)}" (${fmtMoneyNomina(fila.total)}) de esta semana.`,
    onConfirmar: () => {
      nomPeriodoEnEdicion.conceptos = nomPeriodoEnEdicion.conceptos.filter(f => f.filaId !== filaId);
      nomPendienteCambios.push({ filaId, concepto: fila.nombre, campo: 'eliminado', valorAnterior: fila.total, valorNuevo: 0 });
      programarAutoguardadoNomina();
      renderTablaConceptosNomina();
      renderResumenTotalesNomina();
      mostrarToast('Concepto eliminado.');
    }
  });
}

function abrirModalAgregarConceptoFila() {

  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box) return;

  const conceptosDisponibles = obtenerConceptosNomina().filter(c => c.activo && !c.fijo);

  box.style.maxWidth = '400px';
  box.innerHTML = `
    <button class="modal-close" data-close>&times;</button>
    <div class="auth-icon">＋</div>
    <h3>Agregar concepto</h3>
    <div class="cfg-form-grid" style="margin-top:10px;">
      <label class="cfg-span-2">Concepto
        <select id="nomNuevoConceptoId">
          ${conceptosDisponibles.map(c => {
            const tipoLabel = c.tipo === 'percepcion' ? 'Percepción' : 'Deducción';
            const nombreIncluyeTipo = c.nombre.toLowerCase().includes(`(${tipoLabel.toLowerCase()})`);
            const etiqueta = nombreIncluyeTipo ? c.nombre : `${c.nombre} (${tipoLabel})`;
            return `<option value="${c.id}">${escapeHTMLNomina(etiqueta)}</option>`;
          }).join('')}
        </select>
      </label>
      <label>Cantidad<input type="number" step="0.01" id="nomNuevaCantidad" value="1"></label>
      <label>Importe<input type="number" step="0.01" id="nomNuevoImporte" value="0"></label>
    </div>
    <div style="display:flex;gap:10px;margin-top:14px;">
      <button class="btn btn-outline" style="flex:1;" id="nomCancelarAgregarBtn" type="button">Cancelar</button>
      <button class="btn btn-primary" style="flex:1;" id="nomConfirmarAgregarBtn" type="button">Agregar</button>
    </div>
  `;

  overlay.classList.add('open');
  const cerrar = () => overlay.classList.remove('open');
  box.querySelector('[data-close]')?.addEventListener('click', cerrar);
  document.getElementById('nomCancelarAgregarBtn')?.addEventListener('click', cerrar);

  document.getElementById('nomConfirmarAgregarBtn')?.addEventListener('click', () => {

    const conceptoId = document.getElementById('nomNuevoConceptoId').value;
    const concepto = obtenerConceptoNominaPorId(conceptoId);
    if (!concepto) return;

    const cantidad = parseFloat(document.getElementById('nomNuevaCantidad').value) || 0;
    const importe = parseFloat(document.getElementById('nomNuevoImporte').value) || 0;
    const total = cantidad * importe;

    const nuevaFila = {
      filaId: `fila-${Date.now()}`,
      conceptoId: concepto.id,
      nombre: concepto.nombre,
      tipo: concepto.tipo,
      cantidad,
      importe,
      total
    };

    nomPeriodoEnEdicion.conceptos.push(nuevaFila);
    nomPendienteCambios.push({ filaId: nuevaFila.filaId, concepto: nuevaFila.nombre, campo: 'agregado', valorAnterior: 0, valorNuevo: total });
    programarAutoguardadoNomina();

    cerrar();
    renderTablaConceptosNomina();
    renderResumenTotalesNomina();
    mostrarToast('Concepto agregado.');

  });

}

// ============================================================
// DESFASE DE HORAS — "De inicio" (una sola vez, calculado desde la
// fecha de inicio) o "Normal" (cambio de turno, horas de más/menos
// que se capturan a mano y se decide si se pagan como horas normales
// o como horas extra). Se elige al capturar la nómina, no en Datos.
// ============================================================

function abrirModalDesfaseHoras(empleado) {

  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box) return;

  const puedeInicio = puedeAplicarDesfaseInicioNomina(empleado);
  const diasDesfase = calcularDiasDesfaseInicio(empleado.fechaInicio);
  const salarioDiario = calcularSalarioDiarioEmpleado(empleado);

  box.style.maxWidth = '440px';
  box.innerHTML = `
    <button class="modal-close" data-close>&times;</button>
    <div class="auth-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg></div>
    <h3>Desfase de horas</h3>
    <p class="modal-sub">${escapeHTMLNomina(empleado.nombre)}</p>
    <div class="cfg-form-grid" style="margin-top:10px;">
      <label class="cfg-span-2">Tipo
        <select id="nomDesfaseTipo">
          <option value="inicio">${escapeHTMLNomina(opcionDesfaseInicioNomina(empleado))}</option>
          <option value="normal">Normal (cambio de turno / horas de más o de menos)</option>
        </select>
      </label>
    </div>
    <div id="nomDesfaseCuerpo"></div>
    <div id="nomDesfaseError" class="auth-error" style="display:none;"></div>
    <div style="display:flex;gap:10px;margin-top:14px;">
      <button class="btn btn-outline" style="flex:1;" id="nomDesfaseCancelarBtn" type="button">Cancelar</button>
      <button class="btn btn-primary" style="flex:1;" id="nomDesfaseConfirmarBtn" type="button">Agregar</button>
    </div>
  `;

  overlay.classList.add('open');
  const cerrar = () => overlay.classList.remove('open');
  box.querySelector('[data-close]')?.addEventListener('click', cerrar);
  document.getElementById('nomDesfaseCancelarBtn')?.addEventListener('click', cerrar);

  const confirmarBtn = document.getElementById('nomDesfaseConfirmarBtn');

  function renderCuerpo(tipo) {
    const cuerpo = document.getElementById('nomDesfaseCuerpo');
    if (!cuerpo) return;
    confirmarBtn.textContent = tipo === 'inicio' ? 'Aplicar desfase' : 'Agregar';

    if (tipo === 'inicio') {

      if (!puedeInicio) {
        const razon = escapeHTMLNomina(razonSinDesfaseInicioNomina(empleado));
        cuerpo.innerHTML = `<div class="modal-note" style="margin-top:10px;">${razon}</div>`;
        confirmarBtn.disabled = true;
        return;
      }

      confirmarBtn.disabled = false;
      cuerpo.innerHTML = `
        <div class="modal-note" style="margin-top:10px;">
          Entró el ${formatearFechaNomina(empleado.fechaInicio)} — le tocan <strong>${diasDesfase} día${diasDesfase === 1 ? '' : 's'}</strong> sueltos (${fmtMoneyNomina(salarioDiario * diasDesfase)}).
        </div>
        <div class="cfg-form-grid" style="margin-top:10px;">
          <label class="cfg-span-2">¿Cómo se paga?
            <select id="nomDesfaseModoInicio">
              <option value="pagar_parcial">Pagar esa semana incompleta (${fmtMoneyNomina(salarioDiario * diasDesfase)} en vez del sueldo completo)</option>
              <option value="acumular_siguiente">Acumular con la semana siguiente (sueldo completo + ${diasDesfase} día${diasDesfase === 1 ? '' : 's'} extra)</option>
            </select>
          </label>
        </div>
      `;

    } else {

      confirmarBtn.disabled = false;
      cuerpo.innerHTML = `
        <div class="cfg-form-grid" style="margin-top:10px;">
          <label>¿Cuántas horas?<input type="number" step="0.5" min="0.5" id="nomDesfaseHoras" value="1"></label>
          <label>¿Se pagan como...?
            <select id="nomDesfaseTipoPago">
              <option value="normal">Horas normales</option>
              <option value="extra">Horas extra (doble)</option>
            </select>
          </label>
        </div>
        <div class="modal-note" style="margin-top:10px;" id="nomDesfaseNormalPreview"></div>
      `;

      const actualizarPreview = () => {
        const horas = parseFloat(document.getElementById('nomDesfaseHoras').value) || 0;
        const tipoPago = document.getElementById('nomDesfaseTipoPago').value;
        const tarifa = tipoPago === 'extra' ? calcularTarifaHoraExtraEmpleado(empleado) : calcularTarifaHoraNormalEmpleado(empleado);
        document.getElementById('nomDesfaseNormalPreview').textContent = `${horas} hora${horas === 1 ? '' : 's'} × ${fmtMoneyNomina(tarifa)} = ${fmtMoneyNomina(horas * tarifa)}`;
      };
      document.getElementById('nomDesfaseHoras').addEventListener('input', actualizarPreview);
      document.getElementById('nomDesfaseTipoPago').addEventListener('change', actualizarPreview);
      actualizarPreview();

    }
  }

  document.getElementById('nomDesfaseTipo').addEventListener('change', (e) => renderCuerpo(e.target.value));
  // Si "De inicio" no se puede usar (ya aplicado, ya pagado, sin días
  // sueltos o se paga por hora), la ventana abre directo en "Normal".
  const tipoInicial = tipoInicialDesfaseNomina(empleado);
  document.getElementById('nomDesfaseTipo').value = tipoInicial;
  renderCuerpo(tipoInicial);

  confirmarBtn.addEventListener('click', () => {

    const tipo = document.getElementById('nomDesfaseTipo').value;
    const error = document.getElementById('nomDesfaseError');
    error.style.display = 'none';

    if (tipo === 'inicio') {

      const modo = document.getElementById('nomDesfaseModoInicio').value;
      const resultado = aplicarDesfaseInicioNomina(empleado.id, modo);
      if (!resultado.ok) { error.style.display = 'block'; error.textContent = resultado.error; return; }

      if (typeof registrarAuditoriaAdmin === 'function') {
        registrarAuditoriaAdmin({
          modulo: 'nomina',
          accion: 'aplicar_desfase_inicio',
          descripcion: `Desfase de inicio aplicado a ${empleado.nombre} (${formatearRangoSemanaNomina(resultado.periodoQuePaga)}).`
        });
      }

      cerrar();
      mostrarToast('Desfase de inicio aplicado.');
      // Salta a la semana donde realmente quedó el ajuste (la de
      // fechaInicio, o la siguiente si se acumuló) — si se queda en
      // la semana que estaba viendo, no vería el cambio.
      nomPeriodoActual = resultado.periodoQuePaga;
      const selectPeriodo = document.getElementById('nomPeriodoSelect');
      if (selectPeriodo) selectPeriodo.value = nomPeriodoActual;
      renderVistaDetalleNomina();
      return;

    }

    const horas = parseFloat(document.getElementById('nomDesfaseHoras').value) || 0;
    if (horas <= 0) { error.style.display = 'block'; error.textContent = 'Captura cuántas horas fueron.'; return; }

    const tipoPago = document.getElementById('nomDesfaseTipoPago').value;
    const tarifa = tipoPago === 'extra' ? calcularTarifaHoraExtraEmpleado(empleado) : calcularTarifaHoraNormalEmpleado(empleado);
    const nuevaFila = {
      filaId: `fila-${Date.now()}`,
      conceptoId: tipoPago === 'extra' ? 'horas_extra' : 'desfase_horas',
      nombre: tipoPago === 'extra' ? 'Horas extra' : 'Desfase de horas',
      tipo: 'percepcion',
      cantidad: horas,
      importe: tarifa,
      total: horas * tarifa
    };

    nomPeriodoEnEdicion.conceptos.push(nuevaFila);
    nomPendienteCambios.push({ filaId: nuevaFila.filaId, concepto: nuevaFila.nombre, campo: 'agregado', valorAnterior: 0, valorNuevo: nuevaFila.total });
    programarAutoguardadoNomina();

    cerrar();
    renderTablaConceptosNomina();
    renderResumenTotalesNomina();
    mostrarToast('Concepto agregado.');

  });

}

// ============================================================
// PRIMA DOMINICAL — 25 % del salario diario por domingo trabajado
// (por hora: salario diario = pago por hora × horas por turno). Una
// sola fila por semana; para cambiar los domingos se edita la cantidad.
// ============================================================

function abrirModalPrimaDominical(empleado) {

  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box || !nomPeriodoEnEdicion) return;

  const yaTiene = tienePrimaDominicalNomina(nomPeriodoEnEdicion.conceptos);
  const pagada = semanaPagadaNomina(nomPeriodoEnEdicion);
  const aviso = pagada ? 'Esta semana ya se pagó: el recibo ya no se modifica.' : (yaTiene ? 'Ya tiene prima dominical; cambia la cantidad en esa fila.' : '');

  box.style.maxWidth = '420px';
  box.innerHTML = `
    <button class="modal-close" data-close>&times;</button>
    <div class="auth-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></div>
    <h3>Prima dominical</h3>
    <p class="modal-sub">${escapeHTMLNomina(empleado.nombre)}</p>
    ${aviso ? `<div class="modal-note" style="margin-top:10px;">${aviso}</div>` : `
      <div class="cfg-form-grid" style="margin-top:10px;">
        <label class="cfg-span-2">¿Cuántos domingos trabajó esta semana?<input type="number" min="1" step="1" inputmode="numeric" id="nomPrimaDomingos" value="1"></label>
      </div>
      <div class="modal-note" style="margin-top:10px;" id="nomPrimaPreview"></div>
    `}
    <div id="nomPrimaError" class="auth-error" style="display:none;"></div>
    <div style="display:flex;gap:10px;margin-top:14px;">
      <button class="btn btn-outline" style="flex:1;" id="nomPrimaCancelarBtn" type="button">Cancelar</button>
      <button class="btn btn-primary" style="flex:1;" id="nomPrimaConfirmarBtn" type="button" ${aviso ? 'disabled' : ''}>Agregar</button>
    </div>
  `;

  overlay.classList.add('open');
  const cerrar = () => overlay.classList.remove('open');
  box.querySelector('[data-close]')?.addEventListener('click', cerrar);
  document.getElementById('nomPrimaCancelarBtn')?.addEventListener('click', cerrar);
  if (aviso) return;

  const input = document.getElementById('nomPrimaDomingos');
  const actualizarPreview = () => {
    const n = Number(input.value);
    const r = resumenPrimaDominicalNomina(empleado, Number.isInteger(n) && n > 0 ? n : 0);
    document.getElementById('nomPrimaPreview').textContent = `${r.domingos} domingo${r.domingos === 1 ? '' : 's'} × ${PRIMA_DOMINICAL * 100} % de ${fmtMoneyNomina(r.diario)} = ${fmtMoneyNomina(r.total)}`;
  };
  input.addEventListener('input', actualizarPreview);
  actualizarPreview();

  document.getElementById('nomPrimaConfirmarBtn').addEventListener('click', () => {
    const error = document.getElementById('nomPrimaError');
    const resultado = construirFilaPrimaDominicalNomina(nomPeriodoEnEdicion.conceptos, empleado, Number(input.value));
    if (!resultado.ok) { error.style.display = 'block'; error.textContent = resultado.error; return; }
    const fila = resultado.fila;
    nomPeriodoEnEdicion.conceptos.push(fila);
    nomPendienteCambios.push({ filaId: fila.filaId, concepto: fila.nombre, campo: 'agregado', valorAnterior: 0, valorNuevo: fila.total });
    programarAutoguardadoNomina();
    cerrar();
    renderTablaConceptosNomina();
    renderResumenTotalesNomina();
    mostrarToast('Prima dominical agregada.');
  });

}

// ============================================================
// HISTORIAL DE AJUSTES
// ============================================================

function abrirModalHistorialAjustesNomina() {

  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box) return;

  const historial = obtenerHistorialAjustesPeriodo(nomEmpleadoActualId, nomPeriodoActual);

  box.style.maxWidth = '480px';
  box.innerHTML = `
    <button class="modal-close" data-close>&times;</button>
    <div class="auth-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg></div>
    <h3>Historial de ajustes</h3>
    <p class="modal-sub">${formatearRangoSemanaNomina(nomPeriodoActual)}</p>
    ${historial.length ? `
      <div class="ct-detail-list" style="border-bottom:0;">
        ${historial.map(h => `
          <div class="ct-detail-row">
            <div>
              <strong>${escapeHTMLNomina(h.concepto)} — ${h.campo}</strong>
              <span class="ct-detail-sub">${h.valorAnterior} → ${h.valorNuevo} · ${formatearFechaHoraNomina(h.fecha)} · ${escapeHTMLNomina(h.usuarioAdminNombre || h.usuarioAdminId)}${h.motivo ? ` · ${escapeHTMLNomina(h.motivo)}` : ''}</span>
            </div>
          </div>
        `).join('')}
      </div>
    ` : `<p class="bp-sub" style="margin:0;">Todavía no hay ajustes registrados en esta semana.</p>`}
  `;
  overlay.classList.add('open');
  box.querySelector('[data-close]')?.addEventListener('click', () => overlay.classList.remove('open'));

}

// ============================================================
// REGISTRAR PAGO
// ============================================================

function abrirModalRegistrarPagoNomina() {

  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  const empleado = obtenerEmpleadoNominaPorId(nomEmpleadoActualId);
  if (!overlay || !box || !empleado) return;

  if (nomPeriodoEnEdicion.estadoPago?.estado === 'pagada') {
    const ep = nomPeriodoEnEdicion.estadoPago;
    box.style.maxWidth = '400px';
    box.innerHTML = `
      <button class="modal-close" data-close>&times;</button>
      <div class="auth-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 12l5 5L20 6"/></svg></div>
      <h3>Pago registrado</h3>
      <div class="detail-grid">
        <div><span>Fecha de pago</span><strong>${formatearFechaNomina(ep.fechaPago)}</strong></div>
        <div><span>Registrado por</span><strong>${escapeHTMLNomina(ep.registradoPor)}</strong></div>
        <div><span>Monto pagado</span><strong>${fmtMoneyNomina(ep.montoPagado)}</strong></div>
      </div>
    `;
    overlay.classList.add('open');
    box.querySelector('[data-close]')?.addEventListener('click', () => overlay.classList.remove('open'));
    return;
  }

  guardarPeriodoNomina(nomPeriodoEnEdicion); // asegura que exista antes de poder pagarlo

  box.style.maxWidth = '400px';
  box.innerHTML = `
    <button class="modal-close" data-close>&times;</button>
    <div class="auth-icon">$</div>
    <h3>Registrar pago de nómina</h3>
    <p class="modal-sub">${escapeHTMLNomina(empleado.nombre)} · ${formatearRangoSemanaNomina(nomPeriodoActual)}</p>
    <label class="cfg-field-label">Monto pagado</label>
    <input type="number" step="0.01" id="nomMontoPagoInput" value="${nomPeriodoEnEdicion.totalAPagar.toFixed(2)}">
    <div class="modal-note"><strong>Recordatorio.</strong> El pago se realiza por un proceso externo; aquí solo se registra que ya ocurrió.</div>
    <div style="display:flex;gap:10px;margin-top:14px;">
      <button class="btn btn-outline" style="flex:1;" id="nomCancelarPagoBtn" type="button">Cancelar</button>
      <button class="btn btn-primary" style="flex:1;" id="nomConfirmarPagoBtn" type="button">Registrar pago</button>
    </div>
  `;
  overlay.classList.add('open');
  const cerrar = () => overlay.classList.remove('open');
  box.querySelector('[data-close]')?.addEventListener('click', cerrar);
  document.getElementById('nomCancelarPagoBtn')?.addEventListener('click', cerrar);

  document.getElementById('nomConfirmarPagoBtn')?.addEventListener('click', () => {
    const monto = parseFloat(document.getElementById('nomMontoPagoInput').value);
    if (Number.isNaN(monto) || monto <= 0) return;
    const resultado = registrarPagoNomina(nomEmpleadoActualId, nomPeriodoActual, { montoPagado: monto, registradoPor: ADMIN_IDENTIDAD.usuarioNombre });
    if (resultado.ok) {
      nomPeriodoEnEdicion = resultado.periodo;
      cerrar();
      mostrarToast('Pago registrado.');
      renderVistaDetalleNomina();
    }
  });

}

// ============================================================
// PDF — COMPROBANTE DE PAGO
// ============================================================

function sanitizarNombreArchivoNomina(t) {
  return String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

// Coloca dos copias idénticas (la misma imagen, sin re-renderizar) del
// comprobante dentro de una página Carta (612x792pt): una centrada en la
// mitad superior, otra centrada en la mitad inferior, escaladas de forma
// proporcional para que quepan completas — nunca se recorta la columna H,
// nunca se deja un tamaño de página personalizado. La línea divisoria es
// un trazo vectorial negro exactamente al 50% de la altura, sin texto.
function colocarComprobanteEnPDFLetterNomina(pdf, canvas) {

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const mitad = pageHeight / 2;

  const margenX = 24;
  const margenExtremos = 24;
  const separacionDivisor = 10;

  const anchoDisponible = pageWidth - margenX * 2;
  const altoDisponibleCopia = mitad - margenExtremos - separacionDivisor;

  const aspecto = canvas.height / canvas.width;
  let anchoCopia = anchoDisponible;
  let altoCopia = anchoCopia * aspecto;
  if (altoCopia > altoDisponibleCopia) {
    altoCopia = altoDisponibleCopia;
    anchoCopia = altoCopia / aspecto;
  }

  const x = (pageWidth - anchoCopia) / 2;
  const yArriba = margenExtremos + (altoDisponibleCopia - altoCopia) / 2;
  const yAbajo = mitad + separacionDivisor + (altoDisponibleCopia - altoCopia) / 2;

  const imgData = canvas.toDataURL('image/png');
  pdf.addImage(imgData, 'PNG', x, yArriba, anchoCopia, altoCopia);
  pdf.addImage(imgData, 'PNG', x, yAbajo, anchoCopia, altoCopia);

  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.75);
  pdf.line(0, mitad, pageWidth, mitad);

}

function generarComprobanteNomina() {

  const empleado = obtenerEmpleadoNominaPorId(nomEmpleadoActualId);
  if (!empleado) return;

  if (nomPendienteCambios.length) {
    abrirAutorizacionAdmin({
      titulo: 'Hay cambios sin sincronizar',
      mensaje: 'Este comprobante se generará antes de que algunos ajustes terminen de sincronizarse. Se recomienda esperar unos segundos. ¿Generar de todas formas?',
      peligrosa: true,
      onConfirmar: () => ejecutarGeneracionComprobanteNomina(empleado)
    });
    return;
  }

  guardarPeriodoNomina(nomPeriodoEnEdicion);
  ejecutarGeneracionComprobanteNomina(empleado);

}

async function ejecutarGeneracionComprobanteNomina(empleado) {

  if (typeof cargarLibreriasPdf === 'function') await cargarLibreriasPdf();
  if (typeof html2canvas === 'undefined' || typeof window.jspdf === 'undefined') {
    mostrarToast('No se pudo generar el comprobante — intenta de nuevo en un momento.');
    return;
  }

  const contenedor = document.getElementById('nomPdfTemplate');
  contenedor.innerHTML = construirHTMLComprobanteNomina(empleado, nomPeriodoEnEdicion);

  try {
    if (document.fonts?.ready) await document.fonts.ready;

    const canvas = await html2canvas(contenedor, { backgroundColor: '#ffffff', scale: 2, useCORS: true });
    const { jsPDF } = window.jspdf;

    // PDF Carta fijo (612x792pt = 8.5"x11"). Nunca un tamaño personalizado:
    // el comprobante se escala proporcionalmente para caber completo (las
    // 8 columnas A:H nunca se recortan), nunca al revés. Dos copias
    // idénticas del mismo bloque — mitad superior y mitad inferior — con
    // una única línea negra divisoria exactamente al 50% de la altura.
    const pdf = new jsPDF({ orientation: 'p', unit: 'pt', format: 'letter' });
    colocarComprobanteEnPDFLetterNomina(pdf, canvas);

    const nombreArchivo = sanitizarNombreArchivoNomina(empleado.nombre);
    const periodoArchivo = sanitizarNombreArchivoNomina(formatearRangoSemanaNomina(nomPeriodoActual));
    pdf.save(`MW_Nomina_${nombreArchivo}_${periodoArchivo}.pdf`);

    mostrarToast('Comprobante generado.');
  } catch (error) {
    mostrarToast('No se pudo generar el comprobante — intenta de nuevo en un momento.');
  } finally {
    contenedor.innerHTML = '';
  }

}

// Formato d/m/yyyy (igual al recibo de Encargado en Excel), sin ceros a la izquierda.
function formatearFechaDMYNomina(fechaISO) {
  if (!fechaISO) return '—';
  const fecha = new Date(fechaISO.length <= 10 ? `${fechaISO}T00:00:00` : fechaISO);
  if (Number.isNaN(fecha.getTime())) return '—';
  return `${fecha.getDate()}/${fecha.getMonth() + 1}/${fecha.getFullYear()}`;
}

function obtenerDireccionMWNomina() {
  if (typeof obtenerConfigSimple === 'function') {
    const direccion = obtenerConfigSimple()?.datosMW?.direccion;
    if (direccion) return direccion;
  }
  return 'Ignacio Aldama #400 Local 21, Centro Histórico, San Luis Potosí, San Luis Potosí, CP 78000';
}

// Réplica visual literal del machote real de Encargado (PRUEBA_CAMI.xlsx, hoja
// "Cam"): mismo grid de 8 columnas A:H con las mismas proporciones,
// mismo lila #DAC2EC en las franjas, mismo bloque de TOTAL combinado
// verticalmente (G:H) junto a PERCEPCIONES/DEDUCCIONES, mismos tres
// pares concepto/importe por fila. No es un rediseño — es la misma
// plantilla con los datos reales del empleado/periodo en vez de los
// datos de ejemplo del Excel. Los datos cambian; el diseño no.

// Proporciones reales de columnas del Excel (A:H), normalizadas a %.
const NOM_RECIBO_COL_WIDTHS = ['16.98%', '12.52%', '15.46%', '12.52%', '13.47%', '10.54%', '6.91%', '11.60%'];
const NOM_RECIBO_COLOR_LILA = '#DAC2EC';
const NOM_RECIBO_BORDE = '1px solid #000';

function nomReciboColgroup() {
  return `<colgroup>${NOM_RECIBO_COL_WIDTHS.map(w => `<col style="width:${w};">`).join('')}</colgroup>`;
}

// Agrupa una lista de conceptos en filas de 3 pares (concepto/importe),
// igual que la plantilla original — nunca menos de 2 filas por sección,
// aunque no haya suficientes conceptos reales (las celdas vacías
// también forman parte de la geometría de la plantilla).
function agruparConceptosEnFilasDe3Nomina(lista) {
  const filas = [];
  const totalFilas = Math.max(2, Math.ceil(lista.length / 3));
  for (let i = 0; i < totalFilas; i++) {
    filas.push([lista[i * 3] || null, lista[i * 3 + 1] || null, lista[i * 3 + 2] || null]);
  }
  return filas;
}

function construirBloqueReciboNomina(empleado, periodo) {

  const lunes = new Date(`${periodo.periodoKey}T00:00:00`);
  const domingo = new Date(lunes);
  domingo.setDate(lunes.getDate() + 6);

  const percepciones = periodo.conceptos.filter(c => c.tipo === 'percepcion');
  const deducciones = periodo.conceptos.filter(c => c.tipo === 'deduccion');
  const estadoPago = periodo.estadoPago || { estado: 'pendiente' };
  const fechaPagoTexto = estadoPago.estado === 'pagada'
    ? formatearFechaDMYNomina(estadoPago.fechaPago)
    : `${formatearFechaDMYNomina(periodo.fechaPagoProgramada)} (programada)`;
  const metodoPagoPeriodo = periodo.metodoPago || empleado.metodoPago || 'Efectivo';

  const filasPercepciones = agruparConceptosEnFilasDe3Nomina(percepciones);
  const filasDeducciones = agruparConceptosEnFilasDe3Nomina(deducciones);

  // Filas que abarca el bloque de TOTAL combinado (G:H), igual que
  // G9:G15/H9:H15 en el Excel: desde la fila de periodo hasta la última
  // fila de deducciones.
  const totalFilasCombinadas = 1 + 1 + filasPercepciones.length + 1 + filasDeducciones.length;

  const sinBorde = 'border:none;padding:1px 4px;';
  const bordeGrid = `border:${NOM_RECIBO_BORDE};padding:3px 4px;`;

  const bannerLila = (texto, colspan) => `
    <tr>
      <td colspan="${colspan}" style="${bordeGrid}background:${NOM_RECIBO_COLOR_LILA};font-weight:700;text-align:center;vertical-align:middle;font-size:10.5px;">${texto}</td>
    </tr>`;

  const filaConceptosGrid = (fila) => `
    <tr>
      ${fila.map(c => `
        <td style="${bordeGrid}font-weight:700;text-align:center;vertical-align:middle;font-size:9.5px;">${c ? escapeHTMLNomina(c.nombre) : ''}</td>
        <td style="${bordeGrid}font-weight:700;text-align:center;vertical-align:middle;font-size:9.5px;">${c ? fmtMoneyNomina(c.total) : ''}</td>
      `).join('')}
    </tr>`;

  return `
    <div style="font-family:Calibri,Arial,sans-serif;color:#000;padding:12px 14px;">

      <table style="width:100%;border-collapse:collapse;table-layout:fixed;">
        ${nomReciboColgroup()}
        <tbody>

          <tr>
            <td colspan="6" style="${sinBorde}font-size:8.5px;">${escapeHTMLNomina(obtenerDireccionMWNomina())}</td>
            <td colspan="2" rowspan="4" style="${sinBorde}text-align:right;vertical-align:middle;">
              <img src="../../assets/images/imagotipo-completo.png" alt="MW JOYERÍA" style="width:100%;max-width:62px;height:auto;object-fit:contain;">
            </td>
          </tr>

          <tr>
            <td colspan="6" style="${sinBorde}font-size:9.5px;"><strong>Colaborador(a):</strong> ${escapeHTMLNomina(empleado.nombre)}</td>
          </tr>

          <tr>
            <td style="${sinBorde}font-size:9.5px;"><strong>Inicio de labores:</strong></td>
            <td style="${sinBorde}font-size:9.5px;">${formatearFechaDMYNomina(empleado.fechaInicio)}</td>
            <td style="${sinBorde}font-size:9.5px;"><strong>ID EMPLEADO</strong></td>
            <td style="${sinBorde}font-size:9.5px;">${escapeHTMLNomina(empleado.numeroEmpleado)}</td>
            <td colspan="2" style="${sinBorde}"></td>
          </tr>
          <tr>
            <td style="${sinBorde}font-size:9.5px;"><strong>Fecha de pago</strong></td>
            <td style="${sinBorde}font-size:9.5px;">${fechaPagoTexto}</td>
            <td style="${sinBorde}font-size:9.5px;"><strong>Metodo de pago</strong></td>
            <td style="${sinBorde}font-size:9.5px;">${escapeHTMLNomina(metodoPagoPeriodo)}</td>
            <td colspan="2" style="${sinBorde}"></td>
          </tr>

          <tr>
            <td colspan="8" style="${bordeGrid}background:${NOM_RECIBO_COLOR_LILA};font-weight:700;text-align:center;vertical-align:middle;font-size:11px;">RECIBO DE PAGO</td>
          </tr>

          <tr>
            <td style="${bordeGrid}background:${NOM_RECIBO_COLOR_LILA};text-align:center;vertical-align:middle;font-size:8.5px;"><strong>FECHA INICIAL:</strong></td>
            <td style="${bordeGrid}background:${NOM_RECIBO_COLOR_LILA};text-align:center;vertical-align:middle;font-size:8.5px;">${formatearFechaDMYNomina(periodo.periodoKey)}</td>
            <td style="${bordeGrid}background:${NOM_RECIBO_COLOR_LILA};text-align:center;vertical-align:middle;font-size:8.5px;"><strong>FECHA FINAL:</strong></td>
            <td style="${bordeGrid}background:${NOM_RECIBO_COLOR_LILA};text-align:center;vertical-align:middle;font-size:8.5px;">${formatearFechaDMYNomina(domingo.toISOString().slice(0, 10))}</td>
            <td style="${bordeGrid}background:${NOM_RECIBO_COLOR_LILA};text-align:center;vertical-align:middle;font-size:8.5px;"><strong>DIAS:</strong></td>
            <td style="${bordeGrid}background:${NOM_RECIBO_COLOR_LILA};text-align:center;vertical-align:middle;font-size:8.5px;">7</td>
            <td rowspan="${totalFilasCombinadas}" style="${bordeGrid}text-align:center;vertical-align:middle;font-weight:700;font-size:9.5px;">TOTAL</td>
            <td rowspan="${totalFilasCombinadas}" style="${bordeGrid}text-align:center;vertical-align:middle;font-size:11px;">${fmtMoneyNomina(periodo.totalAPagar)}</td>
          </tr>

          ${bannerLila('PERCEPCIONES', 6)}
          ${filasPercepciones.map(filaConceptosGrid).join('')}

          ${bannerLila('DEDUCIONES', 6)}
          ${filasDeducciones.map(filaConceptosGrid).join('')}

        </tbody>
      </table>

      <div style="font-size:8px;line-height:1.3;margin-top:6px;">
        Recibi el total anotado, quedando la empresa al corriente con el pago correspondiente al periodo arriba<br>
        indicado, y estoy de acuerdo con el total recibido.
      </div>

      <div style="margin-top:46px;padding:0 40px;">
        <div style="border-top:1px solid #000;width:100%;height:0;"></div>
        <div style="text-align:center;font-size:9.5px;margin-top:3px;">Nombre y Firma</div>
      </div>

    </div>
  `;

}

function construirHTMLComprobanteNomina(empleado, periodo) {
  return `<div style="background:#fff;">${construirBloqueReciboNomina(empleado, periodo)}</div>`;
}

// ============================================================
// VISTA: DATOS
// ============================================================

function renderVistaDatosNomina() {

  document.querySelectorAll('#nomNavDatos [data-nom-datos-tab]').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-nom-datos-tab') === nomDatosTab);
    btn.onclick = () => {
      nomDatosTab = btn.getAttribute('data-nom-datos-tab');
      document.getElementById('nomDatosEmpleados').hidden = nomDatosTab !== 'empleados';
      document.getElementById('nomDatosConceptos').hidden = nomDatosTab !== 'conceptos';
      renderVistaDatosNomina();
    };
  });

  document.getElementById('nomDatosEmpleados').hidden = nomDatosTab !== 'empleados';
  document.getElementById('nomDatosConceptos').hidden = nomDatosTab !== 'conceptos';

  if (nomDatosTab === 'empleados') renderDatosEmpleados();
  else renderDatosConceptos();

}

// ---------- Empleados ----------

function renderDatosEmpleados() {

  const cont = document.getElementById('nomDatosEmpleados');
  const empleados = empleadosEnNomina();

  cont.innerHTML = `
    <div class="cfg-card">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div>
          <h3 class="cfg-card-title" style="margin-bottom:0.15rem;">Empleados</h3>
          <p class="cfg-card-sub" style="margin-bottom:0;">En Nómina salen solo las personas con cuenta activa de Staff, Encargado o Admin (Configuración → Usuarios y permisos → Cuentas). Aquí no se da de alta ni de baja a nadie: solo se capturan sus datos de pago. El nombre y el cargo salen de su cuenta. Quien ya no tiene cuenta deja de aparecer y conserva todo su historial.</p>
        </div>
      </div>
      <div class="catalog-table-wrap cfg-tabla-wrap" style="margin-top:10px;">
        <table class="catalog-table">
          <thead><tr><th>Nombre</th><th>Número</th><th>Cargo</th><th>Fecha de inicio</th><th>Salario</th><th>Hora extra</th><th>Estado</th><th>Acciones</th></tr></thead>
          <tbody>
            ${empleados.map(e => `
              <tr>
                <td>${construirAvatarEmpleadoNomina(e, 'width:30px;height:30px;font-size:0.7rem;display:inline-flex;vertical-align:middle;margin-right:6px;')}${escapeHTMLNomina(e.nombre)}</td>
                <td>${escapeHTMLNomina(e.numeroEmpleado)}</td>
                <td>${escapeHTMLNomina(CARGOS_NOMINA[e.cargo] || e.cargo)}</td>
                <td>${formatearFechaNomina(e.fechaInicio)}</td>
                <td>${htmlSueldoCortoNomina(e)}</td>
                <td>${fmtMoneyNomina(e.pagoHoraExtra)}</td>
                <td><span class="badge badge-pagada">${ESTADOS_EMPLEADO_NOMINA.activo}</span>${faltaSueldoNomina(e) ? ` <span class="badge badge-pendiente">${FALTA_CAPTURAR_SUELDO_NOMINA}</span>` : ''}</td>
                <td style="white-space:nowrap;">
                  <button type="button" class="comm-icon-btn" data-nom-editar-empleado="${e.id}" title="${faltaSueldoNomina(e) ? 'Capturar sueldo' : 'Editar'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 20h4L18 10l-4-4L4 16v4z"/><path d="M13 7l4 4"/></svg></button>
                </td>
              </tr>
            `).join('')}
            ${empleados.length ? '' : '<tr><td colspan="8" class="catalog-empty-cell">Todavía no hay empleados de nómina. Cada cuenta activa de Staff, Encargado o Admin aparece aquí.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;

  cont.querySelectorAll('[data-nom-editar-empleado]').forEach(btn => btn.addEventListener('click', () => abrirModalEmpleadoNomina(btn.getAttribute('data-nom-editar-empleado'))));

}

// ============================================================
// QUIEN YA NO TIENE CUENTA Y TIENE SEMANAS SIN PAGAR — solo aquí (Admin).
// Fuera de este aviso, los inactivos no se muestran; "Ver semanas" abre su
// historial para pagarlas o revisarlas.
// ============================================================

function renderAvisoSemanasSinPagarNomina() {
  let aviso = document.getElementById('nomAvisoSemanasSinPagar');
  if (!aviso) {
    const ancla = document.getElementById('nomRecuperarBanner');
    if (!ancla) return;
    aviso = document.createElement('div');
    aviso.id = 'nomAvisoSemanasSinPagar';
    aviso.className = 'nom-aviso-sin-cuenta';
    ancla.parentNode.insertBefore(aviso, ancla);
  }
  const lista = semanasSinPagarSinCuentaNomina();
  aviso.hidden = !lista.length;
  aviso.innerHTML = lista.map(x => `
    <div class="cfg-recuperar-banner">
      <div><strong>${escapeHTMLNomina(textoSemanasSinPagarNomina(x))}</strong></div>
      <div class="cfg-recuperar-acciones">
        <button class="btn btn-primary" type="button" data-nom-ver-semanas="${escapeHTMLNomina(x.empleado.id)}" data-nom-semana-inicial="${escapeHTMLNomina(x.semanas[0])}">Ver semanas</button>
      </div>
    </div>
  `).join('');
  aviso.querySelectorAll('[data-nom-ver-semanas]').forEach(btn => btn.addEventListener('click', () => {
    nomPeriodoActual = btn.getAttribute('data-nom-semana-inicial');
    const select = document.getElementById('nomPeriodoSelect');
    if (select && ![...select.options].some(o => o.value === nomPeriodoActual)) {
      select.insertAdjacentHTML('beforeend', `<option value="${nomPeriodoActual}">${formatearRangoSemanaNomina(nomPeriodoActual)}</option>`);
    }
    if (select) select.value = nomPeriodoActual;
    abrirDetalleEmpleadoNomina(btn.getAttribute('data-nom-ver-semanas'));
  }));
}

function abrirModalEmpleadoNomina(id) {

  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box) return;

  // Solo edición: en Nómina no se da de alta a nadie.
  const empleado = obtenerEmpleadoNominaPorId(id);
  if (!empleado) return;
  let fotoEmpleadoData = empleado?.fotoUrl || '';
  const inicialesEmpleado = obtenerInicialesNomina(empleado?.nombre || 'Empleado');
  const avatarEmpleado = fotoEmpleadoData
    ? `<img src="${escapeHTMLNomina(fotoEmpleadoData)}" alt="Foto de ${escapeHTMLNomina(empleado?.nombre || 'empleado')}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`
    : escapeHTMLNomina(inicialesEmpleado);

  box.style.maxWidth = '460px';
  box.innerHTML = `
    <button class="modal-close" data-close>&times;</button>
    <div class="auth-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 20h4L18 10l-4-4L4 16v4z"/><path d="M13 7l4 4"/></svg></div>
    <h3>${faltaSueldoNomina(empleado) ? 'Capturar sueldo' : 'Editar empleado'}</h3>
    <div class="cfg-form-grid" style="margin-top:10px;">
      <label class="cfg-span-2">Nombre completo (de su cuenta)<input type="text" id="nomEmpNombre" value="${escapeHTMLNomina(empleado.nombre || '')}" readonly disabled></label>
      <label>Número de empleado<input type="text" id="nomEmpNumero" value="${escapeHTMLNomina(empleado?.numeroEmpleado || '')}" placeholder="Ej. EMP010"></label>
      <label>Cargo (de su cuenta)<input type="text" id="nomEmpCargo" value="${escapeHTMLNomina(CARGOS_NOMINA[empleado.cargo] || empleado.cargo)}" readonly disabled></label>
      <label>Fecha de inicio<input type="date" id="nomEmpFechaInicio" value="${empleado?.fechaInicio || new Date().toISOString().slice(0, 10)}"></label>
      <label>Tipo de sueldo
        <select id="nomEmpTipoSueldo">
          <option value="semana" ${empleado?.tipoSueldo !== 'hora' ? 'selected' : ''}>Por semana</option>
          <option value="hora" ${empleado?.tipoSueldo === 'hora' ? 'selected' : ''}>Por hora</option>
        </select>
      </label>
      <label id="nomEmpSalarioCampo">Salario base semanal<input type="number" step="0.01" id="nomEmpSalario" value="${empleado?.salarioBase ?? 0}"></label>
      <label id="nomEmpTarifaCampo">Pago por hora<input type="number" step="0.01" min="0" id="nomEmpTarifaHora" value="${empleado?.tipoSueldo === 'hora' ? (empleado.tarifaHora || '') : ''}"></label>
      <label>Días laborados por semana<input type="number" step="1" min="1" max="7" id="nomEmpDiasSemana" value="${Number(empleado?.diasPorSemana) > 0 ? empleado.diasPorSemana : ''}"></label>
      <label>Horas por turno<input type="number" step="0.5" min="1" id="nomEmpHorasDia" value="${Number(empleado?.horasPorDia) > 0 ? empleado.horasPorDia : ''}"></label>
      <div class="cfg-span-2" id="nomEmpSueldoPreview" style="font-size:0.82rem;color:var(--mw-text-muted);margin-top:-6px;"></div>
      ${empleado ? `<div class="cfg-span-2" id="nomEmpAvisoTipo" style="font-size:0.82rem;color:var(--mw-text-muted);margin-top:-6px;">Tipo de sueldo: ${escapeHTMLNomina(AVISO_CAMBIO_SUELDO_NOMINA.charAt(0).toLowerCase() + AVISO_CAMBIO_SUELDO_NOMINA.slice(1))}</div>` : ''}
      <div class="cfg-span-2" style="font-size:0.82rem;color:var(--mw-text-muted);margin-top:-6px;">
        El desfase de horas de la primera semana ya no se configura aquí — se aplica desde el botón "+ Desfase de horas" al capturar la nómina.
      </div>
      <label>Método de pago
        <select id="nomEmpMetodoPago">
          <option value="Efectivo" ${(empleado?.metodoPago || 'Efectivo') === 'Efectivo' ? 'selected' : ''}>Efectivo</option>
          <option value="Transferencia" ${empleado?.metodoPago === 'Transferencia' ? 'selected' : ''}>Transferencia</option>
          <option value="Cheque" ${empleado?.metodoPago === 'Cheque' ? 'selected' : ''}>Cheque</option>
        </select>
      </label>
      <label class="cfg-span-2">Foto del empleado<input type="file" id="nomEmpFoto" accept="image/*"></label>
      <div class="cfg-span-2" style="display:flex;align-items:center;gap:10px;">
        <div id="nomEmpFotoPreview" class="profile-avatar" style="width:56px;height:56px;font-size:1.1rem;overflow:hidden;flex-shrink:0;">${avatarEmpleado}</div>
        <span class="cfg-card-sub" style="margin:0;">Selecciona una imagen para actualizar la foto.</span>
      </div>
    </div>
    <div id="nomEmpError" class="auth-error" style="display:none;"></div>
    <div style="display:flex;gap:10px;margin-top:14px;">
      <button class="btn btn-outline" style="flex:1;" id="nomEmpCancelarBtn" type="button">Cancelar</button>
      <button class="btn btn-primary" style="flex:1;" id="nomEmpGuardarBtn" type="button">Guardar cambios</button>
    </div>
  `;

  overlay.classList.add('open');
  const cerrar = () => overlay.classList.remove('open');
  box.querySelector('[data-close]')?.addEventListener('click', cerrar);
  document.getElementById('nomEmpCancelarBtn')?.addEventListener('click', cerrar);

  // Días y horas vacíos se quedan en 0 (ya no se suponen 6 y 8): el
  // modelo no deja guardar y lo dice.
  const leerSueldoFormNomina = () => ({
    tipoSueldo: document.getElementById('nomEmpTipoSueldo').value,
    tarifaHora: parseFloat(document.getElementById('nomEmpTarifaHora').value) || 0,
    salarioBase: parseFloat(document.getElementById('nomEmpSalario').value) || 0,
    diasPorSemana: parseFloat(document.getElementById('nomEmpDiasSemana').value) || 0,
    horasPorDia: parseFloat(document.getElementById('nomEmpHorasDia').value) || 0
  });
  const actualizarPreviewHorarioNomina = () => {
    const d = leerSueldoFormNomina();
    const porHora = d.tipoSueldo === 'hora';
    document.getElementById('nomEmpSalarioCampo').style.display = porHora ? 'none' : '';
    document.getElementById('nomEmpTarifaCampo').style.display = porHora ? '' : 'none';
    const preview = document.getElementById('nomEmpSueldoPreview');
    if (!(d.diasPorSemana > 0 && d.horasPorDia > 0)) {
      preview.textContent = FALTA_HORARIO_NOMINA;
    } else {
      preview.innerHTML = `${porHora ? `Semana normal estimada: <strong>${fmtMoneyNomina(calcularSemanaEstimadaNomina(d))}</strong> · ` : ''}Salario diario: <strong>${fmtMoneyNomina(calcularSalarioDiarioEmpleado(d))}</strong> · Tarifa hora extra (doble): <strong>${fmtMoneyNomina(calcularTarifaHoraExtraEmpleado(d))}</strong>`;
    }
    const aviso = document.getElementById('nomEmpAvisoTipo');
    if (aviso && empleado) {
      const cambio = (empleado.tipoSueldo === 'hora' ? 'hora' : 'semana') !== d.tipoSueldo;
      aviso.textContent = cambio ? AVISO_CAMBIO_SUELDO_NOMINA : `Tipo de sueldo: ${AVISO_CAMBIO_SUELDO_NOMINA.charAt(0).toLowerCase()}${AVISO_CAMBIO_SUELDO_NOMINA.slice(1)}`;
      aviso.style.color = cambio ? 'var(--mw-purple-dark)' : 'var(--mw-text-muted)';
      aviso.style.fontWeight = cambio ? '600' : '400';
    }
  };
  ['nomEmpTipoSueldo', 'nomEmpSalario', 'nomEmpTarifaHora', 'nomEmpDiasSemana', 'nomEmpHorasDia', 'nomEmpFechaInicio'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', actualizarPreviewHorarioNomina);
    document.getElementById(id)?.addEventListener('change', actualizarPreviewHorarioNomina);
  });
  actualizarPreviewHorarioNomina();

  document.getElementById('nomEmpFoto')?.addEventListener('change', (e) => {
    const archivo = e.target.files?.[0];
    if (!archivo) return;

    const error = document.getElementById('nomEmpError');
    if (!archivo.type.startsWith('image/')) {
      e.target.value = '';
      error.style.display = 'block';
      error.textContent = 'Selecciona un archivo de imagen válido.';
      return;
    }
    if (archivo.size > 2 * 1024 * 1024) {
      e.target.value = '';
      error.style.display = 'block';
      error.textContent = 'La imagen no puede superar 2 MB.';
      return;
    }

    const lector = new FileReader();
    lector.onload = () => {
      fotoEmpleadoData = lector.result;
      document.getElementById('nomEmpFotoPreview').innerHTML = `<img src="${fotoEmpleadoData}" alt="Vista previa de la foto" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`;
      error.style.display = 'none';
    };
    lector.readAsDataURL(archivo);
  });

  document.getElementById('nomEmpGuardarBtn')?.addEventListener('click', () => {

    // El nombre y el cargo no van: salen de su cuenta.
    const datos = {
      numeroEmpleado: document.getElementById('nomEmpNumero').value.trim(),
      fechaInicio: document.getElementById('nomEmpFechaInicio').value,
      ...leerSueldoFormNomina(),
      metodoPago: document.getElementById('nomEmpMetodoPago').value,
      fotoUrl: fotoEmpleadoData
    };

    const error = document.getElementById('nomEmpError');
    const resultado = editarEmpleadoNomina(empleado.id, datos);

    if (!resultado.ok) {
      error.style.display = 'block';
      error.textContent = resultado.error;
      return;
    }

    if (typeof registrarAuditoriaAdmin === 'function') {
      registrarAuditoriaAdmin({
        modulo: 'nomina',
        accion: 'editar_empleado',
        descripcion: `Empleado editado: ${empleado.nombre} (${datos.numeroEmpleado})`
      });
    }


    // Cambio de tipo de sueldo: a la auditoría con el valor anterior y el
    // nuevo. Las semanas ya guardadas o pagadas no se recalculan.
    if (resultado.cambioTipoSueldo && typeof registrarAuditoriaAdmin === 'function') {
      registrarAuditoriaAdmin({ modulo: 'nomina', accion: 'cambiar_tipo_sueldo', descripcion: resultado.cambioTipoSueldo });
    }

    cerrar();
    renderDatosEmpleados();
    mostrarToast('Empleado actualizado.');

  });

}

// ---------- Conceptos ----------

function renderDatosConceptos() {

  const cont = document.getElementById('nomDatosConceptos');
  const conceptos = obtenerConceptosNomina();

  cont.innerHTML = `
    <div class="cfg-card">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div>
          <h3 class="cfg-card-title" style="margin-bottom:0.15rem;">Conceptos de nómina</h3>
          <p class="cfg-card-sub" style="margin-bottom:0;">Los conceptos ya usados en periodos anteriores nunca se borran — solo se desactivan.</p>
        </div>
        <button class="btn btn-primary" id="nomAgregarConceptoDatoBtn" style="width:auto;" type="button">＋ Agregar concepto</button>
      </div>
      <div class="catalog-table-wrap cfg-tabla-wrap" style="margin-top:10px;">
        <table class="catalog-table">
          <thead><tr><th>Concepto</th><th>Tipo</th><th>Activo</th><th>Acciones</th></tr></thead>
          <tbody>
            ${conceptos.map(c => `
              <tr>
                <td>${escapeHTMLNomina(c.nombre)}${c.fijo ? ' <span class="catalog-product-id">(fijo)</span>' : ''}</td>
                <td><span class="badge ${c.tipo === 'percepcion' ? 'badge-pagada' : 'badge-pendiente'}">${c.tipo === 'percepcion' ? 'Percepción' : 'Deducción'}</span></td>
                <td>${c.activo ? '<span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 12l5 5L20 6"/></svg></span>' : '—'}</td>
                <td style="white-space:nowrap;">
                  <button type="button" class="comm-icon-btn" data-nom-editar-concepto="${c.id}" title="Editar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 20h4L18 10l-4-4L4 16v4z"/><path d="M13 7l4 4"/></svg></button>
                  ${!c.fijo ? (c.activo
                    ? `<button type="button" class="comm-icon-btn" data-nom-desactivar-concepto="${c.id}" title="Desactivar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 3v8"/><path d="M6.3 6.3a8 8 0 108 0"/></svg></button>`
                    : `<button type="button" class="comm-icon-btn" data-nom-activar-concepto="${c.id}" title="Activar">↺</button>`) : ''}
                  ${!c.fijo ? `<button type="button" class="comm-icon-btn" data-nom-eliminar-concepto="${c.id}" title="Eliminar concepto"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M5 6h14"/><path d="M9 6V4h6v2"/><path d="M7 6l1 14h8l1-14"/></svg></button>` : ''}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('nomAgregarConceptoDatoBtn').addEventListener('click', () => abrirModalConceptoNomina(null));
  cont.querySelectorAll('[data-nom-editar-concepto]').forEach(btn => btn.addEventListener('click', () => abrirModalConceptoNomina(btn.getAttribute('data-nom-editar-concepto'))));
  cont.querySelectorAll('[data-nom-desactivar-concepto]').forEach(btn => btn.addEventListener('click', () => {
    desactivarConceptoNomina(btn.getAttribute('data-nom-desactivar-concepto'));
    mostrarToast('Concepto desactivado.');
    renderDatosConceptos();
  }));
  cont.querySelectorAll('[data-nom-activar-concepto]').forEach(btn => btn.addEventListener('click', () => {
    activarConceptoNomina(btn.getAttribute('data-nom-activar-concepto'));
    mostrarToast('Concepto activado.');
    renderDatosConceptos();
  }));
  cont.querySelectorAll('[data-nom-eliminar-concepto]').forEach(btn => btn.addEventListener('click', () => confirmarEliminarConceptoNomina(btn.getAttribute('data-nom-eliminar-concepto'), renderDatosConceptos)));

}

// Un solo botón "Eliminar concepto" — el modelo decide solo si borra
// físicamente (nunca se usó) o solo desactiva (ya se usó en un recibo
// histórico, que nunca debe cambiar). Ver eliminarConceptoNomina.
function confirmarEliminarConceptoNomina(id, alTerminar) {

  const concepto = obtenerConceptoNominaPorId(id);
  if (!concepto) return;

  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box) return;

  box.style.maxWidth = '400px';
  box.innerHTML = `
    <button class="modal-close" data-close>&times;</button>
    <div class="auth-icon danger">!</div>
    <h3>¿Eliminar concepto?</h3>
    <p class="modal-sub">Vas a eliminar "${escapeHTMLNomina(concepto.nombre)}". Si ya se usó en alguna nómina anterior, en vez de borrarse se marcará como inactivo — los recibos históricos que lo usaron no cambian.</p>
    <div style="display:flex;gap:10px;margin-top:14px;">
      <button class="btn btn-outline" style="flex:1;" id="nomEliminarConceptoCancelarBtn" type="button">Cancelar</button>
      <button class="btn btn-danger" style="flex:1;" id="nomEliminarConceptoConfirmarBtn" type="button">Eliminar</button>
    </div>
  `;

  overlay.classList.add('open');
  const cerrar = () => overlay.classList.remove('open');
  box.querySelector('[data-close]')?.addEventListener('click', cerrar);
  document.getElementById('nomEliminarConceptoCancelarBtn').addEventListener('click', cerrar);

  document.getElementById('nomEliminarConceptoConfirmarBtn').addEventListener('click', () => {
    const resultado = eliminarConceptoNomina(id);
    cerrar();
    if (!resultado.ok) { mostrarToast(resultado.error); return; }
    mostrarToast(resultado.accion === 'eliminado' ? 'Concepto eliminado.' : 'Este concepto ya se había usado antes — se desactivó en vez de eliminarse.');
    if (typeof alTerminar === 'function') alTerminar();
  });

}

function abrirModalConceptoNomina(id) {

  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box) return;

  const concepto = id ? obtenerConceptoNominaPorId(id) : null;

  box.style.maxWidth = '400px';
  box.innerHTML = `
    <button class="modal-close" data-close>&times;</button>
    <div class="auth-icon">${concepto ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 20h4L18 10l-4-4L4 16v4z"/><path d="M13 7l4 4"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 5v14M5 12h14"/></svg>'}</div>
    <h3>${concepto ? 'Editar concepto' : 'Agregar concepto'}</h3>
    <div class="cfg-form-grid" style="margin-top:10px;">
      <label class="cfg-span-2">Nombre<input type="text" id="nomConceptoNombre" value="${escapeHTMLNomina(concepto?.nombre || '')}"></label>
      <label class="cfg-span-2">Tipo
        <select id="nomConceptoTipo" ${concepto?.fijo ? 'disabled' : ''}>
          <option value="percepcion" ${concepto?.tipo === 'percepcion' ? 'selected' : ''}>Percepción</option>
          <option value="deduccion" ${concepto?.tipo === 'deduccion' ? 'selected' : ''}>Deducción</option>
        </select>
      </label>
    </div>
    <div id="nomConceptoError" class="auth-error" style="display:none;"></div>
    <div style="display:flex;gap:10px;margin-top:14px;">
      <button class="btn btn-outline" style="flex:1;" id="nomConceptoCancelarBtn" type="button">Cancelar</button>
      <button class="btn btn-primary" style="flex:1;" id="nomConceptoGuardarBtn" type="button">${concepto ? 'Guardar' : 'Agregar'}</button>
    </div>
  `;

  overlay.classList.add('open');
  const cerrar = () => overlay.classList.remove('open');
  box.querySelector('[data-close]')?.addEventListener('click', cerrar);
  document.getElementById('nomConceptoCancelarBtn')?.addEventListener('click', cerrar);

  document.getElementById('nomConceptoGuardarBtn')?.addEventListener('click', () => {
    const nombre = document.getElementById('nomConceptoNombre').value.trim();
    const tipo = document.getElementById('nomConceptoTipo').value;
    const error = document.getElementById('nomConceptoError');

    const resultado = concepto ? editarConceptoNomina(concepto.id, { nombre, tipo }) : crearConceptoNomina({ nombre, tipo });
    if (!resultado.ok) {
      error.style.display = 'block';
      error.textContent = resultado.error;
      return;
    }

    cerrar();
    mostrarToast(concepto ? 'Concepto actualizado.' : 'Concepto agregado.');
    renderDatosConceptos();
  });

}

// Lo que cambie BRILLO MW u otro dispositivo llega solo (ver
// nomina-firestore-sync.js). El detalle de un empleado solo se vuelve a
// pintar si no hay cambios a medio capturar ni una ventana abierta, para
// no borrar lo que se está escribiendo.
window.addEventListener('mw:nomina-actualizada', () => {
  if (nomVista === 'detalle') {
    const ventanaAbierta = document.getElementById('modalOverlay')?.classList.contains('open');
    const escribiendo = document.activeElement && document.getElementById('nomVistaDetalle')?.contains(document.activeElement)
      && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName);
    if (!nomPendienteCambios.length && !ventanaAbierta && !escribiendo) renderVistaDetalleNomina();
    renderAvisoSemanasSinPagarNomina();
    return;
  }
  renderAvisoSemanasSinPagarNomina();
  renderVistaActualNomina();
});
