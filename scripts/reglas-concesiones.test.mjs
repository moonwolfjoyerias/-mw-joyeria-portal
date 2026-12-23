// Pruebas de las reglas de concesiones/{id} (firestore.rules) contra el
// EMULADOR de Firestore. Nunca contra la base real: usa un proyecto propio
// ("claude-prueba-reglas") y solo habla con FIRESTORE_EMULATOR_HOST.
//
//   npx firebase emulators:start --only firestore --project claude-prueba-reglas
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --test scripts/reglas-concesiones.test.mjs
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
async function misConcesiones(quien, personaId) {
  return pedir('POST', ':runQuery', quien, {
    structuredQuery: { from: [{ collectionId: 'concesiones' }], where: { fieldFilter: { field: { fieldPath: 'personaId' }, op: 'EQUAL', value: { stringValue: personaId } } } }
  });
}

// ---------- Datos de prueba ----------
const nueva = (extra = {}) => ({
  personaId: 'claude-prueba-ana', personaNombre: 'Ana Demo', folioVenta: 'V-CLAUDE-1', fecha: '2026-12-20T12:00:00.000Z',
  piezas: [{ id: 'claude-prueba-p1', nombre: 'Cadena Prueba', precio: 1229 }, { id: 'claude-prueba-p2', nombre: 'Aretes Prueba', precio: 350.5 }],
  total: 1579.5, abonos: [], pagado: 0, saldo: 1579.5, estado: 'abierta', creadaPor: 'Admin Demo', notas: 'claude_prueba', ...extra
});
const abono = (monto, extra = {}) => ({ monto, metodo: 'efectivo', folioAbono: `AB-${monto}`, caja: 'caja-claude-prueba', por: 'Staff Demo', fecha: '2026-12-21T10:00:00.000Z', ...extra });
const conAbono = (antes, a, cambios = {}) => {
  const pagado = antes.pagado + a.monto;
  const resta = antes.total - pagado;
  return { ...antes, abonos: [...antes.abonos, a], pagado, saldo: resta < 0.005 ? 0 : resta, estado: resta < 0.005 ? 'pagada' : 'abierta', ...cambios };
};

before(async () => {
  if (omitir) return;
  const rules = await readFile(path.join(RAIZ, 'firestore.rules'), 'utf8');
  const r = await fetch(`http://${HOST}/emulator/v1/projects/${PROYECTO}:securityRules`, { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: rules }] } }) });
  assert.ok(r.ok, `no se pudieron cargar las reglas: ${await r.text()}`);
  await fetch(`http://${HOST}/emulator/v1/projects/${PROYECTO}/databases/(default)/documents`, { method: 'DELETE' });
  for (const [uid, perfil] of Object.entries({
    'claude-uid-admin': { rol: 'admin', usuario: 'admin.demo', activa: true },
    'claude-uid-staff': { rol: 'staff', usuario: 'staff.demo', activa: true },
    'claude-uid-ana': { rol: 'emprendedora', personaId: 'claude-prueba-ana', usuario: 'ana.demo', activa: true },
    'claude-uid-lia': { rol: 'lider', personaId: 'claude-prueba-lia', usuario: 'lider.demo', activa: true }
  })) await escribir('owner', `/users/${uid}`, { ...perfil, claude_prueba: true });
});

test('crear: Administración sí; Staff y la e/l no', { skip: omitir }, async () => {
  assert.equal((await escribir('claude-uid-staff', '/concesiones/c-staff', nueva())).ok, false);
  assert.equal((await escribir('claude-uid-ana', '/concesiones/c-ana', nueva())).ok, false);
  assert.equal((await escribir('claude-uid-admin', '/concesiones/c1', nueva({ pagado: 100, saldo: 1479.5 }))).ok, false, 'no nace con pagado');
  assert.equal((await escribir('claude-uid-admin', '/concesiones/c1', nueva())).ok, true);
});

test('abonar: Staff agrega un abono; de más, otro campo o quitar abonos falla', { skip: omitir }, async () => {
  const c = nueva();
  await escribir('claude-uid-admin', '/concesiones/c2', c);
  // Abono de más que el saldo.
  assert.equal((await escribir('claude-uid-staff', '/concesiones/c2', conAbono(c, abono(2000)))).ok, false);
  // Cambia otro campo junto con el abono.
  assert.equal((await escribir('claude-uid-staff', '/concesiones/c2', conAbono(c, abono(500), { total: 900 }))).ok, false);
  // Pagado que no cuadra con el abono.
  assert.equal((await escribir('claude-uid-staff', '/concesiones/c2', { ...conAbono(c, abono(500)), pagado: 600, saldo: 979.5 })).ok, false);
  // Marca pagada sin llegar a 0.
  assert.equal((await escribir('claude-uid-staff', '/concesiones/c2', { ...conAbono(c, abono(500)), estado: 'pagada' })).ok, false);
  // Dos abonos de un jalón.
  assert.equal((await escribir('claude-uid-staff', '/concesiones/c2', conAbono(conAbono(c, abono(100)), abono(100)))).ok, false);
  // Abono parcial correcto.
  const parcial = conAbono(c, abono(500));
  assert.equal((await escribir('claude-uid-staff', '/concesiones/c2', parcial)).ok, true);
  // Quitar o cambiar un abono anterior.
  assert.equal((await escribir('claude-uid-staff', '/concesiones/c2', { ...conAbono({ ...parcial, abonos: [] }, abono(100)) })).ok, false);
  // La e/l no abona.
  assert.equal((await escribir('claude-uid-ana', '/concesiones/c2', conAbono(parcial, abono(100)))).ok, false);
  // El abono que la liquida la pasa a 'pagada'.
  const liquida = conAbono(parcial, abono(1079.5, { metodo: 'tarjeta' }));
  assert.equal(liquida.saldo, 0);
  assert.equal((await escribir('claude-uid-staff', '/concesiones/c2', liquida)).ok, true);
  // Ya pagada: no se abona más.
  assert.equal((await escribir('claude-uid-staff', '/concesiones/c2', conAbono({ ...liquida, total: liquida.total + 1, saldo: 1 }, abono(1)))).ok, false);
});

test('centavos: 0.1 + 0.2 no deja la concesión abierta por un pelo', { skip: omitir }, async () => {
  const c = nueva({ total: 0.3, saldo: 0.3, piezas: [{ id: 'claude-prueba-p3', nombre: 'Dije Prueba', precio: 0.3 }] });
  await escribir('claude-uid-admin', '/concesiones/c3', c);
  const uno = conAbono(c, abono(0.1));
  assert.equal((await escribir('claude-uid-staff', '/concesiones/c3', uno)).ok, true);
  const dos = conAbono(uno, abono(0.2));
  assert.equal(dos.estado, 'pagada');
  assert.equal((await escribir('claude-uid-staff', '/concesiones/c3', dos)).ok, true);
});

test('cancelar: solo Administración y con motivo', { skip: omitir }, async () => {
  const c = nueva();
  await escribir('claude-uid-admin', '/concesiones/c4', c);
  const cancelada = { ...c, estado: 'cancelada', motivoCancelacion: 'Prueba claude_prueba', canceladaPor: 'Admin Demo', canceladaEn: '2026-12-22T10:00:00.000Z' };
  assert.equal((await escribir('claude-uid-staff', '/concesiones/c4', cancelada)).ok, false);
  assert.equal((await escribir('claude-uid-admin', '/concesiones/c4', { ...cancelada, motivoCancelacion: '' })).ok, false);
  assert.equal((await escribir('claude-uid-admin', '/concesiones/c4', cancelada)).ok, true);
});

test('leer: interno todas; la e/l solo las suyas', { skip: omitir }, async () => {
  await escribir('claude-uid-admin', '/concesiones/c-lia', nueva({ personaId: 'claude-prueba-lia', personaNombre: 'Líder Demo' }));
  assert.equal((await leer('claude-uid-staff', '/concesiones/c-lia')).ok, true);
  assert.equal((await leer('claude-uid-ana', '/concesiones/c1')).ok, true);
  assert.equal((await leer('claude-uid-ana', '/concesiones/c-lia')).ok, false, 'la e/l no lee la de otra');
  const suyas = await misConcesiones('claude-uid-ana', 'claude-prueba-ana');
  assert.equal(suyas.ok, true);
  assert.ok(suyas.datos.filter(x => x.document).every(x => x.document.fields.personaId.stringValue === 'claude-prueba-ana'));
  assert.equal((await misConcesiones('claude-uid-ana', 'claude-prueba-lia')).ok, false, 'no puede pedir las de otra');
});

test('nadie borra', { skip: omitir }, async () => {
  assert.equal((await borrar('claude-uid-admin', '/concesiones/c1')).ok, false);
  assert.equal((await borrar('claude-uid-staff', '/concesiones/c1')).ok, false);
});
