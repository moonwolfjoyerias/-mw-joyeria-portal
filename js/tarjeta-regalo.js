// MW JOYERÍA — Página pública de una tarjeta de regalo (tarjeta-regalo.html?c=CODIGO).
//
// Las crea Administración en BRILLO (Ventas → Tarjetas de regalo). Esta página
// lee SOLO esa tarjeta (tarjetasRegalo/{codigo}, lectura pública por código,
// ver firestore.rules) y muestra para quién es, su balance, su vencimiento y
// su QR. El QR lleva a esta misma página: en la caja de BRILLO se escanea y
// se paga con "Tarjeta de regalo".

(function () {
  const $ = id => document.getElementById(id);
  const pesos = n => (Number(n) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  const codigo = String(new URLSearchParams(location.search).get('c') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const bonito = c => (c.length === 12 ? `${c.slice(0, 2)}-${c.slice(2, 7)}-${c.slice(7)}` : c);
  const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const fecha = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });

  function estado(texto, tipo) {
    const el = $('estado');
    el.textContent = texto;
    el.className = `estado ${tipo}`;
    el.hidden = false;
  }

  function pintarQR() {
    if (typeof qrcode !== 'function') return;
    const qr = qrcode(0, 'M');
    qr.addData(`${location.origin}${location.pathname}?c=${codigo}`);
    qr.make();
    $('qr').src = qr.createDataURL(8, 8);
    $('qrCaja').hidden = false;
  }

  async function cargar() {
    if (codigo.length < 12) {
      $('sub').textContent = '';
      estado('Este enlace no tiene un código de tarjeta válido. Revisa el mensaje que te enviaron o escríbenos por WhatsApp.', 'error');
      return;
    }
    $('codigo').textContent = bonito(codigo);
    if (typeof dbFirestore === 'undefined' || !dbFirestore) { estado('No se pudo conectar. Recarga la página.', 'error'); return; }
    try {
      const d = await dbFirestore.collection('tarjetasRegalo').doc(codigo).get();
      if (!d.exists) {
        $('sub').textContent = '';
        estado('No encontramos esta tarjeta de regalo. Revisa el enlace o escríbenos por WhatsApp.', 'error');
        return;
      }
      const t = d.data();
      const saldo = Number(t.saldo) || 0;
      $('para').textContent = t.para || '—';
      $('saldo').textContent = pesos(saldo);
      $('titulo').textContent = t.para ? `${String(t.para).split(' ')[0]}, tienes un regalo` : 'Tu tarjeta de regalo';
      $('sub').textContent = 'Oro laminado 18K y acero inoxidable, en la tienda o con tu emprendedora.';
      if (t.venceEl) $('vence').textContent = `Válida hasta ${fecha(t.venceEl)}`;
      const vencida = t.venceEl && t.venceEl < hoy();
      if (t.activa === false) { $('tarjeta').classList.add('inactiva'); estado('Esta tarjeta está desactivada. Si crees que es un error, escríbenos por WhatsApp.', 'aviso'); }
      else if (vencida) { $('tarjeta').classList.add('inactiva'); estado(`Esta tarjeta venció el ${fecha(t.venceEl)}.`, 'aviso'); }
      else if (saldo <= 0) estado('Ya usaste todo el balance de esta tarjeta. ¡Gracias por tu compra!', 'aviso');
      else { pintarQR(); $('guardar').hidden = false; }
      requestAnimationFrame(() => $('tarjeta').classList.add('lista'));
    } catch (e) {
      estado('No se pudo leer tu tarjeta. Revisa tu conexión y recarga la página.', 'error');
    }
  }

  // Guardar la tarjeta como imagen (con su QR) para tenerla en la galería.
  $('guardar').addEventListener('click', async () => {
    if (typeof html2canvas !== 'function') return;
    const zona = document.createElement('div');
    zona.style.cssText = 'position:fixed;left:-9999px;top:0;width:420px;padding:20px;background:#F8F4EF;display:flex;flex-direction:column;gap:16px;align-items:center;font-family:Poppins,sans-serif';
    zona.appendChild($('tarjeta').cloneNode(true));
    zona.appendChild($('qrCaja').cloneNode(true));
    document.body.appendChild(zona);
    try {
      const lienzo = await html2canvas(zona, { backgroundColor: '#F8F4EF', scale: 2 });
      const a = document.createElement('a');
      a.download = `tarjeta-regalo-mw-${codigo}.png`;
      a.href = lienzo.toDataURL('image/png');
      a.click();
    } finally {
      zona.remove();
    }
  });

  cargar();
})();
