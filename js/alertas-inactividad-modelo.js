// MW JOYERÍA — Alertas de inactividad para las líderes (por línea)
//
// Cada líder elige, en SU propio registro (persona.alertasEquipo), de qué
// líneas de su equipo quiere alertas y después de cuántos días sin llegar a
// la compra mínima:
//   persona.alertasEquipo = { lineas: [1, 2, 3, 4], dias: 60 }
// Si no lo tiene: líneas 1 a 4 y 60 días. dias solo puede ser 15/30/60/90.
//
// Una Emprendedora de la línea L de una líder sale en la lista de ESA líder
// (Mi equipo) si L está en sus líneas y sus compras liquidadas de los
// últimos <dias de esa líder> días suman menos que monto_minimo
// (Configuración 'inactividad'). No se juzga a quien se inscribió hace
// menos de esos días, ni a las que están de baja.
//
// Campanita (Admin, admin-comun.js → procesarAlertasInactividadTodas): se
// avisa a CADA líder de la cadena hacia arriba (hasta la raíz) cuya
// preferencia aplique. Para no repetir avisos, la Emprendedora guarda a
// quién ya se avisó:
//   persona.alertaInactividad = { desde: ISO, avisadas: { <liderId>: ISO } }
// Cuando vuelve a llegar al mínimo (compras desde `desde` >= monto) se
// borra la marca y se avisa "volvió a tener actividad" solo a las que ya
// habían recibido el aviso. La marca vieja { desde } (cuando se avisaba a
// 4 líderes fijas) se convierte sola: esas 4 cuentan como ya avisadas.
//
// Es una señal SEPARADA de persona.estado (activa/inactiva/baja) y del
// ciclo mensual de Plan MW: nunca bloquea el login ni afecta comisiones,
// rango o apartados (ninguno de esos módulos lee esta bandera).
//
// Depende de: personas-ejemplo.js (obtenerPersonas/guardarPersonas,
// obtenerPersonaPorId, calcularDescendenciaPersona), compras-modelo.js
// (obtenerComprasLiquidadasPersonaDesde), configuracion-modelo.js
// (parámetros 'inactividad'), notificaciones-modelo.js (agregarNotificacion).

// Cuántas líderes recibían el aviso con la regla vieja (líder directa + 3
// arriba). Solo se usa para convertir la marca vieja sin repetir avisos.
const NIVELES_ALERTA_INACTIVIDAD_UPLINE = 4;

// Valores por defecto si Configuración todavía no está cargada en esta
// página (misma idea que UMBRAL_ACTIVA_MENSUAL en compras-modelo.js).
// semanas_alerta ya no decide nada para las líderes: queda solo como
// respaldo para quien todavía lo lea.
const ALERTA_INACTIVIDAD_SEMANAS_DEFECTO = 5;
const ALERTA_INACTIVIDAD_MONTO_DEFECTO = 500;

const DIAS_ALERTA_EQUIPO_OPCIONES = [15, 30, 60, 90];
const ALERTAS_EQUIPO_DEFECTO = Object.freeze({ lineas: Object.freeze([1, 2, 3, 4]), dias: 60 });

const MS_DIA_ALERTAS = 24 * 60 * 60 * 1000;
// Hasta cuántos días atrás se busca la fecha "sin actividad desde".
const DIAS_MAX_BUSQUEDA_DESDE = 730;

function obtenerParametrosAlertaInactividad() {
  const semanas = typeof obtenerValorVigente === 'function' ? obtenerValorVigente('inactividad', 'semanas_alerta') : undefined;
  const monto = typeof obtenerValorVigente === 'function' ? obtenerValorVigente('inactividad', 'monto_minimo') : undefined;
  return {
    semanas: semanas !== undefined ? semanas : ALERTA_INACTIVIDAD_SEMANAS_DEFECTO,
    monto: monto !== undefined ? Number(monto) : ALERTA_INACTIVIDAD_MONTO_DEFECTO
  };
}

// ---------- Preferencias de cada líder ----------

function normalizarPreferenciasAlertasEquipo(pref) {
  const lineas = pref && Array.isArray(pref.lineas)
    ? [...new Set(pref.lineas.map(Number).filter(n => Number.isInteger(n) && n >= 1))].sort((a, b) => a - b)
    : [...ALERTAS_EQUIPO_DEFECTO.lineas];
  const dias = pref && DIAS_ALERTA_EQUIPO_OPCIONES.includes(Number(pref.dias)) ? Number(pref.dias) : ALERTAS_EQUIPO_DEFECTO.dias;
  return { lineas, dias };
}

function obtenerPreferenciasAlertasEquipo(lider) {
  return normalizarPreferenciasAlertasEquipo(lider && lider.alertasEquipo);
}

// Guarda las preferencias en el registro de la propia líder (personas/{id}:
// las reglas ya le dejan escribir su documento, y alertasEquipo no es un
// campo protegido). Devuelve las preferencias ya normalizadas.
function guardarPreferenciasAlertasEquipo(liderId, pref) {
  if (typeof obtenerPersonas !== 'function') return { ok: false, error: 'No se pudo cargar tu cuenta.' };
  const personas = obtenerPersonas();
  const lider = personas.find(p => String(p.id) === String(liderId));
  if (!lider) return { ok: false, error: 'No se pudo cargar tu cuenta.' };
  if (pref && pref.dias !== undefined && !DIAS_ALERTA_EQUIPO_OPCIONES.includes(Number(pref.dias))) {
    return { ok: false, error: 'Elige 15, 30, 60 o 90 días.' };
  }
  lider.alertasEquipo = normalizarPreferenciasAlertasEquipo(pref);
  if (typeof guardarPersonas === 'function') guardarPersonas(personas);
  return { ok: true, preferencias: lider.alertasEquipo };
}

// ---------- Regla ----------

function _fechaISODiasAtras(dias, ahora) {
  return new Date(ahora.getTime() - dias * MS_DIA_ALERTAS).toISOString().slice(0, 10);
}

function _comprasDesde(personaId, fechaISO) {
  return Number(obtenerComprasLiquidadasPersonaDesde(personaId, fechaISO).total || 0);
}

// ¿Se puede juzgar a esta persona con esta ventana? (emprendedora, no de
// baja, inscrita hace al menos `dias` días).
function _juzgableConVentana(persona, dias, ahora) {
  if (!persona) return false;
  if (persona.tipo !== 'emprendedora' || persona.estado === 'baja') {
    if (!persona.alertaInactividad) return false;
    delete persona.alertaInactividad;
    return true;
  }
  const fechaAlta = persona.fechaAlta ? new Date(persona.fechaAlta) : null;
  if (fechaAlta && !Number.isNaN(fechaAlta.getTime()) && fechaAlta.getTime() > ahora.getTime() - dias * MS_DIA_ALERTAS) return false;
  return true;
}

// true si en los últimos `dias` días no llegó a `monto`.
function emprendedoraSinCompraMinima(persona, dias, monto, ahora = new Date()) {
  if (typeof obtenerComprasLiquidadasPersonaDesde !== 'function') return false;
  if (!_juzgableConVentana(persona, dias, ahora)) return false;
  return _comprasDesde(persona.id, _fechaISODiasAtras(dias, ahora)) < monto;
}

// Primer día desde el cual sus compras (hasta hoy) ya no llegan al mínimo:
// lo que la lista muestra como "Sin actividad desde". Las compras desde una
// fecha solo crecen al ir hacia atrás, así que se busca por mitades.
function calcularSinActividadDesde(persona, monto, ahora = new Date(), diasMinimos = 0) {
  const alta = persona.fechaAlta ? new Date(persona.fechaAlta) : null;
  let tope = DIAS_MAX_BUSQUEDA_DESDE;
  if (alta && !Number.isNaN(alta.getTime())) {
    tope = Math.min(tope, Math.max(diasMinimos, Math.floor((ahora.getTime() - alta.getTime()) / MS_DIA_ALERTAS)));
  }
  if (_comprasDesde(persona.id, _fechaISODiasAtras(tope, ahora)) < monto) return _fechaISODiasAtras(tope, ahora);
  // menor: hasta aquí no llega; mayor: aquí sí llega.
  let menor = Math.min(diasMinimos, tope);
  let mayor = tope;
  while (mayor - menor > 1) {
    const medio = Math.floor((menor + mayor) / 2);
    if (_comprasDesde(persona.id, _fechaISODiasAtras(medio, ahora)) < monto) menor = medio; else mayor = medio;
  }
  return _fechaISODiasAtras(menor, ahora);
}

// Lista de la líder para Mi equipo: una entrada por cada línea que existe
// en su equipo (con cuántas personas tiene), y en las que ella eligió, las
// alertas ordenadas de la que lleva más tiempo a la que menos. No modifica
// ningún registro.
function calcularAlertasEquipoLider(liderId, { ahora = new Date() } = {}) {
  const lider = typeof obtenerPersonaPorId === 'function' ? obtenerPersonaPorId(liderId) : null;
  const preferencias = obtenerPreferenciasAlertasEquipo(lider);
  const { monto } = obtenerParametrosAlertaInactividad();
  const porLinea = new Map();

  const conNivel = typeof calcularDescendenciaPersona === 'function' ? calcularDescendenciaPersona(liderId).conNivel : [];
  conNivel.forEach(({ persona, nivel }) => {
    if (!persona || persona.estado === 'baja') return;
    if (!porLinea.has(nivel)) porLinea.set(nivel, { linea: nivel, personas: 0, elegida: preferencias.lineas.includes(nivel), alertas: [] });
    const entrada = porLinea.get(nivel);
    entrada.personas += 1;
    if (!entrada.elegida) return;
    if (!emprendedoraSinCompraMinima(persona, preferencias.dias, monto, ahora)) return;
    entrada.alertas.push({ persona, desde: calcularSinActividadDesde(persona, monto, ahora, preferencias.dias) });
  });

  const lineas = [...porLinea.values()].sort((a, b) => a.linea - b.linea);
  lineas.forEach(l => l.alertas.sort((a, b) => a.desde.localeCompare(b.desde) || nombreAlertas(a.persona).localeCompare(nombreAlertas(b.persona))));
  return { preferencias, monto, lineas };
}

function nombreAlertas(persona) {
  return typeof nombreCompletoPersona === 'function' ? nombreCompletoPersona(persona) : `${persona.nombre || ''} ${persona.apellidos || ''}`.trim();
}

// Cadena completa hacia arriba (hasta la raíz), con su línea: la líder
// directa es la línea 1 de esa líder, la de arriba la ve en su línea 2…
function _cadenaCompletaHaciaArriba(persona) {
  const cadena = [];
  const vistos = new Set([String(persona.id)]);
  let actual = persona;
  while (actual && actual.liderId && !vistos.has(String(actual.liderId))) {
    const lider = obtenerPersonaPorId(actual.liderId);
    if (!lider) break;
    vistos.add(String(lider.id));
    cadena.push({ lider, linea: cadena.length + 1 });
    actual = lider;
  }
  return cadena;
}

// ---------- Campanita (Admin) ----------

// Evalúa UNA persona y actualiza persona.alertaInactividad (no guarda —
// quien llama decide cuándo persistir). Devuelve true si hubo un cambio.
function evaluarAlertaInactividadPersona(persona, { notificar = true, ahora = new Date() } = {}) {

  if (!persona) return false;
  if (persona.tipo !== 'emprendedora' || persona.estado === 'baja') {
    if (!persona.alertaInactividad) return false;
    delete persona.alertaInactividad;
    return true;
  }
  if (typeof obtenerComprasLiquidadasPersonaDesde !== 'function' || typeof obtenerPersonaPorId !== 'function') return false;

  const { monto } = obtenerParametrosAlertaInactividad();
  const cadena = _cadenaCompletaHaciaArriba(persona);
  let cambio = false;

  // Marca vieja { desde }: con la regla anterior ya se había avisado a las
  // primeras 4 líderes hacia arriba — cuentan como avisadas.
  const marca = persona.alertaInactividad;
  if (marca && (typeof marca !== 'object' || !marca.avisadas || typeof marca.avisadas !== 'object')) {
    const desde = (marca && marca.desde) || ahora.toISOString();
    const avisadas = {};
    cadena.slice(0, NIVELES_ALERTA_INACTIVIDAD_UPLINE).forEach(({ lider }) => { avisadas[lider.id] = desde; });
    persona.alertaInactividad = { desde, avisadas };
    cambio = true;
  }

  // ¿Volvió a llegar al mínimo desde que se marcó?
  if (persona.alertaInactividad) {
    const desdeISO = String(persona.alertaInactividad.desde || '').slice(0, 10);
    const comprasDesdeMarca = desdeISO && _comprasDesde(persona.id, desdeISO) >= monto;
    const sigueCalificando = cadena.some(({ lider, linea }) => {
      const pref = obtenerPreferenciasAlertasEquipo(lider);
      return pref.lineas.includes(linea) && emprendedoraSinCompraMinima(persona, pref.dias, monto, ahora);
    });
    if (comprasDesdeMarca && !sigueCalificando) {
      const avisadas = persona.alertaInactividad.avisadas || {};
      delete persona.alertaInactividad;
      if (notificar) {
        Object.keys(avisadas).forEach(liderId => {
          const enCadena = cadena.find(c => String(c.lider.id) === String(liderId));
          _notificarLiderAlertaInactividad(persona, liderId, 'recuperada', { linea: enCadena ? enCadena.linea : null });
        });
      }
      return true;
    }
  }

  // Avisar a cada líder de la cadena a la que le aplica y aún no se avisó.
  const sinMinimoPorDias = {};
  cadena.forEach(({ lider, linea }) => {
    const pref = obtenerPreferenciasAlertasEquipo(lider);
    if (!pref.lineas.includes(linea)) return;
    const ya = persona.alertaInactividad && persona.alertaInactividad.avisadas && persona.alertaInactividad.avisadas[lider.id];
    if (ya) return;
    if (!(pref.dias in sinMinimoPorDias)) sinMinimoPorDias[pref.dias] = emprendedoraSinCompraMinima(persona, pref.dias, monto, ahora);
    if (!sinMinimoPorDias[pref.dias]) return;

    if (!persona.alertaInactividad) persona.alertaInactividad = { desde: ahora.toISOString(), avisadas: {} };
    persona.alertaInactividad.avisadas[lider.id] = ahora.toISOString();
    cambio = true;
    if (notificar) _notificarLiderAlertaInactividad(persona, lider.id, 'sin_actividad', { linea, dias: pref.dias, monto });
  });

  return cambio;

}

function textoAvisoAlertaInactividad(persona, tipo, { linea, dias, monto } = {}) {
  const nombre = nombreAlertas(persona);
  if (tipo === 'sin_actividad') {
    return `${nombre} (tu línea ${linea}) lleva ${dias} días sin llegar a la compra mínima ($${Number(monto).toLocaleString('es-MX')} MXN). Contáctala para ver cómo está.`;
  }
  return `${nombre}${linea ? ` (tu línea ${linea})` : ''} volvió a tener actividad — ya no necesita seguimiento por inactividad.`;
}

function _notificarLiderAlertaInactividad(persona, liderId, tipo, datos) {
  if (typeof agregarNotificacion !== 'function') return;
  const clave = tipo === 'sin_actividad' ? 'emprendedora_sin_actividad_detectada' : 'emprendedora_actividad_recuperada';
  if (typeof estaEventoNotifActivo === 'function' && !estaEventoNotifActivo(clave)) return;
  agregarNotificacion({
    texto: textoAvisoAlertaInactividad(persona, tipo, datos),
    link: 'equipo',
    paraId: liderId,
    rolDestino: 'emprendedora_lider',
    origen: 'emprendedora_lider'
  });
}

// Recorre TODAS las Emprendedoras y aplica evaluarAlertaInactividadPersona.
// La llama la campana de Admin (admin-comun.js), que es quien avisa y deja
// la marca guardada. Una Líder no puede guardar la marca en otras personas
// (las reglas solo le dejan escribir su propio registro): su lista de Mi
// equipo se calcula al vuelo con calcularAlertasEquipoLider.
// soloMostrar se conserva por compatibilidad: no avisa ni guarda.
function procesarAlertasInactividadTodas({ soloMostrar = false, ahora = new Date() } = {}) {

  if (typeof obtenerPersonas !== 'function') return false;

  const personas = obtenerPersonas();
  let huboCambios = false;

  personas.forEach(persona => {
    // soloMostrar trabaja sobre una copia: nunca deja marcas a medias en memoria.
    const objetivo = soloMostrar ? JSON.parse(JSON.stringify(persona)) : persona;
    if (evaluarAlertaInactividadPersona(objetivo, { notificar: !soloMostrar, ahora })) huboCambios = true;
  });

  if (huboCambios && !soloMostrar) guardarPersonas(personas);

  return huboCambios;

}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    DIAS_ALERTA_EQUIPO_OPCIONES,
    ALERTAS_EQUIPO_DEFECTO,
    normalizarPreferenciasAlertasEquipo,
    obtenerPreferenciasAlertasEquipo,
    guardarPreferenciasAlertasEquipo,
    emprendedoraSinCompraMinima,
    calcularSinActividadDesde,
    calcularAlertasEquipoLider,
    evaluarAlertaInactividadPersona,
    procesarAlertasInactividadTodas,
    textoAvisoAlertaInactividad
  };
}
