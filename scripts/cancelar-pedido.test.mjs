// La e/l cancela su propio pedido (js/pedidos-modelo.js), solo antes de pagar.
// Correr con:  node --test scripts/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const leer = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
const copia = o => JSON.parse(JSON.stringify(o));

function cargar(pedido) {
  const datos = new Map([[pedido.id, copia(pedido)]]);
  const restaurados = [];
  const avisos = [];
  const db = {
    collection: () => ({ doc: id => ({ id }) }),
    async runTransaction(fn) {
      const cambios = [];
      const r = await fn({
        get: async ref => ({ exists: datos.has(ref.id), data: () => copia(datos.get(ref.id)) }),
        update: (ref, d) => cambios.push([ref.id, d])
      });
      cambios.forEach(([id, d]) => datos.set(id, { ...datos.get(id), ...copia(d) }));
      return r;
    }
  };
  const ctx = vm.createContext({
    console, window: { dispatchEvent() {} }, CustomEvent: class {}, localStorage: { getItem: () => null, setItem() {} },
    dbFirestore: db,
    obtenerSesionActiva: () => ({ nombre: 'Rosa', rol: 'emprendedora' }),
    restaurarStockVariante: async (p, v) => { restaurados.push(`${p}/${v}`); },
    agregarNotificacion: n => avisos.push(n)
  });
  vm.runInContext(leer('pedidos-modelo.js'), ctx);
  return { ctx, datos, restaurados, avisos };
}

const base = {
  id: 'PG-1', personaId: 'p-rosa', personaNombre: 'Rosa', origen: 'carrito', total: 700, historial: [],
  piezas: [
    { id: 'a', productoId: 'prod1', varianteId: 'v1', producto: 'Anillo', total: 350 },
    { id: 'b', productoId: 'prod2', varianteId: 'v2', producto: 'Arete', total: 350, bolsita: { estado: 'no' } }
  ]
};

test('solo antes de pagar y solo pedidos del carrito', () => {
  const { ctx } = cargar(base);
  for (const e of ['esperando_bolsita', 'pago_disponible', 'rechazado']) assert.equal(ctx.puedeCancelarPedidoPropio({ ...base, estado: e }), true, e);
  for (const e of ['por_confirmar', 'en_caja', 'confirmado', 'en_bolsita', 'enviado', 'entregado', 'cancelado', 'vencido']) assert.equal(ctx.puedeCancelarPedidoPropio({ ...base, estado: e }), false, e);
  assert.equal(ctx.puedeCancelarPedidoPropio({ ...base, estado: 'pago_disponible', origen: 'apartado' }), false);
});

test('cancela: estado, motivo, piezas al catálogo (menos la que no estaba) y aviso a la tienda', async () => {
  const pedido = { ...base, estado: 'pago_disponible' };
  const { ctx, datos, restaurados, avisos } = cargar(pedido);
  const r = await ctx.cancelarPedidoPropio(pedido, 'Me equivoqué');
  assert.equal(r.ok, true);
  const d = datos.get('PG-1');
  assert.equal(d.estado, 'cancelado');
  assert.equal(d.cancelacion.motivo, 'Me equivoqué');
  assert.equal(d.cancelacion.rol, 'emprendedora_lider');
  assert.equal(d.historial.at(-1).estado, 'cancelado');
  assert.deepEqual(restaurados, ['prod1/v1']);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0].texto, /canceló su pedido/);
});

test('si la tienda ya lo avanzó, no cancela ni regresa piezas', async () => {
  const pedido = { ...base, estado: 'pago_disponible' };
  const { ctx, datos, restaurados } = cargar({ ...pedido, estado: 'por_confirmar' });
  const r = await ctx.cancelarPedidoPropio(pedido, '');
  assert.equal(r.ok, false);
  assert.equal(datos.get('PG-1').estado, 'por_confirmar');
  assert.deepEqual(restaurados, []);
});
