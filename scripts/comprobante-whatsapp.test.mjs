// El comprobante de un pedido se manda por WhatsApp (js/pedidos-modelo.js):
// sin subir foto ni referencia en el portal.   node --test scripts/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const codigo = readFileSync(new URL('../js/pedidos-modelo.js', import.meta.url), 'utf8');
const ctx = vm.createContext({ console, window: { dispatchEvent() {} }, CustomEvent: class {}, localStorage: { getItem: () => null, setItem() {} }, dbFirestore: null });
vm.runInContext(codigo, ctx);

test('link de WhatsApp al 444 810 0805 con pedido, nombre y total', () => {
  const url = ctx.linkWhatsappComprobante({ id: 'PG-123', personaNombre: 'Ana Demo', total: 1250 });
  assert.ok(url.startsWith('https://wa.me/524448100805?text='));
  assert.equal(decodeURIComponent(url.split('text=')[1]), 'Hola, mando el comprobante de mi pedido PG-123 · Ana Demo · Total $1,250');
});

test('texto: con saldo a favor dice cuánto tiene; sin saldo no lo menciona', () => {
  assert.equal(ctx.textoComprobanteWhatsapp(300), 'Cuando transfieras, manda tu comprobante por WhatsApp al 444 810 0805. Si quieres usar tu saldo a favor ($300 disponible), dilo en el mensaje. Cuando lo revisemos, te llega tu ticket.');
  assert.equal(ctx.textoComprobanteWhatsapp(0), 'Cuando transfieras, manda tu comprobante por WhatsApp al 444 810 0805. Cuando lo revisemos, te llega tu ticket.');
});

test('la ventana de pago ya no sube foto, referencia ni usa la casilla de saldo; reenviarComprobantePedido se conserva', () => {
  const ventana = codigo.slice(codigo.indexOf('function abrirModalPagoDisponiblePedido'), codigo.indexOf('function _historial('));
  for (const fuera of ['type="file"', 'pagoDisponibleRef', 'pagoUsarSaldo', 'Enviar comprobante', 'Pagar con mi saldo a favor']) assert.ok(!ventana.includes(fuera), fuera);
  assert.ok(ventana.includes('Mandar comprobante por WhatsApp'));
  assert.equal(typeof ctx.reenviarComprobantePedido, 'function');
  const mipedido = readFileSync(new URL('../js/mi-pedido-carrito.js', import.meta.url), 'utf8');
  assert.ok(!mipedido.includes('reenviarComprobantePedido('), 'Mi pedido ya no reenvía comprobantes');
  assert.match(mipedido, /pago_disponible: 'Manda tu comprobante por WhatsApp'/);
});
