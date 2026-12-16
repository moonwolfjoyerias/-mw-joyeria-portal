// Link único para apartar (/apartar?p=…) y el destino tras iniciar sesión (js/apartar-destino.js).
//   node --test scripts/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function cargar() {
  const ctx = vm.createContext({ globalThis: {} });
  vm.runInContext(fs.readFileSync(new URL('../js/apartar-destino.js', import.meta.url), 'utf8') +
    '\n;({ idPiezaValido, rutaApartarPorRol, guardarDestinoTrasLogin, tomarDestinoTrasLogin, rutaTrasLoginConDestino, DESTINO_TRAS_LOGIN_KEY })', ctx);
  return vm.runInContext('({ idPiezaValido, rutaApartarPorRol, guardarDestinoTrasLogin, tomarDestinoTrasLogin, rutaTrasLoginConDestino, DESTINO_TRAS_LOGIN_KEY })', ctx);
}
const almacen = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };
const M = cargar();

test('solo acepta ids con letras, números, - y _', () => {
  assert.equal(M.idPiezaValido('prod_12-AB'), true);
  for (const malo of ['', 'a b', '../x', 'x?y=1', '<script>', 'ñ', 'a'.repeat(121), null, undefined, 5]) assert.equal(M.idPiezaValido(malo), false, String(malo));
});

test('ruta por rol: e/l con ?apartar=, internos a su catálogo sin él', () => {
  assert.equal(M.rutaApartarPorRol('emprendedora', 'P1'), 'portal/emprendedora/emprendedora-catalogo?apartar=P1');
  assert.equal(M.rutaApartarPorRol('lider', 'P1'), 'portal/lider/lider-catalogo?apartar=P1');
  assert.equal(M.rutaApartarPorRol('staff', 'P1'), 'portal/staff/staff-catalogo');
  assert.equal(M.rutaApartarPorRol('encargado', 'P1'), 'portal/encargado/encargado-catalogo');
  assert.equal(M.rutaApartarPorRol('admin', 'P1'), 'portal/admin/admin-catalogo');
  assert.equal(M.rutaApartarPorRol('otro', 'P1'), null);
});

test('destino guardado sirve una vez, por 30 minutos', () => {
  const a = almacen();
  const t0 = 1_000_000;
  assert.equal(M.guardarDestinoTrasLogin('P1', t0, a), true);
  assert.deepEqual(JSON.parse(a.getItem(M.DESTINO_TRAS_LOGIN_KEY)), { ruta: 'apartar', p: 'P1', hasta: t0 + 30 * 60 * 1000 });
  assert.equal(M.rutaTrasLoginConDestino('lider', t0 + 60_000, a), 'portal/lider/lider-catalogo?apartar=P1');
  assert.equal(a.getItem(M.DESTINO_TRAS_LOGIN_KEY), null, 'se borra al usarlo');
  assert.equal(M.rutaTrasLoginConDestino('lider', t0 + 60_000, a), null);
});

test('vencido o inválido se ignora (y se borra)', () => {
  const a = almacen();
  M.guardarDestinoTrasLogin('P1', 0, a);
  assert.equal(M.tomarDestinoTrasLogin(31 * 60 * 1000, a), null);
  assert.equal(a.getItem(M.DESTINO_TRAS_LOGIN_KEY), null);
  for (const crudo of ['no-json', '{"ruta":"otra","p":"P1","hasta":9e15}', '{"ruta":"apartar","p":"../x","hasta":100}', '{"ruta":"apartar","p":"P1"}']) {
    a.setItem(M.DESTINO_TRAS_LOGIN_KEY, crudo);
    assert.equal(M.tomarDestinoTrasLogin(50, a), null, crudo);
  }
  assert.equal(M.guardarDestinoTrasLogin('a b', 0, a), false);
});

test('catalogo.js define abrirModalApartar y avisa si la pieza ya no está', () => {
  const src = fs.readFileSync(new URL('../js/catalogo.js', import.meta.url), 'utf8');
  assert.match(src, /function abrirModalApartar\(productoId\)/);
  assert.match(src, /Esta pieza ya no está disponible/);
});
