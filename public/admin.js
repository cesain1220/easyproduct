let listaProductos = [];
let listaCategorias = [];
let listaPedidos = [];
let imagenSeleccionadaUrl = null;
let logoSeleccionadoUrl = null;
let identidadActual = { nombre_empresa: 'EASYPRODUCT', logo_url: null };
let reporteVentas = null;
const tokenAdmin = sessionStorage.getItem('easyproduct_token');
const placeholderImage = 'https://via.placeholder.com/480x360?text=Vista+previa';
const productModal = document.getElementById('productModal');
const categoryModal = document.getElementById('categoryModal');

document.addEventListener('DOMContentLoaded', async () => {
    if (!tokenAdmin) return window.location.replace('login.html');
    try {
        const response = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${tokenAdmin}` } });
        const data = await response.json();
        if (!response.ok || data.usuario.rol !== 'admin') {
            sessionStorage.removeItem('easyproduct_token');
            sessionStorage.removeItem('easyproduct_usuario');
            return window.location.replace(response.ok ? 'index.html' : 'login.html');
        }
        document.getElementById('adminUser').textContent = data.usuario.nombre;
        await cargarDatosAdmin();
        await cargarIdentidadAdmin();
        inicializarFechasReporte();
        await cargarReporteVentas();
    } catch (error) {
        console.error('No se pudo validar la sesión administrativa:', error);
        window.location.replace('login.html');
    }
});

document.getElementById('openProductModal').addEventListener('click', () => abrirModalProducto());
document.getElementById('openCategoryModal').addEventListener('click', () => abrirModalCategoria());
document.getElementById('productsTab').addEventListener('click', () => cambiarPestana('products'));
document.getElementById('ordersTab').addEventListener('click', () => cambiarPestana('orders'));
document.getElementById('reportsTab').addEventListener('click', () => cambiarPestana('reports'));
document.getElementById('productSearch').addEventListener('input', renderTablaProductos);
document.getElementById('categoryFilter').addEventListener('change', renderTablaProductos);
document.getElementById('orderStatusFilter').addEventListener('change', renderTablaPedidos);
document.getElementById('imagen').addEventListener('change', previsualizarImagen);
document.getElementById('productForm').addEventListener('submit', guardarProducto);
document.getElementById('categoryForm').addEventListener('submit', guardarCategoria);
document.getElementById('companyForm').addEventListener('submit', guardarIdentidadEmpresa);
document.getElementById('companyLogoInput').addEventListener('change', previsualizarLogoEmpresa);
document.getElementById('removeCompanyLogo').addEventListener('click', quitarLogoEmpresa);
document.getElementById('salesReportForm').addEventListener('submit', event => {
    event.preventDefault();
    cargarReporteVentas();
});
document.getElementById('exportSalesPdf').addEventListener('click', exportarReportePdf);

document.querySelectorAll('[data-close-modal]').forEach(button => {
    button.addEventListener('click', () => button.closest('dialog').close());
});

for (const modal of [productModal, categoryModal]) {
    modal.addEventListener('click', event => {
        if (event.target === modal) modal.close();
    });
}

function cerrarSesionAdmin() {
    sessionStorage.removeItem('easyproduct_token');
    sessionStorage.removeItem('easyproduct_usuario');
    window.location.href = 'index.html';
}

async function adminFetch(url, options = {}) {
    const headers = { ...(options.headers || {}), Authorization: `Bearer ${tokenAdmin}` };
    const response = await fetch(url, { ...options, headers });
    if (response.status === 401 || response.status === 403) {
        sessionStorage.removeItem('easyproduct_token');
        sessionStorage.removeItem('easyproduct_usuario');
        window.location.replace(response.status === 403 ? 'index.html' : 'login.html');
    }
    return response;
}

async function cargarDatosAdmin() {
    const [statsResponse, productsResponse, categoriesResponse, ordersResponse] = await Promise.all([
        adminFetch('/api/admin/stats'),
        adminFetch('/api/admin/productos'),
        fetch('/api/categorias'),
        adminFetch('/api/pedidos')
    ]);
    const [stats, productos, categorias, pedidos] = await Promise.all([
        leerRespuesta(statsResponse),
        leerRespuesta(productsResponse),
        leerRespuesta(categoriesResponse),
        leerRespuesta(ordersResponse)
    ]);

    listaProductos = productos;
    listaCategorias = categorias;
    listaPedidos = pedidos;
    renderMetricas(stats);
    renderTablaProductos();
    renderTablaPedidos();
    renderCategorias();
}

async function cargarIdentidadAdmin() {
    try {
        identidadActual = await window.cargarIdentidadEmpresa();
        document.getElementById('companyName').value = identidadActual.nombre_empresa;
        actualizarVistaPreviaLogo(identidadActual.logo_url);
        document.getElementById('removeCompanyLogo').hidden = !identidadActual.logo_url;
    } catch (error) {
        console.error('No se pudo cargar la identidad para el panel:', error);
        mostrarToast(error.message, 'error');
    }
}

function actualizarVistaPreviaLogo(url) {
    const image = document.getElementById('companyLogoPreview');
    const placeholder = document.getElementById('companyLogoPlaceholder');
    image.onerror = () => {
        image.hidden = true;
        placeholder.hidden = false;
    };
    image.hidden = !url;
    placeholder.hidden = Boolean(url);
    if (url) image.src = url;
    else image.removeAttribute('src');
}

function previsualizarLogoEmpresa(event) {
    const file = event.target.files[0];
    if (!file) return;
    if (logoSeleccionadoUrl) URL.revokeObjectURL(logoSeleccionadoUrl);
    logoSeleccionadoUrl = URL.createObjectURL(file);
    actualizarVistaPreviaLogo(logoSeleccionadoUrl);
}

async function guardarIdentidadEmpresa(event) {
    event.preventDefault();
    const button = document.getElementById('saveCompany');
    const fileInput = document.getElementById('companyLogoInput');
    button.disabled = true;
    button.textContent = 'Guardando...';
    const formData = new FormData();
    formData.append('nombre_empresa', document.getElementById('companyName').value.trim());
    if (fileInput.files[0]) formData.append('logo', fileInput.files[0]);

    try {
        const response = await adminFetch('/api/empresa', { method: 'PUT', body: formData });
        const data = await leerRespuesta(response);
        identidadActual = { nombre_empresa: data.nombre_empresa, logo_url: data.logo_url };
        document.getElementById('companyName').value = data.nombre_empresa;
        document.getElementById('removeCompanyLogo').hidden = !data.logo_url;
        actualizarVistaPreviaLogo(data.logo_url);
        fileInput.value = '';
        liberarLogoSeleccionado();
        await window.cargarIdentidadEmpresa(true);
        mostrarToast(data.warning || 'La identidad de la empresa se guardó correctamente.', data.warning ? 'error' : 'success');
    } catch (error) {
        mostrarToast(error.message, 'error');
    } finally {
        button.disabled = false;
        button.textContent = 'Guardar cambios';
    }
}

async function quitarLogoEmpresa() {
    const button = document.getElementById('removeCompanyLogo');
    button.disabled = true;
    try {
        const response = await adminFetch('/api/empresa/logo', { method: 'DELETE' });
        const data = await leerRespuesta(response);
        identidadActual = { nombre_empresa: data.nombre_empresa, logo_url: null };
        document.getElementById('companyName').value = data.nombre_empresa;
        document.getElementById('companyLogoInput').value = '';
        actualizarVistaPreviaLogo(null);
        liberarLogoSeleccionado();
        button.hidden = true;
        await window.cargarIdentidadEmpresa(true);
        mostrarToast(data.warning || 'El logo se quitó correctamente.', data.warning ? 'error' : 'success');
    } catch (error) {
        mostrarToast(error.message, 'error');
    } finally {
        button.disabled = false;
    }
}

function liberarLogoSeleccionado() {
    if (logoSeleccionadoUrl) URL.revokeObjectURL(logoSeleccionadoUrl);
    logoSeleccionadoUrl = null;
}

async function leerRespuesta(response) {
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudieron cargar los datos del panel');
    return data;
}

function renderMetricas(stats) {
    document.getElementById('statRevenue').textContent = formatearMoneda(stats.ganancias_totales);
    document.getElementById('statPendingRevenue').textContent = formatearMoneda(stats.ingresos_pendientes);
    document.getElementById('statOrders').textContent = Number(stats.pedidos_totales);
    document.getElementById('statPendingOrders').textContent = `${Number(stats.pedidos_pendientes)} pendientes`;
    document.getElementById('statCompletedOrders').textContent = `${Number(stats.pedidos_completados)} completados`;
    document.getElementById('statProducts').textContent = Number(stats.productos_activos);
    document.getElementById('statCategories').textContent = Number(stats.categorias_totales);
    document.getElementById('productsCount').textContent = listaProductos.length;
    document.getElementById('ordersCount').textContent = listaPedidos.length;
}

function renderCategorias() {
    const options = listaCategorias.map(category =>
        `<option value="${Number(category.id_categoria)}">${escaparHtml(category.nombre)}</option>`
    ).join('');
    document.getElementById('id_categoria').innerHTML = options;
    document.getElementById('categoryFilter').innerHTML =
        '<option value="">Todas las categorías</option>' + options;
    document.getElementById('categoryList').innerHTML = listaCategorias.length
        ? listaCategorias.map(category => `<li>${escaparHtml(category.nombre)}</li>`).join('')
        : '<li class="category-list-empty">Aún no hay categorías.</li>';
}

function renderTablaProductos() {
    const tbody = document.getElementById('adminTableBody');
    const search = document.getElementById('productSearch').value.trim().toLocaleLowerCase();
    const categoryId = document.getElementById('categoryFilter').value;
    const visibles = listaProductos.filter(product => {
        const text = `${product.nombre || ''} ${product.descripcion || ''} ${product.categoria_nombre || ''}`.toLocaleLowerCase();
        return text.includes(search) && (!categoryId || String(product.id_categoria) === categoryId);
    });

    document.getElementById('productResultCount').textContent =
        `${visibles.length} de ${listaProductos.length} productos`;
    if (!visibles.length) {
        tbody.innerHTML = `<tr class="empty-row"><td class="table-empty" colspan="6">${listaProductos.length ? 'No hay productos que coincidan con el filtro.' : 'Todavía no hay productos en el inventario.'}</td></tr>`;
        return;
    }

    tbody.innerHTML = visibles.map(product => `
        <tr>
            <td data-label="Producto">
                <div class="product-cell">
                    <img src="${escaparHtml(product.imagen_url || placeholderImage)}" alt="" class="thumb" onerror="this.src='${placeholderImage}'">
                    <div class="product-cell-copy">
                        <strong>${escaparHtml(product.nombre)}</strong>
                        <small>${escaparHtml(product.descripcion || 'Sin descripción')}</small>
                    </div>
                </div>
            </td>
            <td data-label="Categoría">${escaparHtml(product.categoria_nombre || 'Sin categoría')}</td>
            <td data-label="Precio" class="price-cell">${formatearMoneda(product.precio)}</td>
            <td data-label="Stock"><span class="stock-status ${Number(product.stock) <= 0 ? 'stock-empty' : Number(product.stock) <= 5 ? 'stock-low' : 'stock-ok'}">${Number(product.stock)} unidades</span></td>
            <td data-label="Catálogo"><span class="product-status ${product.disponible ? 'is-active' : 'is-hidden'}">${product.disponible ? 'Visible' : 'Oculto'}</span></td>
            <td data-label="Acciones" class="row-actions">
                <button type="button" class="btn btn-small btn-edit" onclick="editarProducto(${Number(product.id_producto)})">Editar</button>
                <button type="button" class="btn btn-small ${product.disponible ? 'btn-hide-product' : 'btn-show-product'}" onclick="cambiarVisibilidadProducto(${Number(product.id_producto)})">${product.disponible ? 'Ocultar del catálogo' : 'Mostrar en catálogo'}</button>
            </td>
        </tr>
    `).join('');
}

function renderTablaPedidos() {
    const tbody = document.getElementById('ordersTableBody');
    document.getElementById('ordersCount').textContent = listaPedidos.length;
    if (!listaPedidos.length) {
        tbody.innerHTML = '<tr class="empty-row"><td class="table-empty" colspan="6">Todavía no hay pedidos recibidos.</td></tr>';
        return;
    }

    const estadoSeleccionado = document.getElementById('orderStatusFilter').value;
    const pedidosVisibles = estadoSeleccionado === 'todos'
        ? listaPedidos
        : listaPedidos.filter(order => order.estado === estadoSeleccionado);
    if (!pedidosVisibles.length) {
        tbody.innerHTML = '<tr class="empty-row"><td class="table-empty" colspan="6">No hay pedidos con ese estado.</td></tr>';
        return;
    }

    tbody.innerHTML = pedidosVisibles.map(order => {
        const date = order.fecha_pedido ? new Date(order.fecha_pedido).toLocaleString('es', {
            dateStyle: 'medium',
            timeStyle: 'short'
        }) : '—';
        const status = ['pendiente', 'confirmado', 'entregado', 'cancelado'].includes(order.estado)
            ? order.estado
            : 'pendiente';
        const details = (order.detalles || []).map(item =>
            `<li><span>${Number(item.cantidad)} × ${escaparHtml(item.nombre_producto)}</span><small>${formatearMoneda(item.subtotal ?? Number(item.precio_unitario) * Number(item.cantidad))}</small></li>`
        ).join('');
        const customer = order.nombre_cliente || order.usuario_nombre || 'Cliente';
        const contact = [
            order.telefono_cliente && `Tel. ${order.telefono_cliente}`,
            order.direccion_entrega && `Dirección: ${order.direccion_entrega}`
        ].filter(Boolean).map(escaparHtml).join('<br>');
        return `
            <tr>
                <td data-label="# Pedido"><span class="order-number">#${Number(order.id_pedido)}</span></td>
                <td data-label="Fecha y hora" class="order-date">${escaparHtml(date)}</td>
                <td data-label="Cliente">
                    <div class="customer-cell"><strong>${escaparHtml(customer)}</strong><small>${contact || 'Sin datos de contacto'}</small></div>
                </td>
                <td data-label="Productos"><ul class="order-items">${details || '<li>Sin detalle disponible</li>'}</ul></td>
                <td data-label="Total" class="price-cell">${formatearMoneda(order.total)}</td>
                <td data-label="Estado">
                    <select class="status-select status-${status}" aria-label="Estado del pedido ${Number(order.id_pedido)}" onchange="actualizarEstadoPedido(${Number(order.id_pedido)}, this.value)">
                        ${['pendiente', 'confirmado', 'entregado', 'cancelado'].map(option =>
                            `<option value="${option}" ${status === option ? 'selected' : ''} ${status === 'cancelado' && option !== 'cancelado' ? 'disabled' : ''}>${option[0].toUpperCase()}${option.slice(1)}</option>`
                        ).join('')}
                    </select>
                </td>
            </tr>
        `;
    }).join('');
    actualizarEstiloEstados();
}

function cambiarPestana(tab) {
    const mostrarProductos = tab === 'products';
    const mostrarPedidos = tab === 'orders';
    const mostrarReportes = tab === 'reports';
    document.getElementById('productsTab').classList.toggle('active', mostrarProductos);
    document.getElementById('productsTab').setAttribute('aria-selected', String(mostrarProductos));
    document.getElementById('ordersTab').classList.toggle('active', mostrarPedidos);
    document.getElementById('ordersTab').setAttribute('aria-selected', String(mostrarPedidos));
    document.getElementById('reportsTab').classList.toggle('active', mostrarReportes);
    document.getElementById('reportsTab').setAttribute('aria-selected', String(mostrarReportes));
    document.getElementById('productsPanel').hidden = !mostrarProductos;
    document.getElementById('ordersPanel').hidden = !mostrarPedidos;
    document.getElementById('reportsPanel').hidden = !mostrarReportes;
    document.getElementById('productSearch').closest('.admin-toolbar').classList.toggle('is-hidden', !mostrarProductos);
}

function inicializarFechasReporte() {
    const hoy = new Date();
    const formatoLocal = fecha => [
        fecha.getFullYear(),
        String(fecha.getMonth() + 1).padStart(2, '0'),
        String(fecha.getDate()).padStart(2, '0')
    ].join('-');
    document.getElementById('reportStart').value = formatoLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 1));
    document.getElementById('reportEnd').value = formatoLocal(hoy);
}

async function cargarReporteVentas() {
    const inicio = document.getElementById('reportStart').value;
    const fin = document.getElementById('reportEnd').value;
    const tbody = document.getElementById('salesReportTableBody');
    const button = document.getElementById('filterSalesReport');
    if (!inicio || !fin || inicio > fin) {
        mostrarToast('Selecciona un rango de fechas válido.', 'error');
        return;
    }

    button.disabled = true;
    button.textContent = 'Cargando...';
    document.getElementById('exportSalesPdf').disabled = true;
    tbody.innerHTML = '<tr class="empty-row"><td class="table-empty" colspan="6">Cargando reporte...</td></tr>';
    reporteVentas = null;
    try {
        const cantidad = document.getElementById('reportQuantity').value;
        const estado = document.getElementById('reportStatus').value;
        const query = new URLSearchParams({ inicio, fin, cantidad, estado });
        const response = await adminFetch(`/api/admin/reportes/ventas?${query.toString()}`);
        reporteVentas = await leerRespuesta(response);
        renderReporteVentas();
        document.getElementById('exportSalesPdf').disabled = false;
    } catch (error) {
        console.error('No se pudo cargar el reporte de ventas:', error);
        tbody.innerHTML = `<tr class="empty-row"><td class="table-empty" colspan="6">${escaparHtml(error.message)}</td></tr>`;
        mostrarToast(error.message, 'error');
    } finally {
        button.disabled = false;
        button.textContent = 'Filtrar';
    }
}

function renderReporteVentas() {
    document.getElementById('reportRevenue').textContent = formatearMoneda(reporteVentas.total_vendido);
    document.getElementById('reportCompleted').textContent = Number(reporteVentas.pedidos_completados);
    document.getElementById('reportAverage').textContent = formatearMoneda(reporteVentas.ticket_promedio);
    const tbody = document.getElementById('salesReportTableBody');
    if (!reporteVentas.pedidos.length) {
        tbody.innerHTML = '<tr class="empty-row"><td class="table-empty" colspan="6">No hay pedidos en este periodo.</td></tr>';
        return;
    }
    tbody.innerHTML = reporteVentas.pedidos.map(pedido => {
        const estado = ['pendiente', 'confirmado', 'entregado', 'cancelado'].includes(pedido.estado)
            ? pedido.estado
            : 'pendiente';
        const productos = (pedido.detalles || []).map(item =>
            `${Number(item.cantidad)} × ${escaparHtml(item.nombre_producto)}`
        ).join('<br>');
        return `
            <tr>
                <td data-label="# Pedido">#${Number(pedido.id_pedido)}</td>
                <td data-label="Fecha">${escaparHtml(formatearFechaReporte(pedido.fecha_pedido))}</td>
                <td data-label="Cliente">${escaparHtml(pedido.nombre_cliente || 'Cliente')}</td>
                <td data-label="Productos">${productos || '—'}</td>
                <td data-label="Total" class="price-cell">${formatearMoneda(pedido.total)}</td>
                <td data-label="Estado"><span class="order-state status-${estado}">${estado[0].toUpperCase()}${estado.slice(1)}</span></td>
            </tr>
        `;
    }).join('');
}

async function exportarReportePdf() {
    if (!reporteVentas) return;
    const JsPDF = (window.jspdf && window.jspdf.jsPDF) || window.jsPDF;
    if (!JsPDF) return mostrarToast('No se pudo cargar el generador de PDF.', 'error');
    const button = document.getElementById('exportSalesPdf');
    button.disabled = true;
    try {
        let empresa = { nombre_empresa: 'EASYPRODUCT', logo_url: null };
        try {
            empresa = await window.cargarIdentidadEmpresa();
        } catch (error) {
            console.warn('No se pudo cargar la identidad para el reporte:', error);
        }
        let logoData = null;
        if (empresa.logo_url) {
            try {
                logoData = await window.cargarLogoEmpresaPdf();
            } catch (error) {
                console.warn('No se pudo incluir el logo en el reporte:', error);
            }
        }
        const doc = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });
        const margen = 15;
        const anchoPagina = doc.internal.pageSize.getWidth();
        const altoPagina = doc.internal.pageSize.getHeight();
        const derecha = anchoPagina - margen;
        let nombreX = margen;
        let nombreAncho = 104;

        if (logoData) {
            const dimensiones = doc.getImageProperties(logoData);
            const escala = Math.min(27 / dimensiones.width, 19 / dimensiones.height);
            const logoAncho = dimensiones.width * escala;
            const logoAlto = dimensiones.height * escala;
            doc.addImage(logoData, 'PNG', margen, margen, logoAncho, logoAlto);
            nombreX = margen + 33;
            nombreAncho = 104 - 33;
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(15);
        const nombreEmpresa = doc.splitTextToSize(empresa.nombre_empresa || 'EASYPRODUCT', nombreAncho);
        doc.text(nombreEmpresa, nombreX, margen + 8);

        doc.setFontSize(16);
        doc.text('REPORTE DE VENTAS', derecha, margen + 3, { align: 'right' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        const fechaInicio = formatearFechaCortaReporte(reporteVentas.inicio);
        const fechaFin = formatearFechaCortaReporte(reporteVentas.fin);
        doc.text(`Desde: ${fechaInicio} — Hasta: ${fechaFin}`, derecha, margen + 10, { align: 'right' });
        const estadoReporte = reporteVentas.estado === 'todos'
            ? 'Todos los estados'
            : `Estado: ${reporteVentas.estado.charAt(0).toUpperCase()}${reporteVentas.estado.slice(1)}`;
        const cantidadReporte = reporteVentas.cantidad === 'todos'
            ? 'Todos los pedidos'
            : `Últimos ${Number(reporteVentas.cantidad).toLocaleString('es-MX')} pedidos`;
        doc.text(`${cantidadReporte} — ${estadoReporte}`, derecha, margen + 16, { align: 'right' });
        doc.text(
            `Generado: ${new Date().toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}`,
            derecha,
            margen + 22,
            { align: 'right' }
        );

        const separadorY = margen + 30;
        doc.setDrawColor(218, 224, 233);
        doc.line(margen, separadorY, derecha, separadorY);

        const pedidos = reporteVentas.pedidos || [];
        const pedidosValidos = pedidos.filter(pedido => pedido.estado !== 'cancelado').length;
        const tarjetasY = separadorY + 6;
        const tarjetaAlto = 25;
        const espacioTarjetas = 5;
        const tarjetaAncho = (anchoPagina - margen * 2 - espacioTarjetas * 2) / 3;
        const tarjetas = [
            { titulo: 'INGRESOS NETOS', valor: formatearMoneda(reporteVentas.total_vendido) },
            { titulo: 'PEDIDOS VÁLIDOS / TOTALES', valor: `${pedidosValidos} / ${pedidos.length}` },
            { titulo: 'TICKET PROMEDIO', valor: formatearMoneda(reporteVentas.ticket_promedio) }
        ];

        tarjetas.forEach((tarjeta, index) => {
            const x = margen + index * (tarjetaAncho + espacioTarjetas);
            doc.setFillColor(247, 249, 252);
            doc.setDrawColor(224, 229, 237);
            doc.roundedRect(x, tarjetasY, tarjetaAncho, tarjetaAlto, 2, 2, 'FD');
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            doc.setTextColor(91, 101, 120);
            doc.text(tarjeta.titulo, x + 5, tarjetasY + 8);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(13);
            doc.setTextColor(31, 41, 55);
            doc.text(tarjeta.valor, x + 5, tarjetasY + 18);
        });

        const estadosValidos = ['pendiente', 'confirmado', 'entregado', 'cancelado'];
        const totalNeto = Number(reporteVentas.total_vendido) || 0;
        doc.autoTable({
            startY: tarjetasY + tarjetaAlto + 7,
            margin: { top: 15, right: margen, bottom: 15, left: margen },
            head: [['# Pedido', 'Fecha', 'Cliente', 'Productos / Detalle', 'Estado', 'Total']],
            body: pedidos.map(pedido => {
                const estado = estadosValidos.includes(pedido.estado) ? pedido.estado : 'pendiente';
                const estadoCapitalizado = estado.charAt(0).toUpperCase() + estado.slice(1);
                const detalle = (pedido.detalles || []).map(item =>
                    `${Number(item.cantidad)} × ${item.nombre_producto || 'Producto'} — ${formatearMoneda(item.subtotal)}`
                ).join('\n') || '—';
                return [
                    `#${String(Number(pedido.id_pedido)).padStart(4, '0')}`,
                    formatearFechaReporte(pedido.fecha_pedido),
                    pedido.nombre_cliente || 'Cliente',
                    detalle,
                    estadoCapitalizado,
                    formatearMoneda(pedido.total)
                ];
            }),
            foot: [[
                { content: 'Total General del Periodo', colSpan: 5, styles: { halign: 'right' } },
                formatearMoneda(totalNeto)
            ]],
            showFoot: 'lastPage',
            theme: 'striped',
            styles: {
                font: 'helvetica',
                fontSize: 8,
                cellPadding: 2.5,
                overflow: 'linebreak',
                valign: 'middle',
                textColor: [39, 48, 64],
                lineColor: [226, 231, 238],
                lineWidth: 0.1
            },
            headStyles: { fillColor: [31, 41, 55], textColor: [255, 255, 255], fontStyle: 'bold' },
            footStyles: { fillColor: [235, 239, 246], textColor: [31, 41, 55], fontStyle: 'bold' },
            alternateRowStyles: { fillColor: [247, 249, 252] },
            columnStyles: {
                0: { cellWidth: 18 },
                1: { cellWidth: 30 },
                2: { cellWidth: 37 },
                3: { cellWidth: 103.4 },
                4: { cellWidth: 36 },
                5: { cellWidth: 25, halign: 'right' }
            },
            didParseCell: data => {
                if (data.section === 'body' && data.column.index === 4 && data.cell.raw === 'Cancelado') {
                    data.cell.styles.textColor = [185, 28, 28];
                }
                if (data.section === 'foot' && data.column.index === 5) {
                    data.cell.styles.halign = 'right';
                }
            }
        });

        const totalPaginas = doc.getNumberOfPages();
        for (let pagina = 1; pagina <= totalPaginas; pagina += 1) {
            doc.setPage(pagina);
            doc.setDrawColor(218, 224, 233);
            doc.line(margen, altoPagina - 10, derecha, altoPagina - 10);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            doc.setTextColor(112, 121, 137);
            doc.text(`Página ${pagina} de ${totalPaginas}`, derecha, altoPagina - 5, { align: 'right' });
        }
        doc.save(`reporte-ventas-${reporteVentas.inicio}-${reporteVentas.fin}-${reporteVentas.estado}-${reporteVentas.cantidad}.pdf`);
    } catch (error) {
        console.error('No se pudo exportar el reporte PDF:', error);
        mostrarToast('No se pudo exportar el reporte PDF.', 'error');
    } finally {
        button.disabled = false;
    }
}

function formatearFechaReporte(value) {
    const fecha = new Date(value);
    return Number.isNaN(fecha.getTime())
        ? 'Fecha no disponible'
        : fecha.toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
}

function formatearFechaCortaReporte(value) {
    const partes = String(value || '').split('-');
    return partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : String(value || '—');
}

function abrirModalProducto(product = null) {
    document.getElementById('productForm').reset();
    document.getElementById('productId').value = product ? product.id_producto : '';
    document.getElementById('formTitle').textContent = product ? 'Editar producto' : 'Nuevo producto';
    document.getElementById('btnSave').textContent = product ? 'Guardar cambios' : 'Guardar producto';
    document.getElementById('nombre').value = product ? product.nombre : '';
    document.getElementById('id_categoria').value = product
        ? product.id_categoria
        : listaCategorias.length ? listaCategorias[0].id_categoria : '';
    document.getElementById('precio').value = product ? product.precio : '';
    document.getElementById('stock').value = product ? Number(product.stock) : 0;
    document.getElementById('descripcion').value = product ? product.descripcion || '' : '';
    document.getElementById('disponible').value = product && !product.disponible ? 'false' : 'true';
    document.getElementById('imagePreview').src = product && product.imagen_url ? product.imagen_url : placeholderImage;
    productModal.showModal();
}

function editarProducto(id) {
    const product = listaProductos.find(item => Number(item.id_producto) === Number(id));
    if (product) abrirModalProducto(product);
}

function previsualizarImagen(event) {
    const file = event.target.files[0];
    if (!file) return;
    if (imagenSeleccionadaUrl) URL.revokeObjectURL(imagenSeleccionadaUrl);
    imagenSeleccionadaUrl = URL.createObjectURL(file);
    document.getElementById('imagePreview').src = imagenSeleccionadaUrl;
}

async function guardarProducto(event) {
    event.preventDefault();
    const button = document.getElementById('btnSave');
    button.disabled = true;
    button.textContent = 'Guardando...';
    const id = document.getElementById('productId').value;
    const formData = new FormData();
    formData.append('nombre', document.getElementById('nombre').value.trim());
    formData.append('id_categoria', document.getElementById('id_categoria').value);
    formData.append('precio', document.getElementById('precio').value);
    formData.append('stock', document.getElementById('stock').value);
    formData.append('descripcion', document.getElementById('descripcion').value.trim());
    formData.append('disponible', document.getElementById('disponible').value);
    const file = document.getElementById('imagen').files[0];
    if (file) formData.append('imagen', file);

    try {
        const response = await adminFetch(id ? `/api/productos/${id}` : '/api/productos', {
            method: id ? 'PUT' : 'POST',
            body: formData
        });
        const data = await leerRespuesta(response);
        productModal.close();
        liberarImagenSeleccionada();
        await cargarDatosAdmin();
        mostrarToast(id ? 'Producto actualizado correctamente.' : 'Producto creado correctamente.');
    } catch (error) {
        mostrarToast(error.message, 'error');
    } finally {
        button.disabled = false;
        button.textContent = id ? 'Guardar cambios' : 'Guardar producto';
    }
}

async function cambiarVisibilidadProducto(id) {
    const product = listaProductos.find(item => Number(item.id_producto) === Number(id));
    if (!product) return;
    try {
        const response = await adminFetch(`/api/productos/${id}/visibilidad`, { method: 'PATCH' });
        await leerRespuesta(response);
        await cargarDatosAdmin();
        mostrarToast(product.disponible ? 'Producto ocultado del catálogo.' : 'Producto visible en el catálogo.');
    } catch (error) {
        mostrarToast(error.message, 'error');
    }
}

function abrirModalCategoria() {
    document.getElementById('categoryForm').reset();
    const message = document.getElementById('categoryMessage');
    message.textContent = '';
    message.className = 'category-message';
    document.getElementById('btnSaveCategory').disabled = false;
    renderCategorias();
    categoryModal.showModal();
}

async function guardarCategoria(event) {
    event.preventDefault();
    const button = document.getElementById('btnSaveCategory');
    const message = document.getElementById('categoryMessage');
    button.disabled = true;
    message.textContent = '';
    message.className = 'category-message';
    try {
        const response = await adminFetch('/api/categorias', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ nombre: document.getElementById('categoryName').value.trim() })
        });
        const data = await leerRespuesta(response);
        await cargarDatosAdmin();
        abrirModalCategoria();
        message.textContent = data.message;
        message.classList.add('success');
    } catch (error) {
        message.textContent = error.message;
        message.classList.add('error');
    } finally {
        button.disabled = false;
    }
}

async function actualizarEstadoPedido(id, estado) {
    const select = document.querySelector(`.status-select[aria-label="Estado del pedido ${Number(id)}"]`);
    if (select) select.disabled = true;
    try {
        const response = await adminFetch(`/api/pedidos/${id}/estado`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ estado })
        });
        await leerRespuesta(response);
        await cargarDatosAdmin();
        mostrarToast('Estado del pedido actualizado.');
    } catch (error) {
        mostrarToast(error.message, 'error');
        await cargarDatosAdmin();
    }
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

function actualizarEstiloEstados() {
    document.querySelectorAll('.status-select').forEach(select => {
        select.className = `status-select status-${select.value}`;
    });
}

function formatearMoneda(value) {
    return new Intl.NumberFormat('es', { style: 'currency', currency: 'USD' }).format(Number(value) || 0);
}

function escaparHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

function liberarImagenSeleccionada() {
    if (imagenSeleccionadaUrl) URL.revokeObjectURL(imagenSeleccionadaUrl);
    imagenSeleccionadaUrl = null;
}

productModal.addEventListener('close', liberarImagenSeleccionada);
