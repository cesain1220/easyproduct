let productos = [];
let carrito = JSON.parse(localStorage.getItem('easyproduct_cart')) || [];
let whatsappNumber = '';
let sonidosActivados = localStorage.getItem('easyproduct_sounds_enabled') !== 'false';
let audioContext = null;
let elementoAntesDelVisor = null;
let ultimoToqueZoom = 0;
let ignorarClickLightboxHasta = 0;
let misPedidos = [];

document.addEventListener('DOMContentLoaded', async () => {
    actualizarNavegacion();
    configurarControlSonido();
    configurarVisorProductos();
    configurarDialogoPedidos();
    autocompletarCliente();
    document.getElementById('clienteNombre').addEventListener('input', event => {
        event.currentTarget.classList.remove('input-invalid');
        event.currentTarget.setAttribute('aria-invalid', 'false');
    });
    try {
        await cargarConfig();
        await cargarCategorias();
        await cargarProductos();
    } catch (error) {
        mostrarErrorCatalogo(error);
    }
    renderCarrito();
    if (sessionStorage.getItem('easyproduct_checkout_continue') === 'true') {
        sessionStorage.removeItem('easyproduct_checkout_continue');
        toggleCart();
        mostrarToast('Iniciaste sesión. Revisa tu carrito para finalizar la compra.');
    }
});

function configurarControlSonido() {
    const button = document.getElementById('soundToggle');
    const icon = document.getElementById('soundIcon');
    const actualizar = () => {
        icon.textContent = sonidosActivados ? '🔊' : '🔇';
        button.setAttribute('aria-label', sonidosActivados ? 'Silenciar sonidos' : 'Activar sonidos');
        button.setAttribute('aria-pressed', String(!sonidosActivados));
        button.title = sonidosActivados ? 'Silenciar sonidos' : 'Activar sonidos';
    };
    button.addEventListener('click', () => {
        sonidosActivados = !sonidosActivados;
        localStorage.setItem('easyproduct_sounds_enabled', String(sonidosActivados));
        actualizar();
    });
    actualizar();
}

function reproducirSonidoPop() {
    if (!sonidosActivados) return;
    const AudioContextNativo = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextNativo) return;

    try {
        audioContext = audioContext || new AudioContextNativo();
        if (audioContext.state === 'suspended') {
            audioContext.resume().catch(error => console.warn('No se pudo activar el audio del navegador:', error));
        }
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        const now = audioContext.currentTime;
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(460, now);
        oscillator.frequency.exponentialRampToValueAtTime(260, now + 0.06);
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
        oscillator.connect(gain);
        gain.connect(audioContext.destination);
        oscillator.start(now);
        oscillator.stop(now + 0.065);
    } catch (error) {
        console.warn('No se pudo reproducir el sonido de confirmación:', error);
    }
}

function configurarVisorProductos() {
    const dialog = document.getElementById('productLightbox');
    const imageWrap = document.getElementById('lightboxImageWrap');
    document.getElementById('closeProductLightbox').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => {
        if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
        establecerZoomLightbox(false);
        ultimoToqueZoom = 0;
        ignorarClickLightboxHasta = 0;
        if (elementoAntesDelVisor && elementoAntesDelVisor.isConnected) elementoAntesDelVisor.focus();
        elementoAntesDelVisor = null;
    });
    imageWrap.addEventListener('pointermove', event => {
        if (event.pointerType === 'mouse') {
            actualizarOrigenZoom(event);
            establecerZoomLightbox(true);
        }
    });
    imageWrap.addEventListener('pointerleave', event => {
        if (event.pointerType === 'mouse') establecerZoomLightbox(false);
    });
    imageWrap.addEventListener('click', event => {
        if (Date.now() < ignorarClickLightboxHasta) return;
        actualizarOrigenZoom(event);
        establecerZoomLightbox(true);
    });
    imageWrap.addEventListener('pointerup', event => {
        if (event.pointerType !== 'touch') return;
        const now = Date.now();
        if (now - ultimoToqueZoom < 350) {
            establecerZoomLightbox(!imageWrap.classList.contains('is-zoomed'));
            actualizarOrigenZoom(event);
            ultimoToqueZoom = 0;
        } else {
            ultimoToqueZoom = now;
        }
        ignorarClickLightboxHasta = now + 700;
    });
    imageWrap.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        imageWrap.style.setProperty('--zoom-x', '50%');
        imageWrap.style.setProperty('--zoom-y', '50%');
        establecerZoomLightbox(!imageWrap.classList.contains('is-zoomed'));
        ignorarClickLightboxHasta = Date.now() + 700;
    });
}

function establecerZoomLightbox(zoomed) {
    const imageWrap = document.getElementById('lightboxImageWrap');
    imageWrap.classList.toggle('is-zoomed', zoomed);
    imageWrap.setAttribute('aria-pressed', String(zoomed));
    imageWrap.setAttribute('aria-label', zoomed ? 'Reducir zoom de la imagen' : 'Ampliar imagen del producto');
}

function actualizarOrigenZoom(event) {
    const imageWrap = document.getElementById('lightboxImageWrap');
    const bounds = imageWrap.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, ((event.clientX - bounds.left) / bounds.width) * 100));
    const y = Math.max(0, Math.min(100, ((event.clientY - bounds.top) / bounds.height) * 100));
    imageWrap.style.setProperty('--zoom-x', `${x}%`);
    imageWrap.style.setProperty('--zoom-y', `${y}%`);
}

function describirStock(stock) {
    const cantidad = Math.max(0, Number(stock) || 0);
    if (cantidad === 0) return { text: 'Agotado', className: 'stock-empty', cardClass: 'is-soldout', agotado: true };
    if (cantidad <= 5) return { text: `Últimas ${cantidad} unidades`, className: 'stock-low', cardClass: 'is-low-stock', agotado: false };
    return { text: 'Disponible', className: 'stock-ok', cardClass: 'is-in-stock', agotado: false };
}

function abrirVisorProducto(id, trigger) {
    const producto = productos.find(item => Number(item.id_producto) === Number(id));
    if (!producto) return;
    const dialog = document.getElementById('productLightbox');
    const imageWrap = document.getElementById('lightboxImageWrap');
    const image = document.getElementById('lightboxImage');
    const stockEstado = describirStock(producto.stock);
    const addButton = document.getElementById('lightboxAddButton');

    elementoAntesDelVisor = trigger || document.activeElement;
    image.onerror = () => {
        image.onerror = null;
        image.src = 'https://placehold.co/900x700/f1f5f9/64748b?text=Producto';
    };
    image.src = producto.imagen_url || 'https://placehold.co/900x700/f1f5f9/64748b?text=Producto';
    image.alt = producto.nombre;
    establecerZoomLightbox(false);
    ultimoToqueZoom = 0;
    ignorarClickLightboxHasta = 0;
    imageWrap.style.setProperty('--zoom-x', '50%');
    imageWrap.style.setProperty('--zoom-y', '50%');
    document.getElementById('lightboxCategory').textContent = producto.categoria_nombre || 'Productos';
    document.getElementById('lightboxTitle').textContent = producto.nombre;
    document.getElementById('lightboxDescription').textContent = producto.descripcion || 'Un producto seleccionado para ti.';
    document.getElementById('lightboxPrice').textContent = `$${Number(producto.precio).toFixed(2)}`;
    const stockBadge = document.getElementById('lightboxStock');
    stockBadge.className = `stock-status ${stockEstado.className}`;
    stockBadge.textContent = stockEstado.text;
    addButton.disabled = stockEstado.agotado;
    addButton.textContent = stockEstado.agotado ? 'Sin stock' : 'Agregar al carrito';
    addButton.classList.remove('is-added');
    addButton.onclick = () => agregarAlCarrito(Number(producto.id_producto), addButton);
    dialog.showModal();
    document.getElementById('closeProductLightbox').focus();
}

async function cargarCatalogo() {
    const grid = document.getElementById('productGrid');
    grid.setAttribute('aria-busy', 'true');
    grid.innerHTML = '<div class="product-skeleton"></div><div class="product-skeleton"></div><div class="product-skeleton"></div><div class="product-skeleton"></div>';
    try {
        await cargarConfig();
        await cargarCategorias();
        await cargarProductos();
    } catch (error) {
        mostrarErrorCatalogo(error);
    }
}

function mostrarErrorCatalogo(error) {
    console.error('No se pudo cargar el catálogo:', error);
    const grid = document.getElementById('productGrid');
    grid.setAttribute('aria-busy', 'false');
    grid.innerHTML = `<div class="empty-state"><span class="empty-state-icon" aria-hidden="true">!</span><h3>No pudimos cargar el catálogo</h3><p>Inténtalo nuevamente en unos momentos.</p><button class="btn btn-outline" type="button" onclick="cargarCatalogo()">Volver a intentar</button></div>`;
    mostrarToast('No se pudo cargar el catálogo.', 'error');
}

function obtenerSesion() {
    try {
        return JSON.parse(sessionStorage.getItem('easyproduct_usuario') || 'null');
    } catch (error) {
        sessionStorage.removeItem('easyproduct_usuario');
        return null;
    }
}

function actualizarNavegacion() {
    const nav = document.getElementById('authNav');
    const usuario = obtenerSesion();
    const footerOrdersLink = document.getElementById('footerOrdersLink');
    const footerLoginLink = document.getElementById('footerLoginLink');
    const footerAdminLink = document.getElementById('footerAdminLink');
    if (footerOrdersLink) footerOrdersLink.hidden = !usuario || usuario.rol !== 'cliente';
    if (footerLoginLink) footerLoginLink.hidden = Boolean(usuario);
    if (footerAdminLink) footerAdminLink.hidden = !usuario || usuario.rol !== 'admin';
    if (!usuario) {
        nav.innerHTML = '<a class="btn btn-primary" href="login.html">Iniciar Sesión</a>';
        return;
    }
    const nombre = document.createElement('span');
    nombre.className = 'nav-user';
    nombre.textContent = usuario.nombre;
    nav.replaceChildren(nombre);
    if (usuario.rol === 'cliente') {
        const pedidos = document.createElement('button');
        pedidos.type = 'button';
        pedidos.className = 'btn btn-outline';
        pedidos.textContent = 'Mis Pedidos';
        pedidos.addEventListener('click', abrirMisPedidos);
        nav.appendChild(pedidos);
    }
    if (usuario.rol === 'admin') {
        const admin = document.createElement('a');
        admin.className = 'btn btn-primary';
        admin.href = 'admin.html';
        admin.textContent = '⚙️ Panel Admin';
        nav.appendChild(admin);
    }
    const logout = document.createElement('button');
    logout.className = 'btn btn-outline';
    logout.textContent = 'Cerrar Sesión';
    logout.addEventListener('click', cerrarSesion);
    nav.appendChild(logout);
}

function autocompletarCliente() {
    const usuario = obtenerSesion();
    const campoNombre = document.getElementById('clienteNombre');
    if (usuario && usuario.rol === 'cliente') {
        campoNombre.value = usuario.nombre;
        campoNombre.readOnly = true;
    }
}

function configurarDialogoPedidos() {
    const dialog = document.getElementById('ordersDialog');
    const container = document.getElementById('customerOrdersList');
    document.getElementById('closeOrdersDialog').addEventListener('click', () => dialog.close());
    const footerOrdersLink = document.getElementById('footerOrdersLink');
    if (footerOrdersLink) {
        footerOrdersLink.addEventListener('click', abrirMisPedidos);
    }
    dialog.addEventListener('click', event => {
        if (event.target === dialog) dialog.close();
    });
    container.addEventListener('click', event => {
        const button = event.target.closest('[data-pedido-id]');
        if (!button || !container.contains(button)) return;
        descargarTicketPedido(button.dataset.pedidoId);
    });
}

async function abrirMisPedidos() {
    const dialog = document.getElementById('ordersDialog');
    const container = document.getElementById('customerOrdersList');
    dialog.showModal();
    container.innerHTML = '<div class="orders-loading">Cargando tus pedidos...</div>';

    try {
        const token = sessionStorage.getItem('easyproduct_token');
        const response = await fetch('/api/mis-pedidos', {
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await response.json();
        if (!response.ok) {
            if (response.status === 401) {
                sessionStorage.removeItem('easyproduct_token');
                sessionStorage.removeItem('easyproduct_usuario');
                actualizarNavegacion();
            }
            throw new Error(data.error || 'No se pudieron cargar tus pedidos');
        }
        misPedidos = data;
        renderMisPedidos();
    } catch (error) {
        console.error('No se pudieron cargar los pedidos del cliente:', error);
        container.innerHTML = `<p class="orders-message">${escaparHtml(error.message)}</p>`;
    }
}

function renderMisPedidos() {
    const container = document.getElementById('customerOrdersList');
    if (!misPedidos.length) {
        container.innerHTML = '<div class="orders-empty"><strong>Aún no tienes pedidos</strong><p>Cuando completes una compra, aparecerá aquí.</p></div>';
        return;
    }

    container.innerHTML = misPedidos.map(pedido => {
        const estado = ['pendiente', 'confirmado', 'entregado', 'cancelado'].includes(pedido.estado)
            ? pedido.estado
            : 'pendiente';
        const detalles = (pedido.detalles || []).map(item => `
            <li>
                <span>${Number(item.cantidad)} × ${escaparHtml(item.nombre_producto)}</span>
                <strong>${formatearMoneda(Number(item.subtotal) || Number(item.precio_unitario) * Number(item.cantidad))}</strong>
            </li>
        `).join('');
        return `
            <article class="customer-order">
                <div class="customer-order-heading">
                    <div><strong>Pedido #${String(Number(pedido.id_pedido)).padStart(4, '0')}</strong><time>${escaparHtml(formatearFechaPedido(pedido.fecha_pedido))}</time></div>
                    <span class="order-state status-${estado}">${estado[0].toUpperCase()}${estado.slice(1)}</span>
                </div>
                <ul class="customer-order-items">${detalles || '<li>Sin detalle disponible</li>'}</ul>
                <div class="customer-order-footer">
                    <strong>Total: ${formatearMoneda(pedido.total)}</strong>
                    <button class="btn btn-outline btn-small" type="button" data-pedido-id="${Number(pedido.id_pedido)}">Descargar Ticket</button>
                </div>
            </article>
        `;
    }).join('');
}

async function descargarTicketPedido(id) {
    let button = null;
    try {
        const pedido = misPedidos.find(item => Number(item.id_pedido) === Number(id));
        if (!pedido) throw new Error('No se encontró el pedido seleccionado.');
        button = document.querySelector(`[data-pedido-id="${Number(id)}"]`);
        if (button) {
            button.disabled = true;
            button.textContent = 'Generando...';
        }
        const JsPDF = (window.jspdf && window.jspdf.jsPDF) || window.jsPDF;
        if (!JsPDF) throw new Error('No se pudo cargar el generador de PDF.');

        let empresa = { nombre_empresa: 'EASYPRODUCT', logo_url: null };
        try {
            empresa = await esperarPromesaConTimeout(
                window.cargarIdentidadEmpresa(),
                2000,
                'La identidad de la empresa tardó demasiado en cargar'
            );
        } catch (error) {
            console.warn('No se pudo cargar la identidad para el ticket:', error);
        }
        let logoData = null;
        if (empresa.logo_url) {
            try {
                logoData = await esperarPromesaConTimeout(
                    window.cargarLogoEmpresaPdf(),
                    2000,
                    'El logo tardó demasiado en cargar'
                );
            } catch (error) {
                console.warn('No se pudo incluir el logo en el ticket:', error);
            }
        }

        const doc = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5' });
        const margen = 15;
        const anchoPagina = doc.internal.pageSize.getWidth();
        const altoPagina = doc.internal.pageSize.getHeight();
        const anchoContenido = anchoPagina - margen * 2;
        const numeroPedido = `#${String(Number(pedido.id_pedido)).padStart(4, '0')}`;
        const estado = String(pedido.estado || 'pendiente');
        const estadoCapitalizado = estado.charAt(0).toUpperCase() + estado.slice(1);
        const altoLogo = 19;
        let marcaX = margen;
        let marcaAncho = anchoContenido;
        let fondoEncabezado = margen + altoLogo;

        if (logoData) {
            try {
                const dimensiones = doc.getImageProperties(logoData);
                if (!dimensiones.width || !dimensiones.height) throw new Error('Dimensiones de logo inválidas');
                const escala = Math.min(25 / dimensiones.width, altoLogo / dimensiones.height);
                const logoAncho = dimensiones.width * escala;
                const logoAlto = dimensiones.height * escala;
                doc.addImage(logoData, 'PNG', margen, margen, logoAncho, logoAlto);
                marcaX = margen + 30;
                marcaAncho = anchoContenido - 30;
            } catch (error) {
                console.warn('No se pudo dibujar el logo en el ticket:', error);
            }
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(16);
        const nombreEmpresa = doc.splitTextToSize(empresa.nombre_empresa || 'EASYPRODUCT', marcaAncho);
        doc.text(nombreEmpresa, marcaX, margen + 7);
        fondoEncabezado = Math.max(fondoEncabezado, margen + 7 + nombreEmpresa.length * 6);

        const tituloY = fondoEncabezado + 7;
        doc.setFontSize(10);
        doc.setTextColor(91, 101, 120);
        doc.text('COMPROBANTE DE PEDIDO', margen, tituloY);
        doc.setDrawColor(220, 225, 233);
        doc.line(margen, tituloY + 5, anchoPagina - margen, tituloY + 5);

        let y = tituloY + 13;
        const escribirDato = (etiqueta, valor) => {
            const textoEtiqueta = `${etiqueta}:`;
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9);
            const anchoEtiqueta = doc.getTextWidth(textoEtiqueta) + 2;
            doc.text(textoEtiqueta, margen, y);
            doc.setFont('helvetica', 'normal');
            const lineas = doc.splitTextToSize(
                String(valor || '—'),
                anchoContenido - anchoEtiqueta
            );
            doc.text(lineas, margen + anchoEtiqueta, y);
            y += Math.max(4.5, lineas.length * 4.5) + 2.5;
        };

        escribirDato('Pedido', numeroPedido);
        escribirDato('Fecha y hora', formatearFechaPedido(pedido.fecha_pedido));
        escribirDato('Estado', estadoCapitalizado);
        escribirDato('Cliente', pedido.nombre_cliente || 'Cliente');
        if (pedido.telefono_cliente) escribirDato('Teléfono', pedido.telefono_cliente);
        if (pedido.direccion_entrega) escribirDato('Dirección', pedido.direccion_entrega);

        doc.setDrawColor(220, 225, 233);
        doc.line(margen, y + 1, anchoPagina - margen, y + 1);
        const detalles = pedido.detalles || [];
        let tablaFinalY;
        if (typeof doc.autoTable === 'function') {
            doc.autoTable({
                startY: y + 5,
                margin: { left: margen, right: margen, top: margen, bottom: margen },
                head: [['Cant.', 'Producto', 'P. Unit.', 'Subtotal']],
                body: detalles.map(item => [
                    String(Number(item.cantidad)),
                    String(item.nombre_producto || 'Producto'),
                    formatearMoneda(item.precio_unitario),
                    formatearMoneda(Number(item.subtotal) || Number(item.precio_unitario) * Number(item.cantidad))
                ]),
                theme: 'striped',
                styles: {
                    font: 'helvetica',
                    fontSize: 8,
                    cellPadding: 2.5,
                    overflow: 'linebreak',
                    valign: 'middle',
                    textColor: [39, 48, 64]
                },
                headStyles: { fillColor: [31, 41, 55], textColor: [255, 255, 255], fontStyle: 'bold' },
                alternateRowStyles: { fillColor: [246, 248, 251] },
                columnStyles: {
                    0: { cellWidth: 14, halign: 'center' },
                    1: { cellWidth: 56, halign: 'left' },
                    2: { cellWidth: 23, halign: 'right' },
                    3: { cellWidth: 25, halign: 'right' }
                }
            });
            tablaFinalY = doc.lastAutoTable && doc.lastAutoTable.finalY
                ? doc.lastAutoTable.finalY
                : y + 5;
        } else {
            console.warn('AutoTable no está disponible; se dibujará el detalle manualmente.');
            tablaFinalY = dibujarTablaDetallesManual(doc, detalles, margen, anchoPagina, altoPagina, y + 5);
        }

        let totalY = tablaFinalY + 10;
        if (totalY + 22 > altoPagina - margen) {
            doc.addPage();
            totalY = margen + 8;
        }
        doc.setDrawColor(203, 211, 223);
        doc.line(margen, totalY - 5, anchoPagina - margen, totalY - 5);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(91, 101, 120);
        doc.text('TOTAL PAGADO', anchoPagina - margen, totalY + 2, { align: 'right' });
        doc.setFontSize(17);
        doc.setTextColor(26, 38, 58);
        doc.text(formatearMoneda(pedido.total), anchoPagina - margen, totalY + 10, { align: 'right' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(91, 101, 120);
        doc.text('Gracias por tu compra.', anchoPagina / 2, totalY + 19, { align: 'center' });
        doc.save(`Ticket-Pedido-${pedido.id_pedido}.pdf`);
    } catch (err) {
        console.error(err);
        mostrarToast(`Error al generar ticket: ${err.message || 'Error desconocido'}`, 'error');
    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = 'Descargar Ticket';
        }
    }
}

function esperarPromesaConTimeout(promesa, milisegundos, mensaje) {
    return new Promise((resolve, reject) => {
        const timeoutId = window.setTimeout(
            () => reject(new Error(mensaje)),
            milisegundos
        );
        Promise.resolve(promesa).then(
            resultado => {
                window.clearTimeout(timeoutId);
                resolve(resultado);
            },
            error => {
                window.clearTimeout(timeoutId);
                reject(error);
            }
        );
    });
}

function dibujarTablaDetallesManual(doc, detalles, margen, anchoPagina, altoPagina, yInicial) {
    const anchos = [14, 56, 23, 25];
    const inicios = [margen, margen + anchos[0], margen + anchos[0] + anchos[1], margen + anchos[0] + anchos[1] + anchos[2]];
    const yLimite = altoPagina - margen;
    let y = yInicial;
    let fila = 0;

    const dibujarEncabezado = () => {
        if (y + 10 > yLimite) {
            doc.addPage();
            y = margen;
        }
        doc.setFillColor(31, 41, 55);
        doc.rect(margen, y, anchos.reduce((total, ancho) => total + ancho, 0), 9, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(255, 255, 255);
        doc.text('Cant.', inicios[0] + anchos[0] / 2, y + 6, { align: 'center' });
        doc.text('Producto', inicios[1] + 2, y + 6);
        doc.text('P. Unit.', inicios[2] + anchos[2] - 2, y + 6, { align: 'right' });
        doc.text('Subtotal', inicios[3] + anchos[3] - 2, y + 6, { align: 'right' });
        y += 9;
    };

    dibujarEncabezado();
    if (!detalles.length) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(39, 48, 64);
        doc.text('Sin productos registrados.', margen + 2, y + 6);
        return y + 10;
    }

    for (const item of detalles) {
        const lineas = doc.splitTextToSize(String(item.nombre_producto || 'Producto'), anchos[1] - 4);
        let inicioLinea = 0;
        let primeraParte = true;
        while (inicioLinea < lineas.length) {
            let lineasDisponibles = Math.floor((yLimite - y - 4) / 4);
            if (lineasDisponibles < 1) {
                doc.addPage();
                y = margen;
                dibujarEncabezado();
                lineasDisponibles = Math.floor((yLimite - y - 4) / 4);
            }
            const fragmento = lineas.slice(inicioLinea, inicioLinea + lineasDisponibles);
            const altoFila = Math.max(9, fragmento.length * 4 + 4);
            if (fila % 2 === 1) {
                doc.setFillColor(246, 248, 251);
                doc.rect(margen, y, anchos.reduce((total, ancho) => total + ancho, 0), altoFila, 'F');
            }
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            doc.setTextColor(39, 48, 64);
            doc.text(fragmento, inicios[1] + 2, y + 5);
            if (primeraParte) {
                const subtotal = Number(item.subtotal) || Number(item.precio_unitario) * Number(item.cantidad);
                doc.text(String(Number(item.cantidad)), inicios[0] + anchos[0] / 2, y + 5, { align: 'center' });
                doc.text(formatearMoneda(item.precio_unitario), inicios[2] + anchos[2] - 2, y + 5, { align: 'right' });
                doc.text(formatearMoneda(subtotal), inicios[3] + anchos[3] - 2, y + 5, { align: 'right' });
            }
            y += altoFila;
            inicioLinea += fragmento.length;
            primeraParte = false;
            if (inicioLinea < lineas.length) {
                doc.addPage();
                y = margen;
                dibujarEncabezado();
            }
        }
        doc.setDrawColor(225, 230, 239);
        doc.line(margen, y, anchoPagina - margen, y);
        y += 1;
        fila += 1;
    }
    return y;
}

function formatearFechaPedido(value) {
    const fecha = new Date(value);
    return Number.isNaN(fecha.getTime())
        ? 'Fecha no disponible'
        : fecha.toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
}

function formatearMoneda(value) {
    return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'USD' }).format(Number(value) || 0);
}

function cerrarSesion() {
    sessionStorage.removeItem('easyproduct_token');
    sessionStorage.removeItem('easyproduct_usuario');
    window.location.reload();
}

async function cargarConfig() {
    const res = await fetch('/api/config');
    const data = await leerRespuestaPublica(res);
    whatsappNumber = data.whatsapp;
}

async function cargarCategorias() {
    const res = await fetch('/api/categorias');
    const categorias = await leerRespuestaPublica(res);
    const select = document.getElementById('categoryFilter');
    select.innerHTML = '<option value="">Todas las categorías</option>';
    categorias.forEach(c => {
        const option = document.createElement('option');
        option.value = c.id_categoria;
        option.textContent = c.nombre;
        select.appendChild(option);
    });
    renderCategorias(categorias);
}

async function cargarProductos() {
    const res = await fetch('/api/productos');
    productos = await leerRespuestaPublica(res);
    // Mostrar solo disponibles al público
    renderProductos(productos.filter(p => p.disponible));
}

async function leerRespuestaPublica(response) {
    let data;
    try {
        data = await response.json();
    } catch (error) {
        if (!response.ok) throw new Error('No se pudieron cargar los datos de la tienda');
        throw error;
    }
    if (!response.ok) throw new Error(data.error || 'No se pudieron cargar los datos de la tienda');
    return data;
}

function renderCategorias(categorias) {
    const chips = document.getElementById('categoryChips');
    chips.innerHTML = `<button type="button" class="category-chip active" aria-pressed="true" onclick="seleccionarCategoria('')">Todos</button>` +
        categorias.map(category => `<button type="button" class="category-chip" aria-pressed="false" onclick="seleccionarCategoria('${Number(category.id_categoria)}')">${escaparHtml(category.nombre)}</button>`).join('');
}

function seleccionarCategoria(id) {
    document.getElementById('categoryFilter').value = id;
    document.querySelectorAll('.category-chip').forEach(chip => {
        const active = chip.getAttribute('onclick') === `seleccionarCategoria('${id}')`;
        chip.classList.toggle('active', active);
        chip.setAttribute('aria-pressed', String(active));
    });
    filtrarProductos();
}

function renderProductos(lista) {
    const grid = document.getElementById('productGrid');
    grid.setAttribute('aria-busy', 'false');
    if (lista.length === 0) {
        grid.innerHTML = '<div class="empty-state"><span class="empty-state-icon" aria-hidden="true">⌕</span><h3>No encontramos coincidencias</h3><p>Prueba con otra búsqueda o explora todas las categorías.</p><button class="btn btn-outline" type="button" onclick="limpiarFiltros()">Ver todo el catálogo</button></div>';
        return;
    }
    grid.innerHTML = lista.map((p, index) => {
        const estadoStock = describirStock(p.stock);
        return `
        <article class="card" style="--reveal-index: ${Math.min(index, 12)}">
            <div class="card-image-wrap">
                <button class="card-image-trigger" type="button" aria-label="Ver detalle de ${escaparHtml(p.nombre)}" onclick="abrirVisorProducto(${Number(p.id_producto)}, this)">
                    <img src="${escaparHtml(p.imagen_url || '')}" alt="${escaparHtml(p.nombre)}" onerror="this.src='https://placehold.co/600x450/f1f5f9/64748b?text=Producto'">
                    <span class="card-zoom-hint">🔍 Ver detalle</span>
                </button>
                <span class="card-availability ${estadoStock.cardClass}"><span></span>${estadoStock.text}</span>
            </div>
            <div class="card-body">
                <span class="card-cat">${escaparHtml(p.categoria_nombre || 'Productos')}</span>
                <h3 class="card-title"><button type="button" onclick="abrirVisorProducto(${Number(p.id_producto)}, this)">${escaparHtml(p.nombre)}</button></h3>
                <p class="card-desc">${escaparHtml(p.descripcion || 'Un producto seleccionado para ti.')}</p>
                <div class="card-footer">
                    <span class="price">$${parseFloat(p.precio).toFixed(2)}</span>
                    <button class="btn btn-primary add-cart-button" ${estadoStock.agotado ? 'disabled' : ''} onclick="agregarAlCarrito(${Number(p.id_producto)}, this)">${estadoStock.agotado ? 'Sin stock' : 'Agregar al carrito'}</button>
                </div>
            </div>
        </article>
    `;
    }).join('');
}

function filtrarProductos() {
    const texto = document.getElementById('searchInput').value.toLowerCase();
    const cat = document.getElementById('categoryFilter').value;
    document.getElementById('clearSearchButton').hidden = !texto;
    const filtrados = productos.filter(p => {
        const coincideTexto = String(p.nombre || '').toLowerCase().includes(texto) || (p.descripcion && p.descripcion.toLowerCase().includes(texto));
        const coincideCat = cat === '' || p.id_categoria == cat;
        return p.disponible && coincideTexto && coincideCat;
    });
    actualizarCategoriaActiva(cat);
    renderProductos(filtrados);
}

function actualizarCategoriaActiva(id) {
    document.querySelectorAll('.category-chip').forEach(chip => {
        const active = chip.getAttribute('onclick') === `seleccionarCategoria('${id}')`;
        chip.classList.toggle('active', active);
        chip.setAttribute('aria-pressed', String(active));
    });
}

function limpiarBusqueda() {
    document.getElementById('searchInput').value = '';
    filtrarProductos();
    document.getElementById('searchInput').focus();
}

function limpiarFiltros() {
    document.getElementById('searchInput').value = '';
    document.getElementById('categoryFilter').value = '';
    filtrarProductos();
}

function escaparHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

function mostrarToast(message, type = 'success') {
    const region = document.getElementById('toastRegion');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    region.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('visible'));
    window.setTimeout(() => {
        toast.classList.remove('visible');
        window.setTimeout(() => toast.remove(), 250);
    }, 3200);
}

// --- Lógica del Carrito ---
function toggleCart() {
    const drawer = document.getElementById('cartDrawer');
    const overlay = document.getElementById('overlay');
    const open = !drawer.classList.contains('open');
    drawer.classList.toggle('open', open);
    overlay.classList.toggle('open', open);
    overlay.setAttribute('aria-hidden', String(!open));
    document.body.classList.toggle('cart-open', open);
    drawer.setAttribute('aria-hidden', String(!open));
    drawer.setAttribute('aria-modal', String(open));
    document.querySelector('.btn-cart').setAttribute('aria-expanded', String(open));
    if (open) {
        drawer.querySelector('.drawer-header .qty-btn').focus();
        reproducirSonidoPop();
    }
    else document.querySelector('.btn-cart').focus();
}

function agregarAlCarrito(id, button) {
    const prod = productos.find(p => Number(p.id_producto) === Number(id));
    if (!prod) return;
    const stock = Number(prod.stock) || 0;
    const existe = carrito.find(item => Number(item.id_producto) === Number(id));
    if (stock <= 0 || (existe && existe.cantidad >= stock)) {
        mostrarToast(stock <= 0
            ? `${prod.nombre} está agotado.`
            : `Solo quedan ${stock} unidades de ${prod.nombre}.`, 'error');
        return;
    }
    if (existe) {
        existe.cantidad++;
    } else {
        carrito.push({ id_producto: prod.id_producto, nombre: prod.nombre, precio: parseFloat(prod.precio), cantidad: 1 });
    }
    guardarYRenderizar();
    reproducirSonidoPop();
    if (button) {
        button.textContent = '✓ Agregado';
        button.classList.add('is-added');
        window.setTimeout(() => {
            button.textContent = 'Agregar al carrito';
            button.classList.remove('is-added');
        }, 1300);
    }
    mostrarToast(`${prod.nombre} se agregó a tu carrito`);
}

function cambiarCantidad(id, delta) {
    const item = carrito.find(i => Number(i.id_producto) === Number(id));
    if (!item) return;
    if (delta > 0) {
        const producto = productos.find(p => Number(p.id_producto) === Number(id));
        const stock = producto ? Number(producto.stock) || 0 : 0;
        if (!producto || !producto.disponible) {
            mostrarToast('Este producto ya no está disponible.', 'error');
            return;
        }
        if (item.cantidad + delta > stock) {
            mostrarToast(`Solo quedan ${stock} unidades de ${producto.nombre}.`, 'error');
            return;
        }
    }
    item.cantidad += delta;
    if (item.cantidad <= 0) {
        carrito = carrito.filter(i => Number(i.id_producto) !== Number(id));
    }
    guardarYRenderizar();
}

function guardarYRenderizar() {
    localStorage.setItem('easyproduct_cart', JSON.stringify(carrito));
    renderCarrito();
}

function renderCarrito() {
    const container = document.getElementById('cartItems');
    const countBadge = document.getElementById('cart-count');
    const totalEl = document.getElementById('cartTotal');

    const totalItems = carrito.reduce((acc, i) => acc + i.cantidad, 0);
    const totalPrecio = carrito.reduce((acc, i) => acc + (i.precio * i.cantidad), 0);

    countBadge.textContent = totalItems;
    totalEl.textContent = `$${totalPrecio.toFixed(2)}`;
    countBadge.classList.remove('badge-pop');
    requestAnimationFrame(() => countBadge.classList.add('badge-pop'));

    if (carrito.length === 0) {
        container.innerHTML = '<div class="cart-empty"><span aria-hidden="true">🛍️</span><strong>Tu carrito está esperando</strong><p>Agrega productos y aparecerán aquí.</p></div>';
        return;
    }

    container.innerHTML = carrito.map(item => `
        <div class="cart-item">
            <div>
                <strong>${escaparHtml(item.nombre)}</strong>
                <div style="font-size:0.85rem; color:var(--muted)">$${item.precio.toFixed(2)} c/u</div>
            </div>
            <div class="qty-controls">
                <button class="qty-btn" aria-label="Quitar una unidad de ${escaparHtml(item.nombre)}" onclick="cambiarCantidad(${Number(item.id_producto)}, -1)">-</button>
                <span>${item.cantidad}</span>
                <button class="qty-btn" aria-label="Agregar una unidad de ${escaparHtml(item.nombre)}" ${!productos.some(producto => Number(producto.id_producto) === Number(item.id_producto) && producto.disponible && item.cantidad < Number(producto.stock)) ? 'disabled' : ''} onclick="cambiarCantidad(${Number(item.id_producto)}, 1)">+</button>
            </div>
        </div>
    `).join('');
}

async function enviarPedidoWhatsApp() {
    if (carrito.length === 0) return mostrarToast('Agrega al menos un producto al carrito.', 'error');
    const token = sessionStorage.getItem('easyproduct_token');
    const usuario = obtenerSesion();
    if (!token || !usuario) {
        sessionStorage.setItem('easyproduct_checkout_redirect', 'true');
        sessionStorage.setItem('easyproduct_login_notice', 'Inicia sesión o regístrate para finalizar tu compra. Tu carrito se conservará.');
        if (!token) sessionStorage.removeItem('easyproduct_usuario');
        window.location.href = 'login.html';
        return;
    }
    if (usuario.rol !== 'cliente') {
        return mostrarToast('Solo una cuenta de cliente puede finalizar una compra.', 'error');
    }
    const nombre = document.getElementById('clienteNombre').value.trim();
    const nombreInput = document.getElementById('clienteNombre');
    nombreInput.classList.toggle('input-invalid', !nombre);
    nombreInput.setAttribute('aria-invalid', String(!nombre));
    if (!nombre) {
        nombreInput.focus();
        return mostrarToast('Por favor ingresa tu nombre para el pedido.', 'error');
    }

    const telefono = document.getElementById('clienteTelefono').value.trim();
    const direccion = document.getElementById('clienteDireccion').value.trim();
    const total = carrito.reduce((acc, i) => acc + (i.precio * i.cantidad), 0);

    // 1. Guardar el pedido en MySQL local
    let idPedido = '';
    try {
        const res = await fetch('/api/pedidos', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({ nombre_cliente: nombre, telefono_cliente: telefono, direccion_entrega: direccion, items: carrito, total })
        });
        const data = await res.json();
        if (res.status === 401) {
            sessionStorage.setItem('easyproduct_checkout_redirect', 'true');
            sessionStorage.setItem('easyproduct_login_notice', 'Tu sesión expiró. Inicia sesión para finalizar la compra; tu carrito sigue guardado.');
            sessionStorage.removeItem('easyproduct_token');
            sessionStorage.removeItem('easyproduct_usuario');
            window.location.href = 'login.html';
            return;
        }
        if (!res.ok) throw new Error(data.error || 'No se pudo registrar el pedido');
        if (data.id_pedido) idPedido = ` #${data.id_pedido}`;
    } catch (e) {
        console.error('No se pudo guardar el pedido en la base de datos', e);
        return mostrarToast(e.message || 'No se pudo guardar el pedido. Inténtalo nuevamente.', 'error');
    }

    // 2. Construir mensaje de WhatsApp
    let mensaje = `Hola *EASYPRODUCT*, quiero realizar el siguiente pedido${idPedido}:\n\n`;
    mensaje += `*Cliente:* ${nombre}\n`;
    if (direccion) mensaje += `*Dirección:* ${direccion}\n`;
    mensaje += `\n*Detalle del pedido:*\n`;
    carrito.forEach(i => {
        mensaje += `• ${i.cantidad}x ${i.nombre} - $${(i.precio * i.cantidad).toFixed(2)}\n`;
    });
    mensaje += `\n*TOTAL A PAGAR: $${total.toFixed(2)}*`;

    const url = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(mensaje)}`;
    
    // Limpiar carrito y abrir WhatsApp
    carrito = [];
    guardarYRenderizar();
    mostrarToast('¡Pedido registrado! Abriendo WhatsApp…');
    window.open(url, '_blank');
}

document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && document.getElementById('cartDrawer').classList.contains('open')) toggleCart();
});