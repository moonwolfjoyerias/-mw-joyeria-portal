// MW JOYERÍA — Admin: Configuración → Historial de mi-equipo
//
// Guarda en moonwolf-portal una COPIA CONGELADA del árbol de mi-equipo
// (gala-mw-2026: arbolEquipo/team-tree-v2 y team-tree-meta), que fue la
// fuente oficial de rangos y comisiones hasta noviembre de 2026.
//
//   historialMiEquipo/copia                → fechaCopia, hechoPor, resumen, meta, verificacion
//   historialMiEquipoMiembros/{id miembro} → un documento por miembro (sin contraseñas)
//
// De gala-mw-2026 SOLO se lee (.get). Nunca se escribe ni se borra nada allá.
// Las reglas no permiten borrar en estas colecciones: al reemplazar una copia
// los documentos se sobrescriben, y cada uno lleva el copiaId de la copia a la
// que pertenece (si alguien desaparece del árbol, su documento viejo se queda
// pero no cuenta para la copia vigente).
// Las funciones puras están en js/historial-mi-equipo-modelo.js.

const HME_LOTE = 400;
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
    const s = await dbFirestore.collection('historialMiEquipo').doc('copia').get();
    copia = s.exists ? s.data() : null;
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
      mensaje: `Ya hay una copia guardada el <strong>${hmeEsc(hmeFecha(copia.fechaCopia))}</strong> por <strong>${hmeEsc((copia.hechoPor && copia.hechoPor.nombre) || '—')}</strong> (${hmeNum(copia.resumen && copia.resumen.totalMiembros)} miembros). Se va a reemplazar por lo que tiene mi-equipo hoy. La copia anterior no se podrá recuperar.`,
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
      <div><dt>Verificación</dt><dd>${v ? (v.ok ? '<span class="hme-ok">Verificada</span>' : `<span class="hme-mal">${hmeNum(v.diferencias)} diferencia${v.diferencias === 1 ? '' : 's'}</span>`) : '—'}</dd></div>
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

async function hmeGuardarCopia() {
  if (hmeTrabajando) return;
  const btn = document.getElementById('hmeGuardarBtn');
  const resultado = document.getElementById('hmeResultado');
  const M = window.HistorialMiEquipoModelo;
  const dbOrigen = hmeDbMiEquipo();
  if (!M || !dbOrigen) {
    resultado.innerHTML = `<p class="hme-error">No se pudo abrir la conexión con mi-equipo. Recarga la página e inténtalo de nuevo.</p>`;
    return;
  }

  hmeTrabajando = true;
  if (btn) btn.disabled = true;
  resultado.innerHTML = '';

  try {
    // 1) Leer mi-equipo (solo lectura).
    hmeEstado('Leyendo mi-equipo…');
    const [arbolSnap, metaSnap] = await Promise.all([
      dbOrigen.collection('arbolEquipo').doc('team-tree-v2').get({ source: 'server' }),
      dbOrigen.collection('arbolEquipo').doc('team-tree-meta').get({ source: 'server' })
    ]);
    if (!arbolSnap.exists) throw new Error('No existe arbolEquipo/team-tree-v2 en mi-equipo.');
    const original = JSON.parse(arbolSnap.data().value || '[]');
    if (!Array.isArray(original) || !original.length) throw new Error('El árbol de mi-equipo llegó vacío; no se guardó nada.');
    const meta = metaSnap.exists ? metaSnap.data() : null;

    // 2) Preparar la copia (sin contraseñas).
    const { miembros, resumen } = M.prepararCopiaMiEquipo(original);
    const copiaId = new Date().toISOString();

    // 3) Escribir los miembros en lotes de máximo 400.
    const col = dbFirestore.collection('historialMiEquipoMiembros');
    for (let i = 0; i < miembros.length; i += HME_LOTE) {
      hmeEstado(`Guardando miembros ${hmeNum(i + 1)}–${hmeNum(Math.min(i + HME_LOTE, miembros.length))} de ${hmeNum(miembros.length)}…`);
      const lote = dbFirestore.batch();
      miembros.slice(i, i + HME_LOTE).forEach(m => lote.set(col.doc(m.id), Object.assign({}, m, { copiaId })));
      await lote.commit();
    }

    // 4) El documento principal va al final: solo aparece cuando los miembros ya están.
    const uid = authFirebase && authFirebase.currentUser ? authFirebase.currentUser.uid : null;
    const ref = dbFirestore.collection('historialMiEquipo').doc('copia');
    await ref.set({
      fechaCopia: firebase.firestore.FieldValue.serverTimestamp(),
      hechoPor: { uid, nombre: ADMIN_IDENTIDAD.usuarioNombre || '' },
      resumen,
      meta,
      copiaId,
      verificacion: null
    });

    // 5) Volver a leer lo guardado y compararlo con el original.
    hmeEstado('Verificando la copia…');
    const [leidosSnap, copiaSnap] = await Promise.all([
      col.get({ source: 'server' }),
      ref.get({ source: 'server' })
    ]);
    const leidos = leidosSnap.docs.map(d => d.data()).filter(d => d.copiaId === copiaId).map(d => { const x = Object.assign({}, d); delete x.copiaId; return x; });
    const anteriores = leidosSnap.size - leidos.length;
    const diferencias = M.compararCopia(original, leidos);
    const guardado = copiaSnap.data() || {};
    if (JSON.stringify(guardado.resumen) !== JSON.stringify(M.resumirMiEquipo(leidos))) {
      diferencias.push({ tipo: 'resumen_distinto', mensaje: 'El resumen guardado no coincide con los miembros leídos.' });
    }
    await ref.update({ verificacion: { ok: diferencias.length === 0, diferencias: diferencias.length, miembrosLeidos: leidos.length } });

    // La bitácora no debe hacer parecer que la copia falló: ya está guardada.
    try {
      if (typeof registrarAuditoriaAdmin === 'function') {
        registrarAuditoriaAdmin({
          modulo: 'configuracion',
          accion: 'guardar_historial_mi_equipo',
          descripcion: `Copia de mi-equipo guardada: ${resumen.totalMiembros} miembros, ${resumen.meses.length} meses${diferencias.length ? `, ${diferencias.length} diferencias` : ', verificada'}`
        });
      }
    } catch (e) { /* sin bitácora, la copia sigue siendo válida */ }

    hmeTrabajando = false;
    await renderSeccionHistorialMiEquipo();
    const res = document.getElementById('hmeResultado');
    if (!res) return;
    if (!diferencias.length) {
      res.innerHTML = `<p class="hme-verificada">Copia verificada: ${hmeNum(leidos.length)} miembros, ${hmeNum(resumen.meses.length)} meses.${anteriores ? ` <span>(${hmeNum(anteriores)} documento${anteriores === 1 ? '' : 's'} de copias anteriores se conservan aparte y no cuentan.)</span>` : ''}</p>`;
    } else {
      res.innerHTML = `
        <div class="hme-diferencias">
          <strong>La copia no coincide con mi-equipo (${hmeNum(diferencias.length)} diferencia${diferencias.length === 1 ? '' : 's'}):</strong>
          <ul>${diferencias.slice(0, 200).map(d => `<li>${hmeEsc(d.mensaje)}</li>`).join('')}</ul>
          ${diferencias.length > 200 ? `<p>… y ${hmeNum(diferencias.length - 200)} más.</p>` : ''}
        </div>`;
    }
  } catch (e) {
    hmeTrabajando = false;
    // Se vuelve a pintar para mostrar lo que de verdad quedó guardado.
    try { await renderSeccionHistorialMiEquipo(); } catch (_) { /* se queda la pantalla como estaba */ }
    hmeEstado('');
    const b = document.getElementById('hmeGuardarBtn');
    if (b) b.disabled = false;
    const res = document.getElementById('hmeResultado');
    if (res) res.innerHTML = `<p class="hme-error">No se pudo guardar la copia: ${hmeEsc(e && e.message ? e.message : e)}</p>`;
  } finally {
    hmeTrabajando = false;
  }
}
