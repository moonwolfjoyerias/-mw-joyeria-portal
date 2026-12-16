// node --test functions/plantillas.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PLANTILLAS, plantillaDeAviso, ventanaDelAviso, faltaPorPagar, fechaLarga, fechaVence, sufijoBoton, definicionMeta } = require('./plantillas');

const p = (texto, opciones) => plantillaDeAviso({ texto }, opciones);

test('cada aviso que crean el portal y BRILLO cae en su plantilla', () => {
  assert.deepEqual(p('Confirmamos tu depósito de $50: tus piezas ya quedaron aseguradas en tu pedido.'),
    { nombre: 'mw_pago_apartado', datos: ['$50', 'Tus piezas ya quedaron aseguradas en tu pedido.'] });
  assert.deepEqual(p('Recibimos $100 más para tu pedido: ya quedaron en tu depósito.'),
    { nombre: 'mw_pago_apartado', datos: ['$100', 'Ya quedaron en tu depósito.'] });
  assert.deepEqual(p('¡Tu pago de $920.4 quedó confirmado! En un momento se genera tu ticket.'),
    { nombre: 'mw_pago_apartado', datos: ['$920.4', 'En un momento se genera tu ticket.'] });
  assert.deepEqual(p('Quitamos "Arete flor cuatro pétalos" de tu pedido. Motivo: la pieza tenía un defecto.'),
    { nombre: 'mw_pieza_quitada', datos: ['Arete flor cuatro pétalos', 'La pieza tenía un defecto'] });
  assert.deepEqual(p('¡Buenas noticias! "Arete flor" volvió a tu pedido.'), { nombre: 'mw_pieza_regreso', datos: ['Arete flor'] });
  assert.deepEqual(p('Cancelamos tu pedido porque no recibimos tu depósito mínimo de $50. Tus piezas quedaron liberadas; si todavía las quieres, puedes volver a seleccionarlas desde el catálogo.'),
    { nombre: 'mw_pedido_cancelado', datos: ['$50'] });
  assert.deepEqual(p('Se pagó tu comisión del periodo Noviembre 2026 (Periodo 2): $1250.00 MXN en dinero y $100.00 MXN se guardaron como saldo a favor.'),
    { nombre: 'mw_comision', datos: ['Noviembre 2026 (Periodo 2)', '$1250.00 MXN en dinero y $100.00 MXN se guardaron como saldo a favor'] });
  assert.deepEqual(p('Se pagó tu comisión del periodo Noviembre 2026 (Periodo 1): $1250.00 MXN.'),
    { nombre: 'mw_comision', datos: ['Noviembre 2026 (Periodo 1)', '$1250.00 MXN'] });
  assert.deepEqual(p('Tu comisión del periodo Noviembre 2026 (Periodo 2) ($300.00 MXN) se guardó como saldo a favor para tu próxima compra.'),
    { nombre: 'mw_comision', datos: ['Noviembre 2026 (Periodo 2)', '$300.00 MXN como saldo a favor para tu próxima compra'] });
  assert.deepEqual(p('¡Felicidades! Tu rango subió a Líder Oro. Sigue así <span class="icon-inline"><svg></svg></span>'),
    { nombre: 'mw_rango', datos: ['Líder Oro'] });
  assert.deepEqual(p('¡Felicidades! Ganaste "Collar de regalo" por cumplir 6 compras del Reto de Constancia. Pasa a partir del 15 de enero para recogerlo.'),
    { nombre: 'mw_premio', datos: ['Collar de regalo', 'Pasa a recogerlo a partir del 15 de enero.'] });
  assert.deepEqual(p('¡Ganaste la rifa! Tienes 7 días para pasar a recoger tu premio.'),
    { nombre: 'mw_premio', datos: ['La rifa del mes', 'Tienes 7 días para pasar a recoger tu premio.'] });
  assert.deepEqual(p('Tu compra de "Arete flor" no se confirmó en la tienda, así que todavía no cuenta para tu Plan MW. Motivo: no encontramos el ticket.'),
    { nombre: 'mw_compra_no_confirmada', datos: ['Arete flor', 'No encontramos el ticket'] });
  assert.deepEqual(p('¡Buena noticia! Ya está disponible lo que pediste en tu lista de deseos: Arete flor (+2 más). Toca aquí para seleccionarlo.'),
    { nombre: 'mw_deseo_disponible', datos: ['Arete flor (+2 más)'] });
  assert.deepEqual(p('Tu apartado de 3 piezas venció el 15 de diciembre. Escríbenos al 444 810 0805 y con gusto te decimos qué sigue con tus piezas.'),
    { nombre: 'mw_apartado_vencido', datos: ['3 piezas', '15 de diciembre'] });
});

test('lo demás sale con mw_aviso y el texto limpio', () => {
  assert.deepEqual(p('Tu solicitud de evento "Expo" fue aprobada — ya está publicada en el calendario.'),
    { nombre: 'mw_aviso', datos: ['Tu solicitud de evento "Expo" fue aprobada — ya está publicada en el calendario.'] });
  // Sin el apartado a la mano no hay fecha ni saldo: también va como aviso general.
  assert.equal(p('Tu pedido de 3 piezas vence en menos de 1 día — si no se liquida o renueva, se pierde.').nombre, 'mw_aviso');
});

test('apartado por vencer: piezas, fecha y lo que falta por pagar', () => {
  const ahora = Date.parse('2026-12-15T22:00:00Z'); // 4:00 p.m. en San Luis
  const ventana = {
    fechaVencimiento: '2026-12-17T00:00:00Z', // 16 de diciembre, 6:00 p.m.
    depositoApartadoDisponible: 60,
    apartados: [{ estado: 'activa', saldo: 300 }, { estado: 'activa', saldo: 300 }, { estado: 'cancelada', saldo: 999 }]
  };
  assert.equal(faltaPorPagar(ventana), 540);
  assert.deepEqual(p('Tu pedido de 3 piezas vence en menos de 1 día — si no se liquida o renueva, se pierde.', { ventana, ahora }),
    { nombre: 'mw_apartado_por_vencer', datos: ['3 piezas', 'mañana 16 de diciembre, 6:00 p.m.', '$540.00'] });
  assert.equal(fechaVence('2026-12-16T02:00:00Z', ahora), 'hoy 15 de diciembre, 8:00 p.m.');
  assert.equal(ventanaDelAviso('NOTIF-vence1d-VEN-17-a-1797472800000'), 'VEN-17-a');
  assert.equal(ventanaDelAviso('NOTIF-1797472800000-abc'), null);
});

test('fecha del ticket y botón', () => {
  assert.equal(fechaLarga('2026-12-15T18:00:00Z'), '15 de diciembre de 2026');
  assert.equal(sufijoBoton('https://moonwolfjoyerias.github.io/-mw-joyeria-portal/portal/lider/lider-mis-compras.html'), 'lider/lider-mis-compras.html');
});

test('las 13 plantillas de avisos: variables en orden, ejemplos completos y botón de URL', () => {
  assert.equal(Object.keys(PLANTILLAS).length, 15); // 13 avisos + 2 carruseles de piezas nuevas
  for (const [nombre, def] of Object.entries(PLANTILLAS).filter(([, d]) => !d.carrusel)) {
    const vars = [...def.cuerpo.matchAll(/\{\{(\d+)\}\}/g)].map(m => Number(m[1]));
    assert.deepEqual(vars, vars.map((_, i) => i + 1), nombre);
    assert.equal(def.ejemplo.length, vars.length, nombre);
    assert.ok(def.cuerpo.length <= 1024 && def.boton.length <= 25, nombre);
    const meta = definicionMeta(nombre, { encabezadoHandle: 'h' });
    assert.equal(meta.category, 'UTILITY');
    assert.equal(meta.components.at(-1).buttons[0].url.endsWith('{{1}}'), true);
  }
  assert.equal(definicionMeta('mw_ticket', { encabezadoHandle: 'h' }).components[0].format, 'DOCUMENT');
});
