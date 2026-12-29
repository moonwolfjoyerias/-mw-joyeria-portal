// "Tus comisiones a la fecha" por periodo y textos de "Árbol de tu equipo"
// (js/comisiones-periodo.js sobre lo que ya calcula js/arbol-datos.js).
// No cambia ningún cálculo. Datos inventados "claude_prueba".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({ console, window: { addEventListener() {}, dispatchEvent() {} }, setTimeout: () => 0, CustomEvent: class {} });
vm.runInContext(fs.readFileSync(path.join(RAIZ, 'js/arbol-datos.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(RAIZ, 'js/comisiones-periodo.js'), 'utf8'), ctx);
const A = ctx.window.ArbolMW;
const CP = ctx.window.ComisionesPeriodo;
const cerca = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);

const persona = (id, leaderId, pts) => ({
  id, fullName: `Claude Prueba ${id}`, leaderId, portalPersonaId: id === 'lider' ? 'claude_prueba_lider' : undefined,
  pointsHistory: Object.fromEntries(Object.entries(pts).map(([mk, [p1, p2]]) => [mk, { p1, p2 }]))
});
// Líder con compra personal suficiente en P1 y poca en P2 (dic 2026), y su equipo en dos líneas.
A._cargar([
  persona('lider', null, { '2026-11': [3000, 3000], '2026-12': [3000, 500], '2027-01': [4000, 3000] }),
  persona('a', 'lider', { '2026-11': [2000, 2000], '2026-12': [2000, 1200], '2027-01': [2500, 1000] }),
  persona('b', 'lider', { '2026-11': [1500, 1500], '2026-12': [800, 1600], '2027-01': [1000, 1000] }),
  persona('c', 'a', { '2026-11': [1000, 1000], '2026-12': [1500, 700], '2027-01': [700, 300] })
]);
const yo = { id: 'claude_prueba_lider' };

test('dic 2026: P1 y P2 dan cada uno su total y juntos suman lo mismo que hoy da el mes', () => {
  const c = A.comisionesPersona(yo, '2026-12');
  const p1 = CP.vistaPeriodo(c, 'p1');
  const p2 = CP.vistaPeriodo(c, 'p2');
  cerca(p1.total, c.periodo1);
  cerca(p2.total, c.periodo2);
  cerca(p1.total + p2.total, c.total);
  // Cada línea y cada persona: solo los puntos y la comisión de ese periodo.
  for (const [v, k, ck] of [[p1, 'p1', 'comisionP1'], [p2, 'p2', 'comisionP2']]) {
    v.lineas.forEach((l, i) => {
      const orig = c.lineas[i];
      assert.equal(l.puntos, orig.filas.reduce((s, f) => s + f[k], 0));
      cerca(l.comision, orig.filas.reduce((s, f) => s + f[ck], 0));
      l.filas.forEach((f, j) => { assert.equal(f.puntos, orig.filas[j][k]); cerca(f.comision, orig.filas[j][ck]); });
    });
    cerca(v.lineas.reduce((s, l) => s + l.comision, 0), v.total);
  }
  // Lo que se ve hoy (mes completo) = P1 + P2 por línea.
  c.lineas.forEach((l, i) => cerca(p1.lineas[i].comision + p2.lineas[i].comision, l.comision));
});

test('compra mínima: solo el aviso del periodo elegido', () => {
  const c = A.comisionesPersona(yo, '2026-12');
  assert.equal(c.gated1, false);
  assert.equal(c.gated2, true);
  assert.equal(CP.vistaPeriodo(c, 'p1').avisoCompra, null);
  assert.deepEqual({ ...CP.vistaPeriodo(c, 'p2').avisoCompra }, { periodo: 'p2', compra: 500, minimo: c.minCompra });
  assert.equal(CP.vistaPeriodo(c, 'p2').total, 0);
});

test('ene 2027 (mensual): no hay selector de periodo; mes completo y el total del mes', () => {
  assert.deepEqual([...CP.periodosDeMes('2027-01', A.esMensual)], []);
  assert.equal(CP.periodoPorOmision('2027-01', new Date(2027, 0, 10), A.esMensual), null);
  assert.equal(CP.TEXTO_MES_COMPLETO, 'Mes completo · se paga el 5 del mes siguiente');
  const c = A.comisionesPersona(yo, '2027-01');
  const v = CP.vistaPeriodo(c, null);
  assert.equal(v.mensual, true);
  cerca(v.total, c.total);
  assert.equal(CP.textoPeriodo('2027-01', null), 'el mes de enero 2027');
});

test('nov y dic 2026: dos periodos con su fecha de pago; por omisión el que va en curso o el último cerrado', () => {
  assert.deepEqual([...CP.periodosDeMes('2026-12', A.esMensual).map(p => p.etiqueta)], ['Periodo 1 (1 al 15) · se paga el 20', 'Periodo 2 (16 al fin de mes) · se paga el 5 del mes siguiente']);
  assert.equal(CP.periodoPorOmision('2026-12', new Date(2026, 11, 10), A.esMensual), 'p1');
  assert.equal(CP.periodoPorOmision('2026-12', new Date(2026, 11, 29), A.esMensual), 'p2');
  assert.equal(CP.periodoPorOmision('2026-11', new Date(2026, 11, 3), A.esMensual), 'p2');
  assert.equal(CP.textoPeriodo('2026-12', 'p1'), 'el Periodo 1 de diciembre 2026');
  assert.equal(CP.mesPorOmision(['2027-01', '2026-12', '2026-11'], new Date(2026, 11, 29)), '2026-12');
  assert.deepEqual([...CP.mesesParaElegir(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01'], new Date(2026, 11, 29))], ['2027-01', '2026-12', '2026-11']);
});

test('Árbol de tu equipo: textos de SUS compras (puntos propios, no del equipo)', () => {
  assert.deepEqual({ ...CP.etiquetasComprasPropias(false) }, { p1: 'Tus compras del Periodo 1 (1 al 15)', p2: 'Tus compras del Periodo 2 (16 al fin de mes)', mes: 'Tus compras del mes' });
  assert.deepEqual({ ...CP.etiquetasComprasPropias(true) }, { mes: 'Tus compras del mes' });
  // p.p1 / p.p2 = puntos(yo, mes): la compra personal de la líder (la misma que revisa la compra mínima).
  const c = A.comisionesPersona(yo, '2026-12');
  assert.deepEqual([c.compraP1, c.compraP2], [A.puntos(A.miembroDePersona(yo), '2026-12').p1, A.puntos(A.miembroDePersona(yo), '2026-12').p2]);
  const fuente = fs.readFileSync(path.join(RAIZ, 'js/arbol-mi-equipo.js'), 'utf8');
  assert.ok(fuente.includes('etiquetasComprasPropias(mensual)'));
  assert.ok(!fuente.includes('<span>Periodo 1</span>') && !fuente.includes("'Total del mes'"));
  const html = fs.readFileSync(path.join(RAIZ, 'portal/lider/lider-mi-cuenta.html'), 'utf8');
  assert.ok(html.includes('sobre las compras de tu equipo en <span id="ticketPeriodoTexto">'));
});
