// node --test functions/
// Avisos de piezas nuevas: validación, audiencia, carrusel y permisos.
// Nada sale a Meta ni a Firestore: todo va simulado en `deps`.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('./piezas-nuevas');
const { PLANTILLAS, definicionMeta } = require('./plantillas');
const { enviarPlantillaComponentes } = require('./whatsapp');

const AHORA = Date.parse('2026-12-16T18:00:00Z');
const prod = (i, extra = {}) => ({ id: `P${i}`, nombre: `Arete ${i}`, precioEtiqueta: 520, descuento: 30, mostrarEnCatalogo: true, variantes: [{ stock: 1 }], ...extra });
const ids = (n) => Array.from({ length: n }, (_, i) => `P${i + 1}`);
const persona = (id, extra = {}) => ({ id, nombre: 'valeria lópez', tipo: 'emprendedora', estado: 'activa', telefono: '4441234567', ...extra });

function deps({ rol = 'staff', productos = ids(5).map((_, i) => prod(i + 1)), personas = [persona('a')], compras = [], fallar = () => null } = {}) {
  const enviados = [];
  const registros = [];
  const subidas = [];
  return {
    enviados, registros, subidas,
    perfil: async () => (rol ? { rol, nombre: 'Aria', activa: true } : null),
    productos: async () => new Map(productos.map(p => [p.id, p])),
    fotoPrincipal: async (p) => (p.sinFoto ? '' : `data:image/jpeg;base64,${p.id}`),
    personas: async () => personas,
    compras: async () => compras,
    subirFoto: async (src) => { subidas.push(src); return `media-${subidas.length}`; },
    enviar: async (m) => { const e = fallar(m, enviados.length); if (e) throw e; enviados.push(m); return 'wamid'; },
    guardarRegistro: async (r) => { registros.push(r); return 'REG1'; },
    esperar: async () => {},
    ahora: () => AHORA
  };
}
const llamar = (data, d, uid = 'u1') => P.enviarPiezasNuevas({ uid, data }, d);

test('solo staff, encargado o admin pueden mandar', async () => {
  for (const rol of ['staff', 'encargado', 'admin']) {
    assert.deepEqual(await llamar({ productoIds: ids(5), audiencia: 'todas', soloContar: true }, deps({ rol })), { destinatarios: 1 });
  }
  for (const rol of ['emprendedora', 'lider', null]) {
    await assert.rejects(llamar({ productoIds: ids(5), audiencia: 'todas' }, deps({ rol })), e => e.codigo === 'permission-denied');
  }
  await assert.rejects(llamar({ productoIds: ids(5), audiencia: 'todas' }, deps(), null), e => e.codigo === 'unauthenticated');
});

test('exactamente 5 o 10 piezas, sin repetidos', () => {
  assert.equal(P.errorProductoIds(ids(5)), null);
  assert.equal(P.errorProductoIds(ids(10)), null);
  assert.match(P.errorProductoIds(ids(4)), /exactamente 5 o 10/);
  assert.match(P.errorProductoIds(ids(7)), /exactamente 5 o 10/);
  assert.match(P.errorProductoIds(['P1', 'P1', 'P2', 'P3', 'P4']), /P1 viene repetida/);
  assert.match(P.errorProductoIds(['P1', 'P2', 'P3', 'P4', '../x']), /no es válido/);
  assert.match(P.errorProductoIds('P1'), /Faltan/);
});

test('cada pieza: existe, visible, con existencia y con foto (error claro de cuál)', async () => {
  const casos = [
    [prod(3, { mostrarEnCatalogo: false }), /"Arete 3" \(P3\) no está visible/],
    [prod(3, { variantes: [{ stock: 0 }, { stock: 0 }] }), /no tiene existencia/],
    [prod(3, { sinFoto: true }), /no tiene foto/]
  ];
  for (const [malo, re] of casos) {
    const productos = ids(5).map((_, i) => (i === 2 ? malo : prod(i + 1)));
    await assert.rejects(llamar({ productoIds: ids(5), audiencia: 'todas' }, deps({ productos })), e => e.codigo === 'failed-precondition' && re.test(e.message));
  }
  const sinP3 = ids(5).map((_, i) => prod(i + 1)).filter(p => p.id !== 'P3');
  await assert.rejects(llamar({ productoIds: ids(5), audiencia: 'todas' }, deps({ productos: sinP3 })), e => /P3 no existe/.test(e.message));
});

test('audiencia: tipo, activas, teléfono de México y sin avisosPiezasNuevas=false', () => {
  const personas = [
    persona('e1'),
    persona('l1', { tipo: 'lider' }),
    persona('baja', { estado: 'baja' }),
    persona('sinTel', { telefono: '123' }),
    persona('noQuiere', { avisosPiezasNuevas: false }),
    persona('siQuiere', { avisosPiezasNuevas: true }),
    persona('staff', { tipo: 'staff' })
  ];
  const ids_ = (a, o) => P.destinatarios(personas, a, o).map(p => p.id);
  assert.deepEqual(ids_('todas'), ['e1', 'l1', 'siQuiere']);
  assert.deepEqual(ids_('lideres'), ['l1']);
  assert.deepEqual(ids_('emprendedoras'), ['e1', 'siQuiere']);
  const compras = [
    { personaId: 'e1', estado: 'confirmada', fechaCuenta: '2026-12-01' },
    { personaId: 'l1', estado: 'confirmada', fechaCuenta: '2026-10-25' },
    { personaId: 'siQuiere', estado: 'rechazada', fechaCuenta: '2026-12-10' },
    { personaId: 'noQuiere', estado: 'confirmada', fechaCuenta: '2026-12-10' }
  ];
  assert.deepEqual(ids_('compraron30', { compras, ahora: AHORA }), ['e1']);
  assert.deepEqual(ids_('compraron60', { compras, ahora: AHORA }), ['e1', 'l1']);
  assert.throws(() => P.destinatarios(personas, 'clientas'), /Audiencia no válida/);
});

test('soloContar no sube fotos ni manda nada', async () => {
  const d = deps({ personas: [persona('a'), persona('b', { avisosPiezasNuevas: false })] });
  assert.deepEqual(await llamar({ productoIds: ids(5), audiencia: 'todas', soloContar: true }, d), { destinatarios: 1 });
  assert.equal(d.subidas.length + d.enviados.length + d.registros.length, 0);
});

test('carrusel: variables de arriba y de cada tarjeta, precios y sufijo del botón', () => {
  const largo = 'Collar '.repeat(15);
  const c = P.componentesCarrusel({ persona: persona('a'), piezas: [{ producto: prod(1), mediaId: 'm1' }, { producto: prod(2, { nombre: largo, descuento: 0, precioEtiqueta: 99.5 }), mediaId: 'm2' }] });
  assert.deepEqual(c[0], { type: 'body', parameters: [{ type: 'text', text: 'Valeria' }, { type: 'text', text: '2' }] });
  const [t1, t2] = c[1].cards;
  assert.equal(t1.card_index, 0);
  assert.deepEqual(t1.components[0], { type: 'header', parameters: [{ type: 'image', image: { id: 'm1' } }] });
  assert.deepEqual(t1.components[1].parameters.map(p => p.text), ['Arete 1', '520.00', '364.00']);
  assert.deepEqual(t1.components[2], { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: 'apartar?p=P1' }] });
  const nombre2 = t2.components[1].parameters[0].text;
  assert.ok(nombre2.length <= 60 && nombre2.endsWith('…'));
  assert.deepEqual(t2.components[1].parameters.slice(1).map(p => p.text), ['99.50', '99.50']);
});

test('envío completo: fotos una vez, uno por uno, registro sin teléfono completo', async () => {
  const personas = [persona('a'), persona('b', { telefono: '+52 1 444 765 4321' }), persona('c', { telefono: '4449998877' })];
  const fallar = (m) => (m.para === '524449998877' ? Object.assign(new Error('número no tiene WhatsApp'), { status: 400, codigoMeta: 131026 }) : null);
  const d = deps({ productos: ids(10).map((_, i) => prod(i + 1)), personas, fallar });
  const r = await llamar({ productoIds: ids(10), audiencia: 'todas' }, d);
  assert.equal(d.subidas.length, 10, 'cada foto se sube una sola vez');
  assert.equal(d.enviados.length, 2);
  assert.equal(d.enviados[0].plantilla, 'mw_piezas_nuevas_10');
  assert.equal(d.enviados[1].para, '524447654321');
  assert.equal(r.enviados, 2);
  assert.deepEqual(r.fallidos, [{ personaId: 'c', telefono: '•••8877', motivo: 'número no tiene WhatsApp' }]);
  assert.deepEqual(r.por, { uid: 'u1', nombre: 'Aria' });
  assert.equal(r.audiencia, 'todas');
  assert.equal(d.registros.length, 1);
  assert.ok(!JSON.stringify(d.registros[0]).includes('4449998877'));
});

test('si Meta pide esperar (límite), se detiene y dice cuántos faltaron', async () => {
  const personas = ['a', 'b', 'c', 'd'].map(id => persona(id, { telefono: `44400000${id.charCodeAt(0)}`.slice(0, 10) }));
  const fallar = (m, n) => (n === 1 ? Object.assign(new Error('rate'), { status: 400, codigoMeta: 131056 }) : null);
  const r = await llamar({ productoIds: ids(5), audiencia: 'todas' }, deps({ personas, fallar }));
  assert.equal(r.enviados, 1);
  assert.deepEqual(r.detenido, { motivo: 'Meta pidió esperar (límite de envío)', faltaron: 3 });
});

test('plantillas del carrusel: 5 y 10 tarjetas iguales, MARKETING, textos dentro de los límites', () => {
  for (const [nombre, n] of [['mw_piezas_nuevas_5', 5], ['mw_piezas_nuevas_10', 10]]) {
    const def = PLANTILLAS[nombre];
    const meta = definicionMeta(nombre, { encabezadoHandle: 'h' });
    assert.equal(meta.category, 'MARKETING');
    assert.equal(meta.language, 'es_MX');
    assert.equal(meta.components[0].text.length <= 1024, true);
    const tarjetas = meta.components[1].cards;
    assert.equal(tarjetas.length, n);
    assert.ok(tarjetas.every(t => JSON.stringify(t) === JSON.stringify(tarjetas[0])));
    assert.equal(tarjetas[0].components[0].format, 'IMAGE');
    assert.ok(def.tarjeta.length <= 160);
    assert.ok(!/\{\{\d+\}\}$/.test(def.tarjeta) && !/\{\{\d+\}\}$/.test(def.cuerpo), 'no termina en variable');
    const boton = tarjetas[0].components[2].buttons[0];
    assert.equal(boton.url, 'https://mwjoyeriayaccesorios.com/{{1}}');
    assert.ok(boton.text.length <= 25);
  }
});

test('el envío a Meta usa los componentes tal cual y marca el límite (fetch simulado)', async () => {
  const original = global.fetch;
  const llamadas = [];
  global.fetch = async (url, op) => { llamadas.push({ url, body: JSON.parse(op.body) }); return { ok: false, status: 400, json: async () => ({ error: { code: 131056, message: 'pair rate limit' } }) }; };
  try {
    await assert.rejects(enviarPlantillaComponentes({ token: 't', telefonoId: '123', para: '524441234567', plantilla: 'mw_piezas_nuevas_5', componentes: [{ type: 'body', parameters: [] }] }),
      e => P.esLimite(e));
    assert.equal(llamadas[0].url, 'https://graph.facebook.com/v21.0/123/messages');
    assert.equal(llamadas[0].body.template.name, 'mw_piezas_nuevas_5');
  } finally { global.fetch = original; }
});
