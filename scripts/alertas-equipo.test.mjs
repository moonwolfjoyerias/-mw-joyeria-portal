// Pruebas de js/alertas-inactividad-modelo.js (alertas de equipo por línea)
//   node --test scripts/
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M = require('../js/alertas-inactividad-modelo.js');

// ---- Mundo de prueba (sustituye a personas/compras/config/notificaciones) ----
const AHORA = new Date('2026-12-08T18:00:00Z');
const diasAtras = d => new Date(AHORA.getTime() - d * 864e5).toISOString();
let personas, compras, avisos, eventosActivos, guardados;

function persona(id, liderId, extra = {}) {
  return { id, nombre: id, apellidos: '', tipo: 'emprendedora', estado: 'activa', liderId, fechaAlta: diasAtras(400), ...extra };
}
function lider(id, liderId, extra = {}) { return persona(id, liderId, { tipo: 'lider', ...extra }); }

globalThis.obtenerPersonas = () => personas;
globalThis.guardarPersonas = () => { guardados += 1; };
globalThis.obtenerPersonaPorId = id => personas.find(p => String(p.id) === String(id)) || null;
globalThis.nombreCompletoPersona = p => `${p.nombre} ${p.apellidos}`.trim();
globalThis.calcularDescendenciaPersona = raiz => {
  const conNivel = [];
  (function r(id, n) { personas.filter(p => p.liderId === id).forEach(h => { conNivel.push({ persona: h, nivel: n }); r(h.id, n + 1); }); })(raiz, 1);
  return { conNivel };
};
globalThis.obtenerComprasLiquidadasPersonaDesde = (id, desdeISO) => ({
  total: compras.filter(c => c.id === id && c.fecha >= desdeISO).reduce((s, c) => s + c.monto, 0)
});
globalThis.obtenerValorVigente = (cat, clave) => (cat === 'inactividad' && clave === 'monto_minimo' ? 500 : undefined);
globalThis.agregarNotificacion = n => avisos.push(n);
globalThis.estaEventoNotifActivo = clave => eventosActivos[clave] !== false;

function compra(id, dias, monto) { compras.push({ id, fecha: diasAtras(dias).slice(0, 10), monto }); }

// Árbol: raiz → L1 → L2 → L3 → L4 → L5 → ana (ana es línea 1 de L5, línea 6 de raiz)
function arbolLargo() {
  personas = [lider('raiz', null), lider('L1', 'raiz'), lider('L2', 'L1'), lider('L3', 'L2'), lider('L4', 'L3'), lider('L5', 'L4'), persona('ana', 'L5')];
}

beforeEach(() => { personas = []; compras = []; avisos = []; eventosActivos = {}; guardados = 0; });

// ---- Preferencias ----
test('sin preferencias: líneas 1 a 4 y 60 días', () => {
  assert.deepEqual(M.normalizarPreferenciasAlertasEquipo(undefined), { lineas: [1, 2, 3, 4], dias: 60 });
  assert.deepEqual(M.obtenerPreferenciasAlertasEquipo({ id: 'x' }), { lineas: [1, 2, 3, 4], dias: 60 });
});

test('dias solo 15/30/60/90; otro valor vuelve a 60; líneas se limpian', () => {
  for (const d of [15, 30, 60, 90]) assert.equal(M.normalizarPreferenciasAlertasEquipo({ lineas: [1], dias: d }).dias, d);
  assert.equal(M.normalizarPreferenciasAlertasEquipo({ lineas: [1], dias: 45 }).dias, 60);
  assert.deepEqual(M.normalizarPreferenciasAlertasEquipo({ lineas: [3, '1', 3, 0, -2, 1.5], dias: 30 }).lineas, [1, 3]);
  assert.deepEqual(M.normalizarPreferenciasAlertasEquipo({ lineas: [], dias: 30 }).lineas, []);
});

test('guardar preferencias escribe en el registro de la propia líder y rechaza días no permitidos', () => {
  personas = [lider('yo', null)];
  assert.equal(M.guardarPreferenciasAlertasEquipo('yo', { lineas: [2], dias: 45 }).ok, false);
  assert.equal(guardados, 0);
  const r = M.guardarPreferenciasAlertasEquipo('yo', { lineas: [2, 1], dias: 15 });
  assert.equal(r.ok, true);
  assert.deepEqual(personas[0].alertasEquipo, { lineas: [1, 2], dias: 15 });
  assert.equal(guardados, 1);
});

// ---- Lista de la líder ----
test('lista por líneas: solo las elegidas, conteo de personas y orden por antigüedad', () => {
  personas = [
    lider('yo', null, { alertasEquipo: { lineas: [1, 3], dias: 30 } }),
    persona('a', 'yo'), persona('b', 'yo'), lider('c', 'yo'),
    persona('d', 'c'),            // línea 2 — no elegida
    persona('e', 'd'),            // línea 3
    persona('baja', 'yo', { estado: 'baja' })
  ];
  compra('a', 50, 600);          // compró hace 50 días → sin mínimo en 30 días, desde ~50
  compra('b', 10, 600);          // al día
  // e nunca compró → desde fecha de alta (más antigua)
  const { lineas, preferencias } = M.calcularAlertasEquipoLider('yo', { ahora: AHORA });
  assert.equal(preferencias.dias, 30);
  assert.deepEqual(lineas.map(l => [l.linea, l.personas, l.elegida]), [[1, 3, true], [2, 1, false], [3, 1, true]]);
  const l1 = lineas[0];
  // 'c' es líder: no se juzga. 'baja' no cuenta.
  assert.deepEqual(l1.alertas.map(x => x.persona.id), ['a']);
  assert.equal(l1.alertas[0].desde, diasAtras(49).slice(0, 10));
  assert.deepEqual(lineas[1].alertas, []);
  assert.deepEqual(lineas[2].alertas.map(x => x.persona.id), ['e']);
});

test('la ventana de 15/30/60/90 días decide quién sale', () => {
  personas = [lider('yo', null), persona('a', 'yo')];
  compra('a', 40, 500);
  const sale = dias => { personas[0].alertasEquipo = { lineas: [1], dias }; return M.calcularAlertasEquipoLider('yo', { ahora: AHORA }).lineas[0].alertas.length === 1; };
  assert.equal(sale(15), true);
  assert.equal(sale(30), true);
  assert.equal(sale(60), false);
  assert.equal(sale(90), false);
});

test('ordena de la que lleva más tiempo a la que menos', () => {
  personas = [lider('yo', null, { alertasEquipo: { lineas: [1], dias: 15 } }), persona('reciente', 'yo'), persona('vieja', 'yo'), persona('media', 'yo')];
  compra('reciente', 20, 500); compra('vieja', 80, 500); compra('media', 40, 500);
  const ids = M.calcularAlertasEquipoLider('yo', { ahora: AHORA }).lineas[0].alertas.map(x => x.persona.id);
  assert.deepEqual(ids, ['vieja', 'media', 'reciente']);
});

test('inscrita hace menos de esos días no cuenta', () => {
  personas = [lider('yo', null, { alertasEquipo: { lineas: [1], dias: 60 } }), persona('nueva', 'yo', { fechaAlta: diasAtras(20) }), persona('vieja', 'yo')];
  const alertas = M.calcularAlertasEquipoLider('yo', { ahora: AHORA }).lineas[0].alertas;
  assert.deepEqual(alertas.map(x => x.persona.id), ['vieja']);
  personas[0].alertasEquipo.dias = 15;
  assert.deepEqual(M.calcularAlertasEquipoLider('yo', { ahora: AHORA }).lineas[0].alertas.map(x => x.persona.id), ['vieja', 'nueva']);
});

test('alertas apagadas: ninguna línea elegida, ninguna alerta', () => {
  personas = [lider('yo', null, { alertasEquipo: { lineas: [], dias: 60 } }), persona('a', 'yo')];
  const r = M.calcularAlertasEquipoLider('yo', { ahora: AHORA });
  assert.deepEqual(r.preferencias.lineas, []);
  assert.equal(r.lineas[0].alertas.length, 0);
});

// ---- Campanita ----
test('avisa a toda la cadena hasta la raíz si la línea está elegida y ya pasaron sus días', () => {
  arbolLargo();
  personas.find(p => p.id === 'raiz').alertasEquipo = { lineas: [6], dias: 90 };
  personas.find(p => p.id === 'L1').alertasEquipo = { lineas: [1, 2, 3, 4], dias: 60 }; // ana es su línea 5
  personas.find(p => p.id === 'L2').alertasEquipo = { lineas: [4], dias: 15 };
  compra('ana', 70, 500); // tiene compra en 90 días pero no en 60
  M.procesarAlertasInactividadTodas({ ahora: AHORA });
  // raiz: 90 días → sí compró → no; L1: línea 5 no elegida → no; L2 (línea 4, 15 días) → sí;
  // L3, L4, L5: por defecto (1-4, 60 días) → sí.
  assert.deepEqual(avisos.map(a => a.paraId).sort(), ['L2', 'L3', 'L4', 'L5']);
  const aviso = avisos.find(a => a.paraId === 'L2');
  assert.equal(aviso.texto, 'ana (tu línea 4) lleva 15 días sin llegar a la compra mínima ($500 MXN). Contáctala para ver cómo está.');
  assert.equal(avisos.find(a => a.paraId === 'L5').texto.includes('(tu línea 1) lleva 60 días'), true);
  assert.deepEqual(Object.keys(personas.find(p => p.id === 'ana').alertaInactividad.avisadas).sort(), ['L2', 'L3', 'L4', 'L5']);
  assert.equal(guardados, 1);
});

test('no repite avisos en la siguiente vuelta; sí avisa a una líder que se suma después', () => {
  arbolLargo();
  M.procesarAlertasInactividadTodas({ ahora: AHORA });
  const primera = avisos.length;
  assert.equal(primera, 4); // L2..L5 por defecto (líneas 1-4)
  M.procesarAlertasInactividadTodas({ ahora: AHORA });
  assert.equal(avisos.length, primera);
  assert.equal(guardados, 1);
  personas.find(p => p.id === 'L1').alertasEquipo = { lineas: [5], dias: 30 };
  M.procesarAlertasInactividadTodas({ ahora: AHORA });
  assert.deepEqual(avisos.slice(primera).map(a => a.paraId), ['L1']);
});

test('interruptor de Admin apagado: no manda avisos', () => {
  arbolLargo();
  eventosActivos.emprendedora_sin_actividad_detectada = false;
  M.procesarAlertasInactividadTodas({ ahora: AHORA });
  assert.equal(avisos.length, 0);
});

test('baja e inscrita reciente no generan avisos', () => {
  personas = [lider('yo', null), persona('baja', 'yo', { estado: 'baja' }), persona('nueva', 'yo', { fechaAlta: diasAtras(10) })];
  M.procesarAlertasInactividadTodas({ ahora: AHORA });
  assert.equal(avisos.length, 0);
});

test('marca vieja { desde } se convierte sola sin repetir avisos a las 4 de siempre', () => {
  arbolLargo();
  const ana = personas.find(p => p.id === 'ana');
  ana.alertaInactividad = { desde: diasAtras(30) };
  personas.find(p => p.id === 'L1').alertasEquipo = { lineas: [5], dias: 60 };
  M.procesarAlertasInactividadTodas({ ahora: AHORA });
  assert.deepEqual(Object.keys(ana.alertaInactividad.avisadas).sort(), ['L1', 'L2', 'L3', 'L4', 'L5']);
  assert.equal(ana.alertaInactividad.desde, diasAtras(30));
  // Solo L1 (la 5ª hacia arriba, nunca avisada con la regla vieja) recibe aviso.
  assert.deepEqual(avisos.map(a => a.paraId), ['L1']);
  assert.equal(guardados, 1);
});

test('conversión de la marca vieja aunque nadie más califique: guarda sin avisar', () => {
  personas = [lider('yo', null), persona('a', 'yo', { alertaInactividad: { desde: diasAtras(30) } })];
  M.procesarAlertasInactividadTodas({ ahora: AHORA });
  assert.deepEqual(personas[1].alertaInactividad, { desde: diasAtras(30), avisadas: { yo: diasAtras(30) } });
  assert.equal(avisos.length, 0);
  assert.equal(guardados, 1);
});

test('"volvió a tener actividad" solo a quien ya se había avisado', () => {
  arbolLargo();
  personas.find(p => p.id === 'L2').alertasEquipo = { lineas: [], dias: 60 }; // L2 nunca recibe aviso
  M.procesarAlertasInactividadTodas({ ahora: AHORA });
  assert.deepEqual(avisos.map(a => a.paraId).sort(), ['L3', 'L4', 'L5']);
  avisos = [];
  compra('ana', 0, 500);
  M.procesarAlertasInactividadTodas({ ahora: AHORA });
  assert.deepEqual(avisos.map(a => a.paraId).sort(), ['L3', 'L4', 'L5']);
  assert.ok(avisos.every(a => a.texto.includes('volvió a tener actividad')));
  assert.equal(avisos.find(a => a.paraId === 'L5').texto, 'ana (tu línea 1) volvió a tener actividad — ya no necesita seguimiento por inactividad.');
  assert.equal('alertaInactividad' in personas.find(p => p.id === 'ana'), false);
});

test('comprar poco (debajo del mínimo) no cuenta como volver a tener actividad', () => {
  arbolLargo();
  M.procesarAlertasInactividadTodas({ ahora: AHORA });
  avisos = [];
  compra('ana', 0, 200);
  M.procesarAlertasInactividadTodas({ ahora: AHORA });
  assert.equal(avisos.length, 0);
  assert.ok(personas.find(p => p.id === 'ana').alertaInactividad);
});

test('compra desde la marca no recupera si una líder aún califica en su ventana', () => {
  personas = [
    lider('yo', null, { alertasEquipo: { lineas: [1], dias: 15 } }),
    persona('ana', 'yo', { alertaInactividad: { desde: diasAtras(40), avisadas: { yo: diasAtras(40) } } })
  ];
  compra('ana', 30, 500);
  assert.equal(M.evaluarAlertaInactividadPersona(personas[1], { ahora: AHORA }), false);
  assert.deepEqual(personas[1].alertaInactividad, { desde: diasAtras(40), avisadas: { yo: diasAtras(40) } });
  assert.equal(avisos.length, 0);
});

test('persona de baja con marca vieja borra la marca sin avisos', () => {
  personas = [lider('yo', null), persona('baja', 'yo', { estado: 'baja', alertaInactividad: { desde: diasAtras(40) } })];
  assert.equal(M.evaluarAlertaInactividadPersona(personas[1], { ahora: AHORA }), true);
  assert.equal('alertaInactividad' in personas[1], false);
  assert.equal(avisos.length, 0);
});

test('soloMostrar no modifica ni avisa', () => {
  arbolLargo();
  personas.find(p => p.id === 'ana').alertaInactividad = { desde: diasAtras(30) };
  M.procesarAlertasInactividadTodas({ soloMostrar: true, ahora: AHORA });
  assert.deepEqual(personas.find(p => p.id === 'ana').alertaInactividad, { desde: diasAtras(30) });
  assert.equal(avisos.length, 0);
  assert.equal(guardados, 0);
});
