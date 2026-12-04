// MW JOYERÍA — Admin: Configuración → Historial de mi-equipo
//
// Guarda en moonwolf-portal una COPIA CONGELADA del árbol de mi-equipo
// (gala-mw-2026: arbolEquipo/team-tree-v2 y team-tree-meta), que fue la
// fuente oficial de rangos y comisiones hasta noviembre de 2026.
//
// Esta pantalla solo pinta y llama al guardado:
//   - js/historial-mi-equipo-modelo.js → qué se copia y cómo se compara (funciones puras)
//   - js/historial-mi-equipo-sync.js   → escribe la copia nueva aparte y solo la vuelve
//     vigente (historialMiEquipo/copia → copiaActual) si todos los lotes se
//     escribieron y la relectura salió sin diferencias.
// De gala-mw-2026 SOLO se lee. Nunca se escribe ni se borra nada allá.

let hmeTrabajando = false;
function hmeDbMiEquipo() {
  if (typeof firebase === 'undefined' || !firebase.apps) return null;
  const app = firebase.apps.find(a => a.name === 'mi-equipo'); // la abre js/arbol-datos.js
  return app ? app.firestore() : null;
}

function hmeFecha(ts) {
  const d = ts && typeof ts.toDate === 'function' ? ts.toDate() : (ts ? new Date(ts) : null);
  if (!d || Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-MX', { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// "Historial hasta noviembre 2026", a partir de MES_LIMITE_HISTORIAL del modelo.
function hmeLimiteTexto() {
  const k = (window.HistorialMiEquipoModelo && HistorialMiEquipoModelo.MES_LIMITE_HISTORIAL) || '2026-11';
  const [y, m] = k.split('-').map(Number);
  const nombre = new Date(y, m - 1, 1).toLocaleDateString('es-MX', { month: 'long' });
  return `Historial hasta ${nombre} ${y}`;
}

const hmeMes = k => (window.ArbolMW && typeof ArbolMW.etiquetaMes === 'function' ? ArbolMW.etiquetaMes(k) : k);
const hmeNum = n => Number(n || 0).toLocaleString('es-MX');
const hmeEsc = s => (typeof escapeHTMLPersonas === 'function' ? escapeHTMLPersonas(String(s ?? '')) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

async function renderSeccionHistorialMiEquipo() {
  const cont = document.getElementById('seccion-historialMiEquipo');
  if (!cont || hmeTrabajando) return;

  if (!dbFirestore) {
    cont.innerHTML = `
      <div class="cfg-card">
        <h3 class="cfg-card-title">Historial de mi-equipo</h3>
        <p class="cfg-card-sub">Esta sección necesita el portal conectado a Firebase; en modo demo no está disponible.</p>
      </div>`;
    return;
  }

  cont.innerHTML = `<div class="cfg-card"><h3 class="cfg-card-title">Historial de mi-equipo</h3><p class="cfg-card-sub">Cargando la copia guardada…</p></div>`;

  let copia = null, errorLectura = null;
  try {
    copia = await HistorialMiEquipoSync.leerCopiaVigente(dbFirestore);
  } catch (e) {
    errorLectura = e;
  }
  if (seccionActual !== 'historialMiEquipo') return;

  cont.innerHTML = `
    <div class="cfg-card">
      <h3 class="cfg-card-title">Historial de mi-equipo</h3>
      <p class="hme-limite">${hmeEsc(hmeLimiteTexto())}</p>
      <p class="cfg-card-sub">Hasta noviembre de 2026 los rangos y comisiones se calcularon con el árbol de mi-equipo. Desde diciembre se calculan con las ventas de BRILLO. Aquí se guarda una copia fija de ese árbol para consultarla después; el árbol original no se modifica.</p>

      ${errorLectura ? `<p class="hme-error">No se pudo leer la copia guardada: ${hmeEsc(errorLectura.message || errorLectura)}</p>` : ''}

      ${copia ? hmeBloqueCopia(copia) : (errorLectura ? '' : `<p class="hme-vacio">Todavía no se ha guardado ninguna copia.</p>`)}

      <div class="hme-acciones">
        <button class="btn btn-primary" id="hmeGuardarBtn" type="button">Guardar copia de mi-equipo</button>
        <span class="hme-estado" id="hmeEstado" role="status" aria-live="polite"></span>
      </div>
      <div id="hmeResultado"></div>

      <div class="cfg-disclosure">
        Se copian todos los datos de cada persona (nombre, membresía, líder, puntos por mes, rangos capturados a mano, comisiones pagadas y vínculo con el portal) <strong>excepto su contraseña de mi-equipo</strong>. Solo se guardan los meses hasta noviembre de 2026; diciembre en adelante ya se calcula con BRILLO y no se copia.
      </div>
    </div>
  `;

  document.getElementById('hmeGuardarBtn').addEventListener('click', () => {
    if (!copia) { hmeGuardarCopia(); return; }
    abrirAutorizacionAdmin({
      titulo: 'Reemplazar la copia de mi-equipo',
      peligrosa: true,
      mensaje: `Ya hay una copia guardada el <strong>${hmeEsc(hmeFecha(copia.fechaCopia))}</strong> por <strong>${hmeEsc((copia.hechoPor && copia.hechoPor.nombre) || '—')}</strong> (${hmeNum(copia.resumen && copia.resumen.totalMiembros)} miembros). Se va a reemplazar por lo que tiene mi-equipo hoy. La nueva solo queda vigente si se guarda completa y sin diferencias; si algo falla, sigue vigente la actual.`,
      onConfirmar: hmeGuardarCopia
    });
  });
}

function hmeBloqueCopia(copia) {
  const r = copia.resumen || { meses: [], totalesPorMes: {} };
  const v = copia.verificacion;
  const total = (r.meses || []).reduce((s, k) => s + Number(r.totalesPorMes[k] || 0), 0);
  return `
    <dl class="hme-datos">
      <div><dt>Fecha de la copia</dt><dd>${hmeEsc(hmeFecha(copia.fechaCopia))}</dd></div>
      <div><dt>Hecha por</dt><dd>${hmeEsc((copia.hechoPor && copia.hechoPor.nombre) || '—')}</dd></div>
      <div><dt>Miembros</dt><dd>${hmeNum(r.totalMiembros)}</dd></div>
      <div><dt>Verificación</dt><dd>${v && v.ok ? '<span class="hme-ok">Verificada</span>' : '—'}</dd></div>
    </dl>
    <div class="catalog-table-wrap cfg-tabla-wrap hme-tabla">
      <table class="catalog-table">
        <thead><tr><th>Mes</th><th class="hme-num">Puntos (P1 + P2)</th></tr></thead>
        <tbody>
          ${(r.meses || []).map(k => `<tr><td>${hmeEsc(hmeMes(k))}</td><td class="hme-num">${hmeNum(r.totalesPorMes[k])}</td></tr>`).join('') || '<tr><td colspan="2">Sin puntos registrados.</td></tr>'}
        </tbody>
        ${(r.meses || []).length ? `<tfoot><tr><th>Total</th><th class="hme-num">${hmeNum(total)}</th></tr></tfoot>` : ''}
      </table>
    </div>
  `;
}

function hmeEstado(texto) {
  const el = document.getElementById('hmeEstado');
  if (el) el.textContent = texto;
}

function hmeTextoAvance(a) {
  if (a.etapa === 'leer') return 'Leyendo mi-equipo…';
  if (a.etapa === 'lotes') return `Guardando miembros ${hmeNum(a.desde)}–${hmeNum(a.hasta)} de ${hmeNum(a.total)}…`;
  if (a.etapa === 'verificacion') return 'Verificando la copia…';
  if (a.etapa === 'publicar') return 'Dejando la copia como vigente…';
  return '';
}

const HME_ETAPA_FALLO = {
  leer: 'No se pudo leer mi-equipo',
  lotes: 'Falló la escritura de un lote de miembros',
  verificacion: 'La copia guardada no coincide con mi-equipo',
  publicar: 'No se pudo dejar la copia como vigente'
};

async function hmeGuardarCopia() {
  if (hmeTrabajando) return;
  const btn = document.getElementById('hmeGuardarBtn');
  const resultado = document.getElementById('hmeResultado');
  const dbOrigen = hmeDbMiEquipo();
  if (!window.HistorialMiEquipoModelo || !window.HistorialMiEquipoSync || !dbOrigen) {
    resultado.innerHTML = `<p class="hme-error">No se pudo abrir la conexión con mi-equipo. Recarga la página e inténtalo de nuevo.</p>`;
    return;
  }

  // La copia vigente antes de empezar (para el aviso si la nueva no se completa).
  let vigente = null;
  try { vigente = await HistorialMiEquipoSync.leerCopiaVigente(dbFirestore); } catch (_) { /* se avisa sin fecha */ }

  hmeTrabajando = true;
  if (btn) btn.disabled = true;
  resultado.innerHTML = '';

  let r;
  try {
    r = await HistorialMiEquipoSync.guardarCopiaMiEquipo({
      dbDestino: dbFirestore,
      dbOrigen,
      modelo: HistorialMiEquipoModelo,
      hechoPor: { uid: authFirebase && authFirebase.currentUser ? authFirebase.currentUser.uid : null, nombre: ADMIN_IDENTIDAD.usuarioNombre || '' },
      marcaServidor: () => firebase.firestore.FieldValue.serverTimestamp(),
      alAvanzar: a => hmeEstado(hmeTextoAvance(a))
    });
  } catch (e) {
    r = { ok: false, etapa: 'publicar', error: e && e.message ? e.message : String(e), diferencias: [] };
  }

  // La bitácora no debe cambiar el resultado de la copia.
  try {
    if (typeof registrarAuditoriaAdmin === 'function') {
      registrarAuditoriaAdmin({
        modulo: 'configuracion',
        accion: r.ok ? 'guardar_historial_mi_equipo' : 'guardar_historial_mi_equipo_fallido',
        descripcion: r.ok
          ? `Copia de mi-equipo guardada y verificada: ${r.miembrosLeidos} miembros, ${r.resumen.meses.length} meses (${r.copiaId})`
          : `No se completó la copia de mi-equipo (${r.copiaId || 'sin id'}): ${HME_ETAPA_FALLO[r.etapa] || r.etapa}${r.error ? ` — ${r.error}` : ''}`
      });
    }
  } catch (_) { /* sin bitácora */ }

  hmeTrabajando = false;
  await renderSeccionHistorialMiEquipo();
  const res = document.getElementById('hmeResultado');
  if (!res) return;

  if (r.ok) {
    res.innerHTML = `<p class="hme-verificada">Copia verificada: ${hmeNum(r.miembrosLeidos)} miembros, ${hmeNum(r.resumen.meses.length)} meses.</p>`;
    return;
  }

  const sigue = vigente
    ? `No se completó la copia nueva; sigue vigente la del ${hmeFecha(vigente.fechaCopia)}`
    : 'No se completó la copia nueva; todavía no hay ninguna copia vigente';
  const sinPunto = t => String(t || '').replace(/\.+$/, '');
  const difs = r.diferencias || [];
  res.innerHTML = `
    <div class="hme-diferencias">
      <strong>${hmeEsc(sigue)}</strong>
      <p>${hmeEsc(HME_ETAPA_FALLO[r.etapa] || 'Algo falló')}${r.etapa !== 'verificacion' && r.error ? `: ${hmeEsc(sinPunto(r.error))}` : ''}.</p>
      ${difs.length ? `
        <p>${hmeNum(difs.length)} diferencia${difs.length === 1 ? '' : 's'}:</p>
        <ul>${difs.slice(0, 200).map(d => `<li>${hmeEsc(d.mensaje)}</li>`).join('')}</ul>
        ${difs.length > 200 ? `<p>… y ${hmeNum(difs.length - 200)} más.</p>` : ''}` : ''}
    </div>`;
}
