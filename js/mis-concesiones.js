// MW JOYERÍA — "Mis concesiones" en Mis compras (Emprendedora / Líder)
//
// Una concesión es un crédito a nombre de la e/l: BRILLO la crea al vender
// con el método "Concesión" y cobra los abonos en Caja (concesiones/{id},
// ver firestore.rules). Aquí solo se MUESTRA: lo que debe en total y, por
// concesión, fecha, piezas, total, lo abonado, lo que falta y sus abonos.
//
// - La sección solo aparece si tiene alguna concesión (abierta o pagada;
//   las canceladas no se muestran).
// - Lee SOLO sus concesiones (where personaId == la suya); ninguna otra
//   colección.
// - NO son compras: no se suman a "Total invertido", Plan MW, comisiones,
//   rangos ni constancia (nada de eso lee esta colección).

function _personaMisConcesiones() {
  const sesion = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
  return sesion && sesion.personaId ? String(sesion.personaId) : null;
}

function _escMisConcesiones(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function _dineroMisConcesiones(n) {
  return '$' + (Number(n) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function _fechaMisConcesiones(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Mexico_City' });
}

// Lo que se muestra de cada concesión (sin canceladas), la más reciente primero.
function concesionesParaMostrar(docs) {
  return docs
    .filter(c => c && c.estado !== 'cancelada')
    .map(c => {
      const total = Number(c.total) || 0;
      const pagado = Number(c.pagado) || 0;
      const saldo = c.estado === 'pagada' ? 0 : Math.max(0, Number(c.saldo ?? total - pagado) || 0);
      return {
        id: c.id, fecha: c.fecha || '', folioVenta: c.folioVenta || '', estado: c.estado || 'abierta',
        piezas: Array.isArray(c.piezas) ? c.piezas : [], total, pagado, saldo,
        abonos: (Array.isArray(c.abonos) ? c.abonos : []).slice().sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || '')))
      };
    })
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
}

const totalQueDebeConcesiones = lista => Math.round(lista.reduce((s, c) => s + c.saldo, 0) * 100) / 100;

async function leerMisConcesiones(personaId) {
  if (typeof dbFirestore === 'undefined' || !dbFirestore || !personaId) return [];
  const snap = await dbFirestore.collection('concesiones').where('personaId', '==', personaId).get();
  return snap.docs.map(d => ({ ...d.data(), id: d.id }));
}

function renderMisConcesiones(lista) {
  const caja = document.getElementById('misConcesiones');
  if (!caja) return;
  if (!lista.length) { caja.hidden = true; caja.innerHTML = ''; return; }
  const debe = totalQueDebeConcesiones(lista);
  caja.hidden = false;
  caja.innerHTML = `
    <div class="conc-encabezado">
      <div>
        <h2 class="conc-titulo" id="misConcesionesTitulo">Mis concesiones</h2>
        <p class="conc-sub">Piezas que te llevaste a crédito. Abona en la tienda cuando quieras; no cuentan como compras.</p>
      </div>
      <div class="conc-debe${debe > 0 ? '' : ' al-corriente'}">
        <span>${debe > 0 ? 'Total que debes' : 'Estás al corriente'}</span>
        <strong>${_dineroMisConcesiones(debe)}</strong>
      </div>
    </div>
    <div class="conc-lista">
      ${lista.map(c => `
        <article class="conc-tarjeta${c.estado === 'pagada' ? ' pagada' : ''}">
          <header class="conc-tarjeta-cab">
            <div>
              <span class="conc-fecha">${_escMisConcesiones(_fechaMisConcesiones(c.fecha))}</span>
              ${c.folioVenta ? `<span class="conc-folio">Venta ${_escMisConcesiones(c.folioVenta)}</span>` : ''}
            </div>
            <span class="conc-estado">${c.estado === 'pagada' ? '✓ Pagada' : 'Abierta'}</span>
          </header>
          <ul class="conc-piezas">
            ${c.piezas.map(p => `<li><span>${_escMisConcesiones(p.nombre || 'Pieza')}</span><span>${_dineroMisConcesiones(p.precio)}</span></li>`).join('')}
          </ul>
          <dl class="conc-cifras">
            <div><dt>Total</dt><dd>${_dineroMisConcesiones(c.total)}</dd></div>
            <div><dt>Abonado</dt><dd>${_dineroMisConcesiones(c.pagado)}</dd></div>
            <div class="conc-falta"><dt>Te falta</dt><dd>${_dineroMisConcesiones(c.saldo)}</dd></div>
          </dl>
          <div class="conc-barra" role="progressbar" aria-label="Abonado" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${c.total ? Math.round(Math.min(1, c.pagado / c.total) * 100) : 0}">
            <span style="width:${c.total ? Math.min(100, (c.pagado / c.total) * 100) : 0}%"></span>
          </div>
          ${c.abonos.length ? `
            <details class="conc-abonos"${c.abonos.length <= 3 ? ' open' : ''}>
              <summary>Abonos (${c.abonos.length})</summary>
              <ul>
                ${c.abonos.map(a => `<li><span>${_escMisConcesiones(_fechaMisConcesiones(a.fecha))}${a.folioAbono ? ` · Folio ${_escMisConcesiones(a.folioAbono)}` : ''}</span><strong>${_dineroMisConcesiones(a.monto)}</strong></li>`).join('')}
              </ul>
            </details>` : '<p class="conc-sin-abonos">Todavía no tiene abonos.</p>'}
        </article>`).join('')}
    </div>`;
}

document.addEventListener('DOMContentLoaded', async () => {
  if (!document.getElementById('misConcesiones')) return;
  // La sesión llega un momento después de cargar la página.
  const inicio = Date.now();
  while (!_personaMisConcesiones() && Date.now() - inicio < 15000) await new Promise(r => setTimeout(r, 150));
  try {
    renderMisConcesiones(concesionesParaMostrar(await leerMisConcesiones(_personaMisConcesiones())));
  } catch (error) {
    // Sin concesiones legibles (red, reglas): la sección no aparece.
  }
});
