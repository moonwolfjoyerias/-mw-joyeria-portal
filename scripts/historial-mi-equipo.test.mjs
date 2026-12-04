// Pruebas de js/historial-mi-equipo-modelo.js — correr con:
//   node --test scripts/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { prepararCopiaMiEquipo, compararCopia } = require('../js/historial-mi-equipo-modelo.js');

const ana = {
  id: 'a1', fullName: 'Ana López', clientCode: 'MW001', ticketNumber: '10', leaderId: null,
  joinedAt: '2026-07-01', firstPurchaseAt: '2026-07-03', portalPersonaId: 'p-ana',
  viewPassword: 'secreta', manualRank: { '2026-09': 'oro' }, commissionPaid: { '2026-09': true },
  pointsHistory: { '2026-08': { p1: 1500, p2: 1500 }, '2026-09': { p1: 1746, p2: 4160 } }
};
const bety = {
  id: 'b2', fullName: 'Bety Ruiz', clientCode: null, ticketNumber: '11', leaderId: 'a1',
  joinedAt: null, firstPurchaseAt: null,
  pointsHistory: { '2026-09': { p1: 600, p2: 0 } }
};
const sinHistorial = { id: 'c3', fullName: 'Carla Díaz', leaderId: 'a1', ticketNumber: '12', clientCode: null, joinedAt: null, firstPurchaseAt: null };

test('quita viewPassword y cualquier otro campo de contraseña, y copia lo demás', () => {
  const conOtra = Object.assign({}, ana, { password: 'x', contraseña: 'y' });
  const { miembros } = prepararCopiaMiEquipo([conOtra]);
  const m = miembros[0];
  assert.equal('viewPassword' in m, false);
  assert.equal('password' in m, false);
  assert.equal('contraseña' in m, false);
  assert.deepEqual(m.pointsHistory, ana.pointsHistory);
  assert.deepEqual(m.manualRank, ana.manualRank);
  assert.equal(m.portalPersonaId, 'p-ana');
  assert.equal(m.clientCode, 'MW001');
  // No modifica el original.
  assert.equal(conOtra.viewPassword, 'secreta');
});

test('un miembro sin pointsHistory se copia y no suma meses', () => {
  const { miembros, resumen } = prepararCopiaMiEquipo([sinHistorial]);
  assert.equal(miembros.length, 1);
  assert.equal(miembros[0].id, 'c3');
  assert.deepEqual(resumen, { totalMiembros: 1, meses: [], totalesPorMes: {} });
});

test('dos miembros con el mismo mes suman sus puntos (P1 + P2) en ese mes', () => {
  const { resumen } = prepararCopiaMiEquipo([bety, ana, sinHistorial]);
  assert.equal(resumen.totalMiembros, 3);
  assert.deepEqual(resumen.meses, ['2026-08', '2026-09']);
  assert.equal(resumen.totalesPorMes['2026-08'], 3000);
  assert.equal(resumen.totalesPorMes['2026-09'], 1746 + 4160 + 600);
});

test('cuenta los puntos del formato viejo (pointsMonthKey) si ese mes no está en el historial', () => {
  const viejo = { id: 'd4', fullName: 'Dora', pointsMonthKey: '2026-07', pointsP1: 900, pointsP2: 100 };
  const { resumen } = prepararCopiaMiEquipo([viejo]);
  assert.deepEqual(resumen.meses, ['2026-07']);
  assert.equal(resumen.totalesPorMes['2026-07'], 1000);
});

test('compararCopia: copia idéntica → sin diferencias', () => {
  const original = [ana, bety, sinHistorial];
  const copia = prepararCopiaMiEquipo(original);
  assert.deepEqual(compararCopia(original, copia), []);
  assert.deepEqual(compararCopia(original, copia.miembros), []);
});

test('compararCopia detecta un miembro faltante', () => {
  const original = [ana, bety, sinHistorial];
  const copia = prepararCopiaMiEquipo([ana, sinHistorial]);
  const dif = compararCopia(original, copia);
  assert.ok(dif.some(d => d.tipo === 'miembro_faltante' && d.id === 'b2'), JSON.stringify(dif));
});

test('compararCopia detecta un total por mes distinto', () => {
  const original = [ana, bety];
  const alterada = prepararCopiaMiEquipo(original).miembros.map(m => (m.id === 'b2'
    ? Object.assign({}, m, { pointsHistory: { '2026-09': { p1: 500, p2: 0 } } })
    : m));
  const dif = compararCopia(original, alterada);
  const d = dif.find(x => x.tipo === 'total_distinto' && x.mes === '2026-09');
  assert.ok(d, JSON.stringify(dif));
  assert.equal(d.original, 1746 + 4160 + 600);
  assert.equal(d.copia, 1746 + 4160 + 500);
});

test('compararCopia detecta un mes faltante y una contraseña que se coló en la copia', () => {
  const original = [ana];
  const sinAgosto = Object.assign({}, ana, { pointsHistory: { '2026-09': ana.pointsHistory['2026-09'] } });
  const dif = compararCopia(original, [sinAgosto]);
  assert.ok(dif.some(d => d.tipo === 'mes_faltante' && d.mes === '2026-08'), JSON.stringify(dif));
  assert.ok(dif.some(d => d.tipo === 'contrasena_en_copia' && d.id === 'a1'), JSON.stringify(dif));
});

test('solo copia hasta MES_LIMITE_HISTORIAL (2026-11): diciembre no se guarda', () => {
  const { MES_LIMITE_HISTORIAL } = require('../js/historial-mi-equipo-modelo.js');
  assert.equal(MES_LIMITE_HISTORIAL, '2026-11');
  const eva = {
    id: 'e5', fullName: 'Eva Mora', leaderId: null,
    pointsHistory: { '2026-11': { p1: 800, p2: 700 }, '2026-12': { p1: 2000, p2: 0 } },
    manualRank: { '2026-11': 'plata', '2026-12': 'oro' },
    commissionPaid: { '2026-12': true }
  };
  const copia = prepararCopiaMiEquipo([eva]);
  const m = copia.miembros[0];
  assert.deepEqual(Object.keys(m.pointsHistory), ['2026-11']);
  assert.deepEqual(m.manualRank, { '2026-11': 'plata' });
  assert.deepEqual(m.commissionPaid, {});
  assert.deepEqual(copia.resumen.meses, ['2026-11']);
  assert.equal(copia.resumen.totalesPorMes['2026-11'], 1500);
  // El original sí trae diciembre, pero la comparación solo llega a noviembre.
  assert.deepEqual(compararCopia([eva], copia), []);
  assert.ok(eva.pointsHistory['2026-12'], 'no modifica el original');
});

// ---------- compararCopia revisa todos los campos copiados ----------
const nombreDif = (dif, campo) => dif.some(d => d.tipo === 'campo_distinto' && d.campo === campo && d.mensaje === `Ana López: ${campo} distinto`);

test('compararCopia: leaderId cambiado → diferencia', () => {
  const copia = prepararCopiaMiEquipo([ana]).miembros.map(m => Object.assign({}, m, { leaderId: 'otra' }));
  const dif = compararCopia([ana], copia);
  assert.ok(nombreDif(dif, 'leaderId'), JSON.stringify(dif));
});

test('compararCopia: manualRank faltante → diferencia', () => {
  const copia = prepararCopiaMiEquipo([ana]).miembros.map(m => { const x = Object.assign({}, m); delete x.manualRank; return x; });
  const dif = compararCopia([ana], copia);
  assert.ok(nombreDif(dif, 'manualRank'), JSON.stringify(dif));
});

test('compararCopia: portalPersonaId cambiado → diferencia', () => {
  const copia = prepararCopiaMiEquipo([ana]).miembros.map(m => Object.assign({}, m, { portalPersonaId: 'p-otra' }));
  const dif = compararCopia([ana], copia);
  assert.ok(nombreDif(dif, 'portalPersonaId'), JSON.stringify(dif));
});

test('compararCopia: viewPassword en el original y no en la copia → sin diferencia', () => {
  const copia = prepararCopiaMiEquipo([ana]);
  assert.equal('viewPassword' in ana, true);
  assert.deepEqual(compararCopia([ana], copia), []);
});

test('compararCopia: puntos de 2026-12 distintos → sin diferencia', () => {
  const conDic = Object.assign({}, ana, { pointsHistory: Object.assign({}, ana.pointsHistory, { '2026-12': { p1: 9000, p2: 9000 } }) });
  const otraDic = Object.assign({}, ana, { pointsHistory: Object.assign({}, ana.pointsHistory, { '2026-12': { p1: 1, p2: 1 } }) });
  const copia = prepararCopiaMiEquipo([otraDic]);
  assert.deepEqual(compararCopia([conDic], copia), []);
});
