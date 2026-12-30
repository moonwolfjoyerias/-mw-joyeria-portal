// node --test functions/
// Ticket por WhatsApp con botón (ticket-whatsapp.js): rol, folio, venta,
// persona y envío. Nada sale a Meta ni a Firestore: todo va simulado en
// `deps`. Datos inventados "claude_prueba".
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const T = require('./ticket-whatsapp');
const { numeroWhatsapp } = require('./whatsapp');

const venta = (extra = {}) => ({
  folio: 'claude_prueba_26-200-000901', estado: 'completada', fechaLocal: '2026-12-29T19:10:00.000Z', totales: { total: 864 },
  cliente: { tipo: 'emprendedora', personaId: 'claude_prueba_ana', nombre: 'Ana Demo' }, ...extra
});
const persona = (extra = {}) => ({ nombre: 'Ana', apellidos: 'Demo', tipo: 'emprendedora', estado: 'activa', telefono: '444 000 1234', ...extra });

function deps({ rol = 'encargado', v = venta(), p = persona() } = {}) {
  const enviados = []; const guardados = []; const subidos = [];
  return {
    enviados, guardados, subidos,
    perfil: async () => (rol ? { rol, nombre: 'Caja Demo', activa: true } : null),
    venta: async () => v,
    persona: async () => p,
    numeroWhatsapp,
    pdf: async () => Buffer.from('%PDF claude_prueba'),
    subirPdf: async (pdf, nombre) => { subidos.push(nombre); return 'media-claude'; },
    enviar: async (m) => { enviados.push(m); },
    variables: (per, ven, folio) => [per.nombre, folio, '$864.00', '29 de diciembre de 2026'],
    boton: () => 'emprendedora/emprendedora-mis-compras',
    guardar: async (folio, datos) => { guardados.push({ folio, ...datos }); }
  };
}
const llamar = (d, data = { folio: 'claude_prueba_26-200-000901' }, uid = 'claude-uid') => T.enviarTicketWhatsapp({ uid, data }, d);
const rechaza = async (d, codigo, texto, data, uid) => {
  await assert.rejects(llamar(d, data, uid), e => e instanceof T.ErrorTicket && e.codigo === codigo && (!texto || texto.test(e.message)));
  assert.equal(d.enviados.length, 0, 'no debe mandar nada');
};

test('staff, encargado y admin lo mandan: mw_ticket con PDF, botón y registro; regresa la terminación', async () => {
  for (const rol of ['staff', 'encargado', 'admin']) {
    const d = deps({ rol });
    const r = await llamar(d);
    assert.deepEqual(r, { ok: true, terminacion: '1234' });
    assert.equal(d.enviados.length, 1);
    assert.deepEqual(d.enviados[0], {
      para: '524440001234', variables: ['Ana', 'claude_prueba_26-200-000901', '$864.00', '29 de diciembre de 2026'],
      documento: { id: 'media-claude', nombre: 'Ticket claude_prueba_26-200-000901.pdf' }, boton: 'emprendedora/emprendedora-mis-compras'
    });
    assert.deepEqual(d.guardados, [{ folio: 'claude_prueba_26-200-000901', personaId: 'claude_prueba_ana', whatsapp: 'enviado', whatsappPor: 'claude-uid' }]);
  }
});

test('se puede volver a mandar (cada vez guarda de nuevo)', async () => {
  const d = deps();
  await llamar(d); await llamar(d);
  assert.equal(d.enviados.length, 2);
  assert.equal(d.guardados.length, 2);
});

test('sin sesión: unauthenticated; e/l o sin perfil: permission-denied', async () => {
  await rechaza(deps(), 'unauthenticated', /Inicia sesión/, undefined, null);
  await rechaza(deps({ rol: 'emprendedora_lider' }), 'permission-denied', /personal de la tienda/);
  await rechaza(deps({ rol: null }), 'permission-denied');
});

test('folio: solo letras, números, guion y guion bajo', async () => {
  for (const f of ['../ventas', 'a/b', '', ' 26-1', 'x'.repeat(61), 123, null]) await rechaza(deps(), 'invalid-argument', /folio/, { folio: f });
  assert.equal(T.folioValido('26-200-000901'), true);
  assert.equal(T.folioValido('B_20261229_001'), true);
});

test('venta: que exista, completada y de una e/l', async () => {
  await rechaza(deps({ v: null }), 'not-found', /No existe una venta/);
  await rechaza(deps({ v: venta({ estado: 'cancelada' }) }), 'failed-precondition', /no está completado/);
  await rechaza(deps({ v: venta({ cliente: { tipo: 'publico', personaId: null, nombre: 'Público general' } }) }), 'failed-precondition', /no es de una emprendedora/);
  await rechaza(deps({ v: venta({ cliente: { tipo: 'emprendedora', nombre: 'Sin cuenta' } }) }), 'failed-precondition', /no es de una emprendedora/);
});

test('persona: WhatsApp válido y que no haya pedido dejar de recibir', async () => {
  await rechaza(deps({ p: persona({ telefono: '123' }) }), 'failed-precondition', /No tiene un WhatsApp válido en su ficha/);
  await rechaza(deps({ p: persona({ telefono: '' }) }), 'failed-precondition', /No tiene un WhatsApp válido en su ficha/);
  await rechaza(deps({ p: persona({ avisosWhatsapp: false }) }), 'failed-precondition', /Pidió no recibir mensajes por WhatsApp/);
  await rechaza(deps({ p: null }), 'failed-precondition', /cuenta activa/);
});

test('index.js: el ticket ya no sale solo por WhatsApp; el correo sí, y los avisos de la campana no cambian', () => {
  const src = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
  const ticket = src.slice(src.indexOf('exports.ticketEmprendedoraLider'), src.indexOf('const variablesTicket'));
  assert.match(ticket, /whatsapp: async \(\) => 'con_boton'/);
  assert.doesNotMatch(ticket, /enviarPlantilla\(/);
  assert.match(ticket, /correoBrevo\(/);
  assert.match(ticket, /estado: estado\.correo === 'enviado' \? 'enviado' : 'sin_enviar'/);
  const campana = src.slice(src.indexOf('exports.correoNotificacionEmprendedoraLider'), src.indexOf('exports.cambiarPasswordCuenta'));
  assert.match(campana, /whatsapp: async \(\) => \{/);
  assert.match(campana, /enviarPlantilla\(/);
  const callable = src.slice(src.indexOf('exports.enviarTicketWhatsapp'));
  assert.match(callable, /region: 'us-central1', secrets: \[WHATSAPP_TOKEN\], memory: '512MiB', timeoutSeconds: 120/);
  assert.match(callable, /plantilla: 'mw_ticket'/);
  assert.match(callable, /whatsappVeces: FieldValue\.increment\(1\)/);
});
