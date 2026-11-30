// MW JOYERÍA — Descargar Excel de productos (catálogo de Staff, Encargado y Admin)
// ===========================================================================
// Pone el botón "Descargar Excel" junto a "Agregar producto" y baja un .xlsx
// con todos los productos del catálogo: código, nombre, # de piezas (suma de
// sus variantes), precio etiqueta y precio emprendedora.
//
// El .xlsx es un ZIP de XML; aquí se arma sin comprimir (Excel lo abre igual),
// sin librerías. BRILLO tiene la misma función en src/exportar/xlsx.ts; si
// cambia una, cambia la otra.
(function () {
  const xml = s => String(s ?? '')
    .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

  function columna(i) {
    let s = '';
    for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
    return s;
  }

  // Celda: texto, número o { dinero: n } (formato $).
  function celda(ref, v, estilo) {
    estilo = estilo || 0;
    const s = estilo ? ` s="${estilo}"` : '';
    if (typeof v === 'number') return Number.isFinite(v) ? `<c r="${ref}"${s}><v>${v}</v></c>` : `<c r="${ref}"/>`;
    if (v && typeof v === 'object') return celda(ref, v.dinero, 2);
    return `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
  }

  function hojaXml(h) {
    const cols = h.columnas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.ancho || 15}" customWidth="1"/>`).join('');
    // sinEncabezado: reportes armados a mano (las columnas solo dan el ancho).
    const inicio = h.sinEncabezado ? 1 : 2;
    const enc = h.sinEncabezado ? '' : `<row r="1">${h.columnas.map((c, i) => celda(`${columna(i)}1`, c.titulo, 1)).join('')}</row>`;
    const filas = h.filas.map((f, r) => `<row r="${r + inicio}">${f.map((v, i) => celda(`${columna(i)}${r + inicio}`, v)).join('')}</row>`).join('');
    const congelar = h.sinEncabezado ? '' : '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
      + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + congelar
      + `<cols>${cols}</cols><sheetData>${enc}${filas}</sheetData></worksheet>`;
  }

  function archivos(h) {
    const nombre = xml(String(h.nombre || '').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Hoja1');
    const cab = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    return [
      ['[Content_Types].xml', cab + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
      ['_rels/.rels', cab + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', cab + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${nombre}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', cab + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ['xl/styles.xml', cab + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
      ['xl/worksheets/sheet1.xml', hojaXml(h)]
    ];
  }

  const TABLA_CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(b) {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = TABLA_CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // ZIP sin comprimir (método 0).
  function zip(entradas) {
    const enc = new TextEncoder();
    const partes = [];
    const central = [];
    let pos = 0;
    for (const [nombre, datos] of entradas) {
      const n = enc.encode(nombre);
      const crc = crc32(datos);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);
      local.setUint16(12, 0x21, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, datos.length, true);
      local.setUint32(22, datos.length, true);
      local.setUint16(26, n.length, true);
      partes.push(new Uint8Array(local.buffer), n, datos);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true);
      c.setUint16(14, 0x21, true);
      c.setUint32(16, crc, true);
      c.setUint32(20, datos.length, true);
      c.setUint32(24, datos.length, true);
      c.setUint16(28, n.length, true);
      c.setUint32(42, pos, true);
      central.push(new Uint8Array(c.buffer), n);
      pos += 30 + n.length + datos.length;
    }
    const tamCentral = central.reduce((s, b) => s + b.length, 0);
    const fin = new DataView(new ArrayBuffer(22));
    fin.setUint32(0, 0x06054b50, true);
    fin.setUint16(8, entradas.length, true);
    fin.setUint16(10, entradas.length, true);
    fin.setUint32(12, tamCentral, true);
    fin.setUint32(16, pos, true);
    const todo = [...partes, ...central, new Uint8Array(fin.buffer)];
    const out = new Uint8Array(todo.reduce((s, b) => s + b.length, 0));
    let o = 0;
    for (const b of todo) { out.set(b, o); o += b.length; }
    return out;
  }

  function xlsx(h) {
    const enc = new TextEncoder();
    return zip(archivos(h).map(([n, t]) => [n, enc.encode(t)]));
  }

  function descargar(h, nombreArchivo) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([xlsx(h)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = nombreArchivo;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- Productos del catálogo ----------
  function hojaProductos(productos) {
    const piezas = p => (typeof stockTotalProducto === 'function'
      ? stockTotalProducto(p)
      : (p.variantes || []).reduce((s, v) => s + (Number(v.stock) || 0), 0));
    const emprendedora = p => Math.round((Number(p.precioEtiqueta) || 0) * (1 - (Number(p.descuento) || 0) / 100) * 100) / 100;
    return {
      nombre: 'Catálogo',
      columnas: [
        { titulo: 'Código', ancho: 20 },
        { titulo: 'Nombre', ancho: 40 },
        { titulo: '# de piezas', ancho: 12 },
        { titulo: 'Precio etiqueta', ancho: 16 },
        { titulo: 'Precio emprendedora', ancho: 20 }
      ],
      filas: productos
        .slice()
        .sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es') || String(a.codigo || '').localeCompare(String(b.codigo || '')))
        .map(p => [String(p.codigo || ''), String(p.nombre || ''), piezas(p), { dinero: Number(p.precioEtiqueta) || 0 }, { dinero: emprendedora(p) }])
    };
  }

  function descargarCatalogo() {
    const lista = typeof CATALOGO_CACHE !== 'undefined' && Array.isArray(CATALOGO_CACHE) ? CATALOGO_CACHE : [];
    if (!lista.length) { alert('El catálogo aún no termina de cargar. Inténtalo en un momento.'); return; }
    const hoy = new Date();
    const f = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
    descargar(hojaProductos(lista), `catalogo-mw-${f}.xlsx`);
  }

  function instalar() {
    const agregar = document.getElementById('agregarProductoBtn');
    if (!agregar || document.getElementById('excelCatalogoBtn')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'excelCatalogoBtn';
    b.className = 'btn btn-outline excel-boton';
    b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/></svg> Descargar Excel';
    b.addEventListener('click', descargarCatalogo);
    agregar.parentNode.insertBefore(b, agregar);
  }

  window.MWExcel = { xlsx, descargar, hojaProductos, descargarCatalogo, instalar };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', instalar);
  else instalar();
})();
