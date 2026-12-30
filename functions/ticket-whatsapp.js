// MW JOYERÍA — Ticket por WhatsApp CON BOTÓN (callable enviarTicketWhatsapp).
//
// Antes el ticket de una e/l salía solo por WhatsApp al registrarse la venta
// (ticketEmprendedoraLider). El equipo pidió que el WhatsApp salga SOLO
// cuando alguien aprieta "Enviar ticket por WhatsApp" en BRILLO; el correo
// sigue saliendo solo. Lo manda el mismo bot (plantilla mw_ticket + PDF).
//
// Aquí van las revisiones (rol, folio, venta, persona) y el envío con todo
// lo de afuera inyectado en `deps` (Firestore, Storage, Meta), para probarlo
// sin red: functions/ticket-whatsapp.test.js.

const ROLES_PUEDEN_ENVIAR = ['staff', 'encargado', 'admin'];

class ErrorTicket extends Error {
  /** `codigo`: el de HttpsError (unauthenticated, permission-denied, invalid-argument, not-found, failed-precondition). */
  constructor(codigo, mensaje) { super(mensaje); this.codigo = codigo; }
}

/** Solo personal de la tienda (staff, encargado o admin) y con la cuenta activa. */
function puedeEnviar(perfil) {
  return !!perfil && ROLES_PUEDEN_ENVIAR.includes(perfil.rol) && perfil.activa !== false;
}

/** Folio con solo letras, números, guion y guion bajo (es el id del documento). */
function folioValido(folio) {
  return typeof folio === 'string' && /^[A-Za-z0-9_-]{1,60}$/.test(folio);
}

/** Problema con la venta (null si se puede mandar). */
function problemaVenta(venta) {
  if (!venta) return 'No existe una venta con ese folio.';
  if (venta.estado !== 'completada') return 'Ese ticket no está completado (por ejemplo, está cancelado): no se manda.';
  const cliente = venta.cliente || {};
  if (!cliente.personaId || cliente.tipo === 'publico') return 'Ese ticket no es de una emprendedora o líder: no hay a quién mandarlo.';
  return null;
}

/** Problema con la persona (null si se puede mandar). `para`: su número ya validado. */
function problemaPersona(persona, para) {
  if (!persona) return 'Esa emprendedora o líder ya no tiene una cuenta activa.';
  if (!para) return 'No tiene un WhatsApp válido en su ficha.';
  if (persona.avisosWhatsapp === false) return 'Pidió no recibir mensajes por WhatsApp.';
  return null;
}

const terminacion = (para) => String(para || '').slice(-4);

/**
 * Manda el ticket de `data.folio` por WhatsApp. Se puede volver a mandar.
 * deps: perfil(uid), venta(folio), persona(personaId), numeroWhatsapp(tel),
 *       pdf(folio, venta) → Buffer, subirPdf(pdf, nombre) → id,
 *       enviar({ para, variables, documento, boton }), variables(persona, venta, folio),
 *       boton(persona), guardar(folio, datos).
 */
async function enviarTicketWhatsapp({ uid, data }, deps) {
  if (!uid) throw new ErrorTicket('unauthenticated', 'Inicia sesión de nuevo.');
  const perfil = await deps.perfil(uid);
  if (!puedeEnviar(perfil)) throw new ErrorTicket('permission-denied', 'Solo el personal de la tienda puede mandar tickets por WhatsApp.');
  const folio = data && data.folio;
  if (!folioValido(folio)) throw new ErrorTicket('invalid-argument', 'El folio no es válido.');
  const venta = await deps.venta(folio);
  const pv = problemaVenta(venta);
  if (pv) throw new ErrorTicket(venta ? 'failed-precondition' : 'not-found', pv);
  const persona = await deps.persona(String(venta.cliente.personaId));
  const para = persona ? deps.numeroWhatsapp(persona.telefono) : '';
  const pp = problemaPersona(persona, para);
  if (pp) throw new ErrorTicket('failed-precondition', pp);

  const pdf = await deps.pdf(folio, venta);
  const nombre = `Ticket ${folio}.pdf`;
  const id = await deps.subirPdf(pdf, nombre);
  await deps.enviar({ para, variables: deps.variables(persona, venta, folio), documento: { id, nombre }, boton: deps.boton(persona) });
  await deps.guardar(folio, { personaId: String(venta.cliente.personaId), whatsapp: 'enviado', whatsappPor: uid });
  return { ok: true, terminacion: terminacion(para) };
}

module.exports = { ROLES_PUEDEN_ENVIAR, ErrorTicket, puedeEnviar, folioValido, problemaVenta, problemaPersona, terminacion, enviarTicketWhatsapp };
