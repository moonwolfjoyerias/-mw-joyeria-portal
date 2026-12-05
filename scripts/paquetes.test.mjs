// Los paquetes de js/paquetes/ (scripts/build.mjs) tienen que estar al día
// con sus archivos: si cambiaste algo de js/ y esto falla, corre
// `npm run build` y sube también js/paquetes/ y los HTML que cambien.
//   node --test scripts/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { paginasHtml, lineasLogicas, clasificar, fuentesDePaquete, nombrePaquete, firmaFuentes, CABECERA_FUENTES, DIR_PAQUETES, ROOT } from './build.mjs';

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
