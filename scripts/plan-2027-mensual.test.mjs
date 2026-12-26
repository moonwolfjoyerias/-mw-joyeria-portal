// Plan 2027 en el portal (js/arbol-datos.js, copia del cálculo de BRILLO):
// desde el mes 2027-01 todo se calcula por MES completo; hasta 2026-12 igual
// que siempre (P1/P2). Mismos casos que BRILLO src/arbol/plan2027.test.ts.
// Datos inventados "claude_prueba".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({ console, window: { addEventListener() {}, dispatchEvent() {} }, setTimeout: () => 0, CustomEvent: class {} });
vm.runInContext(fs.readFileSync(path.join(RAIZ, 'js/arbol-datos.js'), 'utf8'), ctx);
const A = ctx.window.ArbolMW;
const IVA = 0.16;
const cerca = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);

const persona = (id, leaderId, pts, extra = {}) => Object.assign({
  id, fullName: `Claude Prueba ${id}`, leaderId,
  pointsHistory: Object.fromEntries(Object.entries(pts).map(([mk, [p1, p2]]) => [mk, { p1, p2 }]))
}, extra);
function arbolRango(mk, n, cada, compra, extra = {}) {
  const lider = persona('lider', null, Object.assign({ [mk]: compra }, extra));
  const ds = Array.from({ length: n }, (_, i) => persona(`d${i}`, 'lider', Object.assign({ [mk]: [cada / 2, cada / 2] }, Object.fromEntries(Object.keys(extra).map(k => [k, [cada / 2, cada / 2]])))));
  return [lider, ...ds];
}

test('qué meses son mensuales y sus reglas', () => {
  assert.equal(A.esMensual('2026-12'), false);
  assert.equal(A.esMensual('2027-01'), true);
  const r26 = A.reglas('2026-12');
  assert.deepEqual([r26.mensual, r26.calificadaP1, r26.calificadaP2], [false, 1500, 1500]);
  assert.deepEqual([...r26.rangos.map(r => r.compraLider)], [3000, 3000, 1500, 1500]);
  const r27 = A.reglas('2027-01');
  assert.deepEqual([r27.mensual, r27.calificadaMes, r27.activaMes], [true, 3000, 500]);
  assert.deepEqual({ ...r27.compraMes }, { sinRango: 3000, plata: 3000, oro: 3000, diamante: 6000, corona: 6000 });
  assert.deepEqual([...r27.rangos.map(r => r.compraLider)], [6000, 6000, 3000, 3000]);
});

test('calificada con 3,000 partido en dos quincenas (2027); en 2026 por periodo', () => {
  A._cargar([
    persona('l', null, { '2026-12': [0, 0], '2027-01': [0, 0] }),
    persona('a', 'l', { '2026-12': [2000, 1000], '2027-01': [2000, 1000] }),
    persona('b', 'l', { '2026-12': [1500, 1499], '2027-01': [1500, 1499] })
  ]);
  assert.equal(A.rangoDelMes('l', '2027-01').calificadas, 1);
  const dic = A.rangoDelMes('l', '2026-12');
  assert.deepEqual([dic.calificadasP1, dic.calificadasP2, dic.calificadas], [2, 0, 0]);
});

test('Plata: 3,000 en el mes sí, 2,999 no; Diamante pide 6,000', () => {
  A._cargar(arbolRango('2027-01', 5, 5000, [2000, 1000]));
  assert.equal(A.rangoDelMes('lider', '2027-01').rango.key, 'plata');
  assert.equal(A.rangoDelMes('lider', '2027-01').consolidaEn, 'mes');
  A._cargar(arbolRango('2027-01', 5, 5000, [2000, 999]));
  assert.equal(A.rangoDelMes('lider', '2027-01').rango.key, 'sinRango');
  A._cargar(arbolRango('2027-01', 15, 6000, [3000, 2999]));
  assert.equal(A.rangoDelMes('lider', '2027-01').rango.key, 'oro');
  A._cargar(arbolRango('2027-01', 15, 6000, [3000, 3000]));
  assert.equal(A.rangoDelMes('lider', '2027-01').rango.key, 'diamante');
  A._cargar(arbolRango('2026-12', 5, 5000, [1500, 1500]));
  assert.equal(A.rangoDelMes('lider', '2026-12').rango.key, 'plata'); // como hoy
});

test('comisión del mes: sin rango 10/5 con 3,000; acompañamiento en $0; 2026-12 P2 igual que hoy', () => {
  const chico = (compra, extra = {}) => [
    persona('l', null, { '2027-01': compra }, extra),
    persona('a', 'l', { '2027-01': [2000, 2000] }),
    persona('b', 'a', { '2027-01': [1000, 1000] })
  ];
  A._cargar(chico([1000, 2000]));
  const c = A.comisionesDelMes('l', '2027-01');
  assert.deepEqual([c.mensual, c.gated, c.minCompra, c.periodo2], [true, false, 3000, 0]);
  cerca(c.total, 500 / (1 + IVA));
  cerca(c.periodo1 + c.periodo2, c.total);
  A._cargar(chico([1000, 1999]));
  assert.deepEqual([A.comisionesDelMes('l', '2027-01').gated, A.comisionesDelMes('l', '2027-01').total], [true, 0]);
  A._cargar(chico([1500, 1500], { manualRank: { '2027-01': 'diamante' } }));
  assert.equal(A.comisionesDelMes('l', '2027-01').minCompra, 6000);
  A._cargar(chico([1500, 1500], { sinAcompanamiento: { '2027-01': { motivo: 'No acompañó (prueba)' } } }));
  const s = A.comisionesDelMes('l', '2027-01');
  assert.equal(s.total, 0);
  cerca(s.totalCalculado, 500 / (1 + IVA));
  assert.equal(s.sinAcompanamiento.motivo, 'No acompañó (prueba)');
  // 2026-12: P1/P2 con mínimo 1,500 por periodo, como hoy.
  A._cargar([
    persona('l', null, { '2026-12': [1500, 1400] }, { manualRank: { '2026-12': 'plata' } }),
    persona('a', 'l', { '2026-12': [1000, 2000] }),
    persona('b', 'a', { '2026-12': [500, 700] })
  ]);
  const d = A.comisionesDelMes('l', '2026-12');
  assert.deepEqual([d.mensual, d.gated1, d.gated2, d.minCompra], [false, false, true, 1500]);
  cerca(d.periodo1, 150 / (1 + IVA));
  assert.equal(d.periodo2, 0);
});

test('regla del 50% igual en 2026 y 2027', () => {
  const pts = a => ({ '2026-12': a, '2027-01': a });
  A._cargar([
    persona('l', null, pts([0, 0])),
    persona('f', 'l', pts([500, 500])),
    persona('e', 'f', pts([20000, 20000])),
    persona('o', 'l', pts([2500, 2500]))
  ]);
  assert.equal(A.rangoDelMes('l', '2027-01').validaMes, 26000);
  assert.equal(A.rangoDelMes('l', '2026-12').validaMes, 26000);
});
