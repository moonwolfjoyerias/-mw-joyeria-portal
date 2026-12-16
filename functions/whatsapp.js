// Envío por WhatsApp (API oficial de Meta, la misma app y número del bot).
//
// Los mensajes que inicia la tienda deben usar PLANTILLAS aprobadas por Meta
// (ver functions/README.md, "WhatsApp"): una para el ticket (con el PDF) y
// otra para los avisos de la cuenta. El token y el ID del número viven en
// Secret Manager / parámetros, nunca en el código.

const API = 'https://graph.facebook.com/v21.0';

/** Número para la API: 52 + 10 dígitos (México). Vacío si no sirve. */
function numeroWhatsapp(telefono) {
  const d = String(telefono || '').replace(/\D/g, '');
  if (d.length === 10) return '52' + d;
  if (d.length === 12 && d.startsWith('52')) return d;
  if (d.length === 13 && d.startsWith('521')) return '52' + d.slice(3);
  return '';
}

/**
 * Texto para una variable de plantilla: Meta no acepta saltos de línea,
 * tabuladores ni más de 4 espacios seguidos, y lo limita en largo.
 */
function textoVariable(texto, max = 900) {
  const t = String(texto || '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t || '-';
}

/** Sube un PDF a WhatsApp y regresa su id (para adjuntarlo en la plantilla). */
async function subirPdf({ token, telefonoId, pdf, nombre }) {
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', 'application/pdf');
  form.append('file', new Blob([pdf], { type: 'application/pdf' }), nombre);
  const r = await fetch(`${API}/${telefonoId}/media`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) throw new Error(`WhatsApp no aceptó el PDF: ${r.status} ${JSON.stringify(j.error || j).slice(0, 200)}`);
  return j.id;
}

/**
 * Manda una plantilla. variables = textos del cuerpo en orden ({{1}}, {{2}}…).
 * boton = la parte variable de la dirección del botón (si la plantilla tiene botón de URL).
 */
async function enviarPlantilla({ token, telefonoId, para, plantilla, idioma = 'es_MX', variables = [], documento, boton }) {
  const componentes = [];
  if (documento) componentes.push({ type: 'header', parameters: [{ type: 'document', document: { id: documento.id, filename: documento.nombre } }] });
  if (variables.length) componentes.push({ type: 'body', parameters: variables.map(v => ({ type: 'text', text: textoVariable(v) })) });
  if (boton) componentes.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: boton }] });
  const r = await fetch(`${API}/${telefonoId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: para, type: 'template', template: { name: plantilla, language: { code: idioma }, components: componentes } })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`WhatsApp rechazó el mensaje: ${r.status} ${JSON.stringify(j.error || j).slice(0, 300)}`);
  return (j.messages && j.messages[0] && j.messages[0].id) || '';
}

/** Sube una foto JPG a WhatsApp y regresa su id (encabezado de cada tarjeta del carrusel). */
async function subirImagen({ token, telefonoId, jpg, nombre = 'pieza.jpg' }) {
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', 'image/jpeg');
  form.append('file', new Blob([jpg], { type: 'image/jpeg' }), nombre);
  const r = await fetch(`${API}/${telefonoId}/media`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) throw new Error(`WhatsApp no aceptó la foto: ${r.status} ${JSON.stringify(j.error || j).slice(0, 200)}`);
  return j.id;
}

/**
 * Manda una plantilla con los componentes ya armados (carrusel de piezas
 * nuevas). Si Meta la rechaza, el error lleva `status` y `codigoMeta` para
 * saber si fue por límite de envío.
 */
async function enviarPlantillaComponentes({ token, telefonoId, para, plantilla, idioma = 'es_MX', componentes }) {
  const r = await fetch(`${API}/${telefonoId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: para, type: 'template', template: { name: plantilla, language: { code: idioma }, components: componentes } })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(`WhatsApp rechazó el mensaje: ${r.status} ${JSON.stringify(j.error || j).slice(0, 300)}`);
    e.status = r.status;
    e.codigoMeta = j.error && j.error.code;
    throw e;
  }
  return (j.messages && j.messages[0] && j.messages[0].id) || '';
}

module.exports = { numeroWhatsapp, textoVariable, subirPdf, enviarPlantilla, subirImagen, enviarPlantillaComponentes };
