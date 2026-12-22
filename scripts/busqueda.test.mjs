// Buscador del catálogo (js/busqueda-sinonimos.js) y link /buscar?q= (js/apartar-destino.js).
//   node --test scripts/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({ globalThis: {} });
for (const f of ['busqueda-sinonimos.js', 'apartar-destino.js']) vm.runInContext(fs.readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8'), ctx);
const M = vm.runInContext('({ interpretarBusqueda, coincideBusqueda, textoBusquedaValido, rutaBuscarPorRol, guardarDestinoBusqueda, guardarDestinoTrasLogin, tomarDestinoTrasLogin, rutaTrasLoginConDestino, DESTINO_TRAS_LOGIN_KEY })', ctx);
const almacen = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };
const plano = x => JSON.parse(JSON.stringify(x));

// Piezas inventadas (texto que se busca: nombre, categoría, subcategoría, color, material, calidad, descripción).
const PIEZAS = {
  pulseraNino: 'Esclava Osito Pulseras Infantil Dorado Oro laminado premium Para los más pequeños',
  pulseraDama: 'Pulsera Tenis Pulseras Dorado Oro laminado premium Para dama',
  pulseraNinoStd: 'Pulsera Estrella Pulseras Niña Dorado Oro laminado standard',
  buhoHombre: 'Dije Búho Dijes Amarillo Oro laminado premium Para caballero',
  buhoMujer: 'Arete Búho Aretes Dorado Oro laminado premium Para dama',
  cruz: 'Dije Cruz Lisa Dijes religiosos Dorado Oro laminado premium',
  guadalupe: 'Medalla Virgen de Guadalupe Dijes religiosos Dorado Oro laminado premium',
  cadena: 'Cadena Cubana Cadenas Dorado Oro laminado premium'
};
const encuentra = q => { const b = M.interpretarBusqueda(q); return Object.keys(PIEZAS).filter(k => M.coincideBusqueda(PIEZAS[k], b)); };

test('"¿tienen pulseras premium para niño?"', () => {
  const b = M.interpretarBusqueda('¿Tienen pulseras premium para niño?');
  assert.equal(b.texto, 'pulseras premium niño');
  assert.deepEqual(encuentra('¿Tienen pulseras premium para niño?'), ['pulseraNino']);
});

test('"piezas de búho para hombre"', () => {
  assert.equal(M.interpretarBusqueda('piezas de búho para hombre').texto, 'búho hombre');
  assert.deepEqual(encuentra('piezas de búho para hombre'), ['buhoHombre']);
  assert.deepEqual(encuentra('BUHO caballero'), ['buhoHombre']);
});

test('"dije de cruz y medalla de la Virgen de Guadalupe": dos piezas', () => {
  const b = M.interpretarBusqueda('dije de cruz y medalla de la Virgen de Guadalupe');
  assert.equal(b.texto, 'dije cruz y medalla Virgen');
  assert.equal(b.partes.length, 2);
  assert.deepEqual(encuentra('dije de cruz y medalla de la Virgen de Guadalupe'), ['cruz', 'guadalupe']);
});

test('sin acentos ni mayúsculas; todas las palabras; saludos ignorados', () => {
  assert.deepEqual(encuentra('Buen día, ¿hay CADENAS?'), ['cadena']);
  assert.deepEqual(encuentra('pulsera dama'), ['pulseraDama']);
  assert.deepEqual(encuentra('collar de perlas'), []);
  assert.equal(M.interpretarBusqueda('hola, buenas tardes').partes.length, 0);
});

test('q válido: de 1 a 80 caracteres', () => {
  assert.equal(M.textoBusquedaValido('pulseras niño'), true);
  assert.equal(M.textoBusquedaValido('a'.repeat(80)), true);
  for (const malo of ['', '   ', 'a'.repeat(81), '<script>', 'x\u0000y', null, 5]) assert.equal(M.textoBusquedaValido(malo), false, String(malo));
});

test('ruta por rol: su catálogo con ?q=', () => {
  assert.equal(M.rutaBuscarPorRol('emprendedora', 'pulseras niño'), 'portal/emprendedora/emprendedora-catalogo?q=pulseras%20ni%C3%B1o');
  assert.equal(M.rutaBuscarPorRol('lider', 'búho'), 'portal/lider/lider-catalogo?q=b%C3%BAho');
  assert.equal(M.rutaBuscarPorRol('staff', 'búho'), null);
});

test('destino de búsqueda sobrevive al login, una vez y por 30 minutos', () => {
  const a = almacen();
  const t0 = 1_000_000;
  assert.equal(M.guardarDestinoBusqueda('pulseras premium niño', t0, a), true);
  assert.deepEqual(plano(JSON.parse(a.m.get(M.DESTINO_TRAS_LOGIN_KEY))), { ruta: 'buscar', q: 'pulseras premium niño', hasta: t0 + 30 * 60 * 1000 });
  assert.equal(M.rutaTrasLoginConDestino('emprendedora', t0 + 60_000, a), 'portal/emprendedora/emprendedora-catalogo?q=pulseras%20premium%20ni%C3%B1o');
  assert.equal(M.rutaTrasLoginConDestino('emprendedora', t0 + 60_000, a), null);
  M.guardarDestinoBusqueda('búho', t0, a);
  assert.equal(M.rutaTrasLoginConDestino('lider', t0 + 31 * 60 * 1000, a), null);
  assert.equal(M.guardarDestinoBusqueda('a'.repeat(81), t0, a), false);
  // El de apartar sigue igual; tomarDestinoTrasLogin solo regresa piezas.
  M.guardarDestinoTrasLogin('P1', t0, a);
  assert.equal(M.rutaTrasLoginConDestino('lider', t0 + 1000, a), 'portal/lider/lider-catalogo?apartar=P1');
  M.guardarDestinoBusqueda('búho', t0, a);
  assert.equal(M.tomarDestinoTrasLogin(t0 + 1000, a), null);
});
