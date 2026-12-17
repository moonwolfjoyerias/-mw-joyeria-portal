// Términos y Condiciones de Distribución: texto, quién tiene que aceptar y
// qué se guarda (js/terminos-texto.js y js/terminos-aceptar.js).
//   node --test scripts/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');

function cargar() {
  const ctx = vm.createContext({ console });
  vm.runInContext(leer('js/terminos-texto.js') + '\n' + leer('js/terminos-aceptar.js') +
    '\n;globalThis.__t = { TERMINOS_VERSION, TERMINOS_TITULO, TERMINOS_HTML, terminosNecesitaAceptar, terminosDatosAceptacion };', ctx);
  return ctx.__t;
}
const T = cargar();

test('el texto trae título, nivel, los 17 puntos, los 3 incisos y la declaración', () => {
  assert.equal(T.TERMINOS_TITULO, 'Términos y Condiciones de Distribución');
  assert.match(T.TERMINOS_VERSION, /^\d{4}-\d{2}-\d{2}[a-z]?$/);
  assert.match(T.TERMINOS_HTML, /TÉRMINOS Y CONDICIONES DE DISTRIBUCIÓN/);
  assert.match(T.TERMINOS_HTML, /NIVEL BRONCE/);
  for (let n = 1; n <= 17; n++) assert.match(T.TERMINOS_HTML, new RegExp(`<strong>${n}\\. [^<]+</strong>`), `punto ${n}`);
  assert.equal((T.TERMINOS_HTML.match(/<li>[abc]\) /g) || []).length, 3);
  assert.match(T.TERMINOS_HTML, /<strong>DECLARACIÓN DE CONOCIMIENTO:<\/strong> Al continuar/);
  assert.match(T.TERMINOS_HTML, /\$2,000\.00 \(dos mil pesos 00\/100 moneda nacional\)/);
  assert.doesNotMatch(T.TERMINOS_HTML, /_{3,}|<script|on\w+=/i, 'sin huecos ni HTML ejecutable');
});

test('tiene que aceptar si no tiene la versión vigente', () => {
  const v = T.TERMINOS_VERSION;
  assert.equal(T.terminosNecesitaAceptar({}, v), true);
  assert.equal(T.terminosNecesitaAceptar(null, v), true);
  assert.equal(T.terminosNecesitaAceptar({ terminosAceptados: { version: '2020-01-01' } }, v), true, 'versión vieja');
  assert.equal(T.terminosNecesitaAceptar({ terminosAceptados: { version: v } }, v), false);
  assert.equal(T.terminosNecesitaAceptar({ terminosAceptados: { version: v } }, '2099-01-01'), true, 'al cambiar la versión se vuelve a pedir');
});

test('lo que se guarda: versión, uid, dispositivo recortado e historial por versión', () => {
  const d = T.terminosDatosAceptacion({ personaId: 'P1', nombre: 'Ana Demo', uid: 'u1', dispositivo: 'x'.repeat(500), version: '2026-12-17' });
  assert.deepEqual({ ...d.persona, dispositivo: d.persona.dispositivo.length }, { version: '2026-12-17', uid: 'u1', dispositivo: 200 });
  assert.deepEqual({ ...d.registro }, { personaId: 'P1', nombre: 'Ana Demo', version: '2026-12-17', uid: 'u1' });
  assert.equal(d.idRegistro, 'P1_2026-12-17');
});

test('todas las páginas de e/l lo cargan después de auth-guard; las internas no', () => {
  const carpetas = ['emprendedora', 'lider', 'admin', 'encargado', 'staff'];
  for (const c of carpetas) {
    for (const f of fs.readdirSync(path.join(RAIZ, 'portal', c)).filter(x => x.endsWith('.html'))) {
      const html = leer(`portal/${c}/${f}`);
      const lista = (html.match(/paquete: [^>]*auth-guard\.js[^>]*/) || [''])[0];
      if (c === 'emprendedora' || c === 'lider') {
        assert.match(lista, /auth-guard\.js \.\.\/\.\.\/js\/terminos-texto\.js \.\.\/\.\.\/js\/terminos-aceptar\.js/, `${c}/${f}`);
      } else {
        assert.doesNotMatch(html, /terminos-aceptar\.js/, `${c}/${f} no debe pedir los términos`);
      }
    }
  }
});

test('Admin ve la etiqueta de términos en la lista de Emprendedoras y Líderes', () => {
  const js = leer('js/admin-emprendedoras.js');
  assert.match(js, /function badgeTerminosPersona/);
  assert.match(js, /Términos: aceptados el/);
  assert.match(js, /Términos: pendientes/);
  assert.match(leer('portal/admin/admin-emprendedoras-lideres.html'), /terminos-texto\.js/);
});
