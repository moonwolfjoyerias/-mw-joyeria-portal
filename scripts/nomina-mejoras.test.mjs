// Pruebas de js/nomina-modelo.js (sueldo por hora, desfase, prima dominical)
// — mismos casos que src/nomina/modelo.test.ts de BRILLO. Correr con:
//   node --test scripts/
//
// nomina-modelo.js es un script del navegador (sin export): se carga en un
// contexto aparte con las cachés de nomina-firestore-sync.js simuladas en
// memoria (no toca Firebase ni localStorage).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function cargarModelo() {
  const ctx = vm.createContext({ console, Date, Math, Number, JSON, Promise, Intl });
  vm.runInContext(`
    let NOMINA_EMPLEADOS_CACHE = [];
    let NOMINA_CONCEPTOS_CACHE = [];
    let NOMINA_PERIODOS_CACHE = {};
    let NOMINA_HISTORIAL_AJUSTES_CACHE = [];
    let NOMINA_HISTORIAL_ESTADOS_CACHE = [];
    let escrituras = { empleados: 0, conceptos: 0 };
    function guardarNominaEmpleadosRepo(v) { NOMINA_EMPLEADOS_CACHE = v; escrituras.empleados++; }
    function guardarNominaConceptosRepo(v) { NOMINA_CONCEPTOS_CACHE = v; escrituras.conceptos++; }
    function guardarNominaPeriodosRepo(v) { NOMINA_PERIODOS_CACHE = v; }
    function cargarNominaRepo() { return Promise.resolve(); }
  `, ctx);
  vm.runInContext(readFileSync(new URL('../js/nomina-modelo.js', import.meta.url), 'utf8'), ctx, { filename: 'nomina-modelo.js' });
  return {
    M: new Proxy({}, { get: (_, k) => vm.runInContext(String(k), ctx) }),
    run: codigo => vm.runInContext(codigo, ctx)
  };
}

// Mismo empleado que las pruebas de BRILLO: entra viernes 23/10/2026.
const ana = { id: 'emp-1', numeroEmpleado: 'S01', nombre: 'Ana', cargo: 'staff', fechaInicio: '2026-10-23', salarioBase: 1440, diasPorSemana: 6, horasPorDia: 8, desfaseInicioEstado: null };
const beto = { id: 'emp-2', numeroEmpleado: 'S02', nombre: 'Beto', cargo: 'staff', fechaInicio: '2026-10-23', tipoSueldo: 'hora', tarifaHora: 50, salarioBase: 2400, diasPorSemana: 6, horasPorDia: 8, desfaseInicioEstado: null };
const copia = o => JSON.parse(JSON.stringify(o));

test('sin tipoSueldo es por semana y calcula igual que antes', () => {
  const { M, run } = cargarModelo();
  run(`NOMINA_EMPLEADOS_CACHE = ${JSON.stringify([ana])}`);
  assert.equal(M.calcularSalarioDiarioEmpleado(ana), 240);
  assert.equal(M.calcularTarifaHoraNormalEmpleado(ana), 30);
  assert.equal(M.calcularTarifaHoraExtraEmpleado(ana), 60);
  const p = M.obtenerPeriodoNomina('emp-1', '2026-10-26');
  assert.equal(p.conceptos.length, 1);
  assert.deepEqual({ ...p.conceptos[0], filaId: 'x' }, { filaId: 'x', conceptoId: 'sueldo_base', nombre: 'Sueldo base', tipo: 'percepcion', cantidad: 1, importe: 1440, total: 1440 });
  assert.equal(p.totalAPagar, 1440);
  assert.deepEqual(copia(M.textoSueldoNomina(ana)), { etiqueta: 'Salario base semanal', valor: 1440, unidad: '/semana', semanaEstimada: null });
});

test('por hora: normal = tarifa, extra = doble, diario = tarifa × horas', () => {
  const { M } = cargarModelo();
  assert.equal(M.calcularTarifaHoraNormalEmpleado(beto), 50);
  assert.equal(M.calcularTarifaHoraExtraEmpleado(beto), 100);
  assert.equal(M.calcularSalarioDiarioEmpleado(beto), 400);
  assert.deepEqual(copia(M.textoSueldoNomina(beto)), { etiqueta: 'Pago por hora', valor: 50, unidad: '/hora', semanaEstimada: 2400 });
});

test('por hora: la semana nueva trae las horas de la semana; la cantidad cambia y el importe no', () => {
  const { M, run } = cargarModelo();
  run(`NOMINA_EMPLEADOS_CACHE = ${JSON.stringify([beto])}`);
  const p = M.obtenerPeriodoNomina('emp-2', '2026-10-26');
  const f = p.conceptos[0];
  assert.equal(f.conceptoId, 'sueldo_base');
  assert.equal(f.nombre, 'Sueldo base (por hora)');
  assert.equal(f.cantidad, 48);
  assert.equal(f.importe, 50);
  assert.equal(f.total, 2400);
  assert.equal(f.porHora, true);
  assert.equal(p.totalAPagar, 2400);
  assert.equal(M.esFilaSueldoPorHoraNomina(f), true);
  // Cambio de horas (como lo hace la celda editable).
  f.cantidad = 40;
  f.total = M.calcularTotalFilaNomina(f);
  assert.equal(f.total, 2000);
  // Sin la marca porHora (p. ej. guardada por otra versión) se reconoce por el nombre.
  assert.equal(M.esFilaSueldoPorHoraNomina({ conceptoId: 'sueldo_base', nombre: 'Sueldo base (por hora)' }), true);
  assert.equal(M.esFilaSueldoPorHoraNomina({ conceptoId: 'sueldo_base', nombre: 'Sueldo base' }), false);
});

test('por hora: salarioBase = tarifa × días × horas; el cambio de tipo se describe y no toca semanas guardadas', () => {
  const { M, run } = cargarModelo();
  // Caro llegó desde su cuenta (sueldo por capturar); se le captura por hora.
  const caro = { id: 'emp-int-3', numeroEmpleado: 'S03', nombre: 'Caro', cargo: 'staff', fechaInicio: '2026-10-26', salarioBase: 0, diasPorSemana: 6, horasPorDia: 8, cuentaInternaId: 'int-3', estado: 'activo', datosPendientes: true };
  run(`NOMINA_EMPLEADOS_CACHE = ${JSON.stringify([ana, beto, caro])}`);
  const r = M.editarEmpleadoNomina('emp-int-3', { tipoSueldo: 'hora', tarifaHora: 62.5, diasPorSemana: 5, horasPorDia: 8 });
  assert.equal(r.ok, true);
  assert.equal(r.empleado.tipoSueldo, 'hora');
  assert.equal(r.empleado.tarifaHora, 62.5);
  assert.equal(r.empleado.salarioBase, 2500);
  assert.equal(r.empleado.pagoHoraExtra, 125);
  assert.equal(r.empleado.datosPendientes, false);

  // Semana ya guardada de Beto con sueldo semanal: no se recalcula.
  run(`NOMINA_PERIODOS_CACHE['emp-2__2026-10-19'] = { empleadoId: 'emp-2', periodoKey: '2026-10-19', guardado: true, conceptos: [{ filaId: 'f1', conceptoId: 'sueldo_base', nombre: 'Sueldo base', tipo: 'percepcion', cantidad: 1, importe: 1440, total: 1440 }], totalAPagar: 1440 }`);
  const e = M.editarEmpleadoNomina('emp-2', { tipoSueldo: 'semana', salarioBase: 2600, diasPorSemana: 6, horasPorDia: 8 });
  assert.equal(e.ok, true);
  assert.equal(e.empleado.tipoSueldo, 'semana');
  assert.equal(e.empleado.salarioBase, 2600);
  assert.equal('tarifaHora' in e.empleado, false);
  assert.match(e.cambioTipoSueldo, /Por hora \(\$50\.00\/hora\) → Por semana \(\$2,600\.00\/semana\)/);
  assert.ok(e.cambioTipoSueldo.includes('El cambio aplica desde la próxima semana que se capture.'));
  assert.equal(M.obtenerPeriodoNomina('emp-2', '2026-10-19').totalAPagar, 1440);
  assert.equal(M.obtenerPeriodoNomina('emp-2', '2026-10-26').totalAPagar, 2600);
  // Sin cambio de tipo no hay texto.
  assert.equal(M.editarEmpleadoNomina('emp-1', { salarioBase: 1500 }).cambioTipoSueldo, null);
});

test('semana guardada por hora y luego cambia a sueldo semanal: el desfase deja la fila como sueldo semanal', () => {
  const { M, run } = cargarModelo();
  run(`NOMINA_EMPLEADOS_CACHE = ${JSON.stringify([{ ...beto, id: 'emp-1' }])}`);
  M.obtenerPeriodoNomina('emp-1', '2026-10-19'); // fila por hora en memoria
  run(`NOMINA_PERIODOS_CACHE['emp-1__2026-10-19'] = obtenerPeriodoNomina('emp-1', '2026-10-19')`);
  run(`NOMINA_EMPLEADOS_CACHE = ${JSON.stringify([ana])}`);
  const r = M.aplicarDesfaseInicioNomina('emp-1', 'pagar_parcial');
  assert.equal(r.ok, true);
  const fila = M.obtenerPeriodosNomina()['emp-1__2026-10-19'].conceptos.find(c => c.conceptoId === 'sueldo_base');
  assert.deepEqual(copia(fila), { ...copia(fila), nombre: 'Sueldo base', cantidad: 1, importe: 1200, total: 1200 });
  assert.equal('porHora' in fila, false);
  assert.equal(M.esFilaSueldoPorHoraNomina(fila), false);
});

test('sin días u horas no se guarda (no se suponen 6 y 8), en los dos tipos', () => {
  const { M, run } = cargarModelo();
  run(`NOMINA_EMPLEADOS_CACHE = ${JSON.stringify([ana])}`);
  const falta = 'Captura días por semana y horas por turno.';
  assert.deepEqual(copia(M.validarSueldoNomina({ salarioBase: 1000, diasPorSemana: 0, horasPorDia: 8 })), falta);
  assert.deepEqual(copia(M.validarSueldoNomina({ salarioBase: 1000, diasPorSemana: 6, horasPorDia: '' })), falta);
  assert.deepEqual(copia(M.validarSueldoNomina({ tipoSueldo: 'hora', tarifaHora: 50, diasPorSemana: 6 })), falta);
  assert.deepEqual(copia(M.validarSueldoNomina({ tipoSueldo: 'hora', tarifaHora: 0, diasPorSemana: 6, horasPorDia: 8 })), 'Captura el pago por hora.');
  assert.deepEqual(copia(M.editarEmpleadoNomina('emp-1', { diasPorSemana: 0 })), { ok: false, error: falta });
  assert.deepEqual(copia(M.editarEmpleadoNomina('emp-1', { tipoSueldo: 'hora', tarifaHora: 50, horasPorDia: 0 })), { ok: false, error: falta });
  assert.equal(M.obtenerEmpleadoNominaPorId('emp-1').diasPorSemana, 6); // no se cambió nada
});

test('el desfase de inicio no aplica a quien cobra por hora', () => {
  const { M } = cargarModelo();
  assert.equal(M.calcularDiasDesfaseInicio(beto.fechaInicio), 5);
  assert.equal(M.puedeAplicarDesfaseInicioNomina(beto), false);
  assert.equal(M.razonSinDesfaseInicioNomina(beto), 'No disponible: se paga por hora.');
  assert.equal(M.puedeAplicarDesfaseInicioNomina(ana), true);
});

test('ventana "Desfase de horas": abre en Normal y dice "no disponible" cuando De inicio no aplica', () => {
  const { M } = cargarModelo();
  assert.equal(M.tipoInicialDesfaseNomina(ana), 'inicio');
  assert.equal(M.opcionDesfaseInicioNomina(ana), 'De inicio (primera semana incompleta)');
  assert.equal(M.razonSinDesfaseInicioNomina(ana), null);
  const aplicado = { ...ana, desfaseInicioEstado: { modo: 'pagar_parcial', dias: 5, periodoAplicado: '2026-10-19', periodoQuePaga: '2026-10-19', pagado: false } };
  const pagado = { ...ana, desfaseInicioEstado: { ...aplicado.desfaseInicioEstado, pagado: true } };
  const sinDias = { ...ana, fechaInicio: '2026-10-28' };
  for (const e of [aplicado, pagado, sinDias, beto]) {
    assert.equal(M.tipoInicialDesfaseNomina(e), 'normal');
    assert.equal(M.opcionDesfaseInicioNomina(e), 'De inicio (primera semana incompleta) — no disponible');
  }
  assert.match(M.razonSinDesfaseInicioNomina(aplicado), /pendiente de pago/);
  assert.match(M.razonSinDesfaseInicioNomina(pagado), /Ya se pagó/);
  assert.match(M.razonSinDesfaseInicioNomina(sinDias), /miércoles/);
});

test('prima dominical por semana: 1 y 2 domingos al 25 % del salario diario', () => {
  const { M } = cargarModelo();
  assert.equal(M.PRIMA_DOMINICAL, 0.25);
  const uno = M.construirFilaPrimaDominicalNomina([], ana, 1, 'f2');
  assert.deepEqual(copia(uno), { ok: true, fila: { filaId: 'f2', conceptoId: 'prima_dominical', nombre: 'Prima dominical', tipo: 'percepcion', cantidad: 1, importe: 60, total: 60 } });
  const dos = M.construirFilaPrimaDominicalNomina([], ana, 2, 'f2');
  assert.equal(dos.fila.total, 120);
  assert.equal(M.calcularTotalesPeriodo([{ tipo: 'percepcion', total: 1440 }, dos.fila]).totalAPagar, 1560);
});

test('prima dominical por hora: 25 % de tarifa × horas por turno, redondeado a centavos', () => {
  const { M } = cargarModelo();
  const fer = { nombre: 'Fer', tipoSueldo: 'hora', tarifaHora: 45.5, diasPorSemana: 6, horasPorDia: 7 };
  assert.deepEqual(copia(M.resumenPrimaDominicalNomina(fer, 1)), { domingos: 1, diario: 318.5, importe: 79.625, total: 79.63 });
  assert.equal(M.construirFilaPrimaDominicalNomina([], fer, 1).fila.total, 79.63);
  const dos = M.construirFilaPrimaDominicalNomina([], fer, 2).fila;
  assert.equal(dos.total, 159.25);
  dos.cantidad = 3;
  assert.equal(M.calcularTotalFilaNomina(dos), 238.88);
});

test('prima dominical: no se agrega dos veces ni con domingos inválidos', () => {
  const { M } = cargarModelo();
  const { fila } = M.construirFilaPrimaDominicalNomina([], ana, 1);
  assert.deepEqual(copia(M.construirFilaPrimaDominicalNomina([fila], ana, 1)), { ok: false, error: 'Ya tiene prima dominical; cambia la cantidad en esa fila.' });
  assert.equal(M.construirFilaPrimaDominicalNomina([], ana, 0).ok, false);
  assert.equal(M.construirFilaPrimaDominicalNomina([], ana, 1.5).ok, false);
});

test('el concepto de prima dominical se agrega al catálogo una sola vez, sin tocar los demás', () => {
  const { M, run } = cargarModelo();
  const otros = [{ id: 'sueldo_base', nombre: 'Sueldo base', tipo: 'percepcion', activo: true, fijo: true }, { id: 'bono', nombre: 'Bono', tipo: 'percepcion', activo: false }];
  run(`NOMINA_CONCEPTOS_CACHE = ${JSON.stringify(otros)}`);
  assert.equal(M.asegurarConceptosFijosNomina(), true);
  assert.equal(M.asegurarConceptosFijosNomina(), false);
  const catalogo = copia(M.obtenerConceptosNomina());
  assert.deepEqual(catalogo.slice(0, 2), otros);
  assert.deepEqual(catalogo.filter(c => c.id === 'prima_dominical'), [{ id: 'prima_dominical', nombre: 'Prima dominical', tipo: 'percepcion', activo: true, fijo: true }]);
  assert.equal(run('escrituras.conceptos'), 1);
  // La semilla de un proyecto nuevo ya la trae.
  assert.equal(M.construirConceptosNominaEjemplo().filter(c => c.id === 'prima_dominical').length, 1);
});
