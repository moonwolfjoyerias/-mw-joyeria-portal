// Saldo a favor de la emprendedora/líder.
// - Siempre que tenga saldo, se ve arriba en su portal (junto a la campana).
// - Lo puede usar al pagar un pedido (en la ventana de pago) o en sus
//   apartados (desde este mismo aviso). Ella solo lo PIDE: el equipo lo
//   confirma en BRILLO y en ese momento se le descuenta (brilloSaldos solo
//   lo escribe el equipo interno).

let MI_SALDO_FAVOR = 0;
const _escuchasSaldoFavor = [];

/** Avisa cada vez que cambia su saldo (y una vez de inmediato). */
function alCambiarMiSaldoFavor(fn) {
  _escuchasSaldoFavor.push(fn);
  try { fn(MI_SALDO_FAVOR); } catch (e) { /* noop */ }
}

function textoSaldoFavor(n) {
  const v = Math.round(Number(n || 0) * 100) / 100;
  return `$${v.toLocaleString('es-MX', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

function _escSaldo(t) {
  return String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function _pintarChipSaldoFavor() {
  const cont = document.querySelector('.portal-header-actions');
  if (!cont) return;
  let chip = document.getElementById('chipSaldoFavor');
  if (!(MI_SALDO_FAVOR > 0)) { if (chip) chip.remove(); return; }
  if (!chip) {
    chip = document.createElement('button');
    chip.type = 'button';
    chip.id = 'chipSaldoFavor';
    chip.className = 'chip-saldo-favor';
    chip.addEventListener('click', abrirSaldoFavorEL);
    cont.insertBefore(chip, cont.firstChild);
  }
  chip.innerHTML = `<span>Saldo a favor</span><strong>${textoSaldoFavor(MI_SALDO_FAVOR)}</strong>`;
  chip.setAttribute('aria-label', `Tienes ${textoSaldoFavor(MI_SALDO_FAVOR)} de saldo a favor`);
}

/** Lo que le falta pagar en un apartado abierto (depósito o piezas). */
function _faltaEnVentana(v) {
  if (v.estado === 'pendiente_deposito') {
    if (typeof depositoFaltanteVentana === 'function') return depositoFaltanteVentana(v);
    return Number(v.categoria === 'foranea' ? 200 : 50) - Number(v.depositoApartadoDisponible || 0);
  }
  return (v.apartados || []).filter(p => p.estado === 'activa')
    .reduce((s, p) => s + (Number(p.saldo) || 0), 0);
}

async function abrirSaldoFavorEL() {
  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');
  if (!overlay || !box) return;
  const personaId = typeof obtenerIdPersonaActualPortal === 'function' ? obtenerIdPersonaActualPortal() : '';
  box.innerHTML = `
    <button class="modal-close" data-cerrar-saldo aria-label="Cerrar">&times;</button>
    <h3>Tu saldo a favor</h3>
    <p class="saldo-favor-grande">${textoSaldoFavor(MI_SALDO_FAVOR)}</p>
    <p class="modal-sub">Úsalo para pagar lo que quieras: al pagar un pedido, marca <strong>"Usar mi saldo a favor"</strong>; o úsalo en tu apartado aquí abajo. El equipo lo confirma y en ese momento se descuenta.</p>
    <div id="saldoFavorApartados"><p class="modal-sub">Buscando tus apartados…</p></div>`;
  overlay.classList.add('open');
  box.querySelector('[data-cerrar-saldo]').addEventListener('click', () => overlay.classList.remove('open'));
  const lista = box.querySelector('#saldoFavorApartados');
  try {
    const s = await dbFirestore.collection('ventanasApartado').where('usuarioId', '==', personaId).get();
    const abiertas = s.docs.map(d => ({ id: d.id, ...d.data() }))
      .filter(v => v.estado === 'pendiente_deposito' || v.estado === 'activa')
      .map(v => ({ v, falta: Math.max(0, Math.round(_faltaEnVentana(v) * 100) / 100) }))
      .filter(x => x.falta > 0);
    if (!abiertas.length) { lista.innerHTML = '<p class="modal-sub">No tienes apartados con pagos pendientes.</p>'; return; }
    lista.innerHTML = abiertas.map(({ v, falta }, i) => {
      const monto = Math.min(MI_SALDO_FAVOR, falta);
      const para = v.estado === 'pendiente_deposito' ? 'deposito' : 'liquidar';
      const pedido = v.solicitudSaldo && Number(v.solicitudSaldo.monto) > 0;
      const piezas = (v.apartados || []).filter(p => p.estado !== 'cancelada').length;
      return `
        <div class="saldo-favor-apartado">
          <div>
            <strong>${para === 'deposito' ? 'Depósito de tu apartado' : 'Liquidar tu apartado'}</strong>
            <span class="modal-sub">${piezas} pieza${piezas === 1 ? '' : 's'} · falta ${textoSaldoFavor(falta)}</span>
          </div>
          ${pedido
            ? `<span class="modal-sub">Ya pediste usar ${textoSaldoFavor(v.solicitudSaldo.monto)}: el equipo lo está revisando.</span>`
            : `<button type="button" class="btn btn-primary" data-usar-saldo="${i}">Usar ${textoSaldoFavor(monto)}</button>`}
        </div>`;
    }).join('');
    lista.querySelectorAll('[data-usar-saldo]').forEach(btn => btn.addEventListener('click', async () => {
      const { v, falta } = abiertas[Number(btn.getAttribute('data-usar-saldo'))];
      const monto = Math.round(Math.min(MI_SALDO_FAVOR, falta) * 100) / 100;
      const para = v.estado === 'pendiente_deposito' ? 'deposito' : 'liquidar';
      btn.disabled = true;
      btn.textContent = 'Enviando…';
      try {
        await dbFirestore.collection('ventanasApartado').doc(v.id).update({ solicitudSaldo: { monto, para, en: new Date().toISOString() } });
        if (typeof agregarNotificacion === 'function') {
          agregarNotificacion({
            texto: `${v.usuarioNombre || 'Una emprendedora'} pidió usar ${textoSaldoFavor(monto)} de su saldo a favor para ${para === 'deposito' ? 'el depósito de su apartado' : 'liquidar su apartado'}.`,
            link: 'staff-apartados.html', rolDestino: 'staff', origen: 'emprendedora_lider'
          });
        }
        btn.outerHTML = `<span class="modal-sub">Listo: el equipo confirmará el uso de ${textoSaldoFavor(monto)} de tu saldo.</span>`;
      } catch (e) {
        btn.disabled = false;
        btn.textContent = `Usar ${textoSaldoFavor(monto)}`;
        if (typeof mostrarToast === 'function') mostrarToast('No se pudo enviar. Revisa tu conexión e inténtalo otra vez.');
      }
    }));
  } catch (e) {
    lista.innerHTML = '<p class="modal-sub">No se pudieron leer tus apartados. Revisa tu conexión.</p>';
  }
}

let _saldoFavorIniciado = false;
function iniciarSaldoFavorEL() {
  if (_saldoFavorIniciado || typeof dbFirestore === 'undefined' || !dbFirestore) return;
  const sesion = typeof obtenerSesionActiva === 'function' ? obtenerSesionActiva() : null;
  if (!sesion || sesion.tipo !== 'persona' || !sesion.personaId) return;
  _saldoFavorIniciado = true;
  dbFirestore.collection('brilloSaldos').doc(sesion.personaId).onSnapshot(d => {
    MI_SALDO_FAVOR = Math.round((Number(d.exists ? d.data().saldo : 0) || 0) * 100) / 100;
    _pintarChipSaldoFavor();
    _escuchasSaldoFavor.forEach(fn => { try { fn(MI_SALDO_FAVOR); } catch (e) { /* noop */ } });
  }, () => {});
}

// La sesión de Firebase llega después de cargar la página: se intenta hasta tenerla.
(function esperarSesionSaldoFavor(intentos) {
  iniciarSaldoFavorEL();
  if (!_saldoFavorIniciado && intentos > 0) setTimeout(() => esperarSesionSaldoFavor(intentos - 1), 500);
})(40);
document.addEventListener('DOMContentLoaded', _pintarChipSaldoFavor);
