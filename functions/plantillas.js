// Plantillas de WhatsApp de MW Joyería (las aprueba Meta) y cómo cada aviso
// del portal / BRILLO se convierte en una de ellas.
//
// Los avisos ya existen como texto en la colección "notificaciones" (los
// crean el portal y BRILLO con frases fijas). Aquí se reconoce cada frase y
// se sacan sus datos para la plantilla que le toca; lo que no se reconozca
// sale con la plantilla general (mw_aviso) y el texto completo. Así no hay
// que tocar cada lugar que crea un aviso.
//
// {{1}} siempre es el primer nombre de la persona (lo pone index.js).
// El botón de cada plantilla abre su página del portal: la dirección cambia
// según sea emprendedora o líder, por eso el botón es de URL con variable.

const PORTAL_BASE = 'https://moonwolfjoyerias.github.io/-mw-joyeria-portal/portal/';
const ZONA = 'America/Mexico_City';

// pagina: clave de PAGINAS_PORTAL (index.js) a la que lleva el botón.
const PLANTILLAS = {
  mw_ticket: {
    boton: 'Ver mis compras', pagina: 'compras', encabezado: 'documento',
    cuerpo: '💜✨ ¡Gracias por tu compra, {{1}}! ✨💜\n\n🧾 Ticket: {{2}}\n💰 Total: {{3}}\n📅 Fecha: {{4}}\n\n📎 Aquí te dejamos tu ticket en PDF.\n💍 También lo encuentras en Mis compras de tu portal.\n\n📲 ¿Dudas? Escríbenos al 444 810 0805',
    ejemplo: ['Valeria', '26-200-000187', '$920.40', '15 de diciembre de 2026']
  },
  mw_apartado_por_vencer: {
    boton: 'Ver mi apartado', pagina: 'apartados',
    cuerpo: '⏰💜 ¡{{1}}, tu apartado está por vencer!\n\n💍 Piezas apartadas: {{2}}\n📅 Vence: {{3}}\n💰 Falta por pagar: {{4}}\n\n✨ Liquídalo a tiempo para no perder tus piezas.\n\n📲 ¿Necesitas ayuda? 444 810 0805',
    ejemplo: ['Valeria', '3 piezas', 'mañana 16 de diciembre, 6:00 p.m.', '$540.00']
  },
  mw_apartado_vencido: {
    boton: 'Ver mi apartado', pagina: 'apartados',
    cuerpo: '💜 Hola, {{1}}\n\n⌛ Tu apartado de {{2}} venció el {{3}}.\n\n💬 Escríbenos al 444 810 0805 y con gusto te decimos qué sigue con tus piezas.',
    ejemplo: ['Valeria', '3 piezas', '15 de diciembre']
  },
  mw_pago_apartado: {
    boton: 'Ver mi pedido', pagina: 'apartados',
    cuerpo: '💜✨ ¡Recibimos tu pago, {{1}}! ✨💜\n\n💰 Monto: {{2}}\n🔒 {{3}}\n\n💍 Puedes ver tu pedido en tu portal.',
    ejemplo: ['Valeria', '$50.00', 'Tus piezas ya quedaron aseguradas en tu pedido.']
  },
  mw_pieza_quitada: {
    boton: 'Ver mi pedido', pagina: 'apartados',
    cuerpo: '💜 Hola, {{1}}\n\n📦 Quitamos de tu pedido: {{2}}\n📝 Motivo: {{3}}\n\n💬 Si tienes dudas, escríbenos al 444 810 0805.',
    ejemplo: ['Valeria', 'Arete flor cuatro pétalos', 'La pieza tenía un defecto']
  },
  mw_pieza_regreso: {
    boton: 'Ver mi pedido', pagina: 'apartados',
    cuerpo: '🎉💜 ¡Buenas noticias, {{1}}!\n\n💍 La pieza {{2}} volvió a tu pedido.\n\n✨ Entra a tu portal para verla.',
    ejemplo: ['Valeria', 'Arete flor cuatro pétalos']
  },
  mw_pedido_cancelado: {
    boton: 'Ir al catálogo', pagina: 'catalogo',
    cuerpo: '💜 Hola, {{1}}\n\n❌ Cancelamos tu pedido porque no recibimos tu depósito mínimo de {{2}}.\n🔓 Tus piezas quedaron liberadas.\n\n✨ Si todavía las quieres, puedes volver a seleccionarlas desde el catálogo.',
    ejemplo: ['Valeria', '$50']
  },
  mw_comision: {
    boton: 'Ver mi cuenta', pagina: 'cuenta',
    cuerpo: '💜✨ ¡{{1}}, tu comisión ya está lista! ✨💜\n\n📅 Periodo: {{2}}\n💰 {{3}}\n\n🙌 Gracias por hacer crecer tu equipo MW.',
    ejemplo: ['Nancy', 'Noviembre 2026 (Periodo 2)', '$1,250.00 en dinero']
  },
  mw_rango: {
    boton: 'Ver mi cuenta', pagina: 'cuenta',
    cuerpo: '🎊👑 ¡Felicidades, {{1}}! 👑🎊\n\n💜 Tu rango subió a {{2}}.\n\n✨ Sigue así, vas increíble.',
    ejemplo: ['Nancy', 'Líder Oro']
  },
  mw_premio: {
    boton: 'Ver mi cuenta', pagina: 'cuenta',
    cuerpo: '🎉💍 ¡Felicidades, {{1}}! 💍🎉\n\n🎁 Ganaste: {{2}}\n📍 {{3}}\n\n📲 ¿Dudas? 444 810 0805',
    ejemplo: ['Valeria', 'Collar de regalo', 'Pasa a recogerlo a partir del 15 de enero.']
  },
  mw_compra_no_confirmada: {
    boton: 'Ver mis compras', pagina: 'compras',
    cuerpo: '💜 Hola, {{1}}\n\n⚠️ Tu compra de {{2}} no se confirmó en la tienda, así que todavía no cuenta para tu Plan MW.\n📝 Motivo: {{3}}\n\n💬 Escríbenos al 444 810 0805 para resolverlo.',
    ejemplo: ['Valeria', 'Arete flor cuatro pétalos', 'No encontramos el ticket de la compra']
  },
  mw_deseo_disponible: {
    boton: 'Ver mi lista', pagina: 'deseos',
    cuerpo: '✨💜 ¡Buena noticia, {{1}}!\n\n💍 Ya está disponible lo que pediste en tu lista de deseos: {{2}}\n\n🛍️ Entra a tu portal para seleccionarlo.',
    ejemplo: ['Valeria', 'Arete flor cuatro pétalos']
  },
  mw_aviso: {
    boton: 'Abrir mi portal', pagina: null, // el botón lleva al link del aviso
    cuerpo: '💜 Hola, {{1}}\n\n🔔 Tienes un aviso nuevo en tu cuenta de MW Joyería:\n{{2}}\n\n✨ También lo ves en la campana de tu portal.',
    ejemplo: ['Valeria', 'Tu solicitud de evento "Expo Navidad" fue aprobada — ya está publicada en el calendario.']
  }
};

// Avisos de piezas nuevas (enviarPiezasNuevas en index.js): carrusel de
// tarjetas (MARKETING). El cuerpo de arriba lleva {{1}} nombre y {{2}}
// número de piezas; cada tarjeta, foto + {{1}} pieza, {{2}} precio
// etiqueta y {{3}} precio para la e/l, y un botón al link único de la pieza
// (sitio público: /apartar?p=<productoId>, ver apartar.html).
const SITIO_BASE = 'https://mwjoyeriayaccesorios.com/';
const CUERPO_PIEZAS_NUEVAS = '✨💜 ¡Llegaron piezas nuevas a MW Joyería! 💜✨\n\nHola {{1}} 👋 Te traemos {{2}} piezas recién llegadas. Desliza para verlas 👉\n\n💍 Apártalas tú misma desde el catálogo, en un minuto y sin esperar respuesta.\n⏰ Las piezas únicas vuelan, ¡que no te ganen la tuya!';
// Meta no acepta que el texto termine en una variable: por eso el ✨ final.
const TARJETA_PIEZA_NUEVA = '💍 {{1}}\n🏷️ Etiqueta ${{2}} · 💜 Para ti ${{3}} ✨';
const piezasNuevas = (tarjetas) => ({
  boton: 'Apartar 💜', pagina: null, carrusel: true, tarjetas,
  cuerpo: CUERPO_PIEZAS_NUEVAS,
  ejemplo: ['Valeria', String(tarjetas)],
  tarjeta: TARJETA_PIEZA_NUEVA,
  ejemploTarjeta: ['Arete flor cuatro pétalos', '520.00', '364.00'],
  ejemploBoton: 'apartar?p=prod123'
});
PLANTILLAS.mw_piezas_nuevas_5 = piezasNuevas(5);
PLANTILLAS.mw_piezas_nuevas_10 = piezasNuevas(10);

/** Texto plano: sin etiquetas HTML (algunos avisos traen íconos) ni espacios de más. */
function limpiar(texto) {
  return String(texto || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}
const sinPunto = (t) => String(t || '').trim().replace(/[.\s]+$/, '');
const conPunto = (t) => { const s = sinPunto(t); return s ? `${s}.` : s; };
const mayuscula = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);

const pesos = (n) => `$${Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const piezasTexto = (n) => `${n} pieza${Number(n) === 1 ? '' : 's'}`;

function diaMes(fecha, conAnio = false) {
  return new Date(fecha).toLocaleDateString('es-MX', { timeZone: ZONA, day: 'numeric', month: 'long', ...(conAnio ? { year: 'numeric' } : {}) });
}
function hora(fecha) {
  return new Date(fecha).toLocaleTimeString('es-MX', { timeZone: ZONA, hour: 'numeric', minute: '2-digit', hour12: true })
    .replace(/\s+/g, ' ').replace(/a\.?\s?m\.?/i, 'a.m.').replace(/p\.?\s?m\.?/i, 'p.m.');
}
/** "15 de diciembre de 2026" */
function fechaLarga(fecha) { return diaMes(fecha, true); }
/** "mañana 16 de diciembre, 6:00 p.m." / "hoy 15 de diciembre, 8:00 p.m." */
function fechaVence(fecha, ahora = Date.now()) {
  const dia = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: ZONA });
  const hoy = dia(ahora);
  const manana = dia(ahora + 86400000);
  const d = dia(fecha);
  const prefijo = d === hoy ? 'hoy ' : d === manana ? 'mañana ' : '';
  return `${prefijo}${diaMes(fecha)}, ${hora(fecha)}`;
}

/** Lo que falta por pagar de un apartado: saldo de sus piezas activas menos el depósito (como al liquidar). */
function faltaPorPagar(ventana) {
  const activas = (ventana.apartados || []).filter(p => p.estado === 'activa');
  const saldo = activas.reduce((t, p) => t + Number(p.saldo ?? p.total ?? 0), 0);
  return Math.max(0, Math.round((saldo - Number(ventana.depositoApartadoDisponible || 0)) * 100) / 100);
}

/** Id del apartado dentro del id del aviso: NOTIF-vence1d-{ventana}-{fecha} */
function ventanaDelAviso(idAviso) {
  const m = /^NOTIF-(?:vence1d|vence2h|vencidoel)-(.+)-\d+$/.exec(String(idAviso || ''));
  return m ? m[1] : null;
}

/**
 * Plantilla para un aviso. `ventana` (opcional) es el apartado del aviso de
 * vencimiento, ya leído de Firestore. Regresa { nombre, datos } donde datos
 * son las variables {{2}} en adelante.
 */
function plantillaDeAviso(aviso, { ventana = null, ahora = Date.now() } = {}) {
  const t = limpiar(aviso.texto);
  let m;

  if ((m = /^Tu (?:pedido|apartado) de (\d+) piezas? vence en menos de/.exec(t)) && ventana && ventana.fechaVencimiento) {
    return { nombre: 'mw_apartado_por_vencer', datos: [piezasTexto(m[1]), fechaVence(ventana.fechaVencimiento, ahora), pesos(faltaPorPagar(ventana))] };
  }
  if ((m = /^Tu apartado de (.+?) venció el (.+?)\./.exec(t))) {
    return { nombre: 'mw_apartado_vencido', datos: [m[1], m[2]] };
  }
  if ((m = /^Confirmamos tu depósito de (\$[\d.,]+): (.+)$/.exec(t))) {
    return { nombre: 'mw_pago_apartado', datos: [m[1], mayuscula(conPunto(m[2]))] };
  }
  if ((m = /^Recibimos (\$[\d.,]+) más para tu pedido: (.+)$/.exec(t))) {
    return { nombre: 'mw_pago_apartado', datos: [m[1], mayuscula(conPunto(m[2]))] };
  }
  if ((m = /^¡Tu pago de (\$[\d.,]+) quedó confirmado! (.+)$/.exec(t))) {
    return { nombre: 'mw_pago_apartado', datos: [m[1], m[2]] };
  }
  if ((m = /^Quitamos "(.+?)" de tu pedido\. Motivo: (.+)$/.exec(t))) {
    return { nombre: 'mw_pieza_quitada', datos: [m[1], mayuscula(sinPunto(m[2]))] };
  }
  if ((m = /^¡Buenas noticias! "(.+?)" volvió a tu pedido/.exec(t))) {
    return { nombre: 'mw_pieza_regreso', datos: [m[1]] };
  }
  if ((m = /^Cancelamos tu pedido porque no recibimos tu depósito mínimo de (\$[\d.,]*\d)/.exec(t))) {
    return { nombre: 'mw_pedido_cancelado', datos: [m[1]] };
  }
  if ((m = /^Se pagó tu comisión del periodo (.+?): (.+)$/.exec(t))) {
    return { nombre: 'mw_comision', datos: [m[1], sinPunto(m[2])] };
  }
  if ((m = /^Tu comisión del periodo (.+?) \((\$[\d.,]+)(?: MXN)?\) se guardó como saldo a favor/.exec(t))) {
    return { nombre: 'mw_comision', datos: [m[1], `${m[2]} MXN como saldo a favor para tu próxima compra`] };
  }
  if ((m = /^¡Felicidades! Tu rango subió a (.+?)\. Sigue así/.exec(t))) {
    return { nombre: 'mw_rango', datos: [m[1]] };
  }
  if ((m = /^¡Felicidades! Ganaste "(.+?)" por cumplir .+? Pasa a partir del (.+?) para recogerlo/.exec(t))) {
    return { nombre: 'mw_premio', datos: [m[1], `Pasa a recogerlo a partir del ${m[2]}.`] };
  }
  if ((m = /^¡Ganaste la rifa! (.+)$/.exec(t))) {
    return { nombre: 'mw_premio', datos: ['La rifa del mes', conPunto(m[1])] };
  }
  if ((m = /^Tu compra de "(.+?)" no se confirmó en la tienda.*? Motivo: (.+)$/.exec(t))) {
    return { nombre: 'mw_compra_no_confirmada', datos: [m[1], mayuscula(sinPunto(m[2]))] };
  }
  if ((m = /^¡Buena noticia! Ya está disponible lo que pediste en tu lista de deseos: (.+?)\.(?: Toca aquí.*)?$/.exec(t))) {
    return { nombre: 'mw_deseo_disponible', datos: [m[1]] };
  }
  return { nombre: 'mw_aviso', datos: [t.slice(0, 700)] };
}

/** Parte variable del botón: "emprendedora/emprendedora-apartados.html" (sin la base de PORTAL_BASE). */
function sufijoBoton(urlCompleta) {
  const u = String(urlCompleta || '');
  return u.startsWith(PORTAL_BASE) ? u.slice(PORTAL_BASE.length) : 'emprendedora/emprendedora-portal.html';
}

/**
 * Definición para crear la plantilla en Meta (POST /{waba}/message_templates).
 * `encabezadoHandle`: el ejemplo del PDF ya subido (solo mw_ticket).
 */
function definicionMeta(nombre, { encabezadoHandle } = {}) {
  const p = PLANTILLAS[nombre];
  if (p.carrusel) {
    // Carrusel: mismo formato en todas las tarjetas (foto + texto + botón de URL).
    const tarjeta = {
      components: [
        { type: 'HEADER', format: 'IMAGE', ...(encabezadoHandle ? { example: { header_handle: [encabezadoHandle] } } : {}) },
        { type: 'BODY', text: p.tarjeta, example: { body_text: [p.ejemploTarjeta] } },
        { type: 'BUTTONS', buttons: [{ type: 'URL', text: p.boton, url: `${SITIO_BASE}{{1}}`, example: [`${SITIO_BASE}${p.ejemploBoton}`] }] }
      ]
    };
    return {
      name: nombre, language: 'es_MX', category: 'MARKETING',
      components: [
        { type: 'BODY', text: p.cuerpo, example: { body_text: [p.ejemplo] } },
        { type: 'CAROUSEL', cards: Array.from({ length: p.tarjetas }, () => JSON.parse(JSON.stringify(tarjeta))) }
      ]
    };
  }
  const componentes = [];
  if (p.encabezado === 'documento') {
    componentes.push({ type: 'HEADER', format: 'DOCUMENT', ...(encabezadoHandle ? { example: { header_handle: [encabezadoHandle] } } : {}) });
  }
  componentes.push({ type: 'BODY', text: p.cuerpo, example: { body_text: [p.ejemplo] } });
  componentes.push({
    type: 'BUTTONS',
    buttons: [{ type: 'URL', text: p.boton, url: `${PORTAL_BASE}{{1}}`, example: [`${PORTAL_BASE}emprendedora/emprendedora-portal.html`] }]
  });
  return { name: nombre, language: 'es_MX', category: 'UTILITY', components: componentes };
}

module.exports = { PLANTILLAS, PORTAL_BASE, SITIO_BASE, plantillaDeAviso, ventanaDelAviso, faltaPorPagar, fechaLarga, fechaVence, sufijoBoton, definicionMeta, limpiar };
