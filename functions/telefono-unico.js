// ¿Este WhatsApp ya lo tiene otra persona de MW?
//
// La usan la inscripción (líder/e/l y pública), "Cambiar teléfono" y la
// ventana de datos de contacto obligatorios. Revisa el índice telefonosEL
// (lo mantiene indiceTelefonosEL en index.js) y las solicitudes de
// inscripción pendientes. Solo responde sí/no: nunca nombres ni datos.

const COL_TELEFONOS = 'telefonosEL';

/** 10 dígitos de México: quita espacios, signos y +52 / 52 / 521. '' si no queda un número válido. */
function normalTelefono(texto) {
  let d = String(texto || '').replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('521')) d = d.slice(3);
  else if (d.length === 12 && d.startsWith('52')) d = d.slice(2);
  return d.length === 10 ? d : '';
}

/**
 * @param db Firestore (admin)
 * @param {{telefono:string, excepto?:string|null}} datos  excepto = id de la persona dueña (su propio número sí se permite)
 * @returns {Promise<{disponible:boolean, valido:boolean}>}
 */
async function revisarTelefono(db, { telefono, excepto } = {}) {
  const tel = normalTelefono(telefono);
  if (!tel) return { disponible: false, valido: false };
  const indice = await db.collection(COL_TELEFONOS).doc('52' + tel).get();
  if (indice.exists && (!excepto || indice.data().personaId !== excepto)) return { disponible: false, valido: true };
  const pendientes = await db.collection('solicitudesInscripcion').where('estado', '==', 'pendiente').get();
  const enSolicitud = pendientes.docs.some(d => normalTelefono(d.data().telefono) === tel);
  return { disponible: !enSolicitud, valido: true };
}

module.exports = { normalTelefono, revisarTelefono, COL_TELEFONOS };
