// node --test functions/   (con FIRESTORE_EMULATOR_HOST; sin emulador se salta)
// Pieza por link (/apartar?l=<token>) contra el EMULADOR de Firestore
// (proyecto propio "claude-prueba-reglas"; nunca la base real). Datos
// inventados "claude_prueba".
const { test, before } = require('node:test');
const assert = require('node:assert/strict');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const omitir = !HOST && 'sin FIRESTORE_EMULATOR_HOST (emulador apagado)';
let db, sp, pl;

const TOKEN = 'claudePruebaTok3nLink01';
const oculta = (stocks, extra = {}) => ({
  nombre: 'Anillo Oculto Demo', codigo: 'MWOCU01', categoria: 'Anillos', material: 'oro-laminado', colorOro: 'Dorado',
  precioEtiqueta: 800, descuento: 40, mostrarEnCatalogo: false, disponible: stocks.some(s => s > 0),
  costo: 123, notas: 'interna claude_prueba', ultimaAccion: { fecha: '2026-01-01T00:00:00.000Z', empleado: 'Staff Demo' },
  variantes: [{ id: 'v6', talla: '6', color: '', stock: stocks[0] }, { id: 'v7', talla: '7', color: '', stock: stocks[1] }], claude_prueba: true, ...extra
});
const link = (productoId, extra = {}) => ({ productoId, activo: true, creadoPor: 'Staff Demo', creadoEn: '2026-12-24T12:00:00.000Z', claude_prueba: true, ...extra });

before(async () => {
  if (omitir) return;
  process.env.GCLOUD_PROJECT = 'claude-prueba-reglas';
  const { initializeApp } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  db = getFirestore(initializeApp({ projectId: 'claude-prueba-reglas' }, 'claude-prueba-link'));
  sp = require('./stock-pedidos');
  pl = require('./pieza-por-link');
  await fetch(`http://${HOST}/emulator/v1/projects/claude-prueba-reglas/databases/(default)/documents`, { method: 'DELETE' });
  const b = db.batch();
  b.set(db.doc('users/claude-uid-ana'), { rol: 'emprendedora', personaId: 'claude-prueba-ana', nombre: 'Ana Demo', activa: true });
  b.set(db.doc('users/claude-uid-staff'), { rol: 'staff', nombre: 'Staff Demo', activa: true });
  b.set(db.doc('personas/claude-prueba-ana'), { nombre: 'Ana', apellidos: 'Demo', usuario: 'MW-DEMO-1', telefono: '4440000000', tipo: 'emprendedora', categoria: 'normal', claude_prueba: true });
  b.set(db.doc('productos/claude-oculta'), oculta([0, 2]));
  b.set(db.doc('productosMiniaturas/claude-oculta'), { src: 'data:image/webp;base64,Q0xBVURF' });
  b.set(db.doc('productos/claude-agotada'), oculta([0, 0]));
  b.set(db.doc(`linksPieza/${TOKEN}`), link('claude-oculta'));
  b.set(db.doc('linksPieza/claudePruebaApagado01'), link('claude-oculta', { activo: false, apagadoPor: 'Staff Demo', apagadoEn: '2026-12-24T13:00:00.000Z' }));
  b.set(db.doc('linksPieza/claudePruebaAgotada01'), link('claude-agotada'));
  await b.commit();
});

test('link válido: la pieza con solo lo necesario (sin datos internos) y precio e/l del servidor', { skip: omitir }, async () => {
  const r = await pl.piezaPorLink(db, 'claude-uid-ana', { token: TOKEN });
  assert.deepEqual(r.pieza, {
    id: 'claude-oculta', nombre: 'Anillo Oculto Demo', categoria: 'Anillos', subcategoria: '', material: 'oro-laminado', colorOro: 'Dorado',
    foto: 'data:image/webp;base64,Q0xBVURF', precioEtiqueta: 800, precioEl: 480,
    variantes: [{ id: 'v7', etiqueta: '7', color: '', talla: '7', stock: 2 }]
  });
  for (const k of ['costo', 'notas', 'ultimaAccion', 'codigo', 'descuento', 'mostrarEnCatalogo']) assert.equal(k in r.pieza, false, k);
});

test('apagado, sin existencia, inexistente o token raro: "Esta pieza ya no está disponible"', { skip: omitir }, async () => {
  for (const token of ['claudePruebaApagado01', 'claudePruebaAgotada01', 'claudePruebaNoExiste1', 'corto', '../x', 'claude-oculta']) {
    await assert.rejects(pl.piezaPorLink(db, 'claude-uid-ana', { token }), e => e.message === pl.NO_DISPONIBLE && e.code === 'not-found', token);
  }
});

test('solo con sesión de e/l', { skip: omitir }, async () => {
  await assert.rejects(pl.piezaPorLink(db, null, { token: TOKEN }), e => e.code === 'unauthenticated');
  await assert.rejects(pl.piezaPorLink(db, 'claude-uid-staff', { token: TOKEN }), e => e.code === 'permission-denied');
});

test('apartarPieza la acepta aunque no esté en el catálogo y queda en su ventana como cualquier otra', { skip: omitir }, async () => {
  const r = await sp.apartarPieza(db, 'claude-uid-ana', {
    ventanaId: 'claude-v-link', ventanaNueva: { id: 'claude-v-link', usuarioId: 'claude-prueba-ana', usuarioNombre: 'Ana Demo', estado: 'pendiente', categoria: 'normal', apartados: [], auditoria: [], claude_prueba: true },
    pieza: { id: 'pz-link-1', productoId: 'claude-oculta', varianteId: 'v7', producto: 'x', total: 1 }
  });
  assert.equal(r.pieza.total, 480);
  assert.equal(r.pieza.estado, 'activa');
  const v = (await db.doc('ventanasApartado/claude-v-link').get()).data();
  assert.equal(v.apartados.length, 1);
  assert.equal(v.apartados[0].productoId, 'claude-oculta');
  const p = (await db.doc('productos/claude-oculta').get()).data();
  assert.equal(p.variantes.find(x => x.id === 'v7').stock, 1);
  assert.equal(p.mostrarEnCatalogo, false, 'sigue fuera del catálogo');
  // Con la última pieza apartada, el link ya no la ofrece.
  await sp.apartarPieza(db, 'claude-uid-ana', { ventanaId: 'claude-v-link', pieza: { id: 'pz-link-2', productoId: 'claude-oculta', varianteId: 'v7' } });
  await assert.rejects(pl.piezaPorLink(db, 'claude-uid-ana', { token: TOKEN }), e => e.message === pl.NO_DISPONIBLE);
});
