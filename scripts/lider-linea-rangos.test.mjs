// Inicio de Líder: la línea Sin Rango → Plata → Oro → Diamante → Corona
// marca ✓ solo en los rangos que la persona ya TIENE; el siguiente es la
// meta y los demás quedan vacíos (antes salía ✓ en todos aunque no tuviera
// ninguno).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({ console, window: {}, document: { addEventListener: () => {}, getElementById: () => null } });
vm.runInContext(fs.readFileSync(path.join(RAIZ, 'js/lider-ejemplo.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(RAIZ, 'js/lider.js'), 'utf8'), ctx);
const estados = (idx) => [...ctx.estadosLineaRangos(idx, 5)];

test('sin rango: ningún ✓, Plata es la meta', () => {
  assert.deepEqual(estados(0), ['actual', 'meta', 'pendiente', 'pendiente', 'pendiente']);
});

test('a medio camino (Oro): ✓ hasta Oro, Diamante es la meta', () => {
  assert.deepEqual(estados(2), ['alcanzado', 'alcanzado', 'alcanzado', 'meta', 'pendiente']);
});

test('rango más alto (Corona): ✓ en todos, sin meta', () => {
  assert.deepEqual(estados(4), ['alcanzado', 'alcanzado', 'alcanzado', 'alcanzado', 'alcanzado']);
});

test('la compra personal dice lo mismo en todos lados', () => {
  assert.equal(ctx.textoPeriodoCompraLider('plata'), 'en cada periodo');
  assert.equal(ctx.textoPeriodoCompraLider('corona'), 'en el periodo de consolidación');
  for (const archivo of ['js/lider.js', 'js/lider-cuenta.js', 'js/plan-mw-admin.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(RAIZ, archivo), 'utf8'), /ambos periodos/, archivo);
  }
});
