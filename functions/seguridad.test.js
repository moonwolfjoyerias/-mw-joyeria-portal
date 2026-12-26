// Alertas de seguridad: cálculos (sin Firebase). Datos inventados "claude_prueba".
//   node --test seguridad.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const s = require('./seguridad');

const arbol = (gente) => ({ value: JSON.stringify(gente) });
const m = (id, nombre, hist) => ({ id, fullName: nombre, leaderId: null, pointsHistory: hist });

test('stock: solo cuentan variantes que ya existían y cambiaron', () => {
  const antes = { variantes: [{ id: 'u', stock: 5 }, { id: 'v', stock: 2 }] };
  const despues = { variantes: [{ id: 'u', stock: 1 }, { id: 'v', stock: 2 }, { id: 'nueva', stock: 9 }] };
  assert.deepEqual(s.cambiosDeStock(antes, despues), [{ varianteId: 'u', antes: 5, despues: 1 }]);
});

test('stock: un movimiento de los últimos 2 minutos de esa variante cuenta; uno viejo o de otra variante no', () => {
  const ahora = Date.parse('2026-12-27T18:00:00.000Z');
  const movs = [{ varianteId: 'v', fecha: '2026-12-27T17:59:30.000Z' }, { varianteId: 'u', fecha: '2026-12-27T17:50:00.000Z' }];
  assert.equal(s.hayMovimientoReciente(movs, 'u', ahora), false);
  assert.equal(s.hayMovimientoReciente(movs, 'v', ahora), true);
});

test('árbol: Staff cambia puntos de 4 personas → sospechoso; Admin no', () => {
  const antes = arbol(['a', 'b', 'c', 'd'].map(x => m(x, `Persona ${x} Demo`, { '2027-01': { p1: 100, p2: 0 } })));
  const despues = arbol(['a', 'b', 'c', 'd'].map(x => m(x, `Persona ${x} Demo`, { '2027-01': { p1: 200, p2: 0 } })));
  const r = s.revisarArbol(antes, despues, false);
  assert.equal(r.personasCambiadas, 4);
  assert.match(r.motivo, /4 personas/);
  assert.equal(s.revisarArbol(antes, despues, true), null);
});

test('árbol: subir más de 20,000 puntos a una persona → sospechoso; 3 cambios normales no', () => {
  const antes = arbol([m('a', 'Ana Demo', { '2027-01': { p1: 1000, p2: 0 } }), m('b', 'Bea Demo', {}), m('c', 'Cris Demo', {})]);
  const normal = arbol([m('a', 'Ana Demo', { '2027-01': { p1: 1500, p2: 0 } }), m('b', 'Bea Demo', { '2027-01': { p1: 300, p2: 0 } }), m('c', 'Cris Demo', { '2027-01': { p1: 0, p2: 200 } })]);
  assert.equal(s.revisarArbol(antes, normal, false), null);
  const grande = arbol([m('a', 'Ana Demo', { '2027-01': { p1: 22000, p2: 0 } }), m('b', 'Bea Demo', {}), m('c', 'Cris Demo', {})]);
  const r = s.revisarArbol(antes, grande, false);
  assert.match(r.motivo, /20,000 puntos a Ana Demo/);
  assert.deepEqual(r.cambios, [{ id: 'a', nombre: 'Ana Demo', mes: '2027-01', antes: 1000, despues: 22000 }]);
});
