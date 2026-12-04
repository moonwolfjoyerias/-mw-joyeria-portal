// MW JOYERÍA — Historial congelado de mi-equipo (funciones puras, sin Firebase)
//
// Hasta noviembre de 2026 la fuente oficial de rangos y comisiones fue el
// árbol de "mi-equipo" (proyecto gala-mw-2026, arbolEquipo/team-tree-v2).
// Desde diciembre de 2026 se calcula con las ventas de BRILLO. Aquí se
// prepara una COPIA de ese árbol para guardarla en moonwolf-portal
// (Configuración → Historial de mi-equipo) y se compara contra el original.
//
// Campos que trae cada miembro en team-tree-v2 (revisado el 3 dic 2026,
// 645 miembros) y que SÍ se copian tal cual:
//   id                texto — clave del miembro (id del documento en la copia)
//   fullName          texto — nombre completo
//   clientCode        texto o null — "Membresía"
//   ticketNumber      texto — número de ticket
//   leaderId          texto o null — id de su líder directa
//   joinedAt          texto o null — fecha de ingreso
//   firstPurchaseAt   texto o null — fecha de primera compra
//   pointsHistory     { 'AAAA-MM': { p1, p2 } } — puntos por periodo de cada mes
//   manualRank        { 'AAAA-MM': 'plata'|'oro'|'diamante'|'corona' } — rango capturado a mano
//   commissionPaid    { 'AAAA-MM': true } — comisión marcada como pagada
//   portalPersonaId   texto — vínculo con la persona del portal
// Formato viejo (hoy ningún miembro lo usa, pero se copia y se suma si aparece):
//   pointsMonthKey, pointsP1, pointsP2
// Campo que NO se copia:
//   viewPassword      contraseña para ver su rama en mi-equipo
//   (ni ningún otro cuyo nombre parezca de contraseña o secreto, a cualquier nivel).
//
// Solo se guardan los meses hasta MES_LIMITE_HISTORIAL (incluido): desde
// diciembre de 2026 la fuente es BRILLO. En pointsHistory, manualRank y
// commissionPaid se quitan los meses posteriores (y pointsMonthKey/P1/P2 si
// son de un mes posterior). compararCopia también compara solo hasta ese mes.
(function (raiz) {

  const ES_CONTRASENA = /(password|passwd|contrase(n|ñ)a|secret|^pin$)/i;
  const MES = /^\d{4}-\d{2}$/;
  const MES_LIMITE_HISTORIAL = '2026-11';
  const CAMPOS_POR_MES = ['pointsHistory', 'manualRank', 'commissionPaid'];
  const dentroDelLimite = k => MES.test(k) && k <= MES_LIMITE_HISTORIAL;

  const num = v => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
  const fmt = n => Number(n).toLocaleString('es-MX');

  function sinContrasenas(valor) {
    if (Array.isArray(valor)) return valor.map(sinContrasenas);
    if (valor && typeof valor === 'object') {
      const limpio = {};
      Object.keys(valor).forEach(k => { if (!ES_CONTRASENA.test(k) && valor[k] !== undefined) limpio[k] = sinContrasenas(valor[k]); });
      return limpio;
    }
    return valor;
  }

  function tieneContrasena(valor) {
    if (Array.isArray(valor)) return valor.some(tieneContrasena);
    if (valor && typeof valor === 'object') return Object.keys(valor).some(k => ES_CONTRASENA.test(k) || tieneContrasena(valor[k]));
    return false;
  }

  // Puntos (P1 + P2) de un miembro por mes, igual que los lee js/arbol-datos.js.
  function puntosPorMes(m) {
    const r = {};
    const h = m && m.pointsHistory && typeof m.pointsHistory === 'object' ? m.pointsHistory : {};
    Object.keys(h).forEach(k => {
      if (!dentroDelLimite(k)) return;
      const p = h[k] || {};
      r[k] = num(p.p1) + num(p.p2);
    });
    if (m && m.pointsMonthKey && dentroDelLimite(m.pointsMonthKey) && !(m.pointsMonthKey in r)) {
      r[m.pointsMonthKey] = Math.floor(num(m.pointsP1)) + Math.floor(num(m.pointsP2));
    }
    return r;
  }

  function resumir(miembros) {
    const totalesPorMes = {};
    miembros.forEach(m => {
      const p = puntosPorMes(m);
      Object.keys(p).forEach(k => { totalesPorMes[k] = (totalesPorMes[k] || 0) + p[k]; });
    });
    const meses = Object.keys(totalesPorMes).sort();
    const ordenado = {};
    meses.forEach(k => { ordenado[k] = totalesPorMes[k]; });
    return { totalMiembros: miembros.length, meses, totalesPorMes: ordenado };
  }

  const validos = lista => (Array.isArray(lista) ? lista : []).filter(m => m && typeof m.id === 'string' && m.id);

  // Quita los meses posteriores al límite (sobre una copia ya limpia, no sobre el original).
  function hastaElLimite(m) {
    CAMPOS_POR_MES.forEach(c => {
      if (!m[c] || typeof m[c] !== 'object' || Array.isArray(m[c])) return;
      Object.keys(m[c]).forEach(k => { if (MES.test(k) && k > MES_LIMITE_HISTORIAL) delete m[c][k]; });
    });
    if (m.pointsMonthKey && MES.test(m.pointsMonthKey) && m.pointsMonthKey > MES_LIMITE_HISTORIAL) {
      delete m.pointsMonthKey; delete m.pointsP1; delete m.pointsP2;
    }
    return m;
  }

  // Meses posteriores al límite que trae un miembro (para detectar si se colaron en la copia).
  function mesesFueraDelLimite(m) {
    const s = new Set();
    CAMPOS_POR_MES.forEach(c => { if (m[c] && typeof m[c] === 'object') Object.keys(m[c]).forEach(k => { if (MES.test(k) && k > MES_LIMITE_HISTORIAL) s.add(k); }); });
    if (m.pointsMonthKey && MES.test(m.pointsMonthKey) && m.pointsMonthKey > MES_LIMITE_HISTORIAL) s.add(m.pointsMonthKey);
    return Array.from(s).sort();
  }

  // Un miembro como debe quedar en la copia (no modifica el que recibe).
  const comoSeCopia = m => hastaElLimite(sinContrasenas(m));

  // Texto con las claves ordenadas, para comparar objetos sin importar el orden.
  function textoEstable(v) {
    if (v === undefined) return 'undefined';
    if (Array.isArray(v)) return '[' + v.map(textoEstable).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + textoEstable(v[k])).join(',') + '}';
    return JSON.stringify(v);
  }

  // miembros: la lista tal cual viene de team-tree-v2 (JSON.parse de "value").
  function prepararCopiaMiEquipo(miembros) {
    const copia = validos(miembros).map(comoSeCopia);
    return { miembros: copia, resumen: resumir(copia) };
  }

  // original y copia: lista de miembros, o { miembros } (lo que regresa prepararCopiaMiEquipo).
  // Compara cada campo copiado de cada miembro (menos contraseñas y meses posteriores a
  // MES_LIMITE_HISTORIAL) y los totales por mes. Regresa la lista de diferencias; vacía = copia correcta.
  // La copia debe venir sin metadatos de guardado (copiaId): ver historial-mi-equipo-sync.js.
  function compararCopia(original, copia) {
    const lista = x => validos(Array.isArray(x) ? x : (x && x.miembros));
    const orig = lista(original), cop = lista(copia);
    const dif = [];
    const porIdCopia = new Map(cop.map(m => [m.id, m]));
    const idsOrig = new Set(orig.map(m => m.id));

    orig.forEach(m => {
      const c = porIdCopia.get(m.id);
      if (!c) { dif.push({ tipo: 'miembro_faltante', id: m.id, nombre: m.fullName || '', mensaje: `Falta en la copia: ${m.fullName || m.id}` }); return; }
      // Todos los campos copiados, tal como deben quedar: sin contraseñas y sin meses posteriores al límite.
      const esperado = comoSeCopia(m), guardado = comoSeCopia(c);
      const campos = Array.from(new Set(Object.keys(esperado).concat(Object.keys(guardado)))).sort();
      campos.forEach(campo => {
        if (textoEstable(esperado[campo]) !== textoEstable(guardado[campo])) {
          dif.push({ tipo: 'campo_distinto', id: m.id, campo, mensaje: `${m.fullName || m.id}: ${campo} distinto` });
        }
      });
    });
    cop.forEach(m => {
      if (!idsOrig.has(m.id)) dif.push({ tipo: 'miembro_sobrante', id: m.id, nombre: m.fullName || '', mensaje: `Está en la copia pero no en el original: ${m.fullName || m.id}` });
      const fuera = mesesFueraDelLimite(m);
      if (fuera.length) dif.push({ tipo: 'mes_fuera_del_limite', id: m.id, meses: fuera, mensaje: `La copia de ${m.fullName || m.id} trae meses posteriores a ${MES_LIMITE_HISTORIAL}: ${fuera.join(', ')}` });
      if (tieneContrasena(m)) dif.push({ tipo: 'contrasena_en_copia', id: m.id, mensaje: `La copia de ${m.fullName || m.id} trae un campo de contraseña` });
    });

    const ro = resumir(orig), rc = resumir(cop);
    if (ro.totalMiembros !== rc.totalMiembros) dif.push({ tipo: 'total_miembros_distinto', original: ro.totalMiembros, copia: rc.totalMiembros, mensaje: `Miembros: ${ro.totalMiembros} en el original y ${rc.totalMiembros} en la copia` });
    ro.meses.forEach(k => {
      if (!(k in rc.totalesPorMes)) dif.push({ tipo: 'mes_faltante', mes: k, mensaje: `Falta el mes ${k} en la copia` });
      else if (ro.totalesPorMes[k] !== rc.totalesPorMes[k]) dif.push({ tipo: 'total_distinto', mes: k, original: ro.totalesPorMes[k], copia: rc.totalesPorMes[k], mensaje: `${k}: ${fmt(ro.totalesPorMes[k])} puntos en el original y ${fmt(rc.totalesPorMes[k])} en la copia` });
    });
    rc.meses.forEach(k => { if (!(k in ro.totalesPorMes)) dif.push({ tipo: 'mes_sobrante', mes: k, mensaje: `El mes ${k} está en la copia pero no en el original` }); });
    return dif;
  }

  const api = { MES_LIMITE_HISTORIAL, prepararCopiaMiEquipo, compararCopia, resumirMiEquipo: resumir };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.HistorialMiEquipoModelo = api;

})(typeof window !== 'undefined' ? window : globalThis);
