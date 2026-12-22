// Foto del deseo y "¿Es alguna de estas?" (js/deseos-fotos.js).
//   node --test scripts/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const NOMBRES = 'idFotoDeseo, bytesDataUrl, fotoDeseoValida, medidasFotoDeseo, palabrasDeseo, coincidenciasCatalogoDeseo';
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../js/deseos-fotos.js', import.meta.url), 'utf8'), ctx);
const M = vm.runInContext(`({ ${NOMBRES} })`, ctx);

test('id de la foto: deseo__pieza', () => {
  assert.equal(M.idFotoDeseo('ld-1', 'pz-2'), 'ld-1__pz-2');
});

test('solo JPEG de menos de 40 KB', () => {
  const jpeg = n => 'data:image/jpeg;base64,' + Buffer.alloc(n, 7).toString('base64');
  assert.equal(M.bytesDataUrl(jpeg(1000)), 1000);
  assert.equal(M.fotoDeseoValida(jpeg(39000)), true);
  assert.equal(M.fotoDeseoValida(jpeg(40000)), false);
  assert.equal(M.fotoDeseoValida('data:image/png;base64,' + Buffer.alloc(10).toString('base64')), false);
  assert.equal(M.fotoDeseoValida(null), false);
});

test('reduce a 400 px de lado mayor sin agrandar', () => {
  assert.deepEqual({ ...M.medidasFotoDeseo(4000, 3000) }, { ancho: 400, alto: 300 });
  assert.deepEqual({ ...M.medidasFotoDeseo(1080, 1920) }, { ancho: 225, alto: 400 });
  assert.deepEqual({ ...M.medidasFotoDeseo(300, 200) }, { ancho: 300, alto: 200 });
});

test('palabras: sin acentos, sin palabras vacías, singular y plural iguales', () => {
  assert.deepEqual([...M.palabrasDeseo('Unos ARETES de corazón')], ['arete', 'corazon']);
  assert.deepEqual([...M.palabrasDeseo('collares corazones dijes')], ['collar', 'corazon', 'dije']);
});

const CATALOGO = [
  { id: 'p1', nombre: 'Collar Corazón Mini', categoria: 'Collares', colorOro: 'Dorado' },
  { id: 'p2', nombre: 'Dije Corazón', categoria: 'Dijes', colorOro: 'Amarillo' },
  { id: 'p3', nombre: 'Arracadas Sol', categoria: 'Arracadas', colorOro: 'Dorado' },
  { id: 'p4', nombre: 'Cadena Cubana', categoria: 'Cadenas', colorOro: 'Blanco' },
  ...Array.from({ length: 8 }, (_, i) => ({ id: 'c' + i, nombre: 'Collar Perla ' + i, categoria: 'Collares', colorOro: 'Rosa' }))
];

test('sugiere por nombre, categoría y color, la más parecida primero, máximo 6', () => {
  const r = M.coincidenciasCatalogoDeseo('Collar con dije de corazón, dorado', CATALOGO);
  assert.equal(r.length, 6);
  assert.equal(r[0].id, 'p1');
  assert.ok(r.some(p => p.id === 'p2'));
  assert.ok(!r.some(p => p.id === 'p4'));
});

test('el color solo no basta; sin palabras no sugiere nada', () => {
  assert.deepEqual([...M.coincidenciasCatalogoDeseo('algo dorado', CATALOGO)], []);
  assert.deepEqual([...M.coincidenciasCatalogoDeseo('de la', CATALOGO)], []);
  assert.deepEqual([...M.coincidenciasCatalogoDeseo('arracadas', CATALOGO)].map(p => p.id), ['p3']);
});
