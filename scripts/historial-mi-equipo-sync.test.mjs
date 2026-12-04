// Pruebas de js/historial-mi-equipo-sync.js con un Firestore simulado en memoria.
//   node --test scripts/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const modelo = require('../js/historial-mi-equipo-modelo.js');
const { guardarCopiaMiEquipo, leerMiembrosDeCopia } = require('../js/historial-mi-equipo-sync.js');

// ---------- Firestore simulado (API compat: collection/doc/get/set/where/batch) ----------
function firestoreFalso({ fallarCommitNumero = null, alterarAlEscribir = null } = {}) {
  const datos = new Map(); // 'col/id' -> objeto
  let commits = 0;
  const clonar = o => JSON.parse(JSON.stringify(o));
  const snapDoc = (col, id) => ({ id, exists: datos.has(`${col}/${id}`), data: () => (datos.has(`${col}/${id}`) ? clonar(datos.get(`${col}/${id}`)) : undefined) });
  const doc = (col, id) => ({
    id, _col: col,
    async get() { return snapDoc(col, id); },
    async set(d) { datos.set(`${col}/${id}`, clonar(d)); }
  });
  const consulta = (col, filtro) => ({
    async get() {
      const docs = [...datos.keys()].filter(k => k.startsWith(col + '/')).map(k => snapDoc(col, k.slice(col.length + 1)))
        .filter(s => !filtro || s.data()[filtro.campo] === filtro.valor);
      return { docs, size: docs.length };
    }
  });
  return {
    datos,
    collection: col => Object.assign(consulta(col), {
      doc: id => doc(col, id),
      where: (campo, op, valor) => { assert.equal(op, '=='); return consulta(col, { campo, valor }); }
    }),
    batch() {
      const ops = [];
      return {
        set: (ref, d) => ops.push([ref, d]),
        async commit() {
          commits++;
          if (commits === fallarCommitNumero) throw new Error('Se cayó la conexión');
          ops.forEach(([ref, d]) => datos.set(`${ref._col}/${ref.id}`, clonar(alterarAlEscribir ? alterarAlEscribir(d) : d)));
        }
      };
    }
  };
}

// mi-equipo simulado, solo lectura.
function origenFalso(miembros) {
  const docs = { 'team-tree-v2': { value: JSON.stringify(miembros) }, 'team-tree-meta': { value: '{"lastTreeUpdate":"2026-12-02"}' } };
  return { collection: () => ({ doc: id => ({ async get() { return { exists: id in docs, data: () => docs[id] }; } }) }) };
}

const arbol = n => Array.from({ length: n }, (_, i) => ({
  id: 'm' + i, fullName: 'Persona ' + i, leaderId: i ? 'm0' : null, ticketNumber: String(i), clientCode: null,
  joinedAt: null, firstPurchaseAt: null, viewPassword: 'x',
  pointsHistory: { '2026-11': { p1: 100, p2: 50 }, '2026-12': { p1: 1, p2: 1 } }
}));

// Deja una copia "vieja" vigente en el destino.
async function conCopiaVieja(db) {
  await db.collection('historialMiEquipo').doc('copia').set({ copiaActual: 'vieja', resumen: { totalMiembros: 1 }, hechoPor: { nombre: 'Antes' } });
  await db.collection('historialMiEquipoMiembros').doc('vieja__m0').set({ id: 'm0', fullName: 'Antes', copiaId: 'vieja' });
}

const base = (db, miembros) => ({ dbDestino: db, dbOrigen: origenFalso(miembros), modelo, hechoPor: { uid: 'u1', nombre: 'Claudia' }, marcaServidor: () => 'AHORA' });

test('si el segundo lote falla, historialMiEquipo/copia sigue apuntando a la copia anterior', async () => {
  const db = firestoreFalso({ fallarCommitNumero: 2 });
  await conCopiaVieja(db);
  const r = await guardarCopiaMiEquipo(Object.assign(base(db, arbol(450)), { copiaId: 'nueva' }));
  assert.equal(r.ok, false);
  assert.equal(r.etapa, 'lotes');
  assert.equal(db.datos.get('historialMiEquipo/copia').copiaActual, 'vieja');
  assert.equal(db.datos.get('historialMiEquipoMiembros/vieja__m0').fullName, 'Antes');
  // El primer lote sí quedó escrito, con ids propios de la copia nueva (no toca los de la vieja).
  assert.equal([...db.datos.keys()].filter(k => k.startsWith('historialMiEquipoMiembros/nueva__')).length, 400);
  assert.deepEqual((await leerMiembrosDeCopia(db, 'vieja')).map(m => m.id), ['m0']);
});

test('si la verificación encuentra diferencias, la copia anterior sigue vigente', async () => {
  const db = firestoreFalso({ alterarAlEscribir: d => Object.assign({}, d, { leaderId: 'cambiado' }) });
  await conCopiaVieja(db);
  const r = await guardarCopiaMiEquipo(Object.assign(base(db, arbol(5)), { copiaId: 'nueva' }));
  assert.equal(r.ok, false);
  assert.equal(r.etapa, 'verificacion');
  assert.ok(r.diferencias.some(d => d.mensaje === 'Persona 1: leaderId distinto'), JSON.stringify(r.diferencias));
  assert.equal(db.datos.get('historialMiEquipo/copia').copiaActual, 'vieja');
});

test('copia completa y verificada: se publica al final y la anterior se conserva aparte', async () => {
  const db = firestoreFalso();
  await conCopiaVieja(db);
  const r = await guardarCopiaMiEquipo(Object.assign(base(db, arbol(450)), { copiaId: 'nueva' }));
  assert.equal(r.ok, true, JSON.stringify(r.diferencias || r.error));
  const copia = db.datos.get('historialMiEquipo/copia');
  assert.equal(copia.copiaActual, 'nueva');
  assert.equal(copia.copiaAnterior, 'vieja');
  assert.equal(copia.fechaCopia, 'AHORA');
  assert.deepEqual(copia.hechoPor, { uid: 'u1', nombre: 'Claudia' });
  assert.deepEqual(copia.resumen, { totalMiembros: 450, meses: ['2026-11'], totalesPorMes: { '2026-11': 450 * 150 } });
  assert.equal(copia.verificacion.ok, true);
  const leidos = await leerMiembrosDeCopia(db, 'nueva');
  assert.equal(leidos.length, 450);
  assert.equal(leidos.some(m => 'viewPassword' in m || 'copiaId' in m), false);
  assert.equal(db.datos.get('historialMiEquipoMiembros/vieja__m0').fullName, 'Antes');
});

test('nunca escribe en mi-equipo', async () => {
  const db = firestoreFalso();
  const origen = origenFalso(arbol(3));
  let escrituras = 0;
  const vigilado = { collection: c => { const col = origen.collection(c); return { doc: id => { const d = col.doc(id); return { get: d.get, set: () => { escrituras++; }, update: () => { escrituras++; }, delete: () => { escrituras++; } }; } }; } };
  const r = await guardarCopiaMiEquipo(Object.assign(base(db, []), { dbOrigen: vigilado, copiaId: 'nueva' }));
  assert.equal(r.ok, true);
  assert.equal(escrituras, 0);
});

test('si mi-equipo llega vacío no escribe nada', async () => {
  const db = firestoreFalso();
  await conCopiaVieja(db);
  const antes = db.datos.size;
  const r = await guardarCopiaMiEquipo(Object.assign(base(db, []), { copiaId: 'nueva' }));
  assert.equal(r.ok, false);
  assert.equal(r.etapa, 'leer');
  assert.equal(db.datos.size, antes);
});

// ---------- ids de copia que no chocan ----------
test('nuevoCopiaId: dos llamadas seguidas dan ids distintos, con fecha AAAAMMDD-HHMMSS y sufijo', () => {
  const { nuevoCopiaId } = require('../js/historial-mi-equipo-sync.js');
  const a = nuevoCopiaId(), b = nuevoCopiaId();
  assert.notEqual(a, b);
  assert.match(a, /^\d{8}-\d{6}-[0-9a-f]{8}$/);
  assert.match(b, /^\d{8}-\d{6}-[0-9a-f]{8}$/);
});

test('nuevoCopiaId: sin crypto usa el id automático de Firestore', () => {
  const { nuevoCopiaId } = require('../js/historial-mi-equipo-sync.js');
  let n = 0;
  const db = { collection: () => ({ doc: () => ({ id: 'AutoId' + (++n) + 'xyzXYZ' }) }) };
  const a = nuevoCopiaId(db, null), b = nuevoCopiaId(db, null);
  assert.notEqual(a, b);
  assert.match(a, /^\d{8}-\d{6}-AutoId1x$/);
});
