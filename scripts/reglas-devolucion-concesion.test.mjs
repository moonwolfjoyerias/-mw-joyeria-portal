// Pruebas de la regla de devoluciones de concesión ("Regresó piezas" de BRILLO,
// devolucionValida en firestore.rules) contra el EMULADOR de Firestore. Nunca
// contra la base real: usa un proyecto propio ("claude-prueba-reglas") y solo
// habla con FIRESTORE_EMULATOR_HOST.
//
//   npx firebase emulators:start --only firestore --project claude-prueba-reglas
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --test scripts/reglas-devolucion-concesion.test.mjs
//
// Sin FIRESTORE_EMULATOR_HOST se salta. Datos inventados, marcados "claude_prueba".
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
  personaId: 'claude-prueba-ana', personaNombre: 'Ana Demo', folioVenta: 'V-CLAUDE-DEV', fecha: '2026-12-20T12:00:00.000Z',
  piezas: [{ id: 'claude-prueba-p1', nombre: 'Cadena Prueba', precio: 600 }, { id: 'claude-prueba-p2', nombre: 'Aretes Prueba', precio: 400 }],
  total: 1000, abonos: [], pagado: 0, saldo: 1000, estado: 'abierta', creadaPor: 'Admin Demo', notas: 'claude_prueba', ...extra
});
const pieza = (indice, valor) => ({ indice, productoId: `claude-prueba-p${indice + 1}`, varianteId: 'v1', nombre: 'Pieza Prueba', variante: '', precio: valor, valor });
const devolucion = (monto, piezas, extra = {}) => ({ piezas, monto, por: 'Encargado Demo', fecha: '2026-12-22T18:00:00.000Z', ...extra });
/** La concesión después de la devolución, con la MISMA cuenta que hace BRILLO (conDevolucion). */
const conDevolucion = (antes, dev, cambios = {}) => {
  const total = antes.total - dev.monto;
  const resta = total - antes.pagado;
  const liquida = resta < 0.005;
  return { ...antes, devoluciones: [...(antes.devoluciones ?? []), dev], total, saldo: liquida ? 0 : resta, estado: liquida ? (antes.pagado > 0 ? 'pagada' : 'devuelta') : 'abierta', ...cambios };
};
const abono = (monto, extra = {}) => ({ monto, metodo: 'efectivo', folioAbono: `AB-${monto}`, caja: 'caja-claude-prueba', por: 'Staff Demo', fecha: '2026-12-21T10:00:00.000Z', ...extra });
const conAbono = (antes, a) => {
  const pagado = antes.pagado + a.monto;
  const resta = antes.total - pagado;
  return { ...antes, abonos: [...antes.abonos, a], pagado, saldo: resta < 0.005 ? 0 : resta, estado: resta < 0.005 ? 'pagada' : 'abierta' };
};
const datosDe = async ruta => {
  const r = await leer('owner', ruta);
  const f = r.datos.fields;
  return { total: Number(f.total.integerValue ?? f.total.doubleValue), saldo: Number(f.saldo.integerValue ?? f.saldo.doubleValue), estado: f.estado.stringValue };
};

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

test('Encargado devuelve algunas: baja total y saldo, sigue abierta', { skip: omitir }, async () => {
  const c = nueva();
  await escribir('claude-uid-admin', '/concesiones/d1', c);
  const r = await escribir('claude-uid-enc', '/concesiones/d1', conDevolucion(c, devolucion(400, [pieza(1, 400)], { motivo: 'No se vendió' })));
  assert.equal(r.ok, true);
  assert.deepEqual(await datosDe('/concesiones/d1'), { total: 600, saldo: 600, estado: 'abierta' });
  // Con "ya en inventario" también (booleano).
  const c2 = nueva();
  await escribir('claude-uid-admin', '/concesiones/d1b', c2);
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d1b', conDevolucion(c2, devolucion(600, [pieza(0, 600)], { yaEnInventario: true })))).ok, true);
  assert.equal((await escribir('claude-uid-admin', '/concesiones/d1c', nueva())).ok, true);
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d1c', conDevolucion(nueva(), devolucion(600, [pieza(0, 600)], { yaEnInventario: 'si' })))).ok, false, 'yaEnInventario no booleano');
});

test('devuelve todas sin abonos: queda "devuelta"; con abonos que llegan a 0: "pagada"', { skip: omitir }, async () => {
  const c = nueva();
  await escribir('claude-uid-admin', '/concesiones/d2', c);
  const todas = conDevolucion(c, devolucion(1000, [pieza(0, 600), pieza(1, 400)]));
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d2', { ...todas, estado: 'pagada' })).ok, false, 'sin abonos no puede quedar pagada');
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d2', todas)).ok, true);
  assert.deepEqual(await datosDe('/concesiones/d2'), { total: 0, saldo: 0, estado: 'devuelta' });
  // Ya devuelta: ni otra devolución ni abono.
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d2', conDevolucion(todas, devolucion(1, [pieza(0, 1)])))).ok, false);

  const ab = conAbono(nueva(), abono(600));
  await escribir('claude-uid-admin', '/concesiones/d3', nueva());
  assert.equal((await escribir('claude-uid-staff', '/concesiones/d3', ab)).ok, true);
  const resto = conDevolucion(ab, devolucion(400, [pieza(1, 400)]));
  assert.equal(resto.estado, 'pagada');
  assert.equal((await escribir('claude-uid-admin', '/concesiones/d3', resto)).ok, true, 'Admin también puede');
  assert.deepEqual(await datosDe('/concesiones/d3'), { total: 600, saldo: 0, estado: 'pagada' });
});

test('Staff y la e/l NO pueden devolver', { skip: omitir }, async () => {
  const c = nueva();
  await escribir('claude-uid-admin', '/concesiones/d4', c);
  const dev = conDevolucion(c, devolucion(400, [pieza(1, 400)]));
  assert.equal((await escribir('claude-uid-staff', '/concesiones/d4', dev)).ok, false);
  assert.equal((await escribir('claude-uid-ana', '/concesiones/d4', dev)).ok, false);
});

test('no deja dejar saldo negativo ni cuentas que no cuadran', { skip: omitir }, async () => {
  const ab = conAbono(nueva(), abono(700)); // saldo 300
  await escribir('claude-uid-admin', '/concesiones/d5', nueva());
  await escribir('claude-uid-staff', '/concesiones/d5', ab);
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d5', conDevolucion(ab, devolucion(400, [pieza(1, 400)])))).ok, false, 'devolver más que el saldo');
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d5', { ...conDevolucion(ab, devolucion(300, [pieza(1, 300)])), total: 800 })).ok, false, 'total que no cuadra');
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d5', { ...conDevolucion(ab, devolucion(200, [pieza(1, 200)])), saldo: 50 })).ok, false, 'saldo que no cuadra');
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d5', conDevolucion(ab, devolucion(200, [])))).ok, false, 'sin piezas');
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d5', conDevolucion(ab, devolucion(0, [pieza(1, 0)])))).ok, false, 'monto 0');
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d5', conDevolucion(ab, devolucion(200, [pieza(1, 200)], { otro: 1 })))).ok, false, 'campo extra');
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d5', conDevolucion(ab, devolucion(200, [pieza(1, 200)]), { pagado: 0 }))).ok, false, 'tocar pagado');
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d5', conDevolucion(ab, devolucion(300, [pieza(1, 300)])))).ok, true, 'justo el saldo: pagada');
});

test('no deja cambiar ni quitar devoluciones anteriores, ni agregar dos de un jalón', { skip: omitir }, async () => {
  const c = nueva();
  await escribir('claude-uid-admin', '/concesiones/d6', c);
  const una = conDevolucion(c, devolucion(100, [pieza(0, 100)]));
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d6', una)).ok, true);
  // Cambiar la anterior (monto) y agregar otra.
  const cambiada = { ...conDevolucion(una, devolucion(100, [pieza(1, 100)])), devoluciones: [devolucion(50, [pieza(0, 50)]), devolucion(100, [pieza(1, 100)])] };
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d6', cambiada)).ok, false);
  // Quitar la anterior.
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d6', { ...una, devoluciones: [] })).ok, false);
  // Dos de un jalón.
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d6', conDevolucion(conDevolucion(una, devolucion(100, [pieza(1, 100)])), devolucion(100, [pieza(1, 100)])))).ok, false);
  // Una segunda correcta sí.
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d6', conDevolucion(una, devolucion(100, [pieza(1, 100)])))).ok, true);
  assert.deepEqual(await datosDe('/concesiones/d6'), { total: 800, saldo: 800, estado: 'abierta' });
});

test('abonos y cancelación siguen igual (Encargado no cancela)', { skip: omitir }, async () => {
  const c = nueva();
  await escribir('claude-uid-admin', '/concesiones/d7', c);
  assert.equal((await escribir('claude-uid-staff', '/concesiones/d7', conAbono(c, abono(5000)))).ok, false, 'abono de más');
  const ab = conAbono(c, abono(250));
  assert.equal((await escribir('claude-uid-staff', '/concesiones/d7', ab)).ok, true, 'abono normal');
  const cancelada = { ...ab, estado: 'cancelada', motivoCancelacion: 'Prueba claude_prueba', canceladaPor: 'Admin Demo', canceladaEn: '2026-12-23T10:00:00.000Z' };
  assert.equal((await escribir('claude-uid-enc', '/concesiones/d7', cancelada)).ok, false, 'Encargado no cancela');
  assert.equal((await escribir('claude-uid-admin', '/concesiones/d7', cancelada)).ok, true, 'Admin cancela');
});
