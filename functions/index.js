// MW JOYERÍA — Funciones de servidor
//
// 1. correoNotificacionEmprendedoraLider — cada notificación personal de
//    una Emprendedora/Líder le llega por WhatsApp y por correo (abajo).
// 2. cambiarPasswordCuenta — Admin cambia la contraseña real de una
//    cuenta.
// 3. ticketEmprendedoraLider — el ticket de cada compra de una e/l (PDF)
//    le llega por correo en cuanto se registra la venta. Por WhatsApp
//    sale SOLO con el botón de BRILLO (enviarTicketWhatsapp, abajo).
// 4. telefonoEmprendedoraLider (+ indiceTelefonosEL) — el bot de WhatsApp
//    pregunta si un número es de una e/l, para no tratarla como clienta
//    nueva cuando contesta un ticket o aviso.
//
// ---------------------------------------------------------------------
// 1. Correo de las notificaciones personales de Emprendedora/Líder
//
// Pedido: "vincular las notificaciones con el correo". Acordado con el
// equipo:
//   - Solo las notificaciones PERSONALES de una e/l (rolDestino
//     'emprendedora_lider' con paraId: apartados por vencer/cancelados,
//     piezas quitadas, pagos, comisiones, solicitudes aprobadas…).
//     Staff/Encargado/Admin siguen solo con la campana.
//   - Nada de correo por cada pieza nueva del catálogo.
//
// Corre en el servidor de Firebase (requiere el plan Blaze), no en el
// navegador: el correo sale aunque quien generó la notificación cierre
// la página al instante, y también para las que crea BRILLO MW. Envía
// con Brevo (https://www.brevo.com, 300 correos/día gratis) — ver
// functions/README.md para activarlo.

const { onDocumentCreated, onDocumentWritten, onDocumentUpdated, onDocumentUpdatedWithAuthContext } = require('firebase-functions/v2/firestore');
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { getStorage } = require('firebase-admin/storage');
const { numeroWhatsapp, subirPdf, enviarPlantilla } = require('./whatsapp');
const { pdfTicket, MXN } = require('./ticket-pdf');
const { PLANTILLAS, plantillaDeAviso, ventanaDelAviso, sufijoBoton, fechaLarga } = require('./plantillas');

initializeApp();
const db = getFirestore();

// La API key de Brevo vive en Secret Manager (nunca en el repositorio,
// que es público). Remitente y región se preguntan al desplegar y se
// guardan en functions/.env.moonwolf-portal (tampoco se sube, ver
// .gitignore).
const BREVO_API_KEY = defineSecret('BREVO_API_KEY');
// WhatsApp (API oficial de Meta, el mismo número del bot): token permanente
// de un usuario del sistema y el ID del número (Meta → WhatsApp → API Setup).
const WHATSAPP_TOKEN = defineSecret('WHATSAPP_TOKEN');
const WHATSAPP_TELEFONO_ID = defineString('WHATSAPP_TELEFONO_ID', { description: 'ID del número de WhatsApp (Meta → WhatsApp → Configuración de la API), no el número en sí' });
// Las plantillas (nombres, textos y botones) están en functions/plantillas.js.
const IDIOMA_PLANTILLAS = defineString('WHATSAPP_IDIOMA', { default: 'es_MX' });
// Clave compartida con el bot (la misma en Cloudflare como MW_BOT_SECRET).
const BOT_SECRET = defineSecret('BOT_SECRET');
// Dirección del bot para mandarle avisos a Celia (corte de caja).
const URL_AVISO_BOT = defineString('MW_URL_AVISO_BOT', { default: 'https://mw-reparto.mwjoyerias.workers.dev/aviso' });
const REMITENTE_CORREO = defineString('REMITENTE_CORREO', { description: 'Correo remitente ya verificado en Brevo (ej. hola@tudominio.com)' });
const REMITENTE_NOMBRE = defineString('REMITENTE_NOMBRE', { default: 'MW Joyería' });
// Debe coincidir con la ubicación de la base de datos de Firestore
// (Firebase Console → Firestore → la ubicación aparece arriba). Si es
// "nam5" se usa us-central1; si es una región sola (ej. us-east1),
// esa misma.
const REGION = defineString('REGION_FUNCIONES', { default: 'us-central1' });

const PORTAL_URL = 'https://moonwolfjoyerias.github.io/-mw-joyeria-portal';

// Mismas claves cortas que usan los avisos (PORTAL_LINKS de cada página
// del portal de e/l).
const PAGINAS_PORTAL = {
  inicio: 'portal',
  catalogo: 'catalogo',
  apartados: 'apartados',
  compras: 'mis-compras',
  deseos: 'lista-deseos',
  calendario: 'calendario',
  cuenta: 'mi-cuenta',
  equipo: 'mi-equipo'
};

function linkPortal(tipo, link) {
  const carpeta = tipo === 'lider' ? 'lider' : 'emprendedora';
  const valor = String(link || '').trim();
  if (/^https?:\/\//.test(valor)) return valor;
  if (PAGINAS_PORTAL[valor]) return `${PORTAL_URL}/portal/${carpeta}/${carpeta}-${PAGINAS_PORTAL[valor]}.html`;
  // "emprendedora-apartados.html" / "../lider/lider-apartados.html" → la
  // misma página, pero en la carpeta de quien recibe.
  const archivo = valor.split('/').pop();
  const pagina = /^(emprendedora|lider)-(.+\.html)$/.exec(archivo || '');
  if (pagina) return `${PORTAL_URL}/portal/${carpeta}/${carpeta}-${pagina[2]}`;
  return `${PORTAL_URL}/portal/${carpeta}/${carpeta}-portal.html`;
}

function escaparHTML(texto) {
  return String(texto || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function correoValido(correo) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(correo || '').trim());
}

function cuerpoCorreo({ nombre, texto, url }) {
  return `<!doctype html>
<html lang="es"><body style="margin:0;padding:24px;background:#f6f2fa;font-family:Arial,Helvetica,sans-serif;color:#2b2233;">
  <table role="presentation" width="100%" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:14px;padding:28px;">
    <tr><td>
      <p style="margin:0 0 6px;font-size:13px;letter-spacing:1px;color:#6b2c91;font-weight:bold;">MW JOYERÍA</p>
      <p style="margin:0 0 16px;font-size:16px;">Hola ${escaparHTML(nombre)},</p>
      <p style="margin:0 0 22px;font-size:15px;line-height:1.5;">${escaparHTML(texto)}</p>
      <a href="${escaparHTML(url)}" style="display:inline-block;background:#6b2c91;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-size:14px;">Abrir mi portal</a>
      <p style="margin:26px 0 0;font-size:12px;color:#8a7f93;">Recibes este correo porque tienes una cuenta en el portal de MW Joyería. También lo verás en la campana de notificaciones de tu portal.</p>
    </td></tr>
  </table>
</body></html>`;
}

/** Persona e/l que puede recibir avisos (ni de baja ni inactiva). */
async function personaParaAvisos(personaId) {
  const snap = await db.collection('personas').doc(String(personaId)).get();
  const p = snap.exists ? snap.data() : null;
  if (!p || p.estado === 'baja' || p.estado === 'inactiva') return null;
  return p;
}
const nombreDe = p => [p.nombre, p.apellidos].filter(Boolean).join(' ').trim() || 'emprendedora';
const primerNombre = p => String(p.nombre || nombreDe(p)).trim().split(/\s+/)[0];

async function correoBrevo({ para, nombre, asunto, html, texto, adjunto }) {
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': BREVO_API_KEY.value(), 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: REMITENTE_CORREO.value(), name: REMITENTE_NOMBRE.value() },
      to: [{ email: String(para).trim(), name: nombre }],
      subject: asunto, htmlContent: html, textContent: texto,
      ...(adjunto ? { attachment: [{ name: adjunto.nombre, content: adjunto.contenido.toString('base64') }] } : {})
    })
  });
  if (!r.ok) throw new Error(`Brevo ${r.status} ${(await r.text()).slice(0, 300)}`);
}

/** Manda por cada canal; un canal que falla no detiene al otro. Regresa el estado de cada uno. */
async function porCanales(canales) {
  const estado = {};
  for (const [canal, f] of Object.entries(canales)) {
    try { estado[canal] = await f(); } catch (error) {
      logger.error(`No salió por ${canal}`, { error: error && error.message });
      estado[canal] = 'error';
      estado[`${canal}Detalle`] = String((error && error.message) || error).slice(0, 400);
    }
  }
  return estado;
}

exports.correoNotificacionEmprendedoraLider = onDocumentCreated(
  { document: 'notificaciones/{notifId}', region: REGION, secrets: [BREVO_API_KEY, WHATSAPP_TOKEN], retry: false },
  async (event) => {
    const notif = event.data && event.data.data();
    if (!notif) return;

    // Solo los avisos personales de una e/l, todavía sin leer.
    if ((notif.rolDestino || 'emprendedora_lider') !== 'emprendedora_lider') return;
    if (!notif.paraId || notif.leida) return;

    const notifId = event.params.notifId;

    // Una sola vez por notificación: si otro dispositivo vuelve a crear el
    // mismo documento (sincronización de una lista vieja), create() falla
    // y no se manda de nuevo.
    const registro = db.collection('correosNotificaciones').doc(notifId);
    try {
      await registro.create({ paraId: String(notif.paraId), estado: 'enviando', fecha: FieldValue.serverTimestamp() });
    } catch (error) {
      logger.info('Aviso ya procesado antes, se omite', { notifId });
      return;
    }

    const persona = await personaParaAvisos(notif.paraId);
    if (!persona) { await registro.update({ estado: 'sin_cuenta' }); return; }
    const texto = String(notif.texto || '').trim();
    const url = linkPortal(persona.tipo, notif.link);

    const estado = await porCanales({
      whatsapp: async () => {
        const para = numeroWhatsapp(persona.telefono);
        if (!para) return 'sin_telefono';
        if (persona.avisosWhatsapp === false) return 'no_quiere';
        // Cada aviso sale con su plantilla (apartado por vencer, pago, comisión…); los demás con mw_aviso.
        const idVentana = ventanaDelAviso(notifId);
        let ventana = null;
        if (idVentana) {
          const v = await db.collection('ventanasApartado').doc(idVentana).get().catch(() => null);
          ventana = v && v.exists ? v.data() : null;
        }
        const p = plantillaDeAviso({ texto }, { ventana });
        const paginaBoton = PLANTILLAS[p.nombre].pagina || notif.link;
        await enviarPlantilla({
          token: WHATSAPP_TOKEN.value(), telefonoId: WHATSAPP_TELEFONO_ID.value(), para,
          plantilla: p.nombre, idioma: IDIOMA_PLANTILLAS.value(), variables: [primerNombre(persona), ...p.datos],
          boton: sufijoBoton(linkPortal(persona.tipo, paginaBoton))
        });
        await registro.update({ plantilla: p.nombre }).catch(() => {});
        return 'enviado';
      },
      correo: async () => {
        if (!correoValido(persona.correo)) return 'sin_correo';
        await correoBrevo({
          para: persona.correo, nombre: nombreDe(persona),
          asunto: texto.length > 70 ? `MW Joyería: ${texto.slice(0, 67)}…` : `MW Joyería: ${texto}`,
          html: cuerpoCorreo({ nombre: persona.nombre || nombreDe(persona), texto, url }),
          texto: `Hola ${persona.nombre || nombreDe(persona)},\n\n${texto}\n\nAbre tu portal: ${url}`
        });
        return 'enviado';
      }
    });
    // estado: el del correo (como antes) + el de WhatsApp aparte.
    await registro.update({ ...estado, estado: estado.correo === 'enviado' || estado.whatsapp === 'enviado' ? 'enviado' : estado.correo || 'error' });
  }
);

// ---------------------------------------------------------------------
// 2. Cambiar la contraseña de una cuenta desde Administración
// ---------------------------------------------------------------------
//
// El navegador no puede cambiar la contraseña de OTRA cuenta de Firebase
// Auth (solo la propia); antes había que correr a mano
// scripts/resetear-password.js con la llave de servicio. Ahora
// Configuración → Usuarios y permisos → "Restablecer contraseña" llama a
// esta función (ver cambiarPasswordFirebaseComoAdmin en
// js/auth-service.js).
//
// Solo la usa una cuenta de Administración activa (se revisa su perfil
// en users/{uid}, no lo que diga el navegador), y solo sobre cuentas del
// portal (las que tienen perfil en users/{uid}).
//
// Región fija us-central1: a diferencia del correo, no depende de dónde
// esté Firestore, y así el portal siempre sabe a qué dirección llamar.
exports.cambiarPasswordCuenta = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Inicia sesión de nuevo.');

  const quien = await db.collection('users').doc(request.auth.uid).get();
  const perfil = quien.exists ? quien.data() : null;
  if (!perfil || perfil.rol !== 'admin' || perfil.activa === false) {
    throw new HttpsError('permission-denied', 'Solo Administración puede cambiar contraseñas.');
  }

  const uid = String((request.data && request.data.uid) || '');
  const password = String((request.data && request.data.password) || '');
  if (!uid) throw new HttpsError('invalid-argument', 'Falta la cuenta.');
  if (password.length < 6) throw new HttpsError('invalid-argument', 'La contraseña debe tener al menos 6 caracteres.');

  const destino = await db.collection('users').doc(uid).get();
  if (!destino.exists) throw new HttpsError('not-found', 'Esa cuenta no existe en el portal.');

  try {
    await getAuth().updateUser(uid, { password });
  } catch (error) {
    if (error && error.code === 'auth/user-not-found') throw new HttpsError('not-found', 'Esa cuenta ya no tiene acceso en Firebase.');
    if (error && error.code === 'auth/invalid-password') throw new HttpsError('invalid-argument', 'La contraseña debe tener al menos 6 caracteres.');
    logger.error('No se pudo cambiar la contraseña', { uid, error: error && error.message });
    throw new HttpsError('internal', 'No se pudo cambiar la contraseña. Inténtalo de nuevo.');
  }

  const datos = destino.data();
  logger.info('Contraseña cambiada por Administración', { uid, usuario: datos.usuario || '', por: perfil.usuario || request.auth.uid });
  return { ok: true };
});

// ---------------------------------------------------------------------
// 3. Ticket de cada compra de una Emprendedora/Líder (WhatsApp y correo)
// ---------------------------------------------------------------------
//
// Al registrarse una venta (caja de BRILLO o pago en línea confirmado) de
// una e/l, el servidor arma el PDF del ticket y se lo manda por WhatsApp
// (plantilla con el PDF) y por correo (adjunto). Una sola vez por ticket:
// el registro queda en enviosTickets/{folio}.
//
// El PDF es EL MISMO que imprime la caja: BRILLO, al cerrar la venta de una
// e/l, guarda su ticket en Storage (tickets/{folio}.pdf). Aquí se espera ese
// archivo hasta ESPERA_PDF_MS; si no llega (sin internet en la caja, pago en
// línea, etc.) se arma el PDF de respaldo de ticket-pdf.js. El registro dice
// cuál se mandó en `pdf`: 'brillo' o 'respaldo'.
const ESPERA_PDF_MS = 45000;
const BUCKET = (() => {
  try { return JSON.parse(process.env.FIREBASE_CONFIG || '{}').storageBucket || 'moonwolf-portal.firebasestorage.app'; }
  catch (e) { return 'moonwolf-portal.firebasestorage.app'; }
})();

async function pdfDeBrillo(folio, esperaMs = ESPERA_PDF_MS) {
  const archivo = getStorage().bucket(BUCKET).file(`tickets/${folio}.pdf`);
  const limite = Date.now() + esperaMs;
  for (;;) {
    try {
      const [existe] = await archivo.exists();
      if (existe) {
        await new Promise(r => setTimeout(r, 1500)); // por si todavía se está terminando de subir
        const [contenido] = await archivo.download();
        if (contenido.length > 1000) return contenido;
      }
    } catch (error) {
      logger.warn('No se pudo leer el PDF de BRILLO', { folio, error: error && error.message });
      return null;
    }
    if (Date.now() >= limite) return null;
    await new Promise(r => setTimeout(r, 3000));
  }
}
exports.ticketEmprendedoraLider = onDocumentCreated(
  { document: 'brilloVentas/{folio}', region: REGION, secrets: [BREVO_API_KEY, WHATSAPP_TOKEN], retry: false, memory: '512MiB', timeoutSeconds: 120 },
  async (event) => {
    const venta = event.data && event.data.data();
    if (!venta || venta.estado !== 'completada') return;
    const cliente = venta.cliente || {};
    if (!cliente.personaId || cliente.tipo === 'publico') return;

    const folio = String(venta.folio || event.params.folio);
    const registro = db.collection('enviosTickets').doc(folio);
    try {
      await registro.create({ personaId: String(cliente.personaId), estado: 'enviando', fecha: FieldValue.serverTimestamp() });
    } catch (error) {
      logger.info('Ticket ya enviado antes, se omite', { folio });
      return;
    }

    const persona = await personaParaAvisos(cliente.personaId);
    if (!persona) { await registro.update({ estado: 'sin_cuenta' }); return; }
    const deBrillo = await pdfDeBrillo(folio);
    const pdf = deBrillo || await pdfTicket(venta);
    await registro.update({ pdf: deBrillo ? 'brillo' : 'respaldo' });
    const archivo = `Ticket ${folio}.pdf`;
    const total = MXN(venta.totales && venta.totales.total);

    const estado = await porCanales({
      // El WhatsApp ya NO sale solo: lo manda el equipo con el botón de
      // BRILLO (enviarTicketWhatsapp). Aquí solo se anota.
      whatsapp: async () => 'con_boton',
      correo: async () => {
        if (!correoValido(persona.correo)) return 'sin_correo';
        const texto = `Gracias por tu compra. Te enviamos tu ticket ${folio} por ${total} (va adjunto en PDF).`;
        await correoBrevo({
          para: persona.correo, nombre: nombreDe(persona), asunto: `MW Joyería: tu ticket ${folio}`,
          html: cuerpoCorreo({ nombre: persona.nombre || nombreDe(persona), texto, url: linkPortal(persona.tipo, 'compras') }),
          texto: `Hola ${persona.nombre || nombreDe(persona)},\n\n${texto}`, adjunto: { nombre: archivo, contenido: pdf }
        });
        return 'enviado';
      }
    });
    await registro.update({ ...estado, estado: estado.correo === 'enviado' ? 'enviado' : 'sin_enviar' });
  }
);

/** Variables de la plantilla mw_ticket (nombre, folio, total y fecha) y su botón al portal. */
const variablesTicket = (persona, venta, folio) => [primerNombre(persona), folio, MXN(venta.totales && venta.totales.total), fechaLarga(venta.fechaLocal || Date.now())];
const botonTicket = (persona) => sufijoBoton(linkPortal(persona.tipo, 'compras'));

// ---------------------------------------------------------------------
// 3b. Ticket por WhatsApp CON BOTÓN (BRILLO → "Enviar ticket por WhatsApp")
// ---------------------------------------------------------------------
// Solo staff, encargado o admin. Misma plantilla, variables, PDF y botón
// que antes salían solos. Se puede volver a mandar (whatsappVeces cuenta).
// Revisiones en ticket-whatsapp.js.
const ticketWhatsapp = require('./ticket-whatsapp');
// El PDF de BRILLO ya suele estar en Storage cuando se aprieta el botón: se espera poco.
const ESPERA_PDF_BOTON_MS = 5000;
exports.enviarTicketWhatsapp = onCall(
  { region: 'us-central1', secrets: [WHATSAPP_TOKEN], memory: '512MiB', timeoutSeconds: 120 },
  async (request) => {
    const token = WHATSAPP_TOKEN.value();
    const telefonoId = WHATSAPP_TELEFONO_ID.value();
    try {
      return await ticketWhatsapp.enviarTicketWhatsapp({ uid: request.auth && request.auth.uid, data: request.data || {} }, {
        perfil: async (uid) => { const d = await db.collection('users').doc(uid).get(); return d.exists ? d.data() : null; },
        venta: async (folio) => { const d = await db.collection('brilloVentas').doc(folio).get(); return d.exists ? d.data() : null; },
        persona: personaParaAvisos,
        numeroWhatsapp,
        pdf: async (folio, venta) => (await pdfDeBrillo(folio, ESPERA_PDF_BOTON_MS)) || pdfTicket(venta),
        subirPdf: (pdf, nombre) => {
          if (!token || !telefonoId) throw new Error('WhatsApp no está configurado (WHATSAPP_TOKEN / WHATSAPP_TELEFONO_ID).');
          return subirPdf({ token, telefonoId, pdf, nombre });
        },
        enviar: ({ para, variables, documento, boton }) => enviarPlantilla({ token, telefonoId, para, plantilla: 'mw_ticket', idioma: IDIOMA_PLANTILLAS.value(), variables, documento, boton }),
        variables: variablesTicket,
        boton: botonTicket,
        guardar: (folio, datos) => db.collection('enviosTickets').doc(folio).set({
          ...datos, whatsappFecha: FieldValue.serverTimestamp(), whatsappVeces: FieldValue.increment(1)
        }, { merge: true })
      });
    } catch (error) {
      if (error instanceof ticketWhatsapp.ErrorTicket) throw new HttpsError(error.codigo, error.message);
      logger.error('enviarTicketWhatsapp falló', { error: error && error.message });
      throw new HttpsError('internal', `No se pudo mandar el ticket: ${String((error && error.message) || error).slice(0, 200)}`);
    }
  }
);

// ---------------------------------------------------------------------
// 4. ¿Este número es de una Emprendedora/Líder? (para el bot de WhatsApp)
// ---------------------------------------------------------------------
//
// El bot (Cloudflare) usa el mismo número que los tickets y avisos. Si una
// e/l contesta, el bot pregunta aquí y, si es e/l, no la manda al reparto
// de clientas nuevas. Para no leer a todas las personas en cada mensaje, se
// mantiene un índice telefonosEL/{52XXXXXXXXXX} (1 lectura por consulta).
// Solo responde sí/no y el primer nombre, y solo a quien trae la clave.
const COL_TELEFONOS = 'telefonosEL';

function entradaIndice(p) {
  return { esEL: p.estado !== 'baja' && p.estado !== 'inactiva', nombre: primerNombre(p), actualizado: FieldValue.serverTimestamp() };
}

exports.indiceTelefonosEL = onDocumentWritten({ document: 'personas/{personaId}', region: REGION, retry: false }, async (event) => {
  const antes = event.data.before.exists ? event.data.before.data() : null;
  const despues = event.data.after.exists ? event.data.after.data() : null;
  const telAntes = antes ? numeroWhatsapp(antes.telefono) : '';
  const telDespues = despues ? numeroWhatsapp(despues.telefono) : '';
  const lote = db.batch();
  if (telAntes && telAntes !== telDespues) lote.delete(db.collection(COL_TELEFONOS).doc(telAntes));
  if (telDespues) lote.set(db.collection(COL_TELEFONOS).doc(telDespues), { ...entradaIndice(despues), personaId: event.params.personaId });
  await lote.commit();
});

/** La primera vez arma el índice con todas las personas (después lo mantiene indiceTelefonosEL). */
async function asegurarIndice() {
  const meta = db.collection(COL_TELEFONOS).doc('_meta');
  if ((await meta.get()).exists) return;
  const snap = await db.collection('personas').get();
  let lote = db.batch(); let n = 0;
  for (const d of snap.docs) {
    const tel = numeroWhatsapp(d.data().telefono);
    if (!tel) continue;
    lote.set(db.collection(COL_TELEFONOS).doc(tel), { ...entradaIndice(d.data()), personaId: d.id });
    if (++n % 400 === 0) { await lote.commit(); lote = db.batch(); }
  }
  lote.set(meta, { armado: FieldValue.serverTimestamp(), personas: n });
  await lote.commit();
}

exports.telefonoEmprendedoraLider = onRequest({ region: 'us-central1', secrets: [BOT_SECRET] }, async (req, res) => {
  if (!BOT_SECRET.value() || req.get('x-mw-bot') !== BOT_SECRET.value()) { res.status(403).json({ error: 'sin permiso' }); return; }
  const tel = numeroWhatsapp(req.query.tel);
  if (!tel) { res.json({ esEL: false }); return; }
  await asegurarIndice();
  const d = await db.collection(COL_TELEFONOS).doc(tel).get();
  const x = d.exists ? d.data() : null;
  res.json(x && x.esEL ? { esEL: true, nombre: x.nombre || '' } : { esEL: false });
});

// ¿El WhatsApp ya es de otra persona? (inscripción, "Cambiar teléfono" y
// datos de contacto obligatorios). Con sesión (también la anónima de
// "Inscribirse"); solo responde { disponible }, sin datos de nadie.
const { revisarTelefono } = require('./telefono-unico');
exports.telefonoDisponible = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Inicia sesión de nuevo.');
  const datos = request.data || {};
  await asegurarIndice();
  const r = await revisarTelefono(db, { telefono: String(datos.telefono || ''), excepto: datos.excepto ? String(datos.excepto) : null });
  return { disponible: r.disponible };
});

// ---------------------------------------------------------------------
// 5. Corte de caja → aviso a Celia por WhatsApp (por medio del bot)
// ---------------------------------------------------------------------
//
// Cuando BRILLO cierra una caja (brilloTurnosCaja: abierta → cerrada), se
// cuentan los tickets (enviosTickets) y los avisos de la página
// (correosNotificaciones) que salieron ese día, y el bot se lo manda a
// Celia. El bot decide si va como mensaje normal o como plantilla.
const MESES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

async function enviadosDesde(coleccion, desde) {
  const s = await db.collection(coleccion).where('fecha', '>=', desde).get();
  const n = { whatsapp: 0, correo: 0, total: 0 };
  s.forEach(d => {
    const x = d.data();
    if (x.whatsapp === 'enviado') n.whatsapp++;
    if (x.correo === 'enviado') n.correo++;
    if (x.whatsapp === 'enviado' || x.correo === 'enviado') n.total++;
  });
  return n;
}

exports.avisoCorteCaja = onDocumentUpdated(
  { document: 'brilloTurnosCaja/{turnoId}', region: REGION, secrets: [BOT_SECRET], retry: false },
  async (event) => {
    const antes = event.data.before.data() || {};
    const turno = event.data.after.data() || {};
    if (antes.estado === 'cerrada' || turno.estado !== 'cerrada') return;
    if (!BOT_SECRET.value()) { logger.warn('Falta BOT_SECRET: no se avisa el corte'); return; }

    // Día del turno en hora de San Luis Potosí (UTC-6, sin horario de verano).
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(turno.fecha)) ? turno.fecha
      : new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10);
    const desde = new Date(`${fecha}T00:00:00-06:00`);
    const [tickets, avisos] = await Promise.all([
      enviadosDesde('enviosTickets', desde),
      enviadosDesde('correosNotificaciones', desde)
    ]);
    const [, m, d] = fecha.split('-').map(Number);
    const cerro = turno.cierre && turno.cierre.cerradaPor && turno.cierre.cerradaPor.nombre;
    const texto = [
      `🧾 *Corte de caja* · ${turno.caja ? `Caja ${turno.caja} · ` : ''}${d} ${MESES_CORTO[m - 1]}`,
      cerro ? `Cerró: ${cerro}` : null,
      typeof turno.numVentas === 'number' ? `Ventas del turno: ${turno.numVentas}` : null,
      `Tickets enviados hoy: ${tickets.total} (WhatsApp ${tickets.whatsapp} · correo ${tickets.correo})`,
      `Notificaciones de la página enviadas hoy: ${avisos.total} (WhatsApp ${avisos.whatsapp} · correo ${avisos.correo})`
    ].filter(Boolean).join('\n');

    try {
      const r = await fetch(URL_AVISO_BOT.value(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-mw-bot': BOT_SECRET.value() },
        body: JSON.stringify({ texto }),
        signal: AbortSignal.timeout(15000)
      });
      if (!r.ok) logger.warn('El bot no aceptó el aviso del corte', { status: r.status });
    } catch (error) {
      logger.warn('No se pudo avisar el corte al bot', { error: String(error).slice(0, 200) });
    }
  }
);

// ---------------------------------------------------------------------
// 6. enviarPiezasNuevas — BRILLO manda por el bot un carrusel con 5 o 10
//    piezas nuevas a las e/l (plantillas mw_piezas_nuevas_5 / _10). La
//    lógica y sus pruebas están en functions/piezas-nuevas.js; aquí solo
//    se conecta con Firestore y WhatsApp. Las fotos se convierten a JPG y
//    se suben a la API de medios de WhatsApp (no se publican en ningún
//    otro lado). Cada envío queda en avisosPiezasNuevas/{id}.
const piezasNuevas = require('./piezas-nuevas');
const { subirImagen, enviarPlantillaComponentes } = require('./whatsapp');

/** Bytes de una foto guardada como data URL o como dirección https. */
async function bytesDeFoto(src) {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(String(src || ''));
  if (m) return Buffer.from(m[2] ? m[3] : decodeURIComponent(m[3]), m[2] ? 'base64' : 'utf8');
  if (/^https:\/\//.test(String(src))) {
    const r = await fetch(src);
    if (!r.ok) throw new Error(`No se pudo descargar la foto (${r.status}).`);
    return Buffer.from(await r.arrayBuffer());
  }
  throw new Error('Foto con formato desconocido.');
}

/** JPG para WhatsApp: si ya es JPG se manda igual; si no (webp, png…), se convierte. */
async function aJpg(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return bytes;
  const sharp = require('sharp');
  return sharp(bytes).rotate().flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer();
}

/** Primera foto de la pieza, en el mismo orden en que la busca el catálogo. */
async function fotoPrincipalDe(producto) {
  const id = String(producto.id);
  try {
    const f = await db.collection('productosFotos').doc(id).get();
    const g = f.exists && Array.isArray(f.data().galeria) ? f.data().galeria : [];
    if (g[0] && g[0].src) return g[0].src;
  } catch (e) { /* sigue con la miniatura */ }
  if (Array.isArray(producto.galeria) && producto.galeria[0] && producto.galeria[0].src) return producto.galeria[0].src;
  if (producto.imagen) return producto.imagen;
  const mini = await db.collection('productosMiniaturas').doc(id).get().catch(() => null);
  return (mini && mini.exists && mini.data().src) || '';
}

exports.enviarPiezasNuevas = onCall(
  { region: 'us-central1', secrets: [WHATSAPP_TOKEN], memory: '1GiB', timeoutSeconds: 540 },
  async (request) => {
    const token = WHATSAPP_TOKEN.value();
    const telefonoId = WHATSAPP_TELEFONO_ID.value();
    const idioma = IDIOMA_PLANTILLAS.value();
    try {
      return await piezasNuevas.enviarPiezasNuevas({ uid: request.auth && request.auth.uid, data: request.data || {} }, {
        perfil: async (uid) => { const d = await db.collection('users').doc(uid).get(); return d.exists ? d.data() : null; },
        productos: async (ids) => {
          const docs = await db.getAll(...ids.map(id => db.collection('productos').doc(id)));
          return new Map(docs.filter(d => d.exists).map(d => [d.id, { ...d.data(), id: d.id }]));
        },
        fotoPrincipal: fotoPrincipalDe,
        personas: async () => (await db.collection('personas').get()).docs.map(d => ({ ...d.data(), id: d.id })),
        compras: async () => (await db.collection('comprasBrillo').where('fechaCuenta', '>=', piezasNuevas.fechaHaceDias(60)).get()).docs.map(d => d.data()),
        subirFoto: async (src) => {
          if (!token || !telefonoId) throw new Error('WhatsApp no está configurado (WHATSAPP_TOKEN / WHATSAPP_TELEFONO_ID).');
          return subirImagen({ token, telefonoId, jpg: await aJpg(await bytesDeFoto(src)) });
        },
        enviar: ({ para, plantilla, componentes }) => enviarPlantillaComponentes({ token, telefonoId, para, plantilla, idioma, componentes }),
        guardarRegistro: async (registro) => (await db.collection('avisosPiezasNuevas').add({ ...registro, creadoEn: FieldValue.serverTimestamp() })).id,
        esperar: (ms) => new Promise(r => setTimeout(r, ms)),
        ahora: () => Date.now()
      });
    } catch (error) {
      if (error instanceof piezasNuevas.ErrorPiezas) throw new HttpsError(error.codigo, error.message);
      logger.error('enviarPiezasNuevas falló', { error: error && error.message });
      throw new HttpsError('internal', `No se pudo mandar el aviso: ${String((error && error.message) || error).slice(0, 200)}`);
    }
  }
);

// ------------------------------------------------------------
// Existencias, apartados y pedidos de la e/l en el servidor
// (ver stock-pedidos.js). La página las llama con el protocolo de
// "callable" (js/auth-service.js → llamarFuncionMW).
// ------------------------------------------------------------
const stockPedidos = require('./stock-pedidos');
function callableEL(manejador) {
  return onCall({ region: 'us-central1' }, async (request) => {
    try {
      return await manejador(db, request.auth && request.auth.uid, request.data || {});
    } catch (error) {
      if (error instanceof stockPedidos.ErrorMW) throw new HttpsError(error.code, error.message, error.extra || null);
      logger.error('Error en función de existencias/pedidos', error);
      throw new HttpsError('internal', 'No se pudo completar. Inténtalo de nuevo.');
    }
  });
}
exports.apartarPieza = callableEL(stockPedidos.apartarPieza);
exports.quitarDeApartado = callableEL(stockPedidos.quitarDeApartado);
exports.cambiarVarianteApartado = callableEL(stockPedidos.cambiarVarianteApartado);
exports.crearPedido = callableEL(stockPedidos.crearPedido);
exports.cancelarPedido = callableEL(stockPedidos.cancelarPedido);
exports.liberarPedidosVencidos = callableEL(stockPedidos.liberarPedidosVencidos);
// Pieza por link (/apartar?l=<token>): piezas fuera del catálogo que el equipo comparte (ver pieza-por-link.js).
exports.piezaPorLink = callableEL(require('./pieza-por-link').piezaPorLink);

// ---------------------------------------------------------------------------
// Alertas de seguridad (auditoría con cuenta Staff, dic-2026). Solo registran
// y avisan en brilloAlertasSeguridad: nunca deshacen ni bloquean un cambio.
// Ver seguridad.js. Las escrituras del propio servidor (Cloud Functions, SDK
// de administración) no generan alerta.
const seguridad = require('./seguridad');
const quienEscribio = (event) => ({
  servidor: event.authType === 'system' || event.authType === 'service_account',
  uid: event.authId || null
});

exports.alertaStockSinMovimiento = onDocumentUpdatedWithAuthContext(
  { document: 'productos/{productoId}', region: REGION, retry: false },
  async (event) => {
    const q = quienEscribio(event);
    if (q.servidor) return;
    const cambios = seguridad.cambiosDeStock(event.data.before.data(), event.data.after.data());
    if (!cambios.length) return;
    const db = getFirestore();
    const productoId = event.params.productoId;
    const ahora = Date.now();
    const movs = (await db.collection('brilloMovimientosStock').where('productoId', '==', productoId).get()).docs.map(d => d.data());
    const en = new Date(ahora).toISOString();
    for (const c of cambios) {
      if (seguridad.hayMovimientoReciente(movs, c.varianteId, ahora)) continue;
      await db.collection('brilloAlertasSeguridad').add({
        tipo: 'stock_sin_movimiento', productoId, varianteId: c.varianteId, antes: c.antes, despues: c.despues,
        uid: q.uid, en, revisada: false
      });
    }
  }
);

exports.historialArbol = onDocumentUpdatedWithAuthContext(
  { document: 'brilloArbol/arbol', region: REGION, retry: false },
  async (event) => {
    const antes = event.data.before.data() || {};
    const despues = event.data.after.data() || {};
    if (antes.value === despues.value) return;
    const db = getFirestore();
    const q = quienEscribio(event);
    const en = new Date().toISOString();
    // Versión anterior (últimas 60).
    await db.collection('brilloArbolHistorial').add({ value: antes.value || '', updatedAt: antes.updatedAt || null, reemplazadaEn: en, reemplazadaPor: q.uid });
    const viejas = await db.collection('brilloArbolHistorial').orderBy('reemplazadaEn', 'desc').offset(seguridad.HISTORIAL_ARBOL).get();
    for (const d of viejas.docs) await d.ref.delete();
    if (q.servidor) return;
    let rol = null, nombre = null;
    if (q.uid) {
      const u = await db.collection('users').doc(q.uid).get();
      rol = u.exists ? u.data().rol || null : null;
      nombre = u.exists ? u.data().nombre || null : null;
    }
    const r = seguridad.revisarArbol(antes, despues, rol === 'admin');
    if (!r) return;
    await db.collection('brilloAlertasSeguridad').add({
      tipo: 'arbol_sospechoso', uid: q.uid, nombre, rol, motivo: r.motivo, personasCambiadas: r.personasCambiadas, cambios: r.cambios, en, revisada: false
    });
  }
);
