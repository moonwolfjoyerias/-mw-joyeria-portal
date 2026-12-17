// Pruebas del catálogo público (catalogoPublico/p0…) de js/catalogo-firestore-sync.js
// con un Firestore simulado en memoria.
//   node --test scripts/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const BORRAR = { __borrar: true };
const clonar = o => JSON.parse(JSON.stringify(o));

function firestoreFalso(inicial = {}) {
  const datos = new Map(Object.entries(clonar(inicial)));
  const snap = (col, id) => ({ id, exists: datos.has(`${col}/${id}`), data: () => clonar(datos.get(`${col}/${id}`)) });
  const aplicar = (ref, d, opciones) => {
    const clave = `${ref._col}/${ref.id}`;
    if (!opciones || !opciones.mergeFields) { datos.set(clave, clonar(d)); return; }
    const actual = datos.get(clave) || {};
    opciones.mergeFields.forEach((ruta) => {
      let origen = d; ruta.campos.forEach(c => { origen = origen && origen[c]; });
      let destino = actual;
      ruta.campos.slice(0, -1).forEach(c => { destino = destino[c] || (destino[c] = {}); });
      const ultimo = ruta.campos[ruta.campos.length - 1];
      if (origen === BORRAR || origen === undefined) delete destino[ultimo]; else destino[ultimo] = clonar(origen);
    });
    datos.set(clave, actual);
  };
  const coleccion = col => ({
    doc: id => ({ id, _col: col, async get() { return snap(col, id); } }),
    where: (campo, op, valor) => ({
      async get() {
        const docs = [...datos.keys()].filter(k => k.startsWith(col + '/')).map(k => snap(col, k.slice(col.length + 1)))
          .filter(s => { const f = (s.data().ultimaAccion || {}).fecha; return f && f > valor; });
        return { docs };
      }
    }),
    async get() {
      const docs = [...datos.keys()].filter(k => k.startsWith(col + '/')).map(k => snap(col, k.slice(col.length + 1)));
      return { docs, empty: !docs.length };
    }
  });
  return {
    datos,
    collection: coleccion,
    batch() {
      const ops = [];
      return {
        set: (ref, d, o) => ops.push(['set', ref, d, o]),
        delete: ref => ops.push(['del', ref]),
        async commit() { ops.forEach(([t, ref, d, o]) => (t === 'del' ? datos.delete(`${ref._col}/${ref.id}`) : aplicar(ref, d, o))); }
      };
    }
  };
}

function cargar({ ruta = '/catalogo-publico', db, sesion = null, ejemplo, sinToast = false }) {
  const firebase = { firestore: { FieldValue: { delete: () => BORRAR }, FieldPath: function (...campos) { this.campos = campos; } } };
  const ctx = {
    window: { location: { pathname: ruta } }, localStorage: { getItem: () => null, setItem() {} },
    dbFirestore: db, firebase, console, obtenerSesionActiva: () => sesion,
    textoEstableFirestore: v => JSON.stringify(v), mostrarToast: m => { throw new Error('toast: ' + m); }, marcaAltaProducto: p => Date.parse(p.fechaAlta || '') || 0, catalogoSemillaLocal: () => []
  };
  if (ejemplo) ctx.CATALOGO_EJEMPLO = ejemplo;
  if (sinToast) delete ctx.mostrarToast;
  vm.createContext(ctx);
  const codigo = fs.readFileSync(new URL('../js/catalogo-firestore-sync.js', import.meta.url), 'utf8');
  vm.runInContext(codigo + '\n;globalThis.__api = { productoPublico, regenerarCatalogoPublico, catalogoRepoListo, cache: () => CATALOGO_CACHE, falloCarga: () => catalogoFalloCarga(), _escribirEnCatalogoPublico, setMeta: m => { _metaCatalogoPublico = m; } };', ctx);
  return ctx.__api;
}

const prod = (id, extra = {}) => ({
  id, nombre: 'Pieza ' + id, precioEtiqueta: 100, material: 'oro-laminado', categoria: 'Anillos', colorOro: 'Dorado',
  fechaAlta: '2026-01-01', ultimaAccion: { fecha: '2026-01-02', tipo: 'x' }, grupoAronium: 'G1', costo: 40, fotosIds: ['f1'],
  variantes: [{ id: 'v1', talla: '6', stock: 7, color: '' }, { id: 'v2', talla: '7', stock: 0 }], ...extra
});

test('productoPublico: solo lo visible y solo los campos públicos, sin existencia exacta', () => {
  const api = cargar({ db: firestoreFalso() });
  assert.equal(api.productoPublico(prod('a', { mostrarEnCatalogo: false })), null);
  assert.equal(api.productoPublico(prod('b', { variantes: [{ id: 'v', stock: 0 }] })), null);
  const p = clonar(api.productoPublico(prod('c', { descripcion: '' })));
  assert.deepEqual(p, { nombre: 'Pieza c', categoria: 'Anillos', material: 'oro-laminado', colorOro: 'Dorado', precioEtiqueta: 100, fotosIds: ['f1'], variantes: [{ id: 'v1', stock: 1, talla: '6' }] });
  for (const interno of ['ultimaAccion', 'fechaAlta', 'grupoAronium', 'costo', 'id']) assert.ok(!(interno in p), interno);
});

test('regenerar: sin crear no hace nada; con crear escribe partes y meta con orden', async () => {
  const db = firestoreFalso();
  const api = cargar({ db, ruta: '/portal/admin/admin-catalogo' });
  await api.catalogoRepoListo;
  const productos = [prod('a', { fechaAlta: '2026-03-01' }), prod('b', { fechaAlta: '2026-01-01' }), prod('c', { mostrarEnCatalogo: false })];
  assert.equal((await api.regenerarCatalogoPublico(productos)).omitido, true);
  assert.ok(!db.datos.has('catalogoMeta/publico'));
  const r = await api.regenerarCatalogoPublico(productos, { crear: true });
  assert.equal(r.total, 2);
  const meta = db.datos.get('catalogoMeta/publico');
  assert.equal(meta.total, 2);
  const todos = Object.assign({}, ...Array.from({ length: meta.partes }, (_, i) => db.datos.get('catalogoPublico/p' + i).productos));
  assert.deepEqual(Object.keys(todos).sort(), ['a', 'b']);
  assert.ok(todos.a.orden > todos.b.orden, 'la más reciente lleva el orden mayor');
});

test('página pública: lee catalogoPublico; si está vacío, el resumen como antes', async () => {
  const db = firestoreFalso({
    'catalogoMeta/publico': { partes: 1, total: 1, generadoEn: '2026-06-01' },
    'catalogoPublico/p0': { productos: { a: { nombre: 'A', precioEtiqueta: 5, variantes: [{ id: 'v', stock: 1 }], orden: 3 } } },
    'catalogoMeta/resumen': { partes: 1, generadoEn: '2026-06-01' },
    'catalogoResumen/p0': { productos: { z: { nombre: 'Z', grupoAronium: 'x' } } }
  });
  const api = cargar({ db });
  await api.catalogoRepoListo;
  assert.deepEqual(clonar(api.cache()), [{ nombre: 'A', precioEtiqueta: 5, variantes: [{ id: 'v', stock: 1 }], orden: 3, id: 'a' }]);

  db.datos.set('catalogoMeta/publico', { partes: 1, total: 0 });
  const api2 = cargar({ db });
  await api2.catalogoRepoListo;
  assert.deepEqual(clonar(api2.cache().map(p => p.id)), ['z']);
});

test('pieza editada después de regenerar: aparece primero (sin orden) y una oculta se quita', async () => {
  const db = firestoreFalso({
    'catalogoMeta/publico': { partes: 1, total: 2, generadoEn: '2026-06-01' },
    'catalogoPublico/p0': { productos: { a: { nombre: 'A', variantes: [{ id: 'v', stock: 1 }], orden: 1 }, b: { nombre: 'B', variantes: [{ id: 'v', stock: 1 }], orden: 2 } } },
    'productos/a': prod('a', { ultimaAccion: { fecha: '2026-07-01' }, mostrarEnCatalogo: false }),
    'productos/n': prod('n', { ultimaAccion: { fecha: '2026-07-01' } })
  });
  const api = cargar({ db });
  await api.catalogoRepoListo;
  const cache = api.cache();
  assert.deepEqual(clonar(cache.map(p => p.id).sort()), ['b', 'n']);
  assert.equal(cache.find(p => p.id === 'n').orden, Number.MAX_SAFE_INTEGER);
  assert.ok(!('grupoAronium' in cache.find(p => p.id === 'n')));
});

test('escritura al guardar: cambia los campos, conserva orden; solo cuentas internas', async () => {
  const db = firestoreFalso({ 'catalogoPublico/p0': { productos: { a: { nombre: 'Viejo', descripcion: 'x', variantes: [{ id: 'v', stock: 1 }], orden: 9 } } } });
  const api = cargar({ db, ruta: '/portal/admin/admin-catalogo', sesion: { tipo: 'interna' } });
  await api.catalogoRepoListo;
  api.setMeta({ partes: 1 });
  let lote = db.batch();
  api._escribirEnCatalogoPublico(lote, 'a', prod('a', { nombre: 'Nuevo' }));
  await lote.commit();
  const a = db.datos.get('catalogoPublico/p0').productos.a;
  assert.equal(a.nombre, 'Nuevo');
  assert.equal(a.orden, 9);
  assert.ok(!('descripcion' in a));
  lote = db.batch();
  api._escribirEnCatalogoPublico(lote, 'a', prod('a', { mostrarEnCatalogo: false }));
  await lote.commit();
  assert.ok(!('a' in db.datos.get('catalogoPublico/p0').productos));

  const persona = cargar({ db, ruta: '/portal/lider/lider-catalogo', sesion: { tipo: 'persona' } });
  persona.setMeta({ partes: 1 });
  lote = db.batch();
  persona._escribirEnCatalogoPublico(lote, 'b', prod('b'));
  await lote.commit();
  assert.ok(!('b' in db.datos.get('catalogoPublico/p0').productos));
});

test('colección "productos" vacía: regresa [] y NO siembra el catálogo de ejemplo', async () => {
  const db = firestoreFalso();
  const api = cargar({ db, ruta: '/portal/admin/admin-catalogo', ejemplo: [prod('ejemplo')] });
  await api.catalogoRepoListo;
  assert.deepEqual(clonar(api.cache()), []);
  assert.ok(![...db.datos.keys()].some(k => k.startsWith('productos/')), 'no se escribió nada en productos');
  assert.equal(api.falloCarga(), false);
});

test('si la carga falla, queda marcado (la página muestra el aviso en vez de "0 piezas")', async () => {
  const db = firestoreFalso();
  db.collection = () => { throw new Error('sin red'); };
  const api = cargar({ db, sinToast: true });
  await api.catalogoRepoListo;
  assert.deepEqual(clonar(api.cache()), []);
  assert.equal(api.falloCarga(), true);
});

test('aviso de carga fallida: texto, botón y distinto de "no hay piezas"', () => {
  const ctx = { window: { location: { reload() { ctx.recargo = true; } } }, catalogoFalloCarga: () => true };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../js/paginas-catalogo.js', import.meta.url), 'utf8') + '\n;globalThis.__p = { mostrarFalloCargaCatalogo, textoSinPiezasCatalogo };', ctx);
  let alClic;
  const grid = { innerHTML: '', querySelector: () => ({ addEventListener: (_e, f) => { alClic = f; } }) };
  const conteo = { textContent: '0 piezas' };
  assert.equal(ctx.__p.mostrarFalloCargaCatalogo(grid, conteo), true);
  assert.match(grid.innerHTML, /No se pudo cargar el catálogo\./);
  assert.match(grid.innerHTML, /Revisa tu conexión y vuelve a cargar la página\./);
  assert.match(grid.innerHTML, /Volver a cargar/);
  assert.equal(conteo.textContent, '');
  alClic();
  assert.equal(ctx.recargo, true);
  ctx.catalogoFalloCarga = () => false;
  assert.equal(ctx.__p.mostrarFalloCargaCatalogo(grid, conteo), false);
  assert.match(ctx.__p.textoSinPiezasCatalogo(0, 'x'), /Por ahora no hay piezas/);
  assert.equal(ctx.__p.textoSinPiezasCatalogo(5, 'No hay piezas que coincidan con estos filtros.'), 'No hay piezas que coincidan con estos filtros.');
});
