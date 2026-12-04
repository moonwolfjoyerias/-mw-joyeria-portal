// MW JOYERÍA — Admin: Nómina (motor de datos)
//
// La nómina aplica SOLO a empleados con sueldo: Staff, Encargado y
// Administrativo. Emprendedoras/Líderes NO forman parte de Nómina —
// su compensación es Comisiones + Plan MW (no se toca nada de eso
// aquí, ver js/comisiones-modelo.js y js/plan-mw-admin.js).
//
// ⚠️ Nota de arquitectura: este roster de "empleados de nómina" es
// DISTINTO del registro de cuentas de login (js/cuentas-internas-modelo.js)
// aunque representan a las mismas 9 personas (Staff01-07, Encargado, Admin) —
// no se inventaron personas nuevas. Se mantienen separados a propósito
// porque Nómina necesita su propio número de empleado, salario, fecha
// de inicio y un flujo de alta/baja CON APROBACIÓN que no existe (ni
// debe existir) para las cuentas de login — esas se crean/eliminan de
// inmediato desde Configuración → Usuarios y permisos → Cuentas. Si
// más adelante se conecta un backend real, lo natural es que ambos
// registros referencien el mismo documento de persona; por ahora, en
// localStorage, mantenerlos separados evita que borrar una cuenta de
// login borre por accidente el historial de nómina de alguien, o
// viceversa.
//
// Reutiliza (no inventa reglas nuevas):
// - js/admin-comun.js — abrirAutorizacionAdmin / registrarAuditoriaAdmin.
// - Mismo patrón de ajustes+historial append-only que ya usa
//   js/comisiones-modelo.js (valorCalculado/valorAnterior/valorNuevo/
//   motivo/usuarioAdminId/fecha) — misma idea, aplicada a nómina.
// - Mismo patrón de borrador/autoguardado que ya usan
//   js/comisiones-modelo.js y js/configuracion-modelo.js.
//
// Fase 2 (Firebase): ya sincroniza con Firestore vía
// js/nomina-firestore-sync.js — ver ese archivo para la caché/carga
// asíncrona y para qué pieza (el borrador) sigue siendo puramente
// local a propósito. Necesario porque Encargado/Admin usan cada quien
// su propio dispositivo durante la beta.

const NOMINA_EMPLEADOS_KEY = 'mw-nomina-empleados-v1';
const NOMINA_CONCEPTOS_KEY = 'mw-nomina-conceptos-v1';
const NOMINA_PERIODOS_KEY = 'mw-nomina-periodos-v1';
const NOMINA_HISTORIAL_KEY = 'mw-nomina-historial-ajustes-v1';
const NOMINA_SOLICITUDES_KEY = 'mw-nomina-solicitudes-v1';
const NOMINA_BORRADOR_KEY = 'mw-nomina-borrador-v1';

const CARGOS_NOMINA = { staff: 'Staff', encargado: 'Encargado', admin: 'Administrativo' };
const ESTADOS_EMPLEADO_NOMINA = { activo: 'Activo', inactivo: 'Inactivo' };

// Flujo de revisión Encargado ↔ Administración de cada nómina semanal.
// Encargado prepara y envía a validación; Administración valida o pide
// corrección; el pago solo se registra una vez validada. Nunca se
// salta un paso ni se sobrescribe el historial (ver
// registrarCambioEstadoNomina más abajo).
const ESTADOS_NOMINA_PERIODO = {
  pendiente: 'Pendiente',
  necesita_validacion_admin: 'Necesita validación de Administración',
  validado_admin: 'Validado por Administración',
  correccion_solicitada: 'Corrección solicitada por Administración',
  pagado: 'Pagado'
};
const NOMINA_HISTORIAL_ESTADOS_KEY = 'mw-nomina-historial-estados-v1';

// ============================================================
// EMPLEADOS DE NÓMINA
// ============================================================

// Antes aquí se sembraban 9 personas de prueba (Ana López, Mariana
// Torres, … Claudia) que nunca fueron empleados reales. Igual que con
// las cuentas de ejemplo (SEC-03, ver construirCuentasInternasEjemplo),
// un proyecto nuevo arranca sin empleados: el registro de Nómina sale de
// las cuentas que Admin da de alta (ver "EMPLEADOS ↔ CUENTAS" abajo).
function construirEmpleadosNominaEjemplo() {
  return [];
}

// Las personas de prueba que ya quedaron sembradas en proyectos
// existentes (id → nombre original), para poder reconocerlas y
// quitarlas. Si alguien ya renombró una para usarla con una persona
// real, deja de contar como de prueba.
const EMPLEADOS_NOMINA_DE_PRUEBA = {
  'emp-staff01': 'Ana López', 'emp-staff02': 'Mariana Torres', 'emp-staff03': 'Carlos Reyes',
  'emp-staff04': 'Fernanda Ibarra', 'emp-staff05': 'Jorge Salinas', 'emp-staff06': 'Paulina Gómez',
  'emp-staff07': 'Luis Medina', 'emp-encargado01': 'Valentina Cruz', 'emp-admin01': 'Claudia'
};

function esEmpleadoNominaDePrueba(empleado) {
  return !!empleado && EMPLEADOS_NOMINA_DE_PRUEBA[empleado.id] === empleado.nombre;
}

// ============================================================
// SALARIO DIARIO Y HORA EXTRA — cálculo automático
// ============================================================
//
// Encargado ya no captura "pago por hora extra" a mano: se calcula solo a
// partir del salario SEMANAL (salarioBase) y el horario del empleado
// (diasPorSemana/horasPorDia), igual que marca el Art. 68 de la Ley
// Federal del Trabajo — el tiempo extra se paga al DOBLE de la
// tarifa ordinaria por hora. pagoHoraExtra se sigue guardando en el
// empleado (se recalcula en crearEmpleadoNomina/editarEmpleadoNomina)
// solo para no romper nada que ya lo lea (ej. el comprobante en PDF).
//
// Sueldo POR SEMANA (el de siempre; también cuando el empleado no trae
// tipoSueldo) o POR HORA (tipoSueldo 'hora' + tarifaHora). Por hora:
// hora normal = tarifaHora, hora extra = 2 × tarifaHora, salario
// diario = tarifaHora × horasPorDia, y salarioBase se guarda como
// tarifaHora × diasPorSemana × horasPorDia (la semana normal estimada).
// Mismas reglas que BRILLO (src/nomina/modelo.ts).
function esSueldoPorHoraNomina(empleado) {
  return empleado?.tipoSueldo === 'hora';
}

function calcularSalarioDiarioEmpleado(empleado) {
  if (esSueldoPorHoraNomina(empleado)) return (Number(empleado.tarifaHora) || 0) * (Number(empleado.horasPorDia) || 8);
  const dias = Number(empleado?.diasPorSemana) || 6;
  return (Number(empleado?.salarioBase) || 0) / dias;
}

function calcularTarifaHoraNormalEmpleado(empleado) {
  if (esSueldoPorHoraNomina(empleado)) return Number(empleado.tarifaHora) || 0;
  const horas = Number(empleado?.horasPorDia) || 8;
  return calcularSalarioDiarioEmpleado(empleado) / horas;
}

function calcularTarifaHoraExtraEmpleado(empleado) {
  return 2 * calcularTarifaHoraNormalEmpleado(empleado);
}

// ============================================================
// TIPO DE SUELDO, PRIMA DOMINICAL (mismas reglas que BRILLO)
// ============================================================

const PRIMA_DOMINICAL = 0.25; // 25 % del salario diario por domingo trabajado
const CONCEPTO_PRIMA_DOMINICAL = { id: 'prima_dominical', nombre: 'Prima dominical', tipo: 'percepcion', activo: true, fijo: true };
const NOMBRE_SUELDO_POR_HORA_NOMINA = 'Sueldo base (por hora)';
const TIPOS_SUELDO_NOMINA = { semana: 'Por semana', hora: 'Por hora' };
const FALTA_HORARIO_NOMINA = 'Captura días por semana y horas por turno.';
const AVISO_CAMBIO_SUELDO_NOMINA = 'El cambio aplica desde la próxima semana que se capture.';

function redondearCentavosNomina(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function formatearDineroModeloNomina(n) {
  return `$${(Number(n) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Sueldo de una semana normal: el semanal, o pago por hora × días × horas.
function calcularSemanaEstimadaNomina(empleado) {
  if (!esSueldoPorHoraNomina(empleado)) return Number(empleado?.salarioBase) || 0;
  return redondearCentavosNomina((Number(empleado.tarifaHora) || 0) * (Number(empleado.diasPorSemana) || 0) * (Number(empleado.horasPorDia) || 0));
}

// Cómo se muestra el sueldo en la ficha, la tabla y las solicitudes:
// "Salario base semanal", o "Pago por hora" + "Semana estimada".
function textoSueldoNomina(empleado) {
  return esSueldoPorHoraNomina(empleado)
    ? { etiqueta: 'Pago por hora', valor: Number(empleado.tarifaHora) || 0, unidad: '/hora', semanaEstimada: calcularSemanaEstimadaNomina(empleado) }
    : { etiqueta: 'Salario base semanal', valor: Number(empleado?.salarioBase) || 0, unidad: '/semana', semanaEstimada: null };
}

// Días y horas son obligatorios (ya no se suponen 6 y 8); por hora,
// también el pago por hora.
function validarSueldoNomina(datos) {
  if (!(Number(datos.diasPorSemana) > 0) || !(Number(datos.horasPorDia) > 0)) return FALTA_HORARIO_NOMINA;
  if (esSueldoPorHoraNomina(datos) && !(Number(datos.tarifaHora) > 0)) return 'Captura el pago por hora.';
  return null;
}

// Los campos de sueldo tal como se guardan.
function camposSueldoNomina(datos) {
  const diasPorSemana = Number(datos.diasPorSemana) || 0;
  const horasPorDia = Number(datos.horasPorDia) || 0;
  if (esSueldoPorHoraNomina(datos)) {
    const tarifaHora = Number(datos.tarifaHora) || 0;
    return { tipoSueldo: 'hora', tarifaHora, salarioBase: redondearCentavosNomina(tarifaHora * diasPorSemana * horasPorDia), diasPorSemana, horasPorDia };
  }
  return { tipoSueldo: 'semana', salarioBase: Number(datos.salarioBase) || 0, diasPorSemana, horasPorDia };
}

function describirSueldoNomina(empleado) {
  return esSueldoPorHoraNomina(empleado)
    ? `Por hora (${formatearDineroModeloNomina(empleado.tarifaHora)}/hora)`
    : `Por semana (${formatearDineroModeloNomina(empleado.salarioBase)}/semana)`;
}

// Texto para el historial cuando cambia el tipo de sueldo (null si no cambió).
function describirCambioTipoSueldoNomina(nombre, antes, despues) {
  if ((antes?.tipoSueldo === 'hora' ? 'hora' : 'semana') === (despues?.tipoSueldo === 'hora' ? 'hora' : 'semana')) return null;
  return `Tipo de sueldo de ${nombre}: ${describirSueldoNomina(antes)} → ${describirSueldoNomina(despues)}. ${AVISO_CAMBIO_SUELDO_NOMINA}`;
}

// Fila de sueldo base de quien cobra por hora: solo se cambia la
// cantidad (horas); el importe viene de su ficha.
function esFilaSueldoPorHoraNomina(fila) {
  return fila?.conceptoId === 'sueldo_base' && (fila.porHora === true || fila.nombre === NOMBRE_SUELDO_POR_HORA_NOMINA);
}

// Total de una fila: cantidad × importe (la prima dominical, redondeada a centavos).
function calcularTotalFilaNomina(fila) {
  const total = (Number(fila.cantidad) || 0) * (Number(fila.importe) || 0);
  return fila.conceptoId === CONCEPTO_PRIMA_DOMINICAL.id ? redondearCentavosNomina(total) : total;
}

// Fila de sueldo base de una semana nueva. Por hora: cantidad = días ×
// horas, importe = pago por hora.
function construirFilaSueldoBaseNomina(empleado, filaId) {
  if (esSueldoPorHoraNomina(empleado)) {
    const horas = (Number(empleado.diasPorSemana) || 0) * (Number(empleado.horasPorDia) || 0);
    const tarifa = Number(empleado.tarifaHora) || 0;
    return { filaId, conceptoId: 'sueldo_base', nombre: NOMBRE_SUELDO_POR_HORA_NOMINA, tipo: 'percepcion', cantidad: horas, importe: tarifa, total: horas * tarifa, porHora: true };
  }
  const salarioBase = Number(empleado.salarioBase) || 0;
  return { filaId, conceptoId: 'sueldo_base', nombre: 'Sueldo base', tipo: 'percepcion', cantidad: 1, importe: salarioBase, total: salarioBase };
}

function tienePrimaDominicalNomina(conceptos) {
  return (conceptos || []).some(f => f.conceptoId === CONCEPTO_PRIMA_DOMINICAL.id);
}

// "N domingo(s) × 25 % de $diario = $total".
function resumenPrimaDominicalNomina(empleado, domingos) {
  const diario = calcularSalarioDiarioEmpleado(empleado);
  return { domingos, diario, importe: PRIMA_DOMINICAL * diario, total: redondearCentavosNomina(domingos * PRIMA_DOMINICAL * diario) };
}

// "+ Prima dominical": una sola fila por semana; los domingos son un
// entero de 1 o más. Regresa la fila nueva (no la agrega).
function construirFilaPrimaDominicalNomina(conceptos, empleado, domingos, filaId = `fila-${Date.now()}`) {
  if (tienePrimaDominicalNomina(conceptos)) return { ok: false, error: 'Ya tiene prima dominical; cambia la cantidad en esa fila.' };
  if (!Number.isInteger(domingos) || domingos < 1) return { ok: false, error: 'Captura cuántos domingos trabajó (1 o más).' };
  const fila = {
    filaId,
    conceptoId: CONCEPTO_PRIMA_DOMINICAL.id,
    nombre: CONCEPTO_PRIMA_DOMINICAL.nombre,
    tipo: 'percepcion',
    cantidad: domingos,
    importe: PRIMA_DOMINICAL * calcularSalarioDiarioEmpleado(empleado)
  };
  fila.total = calcularTotalFilaNomina(fila);
  return { ok: true, fila };
}

// Conceptos fijos que faltan en el catálogo guardado (hoy solo la prima
// dominical).
function conceptosFaltantesNomina(conceptos) {
  return (conceptos || []).some(c => c.id === CONCEPTO_PRIMA_DOMINICAL.id) ? [] : [{ ...CONCEPTO_PRIMA_DOMINICAL }];
}

// Al abrir Nómina (Admin / Encargado con permiso): si el catálogo no
// tiene la prima dominical, se agrega UNA vez, sin tocar los demás
// conceptos. Si BRILLO ya la agregó, no se vuelve a escribir.
function asegurarConceptosFijosNomina() {
  const conceptos = obtenerConceptosNomina();
  const faltan = conceptosFaltantesNomina(conceptos);
  if (!faltan.length) return false;
  conceptos.push(...faltan);
  guardarConceptosNomina(conceptos);
  return true;
}

// ============================================================
// DESFASE DE INICIO
// ============================================================
//
// Cuando alguien entra a media semana, esto cuenta cuántos días
// "sueltos" le tocan antes de su primera semana completa. La semana
// de referencia para este cálculo es SIEMPRE miércoles→martes, fija
// para todos — distinta de la semana de pago lunes→domingo que ya
// usa el resto de Nómina (ver periodoKeyDeLunes más abajo). Si entra
// exactamente un miércoles, regresa 7 (semana completa, sin desfase).
function calcularDiasDesfaseInicio(fechaInicioISO) {
  if (!fechaInicioISO) return 7;
  const fecha = new Date(`${fechaInicioISO}T00:00:00`);
  if (Number.isNaN(fecha.getTime())) return 7;
  const diaSemana = fecha.getDay(); // 0=domingo … 3=miércoles … 6=sábado
  const offsetDesdeMiercoles = (diaSemana - 3 + 7) % 7;
  return 7 - offsetDesdeMiercoles;
}

// El desfase de inicio ya NO es una preferencia fija del empleado —
// es una acción de una sola vez que Encargado/Admin dispara directamente al
// capturar la nómina (ver abrirModalDesfaseHoras en encargado-nomina.js /
// admin-nomina.js). Se aplica una única vez por empleado
// (empleado.desfaseInicioEstado queda en null hasta que se usa) y, en
// cuanto se paga la semana que le corresponde, queda bloqueada para
// siempre — así nunca se puede volver a aplicar ni se recalcula sola
// en cada carga (lo que antes producía un doble pago cuando el
// desfase caía en la semana siguiente: esos días se contaban una vez
// en el ajuste y otra vez dentro del sueldo completo de esa semana).

// true si este empleado todavía puede usar "Desfase de horas → De
// inicio": nunca se ha aplicado, y su fecha de inicio sí generó días
// sueltos (no entró justo un miércoles).
function puedeAplicarDesfaseInicioNomina(empleado) {
  if (!empleado || empleado.desfaseInicioEstado) return false;
  if (esSueldoPorHoraNomina(empleado)) return false; // se paga por hora
  return calcularDiasDesfaseInicio(empleado.fechaInicio) < 7;
}

// Por qué no se puede usar "De inicio" (null si sí se puede).
function razonSinDesfaseInicioNomina(empleado) {
  if (puedeAplicarDesfaseInicioNomina(empleado)) return null;
  const d = empleado?.desfaseInicioEstado;
  if (d) return d.pagado ? 'Ya se pagó su desfase de inicio; no se puede volver a aplicar.' : `Ya está aplicado (semana ${formatearRangoSemanaNomina(d.periodoAplicado)}), pendiente de pago.`;
  if (esSueldoPorHoraNomina(empleado)) return 'No disponible: se paga por hora.';
  return 'Este empleado no tiene desfase de inicio: su fecha de inicio coincide con el arranque de la semana de referencia (miércoles).';
}

// La ventana "Desfase de horas" abre en "De inicio" solo si se puede usar.
function tipoInicialDesfaseNomina(empleado) {
  return puedeAplicarDesfaseInicioNomina(empleado) ? 'inicio' : 'normal';
}

function opcionDesfaseInicioNomina(empleado) {
  return `De inicio (primera semana incompleta)${puedeAplicarDesfaseInicioNomina(empleado) ? '' : ' — no disponible'}`;
}

// Aplica el ajuste UNA sola vez, directo sobre la fila de sueldo base
// del periodo que corresponda (nunca como concepto aparte). modo:
// 'pagar_parcial' (se paga solo lo que trabajó esa primera semana) |
// 'acumular_siguiente' (esa primera semana no se paga sola; la
// siguiente semana de pago recibe el sueldo completo + esos días).
function aplicarDesfaseInicioNomina(empleadoId, modo) {

  if (modo !== 'pagar_parcial' && modo !== 'acumular_siguiente') {
    return { ok: false, error: 'Elige cómo se paga el desfase de inicio.' };
  }

  const empleado = obtenerEmpleadoNominaPorId(empleadoId);
  if (!empleado) return { ok: false, error: 'El empleado no existe.' };
  if (!puedeAplicarDesfaseInicioNomina(empleado)) {
    return { ok: false, error: 'Este empleado ya no tiene un desfase de inicio disponible.' };
  }

  const diasDesfase = calcularDiasDesfaseInicio(empleado.fechaInicio);
  const salarioNormal = Number(empleado.salarioBase) || 0;
  const salarioDiario = calcularSalarioDiarioEmpleado(empleado);
  const lunesInicio = obtenerLunesDeSemana(new Date(`${empleado.fechaInicio}T00:00:00`));
  const periodoInicio = periodoKeyDeLunes(lunesInicio);

  const periodos = obtenerPeriodosNomina();

  function periodoEnMemoria(periodoKey) {
    const clave = construirClavePeriodo(empleadoId, periodoKey);
    if (!periodos[clave]) periodos[clave] = obtenerPeriodoNomina(empleadoId, periodoKey);
    return periodos[clave];
  }

  function fijarSueldoBase(periodo, nuevoTotal) {
    const fila = periodo.conceptos.find(c => c.conceptoId === 'sueldo_base');
    if (fila) { fila.importe = nuevoTotal; fila.total = nuevoTotal; }
    Object.assign(periodo, calcularTotalesPeriodo(periodo.conceptos));
  }

  let periodoQuePaga;

  if (modo === 'pagar_parcial') {
    fijarSueldoBase(periodoEnMemoria(periodoInicio), salarioDiario * diasDesfase);
    periodoQuePaga = periodoInicio;
  } else {
    fijarSueldoBase(periodoEnMemoria(periodoInicio), 0);
    const lunesSiguiente = new Date(lunesInicio);
    lunesSiguiente.setDate(lunesInicio.getDate() + 7);
    const periodoSiguienteKey = periodoKeyDeLunes(lunesSiguiente);
    fijarSueldoBase(periodoEnMemoria(periodoSiguienteKey), salarioNormal + salarioDiario * diasDesfase);
    periodoQuePaga = periodoSiguienteKey;
  }

  guardarPeriodosNomina(periodos);

  const empleados = obtenerEmpleadosNomina();
  const empleadoActual = empleados.find(e => e.id === empleadoId);
  empleadoActual.desfaseInicioEstado = { modo, dias: diasDesfase, periodoAplicado: periodoInicio, periodoQuePaga, pagado: false };
  guardarEmpleadosNomina(empleados);

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({
      modulo: 'nomina',
      accion: 'aplicar_desfase_inicio',
      descripcion: `Desfase de inicio aplicado a ${empleado.nombre}: ${diasDesfase} día(s), ${modo === 'pagar_parcial' ? 'pagado en su primera semana' : 'acumulado con la semana siguiente'}.`
    });
  }

  return { ok: true, empleado: empleadoActual, periodoQuePaga };

}

// Deshace un desfase de inicio ya aplicado pero TODAVÍA no pagado —
// regresa los periodos afectados a su sueldo base normal. Una vez
// pagado, ya no se puede deshacer (el pago es lo que lo bloquea).
function quitarDesfaseInicioNomina(empleadoId) {

  const empleados = obtenerEmpleadosNomina();
  const empleado = empleados.find(e => e.id === empleadoId);
  if (!empleado || !empleado.desfaseInicioEstado) return { ok: false, error: 'No hay un desfase de inicio aplicado.' };
  if (empleado.desfaseInicioEstado.pagado) return { ok: false, error: 'Ya se pagó — no se puede deshacer.' };

  const { modo, periodoAplicado, periodoQuePaga } = empleado.desfaseInicioEstado;
  const salarioNormal = Number(empleado.salarioBase) || 0;
  const periodos = obtenerPeriodosNomina();

  function restaurar(periodoKey) {
    const clave = construirClavePeriodo(empleadoId, periodoKey);
    const periodo = periodos[clave];
    if (!periodo) return;
    const fila = periodo.conceptos.find(c => c.conceptoId === 'sueldo_base');
    if (fila) { fila.importe = salarioNormal; fila.total = salarioNormal; }
    Object.assign(periodo, calcularTotalesPeriodo(periodo.conceptos));
  }

  restaurar(periodoAplicado);
  if (modo === 'acumular_siguiente') restaurar(periodoQuePaga);

  guardarPeriodosNomina(periodos);

  delete empleado.desfaseInicioEstado;
  guardarEmpleadosNomina(empleados);

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({ modulo: 'nomina', accion: 'quitar_desfase_inicio', descripcion: `Desfase de inicio de ${empleado.nombre} deshecho (todavía no se había pagado).` });
  }

  return { ok: true };

}

function obtenerEmpleadosNomina() {
  return NOMINA_EMPLEADOS_CACHE;
}

function guardarEmpleadosNomina(empleados) {
  guardarNominaEmpleadosRepo(empleados);
}

function obtenerEmpleadoNominaPorId(id) {
  return obtenerEmpleadosNomina().find(e => e.id === id) || null;
}

// Versión sin campos financieros (salarioBase/pagoHoraExtra/metodoPago) —
// para páginas que solo necesitan cruzar un nombre/cargo con el roster
// de empleados (ej. Actividades del Staff, para saber a qué empleado
// real corresponde un encargado), no ver ni administrar nómina. Ningún
// Staff debería recibir el sueldo de sus compañeros solo por abrir una
// página que no tiene nada que ver con Nómina.
function obtenerEmpleadosNominaBasico() {
  return obtenerEmpleadosNomina().map(e => ({
    id: e.id, numeroEmpleado: e.numeroEmpleado, nombre: e.nombre,
    cargo: e.cargo, estado: e.estado, fotoUrl: e.fotoUrl,
    cuentaInternaId: e.cuentaInternaId || null
  }));
}

function existeNumeroEmpleado(numeroEmpleado, excluirId) {
  return obtenerEmpleadosNomina().some(e => e.numeroEmpleado.toLowerCase() === String(numeroEmpleado || '').toLowerCase() && e.id !== excluirId);
}

function crearEmpleadoNomina({ numeroEmpleado, nombre, cargo, fechaInicio, salarioBase, fotoUrl, metodoPago, diasPorSemana, horasPorDia, tipoSueldo, tarifaHora, datosPendientes }) {

  numeroEmpleado = String(numeroEmpleado || '').trim();
  nombre = String(nombre || '').trim();

  if (!numeroEmpleado || !nombre || !cargo) {
    return { ok: false, error: 'Número de empleado, nombre y cargo son obligatorios.' };
  }
  if (!CARGOS_NOMINA[cargo]) {
    return { ok: false, error: 'El cargo no es válido.' };
  }
  if (existeNumeroEmpleado(numeroEmpleado)) {
    return { ok: false, error: 'Ya existe un empleado con ese número.' };
  }
  const errorSueldo = validarSueldoNomina({ tipoSueldo, tarifaHora, diasPorSemana, horasPorDia });
  if (errorSueldo) return { ok: false, error: errorSueldo };

  const empleados = obtenerEmpleadosNomina();
  const nuevo = {
    id: `emp-${Date.now()}`,
    numeroEmpleado,
    nombre,
    cargo,
    fechaInicio: fechaInicio || new Date().toISOString().slice(0, 10),
    fechaBaja: null,
    ...camposSueldoNomina({ tipoSueldo, tarifaHora, salarioBase, diasPorSemana, horasPorDia }),
    desfaseInicioEstado: null,
    estado: 'activo',
    fotoUrl: fotoUrl || '',
    metodoPago: metodoPago || 'Efectivo'
  };
  if (datosPendientes) nuevo.datosPendientes = true;
  nuevo.pagoHoraExtra = calcularTarifaHoraExtraEmpleado(nuevo);

  empleados.push(nuevo);
  guardarEmpleadosNomina(empleados);

  return { ok: true, empleado: nuevo };

}

function editarEmpleadoNomina(id, cambios) {

  const empleados = obtenerEmpleadosNomina();
  const empleado = empleados.find(e => e.id === id);
  if (!empleado) return { ok: false, error: 'El empleado no existe.' };

  if (cambios.numeroEmpleado && existeNumeroEmpleado(cambios.numeroEmpleado, id)) {
    return { ok: false, error: 'Ya existe un empleado con ese número.' };
  }

  // Sueldo: lo que no venga en `cambios` se queda como estaba; días y
  // horas ya no se suponen 6 y 8 (si faltan, no se guarda).
  const sueldo = {
    tipoSueldo: cambios.tipoSueldo !== undefined ? cambios.tipoSueldo : empleado.tipoSueldo,
    tarifaHora: cambios.tarifaHora !== undefined ? cambios.tarifaHora : empleado.tarifaHora,
    salarioBase: cambios.salarioBase !== undefined ? cambios.salarioBase : empleado.salarioBase,
    diasPorSemana: cambios.diasPorSemana !== undefined ? cambios.diasPorSemana : empleado.diasPorSemana,
    horasPorDia: cambios.horasPorDia !== undefined ? cambios.horasPorDia : empleado.horasPorDia
  };
  const errorSueldo = validarSueldoNomina(sueldo);
  if (errorSueldo) return { ok: false, error: errorSueldo };

  const antes = { tipoSueldo: empleado.tipoSueldo, tarifaHora: empleado.tarifaHora, salarioBase: empleado.salarioBase };
  Object.assign(empleado, {
    numeroEmpleado: cambios.numeroEmpleado ?? empleado.numeroEmpleado,
    nombre: cambios.nombre ?? empleado.nombre,
    cargo: CARGOS_NOMINA[cambios.cargo] ? cambios.cargo : empleado.cargo,
    fechaInicio: cambios.fechaInicio ?? empleado.fechaInicio,
    ...camposSueldoNomina(sueldo),
    fotoUrl: cambios.fotoUrl ?? empleado.fotoUrl,
    metodoPago: cambios.metodoPago ?? empleado.metodoPago ?? 'Efectivo',
    datosPendientes: false
  });
  // tarifaHora solo existe cuando cobra por hora.
  if (empleado.tipoSueldo !== 'hora') delete empleado.tarifaHora;
  empleado.pagoHoraExtra = calcularTarifaHoraExtraEmpleado(empleado);

  guardarEmpleadosNomina(empleados);
  // Las semanas ya guardadas o pagadas no se recalculan: el cambio de
  // tipo de sueldo solo afecta las semanas nuevas. Quien llama lo
  // registra en la auditoría con este texto.
  return { ok: true, empleado, cambioTipoSueldo: describirCambioTipoSueldoNomina(empleado.nombre, antes, empleado) };

}

// "Dar de baja" NUNCA borra nada — solo marca inactivo y conserva
// todo el historial de nómina (periodos, ajustes, comprobantes).
function darDeBajaEmpleadoNomina(id, fechaBaja) {
  const empleados = obtenerEmpleadosNomina();
  const empleado = empleados.find(e => e.id === id);
  if (!empleado) return { ok: false, error: 'El empleado no existe.' };
  empleado.estado = 'inactivo';
  empleado.fechaBaja = fechaBaja || new Date().toISOString().slice(0, 10);
  guardarEmpleadosNomina(empleados);
  return { ok: true, empleado };
}

function reactivarEmpleadoNomina(id) {
  const empleados = obtenerEmpleadosNomina();
  const empleado = empleados.find(e => e.id === id);
  if (!empleado) return { ok: false, error: 'El empleado no existe.' };
  empleado.estado = 'activo';
  empleado.fechaBaja = null;
  guardarEmpleadosNomina(empleados);
  return { ok: true, empleado };
}

// ============================================================
// CONCEPTOS DE NÓMINA
// ============================================================

function construirConceptosNominaEjemplo() {
  return [
    { id: 'sueldo_base', nombre: 'Sueldo base', tipo: 'percepcion', activo: true, fijo: true },
    { id: 'horas_extra', nombre: 'Horas extra', tipo: 'percepcion', activo: true, fijo: true },
    { id: 'bono', nombre: 'Bono', tipo: 'percepcion', activo: true },
    { id: 'comision_especial', nombre: 'Comisión especial', tipo: 'percepcion', activo: true },
    { id: 'otro_percepcion', nombre: 'Otro (percepción)', tipo: 'percepcion', activo: true },
    { ...CONCEPTO_PRIMA_DOMINICAL },
    { id: 'falta', nombre: 'Falta', tipo: 'deduccion', activo: true, fijo: true },
    { id: 'deduccion', nombre: 'Deducción', tipo: 'deduccion', activo: true },
    { id: 'otro_deduccion', nombre: 'Otro (deducción)', tipo: 'deduccion', activo: true }
  ];
}

function obtenerConceptosNomina() {
  return NOMINA_CONCEPTOS_CACHE;
}

function guardarConceptosNomina(conceptos) {
  guardarNominaConceptosRepo(conceptos);
}

function obtenerConceptoNominaPorId(id) {
  return obtenerConceptosNomina().find(c => c.id === id) || null;
}

function crearConceptoNomina({ nombre, tipo }) {
  nombre = String(nombre || '').trim();
  if (!nombre) return { ok: false, error: 'El nombre del concepto es obligatorio.' };
  if (tipo !== 'percepcion' && tipo !== 'deduccion') return { ok: false, error: 'El tipo debe ser percepción o deducción.' };

  const conceptos = obtenerConceptosNomina();
  if (conceptos.some(c => c.nombre.toLowerCase() === nombre.toLowerCase())) {
    return { ok: false, error: 'Ya existe un concepto con ese nombre.' };
  }

  const nuevo = { id: `concepto-${Date.now()}`, nombre, tipo, activo: true, fijo: false };
  conceptos.push(nuevo);
  guardarConceptosNomina(conceptos);
  return { ok: true, concepto: nuevo };
}

function editarConceptoNomina(id, { nombre, tipo }) {
  const conceptos = obtenerConceptosNomina();
  const concepto = conceptos.find(c => c.id === id);
  if (!concepto) return { ok: false, error: 'El concepto no existe.' };
  if (nombre) concepto.nombre = nombre;
  if (tipo === 'percepcion' || tipo === 'deduccion') concepto.tipo = tipo;
  guardarConceptosNomina(conceptos);
  return { ok: true, concepto };
}

// Nunca se borra físicamente — se desactiva. Los periodos ya
// capturados conservan el concepto tal como estaba (con su nombre y
// tipo de entonces), aunque después se desactive.
function desactivarConceptoNomina(id) {
  const conceptos = obtenerConceptosNomina();
  const concepto = conceptos.find(c => c.id === id);
  if (!concepto) return { ok: false, error: 'El concepto no existe.' };
  concepto.activo = false;
  guardarConceptosNomina(conceptos);
  return { ok: true, concepto };
}

function activarConceptoNomina(id) {
  const conceptos = obtenerConceptosNomina();
  const concepto = conceptos.find(c => c.id === id);
  if (!concepto) return { ok: false, error: 'El concepto no existe.' };
  concepto.activo = true;
  guardarConceptosNomina(conceptos);
  return { ok: true, concepto };
}

// Recorre TODOS los periodos ya guardados (de cualquier empleado o
// semana) buscando una fila que use este concepto — es la única forma
// confiable de saber si "eliminar" puede borrar físicamente o debe
// desactivar nada más (sección 5: nunca romper un recibo histórico).
function conceptoNominaEstaEnUso(id) {
  const periodos = obtenerPeriodosNomina();
  return Object.values(periodos).some(p => (p.conceptos || []).some(fila => fila.conceptoId === id));
}

// Acción única "Eliminar concepto" del prompt: decide sola si borra
// físicamente o solo desactiva, según si ya se usó alguna vez. Los
// conceptos "fijos" (sueldo base, horas extra, falta) nunca se
// eliminan — son parte del cálculo base de cualquier nómina.
function eliminarConceptoNomina(id) {
  const conceptos = obtenerConceptosNomina();
  const concepto = conceptos.find(c => c.id === id);
  if (!concepto) return { ok: false, error: 'El concepto no existe.' };
  if (concepto.fijo) return { ok: false, error: 'Este concepto es parte del cálculo base de la nómina y no puede eliminarse.' };

  if (conceptoNominaEstaEnUso(id)) {
    const resultado = desactivarConceptoNomina(id);
    if (!resultado.ok) return resultado;
    if (typeof registrarAuditoriaAdmin === 'function') {
      registrarAuditoriaAdmin({ modulo: 'nomina', accion: 'desactivar_concepto', descripcion: `Concepto "${concepto.nombre}" desactivado (ya se había usado en nóminas anteriores) — los recibos históricos no cambian.` });
    }
    return { ok: true, accion: 'desactivado', concepto: resultado.concepto };
  }

  const restantes = conceptos.filter(c => c.id !== id);
  guardarConceptosNomina(restantes);
  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({ modulo: 'nomina', accion: 'eliminar_concepto', descripcion: `Concepto "${concepto.nombre}" eliminado — nunca se había usado en ninguna nómina.` });
  }
  return { ok: true, accion: 'eliminado', concepto };
}

// ============================================================
// SEMANAS (periodicidad confirmada: SEMANAL, lunes a domingo)
// ============================================================

function obtenerLunesDeSemana(fechaBase) {
  const fecha = fechaBase ? new Date(fechaBase) : new Date();
  fecha.setHours(0, 0, 0, 0);
  const diaSemana = fecha.getDay(); // 0 = domingo
  const offsetLunes = diaSemana === 0 ? -6 : 1 - diaSemana;
  fecha.setDate(fecha.getDate() + offsetLunes);
  return fecha;
}

function periodoKeyDeLunes(lunes) {
  return `${lunes.getFullYear()}-${String(lunes.getMonth() + 1).padStart(2, '0')}-${String(lunes.getDate()).padStart(2, '0')}`;
}

// Viernes de esa misma semana (lunes + 4 días) — el día normal de pago
// (sección 6.1). Es solo la PROPUESTA inicial: Encargado puede cambiarla con
// actualizarFechaPagoNomina, y ese cambio nunca afecta otros periodos.
function fechaPagoSugeridaNomina(periodoKey) {
  const lunes = new Date(`${periodoKey}T00:00:00`);
  const viernes = new Date(lunes);
  viernes.setDate(lunes.getDate() + 4);
  return periodoKeyDeLunes(viernes);
}

function obtenerPeriodoActualNomina() {
  return periodoKeyDeLunes(obtenerLunesDeSemana());
}

const MESES_NOMINA = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function formatearRangoSemanaNomina(periodoKey) {
  const lunes = new Date(`${periodoKey}T00:00:00`);
  const domingo = new Date(lunes);
  domingo.setDate(lunes.getDate() + 6);

  const mismoMes = lunes.getMonth() === domingo.getMonth();
  const mesLunes = MESES_NOMINA[lunes.getMonth()];
  const mesDomingo = MESES_NOMINA[domingo.getMonth()];

  if (mismoMes) {
    return `${lunes.getDate()} al ${domingo.getDate()} de ${mesDomingo} de ${domingo.getFullYear()}`;
  }
  return `${lunes.getDate()} de ${mesLunes} al ${domingo.getDate()} de ${mesDomingo} de ${domingo.getFullYear()}`;
}

// Semanas con datos guardados para un empleado + la semana actual
// (para poder empezar a capturarla aunque todavía no tenga nada).
function obtenerSemanasDisponibles(empleadoId) {
  const periodos = obtenerPeriodosNomina();
  const claves = Object.keys(periodos)
    .filter(k => periodos[k].empleadoId === empleadoId)
    .map(k => periodos[k].periodoKey);

  const actual = obtenerPeriodoActualNomina();
  const todas = new Set([actual, ...claves]);
  return Array.from(todas).sort((a, b) => b.localeCompare(a));
}

// ============================================================
// PERIODOS DE NÓMINA
// ============================================================

function construirClavePeriodo(empleadoId, periodoKey) {
  return `${empleadoId}__${periodoKey}`;
}

function obtenerPeriodosNomina() {
  return NOMINA_PERIODOS_CACHE;
}

function guardarPeriodosNomina(periodos) {
  guardarNominaPeriodosRepo(periodos);
}

function calcularTotalesPeriodo(conceptos) {
  const totalPercepciones = conceptos.filter(c => c.tipo === 'percepcion').reduce((s, c) => s + c.total, 0);
  const totalDeducciones = conceptos.filter(c => c.tipo === 'deduccion').reduce((s, c) => s + c.total, 0);
  return { totalPercepciones, totalDeducciones, totalAPagar: totalPercepciones - totalDeducciones };
}

// Si el periodo ya fue guardado, lo devuelve tal cual. Si es la
// primera vez que se abre, arma uno nuevo (sin guardarlo todavía) con
// solo el sueldo base prellenado — el resto de conceptos (incluidos
// "Horas extra" y "Desfase de horas") se agregan manualmente desde
// el botón "+ Desfase de horas" o "+ Agregar concepto", según la
// Sección 5 (la captura es manual, el sistema no inventa asistencia).
// El desfase de inicio ya no se recalcula aquí en cada carga — se
// aplica una sola vez, directo sobre esta misma fila de sueldo base,
// desde aplicarDesfaseInicioNomina().
function obtenerPeriodoNomina(empleadoId, periodoKey) {

  const clave = construirClavePeriodo(empleadoId, periodoKey);
  const periodos = obtenerPeriodosNomina();
  if (periodos[clave]) return periodos[clave];

  const empleado = obtenerEmpleadoNominaPorId(empleadoId);
  if (!empleado) return null;

  const conceptos = [construirFilaSueldoBaseNomina(empleado, `fila-${Date.now()}-1`)];

  const totales = calcularTotalesPeriodo(conceptos);

  return {
    empleadoId,
    periodoKey,
    conceptos,
    ...totales,
    estadoNomina: 'pendiente',
    validacionEncargado: null,
    validacionAdmin: null,
    comentarioCorreccion: null,
    estadoPago: { estado: 'pendiente' },
    // Fecha de pago propuesta (viernes) y método de pago de ESTE
    // periodo — nace copiado del empleado, pero vive aparte para que
    // cambiarlo aquí nunca toque su dato permanente ni otras semanas
    // (sección 6.1 y 6.5).
    fechaPagoProgramada: fechaPagoSugeridaNomina(periodoKey),
    metodoPago: empleado.metodoPago || 'Efectivo',
    guardado: false
  };

}

function guardarPeriodoNomina(periodo) {
  const clave = construirClavePeriodo(periodo.empleadoId, periodo.periodoKey);
  const periodos = obtenerPeriodosNomina();
  const totales = calcularTotalesPeriodo(periodo.conceptos);
  periodos[clave] = {
    fechaPagoProgramada: fechaPagoSugeridaNomina(periodo.periodoKey),
    metodoPago: 'Efectivo',
    ...periodo,
    ...totales,
    guardado: true
  };
  guardarPeriodosNomina(periodos);
  return periodos[clave];
}

// El empleado firma de recibido su propio recibo (Staff → Mi cuenta) —
// aparte de estadoNomina (que es la validación Encargado/Admin del CONTENIDO
// de la nómina, un proceso distinto) para no interferir con esa
// máquina de estados. Solo aplica a un periodo que Encargado ya capturó
// (periodo.guardado), y es de una sola vez: firmar de nuevo no cambia
// la fecha ya registrada.
function firmarReciboNomina(empleadoId, periodoKey, { usuarioId, usuarioNombre }) {

  const periodo = obtenerPeriodoNomina(empleadoId, periodoKey);
  if (!periodo || !periodo.guardado) return { ok: false, error: 'Todavía no hay una nómina capturada esta semana para firmar.' };
  if (periodo.firmaEmpleado?.firmado) return { ok: true, periodo };

  const clave = construirClavePeriodo(empleadoId, periodoKey);
  const periodos = obtenerPeriodosNomina();
  periodos[clave] = {
    ...periodo,
    firmaEmpleado: { firmado: true, fecha: new Date().toISOString(), usuarioId: usuarioId || null, usuarioNombre: usuarioNombre || '' }
  };
  guardarPeriodosNomina(periodos);

  return { ok: true, periodo: periodos[clave] };

}

// Encargado puede modificar la fecha de pago propuesta (sección 6.1) — nunca
// modifica otros periodos ni el dato permanente del empleado.
function actualizarFechaPagoNomina(empleadoId, periodoKey, nuevaFecha, { usuarioId, usuarioNombre, usuarioRol }) {
  if (!nuevaFecha) return { ok: false, error: 'Indica la fecha de pago.' };

  const periodo = guardarPeriodoNomina({ ...obtenerPeriodoNomina(empleadoId, periodoKey) });
  const clave = construirClavePeriodo(empleadoId, periodoKey);
  const periodos = obtenerPeriodosNomina();
  const anterior = periodo.fechaPagoProgramada;
  if (anterior === nuevaFecha) return { ok: true, periodo };

  periodos[clave].fechaPagoProgramada = nuevaFecha;
  guardarPeriodosNomina(periodos);

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({ modulo: 'nomina', accion: 'modificar_fecha_pago', descripcion: `Nómina de ${empleadoId} (${periodoKey}): fecha de pago ${formatearFechaDMYNominaModelo(anterior)} → ${formatearFechaDMYNominaModelo(nuevaFecha)}${usuarioRol ? ` — por ${usuarioNombre} (${usuarioRol})` : ''}` });
  }

  return { ok: true, periodo: periodos[clave] };
}

// Encargado puede cambiar el método de pago DIRECTAMENTE desde la nómina de
// ese periodo (sección 6.5) — no toca el dato permanente del empleado,
// así que la misma persona puede recibir efectivo una semana y
// transferencia la siguiente.
function actualizarMetodoPagoNomina(empleadoId, periodoKey, metodoPago, { usuarioId, usuarioNombre, usuarioRol }) {
  if (!metodoPago) return { ok: false, error: 'Selecciona un método de pago.' };

  const periodo = guardarPeriodoNomina({ ...obtenerPeriodoNomina(empleadoId, periodoKey) });
  const clave = construirClavePeriodo(empleadoId, periodoKey);
  const periodos = obtenerPeriodosNomina();
  const anterior = periodo.metodoPago;
  if (anterior === metodoPago) return { ok: true, periodo };

  periodos[clave].metodoPago = metodoPago;
  guardarPeriodosNomina(periodos);

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({ modulo: 'nomina', accion: 'modificar_metodo_pago', descripcion: `Nómina de ${empleadoId} (${periodoKey}): método de pago ${anterior} → ${metodoPago}${usuarioRol ? ` — por ${usuarioNombre} (${usuarioRol})` : ''}` });
  }

  return { ok: true, periodo: periodos[clave] };
}

function formatearFechaDMYNominaModelo(fechaISO) {
  if (!fechaISO) return '—';
  const fecha = new Date(`${fechaISO}T00:00:00`);
  return fecha.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ============================================================
// AJUSTES / TRAZABILIDAD (misma idea que comisiones-modelo.js)
// ============================================================

function obtenerHistorialAjustesNomina() {
  return NOMINA_HISTORIAL_AJUSTES_CACHE;
}

function registrarAjusteNomina({ empleadoId, periodoKey, concepto, campo, valorAnterior, valorNuevo, motivo, usuarioAdminId, usuarioAdminNombre }) {

  const registro = {
    // Antes este registro nunca necesitó id propia (solo era un
    // elemento más de un arreglo en localStorage) — con Firestore cada
    // documento de la colección sí necesita uno único.
    id: `ajn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    tipo: 'ajusteNomina',
    empleadoId,
    periodoKey,
    concepto,
    campo,
    valorAnterior,
    valorNuevo,
    motivo: motivo || '',
    usuarioAdminId,
    usuarioAdminNombre,
    fecha: new Date().toISOString()
  };

  const historial = obtenerHistorialAjustesNomina();
  historial.push(registro);
  guardarNominaHistorialAjustesRepo(historial);

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({
      modulo: 'nomina',
      accion: 'ajuste_concepto',
      descripcion: `Nómina (${periodoKey}) → ${concepto}: ${valorAnterior} → ${valorNuevo}${motivo ? ` — ${motivo}` : ''}`
    });
  }

  return registro;

}

function obtenerHistorialAjustesPeriodo(empleadoId, periodoKey) {
  return obtenerHistorialAjustesNomina()
    .filter(r => r.empleadoId === empleadoId && r.periodoKey === periodoKey)
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
}

// ============================================================
// FLUJO DE VALIDACIÓN Encargado ↔ ADMINISTRACIÓN
// ============================================================

function obtenerHistorialEstadosNomina() {
  return NOMINA_HISTORIAL_ESTADOS_CACHE;
}

function obtenerHistorialEstadosPeriodo(empleadoId, periodoKey) {
  return obtenerHistorialEstadosNomina()
    .filter(r => r.empleadoId === empleadoId && r.periodoKey === periodoKey)
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
}

// Nunca sobrescribe — cada cambio de estado agrega un registro nuevo.
// Mismo formato que pidió la sección 7: estadoAnterior, estadoNuevo,
// usuarioId, usuarioRol, fecha y (si aplica) comentario.
function registrarCambioEstadoNomina({ empleadoId, periodoKey, estadoAnterior, estadoNuevo, usuarioId, usuarioNombre, usuarioRol, comentario }) {

  const registro = {
    // Mismo motivo que el id agregado en registrarAjusteNomina: antes
    // nunca necesitó uno propio, viviendo solo en localStorage.
    id: `hen-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    empleadoId,
    periodoKey,
    estadoAnterior,
    estadoNuevo,
    usuarioId,
    usuarioNombre,
    usuarioRol,
    fecha: new Date().toISOString(),
    comentario: comentario || null
  };

  const historial = obtenerHistorialEstadosNomina();
  historial.push(registro);
  guardarNominaHistorialEstadosRepo(historial);

  if (typeof registrarAuditoria === 'function') {
    registrarAuditoria({
      usuarioId, usuarioNombre, rol: usuarioRol,
      modulo: 'nomina',
      accion: 'cambio_estado_nomina',
      descripcion: `Nómina de ${empleadoId} (${periodoKey}): ${ESTADOS_NOMINA_PERIODO[estadoAnterior] || estadoAnterior} → ${ESTADOS_NOMINA_PERIODO[estadoNuevo] || estadoNuevo}${comentario ? ` — ${comentario}` : ''}`
    });
  }

  return registro;

}

// Encargado envía la nómina a revisión de Administración. Válido desde
// "pendiente" o desde "corrección solicitada" (ciclo de revisión las
// veces que hagan falta — sección 5).
function enviarNominaAValidacion(empleadoId, periodoKey, { usuarioId, usuarioNombre }) {

  const periodo = guardarPeriodoNomina({ ...obtenerPeriodoNomina(empleadoId, periodoKey) });
  const estadoAnterior = periodo.estadoNomina || 'pendiente';

  if (estadoAnterior !== 'pendiente' && estadoAnterior !== 'correccion_solicitada') {
    return { ok: false, error: 'Esta nómina ya está en revisión o ya fue validada.' };
  }

  const clave = construirClavePeriodo(empleadoId, periodoKey);
  const periodos = obtenerPeriodosNomina();
  periodos[clave].estadoNomina = 'necesita_validacion_admin';
  periodos[clave].validacionEncargado = { usuarioId, usuarioNombre, fecha: new Date().toISOString() };
  guardarPeriodosNomina(periodos);

  registrarCambioEstadoNomina({
    empleadoId, periodoKey, estadoAnterior, estadoNuevo: 'necesita_validacion_admin',
    usuarioId, usuarioNombre, usuarioRol: 'encargado'
  });

  const empleado = obtenerEmpleadoNominaPorId(empleadoId);
  if (typeof agregarNotificacion === 'function' && empleado) {
    agregarNotificacion({
      texto: `La nómina de ${empleado.nombre} (${formatearRangoSemanaNomina(periodoKey)}) está lista para validación.`,
      link: `admin-nomina.html?empleado=${empleadoId}&periodo=${periodoKey}`,
      rolDestino: 'admin',
      tipo: 'nomina',
      origen: 'encargado'
    });
  }

  return { ok: true, periodo: periodos[clave] };

}

// Administración valida la nómina — único rol que puede hacerlo.
function validarNominaAdmin(empleadoId, periodoKey, { usuarioId, usuarioNombre }) {

  const clave = construirClavePeriodo(empleadoId, periodoKey);
  const periodos = obtenerPeriodosNomina();
  const periodo = periodos[clave];
  if (!periodo) return { ok: false, error: 'La nómina no existe.' };

  const estadoAnterior = periodo.estadoNomina || 'pendiente';
  if (estadoAnterior !== 'necesita_validacion_admin') {
    return { ok: false, error: 'Esta nómina no está esperando validación.' };
  }

  periodo.estadoNomina = 'validado_admin';
  periodo.validacionAdmin = { usuarioId, usuarioNombre, fecha: new Date().toISOString() };
  guardarPeriodosNomina(periodos);

  registrarCambioEstadoNomina({
    empleadoId, periodoKey, estadoAnterior, estadoNuevo: 'validado_admin',
    usuarioId, usuarioNombre, usuarioRol: 'admin'
  });

  const empleado = obtenerEmpleadoNominaPorId(empleadoId);
  if (typeof agregarNotificacion === 'function' && empleado) {
    agregarNotificacion({
      texto: `La nómina de ${empleado.nombre} (${formatearRangoSemanaNomina(periodoKey)}) fue validada por Administración.`,
      link: `encargado-nomina.html?empleado=${empleadoId}&periodo=${periodoKey}`,
      rolDestino: 'encargado',
      tipo: 'nomina'
    });
  }

  return { ok: true, periodo };

}

// Administración regresa la nómina a Encargado con un comentario obligatorio.
function solicitarCorreccionNomina(empleadoId, periodoKey, { usuarioId, usuarioNombre, comentario }) {

  comentario = String(comentario || '').trim();
  if (!comentario) return { ok: false, error: 'Escribe qué debe corregir Encargado.' };

  const clave = construirClavePeriodo(empleadoId, periodoKey);
  const periodos = obtenerPeriodosNomina();
  const periodo = periodos[clave];
  if (!periodo) return { ok: false, error: 'La nómina no existe.' };

  const estadoAnterior = periodo.estadoNomina || 'pendiente';
  if (estadoAnterior !== 'necesita_validacion_admin') {
    return { ok: false, error: 'Esta nómina no está esperando validación.' };
  }

  periodo.estadoNomina = 'correccion_solicitada';
  periodo.comentarioCorreccion = comentario;
  guardarPeriodosNomina(periodos);

  registrarCambioEstadoNomina({
    empleadoId, periodoKey, estadoAnterior, estadoNuevo: 'correccion_solicitada',
    usuarioId, usuarioNombre, usuarioRol: 'admin', comentario
  });

  const empleado = obtenerEmpleadoNominaPorId(empleadoId);
  if (typeof agregarNotificacion === 'function' && empleado) {
    agregarNotificacion({
      texto: `La nómina de ${empleado.nombre} (${formatearRangoSemanaNomina(periodoKey)}) requiere correcciones. Revisa el comentario de Administración.`,
      link: `encargado-nomina.html?empleado=${empleadoId}&periodo=${periodoKey}`,
      rolDestino: 'encargado',
      tipo: 'nomina'
    });
  }

  return { ok: true, periodo };

}

// ============================================================
// PAGO
// ============================================================

// El pago solo puede registrarse una vez que Administración validó
// la nómina (sección 6) — nunca antes.
function registrarPagoNomina(empleadoId, periodoKey, { montoPagado, registradoPor }) {

  const clave = construirClavePeriodo(empleadoId, periodoKey);
  const periodos = obtenerPeriodosNomina();
  const periodo = periodos[clave];
  if (!periodo) return { ok: false, error: 'Primero guarda el periodo antes de registrar el pago.' };
  if (periodo.estadoNomina !== 'validado_admin') {
    return { ok: false, error: 'Esta nómina debe estar validada por Administración antes de registrar el pago.' };
  }

  periodo.estadoPago = {
    estado: 'pagada',
    fechaPago: new Date().toISOString(),
    registradoPor,
    montoPagado
  };
  periodo.estadoNomina = 'pagado';
  guardarPeriodosNomina(periodos);

  // Si esta semana es la que le paga el desfase de inicio a este
  // empleado (ver aplicarDesfaseInicioNomina), queda bloqueado para
  // siempre en cuanto se registra el pago — ya no se puede volver a
  // aplicar ni deshacer.
  const empleados = obtenerEmpleadosNomina();
  const empleado = empleados.find(e => e.id === empleadoId);
  if (empleado?.desfaseInicioEstado?.periodoQuePaga === periodoKey && !empleado.desfaseInicioEstado.pagado) {
    empleado.desfaseInicioEstado.pagado = true;
    guardarEmpleadosNomina(empleados);
  }

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({
      modulo: 'nomina',
      accion: 'registrar_pago',
      descripcion: `Pago de nómina registrado (${periodoKey}) por $${Number(montoPagado).toFixed(2)}`
    });
  }

  return { ok: true, periodo };

}

// ============================================================
// BORRADOR (autoguardado local)
// ============================================================

function obtenerBorradorNomina() {
  try {
    const datos = JSON.parse(localStorage.getItem(NOMINA_BORRADOR_KEY));
    return datos && typeof datos === 'object' ? datos : null;
  } catch (error) {
    return null;
  }
}

function guardarBorradorNomina(pendiente) {
  localStorage.setItem(NOMINA_BORRADOR_KEY, JSON.stringify({ ...pendiente, guardadoEn: new Date().toISOString() }));
}

function descartarBorradorNomina() {
  localStorage.removeItem(NOMINA_BORRADOR_KEY);
}

// ============================================================
// SOLICITUDES DE ALTA / BAJA
// ============================================================

function obtenerSolicitudesNomina() {
  return NOMINA_SOLICITUDES_CACHE;
}

function guardarSolicitudesNomina(solicitudes) {
  guardarNominaSolicitudesRepo(solicitudes);
}

function crearSolicitudAltaNomina({ nombre, fechaInicio, salarioBase, pagoHoraExtra, numeroEmpleado, cargo, fotoUrl, correo, celular, solicitadoPor, solicitadoPorId, tipoSueldo, tarifaHora, diasPorSemana, horasPorDia }) {

  if (!nombre || !numeroEmpleado) {
    return { ok: false, error: 'Nombre y número de empleado son obligatorios.' };
  }
  if (existeNumeroEmpleado(numeroEmpleado)) {
    return { ok: false, error: 'Ya existe un empleado con ese número.' };
  }
  const errorSueldo = validarSueldoNomina({ tipoSueldo, tarifaHora, diasPorSemana, horasPorDia });
  if (errorSueldo) return { ok: false, error: errorSueldo };
  const sueldo = camposSueldoNomina({ tipoSueldo, tarifaHora, salarioBase, diasPorSemana, horasPorDia });

  const solicitudes = obtenerSolicitudesNomina();
  const nueva = {
    id: `sol-${Date.now()}`,
    tipo: 'alta',
    empleadoId: null,
    cuentaInternaId: null,
    datosAlta: {
      nombre, fechaInicio,
      ...sueldo,
      pagoHoraExtra: sueldo.tipoSueldo === 'hora' ? 2 * sueldo.tarifaHora : Number(pagoHoraExtra) || 0,
      numeroEmpleado, cargo: cargo || 'staff',
      fotoUrl: fotoUrl || '', correo: correo || '', celular: celular || ''
    },
    motivoBaja: null,
    fechaEfectivaBaja: null,
    observaciones: null,
    estado: 'pendiente',
    solicitadoPor,
    solicitadoPorId: solicitadoPorId || null,
    solicitadoPorRol: 'encargado',
    fechaSolicitud: new Date().toISOString(),
    revisadoPor: null,
    revisadoPorId: null,
    fechaResolucion: null,
    motivoRechazo: null
  };

  solicitudes.unshift(nueva);
  guardarSolicitudesNomina(solicitudes);

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({ modulo: 'nomina', accion: 'solicitud_alta', descripcion: `Solicitud de alta creada: ${nombre} (${numeroEmpleado})` });
  }
  if (typeof agregarNotificacion === 'function') {
    agregarNotificacion({
      texto: `Nueva solicitud de alta: Encargado solicitó el alta de ${nombre}. Requiere revisión de Administración.`,
      link: `admin-nomina.html?solicitud=${nueva.id}`,
      rolDestino: 'admin',
      origen: 'encargado'
    });
  }

  return { ok: true, solicitud: nueva };

}

function crearSolicitudBajaNomina({ empleadoId, motivoBaja, fechaEfectivaBaja, observaciones, solicitadoPor, solicitadoPorId }) {

  const empleado = obtenerEmpleadoNominaPorId(empleadoId);
  if (!empleado) return { ok: false, error: 'El empleado no existe.' };
  if (!motivoBaja) return { ok: false, error: 'El motivo de baja es obligatorio.' };

  const solicitudes = obtenerSolicitudesNomina();
  const nueva = {
    id: `sol-${Date.now()}`,
    tipo: 'baja',
    empleadoId,
    cuentaInternaId: null,
    datosAlta: null,
    motivoBaja,
    fechaEfectivaBaja: fechaEfectivaBaja || new Date().toISOString().slice(0, 10),
    observaciones: observaciones || '',
    estado: 'pendiente',
    solicitadoPor,
    solicitadoPorId: solicitadoPorId || null,
    solicitadoPorRol: 'encargado',
    fechaSolicitud: new Date().toISOString(),
    revisadoPor: null,
    revisadoPorId: null,
    fechaResolucion: null,
    motivoRechazo: null
  };

  solicitudes.unshift(nueva);
  guardarSolicitudesNomina(solicitudes);

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({ modulo: 'nomina', accion: 'solicitud_baja', descripcion: `Solicitud de baja creada: ${nombreCompletoEmpleadoNomina(empleado)} (${empleado.numeroEmpleado})` });
  }
  if (typeof agregarNotificacion === 'function') {
    agregarNotificacion({
      texto: `Nueva solicitud de baja: Encargado solicitó la baja de ${nombreCompletoEmpleadoNomina(empleado)}. Requiere revisión de Administración.`,
      link: `admin-nomina.html?solicitud=${nueva.id}`,
      rolDestino: 'admin',
      origen: 'encargado'
    });
  }

  return { ok: true, solicitud: nueva };

}

function nombreCompletoEmpleadoNomina(empleado) {
  return empleado ? empleado.nombre : '';
}

// Usuario/password iniciales de la cuenta que se crea al aprobar un
// alta — mismo patrón ya usado para Emprendedoras/Líderes
// (js/solicitudes-modelo.js → generarCredenciales): usuario corto +
// password = usuario + iniciales del nombre.
function generarCredencialesEmpleadoNomina(numeroEmpleado, nombre) {
  const usuario = String(numeroEmpleado).toLowerCase().replace(/\s+/g, '');
  const iniciales = String(nombre || '').trim().split(/\s+/).slice(0, 2).map(p => p.charAt(0).toUpperCase()).join('');
  return { usuario, password: `${usuario}${iniciales}` };
}

// Único rol que puede aprobar/denegar — Administración. Al aprobar un
// alta, además de crear el registro de nómina, crea automáticamente
// la cuenta de acceso correspondiente (sección 4): Staff → subcuenta
// de Staff (mismo sistema de cuentas internas que ya existe), Encargado/Admin
// → cuenta normal — nunca deja que Encargado cree cuentas directamente.
async function aprobarSolicitudNomina(id, { usuarioAdminId, usuarioAdminNombre }) {

  const solicitudes = obtenerSolicitudesNomina();
  const solicitud = solicitudes.find(s => s.id === id);
  if (!solicitud) return { ok: false, error: 'La solicitud no existe.' };
  if (solicitud.estado !== 'pendiente') return { ok: false, error: 'Esta solicitud ya fue resuelta.' };

  let empleadoResultante = null;

  if (solicitud.tipo === 'alta') {

    // Una solicitud de antes de este cambio no trae días ni horas: se
    // crea como antes (6 y 8) pero queda marcada "Falta completar
    // datos" para que se capturen al editarlo.
    const datosAlta = solicitud.datosAlta || {};
    const esVieja = !datosAlta.tipoSueldo && !(Number(datosAlta.diasPorSemana) > 0 && Number(datosAlta.horasPorDia) > 0);
    const resultado = crearEmpleadoNomina(esVieja ? { ...datosAlta, diasPorSemana: 6, horasPorDia: 8, datosPendientes: true } : datosAlta);
    if (!resultado.ok) return resultado;
    solicitud.empleadoId = resultado.empleado.id;
    empleadoResultante = resultado.empleado;

    if (typeof crearCuentaInterna === 'function') {
      const { usuario, password } = generarCredencialesEmpleadoNomina(resultado.empleado.numeroEmpleado, resultado.empleado.nombre);
      const cuenta = await crearCuentaInterna({
        usuario, password,
        nombre: resultado.empleado.nombre,
        rol: resultado.empleado.cargo, // 'staff' | 'encargado' | 'admin' — mismos valores en ambos catálogos
        empleadoNominaId: resultado.empleado.id
      });
      if (cuenta.ok) solicitud.cuentaInternaId = cuenta.cuenta.id;
    }

  } else {

    const resultado = darDeBajaEmpleadoNomina(solicitud.empleadoId, solicitud.fechaEfectivaBaja);
    if (!resultado.ok) return resultado;
    empleadoResultante = resultado.empleado;

    if (typeof obtenerCuentaInternaPorEmpleadoNomina === 'function' && typeof desactivarCuentaInterna === 'function') {
      const cuenta = obtenerCuentaInternaPorEmpleadoNomina(solicitud.empleadoId);
      if (cuenta) {
        await desactivarCuentaInterna(cuenta.id);
        solicitud.cuentaInternaId = cuenta.id;
      }
    }

  }

  solicitud.estado = 'aprobada';
  solicitud.revisadoPor = usuarioAdminNombre;
  solicitud.revisadoPorId = usuarioAdminId;
  solicitud.fechaResolucion = new Date().toISOString();
  guardarSolicitudesNomina(solicitudes);

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({
      modulo: 'nomina',
      accion: solicitud.tipo === 'alta' ? 'aprobar_alta' : 'aprobar_baja',
      descripcion: `Solicitud de ${solicitud.tipo} aprobada por ${usuarioAdminNombre}`
    });
  }
  if (typeof agregarNotificacion === 'function') {
    const nombreEmpleado = solicitud.tipo === 'alta' ? solicitud.datosAlta.nombre : nombreCompletoEmpleadoNomina(empleadoResultante);
    agregarNotificacion({
      texto: solicitud.tipo === 'alta' ? `Alta aprobada: la solicitud de alta de ${nombreEmpleado} fue aprobada y su cuenta ya está creada.` : `Baja aprobada: la solicitud de baja de ${nombreEmpleado} fue aprobada.`,
      link: `encargado-nomina.html?solicitud=${solicitud.id}`,
      rolDestino: 'encargado',
      tipo: 'nomina'
    });
  }

  return { ok: true, solicitud };

}

function rechazarSolicitudNomina(id, { motivo, usuarioAdminId, usuarioAdminNombre }) {

  const solicitudes = obtenerSolicitudesNomina();
  const solicitud = solicitudes.find(s => s.id === id);
  if (!solicitud) return { ok: false, error: 'La solicitud no existe.' };
  if (solicitud.estado !== 'pendiente') return { ok: false, error: 'Esta solicitud ya fue resuelta.' };
  if (!motivo) return { ok: false, error: 'El motivo del rechazo es obligatorio.' };

  solicitud.estado = 'rechazada';
  solicitud.motivoRechazo = motivo;
  solicitud.revisadoPor = usuarioAdminNombre;
  solicitud.revisadoPorId = usuarioAdminId;
  solicitud.fechaResolucion = new Date().toISOString();
  guardarSolicitudesNomina(solicitudes);

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({
      modulo: 'nomina',
      accion: solicitud.tipo === 'alta' ? 'rechazar_alta' : 'rechazar_baja',
      descripcion: `Solicitud de ${solicitud.tipo} rechazada por ${usuarioAdminNombre} — ${motivo}`
    });
  }
  if (typeof agregarNotificacion === 'function') {
    const nombreEmpleado = solicitud.tipo === 'alta' ? solicitud.datosAlta.nombre : nombreCompletoEmpleadoNomina(obtenerEmpleadoNominaPorId(solicitud.empleadoId));
    agregarNotificacion({
      texto: solicitud.tipo === 'alta' ? `Alta denegada: la solicitud de alta de ${nombreEmpleado} fue denegada. Motivo: ${motivo}` : `Baja denegada: la solicitud de baja de ${nombreEmpleado} fue denegada. Motivo: ${motivo}`,
      link: `encargado-nomina.html?solicitud=${solicitud.id}`,
      rolDestino: 'encargado',
      tipo: 'nomina'
    });
  }

  return { ok: true, solicitud };

}

// ============================================================
// EMPLEADOS ↔ CUENTAS INTERNAS
// ============================================================
//
// Cada persona con cuenta interna (Configuración → Usuarios y permisos,
// o un alta aprobada en Nómina → Solicitudes) debe tener su registro de
// Nómina — de ahí sale también la lista de personas de Actividades del
// Staff y la identificación "¿Quién eres?" de Staff. Se enlazan en los
// dos sentidos: cuenta.empleadoNominaId y empleado.cuentaInternaId.
//
// Solo Admin puede leer las cuentas (users/{uid}, ver firestore.rules),
// así que la revisión vive en Admin → Nómina, y nada se aplica sin que
// Admin lo confirme: por ejemplo, la cuenta general compartida de Staff
// no es una persona y no debe tener nómina.

function _normalizarNombreNomina(texto) {
  return String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function empleadoNominaDeCuenta(cuenta, empleados = obtenerEmpleadosNomina()) {
  if (!cuenta) return null;
  return (cuenta.empleadoNominaId && empleados.find(e => e.id === cuenta.empleadoNominaId))
    || empleados.find(e => e.cuentaInternaId && e.cuentaInternaId === cuenta.id)
    || null;
}

// { sinEmpleado: [{ cuenta, coincide }], dePrueba: [empleado] }
// - sinEmpleado: cuentas activas sin registro de Nómina; `coincide` es
//   un empleado ya existente, sin cuenta, con exactamente el mismo
//   nombre (se enlaza en vez de crear otro).
// - dePrueba: personas de prueba que no están enlazadas a ninguna cuenta.
function revisarEmpleadosNominaContraCuentas() {
  const cuentas = (typeof obtenerCuentasInternas === 'function' ? obtenerCuentasInternas() : [])
    .filter(c => c.activa !== false && CARGOS_NOMINA[c.rol] && !c.sinNomina);
  const empleados = obtenerEmpleadosNomina();
  const enlazados = new Set();
  const sinCuenta = [];
  cuentas.forEach((cuenta) => {
    const empleado = empleadoNominaDeCuenta(cuenta, empleados);
    if (empleado) enlazados.add(empleado.id);
    else sinCuenta.push(cuenta);
  });
  const sinEmpleado = sinCuenta.map((cuenta) => {
    const coincide = empleados.find(e => !enlazados.has(e.id) && !e.cuentaInternaId
      && _normalizarNombreNomina(e.nombre) === _normalizarNombreNomina(cuenta.nombre)) || null;
    if (coincide) enlazados.add(coincide.id);
    return { cuenta, coincide };
  });
  const dePrueba = empleados.filter(e => esEmpleadoNominaDePrueba(e) && !enlazados.has(e.id));
  // Activos que ya no corresponden a ninguna cuenta con acceso (eliminada,
  // sin acceso o marcada sin nómina): las bajas solo se hacen en Cuentas.
  const activosSinCuenta = empleados.filter(e => e.estado === 'activo' && !enlazados.has(e.id) && !dePrueba.includes(e));
  return { sinEmpleado, dePrueba, sinCuenta: activosSinCuenta };
}

function siguienteNumeroEmpleadoNomina(empleados = obtenerEmpleadosNomina()) {
  const maximo = empleados.reduce((max, e) => {
    const m = /^EMP(\d+)$/i.exec(String(e.numeroEmpleado || ''));
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
  return 'EMP' + String(maximo + 1).padStart(3, '0');
}

// agregar: [{ cuentaId, salarioBase, fechaInicio }] — crea el empleado
// (o enlaza el que ya coincide por nombre). sinNominaIds: cuentas que no
// son una persona con sueldo (p. ej. la cuenta general compartida de
// Staff) — se marcan para no volver a sugerirlas. quitarIds: personas de
// prueba a borrar, junto con sus semanas e historial de prueba.
async function aplicarRevisionEmpleadosNomina({ agregar = [], sinNominaIds = [], quitarIds = [], inactivarIds = [] }) {
  const revision = revisarEmpleadosNominaContraCuentas();
  const quitar = new Set(quitarIds.filter(id => revision.dePrueba.some(e => e.id === id)));
  let empleados = obtenerEmpleadosNomina().filter(e => !quitar.has(e.id));
  const cuentasEnlazadas = [];
  const creados = [];

  agregar.forEach(({ cuentaId, salarioBase, fechaInicio }, i) => {
    const pendiente = revision.sinEmpleado.find(r => r.cuenta.id === cuentaId);
    if (!pendiente) return;
    let empleado = pendiente.coincide && empleados.find(e => e.id === pendiente.coincide.id);
    if (empleado) {
      empleado.cuentaInternaId = pendiente.cuenta.id;
    } else {
      empleado = {
        id: `emp-${Date.now()}-${i}`,
        numeroEmpleado: siguienteNumeroEmpleadoNomina(empleados),
        nombre: pendiente.cuenta.nombre,
        cargo: pendiente.cuenta.rol,
        fechaInicio: fechaInicio || String(pendiente.cuenta.fechaAlta || new Date().toISOString()).slice(0, 10),
        fechaBaja: null,
        salarioBase: Math.max(0, Number(salarioBase) || 0),
        diasPorSemana: 6,
        horasPorDia: 8,
        desfaseInicioEstado: null,
        estado: 'activo',
        fotoUrl: '',
        metodoPago: 'Efectivo',
        cuentaInternaId: pendiente.cuenta.id
      };
      empleado.pagoHoraExtra = calcularTarifaHoraExtraEmpleado(empleado);
      empleados = [...empleados, empleado];
      creados.push(empleado);
    }
    cuentasEnlazadas.push({ cuenta: pendiente.cuenta, empleadoId: empleado.id });
  });

  const inactivar = new Set(inactivarIds.filter(id => revision.sinCuenta.some(e => e.id === id)));
  const hoyBaja = new Date().toISOString().slice(0, 10);
  empleados.forEach((e) => { if (inactivar.has(e.id)) { e.estado = 'inactivo'; e.fechaBaja = hoyBaja; } });

  guardarEmpleadosNomina(empleados);

  if (quitar.size) {
    const periodos = obtenerPeriodosNomina();
    const periodosSinPrueba = {};
    Object.keys(periodos).forEach((clave) => { if (!quitar.has(periodos[clave].empleadoId)) periodosSinPrueba[clave] = periodos[clave]; });
    guardarPeriodosNomina(periodosSinPrueba);
    if (typeof guardarNominaHistorialAjustesRepo === 'function') guardarNominaHistorialAjustesRepo(NOMINA_HISTORIAL_AJUSTES_CACHE.filter(r => !quitar.has(r.empleadoId)));
    if (typeof guardarNominaHistorialEstadosRepo === 'function') guardarNominaHistorialEstadosRepo(NOMINA_HISTORIAL_ESTADOS_CACHE.filter(r => !quitar.has(r.empleadoId)));
  }

  // El otro lado del enlace: la cuenta apunta a su empleado (o queda
  // marcada como cuenta sin nómina).
  const cambiosCuentas = [
    ...cuentasEnlazadas.map(({ cuenta, empleadoId }) => ({ id: cuenta.id, cambio: { empleadoNominaId: empleadoId } })),
    ...sinNominaIds.map(id => ({ id, cambio: { sinNomina: true } }))
  ];
  if (cambiosCuentas.length && typeof guardarCuentasInternas === 'function') {
    const cuentas = obtenerCuentasInternas();
    for (const { id, cambio } of cambiosCuentas) {
      const enCache = cuentas.find(c => c.id === id);
      if (!enCache) continue;
      Object.assign(enCache, cambio);
      if (typeof sincronizarPerfilCuentaInterna === 'function') {
        try { await sincronizarPerfilCuentaInterna(enCache); } catch (error) { /* el enlace por empleado.cuentaInternaId ya basta */ }
      }
    }
    guardarCuentasInternas(cuentas);
  }

  return { ok: true, creados: creados.length, enlazados: cuentasEnlazadas.length - creados.length, sinNomina: sinNominaIds.length, quitados: quitar.size, inactivos: inactivar.size };
}

// Arranca la carga de nomina-firestore-sync.js — tiene que ser AQUÍ (no
// en ese archivo, que se carga primero) porque cargarNominaRepo()
// necesita construirEmpleadosNominaEjemplo()/construirConceptosNominaEjemplo(),
// definidas arriba en este mismo archivo, para la semilla (mismo
// motivo/mismo orden que personas-ejemplo.js).
const nominaRepoListo = cargarNominaRepo();
