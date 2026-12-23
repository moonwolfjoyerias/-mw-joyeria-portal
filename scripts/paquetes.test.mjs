// Los paquetes de js/paquetes/ (scripts/build.mjs) tienen que estar al día
// con sus archivos: si cambiaste algo de js/ y esto falla, corre
// `npm run build` y sube también js/paquetes/ y los HTML que cambien.
//   node --test scripts/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { paginasHtml, lineasLogicas, clasificar, fuentesDePaquete, nombrePaquete, firmaFuentes, CABECERA_FUENTES, DIR_PAQUETES, ROOT, ARCHIVO_HERRAMIENTAS, textoHerramientasActualizado } from './build.mjs';

test('cada paquete de cada página está al día con sus archivos', async () => {
  const paginas = await paginasHtml();
  let revisados = 0;
  for (const html of paginas) {
    const texto = await readFile(html, 'utf8');
    for (const linea of lineasLogicas(texto)) {
      const c = clasificar(linea);
      if (c.tipo !== 'paquete') continue;
      const rel = path.relative(ROOT, html);
      const nombre = nombrePaquete(html, c.srcs);
      assert.ok(linea.includes(`js/paquetes/${nombre}?v=`), `${rel}: la etiqueta no apunta a ${nombre} — corre npm run build`);
      const archivo = path.join(DIR_PAQUETES, nombre);
      assert.ok(existsSync(archivo), `${rel}: falta js/paquetes/${nombre} — corre npm run build`);
      const firma = firmaFuentes(await fuentesDePaquete(html, c.srcs));
      const contenido = await readFile(archivo, 'utf8');
      assert.ok(contenido.startsWith(`${CABECERA_FUENTES}${firma} */`), `${rel}: js/paquetes/${nombre} está viejo — corre npm run build`);
      revisados += 1;
    }
  }
  assert.ok(revisados > 50, 'se esperaban paquetes en las páginas');
});

test('ninguna página carga un archivo suelto de js/ que deba ir en paquete sin defer en el body', async () => {
  for (const html of await paginasHtml()) {
    const texto = await readFile(html, 'utf8');
    const cuerpo = texto.split(/<\/head>/i)[1] || '';
    const sinDefer = cuerpo.match(/<script src="[^"]+"><\/script>/g) || [];
    assert.deepEqual(sinDefer, [], `${path.relative(ROOT, html)}: scripts del body sin defer — corre npm run build`);
  }
});

test('ninguna página carga el mismo script dos veces', async () => {
  // Dos copias del mismo archivo duplican sus manejadores: por ejemplo,
  // nav-toggle.js dos veces abría y cerraba el menú en el mismo toque.
  for (const html of await paginasHtml()) {
    const texto = await readFile(html, 'utf8');
    const vistos = new Map();
    const anotar = (src) => {
      const limpio = src.split('?')[0];
      if (limpio.includes('js/paquetes/')) return;
      vistos.set(limpio, (vistos.get(limpio) ?? 0) + 1);
    };
    for (const m of texto.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)) anotar(m[1]);
    for (const m of texto.matchAll(/<!--\s*paquete:\s*([^>]*?)\s*-->/g)) m[1].split(/\s+/).filter(Boolean).forEach(anotar);
    const repetidos = [...vistos].filter(([, n]) => n > 1).map(([s]) => s);
    assert.deepEqual(repetidos, [], `${path.relative(ROOT, html)} carga dos veces: ${repetidos.join(', ')}`);
  }
});

test('las versiones de js/cargar-herramienta.js están al día (npm run build)', async () => {
  const texto = await readFile(ARCHIVO_HERRAMIENTAS, 'utf8');
  assert.equal(await textoHerramientasActualizado(texto), texto);
  for (const [, ruta] of texto.matchAll(/'[^']+': '([^'?]+)\?v=/g)) assert.ok(existsSync(path.join(ROOT, ruta)), ruta);
});

test('Excel de Mi equipo y Compartir pieza ya no vienen en el paquete de las páginas e/l', async () => {
  for (const html of await paginasHtml()) {
    if (!/portal[\\/](emprendedora|lider)/.test(html)) continue;
    const texto = await readFile(html, 'utf8');
    assert.ok(!/exportar-xlsx\.js|compartir-pieza\.js/.test(texto), path.relative(ROOT, html));
  }
});
