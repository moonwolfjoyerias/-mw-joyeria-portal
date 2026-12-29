// "Mis certificados de garantía" (js/mis-certificados.js). Datos claude_prueba.
//   node --test scripts/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../js/mis-certificados.js', import.meta.url), 'utf8'), ctx);
const M = vm.runInContext('({ vistaCertificado, certificadosParaMostrar, estadoCertificado, htmlCertificado })', ctx);
const p = (nombre, valor, extra = {}) => ({ nombre, valor, ...extra });
const uno = { folio: '9001', valorOriginal: 189, estado: 'abierta', cliente: { personaId: 'claude_prueba', nombre: 'claude_prueba' },
  cambios: [{ numero: 1, fecha: '2026-12-29T18:10:00.000Z', folioVenta: '26-200-000999', regresada: p('Huggie claude_prueba', 189, { variante: 'Única', codigo: 'HUG-PRUEBA' }), nueva: p('Cadena claude_prueba', 189), diferencia: 0, por: 'Staff claude_prueba' }] };

test('1 cambio: le queda 1, sin nombre del personal', () => {
  const v = M.vistaCertificado(uno);
  assert.equal(v.titulo, 'Certificado 9001');
  assert.equal(v.estado, 'Te queda 1 cambio');
  assert.equal(v.terminado, false);
  assert.equal(v.cambios[0].regreso[0].detalle, 'Única · HUG-PRUEBA');
  assert.equal('atendio' in v.cambios[0], false);
  assert.ok(!M.htmlCertificado(v).includes('Staff claude_prueba'));
});

test('muestra precio público y precio emprendedora', () => {
  const g = { ...uno, cambios: [{ ...uno.cambios[0], regresada: p('Huggie', 113.4, { precioEtiqueta: 189 }) }] };
  const v = M.vistaCertificado(g);
  assert.equal(v.cambios[0].regreso[0].publico, 189);
  assert.equal(v.cambios[0].regreso[0].valor, 113.4);
  const html = M.htmlCertificado(v);
  assert.ok(html.includes('Precio público $189.00'));
  assert.ok(html.includes('Precio emprendedora $113.40'));
  // Sin precio de etiqueta guardado: solo el de emprendedora.
  assert.equal(M.vistaCertificado(uno).cambios[0].sellevo[0].publico, null);
});

test('2 cambios fuera de orden y varias piezas', () => {
  const g = { ...uno, estado: 'terminada', cambios: [
    { numero: 2, fecha: '2026-12-30T10:00:00Z', folioVenta: 'B', regresada: p('X', 1), nueva: p('Y', 1), nuevas: [p('Y', 100), p('Z', 50.5)], diferencia: 61.5 },
    uno.cambios[0]] };
  const v = M.vistaCertificado(g);
  assert.equal(v.estado, 'Ya usaste tus 2 cambios');
  assert.deepEqual(Array.from(v.cambios, c => c.titulo), ['1er cambio', '2o cambio']);
  assert.equal(v.cambios[1].sellevo.length, 2);
  assert.equal(v.ultimoCambio, '2026-12-30T10:00:00Z');
});

test('lista: el más reciente primero; escapa texto', () => {
  const otro = { ...uno, folio: '9002', cambios: [{ ...uno.cambios[0], fecha: '2026-12-31T10:00:00Z', regresada: p('<b>x</b>', 1) }] };
  const l = M.certificadosParaMostrar([uno, otro]);
  assert.deepEqual(Array.from(l, v => v.folio), ['9002', '9001']);
  assert.ok(!M.htmlCertificado(l[0]).includes('<b>x</b>'));
});
