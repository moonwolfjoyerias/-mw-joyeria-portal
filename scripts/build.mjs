#!/usr/bin/env node
// MW JOYERÍA — Paquetes de JS por página (npm run build)
//
// GitHub Pages publica los archivos tal cual están en `main` (no hay paso
// de build en el despliegue), así que este script escribe los paquetes
// DENTRO del repositorio, en js/paquetes/, y actualiza cada HTML para
// cargarlos. Después de cambiar cualquier archivo de js/ hay que correr
// `npm run build` y subir también js/paquetes/ y los HTML que cambien:
// `node --test scripts/` falla si un paquete quedó viejo
// (scripts/paquetes.test.mjs).
//
// Cómo queda cada página:
// - Cada tramo de <script src="js/..."> locales CONSECUTIVOS se junta en un
//   solo archivo (una descarga) con cada archivo minificado; adentro, cada
//   uno corre como su propio <script>, en el mismo orden (ver escribirPaquete). Encima de su etiqueta queda un comentario con
//   la lista de archivos que lo forman — ESA es la lista que se edita para
//   agregar o quitar un script de la página:
//     <!-- paquete: ../../js/a.js ../../js/b.js -->
//     <script defer src="../../js/paquetes/p-1a2b3c4d5e.js?v=9f8e7d6c"></script>
//   Páginas con la misma lista comparten el mismo archivo (se baja una vez).
// - En <head> los scripts se quedan SIN defer: ahí está auth-guard.js, que
//   tiene que decidir la sesión y el tema oscuro antes de pintar.
// - En <body> todo script con src lleva defer (se baja sin frenar el
//   dibujo de la página y corre en el mismo orden, antes de
//   DOMContentLoaded). Un <script> en línea del body solo puede declarar
//   datos (sin llamar funciones), porque con defer corre antes que los
//   archivos: el build se detiene si encuentra uno que no cumpla.
// - No se juntan: archivos que usan document.currentScript (calculan su
//   ruta con su propia etiqueta) ni los de fotos-sitio-* (los trabaja otra
//   rama). Llevan su propia etiqueta, con defer en el body.
//
// Se puede correr las veces que sea: lee los comentarios "paquete:" que ya
// existen y reescribe solo lo que cambió. Borra de js/paquetes/ lo que ya
// ninguna página usa.

import * as esbuild from 'esbuild';
import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DIR_PAQUETES = path.join(ROOT, 'js', 'paquetes');
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'scripts', 'functions']);

export const sha = texto => createHash('sha256').update(texto).digest('hex');

export async function paginasHtml(dir = ROOT, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) await paginasHtml(path.join(dir, entry.name), out);
    } else if (entry.name.endsWith('.html')) out.push(path.join(dir, entry.name));
  }
  return out;
}

// Ruta del archivo en disco a partir del src del HTML (sin ?v=).
function archivoDeSrc(htmlPath, src) {
  return path.resolve(path.dirname(htmlPath), src.split('?')[0]);
}

async function noFusionable(htmlPath, src) {
  const nombre = path.basename(src.split('?')[0]);
  if (nombre.startsWith('fotos-sitio-')) return true;
  // Dentro de un paquete document.currentScript ya no es su propia etiqueta.
  const codigo = await readFile(archivoDeSrc(htmlPath, src), 'utf8');
  return codigo.includes('document.currentScript');
}

// Texto exacto que se minifica: los archivos en orden, separados.
export async function fuentesDePaquete(htmlPath, srcs) {
  const partes = [];
  for (const src of srcs) {
    const abs = archivoDeSrc(htmlPath, src);
    partes.push(`// ---- ${path.relative(ROOT, abs).replace(/\\/g, '/')} ----\n${(await readFile(abs, 'utf8')).replace(/\r\n/g, '\n')}`);
  }
  return partes.join('\n;\n');
}

export function nombrePaquete(htmlPath, srcs) {
  // Por lista de archivos (relativa a la raíz), así páginas con la misma lista comparten archivo.
  const lista = srcs.map(s => path.relative(ROOT, archivoDeSrc(htmlPath, s)).replace(/\\/g, '/')).join('\n');
  return 'p-' + sha(lista).slice(0, 10) + '.js';
}

export const CABECERA_FUENTES = '/* fuentes:';
export const firmaFuentes = fuentes => sha(fuentes).slice(0, 16);

const RE_PAQUETE = /^([ \t]*)<!-- paquete: ([^>]*?) -->\n[ \t]*<script(?: defer)? src="[^"]*js\/paquetes\/[^"]+"><\/script>[ \t]*$/;
const RE_SCRIPT_LOCAL = /^([ \t]*)<script(?: defer)? src="(?!https?:\/\/)([^"]+\.js)(?:\?[^"]*)?"><\/script>[ \t]*$/;
const RE_SCRIPT_EXTERNO = /^([ \t]*)<script(?: defer)? src="(https?:\/\/[^"]+)"><\/script>[ \t]*$/;

// Una línea de HTML → { tipo: 'paquete'|'local'|'externo'|'otro', ... }.
export function clasificar(linea) {
  let m = RE_PAQUETE.exec(linea);
  if (m) return { tipo: 'paquete', indent: m[1], srcs: m[2].trim().split(/\s+/) };
  m = RE_SCRIPT_LOCAL.exec(linea);
  if (m && !m[2].includes('js/paquetes/')) return { tipo: 'local', indent: m[1], srcs: [linea.match(/src="([^"]+)"/)[1]] };
  m = RE_SCRIPT_EXTERNO.exec(linea);
  if (m) return { tipo: 'externo', indent: m[1], src: m[2] };
  return { tipo: 'otro' };
}

// Líneas "lógicas": el comentario "paquete:" va junto con su <script>.
export function lineasLogicas(html) {
  const lineas = html.split(/\r?\n/);
  const logicas = [];
  for (let i = 0; i < lineas.length; i++) {
    if (/<!-- paquete: /.test(lineas[i]) && i + 1 < lineas.length) { logicas.push(lineas[i] + '\n' + lineas[i + 1]); i++; } else logicas.push(lineas[i]);
  }
  return logicas;
}

const usados = new Set();
let paquetesEscritos = 0;

async function escribirPaquete(htmlPath, srcs) {
  const nombre = nombrePaquete(htmlPath, srcs);
  usados.add(nombre);
  const fuentes = await fuentesDePaquete(htmlPath, srcs);
  const firma = firmaFuentes(fuentes);
  const destino = path.join(DIR_PAQUETES, nombre);
  if (existsSync(destino)) {
    const actual = await readFile(destino, 'utf8');
    if (actual.startsWith(`${CABECERA_FUENTES}${firma} */`)) return { nombre, version: sha(actual).slice(0, 8) };
  }
  // Cada archivo se minifica por separado y corre como su PROPIO <script>
  // (en línea, insertado en orden): así se comporta igual que cuando eran
  // archivos sueltos — sus const/let no existen hasta que le toca (typeof X
  // sigue dando 'undefined' antes), sus funciones no se adelantan a otro
  // archivo y un error en uno no detiene a los demás.
  const codigos = [];
  for (const src of srcs) {
    const abs = archivoDeSrc(htmlPath, src);
    const { code } = await esbuild.transform(await readFile(abs, 'utf8'), { minify: true, loader: 'js', target: 'es2018', legalComments: 'none' });
    codigos.push(`${code}\n//# sourceURL=${path.relative(ROOT, abs).replace(/\\/g, '/')}`);
  }
  const contenido = `${CABECERA_FUENTES}${firma} */\n` +
    `(function(f){for(var i=0;i<f.length;i++){var s=document.createElement('script');s.text=f[i];document.head.appendChild(s);document.head.removeChild(s);}})(${JSON.stringify(codigos)});\n`;
  await writeFile(destino, contenido);
  paquetesEscritos += 1;
  return { nombre, version: sha(contenido).slice(0, 8) };
}

function revisarInlineBody(htmlPath, html) {
  const cuerpo = html.split(/<\/head>/i)[1] || '';
  for (const m of cuerpo.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    const codigo = m[1].replace(/\/\/.*$/gm, '').replace(/'[^']*'|"[^"]*"|`[^`]*`/g, "''");
    if (/[(]/.test(codigo)) {
      throw new Error(`${path.relative(ROOT, htmlPath)}: un <script> en línea del body llama funciones; con defer correría antes que los archivos. Pásalo a un archivo de js/.`);
    }
  }
}

// Script suelto: ?v= según su contenido, para que el celular no use una copia vieja.
async function srcVersionado(htmlPath, src) {
  const limpio = src.split('?')[0];
  const codigo = await readFile(archivoDeSrc(htmlPath, limpio), 'utf8');
  return `${limpio}?v=${sha(codigo.replace(/\r\n/g, '\n')).slice(0, 8)}`;
}

async function procesarHtml(htmlPath) {
  const original = await readFile(htmlPath, 'utf8');
  const nl = original.includes('\r\n') ? '\r\n' : '\n';
  revisarInlineBody(htmlPath, original);
  const logicas = lineasLogicas(original);
  const iHead = logicas.findIndex(l => /<\/head>/i.test(l));
  const salida = [];
  let tramo = null; // { indent, srcs, enBody }
  const cerrarTramo = async () => {
    if (!tramo) return;
    const { indent, srcs, enBody } = tramo;
    tramo = null;
    const defer = enBody ? ' defer' : '';
    if (srcs.length === 1) { salida.push(`${indent}<script${defer} src="${await srcVersionado(htmlPath, srcs[0])}"></script>`); return; }
    const limpios = srcs.map(s => s.split('?')[0]);
    const { nombre, version } = await escribirPaquete(htmlPath, limpios);
    const prefijo = '../'.repeat(path.relative(ROOT, htmlPath).split(path.sep).length - 1);
    salida.push(`${indent}<!-- paquete: ${limpios.join(' ')} -->`);
    salida.push(`${indent}<script${defer} src="${prefijo}js/paquetes/${nombre}?v=${version}"></script>`);
  };
  for (let i = 0; i < logicas.length; i++) {
    const enBody = iHead >= 0 && i > iHead;
    const c = clasificar(logicas[i]);
    if (c.tipo === 'paquete' || c.tipo === 'local') {
      for (const src of c.srcs) {
        if (await noFusionable(htmlPath, src)) {
          await cerrarTramo();
          salida.push(`${c.indent}<script${enBody ? ' defer' : ''} src="${await srcVersionado(htmlPath, src)}"></script>`);
          continue;
        }
        if (!tramo || tramo.enBody !== enBody) { await cerrarTramo(); tramo = { indent: c.indent, srcs: [], enBody }; }
        tramo.srcs.push(src);
      }
      continue;
    }
    await cerrarTramo();
    if (c.tipo === 'externo') { salida.push(`${c.indent}<script${enBody ? ' defer' : ''} src="${c.src}"></script>`); continue; }
    salida.push(logicas[i]);
  }
  await cerrarTramo();
  const nuevo = salida.join('\n').split('\n').join(nl);
  if (nuevo !== original) { await writeFile(htmlPath, nuevo); return true; }
  return false;
}

// js/cargar-herramienta.js baja algunas herramientas al momento de usarlas:
// aquí se le escribe el ?v= de cada una (entre sus marcas), antes de
// armar los paquetes que lo incluyen.
export const ARCHIVO_HERRAMIENTAS = path.join(ROOT, 'js', 'cargar-herramienta.js');
const RE_HERRAMIENTAS = /\/\* herramientas-inicio \*\/ \{([^}]*)\} \/\* herramientas-fin \*\//;
export async function textoHerramientasActualizado(texto) {
  const m = RE_HERRAMIENTAS.exec(texto);
  if (!m) return texto;
  const entradas = [];
  for (const [, nombre, ruta] of m[1].matchAll(/'([^']+)': '([^'?]+)\?v=[^']*'/g)) {
    const codigo = (await readFile(path.join(ROOT, ruta), 'utf8')).replace(/\r\n/g, '\n');
    entradas.push(`'${nombre}': '${ruta}?v=${sha(codigo).slice(0, 8)}'`);
  }
  return texto.replace(RE_HERRAMIENTAS, `/* herramientas-inicio */ { ${entradas.join(', ')} } /* herramientas-fin */`);
}

async function actualizarVersionesHerramientas() {
  if (!existsSync(ARCHIVO_HERRAMIENTAS)) return;
  const actual = await readFile(ARCHIVO_HERRAMIENTAS, 'utf8');
  const nuevo = await textoHerramientasActualizado(actual);
  if (nuevo !== actual) await writeFile(ARCHIVO_HERRAMIENTAS, nuevo);
}

async function main() {
  await mkdir(DIR_PAQUETES, { recursive: true });
  await actualizarVersionesHerramientas();
  const paginas = await paginasHtml();
  let cambiadas = 0;
  for (const html of paginas) if (await procesarHtml(html)) cambiadas += 1;
  let borrados = 0;
  for (const f of await readdir(DIR_PAQUETES)) {
    if (!usados.has(f)) { await rm(path.join(DIR_PAQUETES, f)); borrados += 1; }
  }
  console.log(`${paginas.length} páginas: ${cambiadas} actualizadas; ${usados.size} paquetes (${paquetesEscritos} reescritos, ${borrados} borrados).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message || error); process.exit(1); });
}
