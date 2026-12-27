// Alertas de seguridad (registro y aviso, NO bloquean nada): las escriben las
// Cloud Functions en brilloAlertasSeguridad; Administración las revisa en BRILLO.
// - stock_sin_movimiento: cambió la existencia de una variante y no hay un
//   brilloMovimientosStock de ese producto/variante en los últimos 2 minutos.
// - arbol_sospechoso: alguien que no es Admin cambió los puntos de más de 3
//   personas, o subió los puntos de alguien más de 20,000, en brilloArbol/arbol.
// Aquí solo van los cálculos (para probarlos sin Firebase).

const VENTANA_MOVIMIENTO_MS = 2 * 60 * 1000;
const MAX_PERSONAS_CAMBIADAS = 3;
const MAX_SUBIDA_PUNTOS = 20000;
const HISTORIAL_ARBOL = 60;

/** Variantes cuya existencia cambió: [{ varianteId, antes, despues }]. */
function cambiosDeStock(antes, despues) {
  const previas = new Map((Array.isArray(antes && antes.variantes) ? antes.variantes : []).map(v => [String(v.id), Number(v.stock) || 0]));
  const cambios = [];
  for (const v of Array.isArray(despues && despues.variantes) ? despues.variantes : []) {
    const id = String(v.id);
    if (!previas.has(id)) continue; // variante nueva: no es un cambio de existencia
    const a = previas.get(id);
    const d = Number(v.stock) || 0;
    if (a !== d) cambios.push({ varianteId: id, antes: a, despues: d });
  }
  return cambios;
}

/** ¿Hay un movimiento de esa variante en los últimos 2 minutos? */
function hayMovimientoReciente(movimientos, varianteId, ahoraMs) {
  return movimientos.some(m => String(m.varianteId) === String(varianteId)
    && Date.parse(m.fecha) >= ahoraMs - VENTANA_MOVIMIENTO_MS && Date.parse(m.fecha) <= ahoraMs + VENTANA_MOVIMIENTO_MS);
}

function leerArbol(doc) {
  try {
    const lista = JSON.parse(String(doc && doc.value || '[]'));
    return Array.isArray(lista) ? lista : [];
  } catch (e) {
    return [];
  }
}

const puntos = p => (p && Number(p.p1) || 0) + (p && Number(p.p2) || 0);

/**
 * Qué puntos cambiaron entre dos versiones del árbol: una fila por persona y
 * mes con { id, nombre, mes, antes, despues }.
 */
function cambiosDePuntos(antesDoc, despuesDoc) {
  const antes = new Map(leerArbol(antesDoc).map(m => [String(m.id), m]));
  const cambios = [];
  for (const m of leerArbol(despuesDoc)) {
    const previo = antes.get(String(m.id));
    const hAntes = (previo && previo.pointsHistory) || {};
    const hDespues = m.pointsHistory || {};
    for (const mes of new Set([...Object.keys(hAntes), ...Object.keys(hDespues)])) {
      const a = puntos(hAntes[mes]);
      const d = puntos(hDespues[mes]);
      if (a !== d) cambios.push({ id: String(m.id), nombre: String(m.fullName || ''), mes, antes: a, despues: d });
    }
  }
  return cambios;
}

/** null = nada sospechoso; si no, el motivo y el detalle para la alerta. */
function revisarArbol(antesDoc, despuesDoc, esAdmin) {
  if (esAdmin) return null;
  const cambios = cambiosDePuntos(antesDoc, despuesDoc);
  const personas = new Set(cambios.map(c => c.id));
  const subidas = cambios.filter(c => c.despues - c.antes > MAX_SUBIDA_PUNTOS);
  const motivos = [];
  if (personas.size > MAX_PERSONAS_CAMBIADAS) motivos.push(`cambió los puntos de ${personas.size} personas`);
  if (subidas.length) motivos.push(`subió más de 20,000 puntos a ${subidas.map(s => s.nombre || s.id).join(', ')}`);
  if (!motivos.length) return null;
  return { motivo: motivos.join('; '), personasCambiadas: personas.size, cambios: cambios.slice(0, 50) };
}

module.exports = { VENTANA_MOVIMIENTO_MS, HISTORIAL_ARBOL, cambiosDeStock, hayMovimientoReciente, cambiosDePuntos, revisarArbol };
