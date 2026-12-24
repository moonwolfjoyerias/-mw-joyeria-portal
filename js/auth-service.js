// MW JOYERÍA — Servicio de Firebase Auth (Fase 2 del plan de corrección)
//
// Reemplaza la comparación de usuario/contraseña en texto plano
// (verificarCredencialInterna / verificarCredencialPersona) por
// Firebase Auth real, SIN cambiar la forma del objeto `sesion` que ya
// usa el resto del portal (ver js/auth-guard.js) — así ninguna otra
// página necesita tocarse.
//
// Firebase Auth solo entiende email+password, pero el login del
// portal siempre ha pedido "usuario" (MW0001, staff01, admin01…), no
// correo. Para no cambiar esa experiencia ni tener que re-emitir
// credenciales a nadie, cada usuario se registra en Firebase Auth con
// un correo sintético `{usuario}@EMAIL_SUFFIX` — invisible para la
// persona, que sigue escribiendo su mismo usuario de siempre.
//
// Este archivo solo actúa cuando `authFirebase` existe (MODO_DEMO
// false + configuración real, ver js/firebase-init.js). Si no, sus
// funciones nunca se llaman — js/auth-login.js y js/auth-guard.js
// siguen usando el camino de siempre sobre localStorage.

const AUTH_EMAIL_SUFFIX = '@mw-joyeria-demo.app';

function usuarioAEmailAuth(usuario) {
  return String(usuario || '').trim().toLowerCase() + AUTH_EMAIL_SUFFIX;
}

// El documento users/{uid} es la ÚNICA fuente de rol e identidad de
// negocio de una cuenta real — ver AUDITORIA-FIREBASE.md sección F.
// personaId/cuentaId enlazan con los registros que YA existen en
// localStorage (personas-ejemplo.js / cuentas-internas-modelo.js,
// todavía no migrados) para que Comisiones, Plan MW, Mi equipo, etc.
// sigan funcionando exactamente igual tras iniciar sesión con Firebase.
async function obtenerPerfilUsuarioFirebase(uid) {
  const doc = await dbFirestore.collection('users').doc(uid).get();
  if (!doc.exists) return null;
  return doc.data();
}

// Construye el mismo objeto `sesion` que ya produce js/auth-login.js,
// a partir de un usuario autenticado de Firebase + su perfil en
// Firestore. Devuelve null si el perfil no existe o su rol no es válido
// — una cuenta de Auth sin perfil en Firestore no debe poder "entrar".
async function construirSesionDesdeUsuarioFirebase(user) {
  const perfil = await obtenerPerfilUsuarioFirebase(user.uid);
  if (!perfil || !perfil.rol || perfil.activa === false) return null;

  const esInterna = perfil.rol === 'staff' || perfil.rol === 'encargado' || perfil.rol === 'admin';

  return {
    tipo: esInterna ? 'interna' : 'persona',
    cuentaId: esInterna ? (perfil.cuentaId || user.uid) : null,
    personaId: esInterna ? null : (perfil.personaId || user.uid),
    usuario: perfil.usuario || '',
    nombre: perfil.nombre || perfil.usuario || '',
    rol: perfil.rol,
    iniciadaEn: new Date().toISOString(),
    uid: user.uid,
  };
}

// Intenta iniciar sesión vía Firebase Auth. Regresa { ok:true, sesion }
// o { ok:false, error } — misma forma que iniciarSesion() en
// js/auth-login.js, para que esa función pueda usar este resultado sin
// cambiar su contrato con el formulario de login.
async function iniciarSesionFirebase(usuario, password) {
  try {
    const credencial = await authFirebase.signInWithEmailAndPassword(usuarioAEmailAuth(usuario), password);
    const perfil = await obtenerPerfilUsuarioFirebase(credencial.user.uid);
    if (perfil && perfil.activa === false) {
      await authFirebase.signOut();
      return { ok: false, error: 'Esta cuenta fue desactivada. Contacta a Administración.' };
    }
    const sesion = await construirSesionDesdeUsuarioFirebase(credencial.user);
    if (!sesion) {
      await authFirebase.signOut();
      return { ok: false, error: 'Tu cuenta no tiene un perfil configurado. Contacta a Administración.' };
    }
    return { ok: true, sesion };
  } catch (error) {
    return { ok: false, error: 'Usuario o contraseña incorrectos.' };
  }
}

// Crea una cuenta NUEVA de Firebase Auth sin cerrar la sesión de quien
// la está creando (Admin). firebase.initializeApp() con un nombre
// aparte abre una instancia de la app totalmente independiente — con
// su propio Auth — así createUserWithEmailAndPassword() no toca ni
// reemplaza la sesión real de authFirebase (la del Admin). Se cierra y
// se destruye la instancia aparte apenas termina.
async function crearUsuarioFirebaseSinPerderSesion(usuario, password, nombre) {
  const nombreAppTemporal = 'crear-cuenta-' + Date.now();
  const appTemporal = firebase.initializeApp(FIREBASE_CONFIG, nombreAppTemporal);
  try {
    const credencial = await appTemporal.auth().createUserWithEmailAndPassword(usuarioAEmailAuth(usuario), password);
    if (nombre) {
      await credencial.user.updateProfile({ displayName: nombre });
    }
    return credencial.user.uid;
  } finally {
    await appTemporal.auth().signOut().catch(() => {});
    await appTemporal.delete().catch(() => {});
  }
}

// Cuando crearUsuarioFirebaseSinPerderSesion() choca con
// auth/email-already-in-use, no siempre es un usuario elegido a
// propósito por segunda vez: si una conexión lenta o inestable cortó
// la creación anterior justo DESPUÉS de crear el acceso real de
// Firebase Auth pero ANTES de terminar de guardar su perfil, ese
// acceso queda huérfano — existe en Firebase Auth, pero no tiene perfil
// en users/{uid}, así que ni siquiera puede iniciar sesión. Antes de
// rendirse con el error de "usuario ya usado", se intenta iniciar
// sesión en ESE acceso con la misma contraseña que se acaba de
// escribir: si coincide, es casi seguro ese mismo intento anterior
// interrumpido (o alguien reintentando con la misma contraseña a
// propósito) — se recupera su uid para terminar de crear el perfil en
// vez de bloquear el usuario para siempre. Si la contraseña no
// coincide, es una cuenta real distinta y no se toca — regresa null.
async function intentarRecuperarUsuarioFirebaseExistente(usuario, password) {
  const nombreAppTemporal = 'recuperar-cuenta-' + Date.now();
  const appTemporal = firebase.initializeApp(FIREBASE_CONFIG, nombreAppTemporal);
  try {
    const credencial = await appTemporal.auth().signInWithEmailAndPassword(usuarioAEmailAuth(usuario), password);
    return credencial.user.uid;
  } catch (error) {
    return null;
  } finally {
    await appTemporal.auth().signOut().catch(() => {});
    await appTemporal.delete().catch(() => {});
  }
}

// BUG: las reautorizaciones (Apartados, Catálogo, Lista de deseos,
// Calendario, Actividad del Staff) pedían usuario/contraseña otra vez y
// los comparaban contra verificarCredencialInterna (texto plano, en
// js/cuentas-internas-modelo.js) — ese campo `password` NUNCA se guarda
// en Firestore a propósito (ver cuentas-firestore-sync.js) y solo
// sobrevive en el localStorage del dispositivo donde se creó la cuenta.
// En cualquier otro dispositivo, o después de cualquier cambio real de
// contraseña, ese campo queda vacío o viejo y la reautorización rechaza
// credenciales que el login normal sí aceptó segundos antes. Esta
// función verifica contra el mismo Firebase Auth real que usa el login,
// con una instancia de app aparte (mismo patrón que
// intentarRecuperarUsuarioFirebaseExistente) para no cerrar la sesión
// real de quien está reautorizando. El perfil users/{uid} se lee con
// esa MISMA instancia aparte (ya autenticada como la cuenta que se está
// verificando): las reglas solo dejan leer perfiles ajenos a Admin, así
// que desde una sesión de Staff/Encargado la lista de cuentas internas
// (obtenerCuentasInternas) llega vacía — pero cada cuenta sí puede leer
// su propio perfil. Regresa { uid, perfil } si la credencial es válida,
// o null si no.
async function verificarCredencialFirebaseSinPerderSesion(usuario, password) {
  const nombreAppTemporal = 'verificar-cuenta-' + Date.now();
  const appTemporal = firebase.initializeApp(FIREBASE_CONFIG, nombreAppTemporal);
  try {
    const credencial = await appTemporal.auth().signInWithEmailAndPassword(usuarioAEmailAuth(usuario), password);
    const uid = credencial.user.uid;
    const perfilDoc = await appTemporal.firestore().collection('users').doc(uid).get();
    return { uid, perfil: perfilDoc.exists ? perfilDoc.data() : null };
  } catch (error) {
    return null;
  } finally {
    await appTemporal.auth().signOut().catch(() => {});
    await appTemporal.delete().catch(() => {});
  }
}

// Punto único que deben usar las reautorizaciones en vez de llamar
// directo a verificarCredencialInterna. Con Firebase real configurado,
// verifica la credencial contra Firebase Auth (igual que el login) y
// arma, desde el perfil users/{uid} de esa cuenta, el mismo tipo de
// objeto que ya devolvía verificarCredencialInterna. Sin Firebase
// configurado (modo demo), cae al comparador local de siempre.
async function verificarCredencialEmpleado(usuario, password) {
  if (typeof authFirebase === 'undefined' || !authFirebase || typeof FIREBASE_CONFIG === 'undefined') {
    return typeof verificarCredencialInterna === 'function' ? verificarCredencialInterna(usuario, password) : null;
  }

  const resultado = await verificarCredencialFirebaseSinPerderSesion(usuario, password);
  const perfil = resultado && resultado.perfil;
  if (!perfil || perfil.activa === false) return null;
  if (!['staff', 'encargado', 'admin'].includes(perfil.rol)) return null;

  return {
    id: perfil.cuentaId || resultado.uid,
    firebaseUid: resultado.uid,
    usuario: perfil.usuario || usuario,
    nombre: perfil.nombre || perfil.usuario || usuario,
    rol: perfil.rol,
    activa: true,
    empleadoNominaId: perfil.empleadoNominaId || null
  };
}

// FEAT-09: el botón "Inscribirse" de login.html lo usa alguien que
// TODAVÍA no tiene cuenta — pero las reglas de Firestore/Storage exigen
// "estaAutenticado()" para guardar la solicitud y subir las fotos de
// INE. El Acceso anónimo de Firebase Auth (hay que activarlo una vez en
// Firebase Console → Authentication → Sign-in method → Anonymous)
// resuelve esto sin pedir ningún dato de más: crea una sesión real pero
// sin identidad, invisible para quien llena el formulario, que
// simplemente ya "cuenta auténticada" para esas reglas. No reemplaza ni
// afecta el login real — ver iniciarSesionFirebase arriba, que siempre
// cambia a la cuenta real con signInWithEmailAndPassword sin importar
// si había una sesión anónima abierta.
async function iniciarSesionAnonimaSiFalta() {
  if (!authFirebase || authFirebase.currentUser) return;
  await authFirebase.signInAnonymously();
}

// Cambia la contraseña REAL (Firebase Auth) de otra cuenta. Solo
// Administración: lo valida la función de servidor cambiarPasswordCuenta
// (functions/index.js) con el perfil de quien la llama. Se llama con el
// protocolo de "callable" de Firebase directo con fetch, sin cargar otro
// SDK en la página.
async function cambiarPasswordFirebaseComoAdmin(uid, password) {
  const usuario = authFirebase && authFirebase.currentUser;
  if (!usuario) throw new Error('Tu sesión expiró. Vuelve a iniciar sesión.');
  const token = await usuario.getIdToken();
  let respuesta;
  try {
    respuesta = await fetch(`https://us-central1-${FIREBASE_CONFIG.projectId}.cloudfunctions.net/cambiarPasswordCuenta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ data: { uid, password } })
    });
  } catch (error) {
    throw new Error('No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.');
  }
  const cuerpo = await respuesta.json().catch(() => ({}));
  if (respuesta.status === 404) throw new Error('La función para cambiar contraseñas todavía no está publicada (ver functions/README.md).');
  if (!respuesta.ok || cuerpo.error) throw new Error((cuerpo.error && cuerpo.error.message) || 'No se pudo cambiar la contraseña.');
}

// Existencias, apartados y pedidos de la e/l: los hace el servidor
// (functions/stock-pedidos.js), que revisa la sesión y que sea la dueña.
// true en una sesión de Emprendedora/Líder con Firebase real; el personal
// interno (y el modo demo) siguen como siempre.
function usaServidorEL() {
  const sesion = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
  return !!(sesion && sesion.tipo === 'persona' && typeof dbFirestore !== 'undefined' && dbFirestore && authFirebase);
}

// Llama una función "callable" del servidor con fetch (sin otro SDK).
// Regresa su resultado o lanza un Error con el mensaje para la e/l (y
// `extra`, p. ej. { piezaId } de la pieza que ya no hay).
async function llamarFuncionMW(nombre, datos) {
  const usuario = authFirebase && authFirebase.currentUser;
  if (!usuario) throw new Error('Tu sesión expiró. Vuelve a iniciar sesión.');
  const token = await usuario.getIdToken();
  const base = (typeof window !== 'undefined' && window.MW_FUNCIONES_BASE) || `https://us-central1-${FIREBASE_CONFIG.projectId}.cloudfunctions.net`;
  let respuesta;
  try {
    respuesta = await fetch(`${base}/${nombre}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ data: datos || {} })
    });
  } catch (error) {
    throw new Error('No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.');
  }
  const cuerpo = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok || cuerpo.error) {
    const e = new Error((cuerpo.error && cuerpo.error.message) || 'No se pudo completar. Inténtalo de nuevo.');
    e.extra = (cuerpo.error && cuerpo.error.details) || null;
    throw e;
  }
  return cuerpo.result;
}

// ---------- WhatsApp único en MW ----------
// 10 dígitos de México: quita espacios, signos y +52 / 52 / 521.
function normalTelefonoMW(texto) {
  let d = String(texto || '').replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('521')) d = d.slice(3);
  else if (d.length === 12 && d.startsWith('52')) d = d.slice(2);
  return d;
}

const TELEFONO_REPETIDO_MW = 'Ese número ya está registrado en MW. Si es correcto, escríbenos al 444 810 0805.';

// Pregunta al servidor (telefonoDisponible) si el número está libre.
// excepto = id de la persona dueña (su propio número sí se permite).
// Regresa true/false; null si no se pudo preguntar (modo demo o sin
// conexión: en ese caso las reglas de Firestore siguen cuidando el índice).
async function telefonoDisponibleMW(telefono, excepto) {
  if (!(typeof authFirebase !== 'undefined' && authFirebase && authFirebase.currentUser)) return null;
  try {
    const r = await llamarFuncionMW('telefonoDisponible', { telefono: normalTelefonoMW(telefono), excepto: excepto || null });
    return !!(r && r.disponible);
  } catch (error) {
    return null;
  }
}

async function cerrarSesionFirebase() {
  try {
    await authFirebase.signOut();
  } catch (error) {
    // noop — igual se limpia la sesión local en cerrarSesion()
  }
}
