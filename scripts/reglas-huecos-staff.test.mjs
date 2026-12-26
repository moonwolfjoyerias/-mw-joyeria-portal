// Pruebas de los huecos de la cuenta Staff (auditoría dic-2026) en firestore.rules,
// contra el EMULADOR de Firestore. Nunca contra la base real: proyecto propio
// ("claude-prueba-reglas") y solo FIRESTORE_EMULATOR_HOST. Datos inventados "claude_prueba".
//
//   npx firebase emulators:start --only firestore --project claude-prueba-reglas
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --test scripts/reglas-huecos-staff.test.mjs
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

const NOMBRE = ruta => `projects/${PROYECTO}/databases/(default)/documents${ruta}`;
// Varias escrituras en una sola operación (como la transacción de BRILLO).
const juntas = (quien, pares) => pedir('POST', ':commit', quien, {
  writes: pares.map(([ruta, obj]) => ({ update: { name: NOMBRE(ruta), fields: aCampos(obj) } }))
});
const ok = r => r.ok;
const S = 'claude-uid-staff', E = 'claude-uid-enc', A = 'claude-uid-admin';

before(async () => {
  if (omitir) return;
  const rules = await readFile(path.join(RAIZ, 'firestore.rules'), 'utf8');
  const r = await fetch(`http://${HOST}/emulator/v1/projects/${PROYECTO}:securityRules`, { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: rules }] } }) });
  assert.ok(r.ok, `no se pudieron cargar las reglas: ${await r.text()}`);
  await fetch(`http://${HOST}/emulator/v1/projects/${PROYECTO}/databases/(default)/documents`, { method: 'DELETE' });
  for (const [uid, perfil] of Object.entries({
    [A]: { rol: 'admin', usuario: 'admin.demo' },
    [E]: { rol: 'encargado', usuario: 'enc.demo' },
    [S]: { rol: 'staff', usuario: 'staff.demo' },
    'claude-uid-ana': { rol: 'emprendedora', personaId: 'claude-prueba-ana', usuario: 'ana.demo' }
  })) await escribir('owner', `/users/${uid}`, { ...perfil, activa: true, claude_prueba: true });
  await escribir('owner', '/brilloTurnosCaja/2026-12-20__caja1', { estado: 'cerrada', numVentas: 4, claude_prueba: true });
  await escribir('owner', '/brilloTurnosCaja/2026-12-26__caja1', { estado: 'abierta', numVentas: 0, claude_prueba: true });
  await escribir('owner', '/brilloPromociones/claude-promo', { nombre: 'Promo Demo', usos: 3, claude_prueba: true });
  await escribir('owner', '/brilloPromocionUsos/claude-promo__ana', { promocionId: 'claude-promo', claude_prueba: true });
  await escribir('owner', '/brilloContadores/recibos', { siguiente: 10 });
  await escribir('owner', '/brilloRespaldosProductos/claude-r1', { productos: [], claude_prueba: true });
  await escribir('owner', '/personas/claude-prueba-bea', { nombre: 'Bea Demo', claude_prueba: true });
  await escribir('owner', '/personas/claude-prueba-cris', { nombre: 'Cris Demo', claude_prueba: true });
  await escribir('owner', '/brilloAlertasSeguridad/claude-a1', { tipo: 'stock_sin_movimiento', revisada: false, claude_prueba: true });
  await escribir('owner', '/brilloArbolHistorial/claude-h1', { value: '{}', claude_prueba: true });
  await escribir('owner', '/ventanasApartado/claude-ven1', { usuarioId: 'claude-prueba-ana', claude_prueba: true });
});

test('cortes: Staff trabaja el abierto; el cerrado solo Admin; nadie borra', { skip: omitir }, async () => {
  assert.equal(ok(await escribir(S, '/brilloTurnosCaja/2026-12-26__caja1', { estado: 'abierta', numVentas: 1 })), true);
  assert.equal(ok(await escribir(S, '/brilloTurnosCaja/2026-12-20__caja1', { estado: 'cerrada', numVentas: 0 })), false, 'Staff no edita cerrado');
  assert.equal(ok(await escribir(E, '/brilloTurnosCaja/2026-12-20__caja1', { estado: 'abierta', numVentas: 4 })), false, 'Encargado no reabre');
  assert.equal(ok(await escribir(S, '/brilloTurnosCaja/2026-12-27__caja1', { estado: 'cerrada' })), false, 'no crea ya cerrado');
  assert.equal(ok(await escribir(S, '/brilloTurnosCaja/2026-12-27__caja1', { estado: 'abierta' })), true);
  assert.equal(ok(await borrar(S, '/brilloTurnosCaja/2026-12-20__caja1')), false);
  assert.equal(ok(await escribir(A, '/brilloTurnosCaja/2026-12-20__caja1', { estado: 'cerrada', numVentas: 5 })), true, 'Admin sí corrige');
  assert.equal(ok(await borrar(A, '/brilloTurnosCaja/2026-12-20__caja1')), false, 'ni Admin borra');
});

test('promociones: solo Admin crea/edita/borra; la caja solo suma 1 uso', { skip: omitir }, async () => {
  assert.equal(ok(await escribir(S, '/brilloPromociones/claude-nueva', { nombre: 'Inventada', usos: 0 })), false);
  assert.equal(ok(await escribir(S, '/brilloPromociones/claude-promo', { nombre: 'Cambiada', usos: 3 })), false);
  assert.equal(ok(await escribir(S, '/brilloPromociones/claude-promo', { nombre: 'Promo Demo', usos: 5, claude_prueba: true })), false, '+2 no');
  assert.equal(ok(await escribir(S, '/brilloPromociones/claude-promo', { nombre: 'Promo Demo', usos: 4, claude_prueba: true })), true, '+1 sí');
  assert.equal(ok(await borrar(S, '/brilloPromociones/claude-promo')), false);
  assert.equal(ok(await escribir(S, '/brilloPromocionUsos/claude-promo__bea', { promocionId: 'claude-promo' })), true, 'anota uso');
  assert.equal(ok(await escribir(S, '/brilloPromocionUsos/claude-promo__ana', { promocionId: 'otra' })), false, 'no edita uso');
  assert.equal(ok(await borrar(S, '/brilloPromocionUsos/claude-promo__ana')), false, 'no borra uso');
  assert.equal(ok(await escribir(A, '/brilloPromociones/claude-nueva', { nombre: 'Promo Admin', usos: 0 })), true);
  assert.equal(ok(await borrar(A, '/brilloPromocionUsos/claude-promo__ana')), true);
  assert.equal(ok(await borrar(A, '/brilloPromociones/claude-nueva')), true);
});

test('contadores: Staff/Encargado solo +1; bajar o borrar solo Admin', { skip: omitir }, async () => {
  assert.equal(ok(await escribir(S, '/brilloContadores/recibos', { siguiente: 11 })), true);
  assert.equal(ok(await escribir(E, '/brilloContadores/recibos', { siguiente: 12 })), true);
  assert.equal(ok(await escribir(S, '/brilloContadores/recibos', { siguiente: 20 })), false, 'saltar no');
  assert.equal(ok(await escribir(S, '/brilloContadores/recibos', { siguiente: 5 })), false, 'bajar no');
  assert.equal(ok(await borrar(S, '/brilloContadores/recibos')), false);
  assert.equal(ok(await escribir(S, '/brilloContadores/ordenes', { siguiente: 2 })), true, 'primer folio');
  assert.equal(ok(await escribir(S, '/brilloContadores/abonos', { siguiente: 50 })), false, 'nuevo en 50 no');
  assert.equal(ok(await escribir(A, '/brilloContadores/recibos', { siguiente: 3 })), true, 'Admin sí baja');
  assert.equal(ok(await borrar(A, '/brilloContadores/ordenes')), true);
});

test('respaldos y personas: borrar solo Admin', { skip: omitir }, async () => {
  assert.equal(ok(await escribir(S, '/brilloRespaldosProductos/claude-r2', { productos: [] })), true, 'Staff crea respaldo');
  assert.equal(ok(await borrar(S, '/brilloRespaldosProductos/claude-r1')), false);
  assert.equal(ok(await borrar(E, '/brilloRespaldosProductos/claude-r1')), false);
  assert.equal(ok(await borrar(A, '/brilloRespaldosProductos/claude-r1')), true);
  assert.equal(ok(await borrar(S, '/personas/claude-prueba-bea')), false);
  assert.equal(ok(await borrar(E, '/personas/claude-prueba-bea')), false);
  assert.equal(ok(await borrar(A, '/personas/claude-prueba-bea')), true);
});

test('comprasBrillo de Staff: solo con su origen en la misma operación', { skip: omitir }, async () => {
  const compra = (extra) => ({ tipo: 'venta', personaId: 'claude-prueba-ana', normal: 800, souvenir: 0, origen: 'brillo', estado: 'confirmada', claude_prueba: true, ...extra });
  const venta = { origen: 'en_linea', cliente: { personaId: 'claude-prueba-ana' }, totales: { total: 800 }, claude_prueba: true };
  // Inventada, sin venta:
  assert.equal(ok(await escribir(S, '/comprasBrillo/vt__CLAUDE-F1', compra({ folio: 'CLAUDE-F1' }))), false);
  // Con su venta en la misma operación:
  assert.equal(ok(await juntas(S, [['/brilloVentas/CLAUDE-F2', venta], ['/comprasBrillo/vt__CLAUDE-F2', compra({ folio: 'CLAUDE-F2' })]])), true);
  // Venta de otra persona:
  assert.equal(ok(await juntas(S, [['/brilloVentas/CLAUDE-F3', { ...venta, cliente: { personaId: 'claude-prueba-bea' } }], ['/comprasBrillo/vt__CLAUDE-F3', compra({ folio: 'CLAUDE-F3' })]])), false);
  // Total mayor al de la venta:
  assert.equal(ok(await juntas(S, [['/brilloVentas/CLAUDE-F4', venta], ['/comprasBrillo/vt__CLAUDE-F4', compra({ folio: 'CLAUDE-F4', normal: 900 })]])), false);
  // id que no corresponde al folio:
  assert.equal(ok(await escribir(S, '/comprasBrillo/vt__OTRO', compra({ folio: 'CLAUDE-F2' }))), false);
  // Pieza de apartado: ventana de la misma persona
  const pieza = { tipo: 'apartado', personaId: 'claude-prueba-ana', ventanaId: 'claude-ven1', piezaId: 'p9', normal: 300, souvenir: 0, origen: 'brillo', claude_prueba: true };
  assert.equal(ok(await escribir(S, '/comprasBrillo/pz__claude-ven1__p9', pieza)), true);
  assert.equal(ok(await escribir(S, '/comprasBrillo/pz__claude-ven1__p8', { ...pieza, piezaId: 'p8', personaId: 'claude-prueba-bea' })), false, 'otra persona');
  assert.equal(ok(await escribir(S, '/comprasBrillo/pz__no-existe__p1', { ...pieza, ventanaId: 'no-existe', piezaId: 'p1' })), false, 'ventana inventada');
  // Abono de concesión que cuenta para otra e/l
  const abono = { titularId: 'claude-prueba-bea', monto: 500, claude_prueba: true };
  const ab = { tipo: 'venta', concesion: 'claude-c1', folio: 'CLAUDE-AB1', personaId: 'claude-prueba-ana', normal: 500, souvenir: 0, origen: 'brillo', claude_prueba: true };
  assert.equal(ok(await juntas(S, [['/brilloReventaAbonos/CLAUDE-AB1', abono], ['/comprasBrillo/ab__CLAUDE-AB1__claude-prueba-ana', ab]])), true);
  assert.equal(ok(await juntas(S, [['/brilloReventaAbonos/CLAUDE-AB2', abono], ['/comprasBrillo/ab__CLAUDE-AB2__claude-prueba-ana', { ...ab, folio: 'CLAUDE-AB2', normal: 900 }]])), false, 'más que el abono');
  assert.equal(ok(await escribir(S, '/comprasBrillo/ab__CLAUDE-AB3__claude-prueba-ana', { ...ab, folio: 'CLAUDE-AB3' })), false, 'sin abono');
  // Encargado y Admin siguen libres (BRILLO corrige compras desde ahí)
  assert.equal(ok(await escribir(E, '/comprasBrillo/vt__CLAUDE-E1', compra({ folio: 'CLAUDE-E1' }))), true);
  assert.equal(ok(await escribir(A, '/comprasBrillo/vt__CLAUDE-A1', compra({ folio: 'CLAUDE-A1' }))), true);
});

test('auditoría: authUid debe ser el de quien escribe', { skip: omitir }, async () => {
  const reg = (extra) => ({ rol: 'staff', accion: 'prueba', usuarioId: 'claude-prueba-x', claude_prueba: true, ...extra });
  assert.equal(ok(await escribir(S, '/auditoria/claude-au1', reg({ authUid: S }))), true);
  assert.equal(ok(await escribir(S, '/auditoria/claude-au2', reg({ authUid: A }))), false, 'a nombre de otra cuenta');
  assert.equal(ok(await escribir(S, '/auditoria/claude-au3', reg({}))), false, 'sin authUid');
  assert.equal(ok(await escribir(S, '/auditoria/claude-au4', reg({ rol: 'admin', authUid: S }))), false, 'rol ajeno');
  assert.equal(ok(await escribir(A, '/auditoria/claude-au5', reg({ rol: 'admin', authUid: A }))), true);
});

test('alertas de seguridad e historial del árbol: solo Admin lee; solo el servidor escribe', { skip: omitir }, async () => {
  assert.equal(ok(await leer(S, '/brilloAlertasSeguridad/claude-a1')), false);
  assert.equal(ok(await leer(E, '/brilloAlertasSeguridad/claude-a1')), false);
  assert.equal(ok(await escribir(S, '/brilloAlertasSeguridad/claude-a1', { tipo: 'x', revisada: true })), false);
  assert.equal(ok(await escribir(S, '/brilloAlertasSeguridad/claude-a2', { tipo: 'inventada' })), false);
  assert.equal(ok(await escribir(A, '/brilloAlertasSeguridad/claude-a2', { tipo: 'inventada' })), false, 'ni Admin crea');
  assert.equal(ok(await leer(A, '/brilloAlertasSeguridad/claude-a1')), true);
  assert.equal(ok(await escribir(A, '/brilloAlertasSeguridad/claude-a1', { tipo: 'otro', revisada: true, claude_prueba: true })), false, 'no cambia el tipo');
  assert.equal(ok(await pedir('PATCH', '/brilloAlertasSeguridad/claude-a1?updateMask.fieldPaths=revisada&updateMask.fieldPaths=revisadaPor', A, { fields: aCampos({ revisada: true, revisadaPor: 'Admin Demo' }) })), true, 'marca revisada');
  assert.equal(ok(await borrar(A, '/brilloAlertasSeguridad/claude-a1')), false);
  assert.equal(ok(await leer(S, '/brilloArbolHistorial/claude-h1')), false);
  assert.equal(ok(await leer(A, '/brilloArbolHistorial/claude-h1')), true);
  assert.equal(ok(await escribir(A, '/brilloArbolHistorial/claude-h2', { value: '{}' })), false);
});
