// MW JOYERÍA — Historial de mi-equipo: guardar y leer la copia en moonwolf-portal
//
//   historialMiEquipo/copia                          → la copia VIGENTE:
//       copiaActual, copiaAnterior, fechaCopia, hechoPor {uid, nombre}, resumen, meta, verificacion
//   historialMiEquipoMiembros/{copiaId}__{idMiembro} → un documento por miembro y por copia
//
// Cada intento de copia tiene su propio copiaId, así que nunca se sobrescriben
// los miembros de otra copia. historialMiEquipo/copia solo cambia AL FINAL,
// cuando todos los lotes se escribieron y la relectura salió sin diferencias.
// Si algo falla antes, la copia anterior sigue vigente; los documentos a medias
// de ese intento se quedan (las reglas no permiten borrar) pero no cuentan,
// porque toda lectura usa solo los de copiaActual.
//
// De mi-equipo (gala-mw-2026) solo se lee: aquí no hay ninguna escritura hacia allá.
// Funciona en el navegador (window.HistorialMiEquipoSync) y en Node (pruebas).
(function (raiz) {

  const LOTE = 400;
  const COL_COPIA = 'historialMiEquipo';
  const DOC_COPIA = 'copia';
  const COL_MIEMBROS = 'historialMiEquipoMiembros';
  const SERVIDOR = { source: 'server' };

  // Id de cada intento de copia: fecha y hora (UTC) AAAAMMDD-HHMMSS + 8 caracteres al azar,
  // p. ej. 20261204-042603-3f9a1c2e, para que dos intentos nunca compartan id.
  // El azar sale de crypto.randomUUID(); si no existe, del id automático de Firestore.
  function nuevoCopiaId(db, cripto = raiz.crypto) {
    const iso = new Date().toISOString(); // 2026-12-04T04:26:03.123Z
    const fecha = iso.slice(0, 10).replace(/-/g, '') + '-' + iso.slice(11, 19).replace(/:/g, '');
    let sufijo;
    if (cripto && typeof cripto.randomUUID === 'function') sufijo = cripto.randomUUID().slice(0, 8);
    else if (db && typeof db.collection === 'function') sufijo = db.collection(COL_MIEMBROS).doc().id.slice(0, 8);
    else sufijo = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
    return `${fecha}-${sufijo}`;
  }
  const idDocMiembro = (copiaId, idMiembro) => `${copiaId}__${idMiembro}`;
  const sinMetadatos = d => { const x = Object.assign({}, d); delete x.copiaId; return x; };

  async function leerCopiaVigente(db) {
    const s = await db.collection(COL_COPIA).doc(DOC_COPIA).get(SERVIDOR);
    return s.exists ? s.data() : null;
  }

  // Miembros de una copia: solo los documentos cuyo id empieza con "{copiaId}__".
  async function leerMiembrosDeCopia(db, copiaId) {
    if (!copiaId) return [];
    const snap = await db.collection(COL_MIEMBROS).where('copiaId', '==', copiaId).get(SERVIDOR);
    return snap.docs.filter(d => d.id.startsWith(copiaId + '__')).map(d => sinMetadatos(d.data()));
  }

  // Regresa { ok, etapa, copiaId, resumen, diferencias, miembrosLeidos, error }.
  // etapa: 'leer' | 'lotes' | 'verificacion' | 'publicar' | 'listo'.
  async function guardarCopiaMiEquipo({ dbDestino, dbOrigen, modelo, hechoPor, marcaServidor, alAvanzar = () => {}, tamanoLote = LOTE, copiaId = nuevoCopiaId(dbDestino) }) {
    const M = modelo || raiz.HistorialMiEquipoModelo;
    const res = { ok: false, etapa: 'leer', copiaId, resumen: null, diferencias: [], miembrosLeidos: 0, error: null };
    const fallo = (etapa, error) => Object.assign(res, { etapa, error: error && error.message ? error.message : String(error || '') });

    // 1) Leer mi-equipo (solo lectura).
    let original, meta, anterior;
    try {
      alAvanzar({ etapa: 'leer' });
      const arbolEquipo = dbOrigen.collection('arbolEquipo');
      const [arbolSnap, metaSnap] = await Promise.all([arbolEquipo.doc('team-tree-v2').get(SERVIDOR), arbolEquipo.doc('team-tree-meta').get(SERVIDOR)]);
      if (!arbolSnap.exists) throw new Error('No existe arbolEquipo/team-tree-v2 en mi-equipo.');
      original = JSON.parse(arbolSnap.data().value || '[]');
      if (!Array.isArray(original)) throw new Error('El árbol de mi-equipo no tiene el formato esperado.');
      if (!original.length) throw new Error('El árbol de mi-equipo llegó vacío; no se guardó nada.');
      meta = metaSnap.exists ? metaSnap.data() : null;
      anterior = await leerCopiaVigente(dbDestino);
    } catch (e) {
      return fallo('leer', e);
    }

    // 2) Preparar (sin contraseñas, solo hasta el mes límite).
    const { miembros, resumen } = M.prepararCopiaMiEquipo(original);
    res.resumen = resumen;

    // 3) Escribir los miembros de ESTA copia, en lotes de máximo 400.
    const col = dbDestino.collection(COL_MIEMBROS);
    for (let i = 0; i < miembros.length; i += tamanoLote) {
      const parte = miembros.slice(i, i + tamanoLote);
      alAvanzar({ etapa: 'lotes', desde: i + 1, hasta: i + parte.length, total: miembros.length });
      try {
        const lote = dbDestino.batch();
        parte.forEach(m => lote.set(col.doc(idDocMiembro(copiaId, m.id)), Object.assign({}, m, { copiaId })));
        await lote.commit();
      } catch (e) {
        return fallo('lotes', e);
      }
    }

    // 4) Releer lo guardado y compararlo con el original.
    let leidos;
    try {
      alAvanzar({ etapa: 'verificacion' });
      leidos = await leerMiembrosDeCopia(dbDestino, copiaId);
    } catch (e) {
      return fallo('verificacion', e);
    }
    res.miembrosLeidos = leidos.length;
    res.diferencias = M.compararCopia(original, leidos);
    if (res.diferencias.length) return fallo('verificacion', `${res.diferencias.length} diferencias`);

    // 5) Solo ahora se publica como copia vigente.
    try {
      alAvanzar({ etapa: 'publicar' });
      await dbDestino.collection(COL_COPIA).doc(DOC_COPIA).set({
        copiaActual: copiaId,
        copiaAnterior: (anterior && anterior.copiaActual) || null,
        fechaCopia: marcaServidor(),
        hechoPor: { uid: (hechoPor && hechoPor.uid) || null, nombre: (hechoPor && hechoPor.nombre) || '' },
        resumen,
        meta,
        verificacion: { ok: true, miembrosLeidos: leidos.length, meses: resumen.meses.length }
      });
    } catch (e) {
      return fallo('publicar', e);
    }

    return Object.assign(res, { ok: true, etapa: 'listo' });
  }

  const api = { guardarCopiaMiEquipo, leerCopiaVigente, leerMiembrosDeCopia, idDocMiembro, nuevoCopiaId, LOTE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.HistorialMiEquipoSync = api;

})(typeof window !== 'undefined' ? window : globalThis);
