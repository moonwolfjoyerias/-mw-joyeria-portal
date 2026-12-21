// Comprobante rechazado → la e/l manda otro (js/pedidos-modelo.js):
// conserva el saldo a favor que pidió usar y revisa en una transacción que
// el pedido siga rechazado.   node --test scripts/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const leer = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
const copia = o => JSON.parse(JSON.stringify(o));

function cargar(pedido) {
  const datos = new Map([[`pedidosPagados/${pedido.id}`, copia(pedido)]]);
  const avisos = [];
  const db = {
    collection: col => ({ doc: id => ({ path: `${col}/${id}` }) }),
    async runTransaction(fn) {
      const cambios = [];
      const r = await fn({
        get: async ref => ({ exists: datos.has(ref.path), data: () => copia(datos.get(ref.path)) }),
        set: (ref, d) => cambios.push([ref.path, d, true]),
        update: (ref, d) => cambios.push([ref.path, d, false])
      });
      cambios.forEach(([p, d, nuevo]) => datos.set(p, nuevo ? copia(d) : { ...datos.get(p), ...copia(d) }));
      return r;
    },
    batch() { throw new Error('ya no se usa batch'); }
  };
  const ctx = vm.createContext({
    console, window: { dispatchEvent() {} }, CustomEvent: class {}, localStorage: { getItem: () => null, setItem() {} },
    dbFirestore: db, obtenerSesionActiva: () => ({ nombre: 'Rosa', rol: 'emprendedora' }), agregarNotificacion: n => avisos.push(n)
  });
  vm.runInContext(leer('pedidos-modelo.js'), ctx);
  return { ctx, datos, avisos };
}

const FOTO = 'data:image/jpeg;base64,' + 'A'.repeat(200);
const hoy = new Date().toISOString();
const pedido = {
  id: 'PG-9', personaId: 'p-rosa', personaNombre: 'Rosa', origen: 'carrito', total: 1000, estado: 'rechazado',
  comprobante: { referencia: '111', subidoEn: hoy, saldoSolicitado: 300 },
  rechazo: { motivo: 'No se ve la referencia', por: 'Celia', en: hoy, plazo: '2999-12-31' }, historial: [], piezas: []
};

test('el reenvío conserva saldoSolicitado (300 de 1000) y queda por confirmar', async () => {
  const { ctx, datos, avisos } = cargar(pedido);
  const r = await ctx.reenviarComprobantePedido(pedido, { fotoUrl: FOTO, referencia: ' 222 ' });
  assert.equal(r.ok, true, r.error);
  const d = datos.get('pedidosPagados/PG-9');
  assert.equal(d.estado, 'por_confirmar');
  assert.equal(d.comprobante.saldoSolicitado, 300);
  assert.equal(d.comprobante.referencia, '222');
  assert.equal(datos.get('comprobantesPedidos/PG-9').fotoUrl, FOTO);
  assert.match(d.historial.at(-1).nota, /saldo a favor/);
  assert.ok(avisos.length === 0 || JSON.stringify(avisos).includes('700'));
});

test('lo que se muestra: usa $300 de saldo y transfiere $700', () => {
  const { ctx } = cargar(pedido);
  assert.deepEqual(copia(ctx.montosPagoPedido(pedido)), { total: 1000, saldo: 300, transfiere: 700 });
  assert.deepEqual(copia(ctx.montosPagoPedido({ total: 500, comprobante: { referencia: 'x' } })), { total: 500, saldo: 0, transfiere: 500 });
});

test('sin saldo a favor no agrega saldoSolicitado', async () => {
  const sinSaldo = { ...pedido, comprobante: { referencia: '1', subidoEn: hoy } };
  const { ctx, datos } = cargar(sinSaldo);
  assert.equal((await ctx.reenviarComprobantePedido(sinSaldo, { fotoUrl: FOTO, referencia: '2' })).ok, true);
  assert.equal('saldoSolicitado' in datos.get('pedidosPagados/PG-9').comprobante, false);
});

test('si el pedido ya cambió (el equipo lo canceló), no se sobrescribe', async () => {
  const { ctx, datos } = cargar({ ...pedido, estado: 'cancelado' });
  const r = await ctx.reenviarComprobantePedido(pedido, { fotoUrl: FOTO, referencia: '2' });
  assert.deepEqual(copia(r), { ok: false, error: 'Este pedido ya cambió, recarga la página.' });
  assert.equal(datos.get('pedidosPagados/PG-9').estado, 'cancelado');
  assert.equal(datos.has('comprobantesPedidos/PG-9'), false);
});
