// PDF del ticket de una venta, armado en el servidor (para mandarlo por
// WhatsApp y por correo apenas se registra la venta, aunque la caja cierre
// la pantalla). Es un comprobante limpio con los datos del ticket; no es la
// "foto" del ticket impreso.
const PDFDocument = require('pdfkit');

const MXN = n => `$${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const METODOS = {
  efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia', cambio_fisico: 'Cambio físico',
  saldo_favor: 'Saldo a favor', aplazo: 'Aplazo', vales: 'Vales', credito_anterior: 'Crédito anterior'
};
const nombreMetodo = m => METODOS[m] || String(m || '').replace(/_/g, ' ');

function fechaTicket(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso || '');
  return d.toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Renglones del ticket, en orden alfabético (como los tickets de BRILLO). */
function renglones(venta) {
  return [...(venta.lineas || [])]
    .sort((a, b) => String(a.descripcion || a.nombre || '').localeCompare(String(b.descripcion || b.nombre || ''), 'es'))
    .map(l => ({
      texto: String(l.descripcion || l.nombre || 'Pieza'),
      detalle: [l.codigo, l.variante && l.variante !== 'Única' ? l.variante : ''].filter(Boolean).join(' · '),
      cantidad: Number(l.cantidad) || 1,
      importe: Number(l.importe) || 0
    }));
}

/** Buffer con el PDF del ticket. */
function pdfTicket(venta) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: [226, 1000], margins: { top: 18, bottom: 18, left: 14, right: 14 }, autoFirstPage: false });
    const partes = [];
    doc.on('data', p => partes.push(p));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);

    const filas = renglones(venta);
    // Alto según lo que lleva (papel de 80 mm, como el ticket de la caja).
    const alto = 200 + filas.length * 26 + (venta.pagos || []).length * 13 + (venta.saldoAFavor ? 45 : 0) + (venta.comentarios ? 40 : 0);
    doc.addPage({ size: [226, Math.max(280, alto)], margins: { top: 18, bottom: 18, left: 14, right: 14 } });
    const ancho = 226 - 28;
    const morado = '#5e1a8a';

    doc.fillColor(morado).font('Helvetica-Bold').fontSize(14).text('MW JOYERÍA', { align: 'center' });
    doc.fillColor('#555').font('Helvetica').fontSize(7.5)
      .text('Centro Joyero San Luis, Ignacio Aldama 400, local 21', { align: 'center' })
      .text('Centro Histórico, San Luis Potosí', { align: 'center' });
    doc.moveDown(0.8);
    doc.fillColor('#000').font('Helvetica-Bold').fontSize(9).text(`Ticket ${venta.folio}`, { align: 'center' });
    doc.font('Helvetica').fontSize(8).text(fechaTicket(venta.fechaLocal), { align: 'center' });
    if (venta.cliente && venta.cliente.nombre) doc.text(`Cliente: ${venta.cliente.nombre}`, { align: 'center' });
    if (venta.estado === 'cancelada') doc.fillColor('#b00020').font('Helvetica-Bold').text('TICKET CANCELADO', { align: 'center' }).fillColor('#000');
    doc.moveDown(0.6);
    const linea = () => { doc.moveTo(14, doc.y).lineTo(14 + ancho, doc.y).dash(2, { space: 2 }).strokeColor('#999').stroke().undash(); doc.moveDown(0.4); };
    linea();

    const fila = (izq, der, opciones = {}) => {
      const y = doc.y;
      doc.font(opciones.negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(opciones.tam || 8);
      doc.text(izq, 14, y, { width: ancho - 70 });
      const yFin = doc.y;
      doc.text(der, 14 + ancho - 70, y, { width: 70, align: 'right' });
      doc.y = Math.max(yFin, doc.y);
    };

    filas.forEach(r => {
      fila(`${r.cantidad > 1 ? `${r.cantidad} × ` : ''}${r.texto}`, MXN(r.importe));
      if (r.detalle) doc.fillColor('#666').fontSize(7).text(r.detalle, 14, doc.y, { width: ancho - 70 }).fillColor('#000');
      doc.moveDown(0.25);
    });
    linea();
    const t = venta.totales || {};
    if (Number(t.descuentoMayoreo) > 0) fila('Ahorro de mayoreo', `-${MXN(t.descuentoMayoreo)}`);
    if (Number(t.descuentoPromociones) > 0) fila('Promociones', `-${MXN(t.descuentoPromociones)}`);
    fila(`TOTAL (${Number(t.piezas) || filas.reduce((s, r) => s + r.cantidad, 0)} pzas)`, MXN(t.total), { negrita: true, tam: 10 });
    doc.moveDown(0.4);
    (venta.pagos || []).forEach(p => fila(nombreMetodo(p.metodo), MXN(p.monto)));
    if (Number(venta.cambio) > 0) fila('Cambio', MXN(venta.cambio));
    if (venta.saldoAFavor) {
      doc.moveDown(0.3);
      if (Number(venta.saldoAFavor.usado) > 0) fila('Saldo a favor usado', MXN(venta.saldoAFavor.usado));
      if (Number(venta.saldoAFavor.guardado) > 0) fila('Guardado a tu saldo', MXN(venta.saldoAFavor.guardado));
      fila('Tu saldo a favor', MXN(venta.saldoAFavor.saldoFinal), { negrita: true });
    }
    if (venta.comentarios && !/^Pedido en línea /.test(venta.comentarios)) {
      doc.moveDown(0.4);
      doc.fontSize(7.5).fillColor('#444').text(String(venta.comentarios), 14, doc.y, { width: ancho });
    }
    doc.moveDown(0.8);
    doc.fillColor(morado).font('Helvetica-Bold').fontSize(8.5).text('¡Gracias por tu compra!', 14, doc.y, { width: ancho, align: 'center' });
    doc.fillColor('#777').font('Helvetica').fontSize(7).text('Comprobante enviado automáticamente por MW Joyería.', { width: ancho, align: 'center' });
    doc.end();
  });
}

module.exports = { pdfTicket, renglones, MXN };
