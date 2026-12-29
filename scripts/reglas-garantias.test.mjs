// Pruebas de la lectura de brilloGarantias/{folio} (firestore.rules) contra el
// EMULADOR de Firestore. Nunca contra la base real: usa un proyecto propio
// ("claude-prueba-reglas") y solo habla con FIRESTORE_EMULATOR_HOST.
//
//   npx firebase emulators:start --only firestore --project claude-prueba-reglas
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --test scripts/reglas-garantias.test.mjs
//
// Sin FIRESTORE_EMULATOR_HOST se salta (así `node --test scripts/` sigue
// funcionando sin emulador). Datos inventados, marcados "claude_prueba".
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROYECTO = 'claude-prueba-reglas';
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = `http://${HOST}/v1/projects/${PROYECTO}/databases/(default)/documents`;
const omitir = !HOST && 'sin FIRESTORE_EMULATOR_HOST (emulador apagado)';

// ---------- Firestore REST (valores) ----------
function aValor(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(aValor) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, aValor(x)])) } };
}
const aCampos = obj => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, aValor(v)]));

// Token sin firma que el emulador acepta para simular una sesión.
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
const leer = (quien, ruta) => pedir('GET', ruta, quien);
const borrar = (quien, ruta) => pedir('DELETE', ruta, quien);
async function misCertificados(quien, personaId) {
  return pedir('POST', ':runQuery', quien, {
    structuredQuery: { from: [{ collectionId: 'brilloGarantias' }], where: { fieldFilter: { field: { fieldPath: 'cliente.personaId' }, op: 'EQUAL', value: { stringValue: personaId } } } }
  });
}
const cert = (personaId, tipo = 'emprendedora') => ({ folio: 'x', estado: 'abierta', valorOriginal: 189, cambios: [], cliente: { tipo, personaId, nombre: 'claude_prueba' } });

before(async () => {
  if (omitir) return;
  const rules = await readFile(path.join(RAIZ, 'firestore.rules'), 'utf8');
  const r = await fetch(`http://${HOST}/emulator/v1/projects/${PROYECTO}:securityRules`, { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: rules }] } }) });
  assert.ok(r.ok, 'no se pudieron cargar las reglas');
  await fetch(`http://${HOST}/emulator/v1/projects/${PROYECTO}/databases/(default)/documents`, { method: 'DELETE' });
  await escribir('owner', '/users/u-ana', { rol: 'emprendedora', personaId: 'claude_prueba_ana' });
  await escribir('owner', '/users/u-bea', { rol: 'lider', personaId: 'claude_prueba_bea' });
  await escribir('owner', '/users/u-sin', { rol: 'emprendedora' });
  await escribir('owner', '/users/u-staff', { rol: 'staff' });
  await escribir('owner', '/brilloGarantias/9001', cert('claude_prueba_ana'));
  await escribir('owner', '/brilloGarantias/9002', cert('claude_prueba_bea'));
  await escribir('owner', '/brilloGarantias/9003', cert('', 'publico'));
});

test('la e/l lee su certificado y su consulta', { skip: omitir }, async () => {
  assert.equal((await leer('u-ana', '/brilloGarantias/9001')).ok, true);
  const q = await misCertificados('u-ana', 'claude_prueba_ana');
  assert.equal(q.ok, true);
  assert.equal(q.datos.filter(x => x.document).length, 1);
});

test('no lee el de otra persona ni la colección completa', { skip: omitir }, async () => {
  assert.equal((await leer('u-ana', '/brilloGarantias/9002')).ok, false);
  assert.equal((await misCertificados('u-ana', 'claude_prueba_bea')).ok, false);
  assert.equal((await pedir('POST', ':runQuery', 'u-ana', { structuredQuery: { from: [{ collectionId: 'brilloGarantias' }] } })).ok, false);
});

test('sin personaId no lee los de Público general', { skip: omitir }, async () => {
  assert.equal((await leer('u-sin', '/brilloGarantias/9003')).ok, false);
});

test('la e/l no escribe ni borra; staff sigue leyendo', { skip: omitir }, async () => {
  assert.equal((await escribir('u-ana', '/brilloGarantias/9001', { ...cert('claude_prueba_ana'), estado: 'terminada' })).ok, false);
  assert.equal((await borrar('u-ana', '/brilloGarantias/9001')).ok, false);
  assert.equal((await leer('u-staff', '/brilloGarantias/9002')).ok, true);
});
