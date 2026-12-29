// MW JOYERÍA — "Mis certificados de garantía" en Mis compras (Emprendedora / Líder)
//
// BRILLO guarda un certificado (brilloGarantias/{folio}) cuando la e/l usa
// su primer cambio por garantía. Aquí solo se MUESTRA: lista de sus
// certificados y una ventana con cada cambio (qué regresó, qué se llevó,
// diferencia pagada). Lee SOLO los suyos (where cliente.personaId == la
// suya; ver firestore.rules). No cambia montos, compras ni Plan MW.
//
// vistaCertificado es copia de BRILLO src/venta/certificadoVista.ts
// (con conPersonal = false: aquí no se muestran nombres del personal) y
// con los textos de estado hablándole a ella ("Te queda 1 cambio").

const PIE_CERTIFICADO = 'La pieza que regresa por garantía se queda en tienda. Después del 2o cambio la garantía termina.';
const VACIO_CERTIFICADOS = 'Aquí verás tus certificados cuando uses un cambio por garantía. Tu certificado de papel es válido aunque no aparezca aquí.';

const _r2Cert = n => Math.round((Number(n) || 0) * 100) / 100;

function _piezaCert(p) {
  p = p || {};
  // valor = precio que se le aplicó a ella (precio emprendedora); precioEtiqueta = precio público.
  const publico = Number(p.precioEtiqueta) > 0 ? _r2Cert(p.precioEtiqueta) : null;
  return { nombre: String(p.nombre || 'Pieza'), detalle: [p.variante, p.codigo].filter(Boolean).join(' · '), valor: _r2Cert(p.valor), publico };
}

function certificadoTerminado(g) {
  return g.estado === 'terminada' || (Array.isArray(g.cambios) ? g.cambios.length : 0) >= 2;
}

function estadoCertificado(g) {
  return certificadoTerminado(g) ? 'Ya usaste tus 2 cambios' : 'Te queda 1 cambio';
}

function vistaCertificado(g) {
  const cambios = (Array.isArray(g.cambios) ? g.cambios : []).slice()
    .sort((a, b) => (Number(a.numero) || 0) - (Number(b.numero) || 0) || String(a.fecha || '').localeCompare(String(b.fecha || '')));
  return {
    titulo: `Certificado ${g.folio || g.id || ''}`.trim(),
    folio: String(g.folio || g.id || ''),
    terminado: certificadoTerminado(g),
    estado: estadoCertificado(g),
    valorCubre: _r2Cert(g.valorOriginal),
    cambios: cambios.map(c => ({
      titulo: Number(c.numero) === 1 ? '1er cambio' : '2o cambio',
      fecha: String(c.fecha || ''),
      folioVenta: String(c.folioVenta || ''),
      regreso: (Array.isArray(c.regresadas) && c.regresadas.length ? c.regresadas : [c.regresada]).map(_piezaCert),
      sellevo: (Array.isArray(c.nuevas) && c.nuevas.length ? c.nuevas : [c.nueva]).map(_piezaCert),
      diferencia: _r2Cert(c.diferencia)
    })),
    ultimoCambio: cambios.length ? String(cambios[cambios.length - 1].fecha || '') : null,
    pie: PIE_CERTIFICADO
  };
}

// Lista ordenada: el de cambio más reciente primero.
function certificadosParaMostrar(docs) {
  return (docs || []).filter(Boolean).map(vistaCertificado)
    .sort((a, b) => String(b.ultimoCambio || '').localeCompare(String(a.ultimoCambio || '')));
}

function _escCert(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
const _dineroCert = n => '$' + (Number(n) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function _fechaCert(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Mexico_City' });
}

function htmlCertificado(v) {
  const piezas = lista => `<ul class="cert-piezas">${lista.map(p => `<li><span>${_escCert(p.nombre)}${p.detalle ? ` <small>${_escCert(p.detalle)}</small>` : ''}</span><span class="cert-precios">${p.publico != null ? `<span>Precio público ${_dineroCert(p.publico)}</span>` : ''}<strong>Precio emprendedora ${_dineroCert(p.valor)}</strong></span></li>`).join('')}</ul>`;
  return `
    <button class="modal-close" data-close aria-label="Cerrar">&times;</button>
    <h3>${_escCert(v.titulo)}</h3>
    <span class="cert-estado${v.terminado ? ' terminado' : ''}">${_escCert(v.estado)}</span>
    <dl class="cert-datos"><div><dt>Valor que cubre la garantía</dt><dd>${_dineroCert(v.valorCubre)}</dd></div></dl>
    <ol class="cert-cambios">
      ${v.cambios.map(c => `
        <li>
          <p class="cert-cambio-titulo">${_escCert(c.titulo)} · ${_escCert(_fechaCert(c.fecha))}${c.folioVenta ? ` · Ticket ${_escCert(c.folioVenta)}` : ''}</p>
          <p class="cert-etiqueta">Regresaste</p>${piezas(c.regreso)}
          <p class="cert-etiqueta">Te llevaste</p>${piezas(c.sellevo)}
          <p class="cert-diferencia">Diferencia pagada <strong>${_dineroCert(c.diferencia)}</strong></p>
        </li>`).join('')}
    </ol>
    <p class="cert-pie">${_escCert(v.pie)}</p>`;
}

function renderMisCertificados(lista) {
  const caja = document.getElementById('misCertificados');
  if (!caja) return;
  caja.hidden = false;
  caja.innerHTML = `
    <h2 class="conc-titulo" id="misCertificadosTitulo">Mis certificados de garantía</h2>
    ${lista.length ? `<div class="cert-lista">${lista.map((v, i) => `
      <button type="button" class="cert-tarjeta" data-cert="${i}">
        <span class="cert-folio">${_escCert(v.titulo)}</span>
        <span class="cert-estado${v.terminado ? ' terminado' : ''}">${_escCert(v.estado)}</span>
        ${v.ultimoCambio ? `<span class="cert-fecha">Último cambio: ${_escCert(_fechaCert(v.ultimoCambio))}</span>` : ''}
        <span class="cert-ver">Ver certificado</span>
      </button>`).join('')}</div>`
      : `<p class="conc-sub">${_escCert(VACIO_CERTIFICADOS)}</p>`}`;
  caja.querySelectorAll('[data-cert]').forEach(b => b.addEventListener('click', () => abrirCertificado(lista[Number(b.dataset.cert)])));
}

function abrirCertificado(v) {
  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box || !v) return;
  box.innerHTML = htmlCertificado(v);
  box.classList.add('modal-box-wide', 'certificado-garantia');
  overlay.classList.add('open');
  const quitar = e => {
    if (e.target === overlay || (e.target.hasAttribute && e.target.hasAttribute('data-close'))) {
      box.classList.remove('modal-box-wide', 'certificado-garantia');
      overlay.removeEventListener('click', quitar);
    }
  };
  overlay.addEventListener('click', quitar);
}

function _personaMisCertificados() {
  const sesion = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
  return sesion && sesion.personaId ? String(sesion.personaId) : null;
}

async function leerMisCertificados(personaId) {
  if (typeof dbFirestore === 'undefined' || !dbFirestore || !personaId) return [];
  const snap = await dbFirestore.collection('brilloGarantias').where('cliente.personaId', '==', personaId).get();
  return snap.docs.map(d => ({ ...d.data(), id: d.id }));
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', async () => {
    if (!document.getElementById('misCertificados')) return;
    const inicio = Date.now();
    while (!_personaMisCertificados() && Date.now() - inicio < 15000) await new Promise(r => setTimeout(r, 150));
    try {
      renderMisCertificados(certificadosParaMostrar(await leerMisCertificados(_personaMisCertificados())));
    } catch (error) {
      // Sin red o sin permiso: se muestra el texto de "aún no tienes".
      renderMisCertificados([]);
    }
  });
}
