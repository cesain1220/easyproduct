let productos = [];
let carrito = JSON.parse(localStorage.getItem('easyproduct_cart')) || [];
let whatsappNumber = '';
let sonidosActivados = localStorage.getItem('easyproduct_sounds_enabled') !== 'false';
let audioContext = null;
let elementoAntesDelVisor = null;
let ultimoToqueZoom = 0;
let ignorarClickLightboxHasta = 0;

document.addEventListener('DOMContentLoaded', async () => {
    actualizarNavegacion();
    configurarControlSonido();
    configurarVisorProductos();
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
    if (!usuario) {
        nav.innerHTML = '<a class="btn btn-primary" href="login.html">Iniciar Sesión</a>';
        return;
    }
    const nombre = document.createElement('span');
    nombre.className = 'nav-user';
    nombre.textContent = usuario.nombre;
    nav.replaceChildren(nombre);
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
        const token = sessionStorage.getItem('easyproduct_token');
        const res = await fetch('/api/pedidos', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {})
            },
            body: JSON.stringify({ nombre_cliente: nombre, telefono_cliente: telefono, direccion_entrega: direccion, items: carrito, total })
        });
        const data = await res.json();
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