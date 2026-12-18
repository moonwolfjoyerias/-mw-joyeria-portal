// Videos del tutorial: /aprende con los 4 videos en orden, /como-apartar con
// el video 1, sin reproductor de YouTube al abrir y el iframe al tocar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const leer = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const IDS = ['cpcV-KQde5Q', 'gKAdASdJ4oU', 'teL24AnTxzs', '9I1z2vktAlY'];

test('/aprende: los 4 videos en orden, "Solo líderes" en el 3, sin iframe al abrir', () => {
  const html = leer('aprende.html');
  assert.deepEqual([...html.matchAll(/data-youtube="([^"]+)"/g)].map(m => m[1]), IDS);
  assert.ok(!/<iframe/i.test(html), 'el reproductor no se carga al abrir');
  IDS.forEach(id => assert.match(html, new RegExp(`https://i\\.ytimg\\.com/vi/${id}/hqdefault\\.jpg" loading="lazy"`)));
  const items = html.split('<li class="aprende-video">').slice(1);
  assert.equal(items.length, 4);
  assert.deepEqual(items.map(i => i.includes('Solo líderes')), [false, false, true, false]);
  assert.match(html, /<meta property="og:image" content="https:\/\/mwjoyeriayaccesorios\.com\/assets\/tutorial\/og-aprende\.jpg">/);
  assert.match(html, /wa\.me\/524448100805/);
  assert.match(html, /¿Dudas\? Escríbenos/);
  assert.ok(fs.existsSync(new URL('../assets/tutorial/og-aprende.jpg', import.meta.url)));
});

test('/como-apartar: el video 1 en lugar de "Video próximamente"', () => {
  const html = leer('como-apartar.html');
  assert.match(html, /data-youtube="cpcV-KQde5Q"/);
  assert.ok(!/Video próximamente/.test(html));
  assert.ok(!/<iframe/i.test(html));
});

test('al tocar la portada se cambia por el iframe de youtube-nocookie', () => {
  const creados = [];
  const doc = { readyState: 'complete', querySelectorAll: () => [], createElement: () => { const el = { setAttribute(k, v) { this[k] = v; }, focus() {} }; creados.push(el); return el; } };
  const ctx = { window: {}, document: doc };
  vm.createContext(ctx);
  vm.runInContext(leer('js/video-youtube.js'), ctx);
  let hijos = null;
  const caja = { dataset: { youtube: 'cpcV-KQde5Q', titulo: 'Catálogo y Mi pedido' }, querySelector: () => null, replaceChildren(x) { hijos = x; }, classList: { add() {} } };
  assert.equal(ctx.window.MWVideoYoutube.reproducir(caja), true);
  assert.equal(hijos.src, 'https://www.youtube-nocookie.com/embed/cpcV-KQde5Q?autoplay=1&rel=0&playsinline=1');
  assert.equal(hijos.allow, 'autoplay; encrypted-media; picture-in-picture');
  assert.equal(hijos.allowfullscreen, '');
  assert.equal(hijos.title, 'Video: Catálogo y Mi pedido');
  assert.equal(ctx.window.MWVideoYoutube.reproducir({ ...caja, dataset: { youtube: 'x"><script' } }), false, 'id inválido');
});

test('portal e/l: tarjeta en Inicio y "Tutoriales" en el menú de perfil', () => {
  for (const r of ['emprendedora/emprendedora-portal', 'lider/lider-portal']) assert.match(leer(`portal/${r}.html`), /class="tarjeta-tutoriales" href="\.\.\/\.\.\/aprende"/);
  for (const dir of ['emprendedora', 'lider']) {
    for (const f of fs.readdirSync(new URL(`../portal/${dir}/`, import.meta.url)).filter(f => f.endsWith('.html'))) {
      assert.match(leer(`portal/${dir}/${f}`), /<a href="\.\.\/\.\.\/aprende">Tutoriales<\/a>/, f);
    }
  }
});
