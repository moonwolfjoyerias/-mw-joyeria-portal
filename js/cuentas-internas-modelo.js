// MW JOYERÍA — Cuentas internas (Staff / Encargado / Admin)
//
// Antes de este archivo, cada módulo (Apartados, Catálogo, Lista de
// deseos, Mi cuenta/Nómina, Calendario) tenía su PROPIA lista de
// usuario+contraseña de ejemplo, copiada a mano 5 veces con pequeñas
// diferencias entre sí, solo para volver a pedir credenciales antes de
// una acción sensible (ver PERSONAL_EJEMPLO, STAFF_USUARIOS_EJEMPLO x2,
// PERSONAL_STAFF_EJEMPLO, CALENDARIO_USUARIOS_EJEMPLO).
//
// Este archivo es el registro ÚNICO de cuentas internas que Admin
// puede administrar (crear, eliminar, ver/restablecer contraseña)
// desde Configuración → Usuarios y permisos → Cuentas. Las 5 listas
// anteriores NO se tocaron (para no romper nada que ya funcionaba),
// pero los puntos donde se usan ahora TAMBIÉN aceptan cualquier cuenta
// que exista aquí — así una cuenta creada desde Configuración sí sirve
// para iniciar sesión/reautorizar en Apartados, Catálogo, etc.
//
// ⚠️ TEMPORAL: localStorage simula la base de datos / Firestore.
//
// ⚠️ LÍMITE DE SEGURIDAD CONOCIDO: las contraseñas se guardan en texto
// plano porque el admin pidió poder "verlas" para recuperarlas si
// alguien las olvida. Esto es aceptable ÚNICAMENTE porque no existe
// todavía un backend real — en producción, con Firebase Auth, esto se
// reemplaza por un flujo de "restablecer contraseña" (nunca "ver la
// contraseña actual"), y las contraseñas nunca deberían quedar en
// texto plano en ningún almacenamiento persistente real.
//
// FASE 2 (Firebase): si hay Firebase real conectado (dbFirestore +
// authFirebase), crearCuentaInterna/desactivarCuentaInterna/
// activarCuentaInterna/eliminarCuentaInterna TAMBIÉN crean/actualizan
// el acceso real en Firebase Auth + el perfil en Firestore
// (users/{uid}) — ver crearUsuarioFirebaseSinPerderSesion en
// js/auth-service.js. El campo `firebaseUid` en el registro local
// enlaza ambos lados. Si no hay Firebase configurado, todo sigue
// funcionando 100% en localStorage como hasta ahora.
//
// restablecerPasswordCuentaInterna cambia la contraseña real de una
// cuenta ya creada en Firebase Auth con la función de servidor
// cambiarPasswordCuenta (functions/index.js, plan Blaze) — el
// navegador por sí solo no puede cambiar la contraseña de otra cuenta.

const CUENTAS_INTERNAS_STORAGE_KEY = 'mw-cuentas-internas-v1';

const ROLES_CUENTA_INTERNA = { staff: 'Staff', encargado: 'Encargado', admin: 'Admin' };

// Encargado (antes "RH") es de cuenta INDIVIDUAL — cada persona tiene su
// propio usuario/contraseña, a diferencia de Staff (cuenta compartida
// entre varias colaboradoras, con mini-login aparte para identificarse
// en acciones puntuales — ver js/staff-actividad-staff.js). Por eso cada
// cuenta de Encargado tiene su propio objeto `permisos`: qué módulos
// puede usar. Todos los módulos vienen habilitados por default salvo
// Nómina — Admin decide caso por caso quién sí la maneja. Staff/Admin no
// usan este campo (Staff no tiene módulos restringibles por cuenta;
// Admin siempre tiene acceso completo).
const MODULOS_PERMISO_ENCARGADO = {
  nomina: 'Nómina',
  actividadesStaff: 'Actividades del Staff',
  catalogo: 'Catálogo',
  apartados: 'Pedidos',
  listaDeseos: 'Lista de deseos',
  calendario: 'Calendario',
  actividad: 'Actividad'
};

function permisosEncargadoPorDefecto(overrides = {}) {
  return {
    nomina: false,
    actividadesStaff: true,
    catalogo: true,
    apartados: true,
    listaDeseos: true,
    calendario: true,
    actividad: true,
    ...overrides
  };
}

// true si esta cuenta puede usar ese módulo. Para roles que no son
// 'encargado' siempre regresa true — el permiso por módulo solo aplica
// a Encargado (Staff/Admin no tienen este campo).
function tienePermisoEncargado(cuenta, modulo) {
  if (!cuenta || cuenta.rol !== 'encargado') return true;
  return !!(cuenta.permisos && cuenta.permisos[modulo]);
}

async function actualizarPermisosCuentaInterna(id, permisos) {

  const cuentas = obtenerCuentasInternas();
  const cuenta = cuentas.find(c => c.id === id);
  if (!cuenta) return { ok: false, error: 'La cuenta no existe.' };
  if (cuenta.rol !== 'encargado') return { ok: false, error: 'Los permisos por módulo solo aplican a cuentas de Encargado.' };

  cuenta.permisos = permisosEncargadoPorDefecto(permisos);

  try {
    await sincronizarPerfilCuentaInterna(cuenta);
  } catch (error) {
    return { ok: false, error: 'No se pudieron guardar los permisos en el acceso real: ' + (error && error.message ? error.message : 'error desconocido') };
  }

  guardarCuentasInternas(cuentas);

  if (typeof registrarAuditoriaAdmin === 'function') {
    const modulosActivos = Object.keys(cuenta.permisos).filter(m => cuenta.permisos[m]).map(m => MODULOS_PERMISO_ENCARGADO[m]).join(', ');
    registrarAuditoriaAdmin({
      modulo: 'cuentas',
      accion: 'actualizar_permisos_encargado',
      descripcion: `Permisos actualizados para ${cuenta.nombre} (${cuenta.usuario}): ${modulosActivos || 'ninguno'}`
    });
  }

  return { ok: true, cuenta };

}

// SEC-03 de la auditoría: este archivo llegó a tener aquí ~9 cuentas de
// ejemplo (admin01, staff01-07, encargado01) con la MISMA contraseña
// ('1234') que scripts/seed-firebase.js usó para sembrar el proyecto
// REAL de Firebase Auth — cualquiera podía leer este archivo desde el
// sitio público y entrar como Admin. Nunca se van a usar en producción
// (confirmado con la dirección), así que la semilla se vació por
// completo: un proyecto nuevo arranca sin ninguna cuenta interna hasta
// que Admin cree las reales desde Configuración → Usuarios y permisos.
// Las cuentas viejas ya sembradas en el proyecto real de Firebase se
// borran aparte con un script de Admin SDK (ver scripts/).
function construirCuentasInternasEjemplo() {
  return [];
}

function obtenerCuentasInternas() {
  return CUENTAS_INTERNAS_CACHE;
}

function guardarCuentasInternas(cuentas) {
  CUENTAS_INTERNAS_CACHE = cuentas;
  try { localStorage.setItem(CUENTAS_INTERNAS_STORAGE_KEY, JSON.stringify(cuentas)); } catch (error) { /* noop */ }
}

// Usado por los puntos de reautorización existentes (Apartados,
// Catálogo, Lista de deseos, Mi cuenta/Nómina, Calendario) como
// respaldo ADICIONAL a su propio arreglo fijo de ejemplo — nunca lo
// reemplaza, solo lo complementa.
// Una cuenta desactivada (ver desactivarCuentaInterna) nunca puede
// iniciar sesión ni reautorizar, aunque conozca la contraseña — así
// se "desactiva su acceso al portal" en una baja de empleado sin
// borrar la cuenta ni su historial.
function verificarCredencialInterna(usuario, password) {
  return obtenerCuentasInternas().find(c => c.usuario === usuario && c.password === password && c.activa !== false) || null;
}

async function crearCuentaInterna({ usuario, nombre, rol, password, empleadoNominaId, permisos }) {

  usuario = String(usuario || '').trim();
  nombre = String(nombre || '').trim();

  if (!usuario || !nombre || !password) {
    return { ok: false, error: 'Usuario, nombre y contraseña son obligatorios.' };
  }
  if (!ROLES_CUENTA_INTERNA[rol]) {
    return { ok: false, error: 'El rol no es válido.' };
  }

  const cuentas = obtenerCuentasInternas();
  if (cuentas.some(c => c.usuario.toLowerCase() === usuario.toLowerCase())) {
    return { ok: false, error: 'Ya existe una cuenta interna con ese usuario.' };
  }

  const nueva = {
    id: `int-${Date.now()}`,
    usuario,
    nombre,
    rol,
    password,
    fechaAlta: new Date().toISOString(),
    activa: true,
    empleadoNominaId: empleadoNominaId || null,
    ...(rol === 'encargado' ? { permisos: permisosEncargadoPorDefecto(permisos) } : {})
  };

  if (typeof dbFirestore !== 'undefined' && dbFirestore && typeof crearUsuarioFirebaseSinPerderSesion === 'function') {
    try {
      nueva.firebaseUid = await crearUsuarioFirebaseSinPerderSesion(usuario, password, nombre);
      await sincronizarPerfilCuentaInterna(nueva);
    } catch (error) {
      if (error && error.code === 'auth/email-already-in-use') {
        // Antes de rendirse: puede ser un acceso huérfano de un intento
        // anterior interrumpido a medias por una conexión lenta (se
        // alcanzó a crear el acceso real de Firebase Auth, pero nunca
        // se terminó de guardar su perfil) — ver
        // intentarRecuperarUsuarioFirebaseExistente en auth-service.js.
        const uidRecuperado = typeof intentarRecuperarUsuarioFirebaseExistente === 'function'
          ? await intentarRecuperarUsuarioFirebaseExistente(usuario, password)
          : null;

        if (!uidRecuperado) {
          // El usuario ya se usó ANTES para una cuenta real de Firebase
          // con OTRA contraseña — aunque esa cuenta se haya "eliminado"
          // (eso solo borra su perfil, ver eliminarCuentaInterna), el
          // acceso de Firebase Auth en sí sigue existiendo y no se puede
          // borrar desde aquí (hace falta el SDK de administración,
          // server-side). Ese usuario ya no se puede volver a usar sin
          // borrar antes esa cuenta desde un script — mientras tanto hay
          // que elegir otro usuario.
          return { ok: false, error: `El usuario "${usuario}" ya se usó antes para una cuenta real con otra contraseña y no se puede reutilizar todavía (su acceso anterior no se pudo borrar por completo). Usa un usuario distinto, o pide que se borre ese acceso desde el script de administración.` };
        }

        nueva.firebaseUid = uidRecuperado;
        try {
          await sincronizarPerfilCuentaInterna(nueva);
        } catch (error2) {
          return { ok: false, error: 'Se encontró el acceso anterior pero no se pudo terminar de crear su perfil: ' + (error2 && error2.message ? error2.message : 'error desconocido') };
        }
      } else {
        return { ok: false, error: 'No se pudo crear el acceso real: ' + (error && error.message ? error.message : 'error desconocido') };
      }
    }
  }

  cuentas.push(nueva);
  guardarCuentasInternas(cuentas);
  await seguirCuentaEnNomina(nueva, 'crear');

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({
      modulo: 'cuentas',
      accion: 'crear_cuenta_interna',
      descripcion: `Cuenta interna creada: ${usuario} (${nombre}) — rol ${ROLES_CUENTA_INTERNA[rol]}`
    });
  }

  return { ok: true, cuenta: nueva };

}


// ============================================================
// CUENTAS → NÓMINA
// ============================================================
//
// Regla de la dueña: en Nómina SOLO aparecen las personas con cuenta activa
// de Staff, Encargado o Admin. En Nómina no se da de alta ni de baja a
// nadie: para salir basta tener cuenta; si ya no tiene cuenta, no aparece.
// El nombre y el cargo salen de la cuenta; Nómina solo captura los datos de
// pago (sueldo, fecha de inicio, método de pago, número de empleado).
//
// - Cuenta activa sin empleado → se crea su empleado con datosPendientes.
//   El id sale de la cuenta (emp-<idEnlace>) — el MISMO en BRILLO MW — y se
//   revisa antes de crear (transacción): si dos personas abren Nómina a la
//   vez, solo una lo crea.
// - Cuenta sin acceso o eliminada → su empleado queda inactivo (nunca se
//   borra, conserva todo su historial) y deja de aparecer.
// - Cuenta que recupera el acceso → su empleado vuelve a activo.
// - Cuenta marcada sinNomina → no aparece.
//
// Vive aquí (y no en nomina-modelo.js) porque también lo usa Configuración
// → Cuentas, que no carga Nómina. Misma lógica que src/nomina/cuentas.ts de
// BRILLO MW (diferenciasConCuentas): si cambias algo aquí, cámbialo allá.

const ROLES_CUENTA_NOMINA = ['staff', 'encargado', 'admin'];

// Con qué id queda ligado el empleado: el de la cuenta (int-…, o su uid si
// se creó solo en BRILLO). Es el mismo que BRILLO llama idEnlace.
function idEnlaceCuentaNomina(cuenta) {
  return String(cuenta.id || cuenta.firebaseUid || '');
}

function idEmpleadoDeCuentaNomina(cuenta) {
  return 'emp-' + idEnlaceCuentaNomina(cuenta);
}

function _nombreSimpleCuentaNomina(texto) {
  return String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function _idsDeCuentaNomina(cuenta) {
  return [cuenta.firebaseUid, cuenta.id].filter(Boolean);
}

// Empleado de una cuenta: el ligado (por id) o, si nadie lo tiene ligado,
// el del mismo nombre. `tomados`: empleados que ya le tocaron a otra cuenta
// en esta misma revisión (dos cuentas con el mismo nombre no se quedan con
// el mismo empleado).
function empleadoDeCuentaParaNomina(cuenta, empleados, cuentas = [], tomados = new Set()) {
  const ids = _idsDeCuentaNomina(cuenta);
  const ligado = empleados.find(e => (cuenta.empleadoNominaId && e.id === cuenta.empleadoNominaId) || (e.cuentaInternaId && ids.includes(e.cuentaInternaId)))
    || empleados.find(e => e.id === idEmpleadoDeCuentaNomina(cuenta));
  if (ligado) return ligado;
  const nombre = _nombreSimpleCuentaNomina(cuenta.nombre);
  if (!nombre) return null;
  const libre = e => !tomados.has(e.id)
    && (!e.cuentaInternaId || !cuentas.some(o => _idsDeCuentaNomina(o).includes(e.cuentaInternaId)))
    && !cuentas.some(o => o !== cuenta && o.empleadoNominaId === e.id);
  return empleados.find(e => _nombreSimpleCuentaNomina(e.nombre) === nombre && libre(e)) || null;
}

function siguienteNumeroEmpleadoDeCuentas(empleados, usados = []) {
  const maximo = [...empleados.map(e => e.numeroEmpleado), ...usados].reduce((max, n) => {
    const m = /^EMP(\d+)$/i.exec(String(n || ''));
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
  return 'EMP' + String(maximo + 1).padStart(3, '0');
}

// Documento de Nómina de una cuenta nueva: activo, con el sueldo por capturar.
function empleadoDeCuentaNuevaNomina(cuenta, numeroEmpleado, ahora) {
  const alta = String(cuenta.fechaAlta || '');
  return {
    id: idEmpleadoDeCuentaNomina(cuenta),
    numeroEmpleado,
    nombre: String(cuenta.nombre || '').trim(),
    cargo: cuenta.rol,
    fechaInicio: /^\d{4}-\d{2}-\d{2}/.test(alta) ? alta.slice(0, 10) : ahora.toISOString().slice(0, 10),
    salarioBase: 0,
    diasPorSemana: 6,
    horasPorDia: 8,
    pagoHoraExtra: 0,
    fotoUrl: '',
    metodoPago: 'Efectivo',
    fechaBaja: null,
    desfaseInicioEstado: null,
    estado: cuenta.activa !== false ? 'activo' : 'inactivo',
    cuentaInternaId: idEnlaceCuentaNomina(cuenta),
    datosPendientes: true
  };
}

// Lo que hay que cambiar en Nómina para que quede igual que Cuentas:
// [{ tipo: 'alta'|'ligar'|'datos'|'baja'|'reactivar', nombre, id, campos }].
// `campos` son solo los campos que cambian (en un alta, el documento
// completo). huerfanos: también deja inactivos a los activos sin cuenta —
// solo cuando se revisan TODAS las cuentas.
function diferenciasNominaConCuentas(cuentas, empleados, ahora = new Date(), { huerfanos = true } = {}) {
  const hoy = ahora.toISOString().slice(0, 10);
  const cambios = [];
  const conCuenta = new Set();
  const usados = [];
  const delEquipo = cuentas.filter(c => ROLES_CUENTA_NOMINA.includes(c.rol));
  delEquipo.filter(c => !c.sinNomina).forEach((cuenta) => {
    const activa = cuenta.activa !== false;
    const nombreCuenta = String(cuenta.nombre || '').trim();
    const e = empleadoDeCuentaParaNomina(cuenta, empleados, delEquipo, conCuenta);
    if (!e) {
      if (!activa) return; // sin acceso no se crea nada: aparecería inactivo de todos modos
      const numero = siguienteNumeroEmpleadoDeCuentas(empleados, usados);
      usados.push(numero);
      const doc = empleadoDeCuentaNuevaNomina(cuenta, numero, ahora);
      cambios.push({ tipo: 'alta', nombre: nombreCuenta, id: doc.id, campos: doc });
      return;
    }
    conCuenta.add(e.id);
    const campos = {};
    let tipo = null;
    if ((nombreCuenta && nombreCuenta !== e.nombre) || cuenta.rol !== e.cargo) {
      if (nombreCuenta) campos.nombre = nombreCuenta;
      campos.cargo = cuenta.rol;
      tipo = 'datos';
    }
    // Solo se liga a una cuenta activa: una sin acceso o eliminada no deja su
    // id en un empleado que se encontró por nombre.
    if (activa && (!e.cuentaInternaId || !_idsDeCuentaNomina(cuenta).includes(e.cuentaInternaId))) { campos.cuentaInternaId = idEnlaceCuentaNomina(cuenta); tipo = 'ligar'; }
    const estado = e.estado || 'activo';
    if (activa && estado !== 'activo') { campos.estado = 'activo'; campos.fechaBaja = null; tipo = 'reactivar'; }
    if (!activa && estado === 'activo') { campos.estado = 'inactivo'; campos.fechaBaja = hoy; tipo = 'baja'; }
    if (tipo) cambios.push({ tipo, nombre: nombreCuenta || e.nombre, id: e.id, campos });
  });
  if (huerfanos) {
    empleados.forEach((e) => {
      if (conCuenta.has(e.id) || (e.estado || 'activo') !== 'activo') return;
      cambios.push({ tipo: 'baja', nombre: e.nombre, id: e.id, campos: { estado: 'inactivo', fechaBaja: hoy } });
    });
  }
  return cambios;
}

const TEXTO_CAMBIO_CUENTA_NOMINA = {
  alta: 'Empleado agregado desde Cuentas',
  ligar: 'Empleado ligado a su cuenta',
  datos: 'Nombre o cargo tomados de su cuenta',
  baja: 'Empleado inactivo (su cuenta ya no tiene acceso)',
  reactivar: 'Empleado activo otra vez (su cuenta recuperó el acceso)'
};

// Aplica los cambios en UNA transacción de Firestore: vuelve a leer cada
// empleado; un alta cuyo documento ya existe no se vuelve a crear y los
// demás cambios van sobre la versión del servidor (no pisan lo que BRILLO u
// otro dispositivo acaba de guardar). Regresa los documentos escritos.
async function aplicarCambiosNominaFirestore(cambios) {
  if (!cambios.length || typeof dbFirestore === 'undefined' || !dbFirestore) return [];
  const col = dbFirestore.collection('nominaEmpleados');
  return dbFirestore.runTransaction(async (tx) => {
    const refs = cambios.map(c => col.doc(String(c.id)));
    const actuales = await Promise.all(refs.map(r => tx.get(r)));
    const escritos = [];
    cambios.forEach((c, i) => {
      const s = actuales[i];
      let doc;
      if (c.tipo === 'alta') {
        if (s.exists) return;
        doc = { ...c.campos };
      } else {
        if (!s.exists) return;
        doc = { ...s.data(), ...c.campos };
      }
      tx.set(refs[i], doc);
      escritos.push({ cambio: c, doc: { ...doc, id: refs[i].id } });
    });
    return escritos;
  });
}

// Tras crear una cuenta, quitarle o devolverle el acceso, o eliminarla: su
// empleado de Nómina la sigue al momento (Configuración no carga Nómina, así
// que se escribe directo en Firestore). Si falla, la cuenta queda igual y
// Nómina se pone al día sola la próxima vez que Admin la abra.
async function seguirCuentaEnNomina(cuenta, accion) {
  if (typeof dbFirestore === 'undefined' || !dbFirestore || !cuenta) return;
  try {
    const snap = await dbFirestore.collection('nominaEmpleados').get();
    const empleados = snap.docs.map(d => ({ ...d.data(), id: d.id }));
    const asi = accion === 'eliminar' ? { ...cuenta, activa: false } : cuenta;
    const cambios = diferenciasNominaConCuentas([asi], empleados, new Date(), { huerfanos: false });
    const escritos = await aplicarCambiosNominaFirestore(cambios);
    if (escritos.length && typeof registrarAuditoriaAdmin === 'function') {
      escritos.forEach(({ cambio }) => registrarAuditoriaAdmin({ modulo: 'nomina', accion: `cuenta_${cambio.tipo}_empleado`, descripcion: `${TEXTO_CAMBIO_CUENTA_NOMINA[cambio.tipo]}: ${cambio.nombre}` }));
    }
  } catch (error) {
    console.warn('No se pudo actualizar Nómina con la cuenta', error && error.message);
  }
}

// Baja de empleado (sección 6 del flujo de alta/baja): nunca se borra
// la cuenta, solo se le quita el acceso — conserva su historial.
async function desactivarCuentaInterna(id) {

  const cuentas = obtenerCuentasInternas();
  const cuenta = cuentas.find(c => c.id === id);
  if (!cuenta) return { ok: false, error: 'La cuenta no existe.' };

  cuenta.activa = false;

  try {
    await sincronizarPerfilCuentaInterna(cuenta);
  } catch (error) {
    return { ok: false, error: 'No se pudo desactivar el acceso real: ' + (error && error.message ? error.message : 'error desconocido') };
  }

  guardarCuentasInternas(cuentas);
  await seguirCuentaEnNomina(cuenta, 'desactivar');

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({
      modulo: 'cuentas',
      accion: 'desactivar_cuenta_interna',
      descripcion: `Acceso desactivado para la cuenta interna ${cuenta.usuario} (${cuenta.nombre})`
    });
  }

  return { ok: true, cuenta };

}

async function activarCuentaInterna(id) {

  const cuentas = obtenerCuentasInternas();
  const cuenta = cuentas.find(c => c.id === id);
  if (!cuenta) return { ok: false, error: 'La cuenta no existe.' };

  cuenta.activa = true;

  try {
    await sincronizarPerfilCuentaInterna(cuenta);
  } catch (error) {
    return { ok: false, error: 'No se pudo reactivar el acceso real: ' + (error && error.message ? error.message : 'error desconocido') };
  }

  guardarCuentasInternas(cuentas);
  await seguirCuentaEnNomina(cuenta, 'activar');

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({
      modulo: 'cuentas',
      accion: 'activar_cuenta_interna',
      descripcion: `Acceso reactivado para la cuenta interna ${cuenta.usuario} (${cuenta.nombre})`
    });
  }

  return { ok: true, cuenta };

}

function obtenerCuentaInternaPorEmpleadoNomina(empleadoNominaId) {
  const empleado = typeof obtenerEmpleadoNominaPorId === 'function' ? obtenerEmpleadoNominaPorId(empleadoNominaId) : null;
  return obtenerCuentasInternas().find(c => c.empleadoNominaId === empleadoNominaId || (empleado && empleado.cuentaInternaId === c.id)) || null;
}

// El acceso real en Firebase Auth (el registro en sí) no se puede
// borrar desde el navegador — eso requiere el SDK de administración,
// que este portal no tiene. En su lugar, se borra su perfil en
// Firestore (users/{uid}): sin perfil, iniciarSesionFirebase() ya no
// deja entrar a esa cuenta aunque conozca la contraseña — el efecto
// práctico es el mismo que "eliminar" el acceso.
async function eliminarCuentaInterna(id) {

  const cuentas = obtenerCuentasInternas();
  const cuenta = cuentas.find(c => c.id === id);
  if (!cuenta) return { ok: false, error: 'La cuenta no existe.' };

  if (cuenta.firebaseUid && typeof dbFirestore !== 'undefined' && dbFirestore) {
    try {
      await dbFirestore.collection('users').doc(cuenta.firebaseUid).delete();
    } catch (error) {
      return { ok: false, error: 'No se pudo eliminar el acceso real: ' + (error && error.message ? error.message : 'error desconocido') };
    }
  }

  guardarCuentasInternas(cuentas.filter(c => c.id !== id));
  await seguirCuentaEnNomina(cuenta, 'eliminar');

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({
      modulo: 'cuentas',
      accion: 'eliminar_cuenta_interna',
      descripcion: `Cuenta interna eliminada: ${cuenta.usuario} (${cuenta.nombre}) — rol ${ROLES_CUENTA_INTERNA[cuenta.rol] || cuenta.rol}`
    });
  }

  return { ok: true, cuenta };

}

// Edición de datos de perfil propios (teléfono, correo, foto) desde
// "Mi cuenta" — nunca toca usuario/password/rol, eso solo se cambia
// desde Configuración → Usuarios y permisos.
async function editarCuentaInterna(id, { telefono, correo, fotoUrl } = {}) {

  const cuentas = obtenerCuentasInternas();
  const cuenta = cuentas.find(c => c.id === id);
  if (!cuenta) return { ok: false, error: 'La cuenta no existe.' };

  if (telefono !== undefined) cuenta.telefono = telefono;
  if (correo !== undefined) cuenta.correo = correo;
  if (fotoUrl !== undefined) cuenta.fotoUrl = fotoUrl;

  try {
    await sincronizarPerfilCuentaInterna(cuenta);
  } catch (error) {
    return { ok: false, error: 'No se pudieron guardar los datos en el acceso real: ' + (error && error.message ? error.message : 'error desconocido') };
  }

  guardarCuentasInternas(cuentas);

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({
      modulo: 'cuentas',
      accion: 'editar_perfil_cuenta_interna',
      descripcion: `${cuenta.nombre} (${cuenta.usuario}) actualizó los datos de su cuenta.`
    });
  }

  return { ok: true, cuenta };

}

// Corregir el nombre (Configuración → Usuarios y permisos): en la
// cuenta y en todo lo ya registrado con el nombre anterior (ver
// js/renombrar-personal.js). Solo Admin.
async function renombrarCuentaInterna(id, nombreNuevo) {

  const cuentas = obtenerCuentasInternas();
  const cuenta = cuentas.find(c => c.id === id);
  if (!cuenta) return { ok: false, error: 'La cuenta no existe.' };
  const anterior = cuenta.nombre;

  const resultado = await renombrarPersonalInterno({ cuenta, nombreAnterior: anterior, nombreNuevo });
  if (!resultado.ok) return resultado;

  cuenta.nombre = String(nombreNuevo).trim();
  guardarCuentasInternas(cuentas);
  // Si se corrigió su propio nombre, sus siguientes acciones ya quedan
  // con el nombre nuevo (ver aplicarNombreSesionPropia en auth-guard.js).
  const sesion = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
  if (sesion && (sesion.cuentaId === cuenta.id || (cuenta.firebaseUid && sesion.uid === cuenta.firebaseUid)) && typeof aplicarNombreSesionPropia === 'function') {
    aplicarNombreSesionPropia(cuenta.nombre);
  }

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({
      modulo: 'cuentas',
      accion: 'renombrar_cuenta_interna',
      descripcion: `Nombre corregido: "${anterior}" → "${cuenta.nombre}" (${cuenta.usuario}). Se actualizó en ${resultado.registros} registro(s).`
    });
  }

  return { ...resultado, cuenta };

}

// Con acceso real en Firebase (firebaseUid), la contraseña se cambia en
// el servidor (cambiarPasswordFirebaseComoAdmin, js/auth-service.js).
async function restablecerPasswordCuentaInterna(id, nuevoPassword) {

  const cuentas = obtenerCuentasInternas();
  const cuenta = cuentas.find(c => c.id === id);
  if (!cuenta) return { ok: false, error: 'La cuenta no existe.' };
  if (!nuevoPassword) return { ok: false, error: 'La nueva contraseña no puede estar vacía.' };
  if (cuenta.firebaseUid) {
    if (nuevoPassword.length < 6) return { ok: false, error: 'La contraseña debe tener al menos 6 caracteres.' };
    try {
      await cambiarPasswordFirebaseComoAdmin(cuenta.firebaseUid, nuevoPassword);
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }

  cuenta.password = nuevoPassword;
  guardarCuentasInternas(cuentas);

  if (typeof registrarAuditoriaAdmin === 'function') {
    registrarAuditoriaAdmin({
      modulo: 'cuentas',
      accion: 'restablecer_password_interna',
      descripcion: `Contraseña restablecida para la cuenta interna ${cuenta.usuario} (${cuenta.nombre})`
    });
  }

  return { ok: true, cuenta };

}

// Arranca la carga real (Firestore + local combinados, o solo local si
// no hay Firebase conectado) — al final del archivo porque necesita
// construirCuentasInternasEjemplo/permisosEncargadoPorDefecto, definidas
// arriba. Cada página que use la lista de cuentas internas debe esperar
// esto una vez antes de su primer render.
const cuentasInternasRepoListo = cargarCuentasInternasRepo();
