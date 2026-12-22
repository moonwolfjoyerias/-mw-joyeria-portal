// Plan de Constancia de la página con `previo` (lo que llevaba antes de
// BRILLO). Mismos casos que src/constancia/plan.test.ts de BRILLO: las dos
// cuentas deben dar exactamente lo mismo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({ console, window: {}, document: { readyState: 'complete', getElementById: () => null }, setTimeout: () => 0 });
vm.runInContext(fs.readFileSync(path.join(RAIZ, 'js/plan-constancia.js'), 'utf8'), ctx);
const P = ctx.window.PlanConstanciaMW;

const H = [{ meses: 6, premio: 'Tablet' }, { meses: 8, premio: 'Pantalla' }, { meses: 10, premio: 'Laptop' }, { meses: 12, premio: 'Viaje' }];
const HOY = '2026-12';
const plan = (previo, meses = {}) => ({ inicio: '2026-07', meses, entregados: {}, previo });
const conDic = (p, monto) => ({ ...p, meses: { ...p.meses, [HOY]: { monto } } });
const plano = x => JSON.parse(JSON.stringify(x));

test('sin incluir este mes: previo hasta noviembre y diciembre con lo de BRILLO', () => {
  const r = P.calcular(conDic(plan({ monto: 45000, hasta: '2026-11' }), 2000), H, HOY);
  assert.equal(r.estado, 'activa');
  assert.equal(r.acumulado, 47000);
  assert.equal(r.compras, 5);
  assert.equal(r.mesDelReto, 6);
  assert.equal(r.faltaMes, 1000);
  assert.deepEqual(plano(r.meses.filter(m => m.previo).map(m => m.mesKey)), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
});

test('incluyendo este mes (previo ya sin lo de este mes)', () => {
  assert.equal(P.calcular(conDic(plan({ monto: 40000, hasta: '2026-11' }), 5000), H, HOY).acumulado, 45000);
});

test('un mes libre en medio del previo no se exige', () => {
  const r = P.calcular(conDic(plan({ monto: 32000, hasta: '2026-11' }, { '2026-09': { monto: 0, libre: true } }), 8000), H, HOY);
  assert.equal(r.mesDelReto, 5);
  assert.equal(r.faltaMes, 0);
  const sep = r.meses.find(m => m.mesKey === '2026-09');
  assert.equal(sep.libre, true);
  assert.equal(sep.numero, null);
});

test('después del previo sigue la regla normal: un mes sin compras la saca', () => {
  const r = P.calcular(plan({ monto: 40000, hasta: '2026-10' }), H, HOY);
  assert.equal(r.estado, 'caida');
  assert.equal(r.caidaEn, '2026-11');
});

test('con el monto que no alcanza, el previo cuenta como cumplido pero este mes pide lo que falta', () => {
  const r = P.calcular(plan({ monto: 30000, hasta: '2026-11' }), H, HOY);
  assert.equal(r.estado, 'activa');
  assert.equal(r.faltaMes, 48000 - 30000);
});

test('sin previo todo queda igual', () => {
  const sin = P.calcular({ inicio: '2026-10', meses: { '2026-10': { monto: 9000 }, '2026-11': { monto: 8000 }, '2026-12': { monto: 1000 } }, entregados: {} }, H, HOY);
  assert.equal(sin.acumulado, 18000);
  assert.equal(sin.mesDelReto, 3);
  assert.equal(sin.faltaMes, 6000);
  assert.equal(sin.previo, null);
  // Un previo que no aplica (hasta en el mes en curso) se ignora.
  assert.equal(P.calcular(plan({ monto: 99999, hasta: HOY }), H, HOY).previo, null);
});

test('en la vista de la e/l, esos meses dicen "Antes del sistema"', () => {
  const r = P.calcular(conDic(plan({ monto: 45000, hasta: '2026-11' }), 2000), H, HOY);
  assert.deepEqual(plano(P.textoMeses(r)), [
    { mes: 'Julio 2026 – Noviembre 2026', texto: 'Antes del sistema · $45,000 acumulados' },
    { mes: 'Diciembre 2026', texto: '$2,000 (en curso)' }
  ]);
});
