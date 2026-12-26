// Reglas de linksPieza/{token} (link para apartar una pieza fuera del catálogo)
// contra el EMULADOR de Firestore. Nunca contra la base real: proyecto propio
// ("claude-prueba-reglas") y solo FIRESTORE_EMULATOR_HOST.
//
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --test scripts/reglas-links-pieza.test.mjs
//
// Sin FIRESTORE_EMULATOR_HOST se salta. Datos inventados "claude_prueba".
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

const TOKEN = 'claudePruebaTok3nLink01';
const link = (extra = {}) => ({ productoId: 'claude-prueba-oculta', activo: true, creadoPor: 'Staff Demo', creadoEn: '2026-12-24T12:00:00.000Z', claude_prueba: true, ...extra });

before(async () => {
  if (omitir) return;
  const rules = await readFile(path.join(RAIZ, 'firestore.rules'), 'utf8');
  const r = await fetch(`http://${HOST}/emulator/v1/projects/${PROYECTO}:securityRules`, { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: rules }] } }) });
  assert.ok(r.ok, `no se pudieron cargar las reglas: ${await r.text()}`);
  await fetch(`http://${HOST}/emulator/v1/projects/${PROYECTO}/databases/(default)/documents`, { method: 'DELETE' });
  for (const [uid, perfil] of Object.entries({
    'claude-uid-admin': { rol: 'admin', usuario: 'admin.demo', activa: true },
    'claude-uid-enc': { rol: 'encargado', usuario: 'encargado.demo', activa: true },
    'claude-uid-staff': { rol: 'staff', usuario: 'staff.demo', activa: true },
    'claude-uid-ana': { rol: 'emprendedora', personaId: 'claude-prueba-ana', usuario: 'ana.demo', activa: true }
  })) await escribir('owner', `/users/${uid}`, { ...perfil, claude_prueba: true });
});

test('Staff, Encargado y Admin crean, leen y apagan un link', { skip: omitir }, async () => {
  assert.ok((await escribir('claude-uid-staff', `/linksPieza/${TOKEN}`, link())).ok, 'Staff crea');
  for (const uid of ['claude-uid-staff', 'claude-uid-enc', 'claude-uid-admin']) assert.ok((await leer(uid, `/linksPieza/${TOKEN}`)).ok, `${uid} lee`);
  assert.ok((await escribir('claude-uid-enc', `/linksPieza/${TOKEN}`, link({ activo: false, apagadoPor: 'Encargado Demo', apagadoEn: '2026-12-24T13:00:00.000Z' }))).ok, 'Encargado apaga');
  assert.ok((await escribir('claude-uid-admin', '/linksPieza/claudePruebaTok3nLink02', link())).ok, 'Admin crea');
});

test('la e/l NO puede leer, listar, crear ni cambiar linksPieza directo', { skip: omitir }, async () => {
  assert.equal((await leer('claude-uid-ana', `/linksPieza/${TOKEN}`)).ok, false);
  const lista = await pedir('POST', ':runQuery', 'claude-uid-ana', { structuredQuery: { from: [{ collectionId: 'linksPieza' }] } });
  assert.equal(lista.ok, false);
  assert.equal((await escribir('claude-uid-ana', '/linksPieza/claudePruebaTok3nLink03', link())).ok, false);
  assert.equal((await escribir('claude-uid-ana', `/linksPieza/${TOKEN}`, link({ activo: true }))).ok, false);
  assert.equal((await leer('anonimo-sin-perfil', `/linksPieza/${TOKEN}`)).ok, false);
});

test('nadie borra un link (ni Admin)', { skip: omitir }, async () => {
  assert.equal((await borrar('claude-uid-admin', `/linksPieza/${TOKEN}`)).ok, false);
  assert.equal((await borrar('claude-uid-staff', `/linksPieza/${TOKEN}`)).ok, false);
});
