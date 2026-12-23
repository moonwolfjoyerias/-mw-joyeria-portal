// node --test functions/   (con FIRESTORE_EMULATOR_HOST; sin emulador se salta)
// Existencias, apartados y pedidos en el servidor, contra el EMULADOR de
// Firestore (proyecto propio "claude-prueba-reglas"; nunca la base real).
// Datos inventados "claude_prueba".
const { test, before } = require('node:test');
const assert = require('node:assert/strict');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const omitir = !HOST && 'sin FIRESTORE_EMULATOR_HOST (emulador apagado)';
let db, sp;

const producto = (stock, extra = {}) => ({
  nombre: 'Anillo Prueba', codigo: 'ANIX-CLAUDE', categoria: 'Anillos', material: 'oro-laminado', colorOro: 'Dorado',
  precioEtiqueta: 1000, descuento: 40, mostrarEnCatalogo: true, disponible: stock > 0,
  variantes: [{ id: 'v7', talla: '7', color: '', stock }, { id: 'v8', talla: '8', color: '', stock: 2 }], claude_prueba: true, ...extra
});
const stockDe = async (id, v = 'v7') => (await db.collection('productos').doc(id).get()).data().variantes.find(x => x.id === v).stock;
const stockResumen = async (id, v = 'v7') => {
  const parte = sp.parteResumen(id, 2);
  return (await db.collection('catalogoResumen').doc(parte).get()).data().productos[id].variantes.find(x => x.id === v).stock;
};
const ventanaNueva = (id, personaId) => ({ id, usuarioId: personaId, usuarioNombre: 'Ana Demo', estado: 'pendiente', categoria: 'normal', apartados: [], auditoria: [], claude_prueba: true });

before(async () => {
  if (omitir) return;
  process.env.GCLOUD_PROJECT = 'claude-prueba-reglas';
  const { initializeApp } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  db = getFirestore(initializeApp({ projectId: 'claude-prueba-reglas' }, 'claude-prueba-stock'));
  sp = require('./stock-pedidos');
  await fetch(`http://${HOST}/emulator/v1/projects/claude-prueba-reglas/databases/(default)/documents`, { method: 'DELETE' });
  const b = db.batch();
  b.set(db.doc('users/claude-uid-ana'), { rol: 'emprendedora', personaId: 'claude-prueba-ana', nombre: 'Ana Demo', activa: true });
  b.set(db.doc('users/claude-uid-lia'), { rol: 'lider', personaId: 'claude-prueba-lia', nombre: 'Líder Demo', activa: true });
  b.set(db.doc('users/claude-uid-staff'), { rol: 'staff', nombre: 'Staff Demo', activa: true });
  b.set(db.doc('personas/claude-prueba-ana'), { nombre: 'Ana', apellidos: 'Demo', usuario: 'MW-DEMO-1', telefono: '4440000000', tipo: 'emprendedora', categoria: 'normal', claude_prueba: true });
  b.set(db.doc('personas/claude-prueba-lia'), { nombre: 'Líder', apellidos: 'Demo', usuario: 'MW-DEMO-2', telefono: '4440000000', tipo: 'lider', categoria: 'foranea', claude_prueba: true });
  for (const [id, s] of [['claude-p1', 3], ['claude-p2', 1], ['claude-p3', 5]]) b.set(db.doc(`productos/${id}`), producto(s));
  b.set(db.doc('catalogoMeta/resumen'), { partes: 2, generadoEn: '2026-12-01T00:00:00.000Z' });
  const partes = { p0: {}, p1: {} };
  for (const [id, s] of [['claude-p1', 3], ['claude-p2', 1], ['claude-p3', 5]]) partes[sp.parteResumen(id, 2)][id] = producto(s);
  b.set(db.doc('catalogoResumen/p0'), { productos: partes.p0 });
  b.set(db.doc('catalogoResumen/p1'), { productos: partes.p1 });
  b.set(db.doc('configuracionVersiones/claude-envio'), { tipo: 'pedidos', parametro: 'envio_foranea', valor: 150, vigenteDesde: '2026-01-01' });
  await b.commit();
});

test('apartar: descuenta en productos y resumen, el precio sale del catálogo (no del celular)', { skip: omitir }, async () => {
  const r = await sp.apartarPieza(db, 'claude-uid-ana', {
    ventanaId: 'claude-v1', ventanaNueva: ventanaNueva('claude-v1', 'claude-prueba-ana'),
    pieza: { id: 'pz1', productoId: 'claude-p1', varianteId: 'v7', producto: 'Falso', total: 1, precioEtiqueta: 1 }
  });
  assert.equal(r.pieza.total, 600); // 1000 − 40 %
  assert.equal(r.pieza.precioEtiqueta, 1000);
  assert.equal(await stockDe('claude-p1'), 2);
  assert.equal(await stockResumen('claude-p1'), 2);
  const v = (await db.doc('ventanasApartado/claude-v1').get()).data();
  assert.equal(v.apartados.length, 1);
  assert.equal(v.apartados[0].estado, 'activa');
  const movs = await db.collection('brilloMovimientosStock').where('productoId', '==', 'claude-p1').get();
  assert.equal(movs.size, 1);
});

test('quitar: regresa la existencia y marca la pieza cancelada', { skip: omitir }, async () => {
  await sp.apartarPieza(db, 'claude-uid-ana', { ventanaId: 'claude-v1', pieza: { id: 'pz2', productoId: 'claude-p1', varianteId: 'v7' } });
  assert.equal(await stockDe('claude-p1'), 1);
  const r = await sp.quitarDeApartado(db, 'claude-uid-ana', { ventanaId: 'claude-v1', piezaIds: ['pz2'], cambioCliente: 'Quitó "Anillo Prueba"' });
  assert.equal(r.quitadas, 1);
  assert.equal(await stockDe('claude-p1'), 2);
  assert.equal(await stockResumen('claude-p1'), 2);
  const p = (await db.doc('ventanasApartado/claude-v1').get()).data().apartados.find(x => x.id === 'pz2');
  assert.equal(p.estado, 'cancelada');
  // Quitar otra vez la misma no regresa dos veces.
  await assert.rejects(sp.quitarDeApartado(db, 'claude-uid-ana', { ventanaId: 'claude-v1', piezaIds: ['pz2'] }), /ya no están activas/);
  assert.equal(await stockDe('claude-p1'), 2);
});

test('cambiar variante: aparta la nueva y regresa la anterior', { skip: omitir }, async () => {
  const r = await sp.cambiarVarianteApartado(db, 'claude-uid-ana', { ventanaId: 'claude-v1', piezaId: 'pz1', varianteId: 'v8' });
  assert.equal(r.etiqueta, '8');
  assert.equal(await stockDe('claude-p1', 'v7'), 3);
  assert.equal(await stockDe('claude-p1', 'v8'), 1);
});

test('la ventana de otra persona no se toca', { skip: omitir }, async () => {
  await assert.rejects(sp.apartarPieza(db, 'claude-uid-lia', { ventanaId: 'claude-v1', pieza: { id: 'pz9', productoId: 'claude-p3', varianteId: 'v7' } }), /no es tuyo/);
  await assert.rejects(sp.quitarDeApartado(db, 'claude-uid-lia', { ventanaId: 'claude-v1', piezaIds: ['pz1'] }), /no es tuyo/);
  await assert.rejects(sp.apartarPieza(db, 'claude-uid-staff', { ventanaId: 'claude-v1', pieza: { id: 'x', productoId: 'claude-p3', varianteId: 'v7' } }), /solo para cuentas de emprendedora o líder/);
  await assert.rejects(sp.apartarPieza(db, null, { ventanaId: 'claude-v1', pieza: { id: 'x', productoId: 'claude-p3', varianteId: 'v7' } }), /Inicia sesión/);
});

test('dos e/l apartan la ÚLTIMA pieza al mismo tiempo: solo una gana', { skip: omitir }, async () => {
  const intentos = await Promise.allSettled([
    sp.apartarPieza(db, 'claude-uid-ana', { ventanaId: 'claude-v2', ventanaNueva: ventanaNueva('claude-v2', 'claude-prueba-ana'), pieza: { id: 'u1', productoId: 'claude-p2', varianteId: 'v7' } }),
    sp.apartarPieza(db, 'claude-uid-lia', { ventanaId: 'claude-v3', ventanaNueva: { ...ventanaNueva('claude-v3', 'claude-prueba-lia'), usuarioNombre: 'Líder Demo' }, pieza: { id: 'u2', productoId: 'claude-p2', varianteId: 'v7' } })
  ]);
  assert.equal(intentos.filter(x => x.status === 'fulfilled').length, 1);
  assert.match(intentos.find(x => x.status === 'rejected').reason.message, /Ya no hay existencia/);
  assert.equal(await stockDe('claude-p2'), 0);
  assert.equal(await stockResumen('claude-p2'), 0);
});

test('pedido del carrito: precio FALSO se ignora; total, envío y existencia del servidor', { skip: omitir }, async () => {
  const r = await sp.crearPedido(db, 'claude-uid-lia', { piezas: [
    { id: 'c1', productoId: 'claude-p3', varianteId: 'v7', total: 1, precioEtiqueta: 1, producto: 'Falso' },
    { id: 'c2', productoId: 'claude-p3', varianteId: 'v7', total: 0.01 }
  ] });
  assert.deepEqual(r.pedido.piezas.map(p => p.total), [600, 600]);
  assert.equal(r.pedido.subtotal, 1200);
  assert.equal(r.pedido.envio, 150); // foránea, debajo del envío gratis
  assert.equal(r.pedido.total, 1350);
  assert.equal(r.pedido.personaId, 'claude-prueba-lia');
  assert.equal(r.pedido.estado, 'esperando_bolsita');
  assert.equal(await stockDe('claude-p3'), 3);
  const guardado = (await db.doc(`pedidosPagados/${r.pedido.id}`).get()).data();
  assert.equal(guardado.total, 1350);
  // Sin existencia suficiente: no se crea nada ni se descuenta.
  await assert.rejects(sp.crearPedido(db, 'claude-uid-lia', { piezas: [{ id: 'c3', productoId: 'claude-p3', varianteId: 'v7' }, { id: 'c4', productoId: 'claude-p2', varianteId: 'v7' }] }), /Ya no hay existencia/);
  assert.equal(await stockDe('claude-p3'), 3);
});

test('cancelar pedido: regresa la existencia; otra persona no puede', { skip: omitir }, async () => {
  const { pedido } = await sp.crearPedido(db, 'claude-uid-ana', { piezas: [{ id: 'c5', productoId: 'claude-p3', varianteId: 'v8' }] });
  assert.equal(await stockDe('claude-p3', 'v8'), 1);
  await assert.rejects(sp.cancelarPedido(db, 'claude-uid-lia', { pedidoId: pedido.id }), /no es tuyo/);
  const r = await sp.cancelarPedido(db, 'claude-uid-ana', { pedidoId: pedido.id, motivo: 'claude_prueba' });
  assert.equal(r.piezas, 1);
  assert.equal(await stockDe('claude-p3', 'v8'), 2);
  assert.equal((await db.doc(`pedidosPagados/${pedido.id}`).get()).data().estado, 'cancelado');
  await assert.rejects(sp.cancelarPedido(db, 'claude-uid-ana', { pedidoId: pedido.id }), /ya no se puede cancelar/);
  assert.equal(await stockDe('claude-p3', 'v8'), 2);
});

test('rechazado sin otro comprobante a tiempo: vence y regresa las piezas (una sola vez)', { skip: omitir }, async () => {
  const { pedido } = await sp.crearPedido(db, 'claude-uid-ana', { piezas: [{ id: 'c6', productoId: 'claude-p3', varianteId: 'v8' }] });
  await db.doc(`pedidosPagados/${pedido.id}`).update({ estado: 'rechazado', rechazo: { en: '2026-01-01T12:00:00.000Z', plazo: '2026-01-01' } });
  assert.equal(await stockDe('claude-p3', 'v8'), 1);
  assert.equal((await sp.liberarPedidosVencidos(db, 'claude-uid-ana')).liberados, 1);
  assert.equal((await sp.liberarPedidosVencidos(db, 'claude-uid-ana')).liberados, 0);
  assert.equal(await stockDe('claude-p3', 'v8'), 2);
  assert.equal((await db.doc(`pedidosPagados/${pedido.id}`).get()).data().estado, 'vencido');
});
