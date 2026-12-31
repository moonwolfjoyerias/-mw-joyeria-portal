// Pruebas de la creación de tarjetasRegalo/{codigo} (firestore.rules) contra el
// EMULADOR de Firestore. Nunca contra la base real: usa un proyecto propio
// ("claude-prueba-reglas") y solo habla con FIRESTORE_EMULATOR_HOST.
//
//   npx firebase emulators:start --only firestore --project claude-prueba-reglas
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --test scripts/reglas-tarjeta-regalo.test.mjs
//
// Encargado crea una tarjeta SOLO al venderla en la caja de BRILLO: en la misma
// transacción que su ticket (brilloVentas/{folio} con tarjetasVendidas).
// Sin FIRESTORE_EMULATOR_HOST se salta. Datos inventados "claude_prueba".
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROYECTO = 'claude-prueba-reglas';
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = `projects/${PROYECTO}/databases/(default)/documents`;
const BASE = `http://${HOST}/v1/${DOCS}`;
const omitir = !HOST && 'sin FIRESTORE_EMULATOR_HOST (emulador apagado)';

function aValor(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(aValor) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, aValor(x)])) } };
}
const aCampos = obj => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, aValor(v)]));
function token(uid) {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const ahora = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, user_id: uid, iat: ahora, exp: ahora + 3600, aud: PROYECTO, iss: `https://securetoken.google.com/${PROYECTO}`, firebase: { sign_in_provider: 'password' } })}.`;
}
async function pedir(metodo, ruta, quien, cuerpo) {
  const r = await fetch(`${BASE}${ruta}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${quien === 'owner' ? 'owner' : token(quien)}` },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined
  });
  const datos = await r.json().catch(() => null);
  if (process.env.DEPURAR && !r.ok) console.log(metodo, ruta, JSON.stringify(datos).slice(0, 400));
  return { ok: r.ok, status: r.status, datos };
}
const escribir = (quien, ruta, obj) => pedir('PATCH', ruta, quien, { fields: aCampos(obj) });
/** Varias escrituras en UNA transacción (como runTransaction de BRILLO). Solo crea (el documento no debe existir). */
const commit = (quien, docs) => pedir('POST', ':commit', quien, {
  writes: docs.map(([ruta, obj]) => ({ update: { name: `${DOCS}${ruta}`, fields: aCampos(obj) }, currentDocument: { exists: false } }))
});

const venta = (folio, codigos, extra = {}) => ({
  folio, estado: 'completada', origen: 'pos', fechaDia: '2026-12-31', caja: 'caja1', cliente: { tipo: 'publico', personaId: null, nombre: 'Público general' },
  lineas: [], pagos: [{ metodo: 'efectivo', monto: 500 }], totales: { total: 500 }, tarjetasVendidas: codigos, claude_prueba: true, ...extra
});
const tarjeta = (codigo, folioVenta, extra = {}) => ({
  codigo, para: 'Ana Demo', personaId: null, saldoInicial: 500, saldo: 500, venceEl: null, activa: true,
  creadaEn: '2026-12-31T18:00:00.000Z', creadaPor: 'claude_prueba', actualizadoEn: '2026-12-31T18:00:00.000Z',
  ...(folioVenta === undefined ? {} : { folioVenta }), ...extra
});

before(async () => {
  if (omitir) return;
  const rules = await readFile(path.join(RAIZ, 'firestore.rules'), 'utf8');
  const r = await fetch(`http://${HOST}/emulator/v1/projects/${PROYECTO}:securityRules`, { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: rules }] } }) });
  assert.ok(r.ok, 'no se pudieron cargar las reglas');
  await fetch(`http://${HOST}/emulator/v1/projects/${PROYECTO}/databases/(default)/documents`, { method: 'DELETE' });
  await escribir('owner', '/users/u-admin', { rol: 'admin', activa: true });
  await escribir('owner', '/users/u-enc', { rol: 'encargado', activa: true });
  await escribir('owner', '/users/u-staff', { rol: 'staff', activa: true });
});

test('Encargado crea la tarjeta junto con su venta (misma transacción): pasa', { skip: omitir }, async () => {
  const r = await commit('u-enc', [
    ['/brilloVentas/26-200-900001', venta('26-200-900001', ['MW-CLAUD-E0001'])],
    ['/tarjetasRegalo/MW-CLAUD-E0001', tarjeta('MW-CLAUD-E0001', '26-200-900001')]
  ]);
  assert.equal(r.ok, true, JSON.stringify(r.datos));
});

test('Encargado sin venta, con una venta que no la trae o con saldo distinto: falla', { skip: omitir }, async () => {
  // Sin folioVenta.
  assert.equal((await commit('u-enc', [['/tarjetasRegalo/MW-CLAUD-E0002', tarjeta('MW-CLAUD-E0002')]])).ok, false);
  // Con folioVenta pero la venta no existe.
  assert.equal((await commit('u-enc', [['/tarjetasRegalo/MW-CLAUD-E0003', tarjeta('MW-CLAUD-E0003', '26-200-999999')]])).ok, false);
  // La venta no trae el código en tarjetasVendidas.
  assert.equal((await commit('u-enc', [
    ['/brilloVentas/26-200-900004', venta('26-200-900004', ['MW-OTRA0-00000'])],
    ['/tarjetasRegalo/MW-CLAUD-E0004', tarjeta('MW-CLAUD-E0004', '26-200-900004')]
  ])).ok, false);
  // Saldo distinto de saldoInicial.
  assert.equal((await commit('u-enc', [
    ['/brilloVentas/26-200-900005', venta('26-200-900005', ['MW-CLAUD-E0005'])],
    ['/tarjetasRegalo/MW-CLAUD-E0005', tarjeta('MW-CLAUD-E0005', '26-200-900005', { saldo: 900 })]
  ])).ok, false);
  // Inactiva o con saldo 0.
  assert.equal((await commit('u-enc', [
    ['/brilloVentas/26-200-900006', venta('26-200-900006', ['MW-CLAUD-E0006'])],
    ['/tarjetasRegalo/MW-CLAUD-E0006', tarjeta('MW-CLAUD-E0006', '26-200-900006', { activa: false })]
  ])).ok, false);
  assert.equal((await commit('u-enc', [
    ['/brilloVentas/26-200-900007', venta('26-200-900007', ['MW-CLAUD-E0007'])],
    ['/tarjetasRegalo/MW-CLAUD-E0007', tarjeta('MW-CLAUD-E0007', '26-200-900007', { saldo: 0, saldoInicial: 0 })]
  ])).ok, false);
  // El código del documento no coincide con el campo codigo.
  assert.equal((await commit('u-enc', [
    ['/brilloVentas/26-200-900008', venta('26-200-900008', ['MW-CLAUD-E0008'])],
    ['/tarjetasRegalo/MW-CLAUD-E0099', tarjeta('MW-CLAUD-E0008', '26-200-900008')]
  ])).ok, false);
});

test('Encargado no borra; Staff no crea (ni con venta)', { skip: omitir }, async () => {
  assert.equal((await pedir('DELETE', '/tarjetasRegalo/MW-CLAUD-E0001', 'u-enc')).ok, false);
  assert.equal((await commit('u-staff', [['/tarjetasRegalo/MW-CLAUD-S0001', tarjeta('MW-CLAUD-S0001', '26-200-900001')]])).ok, false);
});

test('Admin sigue creando y borrando como antes', { skip: omitir }, async () => {
  assert.equal((await commit('u-admin', [['/tarjetasRegalo/MW-CLAUD-A0001', tarjeta('MW-CLAUD-A0001')]])).ok, true);
  assert.equal((await pedir('DELETE', '/tarjetasRegalo/MW-CLAUD-A0001', 'u-admin')).ok, true);
});
