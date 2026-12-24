// Pieza por link (/apartar?l=<token>): destino tras iniciar sesión y que la
// pieza NO salga en el catálogo ni en catalogoPublico. Solo funciones, sin red.
//   node --test scripts/pieza-por-link.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const leer = f => fs.readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
function cargarDestino() {
  const ctx = vm.createContext({ globalThis: {} });
  vm.runInContext(leer('apartar-destino.js'), ctx);
  return vm.runInContext('({ tokenLinkValido, rutaLinkPorRol, guardarDestinoLink, tomarDestinoGuardado, rutaTrasLoginConDestino, DESTINO_TRAS_LOGIN_KEY })', ctx);
}
const almacen = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };
const M = cargarDestino();
const TOKEN = 'claudePruebaTok3nLink01';

test('token: 16 a 64 letras, números, - o _', () => {
  assert.equal(M.tokenLinkValido(TOKEN), true);
  for (const malo of ['', 'corto', 'claude-oculta', 'a b'.repeat(8), '../../../../../../x', 'x'.repeat(65), null, 5]) assert.equal(M.tokenLinkValido(malo), false, String(malo));
});

test('ruta por rol con ?l= (solo e/l)', () => {
  assert.equal(M.rutaLinkPorRol('emprendedora', TOKEN), `portal/emprendedora/emprendedora-catalogo?l=${TOKEN}`);
  assert.equal(M.rutaLinkPorRol('lider', TOKEN), `portal/lider/lider-catalogo?l=${TOKEN}`);
  assert.equal(M.rutaLinkPorRol('staff', TOKEN), null);
  assert.equal(M.rutaLinkPorRol('emprendedora', 'corto'), 'portal/emprendedora/emprendedora-catalogo');
});

test('sobrevive al login (mw_destinoTrasLogin) una sola vez, 30 minutos', () => {
  const a = almacen();
  assert.equal(M.guardarDestinoLink(TOKEN, 1000, a), true);
  assert.equal(JSON.parse(a.getItem(M.DESTINO_TRAS_LOGIN_KEY)).ruta, 'link');
  assert.equal(M.rutaTrasLoginConDestino('lider', 2000, a), `portal/lider/lider-catalogo?l=${TOKEN}`);
  assert.equal(M.rutaTrasLoginConDestino('lider', 3000, a), null, 'ya se usó');
  M.guardarDestinoLink(TOKEN, 0, a);
  assert.equal(M.tomarDestinoGuardado(31 * 60 * 1000, a), null, 'vencido');
  assert.equal(M.guardarDestinoLink('corto', 0, a), false);
});

test('la pieza fuera del catálogo NO sale en el catálogo, Recién llegado, búsqueda ni catalogoPublico', () => {
  // Las mismas funciones de la página (se toman del código, no se copian).
  const sync = leer('catalogo-firestore-sync.js');
  const fn = (src, nombre) => src.slice(src.indexOf(`function ${nombre}(`), src.indexOf('\n}\n', src.indexOf(`function ${nombre}(`)) + 2);
  const ctx = vm.createContext({});
  vm.runInContext(`${fn(sync, '_variantesConExistencia')}\n${fn(sync, 'productoEsPublico')}`, ctx);
  const oculta = { id: 'claude-oculta', mostrarEnCatalogo: false, variantes: [{ id: 'v7', stock: 2 }] };
  const visible = { id: 'claude-visible', mostrarEnCatalogo: true, variantes: [{ id: 'v1', stock: 1 }] };
  assert.equal(vm.runInContext('productoEsPublico', ctx)(oculta), false);
  assert.equal(vm.runInContext('productoEsPublico', ctx)(visible), true);
  // Catálogo de la e/l (y su buscador y "Recién llegado"): obtenerCatalogoReal filtra igual.
  const cat = leer('catalogo.js');
  const ctx2 = vm.createContext({ obtenerCatalogoStaffStorage: () => [oculta, visible] });
  vm.runInContext(fn(cat, 'obtenerCatalogoReal'), ctx2);
  assert.deepEqual(vm.runInContext('obtenerCatalogoReal()', ctx2).map(p => p.id), ['claude-visible']);
  assert.match(leer('novedades-inicio.js'), /mostrarEnCatalogo !== false/);
  // La pieza del link solo se pinta en su ventana: abrirPiezaPorLink no la agrega al catálogo.
  const abrir = fn(cat, 'abrirPiezaPorLink');
  assert.doesNotMatch(abrir, /guardarCatalogo|setCatalogo|CATALOGO\s*=|\.push\(/);
});
