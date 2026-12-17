// MW JOYERÍA — Catálogo público (catalogo-publico.html). Antes vivía en un
// <script> dentro de la página; aquí entra al paquete de la página en el
// mismo orden (ver scripts/build.mjs).

// Antes este bloque traía un arreglo fijo CATALOGO_PUBLICO con 8
// piezas inventadas (sin conexión al catálogo real) — ver misma
// razón documentada en js/colecciones.js. Ahora se llena, tras
// esperar catalogoRepoListo, con el mismo catálogo real (variantes
// por color/talla) que usan Staff/Encargado/Admin/Emprendedora/
// Líder. Nunca muestra el código interno del producto (columna "ID
// del producto" solo visible para Staff/Encargado/Admin).
let CATALOGO_PUBLICO = [];

const filtro = {
  materiales: new Set(),
  categorias: new Set(),
  coloresOro: new Set(),
  talla: ''
};

function normalizarImagenPublico(producto) {
  const imagen = fotoPrincipalProducto(producto);
  if (!imagen) return 'assets/images/isotipo-morado.webp';
  if (imagen.startsWith('../assets/')) return imagen.slice(3);
  return imagen;
}

// true si la foto principal no es una foto real (vacía, o la ruta
// del logo MW que trae la semilla de ejemplo) — mismo criterio que
// esFotoGenericaProducto en js/catalogo.js.
function esFotoGenericaPublico(producto) {
  const imagen = fotoPrincipalProducto(producto);
  return !imagen || /isotipo-morado\.(?:png|webp)/.test(imagen);
}

function escapeHTMLPublico(texto) {
  return String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function categoriasDisponibles() {
  const set = new Set();
  CATALOGO_PUBLICO.forEach((p) => {
    if (filtro.materiales.size > 0 && !filtro.materiales.has(p.material)) return;
    if (p.categoria) set.add(p.categoria);
  });
  return Array.from(set).sort();
}

function renderFiltroMateriales() {
  const wrap = document.getElementById('filterMateriales');
  if (!wrap) return;
  wrap.innerHTML = MATERIALES_STAFF.map(m => `
    <label class="filter-option">
      <input type="checkbox" value="${m.key}" data-filter="material">
      ${m.label}
    </label>
  `).join('');
  wrap.querySelectorAll('input').forEach(cb => cb.addEventListener('change', (e) => {
    const val = e.target.value;
    if (e.target.checked) filtro.materiales.add(val); else filtro.materiales.delete(val);
    renderFiltroCategorias();
    toggleOroGroups();
    aplicarFiltros();
  }));
}

function renderFiltroCategorias() {
  const wrap = document.getElementById('filterCategorias');
  if (!wrap) return;
  const cats = categoriasDisponibles();
  const validos = valoresFiltroCategorias(cats);
  filtro.categorias.forEach(c => { if (!validos.includes(c)) filtro.categorias.delete(c); });
  wrap.innerHTML = cats.map(c => `
    <label class="filter-option">
      <input type="checkbox" value="${escapeHTMLPublico(c)}" data-filter="categoria" ${filtro.categorias.has(c) ? 'checked' : ''}>
      ${escapeHTMLPublico(c)}
    </label>
    ${c === 'Dijes' ? htmlFiltroSubcategoriasDijes(filtro.categorias, escapeHTMLPublico) : ''}
  `).join('');
  wrap.querySelectorAll('input').forEach(cb => cb.addEventListener('change', (e) => {
    if (e.target.checked) filtro.categorias.add(e.target.value); else filtro.categorias.delete(e.target.value);
    aplicarFiltros();
  }));
}

function renderFiltroColorOro() {
  const wrap = document.getElementById('filterColorOro');
  if (!wrap) return;
  wrap.innerHTML = COLORES_ORO_STAFF.map(c => `
    <label class="filter-option">
      <input type="checkbox" value="${c}" data-filter="colorOro">
      ${c}
    </label>
  `).join('');
  wrap.querySelectorAll('input').forEach(cb => cb.addEventListener('change', (e) => {
    if (e.target.checked) filtro.coloresOro.add(e.target.value); else filtro.coloresOro.delete(e.target.value);
    aplicarFiltros();
  }));
}

function renderFiltroTalla() {
  const select = document.getElementById('filterTalla');
  if (!select) return;
  const tallas = new Set();
  CATALOGO_PUBLICO.forEach((p) => {
    (variantesDisponibles(p) || []).forEach((v) => { if (v.talla) tallas.add(v.talla); });
  });
  const listaTallas = Array.from(tallas).sort();
  select.innerHTML = '<option value="">Todas</option>' + listaTallas.map(t => `<option value="${escapeHTMLPublico(t)}">${escapeHTMLPublico(t)}</option>`).join('');
  select.addEventListener('change', (e) => {
    filtro.talla = e.target.value;
    aplicarFiltros();
  });
}

function toggleOroGroups() {
  const showOro = filtro.materiales.size === 0 || filtro.materiales.has('oro-laminado');
  document.querySelectorAll('.filter-group.conditional').forEach(group => {
    group.classList.toggle('visible', showOro);
  });
}

function limpiarFiltros() {
  filtro.materiales.clear();
  filtro.categorias.clear();
  filtro.coloresOro.clear();
  filtro.talla = '';
  document.querySelectorAll('.filter-panel input[type="checkbox"]').forEach(cb => cb.checked = false);
  const tallaSelect = document.getElementById('filterTalla');
  if (tallaSelect) tallaSelect.value = '';
  renderFiltroCategorias();
  toggleOroGroups();
  aplicarFiltros();
}

function productoCoincideFiltro(p) {
  if (!productoDisponible(p)) return false;
  if (filtro.materiales.size > 0 && !filtro.materiales.has(p.material)) return false;
  if (!productoEnCategoriasFiltro(p, filtro.categorias)) return false;
  if (filtro.coloresOro.size > 0 && !filtro.coloresOro.has(p.colorOro)) return false;
  if (!filtro.talla) return true;
  return variantesDisponibles(p).some((v) => v.talla === filtro.talla);
}

function aplicarFiltros() {
  const resultado = CATALOGO_PUBLICO.filter(productoCoincideFiltro);
  const firma = JSON.stringify([[...filtro.materiales], [...filtro.categorias], [...filtro.coloresOro], filtro.talla || '']);
  renderProductos(ordenarProductosMasRecientes(resultado), firma);
}

let paginasPublico = null;
function renderProductos(todos, firma) {
  const grid = document.getElementById('catalogGrid');
  const count = document.getElementById('resultCount');
  if (!grid) return;
  if (count) count.textContent = `${todos.length} pieza${todos.length === 1 ? '' : 's'}`;
  if (!paginasPublico) paginasPublico = crearPaginasCatalogo({ grid, alCambiar: aplicarFiltros });
  const productos = paginasPublico.cortar(todos, firma);
  paginasPublico.pintar(todos.length);

  if (productos.length === 0) {
    if (mostrarFalloCargaCatalogo(grid, count)) return;
    grid.innerHTML = `<div class="catalog-empty">${textoSinPiezasCatalogo(CATALOGO_PUBLICO.length, 'No hay piezas que coincidan con estos filtros.')}</div>`;
    return;
  }

  grid.innerHTML = productos.map((p, indice) => {
    const variantes = variantesDisponibles(p);
    const meta = [p.colorOro, etiquetaCategoriaProducto(p), ...variantes.map(etiquetaVariante)].filter(Boolean).join(' · ');
    const foto = normalizarImagenPublico(p);
    // Tocar la foto la abre en grande (ver abrirImagenEnGrande en
    // js/dom-utils.js), ya en tamaño completo.
    const zoom = esFotoGenericaPublico(p) ? '' : `data-zoom="${escapeHTMLPublico(foto)}"`;
    return `
    <article class="catalog-product-card">
      <div class="cp-photo">
        <img src="${foto}" loading="${indice < 6 ? 'eager' : 'lazy'}"${indice < 6 ? ' fetchpriority="high"' : ''} decoding="async" alt="${escapeHTMLPublico(p.nombre)}" class="${esFotoGenericaPublico(p) ? 'foto-generica' : ''}" ${zoom}>
      </div>
      <div class="cp-body">
        <h4>${escapeHTMLPublico(p.nombre)}</h4>
        <div class="cp-meta">${escapeHTMLPublico(meta) || '&nbsp;'}</div>
        <div class="cp-price">
          <span class="price-emprendedora">$${p.precioEtiqueta} MXN</span>
        </div>
      </div>
    </article>
  `;
  }).join('');
  wirearZoomFotos(grid);
}

document.addEventListener('DOMContentLoaded', async () => {
  if (typeof catalogoRepoListo !== 'undefined') await catalogoRepoListo;
  // Solo lo que se muestra en catálogo (premium); lo demás es solo de tienda.
  CATALOGO_PUBLICO = (typeof obtenerCatalogoStaffStorage === 'function' ? obtenerCatalogoStaffStorage() : []).filter(p => p.mostrarEnCatalogo !== false);

  renderFiltroMateriales();
  renderFiltroCategorias();
  renderFiltroColorOro();
  renderFiltroTalla();
  toggleOroGroups();
  aplicarFiltros();

  const clearBtn = document.getElementById('clearFiltersBtn');
  if (clearBtn) clearBtn.addEventListener('click', limpiarFiltros);
});
