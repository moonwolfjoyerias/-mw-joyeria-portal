// MW JOYERÍA — Solicitudes de inscripción de nuevas Emprendedoras
//
// Regla principal: tanto Emprendedoras como Líderes pueden solicitar la
// inscripción de una nueva persona. Al aprobar, Administración crea una
// cuenta que SIEMPRE nace como Emprendedora, y el solicitante (sin
// importar si es Emprendedora o Líder) queda registrado como su líder
// directa — nunca se crea una cuenta nueva para el solicitante.
//
// Reutiliza (no duplica):
// - js/personas-ejemplo.js — registro de cuentas (crearPersonaEjemplo,
//   obtenerPersonas/guardarPersonas, existePersonaConCorreoOTelefono).
// - js/auditoria-modelo.js — registrarAuditoria (misma bitácora que ya
//   usan Staff/Encargado/Admin, no se crea un sistema de auditoría aparte).
// - js/notificaciones-modelo.js — agregarNotificacion (extiende la
//   campana de notificaciones existente).
//
// FASE 2 (Firebase): este es el primer módulo migrado al patrón de
// repositorio dual que describe AUDITORIA-FIREBASE.md (sección G.1).
// Todas las funciones públicas son ahora async: si js/firebase-init.js
// dejó `dbFirestore` con valor (MODO_DEMO=false + config real), leen y
// escriben en la colección "solicitudesInscripcion" de Firestore; si no,
// siguen funcionando exactamente igual que antes sobre localStorage —
// mismo comportamiento en modo demo, cero regresión.
//
// auditoria-modelo.js y notificaciones-modelo.js TODAVÍA no están
// migrados. Personas (crearPersonaEjemplo/obtenerPersonas/guardarPersonas)
// sí — ver js/personas-firestore-sync.js — así que aprobarSolicitud()
// también crea el acceso real de Firebase Auth de la nueva Emprendedora
// (crearAccesoFirebaseParaPersona) antes de agregarla al registro.

const SOLICITUDES_STORAGE_KEY = 'mw-solicitudes-inscripcion-v1';
const SOLICITUDES_COLECCION_FIRESTORE = 'solicitudesInscripcion';

// Umbral de la señal de "riesgo de equipo inflado" que usa
// crearSolicitudInscripcionPublica — ver su comentario. Nunca bloquea
// el envío, solo marca la solicitud para que Staff/Admin la revise con
// más cuidado.
const RIESGO_EQUIPO_INFLADO_TOPE = 3;
const RIESGO_EQUIPO_INFLADO_DIAS = 7;

const ESTADOS_SOLICITUD = {
  pendiente: 'Pendiente',
  aprobada: 'Aprobada',
  rechazada: 'Rechazada'
};

// ============================================================
// ALMACENAMIENTO — respaldo local (localStorage)
// ============================================================

function obtenerSolicitudesLocal() {
  try {
    const guardadas = JSON.parse(localStorage.getItem(SOLICITUDES_STORAGE_KEY));
    if (Array.isArray(guardadas)) return guardadas;
  } catch (error) {
    // sigue abajo
  }
  return [];
}

function guardarSolicitudesLocal(lista) {
  localStorage.setItem(SOLICITUDES_STORAGE_KEY, JSON.stringify(lista));
}

// ============================================================
// ALMACENAMIENTO — repositorio (Firestore o localStorage)
// ============================================================

// Convierte un doc de Firestore al mismo shape que ya usa toda la
// interfaz (con "id" incluido, y fechaSolicitud/fechaRevision como ISO
// string igual que produce localStorage) — así ningún renderizador tiene
// que distinguir de dónde vino el dato.
function solicitudDesdeDocFirestore(doc) {
  const datos = doc.data();
  return {
    ...datos,
    id: doc.id,
    fechaSolicitud: datos.fechaSolicitud?.toDate ? datos.fechaSolicitud.toDate().toISOString() : datos.fechaSolicitud,
    fechaRevision: datos.fechaRevision?.toDate ? datos.fechaRevision.toDate().toISOString() : (datos.fechaRevision || null)
  };
}

async function obtenerSolicitudes() {
  if (dbFirestore) {
    const snap = await dbFirestore.collection(SOLICITUDES_COLECCION_FIRESTORE).orderBy('fechaSolicitud', 'desc').get();
    return snap.docs.map(solicitudDesdeDocFirestore);
  }
  return obtenerSolicitudesLocal();
}

async function obtenerSolicitudPorId(id) {
  if (dbFirestore) {
    const doc = await dbFirestore.collection(SOLICITUDES_COLECCION_FIRESTORE).doc(id).get();
    return doc.exists ? solicitudDesdeDocFirestore(doc) : null;
  }
  return obtenerSolicitudesLocal().find(s => s.id === id) || null;
}

// Vista del solicitante: solo sus propias solicitudes (sección 5 y 15
// del documento de requisitos — nunca las de otra persona).
//
// BUG reportado tras lanzar a producción ("no se envían las solicitudes
// de inscripción"): la solicitud SÍ se creaba en Firestore, pero el
// where+orderBy en campos distintos de abajo exige un índice compuesto
// que este proyecto no tiene creado — reventaba con una excepción no
// capturada justo después de crear la solicitud (ver enviarNuevaSolicitud
// en solicitudes-ui.js), antes de poder mostrar el toast de confirmación,
// así que parecía que nunca se había enviado. Mismo fix que ya se aplicó
// en solicitudes-eventos-modelo.js: quitar el orderBy de Firestore y
// ordenar en el cliente.
async function obtenerSolicitudesDe(solicitanteId) {
  if (dbFirestore) {
    const snap = await dbFirestore.collection(SOLICITUDES_COLECCION_FIRESTORE)
      .where('solicitanteId', '==', solicitanteId)
      .get();
    return snap.docs.map(solicitudDesdeDocFirestore)
      .sort((a, b) => b.fechaSolicitud.localeCompare(a.fechaSolicitud));
  }
  return obtenerSolicitudesLocal()
    .filter(s => s.solicitanteId === solicitanteId)
    .sort((a, b) => b.fechaSolicitud.localeCompare(a.fechaSolicitud));
}

// En vivo (convivencia con BRILLO MW, que también aprueba y rechaza
// solicitudes): avisa cada vez que cambia algo en solicitudes de
// inscripción o de evento, para que la lista se vuelva a pintar sola.
// Si la escucha falla, la pantalla sigue como antes.
function escucharSolicitudesEnVivo(alCambiar) {
  if (!dbFirestore) return;
  const primera = { inscripcion: true, evento: true };
  const avisar = clave => () => {
    // La primera respuesta de cada escucha es lo que ya se pintó al cargar.
    if (primera[clave]) { primera[clave] = false; return; }
    alCambiar();
  };
  dbFirestore.collection(SOLICITUDES_COLECCION_FIRESTORE).onSnapshot(avisar('inscripcion'), () => {});
  if (typeof SOLICITUDES_EVENTOS_COLECCION_FIRESTORE !== 'undefined') {
    dbFirestore.collection(SOLICITUDES_EVENTOS_COLECCION_FIRESTORE).onSnapshot(avisar('evento'), () => {});
  }
}

// ============================================================
// VALIDACIÓN Y CREACIÓN
// ============================================================

function correoValido(correo) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(correo || '').trim());
}

// usuario.rol === 'emprendedora' || usuario.rol === 'lider' — NUNCA
// solo 'lider'. Este es el caso obligatorio de la Sección 21: una
// Emprendedora también puede invitar.
function puedeSolicitarInscripcion(rol) {
  return rol === 'emprendedora' || rol === 'lider';
}

// WhatsApp a 10 dígitos de México (quita espacios, signos y +52 / 52 / 521).
function telefonoSolicitud10(texto) {
  let d = String(texto || '').replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('521')) d = d.slice(3);
  else if (d.length === 12 && d.startsWith('52')) d = d.slice(2);
  return d;
}

// ¿Lo tiene otra persona o una solicitud pendiente? Pregunta al servidor
// (telefonoDisponible), que sí ve a todas aunque esta sesión no las cargue.
async function telefonoRepetidoEnMW(telefono) {
  if (typeof telefonoDisponibleMW !== 'function') return false;
  return (await telefonoDisponibleMW(telefono)) === false;
}

const MENSAJE_TELEFONO_REPETIDO = 'Ese número ya está registrado en MW. Si es correcto, escríbenos al 444 810 0805.';

async function crearSolicitudInscripcion({ solicitanteId, solicitanteNombre, solicitanteRol, nombreCompleto, telefono, correo, ineFrenteUrl, viveEnSLP }) {

  if (!puedeSolicitarInscripcion(solicitanteRol)) {
    return { ok: false, error: 'Tu cuenta no tiene permiso para enviar solicitudes de inscripción.' };
  }

  nombreCompleto = String(nombreCompleto || '').trim();
  telefono = String(telefono || '').trim();
  correo = String(correo || '').trim();

  if (!nombreCompleto) return { ok: false, error: 'Escribe el nombre completo de la persona.' };
  if (!telefono) return { ok: false, error: 'Escribe su número de celular.' };
  telefono = telefonoSolicitud10(telefono);
  if (telefono.length !== 10) return { ok: false, error: 'El celular debe tener 10 dígitos (sin el +52).' };
  if (!correoValido(correo)) return { ok: false, error: 'Escribe un correo electrónico válido.' };
  if (typeof viveEnSLP !== 'boolean') return { ok: false, error: 'Indica si la persona vive en el municipio de San Luis Potosí o zonas cercanas.' };
  // La foto de la INE es opcional (pedido del equipo).

  const telefonoNorm = telefono;
  const correoNorm = correo.toLowerCase();

  // Una Emprendedora/Líder solo puede leer las solicitudes que ella envió
  // (firestore.rules); los duplicados contra las de otras personas los
  // marca Admin al revisarla (revisarSolicitudPublica, abajo).
  let solicitudesExistentes = [];
  try {
    solicitudesExistentes = await obtenerSolicitudes();
  } catch (error) {
    solicitudesExistentes = [];
  }
  const yaPendiente = solicitudesExistentes.some(s =>
    s.estado === 'pendiente' &&
    (s.correo.toLowerCase() === correoNorm || telefonoSolicitud10(s.telefono) === telefonoNorm)
  );
  if (yaPendiente) {
    return { ok: false, error: 'Ya existe una solicitud pendiente para esta persona (mismo correo o teléfono).' };
  }

  if (await telefonoRepetidoEnMW(telefono)) {
    return { ok: false, error: MENSAJE_TELEFONO_REPETIDO };
  }

  if (typeof existePersonaConCorreoOTelefono === 'function' && existePersonaConCorreoOTelefono(correo, telefono)) {
    return { ok: false, error: 'Ya existe una cuenta registrada con ese correo o teléfono.' };
  }

  const datosSolicitud = {
    solicitanteId,
    solicitanteNombre,
    solicitanteRol,

    nombreCompleto,
    telefono,
    correo,
    ineFrenteUrl: ineFrenteUrl || null,
    viveEnSLP,

    estado: 'pendiente',

    revisadoPor: null,
    fechaRevision: null,

    motivoRechazo: null,

    emprendedoraCreadaId: null,
    credenciales: null
  };

  let solicitud;

  if (dbFirestore) {
    const docRef = await dbFirestore.collection(SOLICITUDES_COLECCION_FIRESTORE).add({
      ...datosSolicitud,
      fechaSolicitud: firebase.firestore.FieldValue.serverTimestamp()
    });
    // Marca de tiempo optimista solo para pintar de inmediato en pantalla
    // — la autoritativa es el serverTimestamp() que ya quedó guardado.
    solicitud = { ...datosSolicitud, id: docRef.id, fechaSolicitud: new Date().toISOString() };
  } else {
    solicitud = { ...datosSolicitud, id: `SOL-${Date.now()}`, fechaSolicitud: new Date().toISOString() };
    const solicitudes = obtenerSolicitudesLocal();
    solicitudes.unshift(solicitud);
    guardarSolicitudesLocal(solicitudes);
  }

  if (typeof agregarNotificacion === 'function' && (typeof estaEventoNotifActivo !== 'function' || estaEventoNotifActivo('solicitud_creada'))) {
    agregarNotificacion({
      texto: `${solicitanteNombre} hizo una solicitud de inscripción para ${nombreCompleto}. Revísala.`,
      link: `admin-solicitudes.html?solicitud=${solicitud.id}`,
      paraId: 'admin01',
      rolDestino: 'admin',
      origen: 'emprendedora_lider'
    });
  }

  return { ok: true, solicitud };

}

// FEAT-09 pedida tras lanzar a producción: botón "Inscribirse" en
// login.html, para que alguien SIN cuenta todavía se registre ella
// misma — a diferencia de crearSolicitudInscripcion (siempre disparada
// por una Emprendedora/Líder YA con cuenta, refiriendo a otra persona),
// aquí quien llena el formulario ES la persona que se quiere inscribir.
// Por eso solicitanteId queda null (nunca existió una cuenta/sesión real
// de por medio) y "líder" es un nombre libre que ella misma escribe, sin
// verificar contra ninguna cuenta — Admin lo revisa en Solicitudes y, si
// aprueba, usa "Cambiar líder directo" (Emprendedoras/Líderes) para
// asignar al líder real si corresponde. Ver js/registro-publico.js
// (login.html) para el formulario de 2 pasos que llama a esto.
//
// Decisión de negocio: esta solicitud (origen "publico") ya NO pide
// identificación oficial (INE) — a diferencia de crearSolicitudInscripcion
// (invitación hecha por una cuenta YA existente), que sigue
// requiriéndola sin cambios. Sin esa verificación de identidad, nada
// impide que una sola persona mande varias solicitudes (nombres
// distintos, mismo teléfono/correo reciclado con variaciones) indicando
// siempre a la misma líder, para inflarle el equipo — ver el marcado de
// riesgoEquipoInflado más abajo.
async function crearSolicitudInscripcionPublica({ nombreCompleto, telefono, correo, liderIndicado, viveEnSLP }) {

  nombreCompleto = String(nombreCompleto || '').trim();
  telefono = String(telefono || '').trim();
  correo = String(correo || '').trim();
  liderIndicado = String(liderIndicado || '').trim();

  if (!nombreCompleto) return { ok: false, error: 'Escribe tu nombre completo.' };
  if (!telefono) return { ok: false, error: 'Escribe tu número de celular.' };
  telefono = telefonoSolicitud10(telefono);
  if (telefono.length !== 10) return { ok: false, error: 'Tu celular debe tener 10 dígitos (sin el +52).' };
  if (!correoValido(correo)) return { ok: false, error: 'Escribe un correo electrónico válido.' };
  if (typeof viveEnSLP !== 'boolean') return { ok: false, error: 'Indica si vives en el municipio de San Luis Potosí o zonas cercanas.' };

  const telefonoNorm = telefono;
  const correoNorm = correo.toLowerCase();

  // Con Firebase real, quien se inscribe usa una sesión anónima que ya no
  // puede leer las solicitudes de otras personas (ver firestore.rules); en
  // ese caso los duplicados y el "riesgo de equipo inflado" los marca
  // Admin al revisarla (revisarSolicitudPublica, abajo).
  let solicitudesExistentes = [];
  try {
    solicitudesExistentes = await obtenerSolicitudes();
  } catch (error) {
    solicitudesExistentes = [];
  }
  const yaPendiente = solicitudesExistentes.some(s =>
    s.estado === 'pendiente' &&
    (s.correo.toLowerCase() === correoNorm || telefonoSolicitud10(s.telefono) === telefonoNorm)
  );
  if (yaPendiente) {
    return { ok: false, error: 'Ya existe una solicitud pendiente con este correo o teléfono.' };
  }

  if (await telefonoRepetidoEnMW(telefono)) {
    return { ok: false, error: MENSAJE_TELEFONO_REPETIDO };
  }

  if (typeof existePersonaConCorreoOTelefono === 'function' && existePersonaConCorreoOTelefono(correo, telefono)) {
    return { ok: false, error: 'Ya existe una cuenta registrada con ese correo o teléfono.' };
  }

  // Señal de riesgo (nunca bloquea — una líder real también puede
  // reclutar a varias personas de golpe): si ya hay
  // RIESGO_EQUIPO_INFLADO_TOPE o más solicitudes públicas recientes
  // (pendientes, o aprobadas en los últimos RIESGO_EQUIPO_INFLADO_DIAS
  // días) indicando a esta MISMA líder, se marca para que Staff/Admin
  // lo vea resaltado al revisar y decida si investiga (ver
  // admin-solicitudes.js) — ej. llamarle por teléfono a cada una antes
  // de aprobar todas de un jalón.
  let riesgoEquipoInflado = false;
  let riesgoEquipoInfladoConteo = null;
  const liderNorm = liderIndicado.toLowerCase();
  if (liderNorm) {
    const limiteFecha = Date.now() - RIESGO_EQUIPO_INFLADO_DIAS * 24 * 60 * 60 * 1000;
    const relacionadas = solicitudesExistentes.filter(s =>
      s.origen === 'publico' &&
      String(s.liderIndicado || '').trim().toLowerCase() === liderNorm &&
      (s.estado === 'pendiente' || (s.estado === 'aprobada' && new Date(s.fechaRevision || s.fechaSolicitud).getTime() >= limiteFecha))
    );
    const conteo = relacionadas.length + 1; // +1 por esta misma solicitud nueva
    if (conteo >= RIESGO_EQUIPO_INFLADO_TOPE) {
      riesgoEquipoInflado = true;
      riesgoEquipoInfladoConteo = conteo;
    }
  }

  const datosSolicitud = {
    solicitanteId: null,
    solicitanteNombre: nombreCompleto,
    solicitanteRol: null,
    origen: 'publico',
    liderIndicado: liderIndicado || null,

    nombreCompleto,
    telefono,
    correo,
    viveEnSLP,

    riesgoEquipoInflado,
    riesgoEquipoInfladoConteo,

    estado: 'pendiente',

    revisadoPor: null,
    fechaRevision: null,

    motivoRechazo: null,

    emprendedoraCreadaId: null,
    credenciales: null
  };

  let solicitud;

  if (dbFirestore) {
    const docRef = await dbFirestore.collection(SOLICITUDES_COLECCION_FIRESTORE).add({
      ...datosSolicitud,
      fechaSolicitud: firebase.firestore.FieldValue.serverTimestamp()
    });
    solicitud = { ...datosSolicitud, id: docRef.id, fechaSolicitud: new Date().toISOString() };
  } else {
    solicitud = { ...datosSolicitud, id: `SOL-${Date.now()}`, fechaSolicitud: new Date().toISOString() };
    const solicitudes = obtenerSolicitudesLocal();
    solicitudes.unshift(solicitud);
    guardarSolicitudesLocal(solicitudes);
  }

  // agregarNotificacionDirecta (no agregarNotificacion): esta función
  // corre en login.html, sin sesión hasta hace un instante — ver su
  // comentario en notificaciones-modelo.js.
  if (typeof agregarNotificacionDirecta === 'function' && (typeof estaEventoNotifActivo !== 'function' || estaEventoNotifActivo('solicitud_creada'))) {
    // Si el aviso no se pudo crear, la solicitud ya quedó guardada: Admin la ve en Solicitudes.
    await agregarNotificacionDirecta({
      texto: `${nombreCompleto} se registró directamente desde el sitio${liderIndicado ? ` — indicó que su líder es "${liderIndicado}"` : ' — no indicó líder'}. ${riesgoEquipoInflado ? `⚠️ Ya hay ${riesgoEquipoInfladoConteo} solicitudes recientes indicando a esta misma líder — revísala con cuidado.` : 'Revisa su solicitud.'}`,
      link: `admin-solicitudes.html?solicitud=${solicitud.id}`,
      paraId: 'admin01',
      rolDestino: 'admin',
      origen: 'emprendedora_lider'
    });
  }

  return { ok: true, solicitud };

}

// Lo que quien envía la solicitud ya no puede revisar por su cuenta (no
// puede leer las solicitudes de otras personas): Admin lo ve al revisarla.
// Mismas reglas que crearSolicitudInscripcion/crearSolicitudInscripcionPublica.
function revisarSolicitudPublica(solicitud, todas) {
  const correoNorm = String(solicitud.correo || '').trim().toLowerCase();
  const telefonoNorm = telefonoSolicitud10(solicitud.telefono);
  const otras = todas.filter(s => s.id !== solicitud.id);
  let duplicada = null;
  if (solicitud.estado === 'pendiente') {
    if (otras.some(s => s.estado === 'pendiente' && ((correoNorm && String(s.correo || '').trim().toLowerCase() === correoNorm) || (telefonoNorm && telefonoSolicitud10(s.telefono) === telefonoNorm)))) {
      duplicada = 'Hay otra solicitud pendiente con este correo o teléfono.';
    } else if (typeof existePersonaConCorreoOTelefono === 'function' && existePersonaConCorreoOTelefono(solicitud.correo, solicitud.telefono)) {
      duplicada = 'Ya existe una cuenta registrada con este correo o teléfono.';
    }
  }
  if (solicitud.origen !== 'publico') return { riesgo: false, conteo: null, duplicada };
  const liderNorm = String(solicitud.liderIndicado || '').trim().toLowerCase();
  let conteo = null;
  if (liderNorm) {
    const referencia = new Date(solicitud.fechaSolicitud || Date.now()).getTime();
    const limiteFecha = referencia - RIESGO_EQUIPO_INFLADO_DIAS * 24 * 60 * 60 * 1000;
    const relacionadas = otras.filter(s =>
      s.origen === 'publico' &&
      String(s.liderIndicado || '').trim().toLowerCase() === liderNorm &&
      new Date(s.fechaSolicitud).getTime() <= referencia &&
      (s.estado === 'pendiente' || (s.estado === 'aprobada' && new Date(s.fechaRevision || s.fechaSolicitud).getTime() >= limiteFecha))
    );
    conteo = relacionadas.length + 1;
  }
  const riesgo = Boolean(solicitud.riesgoEquipoInflado) || (conteo !== null && conteo >= RIESGO_EQUIPO_INFLADO_TOPE);
  return { riesgo, conteo: solicitud.riesgoEquipoInfladoConteo || conteo, duplicada };
}

// ============================================================
// GENERACIÓN DE CUENTA (usuario + contraseña temporal)
// ============================================================

// Iniciales de cada palabra del nombre completo, en mayúsculas.
// "María Concepción Sánchez Cruz" → "MCSC"
function generarIniciales(nombreCompleto) {
  return String(nombreCompleto || '')
    .trim()
    .split(/\s+/)
    .map(palabra => palabra.charAt(0).toUpperCase())
    .join('');
}

// Usuario = "MW" + número de cuenta secuencial (4 dígitos, como los que
// ya existen: MW0001, MW0005...). Nunca repite uno ya usado, ni entre
// cuentas existentes ni entre solicitudes ya aprobadas.
async function generarNumeroCuentaDisponible() {

  const personas = (typeof obtenerPersonas === 'function') ? obtenerPersonas() : [];
  const solicitudes = await obtenerSolicitudes();
  const usuariosExistentes = new Set(
    personas.map(p => p.usuario).concat(
      solicitudes
        .filter(s => s.credenciales?.usuario)
        .map(s => s.credenciales.usuario)
    )
  );

  const numeros = Array.from(usuariosExistentes)
    .map(u => parseInt(String(u).replace(/^MW/i, ''), 10))
    .filter(n => !Number.isNaN(n));

  let siguiente = (numeros.length ? Math.max(...numeros) : 0) + 1;
  let numeroCuenta = String(siguiente).padStart(4, '0');

  while (usuariosExistentes.has(`MW${numeroCuenta}`)) {
    siguiente += 1;
    numeroCuenta = String(siguiente).padStart(4, '0');
  }

  return numeroCuenta;

}

// Contraseña temporal = usuario + iniciales de la nueva Emprendedora.
// Ejemplo: usuario MW0023, nombre "María Concepción Sánchez Cruz" →
// contraseña temporal MW0023MCSC.
async function generarCredenciales(nombreCompleto) {
  const numeroCuenta = await generarNumeroCuentaDisponible();
  const usuario = `MW${numeroCuenta}`;
  const iniciales = generarIniciales(nombreCompleto);
  const passwordTemporal = `${usuario}${iniciales}`;
  return { numeroCuenta, usuario, passwordTemporal };
}

// ============================================================
// APROBAR / RECHAZAR (Administración)
// ============================================================

// liderId (opcional): la líder que se eligió al aprobar ("¿Debajo de quién
// queda?"). undefined = como antes (el solicitante, o sin líder si se
// registró ella misma).
// Líder por omisión (BRILLO → Emprendedoras y Líderes): brilloConfig/plan.liderPorOmision.
async function liderPorOmisionSolicitud() {
  try {
    if (typeof dbFirestore === 'undefined' || !dbFirestore) return null;
    const d = await dbFirestore.collection('brilloConfig').doc('plan').get();
    return d.exists ? (d.data().liderPorOmision || null) : null;
  } catch (e) { return null; }
}

async function aprobarSolicitud(solicitudId, { adminId, adminNombre, liderId }) {

  const solicitud = await obtenerSolicitudPorId(solicitudId);

  if (!solicitud) return { ok: false, error: 'La solicitud no existe.' };
  if (solicitud.estado !== 'pendiente') {
    return { ok: false, error: 'Esta solicitud ya fue resuelta y no puede aprobarse de nuevo.' };
  }

  // Antes de crear la cuenta, se vuelve a verificar que no exista ya
  // una con el mismo correo o teléfono (pudo registrarse después de
  // enviada la solicitud).
  if (typeof existePersonaConCorreoOTelefono === 'function' && existePersonaConCorreoOTelefono(solicitud.correo, solicitud.telefono)) {
    return { ok: false, error: 'Ya existe una cuenta con ese correo o teléfono. No se puede aprobar esta solicitud.' };
  }

  const credenciales = await generarCredenciales(solicitud.nombreCompleto);

  const partesNombre = solicitud.nombreCompleto.trim().split(/\s+/);
  const nombre = partesNombre[0] || solicitud.nombreCompleto;
  const apellidos = partesNombre.slice(1).join(' ');

  // personas-ejemplo.js todavía no está migrado a Firestore (ver
  // comentario de cabecera): la nueva Emprendedora se crea aquí en
  // localStorage sin importar dónde vive la solicitud.
  const nuevaPersona = crearPersonaEjemplo({
    id: `persona-${Date.now()}`,
    nombre,
    apellidos,
    tipo: 'emprendedora', // SIEMPRE Emprendedora, aunque el solicitante sea Líder
    // Si contestó que NO vive en San Luis Potosí o zonas cercanas, la
    // cuenta nace foránea (5 días de apartado, envío gratis desde $4,000).
    categoria: solicitud.viveEnSLP === false ? 'foranea' : 'normal',
    viveEnSLP: typeof solicitud.viveEnSLP === 'boolean' ? solicitud.viveEnSLP : null,
    estado: 'activa',
    telefono: solicitud.telefono,
    correo: solicitud.correo,
    usuario: credenciales.usuario,
    password: credenciales.passwordTemporal,
    numeroCuenta: credenciales.numeroCuenta,
    fechaAlta: new Date().toISOString(),
    // el solicitante queda como su líder directa; sin nadie, la líder por omisión que eligió Admin en BRILLO
    liderId: (liderId !== undefined ? liderId : solicitud.solicitanteId) || await liderPorOmisionSolicitud(),
    invitadaPor: solicitud.solicitanteId || liderId || null
  });

  // Sin esto, la cuenta solo quedaba en el localStorage de este
  // dispositivo (ver js/personas-firestore-sync.js). Si falla, no se
  // crea nada local a medias — igual que ya hace crearCuentaInterna.
  if (typeof crearAccesoFirebaseParaPersona === 'function') {
    try {
      await crearAccesoFirebaseParaPersona(nuevaPersona, credenciales.passwordTemporal);
    } catch (error) {
      if (error && error.code === 'auth/email-already-in-use') {
        return { ok: false, error: `El usuario "${credenciales.usuario}" ya se usó antes para una cuenta real y no se puede reutilizar todavía. Vuelve a intentar la aprobación (se generará otro usuario).` };
      }
      return { ok: false, error: 'No se pudo crear el acceso real: ' + (error && error.message ? error.message : 'error desconocido') };
    }
  }

  const personas = (typeof obtenerPersonas === 'function') ? obtenerPersonas() : [];
  personas.push(nuevaPersona);
  if (typeof guardarPersonas === 'function') guardarPersonas(personas);

  const cambios = {
    estado: 'aprobada',
    revisadoPor: adminId,
    fechaRevision: new Date().toISOString(),
    emprendedoraCreadaId: nuevaPersona.id,
    credenciales
  };

  if (dbFirestore) {
    await dbFirestore.collection(SOLICITUDES_COLECCION_FIRESTORE).doc(solicitudId).update(cambios);
  } else {
    const solicitudes = obtenerSolicitudesLocal();
    const solicitudLocal = solicitudes.find(s => s.id === solicitudId);
    if (solicitudLocal) Object.assign(solicitudLocal, cambios);
    guardarSolicitudesLocal(solicitudes);
  }

  Object.assign(solicitud, cambios);

  if (typeof registrarAuditoria === 'function') {
    registrarAuditoria({
      usuarioId: adminId,
      usuarioNombre: adminNombre,
      rol: 'admin',
      modulo: 'solicitudes',
      accion: 'aprobacion',
      descripcion: solicitud.origen === 'publico'
        ? `Solicitud de "${solicitud.nombreCompleto}" (autoregistro) aprobada — cuenta ${credenciales.usuario} creada, sin líder asignada todavía${solicitud.liderIndicado ? ` (indicó como líder a "${solicitud.liderIndicado}", sin verificar)` : ''}`
        : `Solicitud de "${solicitud.nombreCompleto}" aprobada — cuenta ${credenciales.usuario} creada, líder directa: ${solicitud.solicitanteNombre}`
    });
  }

  // FEAT-09: una solicitud de autoregistro (origen 'publico', ver
  // crearSolicitudInscripcionPublica) nunca tiene solicitanteId — quien
  // la llenó todavía no tenía ninguna cuenta en el portal, así que no
  // hay a quién avisarle aquí (y un paraId vacío haría que CUALQUIER
  // Emprendedora/Líder viera este aviso, ver obtenerNotificacionesPorRol
  // en notificaciones-modelo.js).
  if (solicitud.solicitanteId && typeof agregarNotificacion === 'function' && (typeof estaEventoNotifActivo !== 'function' || estaEventoNotifActivo('solicitud_aprobada'))) {
    agregarNotificacion({
      texto: `Solicitud aprobada: la solicitud para inscribir a ${solicitud.nombreCompleto} fue aprobada. La nueva Emprendedora ya tiene una cuenta y ha sido agregada a tu equipo.`,
      link: 'cuenta',
      paraId: solicitud.solicitanteId,
      rolDestino: 'emprendedora_lider'
    });
  }

  return { ok: true, solicitud, persona: nuevaPersona, credenciales };

}

async function rechazarSolicitud(solicitudId, { adminId, adminNombre, motivo }) {

  motivo = String(motivo || '').trim();
  if (!motivo) return { ok: false, error: 'Escribe el motivo del rechazo.' };

  const solicitud = await obtenerSolicitudPorId(solicitudId);

  if (!solicitud) return { ok: false, error: 'La solicitud no existe.' };
  if (solicitud.estado !== 'pendiente') {
    return { ok: false, error: 'Esta solicitud ya fue resuelta y no puede rechazarse.' };
  }

  const cambios = {
    estado: 'rechazada',
    revisadoPor: adminId,
    fechaRevision: new Date().toISOString(),
    motivoRechazo: motivo
  };

  if (dbFirestore) {
    await dbFirestore.collection(SOLICITUDES_COLECCION_FIRESTORE).doc(solicitudId).update(cambios);
  } else {
    const solicitudes = obtenerSolicitudesLocal();
    const solicitudLocal = solicitudes.find(s => s.id === solicitudId);
    if (solicitudLocal) Object.assign(solicitudLocal, cambios);
    guardarSolicitudesLocal(solicitudes);
  }

  Object.assign(solicitud, cambios);

  if (typeof registrarAuditoria === 'function') {
    registrarAuditoria({
      usuarioId: adminId,
      usuarioNombre: adminNombre,
      rol: 'admin',
      modulo: 'solicitudes',
      accion: 'rechazo',
      descripcion: `Solicitud de "${solicitud.nombreCompleto}" rechazada. Motivo: ${motivo}`
    });
  }

  // Mismo motivo que en aprobarSolicitud: una solicitud de autoregistro
  // (origen 'publico') no tiene solicitanteId — no hay una cuenta del
  // portal a la que avisarle.
  if (solicitud.solicitanteId && typeof agregarNotificacion === 'function' && (typeof estaEventoNotifActivo !== 'function' || estaEventoNotifActivo('solicitud_rechazada'))) {
    agregarNotificacion({
      texto: `Solicitud rechazada: la solicitud para inscribir a ${solicitud.nombreCompleto} fue rechazada. Motivo: ${motivo}`,
      link: 'cuenta',
      paraId: solicitud.solicitanteId,
      rolDestino: 'emprendedora_lider'
    });
  }

  return { ok: true, solicitud };

}
