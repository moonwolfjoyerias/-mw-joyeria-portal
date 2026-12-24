// Teléfono único: la función telefonoDisponible (functions/telefono-unico.js)
// y las reglas de firestore.rules, contra el EMULADOR de Firestore. Nunca la
// base real: proyecto propio "claude-prueba-reglas" y solo FIRESTORE_EMULATOR_HOST.
//
//   npx firebase emulators:start --only firestore --project claude-prueba-reglas
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --test scripts/telefono-unico.test.mjs
//
// Sin FIRESTORE_EMULATOR_HOST se saltan las pruebas del emulador. Datos
// inventados "claude_prueba".
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROYECTO = 'claude-prueba-reglas';
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = `http://${HOST}/v1/projects/${PROYECTO}/databases/(default)/documents`;
const omitir = !HOST && 'sin FIRESTORE_EMULATOR_HOST (emulador apagado)';
const requerir = createRequire(path.join(RAIZ, 'functions', 'index.js'));
const { normalTelefono, revisarTelefono } = requerir('./telefono-unico.js');
let db;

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
function token(uid, proveedor = 'password') {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const ahora = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, user_id: uid, iat: ahora, exp: ahora + 3600, aud: PROYECTO, iss: `https://securetoken.google.com/${PROYECTO}`, firebase: { sign_in_provider: proveedor } })}.`;
}

async function pedir(metodo, ruta, quien, cuerpo) {
  const r = await fetch(`${BASE}${ruta}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${quien === 'owner' ? 'owner' : quien === 'anonima' ? token('claude-uid-anonima', 'anonymous') : token(quien)}` },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined
  });
  const datos = await r.json().catch(() => null);
  if (process.env.DEPURAR && !r.ok) console.log(metodo, ruta, JSON.stringify(datos).slice(0, 400));
  return { ok: r.ok, status: r.status, datos };
}
const escribir = (quien, ruta, obj) => pedir('PATCH', ruta, quien, { fields: aCampos(obj) });
const leer = (quien, ruta) => pedir('GET', ruta, quien);
const borrar = (quien, ruta) => pedir('DELETE', ruta, quien);

// ---------- Datos de prueba ----------
const ana = { nombre: 'Ana', apellidos: 'Demo', usuario: 'claude_prueba.ana', tipo: 'emprendedora', estado: 'activa', telefono: '+52 444 000 0001', claude_prueba: true };
const lia = { nombre: 'Líder', apellidos: 'Demo', usuario: 'claude_prueba.lia', tipo: 'lider', estado: 'activa', telefono: '4440000002', claude_prueba: true };
const solicitud = (telefono, extra = {}) => ({ nombreCompleto: 'Nueva Demo', telefono, correo: 'nueva@ejemplo.com', viveEnSLP: true, estado: 'pendiente', revisadoPor: null, emprendedoraCreadaId: null, claude_prueba: true, ...extra });

before(async () => {
  if (omitir) return;
  const rules = await readFile(path.join(RAIZ, 'firestore.rules'), 'utf8');
  const r = await fetch(`http://${HOST}/emulator/v1/projects/${PROYECTO}:securityRules`, { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: rules }] } }) });
  assert.ok(r.ok, `no se pudieron cargar las reglas: ${await r.text()}`);
  await fetch(`http://${HOST}/emulator/v1/projects/${PROYECTO}/databases/(default)/documents`, { method: 'DELETE' });
  for (const [uid, perfil] of Object.entries({
    'claude-uid-staff': { rol: 'staff', usuario: 'staff.demo', activa: true },
    'claude-uid-ana': { rol: 'emprendedora', personaId: 'claude-prueba-ana', usuario: 'ana.demo', activa: true },
    'claude-uid-lia': { rol: 'lider', personaId: 'claude-prueba-lia', usuario: 'lider.demo', activa: true }
  })) await escribir('owner', `/users/${uid}`, { ...perfil, claude_prueba: true });
  await escribir('owner', '/personas/claude-prueba-ana', ana);
  await escribir('owner', '/personas/claude-prueba-lia', lia);
  // El índice que mantiene indiceTelefonosEL (52 + 10 dígitos).
  await escribir('owner', '/telefonosEL/_meta', { personas: 2 });
  await escribir('owner', '/telefonosEL/524440000001', { personaId: 'claude-prueba-ana', esEL: true, nombre: 'Ana' });
  await escribir('owner', '/telefonosEL/524440000002', { personaId: 'claude-prueba-lia', esEL: true, nombre: 'Líder' });
  // Una solicitud pendiente vieja, guardada con otro formato.
  await escribir('owner', '/solicitudesInscripcion/claude-pendiente', solicitud('+52 1 444 000 0009', { origen: 'publico', solicitanteId: null }));
  await escribir('owner', '/solicitudesInscripcion/claude-rechazada', solicitud('4440000008', { estado: 'rechazada' }));

  process.env.GCLOUD_PROJECT = PROYECTO;
  const { initializeApp } = requerir('firebase-admin/app');
  const { getFirestore } = requerir('firebase-admin/firestore');
  db = getFirestore(initializeApp({ projectId: PROYECTO }, 'claude-prueba-telefono'));
});

test('normalTelefono deja 10 dígitos con cualquier formato', () => {
  for (const t of ['+52 444 000 0001', '444 000 0001', '(444) 000-0001', '524440000001', '5214440000001', '+52 1 444 000 0001', '444.000.0001']) {
    assert.equal(normalTelefono(t), '4440000001', t);
  }
  assert.equal(normalTelefono('12345'), '');
  assert.equal(normalTelefono(''), '');
});

test('función: número repetido con formatos distintos → no disponible', { skip: omitir }, async () => {
  for (const t of ['+52 444 000 0001', '444 000 0001', '52 444 000 0001', '521 444 000 0001']) {
    assert.deepEqual(await revisarTelefono(db, { telefono: t }), { disponible: false, valido: true }, t);
  }
  assert.equal((await revisarTelefono(db, { telefono: '444 000 0002' })).disponible, false);
});

test('función: su propio número sí lo deja (excepto)', { skip: omitir }, async () => {
  assert.equal((await revisarTelefono(db, { telefono: '+52 444 000 0001', excepto: 'claude-prueba-ana' })).disponible, true);
  assert.equal((await revisarTelefono(db, { telefono: '444 000 0001', excepto: 'claude-prueba-lia' })).disponible, false, 'otra persona no');
});

test('función: número de una solicitud pendiente → no disponible; de una rechazada o nuevo → sí', { skip: omitir }, async () => {
  assert.equal((await revisarTelefono(db, { telefono: '444 000 0009' })).disponible, false);
  assert.equal((await revisarTelefono(db, { telefono: '4440000009', excepto: 'claude-prueba-ana' })).disponible, false);
  assert.equal((await revisarTelefono(db, { telefono: '444 000 0008' })).disponible, true);
  assert.equal((await revisarTelefono(db, { telefono: '444 000 0005' })).disponible, true);
  assert.equal((await revisarTelefono(db, { telefono: '123' })).disponible, false);
});

test('reglas: la líder no inscribe con un número que ya es de otra persona', { skip: omitir }, async () => {
  const deLia = extra => solicitud(extra, { solicitanteId: 'claude-prueba-lia', solicitanteRol: 'lider' });
  assert.equal((await escribir('claude-uid-lia', '/solicitudesInscripcion/claude-s1', deLia('4440000001'))).ok, false, 'de Ana');
  assert.equal((await escribir('claude-uid-lia', '/solicitudesInscripcion/claude-s2', deLia('+52 444 000 0005'))).ok, false, 'sin normalizar');
  assert.equal((await escribir('claude-uid-lia', '/solicitudesInscripcion/claude-s3', deLia('4440000005'))).ok, true, 'número libre');
});

test('reglas: la inscripción pública tampoco', { skip: omitir }, async () => {
  const publica = t => solicitud(t, { origen: 'publico', solicitanteId: null });
  assert.equal((await escribir('anonima', '/solicitudesInscripcion/claude-p1', publica('4440000002'))).ok, false);
  assert.equal((await escribir('anonima', '/solicitudesInscripcion/claude-p2', publica('4440000006'))).ok, true);
});

test('reglas: cambiar el teléfono propio a uno de otra persona no; a su mismo número o a uno libre sí', { skip: omitir }, async () => {
  assert.equal((await escribir('claude-uid-ana', '/personas/claude-prueba-ana', { ...ana, telefono: '4440000002' })).ok, false, 'el de la líder');
  assert.equal((await escribir('claude-uid-ana', '/personas/claude-prueba-ana', { ...ana, telefono: '444 000 0007' })).ok, false, 'sin normalizar');
  assert.equal((await escribir('claude-uid-ana', '/personas/claude-prueba-ana', { ...ana, telefono: '4440000001' })).ok, true, 'su mismo número, ya normalizado');
  assert.equal((await escribir('claude-uid-ana', '/personas/claude-prueba-ana', { ...ana, telefono: '4440000007' })).ok, true, 'uno libre');
  assert.equal((await escribir('claude-uid-ana', '/personas/claude-prueba-ana', { ...ana, telefono: '4440000007', foto: 'x' })).ok, true, 'sin cambiar teléfono');
});

test('reglas: el personal interno tampoco pone el número de otra persona', { skip: omitir }, async () => {
  assert.equal((await escribir('claude-uid-staff', '/personas/claude-prueba-lia', { ...lia, telefono: '4440000001' })).ok, false);
  assert.equal((await escribir('claude-uid-staff', '/personas/claude-prueba-lia', { ...lia, telefono: '4440000003' })).ok, true);
  assert.equal((await escribir('claude-uid-staff', '/personas/claude-prueba-lia', { ...lia, telefono: '' })).ok, true, 'vaciarlo sí');
});
