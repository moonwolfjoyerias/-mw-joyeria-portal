// MW JOYERÍA — Catálogo Staff
//
// Permite:
// - Ver productos
// - Agregar productos
// - Editar productos
// - Eliminar productos
// - Modificar existencia
// - Subir imágenes en modo demo
// - Registrar qué empleado hizo cada modificación
//
// ⚠️ TEMPORAL:
// localStorage simula la base de datos.
// En Fase 3 será reemplazado por Firestore.

let catalogoStaff = [];
let accionPendiente = null;
let galeriaTemporal = [];
let variantesTemporal = [];
// Foto propia de cada variante (sin límite de variantes): las que se ven en el
// formulario y las que se subieron en esta edición (se guardan al confirmar).
let fotosPropiasTemporal = {};
let fotosPropiasNuevas = {};
let productoEditandoId = null;
const CATALOGO_GALERIA_MAX_FOTOS = 5;
const CATALOGO_GALERIA_TAMANO_MAX = 700000; // suma de caracteres base64 de la galería — ver nota en catalogo-firestore-sync.js (1 doc por producto, límite ~1MB)

const LOG_KEY = 'mw_staff_catalogo_logs';

document.addEventListener('DOMContentLoaded', async () => {

  await cargarCatalogo();

  renderFiltros();

  renderCatalogo();

  inicializarEventos();

});


// ============================================================
// CARGAR / GUARDAR — FASE 2 (Firebase): delega en
// js/catalogo-firestore-sync.js (catalogoRepoListo/guardarCatalogoRepo),
// que ya resuelve Firestore vs. localStorage.
// ============================================================

async function cargarCatalogo() {
  await catalogoRepoListo;
  catalogoStaff = CATALOGO_CACHE.map(migrarProductoAVariantes);
  // Una sola vez: productos de antes de fechaAlta (ver completarFechaAltaCatalogo).
  if (completarFechaAltaCatalogo(catalogoStaff)) guardarCatalogo();
}


function guardarCatalogo() {
  guardarCatalogoRepo(catalogoStaff); // async, sin esperar — la UI ya refleja el cambio en memoria
}


// ============================================================
// EVENTOS
// ============================================================

function inicializarEventos() {

  window.MWEscaner?.conectarBuscador('searchInput');
  window.MWDondePieza?.instalar();

  const addBtn = document.getElementById('agregarProductoBtn');

  if (addBtn) {
    addBtn.addEventListener('click', () => {
      abrirModalProducto();
    });
  }


  const search = document.getElementById('searchInput');

  if (search) {
    search.addEventListener('input', renderCatalogo);
  }


  const material = document.getElementById('filterMaterial');

  if (material) {
    material.addEventListener('change', renderCatalogo);
  }


  const categoria = document.getElementById('filterCategoria');

  if (categoria) {
    categoria.addEventListener('change', renderCatalogo);
  }


  const estado = document.getElementById('filterEstado');

  if (estado) {
    estado.addEventListener('change', renderCatalogo);
  }


  const overlay = document.getElementById('modalOverlay');

  if (overlay) {

    overlay.addEventListener('click', (e) => {

      if (e.target === overlay) {
        cerrarModal();
      }

    });

  }

}


// ============================================================
// FILTROS
// ============================================================

function renderFiltros() {

  const material = document.getElementById('filterMaterial');

  if (material) {

    material.innerHTML =
      `<option value="">Todos los materiales</option>` +
      MATERIALES_STAFF.map(m =>
        `<option value="${m.key}">${m.label}</option>`
      ).join('');

  }


  const categoria = document.getElementById('filterCategoria');

  if (categoria) {

    categoria.innerHTML =
      `<option value="">Todas las categorías</option>` +
      opcionesFiltroCategoriasSelect(CATEGORIAS_STAFF);

  }

}


// ============================================================
// RENDER DEL CATÁLOGO
// ============================================================

function renderCatalogo() {

  const grid = document.getElementById('catalogGrid');

  if (!grid) return;

  actualizarResumenCatalogo();


  const search =
    document.getElementById('searchInput')?.value
      .toLowerCase()
      .trim() || '';


  const material =
    document.getElementById('filterMaterial')?.value || '';


  const categoria =
    document.getElementById('filterCategoria')?.value || '';


  const estado =
    document.getElementById('filterEstado')?.value || '';


  // Lo más nuevo hasta arriba (ver ordenarProductosMasRecientes).
  const filtrados = ordenarProductosMasRecientes(catalogoStaff).filter(p => {

    if (
      search &&
      !p.nombre.toLowerCase().includes(search) &&
      !String(p.nombreNoem || '').toLowerCase().includes(search) &&
      !p.descripcion.toLowerCase().includes(search) &&
      !codigosProducto(p).join(' ').toLowerCase().includes(search) &&
      !(p.id || '').toLowerCase().includes(search) &&
      !(p.codigo || '').toLowerCase().includes(search) &&
      !(p.categoria || '').toLowerCase().includes(search)
    ) {
      return false;
    }


    if (material && p.material !== material) {
      return false;
    }


    if (categoria && !productoEnCategoriaFiltro(p, categoria)) {
      return false;
    }


    if (estado === 'disponible' && stockTotalProducto(p) <= 0) {
      return false;
    }


    if (estado === 'agotado' && stockTotalProducto(p) > 0) {
      return false;
    }


    return true;

  });

  // Vista "Catálogo" o "Inventario e incompletos", y solo la página de 24 que toca.
  const vista = window.MWVistasCatalogo
    ? MWVistasCatalogo.preparar(grid, filtrados, [search, material, categoria, estado].join('|'), renderCatalogo)
    : { todos: filtrados, pagina: filtrados };
  const productos = vista.todos;


  const count = document.getElementById('resultCount');

  if (count) {
    count.textContent =
      `${productos.length} producto${productos.length === 1 ? '' : 's'}`;
  }


  if (!productos.length) {
    grid.innerHTML = `
      <tr>
        <td colspan="10" class="catalog-empty-cell">
          <strong>No encontramos productos</strong>
          <span>Prueba con otros filtros o agrega un nuevo artículo.</span>
        </td>
      </tr>
    `;

    return;
  }


  grid.innerHTML = vista.pagina.map(renderProducto).join('');

  wirearZoomFotos(grid);


  grid.querySelectorAll('[data-editar]').forEach(btn => {

    btn.addEventListener('click', () => {

      const id = btn.dataset.editar;

      solicitarAutorizacion(
        'editar',
        id
      );

    });

  });


  grid.querySelectorAll('[data-eliminar]').forEach(btn => {

    btn.addEventListener('click', () => {

      const id = btn.dataset.eliminar;

      solicitarAutorizacion(
        'eliminar',
        id
      );

    });

  });


  grid.querySelectorAll('[data-stock]').forEach(btn => {

    btn.addEventListener('click', () => {

      const id = btn.dataset.stock;

      solicitarAutorizacion(
        'stock',
        id
      );

    });

  });

}

function actualizarResumenCatalogo() {
  // Solo lo que está en el catálogo (lo de solo tienda va en "Inventario e incompletos").
  const enCatalogoResumen = window.MWVistasCatalogo ? catalogoStaff.filter(MWVistasCatalogo.enCatalogo) : catalogoStaff;
  const total = enCatalogoResumen.length;
  const disponibles = enCatalogoResumen.filter(productoDisponible).length;
  const oro = enCatalogoResumen.filter(producto => producto.material === 'oro-laminado').length;
  const promedio = total
    ? enCatalogoResumen.reduce((suma, producto) => suma + Number(producto.precioEtiqueta || 0), 0) / total
    : 0;

  const valores = {
    totalProductos: total,
    productosDisponibles: disponibles,
    productosOro: oro,
    precioPromedio: `$${formatearPrecio(promedio)}`
  };

  Object.entries(valores).forEach(([id, valor]) => {
    const elemento = document.getElementById(id);
    if (elemento) elemento.textContent = valor;
  });
}


// ============================================================
// TARJETA DEL PRODUCTO
// ============================================================

function renderProducto(p) {

  const material =
    MATERIALES_STAFF.find(m => m.key === p.material)?.label ||
    p.material ||
    '';


  const stockTotal = stockTotalProducto(p);

  let stockClass = 'stock-ok';
  let stockText = `${stockTotal} piezas`;

  if (stockTotal <= 0) {

    stockClass = 'stock-empty';
    stockText = 'Agotado';

  } else if (stockTotal <= 5) {

    stockClass = 'stock-low';

  }


  const imagen = normalizarImagenProducto(p);
  const disponibilidad = stockTotal > 0 ? 'Disponible' : 'Agotado';
  const variantesTxt = p.variantes.map(v => `${etiquetaVariante(v)} (${v.stock})`).join(' · ') || 'Sin variantes';
  const colorTalla = p.colorOro ? `${p.colorOro} · ${variantesTxt}` : variantesTxt;

  return `
    <tr>
      <td><span class="catalog-product-id">${escapeHTML(p.codigo || p.id)}</span>${p.mostrarEnCatalogo === false ? '<small class="chip-solo-tienda">Solo en tienda</small>' : ''}${window.MWVistasCatalogo ? MWVistasCatalogo.chipFaltantes(p) : ''}</td>
      <td>
        <div class="catalog-product-cell">
          <img src="${imagen}" alt="${escapeHTML(p.nombre)}" ${/isotipo-morado\.png/.test(imagen) ? '' : `data-zoom="${escapeAttribute(imagen)}" data-zoom-alt="${escapeAttribute(p.nombre)}"`}>
          <strong>${escapeHTML(p.nombre)}</strong>
        </div>
      </td>
      <td><span class="catalog-description">${escapeHTML(p.descripcion || 'Sin descripción')}</span></td>
      <td>${escapeHTML(etiquetaCategoriaProducto(p) || 'Sin categoría')}</td>
      <td>${escapeHTML(material)}</td>
      <td>${escapeHTML(colorTalla)}</td>
      <td><strong>$${formatearPrecio(p.precioEtiqueta)} MXN</strong></td>
      <td>
        <strong>${p.descuento || 0}%</strong>
        <div class="catalog-description">$${formatearPrecio(calcularPrecioEmprendedora(p.precioEtiqueta, p.descuento))} MXN emprendedora</div>
      </td>
      <td><span class="catalog-stock ${stockClass}">${stockText}<small>${disponibilidad}</small></span></td>
      <td>
        <div class="catalog-actions">
          <button class="action-btn primary-action" data-editar="${p.id}"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 20h4L18 10l-4-4L4 16v4z"/><path d="M13 7l4 4"/></svg></span> Editar</button>
          <button class="action-btn detail-action" data-stock="${p.id}"><span>◇</span> Existencia</button>
          <button class="action-btn whatsapp-action" data-compartir="${p.id}"><span class="icon-inline"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2z"/></svg></span> Compartir por WhatsApp</button>
          <button class="action-btn danger-action" data-eliminar="${p.id}"><span>×</span> Eliminar</button>
        </div>
      </td>
    </tr>
  `;

}


// ============================================================
// MODAL DE PRODUCTO
// ============================================================

function abrirModalProducto(producto = null) {

  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');

  if (!overlay || !box) return;

  // El formulario de producto necesita más ancho que el resto de
  // modales de esta página (variantes en fila) — el modificador se
  // quita en cerrarModal() para no afectar a los demás.
  box.classList.add('modal-box-wide');

  fotosProcesando = [];
  fotosPropiasTemporal = {};
  fotosPropiasNuevas = {};
  productoEditandoId = producto ? producto.id : null;

  const editando = !!producto;


  galeriaTemporal = producto ? migrarProductoAVariantes(producto).galeria.map(f => ({ ...f })) : [];
  variantesTemporal = producto?.variantes?.length
    ? producto.variantes.map(v => ({ ...v }))
    : [crearVarianteProducto()];

  const materialInicial = producto?.material || MATERIALES_STAFF[0].key;
  const descuentoInicial = producto?.descuento ?? descuentoSugerido(materialInicial);
  const esOtroDescuento = ![60, 40, 30, 0].includes(Number(descuentoInicial));


  box.innerHTML = `

    <button
      class="modal-close"
      data-close
    >
      ×
    </button>


    <div class="auth-icon">
      ${editando ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 20h4L18 10l-4-4L4 16v4z"/><path d="M13 7l4 4"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 5v14M5 12h14"/></svg>'}
    </div>


    <h3>
      ${editando ? 'Editar producto' : 'Agregar producto'}
    </h3>


    <p class="modal-sub">

      ${editando
        ? 'Modifica la información del artículo.'
        : 'Agrega un nuevo artículo al catálogo de MW Joyería.'
      }

    </p>


    <div class="product-gallery-upload">

      <div class="product-gallery-grid" id="galeriaGrid"></div>


      <div class="image-upload-info">

        <strong>Fotos del artículo</strong>

        <label class="upload-image-btn">

          <span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 8.5A1.5 1.5 0 015.5 7H8l1.2-1.8a1.5 1.5 0 011.25-.7h3.1a1.5 1.5 0 011.25.7L16 7h2.5A1.5 1.5 0 0120 8.5v9A1.5 1.5 0 0118.5 19h-13A1.5 1.5 0 014 17.5v-9z"/><circle cx="12" cy="13" r="3.4"/></svg></span>

          Agregar foto

          <input
            type="file"
            id="productoGaleriaInput"
            accept="image/*"
            multiple
            hidden
          >

        </label>

        <small>
          JPG, PNG o WEBP · Máximo ${CATALOGO_GALERIA_MAX_FOTOS} fotos en la galería · Cada variante puede elegir una o subir su propia foto (sin límite)
        </small>

      </div>

    </div>


    <div class="form-grid">

      <div class="form-field full">

        <label>Nombre público * <small>(el que ven las clientas)</small></label>

        <input
          id="productoNombre"
          type="text"
          placeholder="Ej. Anillo de corazón"
          value="${escapeAttribute(producto?.nombre || '')}"
        >

      </div>

      <div class="form-field full">
        <label>Nombre NOEM * <small>(interno, no lo ven las clientas)</small></label>
        <input id="productoNombreNoem" type="text" placeholder="Ej. AA AM 27 MZ" value="${escapeAttribute(producto?.nombreNoem || (producto?.grupoAronium !== undefined ? producto?.nombre || '' : ''))}">
      </div>


      <div class="form-field full">

        <label>Descripción *</label>

        <textarea
          id="productoDescripcion"
          rows="3"
          placeholder="Describe el artículo..."
        >${escapeHTML(producto?.descripcion || '')}</textarea>

      </div>


      <div class="form-field">

        <label>Material *</label>

        <select id="productoMaterial">

          ${MATERIALES_STAFF.map(m => `
            <option
              value="${m.key}"
              ${producto?.material === m.key ? 'selected' : ''}
            >
              ${m.label}
            </option>
          `).join('')}

        </select>

      </div>


      <div class="form-field">

        <label>Categoría *</label>

        <select id="productoCategoria">

          ${CATEGORIAS_STAFF.map(c => `
            <option
              value="${c}"
              ${producto?.categoria === c ? 'selected' : ''}
            >
              ${c}
            </option>
          `).join('')}

        </select>

      </div>
${htmlCampoSubcategoriaDije(producto)}


      <div class="form-field">

        <label>Color de oro</label>

        <select id="productoColorOro">
          <option value="">Sin color</option>
          ${COLORES_ORO_STAFF.map(c => `<option value="${c}" ${producto?.colorOro === c ? 'selected' : ''}>${c}</option>`).join('')}
        </select>

      </div>


      <div class="form-field">

        <label>Código del producto *</label>

        <input id="productoCodigo" type="text" placeholder="Ej. AN-045" value="${escapeAttribute(producto?.codigo || '')}">

        <small class="field-help">Solo lo ven Staff, Encargado y Admin (columna "ID del producto") — nunca Emprendedora/Líder.</small>

      </div>

      <div class="form-field">
        <label>Códigos adicionales</label>
        <input id="productoCodigosExtra" type="text" placeholder="Ej. AX-1234, ANIX0001" value="${escapeAttribute((producto?.codigosExtra || []).join(', '))}">
        <small class="field-help">Otras etiquetas del mismo artículo, separadas por coma. Cualquiera lo encuentra en la caja.</small>
      </div>

      <div class="form-field full">
        <label class="check-catalogo"><input type="checkbox" id="productoMostrarEnCatalogo" ${producto?.mostrarEnCatalogo === false ? '' : 'checked'}> Mostrar en el catálogo de Emprendedoras/Líderes (pieza premium)</label>
        <small class="field-help">Si la quitas, la pieza sigue a la venta en la joyería (Productos de BRILLO), pero no aparece en el catálogo.</small>
      </div>




      <div class="form-field full">

        <label>Variantes (color de piedra / talla y existencia) *</label>

        <div id="variantesLista"></div>

        <button type="button" class="btn btn-outline" id="agregarVarianteBtn" style="width:100%;margin-top:8px;">+ Agregar variante</button>

        <small class="field-help">
          Una fila por cada combinación real de color de piedra/zirconia y talla en inventario (el color de oro ya se captura arriba, a nivel del artículo completo). Si el artículo no tiene color de piedra o talla, deja esos campos vacíos — solo captura la existencia. Esta cantidad solo es visible para Staff, Encargado y Admin.
        </small>

      </div>


      <div class="form-field">

        <label>Precio etiqueta *</label>

        <input
          id="productoPrecioEtiqueta"
          type="number"
          min="0"
          step="1"
          value="${producto?.precioEtiqueta ?? ''}"
        >

        <small class="field-help">
          El precio que aparece en todos los catálogos.
        </small>

      </div>


      <div class="form-field">

        <label>Descuento</label>

        <select id="productoDescuentoSelect">
          <option value="60" ${!esOtroDescuento && descuentoInicial === 60 ? 'selected' : ''}>60%</option>
          <option value="40" ${!esOtroDescuento && descuentoInicial === 40 ? 'selected' : ''}>40%</option>
          <option value="30" ${!esOtroDescuento && descuentoInicial === 30 ? 'selected' : ''}>30%</option>
          <option value="otro" ${esOtroDescuento ? 'selected' : ''}>Otro</option>
          <option value="0" ${!esOtroDescuento && descuentoInicial === 0 ? 'selected' : ''}>No aplica</option>
        </select>

        <input
          id="productoDescuentoOtro"
          type="number"
          min="0"
          max="100"
          step="1"
          placeholder="% de descuento"
          value="${esOtroDescuento ? descuentoInicial : ''}"
          style="margin-top:8px;${esOtroDescuento ? '' : 'display:none;'}"
        >

        <small class="field-help">
          Se sugiere según el material, pero puedes cambiarlo.
        </small>

      </div>

    </div>


    <div class="modal-note">

      <strong>Importante:</strong>
      al guardar este producto se solicitará nuevamente
      la autenticación del empleado que realizó el cambio.

    </div>


    <button
      class="btn btn-primary"
      id="guardarProductoBtn"
      style="width:100%;"
    >

      ${editando ? 'Guardar cambios' : 'Agregar al catálogo'}

    </button>

  `;


  overlay.classList.add('open');
  // Cámara para escanear el QR de la etiqueta (js/escaner-qr.js).
  window.MWEscaner?.conectarCodigoProducto({ catalogo: () => catalogoStaff, idEditando: producto?.id });

  renderGaleriaTemporal();
  renderVariantesTemporal();

  document
    .getElementById('agregarVarianteBtn')
    ?.addEventListener('click', () => {
      variantesTemporal.push(crearVarianteProducto());
      renderVariantesTemporal();
    });


  document
    .getElementById('productoGaleriaInput')
    ?.addEventListener('change', manejarGaleria);

  conectarCampoSubcategoriaDije();
  conectarColorOroSegunMaterial();


  document
    .getElementById('productoMaterial')
    ?.addEventListener('change', (e) => {

      const select = document.getElementById('productoDescuentoSelect');
      const otro = document.getElementById('productoDescuentoOtro');
      if (!select) return;

      select.value = String(descuentoSugerido(e.target.value));
      if (otro) { otro.style.display = 'none'; otro.value = ''; }

    });


  document
    .getElementById('productoDescuentoSelect')
    ?.addEventListener('change', (e) => {

      const otro = document.getElementById('productoDescuentoOtro');
      if (!otro) return;

      if (e.target.value === 'otro') {
        otro.style.display = '';
        otro.focus();
      } else {
        otro.style.display = 'none';
        otro.value = '';
      }

    });


  document
    .getElementById('guardarProductoBtn')
    ?.addEventListener('click', async () => {

      if (fotosProcesando.length) await Promise.all(fotosProcesando);

      const datos = obtenerDatosProducto(producto?.id);

      if (!datos) return;


      cerrarModal();


      // Toda modificación requiere autenticación
      solicitarAutorizacion(
        editando ? 'guardar-edicion' : 'agregar',
        producto?.id || null,
        datos
      );

    });


  box.querySelector('[data-close]')
    ?.addEventListener('click', cerrarModal);

}


// ============================================================
// REPETIDOR DE VARIANTES (color de piedra / talla / existencia / foto)
// ============================================================

function renderVariantesTemporal() {
  // Al editar: trae la foto propia que ya tenía cada variante (una vez).
  if (productoEditandoId && typeof cargarFotoPropiaVariante === 'function') {
    const pid = productoEditandoId;
    variantesTemporal.filter(v => v.fotoId === 'propia' && fotosPropiasTemporal[v.id] === undefined).forEach(v => {
      fotosPropiasTemporal[v.id] = '';
      cargarFotoPropiaVariante(pid, v.id).then(src => {
        if (src && productoEditandoId === pid && !fotosPropiasNuevas[v.id]) { fotosPropiasTemporal[v.id] = src; renderVariantesTemporal(); }
      }).catch(() => {});
    });
  }

  const cont = document.getElementById('variantesLista');
  if (!cont) return;

  cont.innerHTML = variantesTemporal.map((v, i) => `
    <div class="variante-row" data-variante-row="${v.id}">
      <span class="variante-numero">Variante ${i + 1}</span>
      <div class="variante-campos">
        <div class="variante-field">
          <label>Color</label>
          <input class="variante-color" type="text" placeholder="Ej. Azul (opcional)" data-campo="color" data-id="${v.id}" value="${escapeAttribute(v.color || '')}">
        </div>
        <div class="variante-field">
          <label>Talla</label>
          <input class="variante-talla" type="text" placeholder="Opcional" data-campo="talla" data-id="${v.id}" value="${escapeAttribute(v.talla)}">
        </div>
        <div class="variante-field">
          <label>Código propio</label>
          <input class="variante-codigo" type="text" placeholder="Opcional" data-campo="codigo" data-id="${v.id}" value="${escapeAttribute(v.codigo || '')}">
        </div>
        <div class="variante-field variante-field-stock">
          <label>Existencia</label>
          <input class="variante-stock" type="number" min="0" step="1" placeholder="0" data-campo="stock" data-id="${v.id}" value="${v.stock}">
        </div>
        <button type="button" class="variante-quitar" data-quitar-variante="${v.id}" title="Quitar variante">× Eliminar</button>
      </div>
      <div class="variante-foto-picker">
        <span class="variante-foto-picker-label">Foto de esta variante:</span>
        ${galeriaTemporal.length ? `
          <button type="button" class="variante-foto-thumb ${!v.fotoId ? 'selected' : ''}" data-elegir-foto="" data-variante-id="${v.id}" title="Usar la foto principal del producto">
            <img src="${galeriaTemporal[0].src}" alt="">
          </button>
          ${galeriaTemporal.map(f => `
            <button type="button" class="variante-foto-thumb ${v.fotoId === f.id ? 'selected' : ''}" data-elegir-foto="${f.id}" data-variante-id="${v.id}" title="Usar esta foto para la variante">
              <img src="${f.src}" alt="">
            </button>
          `).join('')}
        ` : ''}
        ${fotosPropiasTemporal[v.id] || v.fotoId === 'propia' ? `
          <button type="button" class="variante-foto-thumb ${v.fotoId === 'propia' ? 'selected' : ''}" data-elegir-foto="propia" data-variante-id="${v.id}" title="Foto propia de esta variante">
            ${fotosPropiasTemporal[v.id] ? `<img src="${fotosPropiasTemporal[v.id]}" alt="">` : '<span class="variante-foto-cargando">…</span>'}
          </button>
        ` : ''}
        <label class="variante-foto-subir" title="Subir una foto solo para esta variante (sin límite de variantes)">
          ${fotosPropiasTemporal[v.id] ? 'Cambiar foto propia' : '+ Foto propia'}
          <input type="file" accept="image/*" hidden data-subir-foto-variante="${v.id}">
        </label>
      </div>
    </div>
  `).join('');

  cont.querySelectorAll('[data-campo]').forEach(input => {
    input.addEventListener('input', (e) => {
      const variante = variantesTemporal.find(v => v.id === e.target.dataset.id);
      if (!variante) return;
      const campo = e.target.dataset.campo;
      variante[campo] = campo === 'stock' ? e.target.value : e.target.value.trim();
    });
  });

  cont.querySelectorAll('[data-quitar-variante]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (variantesTemporal.length <= 1) {
        mostrarToast('El producto debe tener al menos una variante.');
        return;
      }
      variantesTemporal = variantesTemporal.filter(v => v.id !== btn.dataset.quitarVariante);
      renderVariantesTemporal();
    });
  });

  cont.querySelectorAll('[data-elegir-foto]').forEach(btn => {
    btn.addEventListener('click', () => {
      const variante = variantesTemporal.find(v => v.id === btn.dataset.varianteId);
      if (!variante) return;
      variante.fotoId = btn.dataset.elegirFoto || null;
      renderVariantesTemporal();
    });
  });

  cont.querySelectorAll('[data-subir-foto-variante]').forEach(input => {
    input.addEventListener('change', (e) => {
      const archivo = e.target.files && e.target.files[0];
      const varianteId = e.target.dataset.subirFotoVariante;
      e.target.value = '';
      if (!archivo) return;
      if (!archivo.type.startsWith('image/')) { mostrarToast('Ese archivo no es una imagen.'); return; }
      const tarea = (async () => {
        try {
          const src = await comprimirImagenAProductoDataURL(archivo);
          const variante = variantesTemporal.find(v => v.id === varianteId);
          if (!variante) return;
          fotosPropiasTemporal[varianteId] = src;
          fotosPropiasNuevas[varianteId] = src;
          variante.fotoId = 'propia';
          renderVariantesTemporal();
        } catch (error) {
          mostrarToast('No se pudo procesar la imagen.');
        }
      })();
      fotosProcesando.push(tarea);
      tarea.finally(() => { fotosProcesando = fotosProcesando.filter(t => t !== tarea); });
    });
  });

}


// ============================================================
// GALERÍA DE FOTOS
// ============================================================

// BUG-04 (ya corregido para la foto única, mismo criterio aquí):
// comprimir cada foto es async (comprimirImagenAProductoDataURL) pero
// nada impedía dar clic en "Guardar" ANTES de que terminaran — se
// guardaba la galería incompleta. fotosProcesando guarda un arreglo de
// esas promesas (puede haber varias fotos subiéndose a la vez) para
// que el botón de Guardar las espere todas si hace falta.
let fotosProcesando = [];

function renderGaleriaTemporal() {

  const cont = document.getElementById('galeriaGrid');
  if (!cont) return;

  if (!galeriaTemporal.length) {
    cont.innerHTML = `<div class="gallery-thumb gallery-thumb-empty"><img src="../../assets/images/isotipo-morado.png" alt=""></div>`;
    return;
  }

  cont.innerHTML = galeriaTemporal.map(f => `
    <div class="gallery-thumb">
      <img src="${f.src}" alt="">
      <button type="button" class="gallery-thumb-remove" data-quitar-foto="${f.id}" title="Quitar foto">×</button>
    </div>
  `).join('');

  cont.querySelectorAll('[data-quitar-foto]').forEach(btn => {
    btn.addEventListener('click', () => {
      const fotoId = btn.dataset.quitarFoto;
      galeriaTemporal = galeriaTemporal.filter(f => f.id !== fotoId);
      variantesTemporal.forEach(v => { if (v.fotoId === fotoId) v.fotoId = null; });
      renderGaleriaTemporal();
      renderVariantesTemporal();
    });
  });

}

async function manejarGaleria(e) {

  const archivos = Array.from(e.target.files || []);
  e.target.value = '';
  if (!archivos.length) return;

  const validos = archivos.filter(a => a.type.startsWith('image/'));
  if (validos.length < archivos.length) mostrarToast('Algún archivo no era una imagen válida y se omitió.');
  if (!validos.length) return;

  if (galeriaTemporal.length + validos.length > CATALOGO_GALERIA_MAX_FOTOS) {
    mostrarToast(`Un producto admite máximo ${CATALOGO_GALERIA_MAX_FOTOS} fotos.`);
    return;
  }

  const boton = document.getElementById('guardarProductoBtn');
  const textoBotonOriginal = boton?.textContent;
  if (boton) { boton.disabled = true; boton.textContent = 'Procesando fotos...'; }

  const tarea = (async () => {
    for (const archivo of validos) {
      try {
        const src = await comprimirImagenAProductoDataURL(archivo);
        galeriaTemporal.push({ id: `foto-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, src });
      } catch (error) {
        mostrarToast('No se pudo procesar una de las imágenes.');
      }
    }
    renderGaleriaTemporal();
    renderVariantesTemporal();
  })();

  fotosProcesando.push(tarea);
  await tarea;
  fotosProcesando = fotosProcesando.filter(t => t !== tarea);
  if (boton) { boton.disabled = false; boton.textContent = textoBotonOriginal; }

}


// ============================================================
// OBTENER DATOS
// ============================================================

function obtenerDatosProducto(idEditando) {

  const nombre =
    document.getElementById('productoNombre')?.value.trim();
  // Nombre NOEM: interno (no lo ven las clientas). Obligatorio, igual que en BRILLO.
  const nombreNoem = document.getElementById('productoNombreNoem')?.value.trim();


  const descripcion =
    document.getElementById('productoDescripcion')?.value.trim();


  const material =
    document.getElementById('productoMaterial')?.value;


  const categoria =
    document.getElementById('productoCategoria')?.value;


  const colorOro =
    document.getElementById('productoColorOro')?.value || '';


  const codigo =
    document.getElementById('productoCodigo')?.value.trim();
  const codigosExtra = separarCodigosProducto(document.getElementById('productoCodigosExtra')?.value);


  // Ya no hay calidad estándar (decisión del equipo): todo es Premium.
  // Se sigue guardando el campo para que BRILLO y los productos viejos
  // lo encuentren igual.
  const calidad = 'premium';


  const precioEtiqueta =
    Number(document.getElementById('productoPrecioEtiqueta')?.value);


  const descuentoSelect = document.getElementById('productoDescuentoSelect')?.value;

  const descuento =
    descuentoSelect === 'otro'
      ? Number(document.getElementById('productoDescuentoOtro')?.value)
      : Number(descuentoSelect);


  if (!nombre) {

    mostrarToast('Escribe el nombre público del producto.');

    return null;

  }
  if (!nombreNoem) { mostrarToast('Escribe el nombre NOEM (el nombre interno, por ejemplo "AA AM 27 MZ").'); return null; }


  if (!descripcion) {

    mostrarToast('Agrega una descripción.');

    return null;

  }


  if (!codigo) {

    mostrarToast('Escribe el código del producto.');

    return null;

  }


  const problemaCodigos = problemaCodigosProducto(catalogoStaff, idEditando, codigo, codigosExtra, variantesTemporal);
  if (problemaCodigos) { mostrarToast(problemaCodigos); return null; }
  const productoMismoCodigo = productoConCodigo(catalogoStaff, codigo, idEditando);

  if (productoMismoCodigo) {

    mostrarToast(`El código "${codigo}" ya lo tiene "${productoMismoCodigo.nombre}". Usa un código distinto.`);

    document.getElementById('productoCodigo')?.focus();

    return null;

  }


  if (!variantesTemporal.length || variantesTemporal.some(v => Number.isNaN(Number(v.stock)) || Number(v.stock) < 0)) {

    mostrarToast('La existencia de alguna variante no es válida.');

    return null;

  }

  const variantes = variantesTemporal.map(v => crearVarianteProducto(v));


  if (Number.isNaN(precioEtiqueta) || precioEtiqueta < 0) {

    mostrarToast('El precio etiqueta no es válido.');

    return null;

  }


  if (Number.isNaN(descuento) || descuento < 0 || descuento > 100) {

    mostrarToast('El descuento no es válido (0 a 100).');

    return null;

  }


  const tamanoGaleria = galeriaTemporal.reduce((suma, f) => suma + (f.src?.length || 0), 0);

  if (tamanoGaleria > CATALOGO_GALERIA_TAMANO_MAX) {

    mostrarToast('Las fotos de este producto pesan demasiado juntas. Quita alguna o usa fotos más pequeñas.');

    return null;

  }


  return {

    nombre,
    nombreNoem,
    nombrePublicoPendiente: false,
    codigosExtra,
    descripcion,
    material,
    categoria,
    subcategoria: leerCampoSubcategoriaDije(categoria),
    calidad,
    codigo,
    colorOro: colorOroParaGuardar(material, colorOro),
    variantes,
    precioEtiqueta,
    descuento,
    disponible: variantes.some(v => v.stock > 0),
    mostrarEnCatalogo: document.getElementById('productoMostrarEnCatalogo')?.checked !== false,
    galeria: galeriaTemporal,
    imagen: galeriaTemporal[0]?.src || '',
    fotosEditadas: true // la galería viene de este formulario: se guarda en productosFotos (ver catalogo-firestore-sync.js)

  };

}


// ============================================================
// AUTENTICACIÓN PARA ACCIONES
// ============================================================

function solicitarAutorizacion(tipo, id, datos = null) {

  accionPendiente = {
    tipo,
    id,
    datos
  };


  const overlay = document.getElementById('modalOverlay');
  const box = document.getElementById('modalBox');

  if (!overlay || !box) return;


  let titulo = 'Autorizar acción';
  let descripcion =
    'Ingresa tus credenciales para registrar quién realizó este cambio.';
  let boton = 'Autorizar y continuar';
  const productoSeleccionado = id ? catalogoStaff.find(p => p.id === id) : null;
  const detalleAccion = productoSeleccionado ? productoSeleccionado.nombre : 'Producto nuevo';


  if (tipo === 'agregar') {

    titulo = 'Autorizar nuevo producto';
    descripcion =
      'Confirma tus credenciales para agregar este artículo al catálogo.';

  }


  if (tipo === 'guardar-edicion') {

    titulo = 'Autorizar cambios';
    descripcion =
      'Confirma tus credenciales para guardar las modificaciones.';

  }


  if (tipo === 'editar') {

    titulo = 'Autorizar edición';
    descripcion =
      'Por seguridad, necesitamos identificar al empleado que realizará esta modificación.';

  }


  if (tipo === 'eliminar') {

    titulo = 'Autorizar eliminación';
    descripcion =
      'Esta acción eliminará el artículo del catálogo. Ingresa tus credenciales para continuar.';
    boton = 'Autorizar eliminación';

  }


  if (tipo === 'stock') {

    titulo = 'Modificar existencia';
    descripcion =
      'Ingresa tus credenciales para modificar la cantidad disponible.';

  }


  box.innerHTML = `

    <button
      class="modal-close"
      data-close
    >
      ×
    </button>


    <div class="auth-icon ${tipo === 'eliminar' ? 'danger' : ''}">
      ${tipo === 'eliminar' ? '!' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 12l5 5L20 6"/></svg>'}
    </div>


    <h3>${titulo}</h3>


    <p class="modal-sub">
      ${descripcion}
    </p>

    <div class="modal-context">
      <span>Acción</span>
      <strong>${titulo}</strong>

      <span>Detalle</span>
      <strong>${detalleAccion}</strong>

      <span>Tipo</span>
      <strong>${tipo === 'eliminar' ? 'Eliminación' : tipo === 'stock' ? 'Existencia' : tipo === 'agregar' ? 'Alta de producto' : tipo === 'guardar-edicion' ? 'Edición' : 'Modificación'}</strong>
    </div>

    <div class="auth-warning">

      <span class="icon-inline"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg></span>

      <div>

        <strong>
          Acción registrada
        </strong>

        <small>
          El sistema guardará el usuario, fecha y hora de esta modificación.
        </small>

      </div>

    </div>


    <label for="staffUsuario">
      Usuario de empleado
    </label>

    <input
      id="staffUsuario"
      type="text"
      autocomplete="username"
      placeholder="Ej. staff01"
    >


    <label for="staffPassword">
      Contraseña
    </label>

    <div class="password-wrap">

      <input
        id="staffPassword"
        type="password"
        autocomplete="current-password"
        placeholder="Contraseña"
      >

      <button
        type="button"
        id="mostrarPassword"
      >
        Ver
      </button>

    </div>


    <div
      id="authError"
      style="display:none;"
      class="auth-error"
    ></div>


    <button
      class="btn ${tipo === 'eliminar' ? 'btn-danger' : 'btn-primary'}"
      id="autorizarBtn"
      style="width:100%;"
    >
      ${boton}
    </button>


    <p class="demo-note">
      Demo: usuario <strong>staff01</strong> · contraseña <strong>1234</strong>
    </p>

  `;


  overlay.classList.add('open');


  document
    .getElementById('mostrarPassword')
    ?.addEventListener('click', () => {

      const input =
        document.getElementById('staffPassword');

      if (!input) return;

      input.type =
        input.type === 'password'
          ? 'text'
          : 'password';

    });


  document
    .getElementById('autorizarBtn')
    ?.addEventListener('click', validarAutorizacion);


  box.querySelector('[data-close]')
    ?.addEventListener('click', () => {

      accionPendiente = null;

      cerrarModal();

    });

}


// ============================================================
// VALIDAR CREDENCIALES
// ============================================================

async function validarAutorizacion() {

  const usuario =
    document.getElementById('staffUsuario')
      ?.value.trim();


  const password =
    document.getElementById('staffPassword')
      ?.value;


  const error =
    document.getElementById('authError');


  const empleado =
    STAFF_USUARIOS_EJEMPLO.find(
      u =>
        u.usuario === usuario &&
        u.password === password
    )
    // También acepta cuentas creadas desde Admin → Configuración →
    // Usuarios y permisos → Cuentas (js/cuentas-internas-modelo.js), ahora
    // verificadas contra Firebase Auth real (verificarCredencialEmpleado).
    || (typeof verificarCredencialEmpleado === 'function' ? await verificarCredencialEmpleado(usuario, password) : null);


  if (!empleado) {

    if (error) {

      error.style.display = 'block';

      error.textContent =
        'Usuario o contraseña incorrectos.';

    }

    return;

  }


  const accion = accionPendiente;


  registrarAccion(
    empleado,
    accion
  );


  ejecutarAccion(
    accion,
    empleado
  );


  accionPendiente = null;

}


// ============================================================
// EJECUTAR ACCIÓN
// ============================================================

function ejecutarAccion(accion, empleado) {

  if (!accion) return;


  // ----------------------------------------------------------
  // AGREGAR
  // ----------------------------------------------------------

  if (accion.tipo === 'agregar') {

    const nuevoProducto = {

      id:
        'prod-' +
        Date.now(),

      ...accion.datos,

      fechaAlta: new Date().toISOString(),

      ultimaAccion: {
        tipo: 'Agregado',
        empleado: empleado.nombre,
        fecha: new Date().toISOString()
      }

    };


    catalogoStaff.unshift(nuevoProducto);
    guardarFotosPropiasVariantes(nuevoProducto.id, fotosPropiasNuevas, nuevoProducto.variantes);

    guardarCatalogo();

    registrarAuditoria({
      usuarioId: empleado.usuario,
      usuarioNombre: empleado.nombre,
      rol: 'staff',
      modulo: 'catalogo',
      accion: 'agregar_producto',
      descripcion: `Producto agregado: ${nuevoProducto.nombre}`
    });

    cerrarModal();

    renderCatalogo();

    mostrarToast(
      `Producto agregado por ${empleado.nombre}.`
    );

    if (typeof abrirRevisionListaDeseosNuevoProducto === 'function') {
      abrirRevisionListaDeseosNuevoProducto(nuevoProducto, empleado);
    }

    return;

  }


  // ----------------------------------------------------------
  // GUARDAR EDICIÓN
  // ----------------------------------------------------------

  if (accion.tipo === 'guardar-edicion') {

    const producto =
      catalogoStaff.find(
        p => p.id === accion.id
      );


    if (!producto) return;


    Object.assign(
      producto,
      accion.datos
    );
    guardarFotosPropiasVariantes(producto.id, fotosPropiasNuevas, producto.variantes);


    producto.ultimaAccion = {

      tipo: 'Editado',

      empleado:
        empleado.nombre,

      fecha:
        new Date().toISOString()

    };


    guardarCatalogo();

    registrarAuditoria({
      usuarioId: empleado.usuario,
      usuarioNombre: empleado.nombre,
      rol: 'staff',
      modulo: 'catalogo',
      accion: 'editar_producto',
      descripcion: `Producto editado: ${producto.nombre}`
    });

    cerrarModal();

    renderCatalogo();

    mostrarToast(
      `Cambios guardados por ${empleado.nombre}.`
    );

    return;

  }


  // ----------------------------------------------------------
  // EDITAR
  // ----------------------------------------------------------

  if (accion.tipo === 'editar') {

    const producto =
      catalogoStaff.find(
        p => p.id === accion.id
      );


    if (!producto) return;


    cerrarModal();

    // Las fotos ya no vienen con el catálogo: se descargan al editar.
    prepararFotosProducto(producto).then(() => abrirModalProducto(producto), () => {});

    return;

  }


  // ----------------------------------------------------------
  // ELIMINAR
  // ----------------------------------------------------------

  if (accion.tipo === 'eliminar') {

    const producto =
      catalogoStaff.find(
        p => p.id === accion.id
      );


    if (!producto) return;


    catalogoStaff =
      catalogoStaff.filter(
        p => p.id !== accion.id
      );


    guardarCatalogo();

    registrarAuditoria({
      usuarioId: empleado.usuario,
      usuarioNombre: empleado.nombre,
      rol: 'staff',
      modulo: 'catalogo',
      accion: 'eliminar_producto',
      descripcion: `Producto eliminado: ${producto.nombre}`
    });

    cerrarModal();

    renderCatalogo();

    mostrarToast(
      `"${producto.nombre}" fue eliminado por ${empleado.nombre}.`
    );

    return;

  }


  // ----------------------------------------------------------
  // EXISTENCIA
  // ----------------------------------------------------------

  if (accion.tipo === 'stock') {

    const producto =
      catalogoStaff.find(
        p => p.id === accion.id
      );


    if (!producto) return;


    cerrarModal();

    abrirModalStock(
      producto,
      empleado
    );

  }

}


// ============================================================
// MODIFICAR EXISTENCIA
// ============================================================

function abrirModalStock(producto, empleado) {

  const overlay =
    document.getElementById('modalOverlay');

  const box =
    document.getElementById('modalBox');


  box.innerHTML = `

    <button
      class="modal-close"
      data-close
    >
      ×
    </button>


    <div class="auth-icon">
      ◇
    </div>


    <h3>
      Modificar existencia
    </h3>


    <p class="modal-sub">
      ${escapeHTML(producto.nombre)}
    </p>


    <div class="modal-context">

      <span>Existencia total actual</span>

      <strong>
        ${stockTotalProducto(producto)} piezas
      </strong>

      ${producto.colorOro ? `<span>Color de oro</span><strong>${escapeHTML(producto.colorOro)}</strong>` : ''}

      <span>Último cambio</span>

      <strong>
        ${producto.ultimaAccion?.empleado || 'Sin registro'}
      </strong>

    </div>


    <label>
      Existencia por variante
    </label>

    <div id="stockVariantesLista">
      ${producto.variantes.map(v => `
        <div class="variante-stock-row">
          <span class="variante-stock-label">${escapeHTML(etiquetaVariante(v))}</span>
          <input type="number" min="0" step="1" class="variante-stock-input" data-variante-id="${v.id}" value="${v.stock}">
        </div>
      `).join('')}
    </div>


    <p class="demo-note">
      Esta información es privada para Staff, Encargado y Admin.
    </p>


    <button
      class="btn btn-primary"
      id="guardarStockBtn"
      style="width:100%;"
    >
      Guardar existencia
    </button>

  `;


  overlay.classList.add('open');


  box.querySelector('[data-close]')
    ?.addEventListener('click', cerrarModal);


  document
    .getElementById('guardarStockBtn')
    ?.addEventListener('click', () => {

      const inputs = box.querySelectorAll('.variante-stock-input');
      const nuevosValores = new Map();
      let valido = true;

      inputs.forEach(input => {
        const valor = Number(input.value);
        if (Number.isNaN(valor) || valor < 0) valido = false;
        nuevosValores.set(input.dataset.varianteId, Math.floor(valor));
      });

      if (!valido) {

        mostrarToast(
          'La existencia no es válida.'
        );

        return;

      }


      producto.variantes.forEach(v => {
        if (nuevosValores.has(v.id)) v.stock = nuevosValores.get(v.id);
      });


      producto.disponible =
        productoDisponible(producto);


      producto.ultimaAccion = {

        tipo: 'Existencia modificada',

        empleado:
          empleado.nombre,

        fecha:
          new Date().toISOString()

      };


      guardarCatalogo();

      registrarAuditoria({
        usuarioId: empleado.usuario,
        usuarioNombre: empleado.nombre,
        rol: 'staff',
        modulo: 'catalogo',
        accion: 'modificar_existencia',
        descripcion: `Existencia de "${producto.nombre}" cambiada a ${stockTotalProducto(producto)} piezas`
      });

      cerrarModal();

      renderCatalogo();


      mostrarToast(
        `Existencia actualizada por ${empleado.nombre}.`
      );

    });

}


// ============================================================
// REGISTRO DE ACCIONES
// ============================================================

function registrarAccion(empleado, accion) {

  const logs =
    JSON.parse(
      localStorage.getItem(LOG_KEY) || '[]'
    );


  logs.unshift({

    id: Date.now(),

    usuario:
      empleado.usuario,

    empleado:
      empleado.nombre,

    accion:
      accion.tipo,

    productoId:
      accion.id || null,

    fecha:
      new Date().toISOString()

  });


  localStorage.setItem(
    LOG_KEY,
    JSON.stringify(logs)
  );

}


// ============================================================
// UTILIDADES
// ============================================================

function cerrarModal() {

  const overlay =
    document.getElementById('modalOverlay');

  if (overlay) {
    overlay.classList.remove('open');
  }

  document.getElementById('modalBox')?.classList.remove('modal-box-wide');

}


// mostrarToast(mensaje) se reutiliza de portal-common.js


function formatearPrecio(numero) {

  return Number(numero || 0)
    .toLocaleString('es-MX');

}


function normalizarImagenProducto(producto) {

  const imagen = fotoPrincipalProducto(producto);

  if (!imagen) return '../../assets/images/isotipo-morado.png';

  // Datos de ejemplo antiguos guardan la ruta relativa a /portal/ (un
  // nivel), pero esta página vive en /portal/staff/ (dos niveles).
  if (imagen.startsWith('../assets/')) {
    return `../../${imagen.slice(3)}`;
  }

  return imagen;

}

