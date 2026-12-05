// Nómina sale de Cuentas (js/cuentas-internas-modelo.js + js/nomina-modelo.js)
// — mismos casos y mismos ids que src/nomina/cuentas.test.ts de BRILLO MW.
// Correr con:  node --test scripts/
//
// Los cambios se aplican con la transacción real (aplicarCambiosNominaFirestore)
// sobre un Firestore en memoria: así se prueba que dos sincronizaciones a la
// vez no duplican.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const leer = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
const copia = o => JSON.parse(JSON.stringify(o));
const ahora = new Date('2026-12-02T18:00:00Z');

// Firestore mínimo: colección nominaEmpleados con transacciones.
function firestoreEnMemoria(docs = {}) {
  const datos = new Map(Object.entries(copia(docs)));
  let fila = Promise.resolve();
  const ref = id => ({ id });
  const snap = id => ({ exists: datos.has(id), data: () => copia(datos.get(id)) });
  return {
    datos,
    collection: () => ({
      doc: id => ref(id),
      get: async () => ({ docs: [...datos].map(([id, d]) => ({ id, data: () => copia(d) })) })
    }),
    // Firestore deja las transacciones como si fueran una tras otra (si dos
    // chocan, repite la segunda con lo ya escrito): aquí, en fila.
    runTransaction(fn) {
      const corre = async () => {
        const escrituras = [];
        const r = await fn({ get: async r => snap(r.id), set: (r, d) => escrituras.push([r.id, copia(d)]) });
        escrituras.forEach(([id, d]) => datos.set(id, d));
        return r;
      };
      fila = fila.then(corre, corre);
      return fila;
    }
  };
}

function cargar() {
  const ctx = vm.createContext({ console, Date, Math, Number, JSON, Promise, Intl, String, Object, Array, Set, Map });
  vm.runInContext(`
    let dbFirestore = null;
    let NOMINA_EMPLEADOS_CACHE = [];
    let NOMINA_CONCEPTOS_CACHE = [];
    let NOMINA_PERIODOS_CACHE = {};
    let NOMINA_HISTORIAL_AJUSTES_CACHE = [];
    let NOMINA_HISTORIAL_ESTADOS_CACHE = [];
    function guardarNominaEmpleadosRepo(v) { NOMINA_EMPLEADOS_CACHE = v; }
    function guardarNominaConceptosRepo(v) { NOMINA_CONCEPTOS_CACHE = v; }
    function guardarNominaPeriodosRepo(v) { NOMINA_PERIODOS_CACHE = v; }
    function guardarNominaHistorialEstadosRepo(v) { NOMINA_HISTORIAL_ESTADOS_CACHE = v; }
    function guardarNominaHistorialAjustesRepo(v) { NOMINA_HISTORIAL_AJUSTES_CACHE = v; }
    function cargarNominaRepo() { return Promise.resolve(); }
    function cargarCuentasInternasRepo() { return Promise.resolve(); }
  `, ctx);
  vm.runInContext(leer('cuentas-internas-modelo.js'), ctx, { filename: 'cuentas-internas-modelo.js' });
  vm.runInContext(leer('nomina-modelo.js'), ctx, { filename: 'nomina-modelo.js' });
  const M = new Proxy({}, { get: (_, k) => vm.runInContext(String(k), ctx) });
  const run = codigo => vm.runInContext(codigo, ctx);
  // Sincroniza contra un Firestore dado (como una pestaña de Administración).
  const conectar = (db) => { ctx.__db = db; run('dbFirestore = __db'); };
  const sincronizar = async (db, cuentas, opciones) => {
    conectar(db);
    const empleados = [...db.datos].map(([id, d]) => ({ ...d, id }));
    return M.aplicarCambiosNominaFirestore(M.diferenciasNominaConCuentas(cuentas, empleados, ahora, opciones));
  };
  return { M, run, conectar, sincronizar };
}

const emp = (id, d) => ({ numeroEmpleado: 'EMP001', cargo: 'staff', fechaInicio: '2026-01-05', salarioBase: 1500, estado: 'activo', ...d, id });
// Cuenta como la tiene la página: id = cuentaId (int-…) o el uid.
const cuenta = (uid, d) => ({ firebaseUid: uid, id: d.cuentaId || uid, rol: 'staff', activa: true, ...d });
const empleadosDe = db => [...db.datos].map(([id, d]) => ({ ...d, id }));

test('cuenta nueva → empleado pendiente de sueldo, con el mismo id que BRILLO', async () => {
  const { M, sincronizar } = cargar();
  const db = firestoreEnMemoria({ e0: emp('e0', { nombre: 'Otra', numeroEmpleado: 'EMP004', cuentaInternaId: 'int-9' }) });
  await sincronizar(db, [cuenta('u1', { nombre: 'Ana Ruiz', cuentaId: 'int-1', fechaAlta: '2026-12-01T10:00:00Z' })], { huerfanos: false });
  assert.deepEqual(db.datos.get('emp-int-1'), {
    id: 'emp-int-1', numeroEmpleado: 'EMP005', nombre: 'Ana Ruiz', cargo: 'staff', fechaInicio: '2026-12-01', salarioBase: 0,
    diasPorSemana: 6, horasPorDia: 8, pagoHoraExtra: 0, fotoUrl: '', metodoPago: 'Efectivo', fechaBaja: null,
    desfaseInicioEstado: null, estado: 'activo', cuentaInternaId: 'int-1', datosPendientes: true
  });
  // Sin cuentaId (cuenta creada solo en BRILLO) el id sale del uid, igual que allá.
  assert.equal(M.idEmpleadoDeCuentaNomina(cuenta('uid-7', { nombre: 'Beto' })), 'emp-uid-7');
  // Sale en la lista con la etiqueta, y no se puede enviar a validación.
  const ana = { ...db.datos.get('emp-int-1') };
  assert.equal(M.empleadoEnNomina(ana), true);
  assert.equal(M.faltaSueldoNomina(ana), true);
  assert.equal(M.FALTA_CAPTURAR_SUELDO_NOMINA, 'Falta capturar sueldo');
});

test('sin sueldo capturado no se envía a validación; capturado, sí', () => {
  const { M, run } = cargar();
  const ana = emp('emp-int-1', { nombre: 'Ana', cuentaInternaId: 'int-1', salarioBase: 0, diasPorSemana: 6, horasPorDia: 8, datosPendientes: true, fechaInicio: '2026-11-02' });
  run(`NOMINA_EMPLEADOS_CACHE = ${JSON.stringify([ana])}`);
  const quien = { usuarioId: 'enc-1', usuarioNombre: 'Vale' };
  assert.deepEqual(copia(M.enviarNominaAValidacion('emp-int-1', '2026-11-23', quien)),
    { ok: false, error: 'Falta capturar sueldo de Ana: complétalo en Datos → Empleados antes de enviar su nómina a validación.' });
  const r = M.editarEmpleadoNomina('emp-int-1', { salarioBase: 1800, diasPorSemana: 6, horasPorDia: 8, nombre: 'Otro nombre', cargo: 'admin' });
  assert.equal(r.ok, true);
  assert.equal(r.empleado.datosPendientes, false);
  // El nombre y el cargo salen de su cuenta: editar no los cambia.
  assert.equal(r.empleado.nombre, 'Ana');
  assert.equal(r.empleado.cargo, 'staff');
  assert.equal(M.enviarNominaAValidacion('emp-int-1', '2026-11-23', quien).ok, true);
});

test('activos sin ligar a su cuenta: Nómina no está al día y no se envía a validación', () => {
  const { M, run } = cargar();
  const ana = emp('emp-int-1', { nombre: 'Ana', cuentaInternaId: 'int-1', diasPorSemana: 6, horasPorDia: 8, fechaInicio: '2026-11-02' });
  run(`NOMINA_EMPLEADOS_CACHE = ${JSON.stringify([ana, emp('e2', { nombre: 'Viejo' }), emp('e3', { nombre: 'Baja', estado: 'inactivo' })])}`);
  assert.deepEqual(copia(M.empleadosSinLigarACuentaNomina().map(e => e.id)), ['e2']);
  const texto = 'Nómina todavía no está al día con las cuentas (1 persona sin ligar a su cuenta). Pide a Administración que abra Nómina; mientras tanto no se puede enviar a validación.';
  assert.deepEqual(copia(M.enviarNominaAValidacion('emp-int-1', '2026-11-23', { usuarioId: 'enc', usuarioNombre: 'Vale' })), { ok: false, error: texto });
});

test('una cuenta sin acceso y sin empleado no crea nada', () => {
  const { M } = cargar();
  assert.deepEqual(copia(M.diferenciasNominaConCuentas([cuenta('u1', { nombre: 'Ana', cuentaId: 'int-1', activa: false })], [], ahora)), []);
});

test('cuenta borrada → inactivo y oculto; sin acceso → inactivo; regresa → activo con su historial', async () => {
  const { M, sincronizar } = cargar();
  const db = firestoreEnMemoria({
    e1: emp('e1', { nombre: 'Borrada', cuentaInternaId: 'int-1' }),
    e2: emp('e2', { nombre: 'Sin acceso', cuentaInternaId: 'int-2' }),
    e3: emp('e3', { nombre: 'Regresa', cuentaInternaId: 'int-3', estado: 'inactivo', fechaBaja: '2026-11-01', tipoSueldo: 'hora', tarifaHora: 50, numeroEmpleado: 'EMP003' })
  });
  const cuentas = [cuenta('u2', { nombre: 'Sin acceso', cuentaId: 'int-2', activa: false }), cuenta('u3', { nombre: 'Regresa', cuentaId: 'int-3' })];
  const cambios = M.diferenciasNominaConCuentas(cuentas, empleadosDe(db), ahora);
  assert.deepEqual(copia(cambios.map(c => [c.tipo, c.nombre])), [['baja', 'Sin acceso'], ['reactivar', 'Regresa'], ['baja', 'Borrada']]);
  assert.deepEqual(copia(cambios[0].campos), { estado: 'inactivo', fechaBaja: '2026-12-02' });
  assert.deepEqual(copia(cambios[1].campos), { estado: 'activo', fechaBaja: null });
  await sincronizar(db, cuentas);
  const despues = empleadosDe(db);
  assert.deepEqual(copia(M.empleadosEnNomina(despues).map(e => e.nombre)), ['Regresa']);
  // Nunca se borra: el que regresa conserva su número y su sueldo por hora.
  assert.equal(despues.length, 3);
  assert.deepEqual([db.datos.get('e3').estado, db.datos.get('e3').numeroEmpleado, db.datos.get('e3').tipoSueldo, db.datos.get('e3').tarifaHora], ['activo', 'EMP003', 'hora', 50]);
  assert.deepEqual([db.datos.get('e1').estado, db.datos.get('e1').salarioBase], ['inactivo', 1500]);
});

test('eliminar una cuenta en Configuración deja su empleado inactivo al momento', async () => {
  const { M, conectar } = cargar();
  const db = firestoreEnMemoria({ e1: emp('e1', { nombre: 'Lupe', cuentaInternaId: 'int-1' }), e2: emp('e2', { nombre: 'Ana', cuentaInternaId: 'int-2' }) });
  conectar(db);
  await M.seguirCuentaEnNomina(cuenta('u1', { nombre: 'Lupe', cuentaId: 'int-1' }), 'eliminar');
  assert.equal(db.datos.get('e1').estado, 'inactivo');
  assert.equal(db.datos.get('e2').estado, 'activo'); // las demás no se tocan
});

test('eliminar una cuenta encontrada por nombre: queda inactivo sin ligarle la cuenta borrada', async () => {
  const { M, conectar } = cargar();
  const db = firestoreEnMemoria({ e1: emp('e1', { nombre: 'Lupe Martínez' }) });
  conectar(db);
  await M.seguirCuentaEnNomina(cuenta('u1', { nombre: 'Lupe Martínez', cuentaId: 'int-1' }), 'eliminar');
  assert.equal(db.datos.get('e1').estado, 'inactivo');
  assert.equal('cuentaInternaId' in db.datos.get('e1'), false);
  const c = M.diferenciasNominaConCuentas([cuenta('u2', { nombre: 'Lupe', cuentaId: 'int-2', activa: false })], [emp('e2', { nombre: 'Lupe' })], ahora, { huerfanos: false });
  assert.deepEqual(copia(c), [{ tipo: 'baja', nombre: 'Lupe', id: 'e2', campos: { estado: 'inactivo', fechaBaja: '2026-12-02' } }]);
});

test('sinNomina → no aparece; liga por nombre sin duplicar', () => {
  const { M } = cargar();
  const c = M.diferenciasNominaConCuentas(
    [cuenta('u1', { nombre: 'José  Pérez', cuentaId: 'int-1' }), cuenta('u2', { nombre: 'Staff general', cuentaId: 'int-2', sinNomina: true })],
    [emp('e1', { nombre: 'José Pérez' }), emp('e2', { nombre: 'Staff general', cuentaInternaId: 'int-2' })], ahora);
  assert.deepEqual(copia(c.map(x => [x.tipo, x.id])), [['ligar', 'e1'], ['baja', 'e2']]);
  assert.equal(c[0].campos.cuentaInternaId, 'int-1');
});

test('dos cuentas con el mismo nombre no se quedan con el mismo empleado', () => {
  const { M } = cargar();
  const c = M.diferenciasNominaConCuentas(
    [cuenta('u1', { nombre: 'Ana López', cuentaId: 'int-1' }), cuenta('u2', { nombre: 'Ana López', cuentaId: 'int-2' })],
    [emp('e1', { nombre: 'Ana López' })], ahora);
  assert.deepEqual(copia(c.map(x => [x.tipo, x.id])), [['ligar', 'e1'], ['alta', 'emp-int-2']]);
});

test('cuenta con empleadoNominaId: liga ese empleado (no crea otro) y nadie más lo toma por nombre', () => {
  const { M } = cargar();
  const c = M.diferenciasNominaConCuentas(
    [cuenta('u1', { nombre: 'Ana López', cuentaId: 'int-1' }), cuenta('u2', { nombre: 'Ana López', cuentaId: 'int-2', empleadoNominaId: 'e1' })],
    [emp('e1', { nombre: 'Ana López' })], ahora);
  assert.deepEqual(copia(c.map(x => [x.tipo, x.id])), [['alta', 'emp-int-1'], ['ligar', 'e1']]);
  assert.equal(c[1].campos.cuentaInternaId, 'int-2');
  // Cuenta nueva sola (Configuración → Cuentas) con empleadoNominaId: liga, no duplica.
  const sola = M.diferenciasNominaConCuentas([cuenta('u3', { nombre: 'Eli', cuentaId: 'int-3', empleadoNominaId: 'e9' })], [emp('e9', { nombre: 'Elizabeth' })], ahora, { huerfanos: false });
  assert.deepEqual(copia(sola.map(x => [x.tipo, x.id])), [['ligar', 'e9']]);
});

test('nombre y cargo salen de la cuenta', () => {
  const { M } = cargar();
  const c = M.diferenciasNominaConCuentas([cuenta('u1', { nombre: 'Ana María López', cuentaId: 'int-1', rol: 'encargado' })], [emp('e1', { nombre: 'Ana López', cuentaInternaId: 'int-1' })], ahora);
  assert.deepEqual(copia(c), [{ tipo: 'datos', nombre: 'Ana María López', id: 'e1', campos: { nombre: 'Ana María López', cargo: 'encargado' } }]);
});

test('dos sincronizaciones a la vez (o seguidas) no duplican', async () => {
  const { M, sincronizar } = cargar();
  const db = firestoreEnMemoria();
  const cuentas = [cuenta('u1', { nombre: 'Ana', cuentaId: 'int-1' }), cuenta('u2', { nombre: 'Beto', cuentaId: 'int-2' })];
  // Dos pestañas calculan con la misma lista vacía y escriben a la vez.
  const [a, b] = await Promise.all([sincronizar(db, cuentas), sincronizar(db, cuentas)]);
  assert.equal(a.length + b.length, 2);
  assert.deepEqual([...db.datos.keys()].sort(), ['emp-int-1', 'emp-int-2']);
  // Una tercera ya no tiene nada que hacer.
  assert.deepEqual(copia(M.diferenciasNominaConCuentas(cuentas, empleadosDe(db), ahora)), []);
  assert.deepEqual(copia(await sincronizar(db, cuentas)), []);
});

test('nada que cambiar cuando ya coinciden', () => {
  const { M } = cargar();
  assert.deepEqual(copia(M.diferenciasNominaConCuentas([cuenta('u1', { nombre: 'Ana', cuentaId: 'int-1' })], [emp('e1', { nombre: 'Ana', cuentaInternaId: 'u1' })], ahora)), []);
  assert.equal(M.siguienteNumeroEmpleadoDeCuentas([], ['EMP002']), 'EMP003');
});

test('sin la lista completa de cuentas no se cambia nada (nunca deja inactivo a todos por un error)', () => {
  const { M, run } = cargar();
  run(`NOMINA_EMPLEADOS_CACHE = ${JSON.stringify([emp('e1', { nombre: 'Ana', cuentaInternaId: 'int-1' })])}`);
  run('var CUENTAS_INTERNAS_COMPLETAS = false; function obtenerCuentasInternas() { return []; }');
  assert.deepEqual(copia(M.cambiosNominaConCuentas()), []);
  run('CUENTAS_INTERNAS_COMPLETAS = true');
  assert.deepEqual(copia(M.cambiosNominaConCuentas()), []); // lista vacía: tampoco
});

test('aviso: quien ya no tiene cuenta y tiene semanas sin pagar', () => {
  const { M } = cargar();
  const empleados = [emp('e1', { nombre: 'Lupe', estado: 'inactivo', cuentaInternaId: 'int-1' }), emp('e2', { nombre: 'Ana', cuentaInternaId: 'int-2' })];
  const p = (empleadoId, periodoKey, extra = {}) => ({ empleadoId, periodoKey, conceptos: [], estadoNomina: 'pendiente', ...extra });
  const periodos = {
    a: p('e1', '2026-11-23'),
    b: p('e1', '2026-11-16', { estadoNomina: 'validado_admin' }),
    c: p('e1', '2026-11-09', { estadoNomina: 'pagado', estadoPago: { estado: 'pagada' } }),
    d: p('e2', '2026-11-23')
  };
  const lista = M.semanasSinPagarSinCuentaNomina(empleados, periodos);
  assert.deepEqual(copia(lista.map(x => [x.empleado.nombre, x.semanas])), [['Lupe', ['2026-11-16', '2026-11-23']]]);
  assert.equal(M.textoSemanasSinPagarNomina(lista[0]), 'Lupe ya no tiene cuenta y tiene 2 semanas sin pagar.');
  assert.equal(M.textoSemanasSinPagarNomina({ ...lista[0], semanas: ['2026-11-23'] }), 'Lupe ya no tiene cuenta y tiene 1 semana sin pagar.');
});
