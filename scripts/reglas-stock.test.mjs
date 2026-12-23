// Pruebas de las reglas de existencias, pedidos y compras (firestore.rules) contra el
// EMULADOR de Firestore. Nunca contra la base real: usa un proyecto propio
// ("claude-prueba-reglas") y solo habla con FIRESTORE_EMULATOR_HOST.
//
//   npx firebase emulators:start --only firestore --project claude-prueba-reglas
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --test scripts/reglas-stock.test.mjs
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
const producto = { nombre: 'Anillo Prueba', precioEtiqueta: 1000, descuento: 40, disponible: true, variantes: [{ id: 'v7', talla: '7', stock: 3 }], claude_prueba: true };
const conStock = n => ({ ...producto, variantes: [{ id: 'v7', talla: '7', stock: n }] });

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
  await escribir('owner', '/productos/claude-p1', producto);
  await escribir('owner', '/catalogoResumen/p0', { productos: { 'claude-p1': producto } });
  await escribir('owner', '/comprasBrillo/vt__CLAUDE-ANA', { tipo: 'venta', personaId: 'claude-prueba-ana', normal: 500, souvenir: 0, estado: 'confirmada', fechaCuenta: '2026-12-10', claude_prueba: true });
  await escribir('owner', '/comprasBrillo/vt__CLAUDE-LIA', { tipo: 'venta', personaId: 'claude-prueba-lia', normal: 900, souvenir: 0, estado: 'confirmada', fechaCuenta: '2026-12-11', claude_prueba: true });
});

test('existencias: la e/l ya NO cambia variantes en productos ni en catalogoResumen; el personal interno sí', { skip: omitir }, async () => {
  assert.equal((await escribir('claude-uid-ana', '/productos/claude-p1', conStock(99))).ok, false);
  assert.equal((await escribir('claude-uid-lia', '/productos/claude-p1', conStock(0))).ok, false);
  assert.equal((await escribir('claude-uid-ana', '/catalogoResumen/p0', { productos: { 'claude-p1': conStock(99) }, ultimoCambio: 'claude-p1' })).ok, false);
  assert.equal((await escribir('claude-uid-staff', '/productos/claude-p1', conStock(2))).ok, true);
  assert.equal((await escribir('claude-uid-staff', '/catalogoResumen/p0', { productos: { 'claude-p1': conStock(2) } })).ok, true);
});

test('movimientos de stock: la e/l ya no los anota', { skip: omitir }, async () => {
  assert.equal((await escribir('claude-uid-ana', '/brilloMovimientosStock/claude-m1', { tipo: 'apartado', cantidad: -1, productoId: 'claude-p1' })).ok, false);
  assert.equal((await escribir('claude-uid-staff', '/brilloMovimientosStock/claude-m2', { tipo: 'apartado', cantidad: -1, productoId: 'claude-p1' })).ok, true);
});

test('pedidosPagados: la e/l ya no lo crea directo (con su precio); el interno sí', { skip: omitir }, async () => {
  const pedido = { personaId: 'claude-prueba-ana', origen: 'carrito', estado: 'esperando_bolsita', piezas: [{ productoId: 'claude-p1', varianteId: 'v7', total: 1 }], total: 1, claude_prueba: true };
  assert.equal((await escribir('claude-uid-ana', '/pedidosPagados/claude-falso', pedido)).ok, false);
  assert.equal((await escribir('claude-uid-staff', '/pedidosPagados/claude-staff', { ...pedido, total: 600 })).ok, true);
});

test('comprasBrillo: cada e/l lee solo las suyas; el interno todas', { skip: omitir }, async () => {
  assert.equal((await leer('claude-uid-ana', '/comprasBrillo/vt__CLAUDE-ANA')).ok, true);
  assert.equal((await leer('claude-uid-ana', '/comprasBrillo/vt__CLAUDE-LIA')).ok, false);
  assert.equal((await leer('claude-uid-lia', '/comprasBrillo/vt__CLAUDE-ANA')).ok, false, 'la líder tampoco lee las de otra');
  assert.equal((await leer('claude-uid-staff', '/comprasBrillo/vt__CLAUDE-LIA')).ok, true);
  const consulta = (quien, filtro) => pedir('POST', ':runQuery', quien, { structuredQuery: { from: [{ collectionId: 'comprasBrillo' }], ...(filtro ? { where: { fieldFilter: { field: { fieldPath: 'personaId' }, op: 'EQUAL', value: { stringValue: filtro } } } } : {}) } });
  assert.equal((await consulta('claude-uid-ana', 'claude-prueba-ana')).ok, true);
  assert.equal((await consulta('claude-uid-lia', null)).ok, false, 'la líder ya no lee la colección completa');
});
