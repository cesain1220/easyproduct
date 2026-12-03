require('dotenv').config();
const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

const app = express();
app.use(cors());
app.use(express.json());
app.use('/vendor/jspdf', express.static(path.join(__dirname, 'node_modules', 'jspdf', 'dist')));
app.use('/vendor/jspdf-autotable', express.static(path.join(__dirname, 'node_modules', 'jspdf-autotable', 'dist')));
app.use(express.static(path.join(__dirname, 'public')));

// ===== Cloudinary =====
if (!process.env.CLOUDINARY_URL) {
    cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET
    });
}

const cloudinaryListo = Boolean(
    process.env.CLOUDINARY_URL ||
    (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET)
);

if (!cloudinaryListo) {
    console.warn('Cloudinary no está configurado: no se podrán subir imágenes de productos.');
}

const IMAGEN_POR_DEFECTO = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='300' viewBox='0 0 400 300'%3E%3Crect width='400' height='300' fill='%23e2e8f0'/%3E%3Ctext x='50%25' y='50%25' dominant-baseline='middle' text-anchor='middle' font-family='sans-serif' font-size='18' fill='%2364748b'%3ESin imagen%3C/text%3E%3C/svg%3E";
const TIPOS_IMAGEN = ['image/jpeg', 'image/png', 'image/webp'];
const TIPOS_LOGO = [...TIPOS_IMAGEN, 'image/svg+xml'];
const MAX_IMAGEN = 5 * 1024 * 1024;

// ===== Multer: en memoria, 1 imagen, máx. 5 MB, solo JPG/PNG/WEBP =====
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMAGEN, files: 1 },
    fileFilter: (req, file, cb) =>
        TIPOS_IMAGEN.includes(file.mimetype)
            ? cb(null, true)
            : cb(new Error('Solo se permiten imágenes JPG, PNG o WEBP'))
});

const recibirImagen = (req, res, next) => {
    upload.single('imagen')(req, res, (err) => {
        if (!err) return next();
        const mensaje = err.code === 'LIMIT_FILE_SIZE'
            ? 'La imagen no puede pasar de 5 MB'
            : err.message;
        res.status(400).json({ error: mensaje });
    });
};

const uploadLogo = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMAGEN, files: 1 },
    fileFilter: (req, file, cb) =>
        TIPOS_LOGO.includes(file.mimetype)
            ? cb(null, true)
            : cb(new Error('El logo debe ser JPG, PNG, WEBP o SVG'))
});

const recibirLogo = (req, res, next) => {
    uploadLogo.single('logo')(req, res, (err) => {
        if (!err) return next();
        const mensaje = err.code === 'LIMIT_FILE_SIZE'
            ? 'El logo no puede pasar de 5 MB'
            : err.message;
        res.status(400).json({ error: mensaje });
    });
};

const subirACloudinary = (fileBuffer, folder = 'easyproduct', transformar = true) => new Promise((resolve, reject) => {
    const options = { folder, resource_type: 'image' };
    if (transformar) {
        options.transformation = [
            { width: 1200, height: 1200, crop: 'limit' },
            { quality: 'auto', fetch_format: 'auto' }
        ];
    }
    const stream = cloudinary.uploader.upload_stream(
        options,
        (error, result) => (error ? reject(error) : resolve(result))
    );
    stream.end(fileBuffer);
});

const borrarImagen = async (publicId) => {
    if (!publicId || !cloudinaryListo) return;
    try {
        await cloudinary.uploader.destroy(publicId);
    } catch (e) {
        console.warn('No se pudo borrar la imagen de Cloudinary:', publicId, e.message);
    }
};

const eliminarLogoCloudinary = async (publicId) => {
    if (!publicId) return;
    if (!cloudinaryListo) throw new Error('Cloudinary no está configurado');
    const result = await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
    if (!['ok', 'not found'].includes(result.result)) {
        throw new Error(`Cloudinary respondió: ${result.result || 'resultado desconocido'}`);
    }
};

function leerProducto(body) {
    const nombre = String(body.nombre || '').trim();
    const descripcion = String(body.descripcion || '').trim().slice(0, 1000);
    const precio = Number(body.precio);
    const id_categoria = Number(body.id_categoria);
    const stockProvided = body.stock !== undefined;
    const stock = stockProvided ? Number(body.stock) : 0;

    if (!nombre || nombre.length > 180) return { error: 'El nombre es obligatorio (máx. 180 caracteres)' };
    if (!Number.isFinite(precio) || precio < 0 || precio > 1000000) return { error: 'El precio no es válido' };
    if (!Number.isInteger(id_categoria) || id_categoria <= 0) return { error: 'Elige una categoría' };
    if ((stockProvided && (body.stock === null || body.stock === '' ||
        !['number', 'string'].includes(typeof body.stock))) ||
        !Number.isInteger(stock) || stock < 0 || stock > 2147483647) {
        return { error: 'El stock debe ser un número entero mayor o igual a cero' };
    }

    return {
        nombre,
        descripcion,
        precio,
        id_categoria,
        stock,
        disponible: body.disponible === 'false' ? 0 : 1
    };
}

const dbHost = process.env.DB_HOST;
const dbPort = Number(process.env.DB_PORT) || 3306;
const isRemoteDatabase = dbHost && dbHost !== 'localhost' && dbHost !== '127.0.0.1';

// Pool de conexión a MySQL
const pool = mysql.createPool({
    host: dbHost,
    port: dbPort,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ...(isRemoteDatabase ? { ssl: { rejectUnauthorized: false } } : {}),
    waitForConnections: true,
    connectionLimit: 10
});

const jwtSecret = process.env.JWT_SECRET || crypto.randomBytes(64).toString('hex');
if (!process.env.JWT_SECRET) {
    console.warn('JWT_SECRET no está configurado; los tokens dejarán de ser válidos al reiniciar el servidor.');
}

async function authenticate(req, res, next) {
    const authorization = req.headers.authorization || '';
    const [scheme, token] = authorization.split(' ');
    if (scheme !== 'Bearer' || !token) {
        return res.status(401).json({ error: 'Autenticación requerida' });
    }

    try {
        const payload = jwt.verify(token, jwtSecret);
        const [users] = await pool.query(
            'SELECT id_usuario, nombre, email, rol FROM usuarios WHERE id_usuario = ? AND activo = TRUE',
            [payload.id_usuario]
        );
        if (users.length === 0) return res.status(401).json({ error: 'Sesión inválida o usuario inactivo' });
        req.user = users[0];
        next();
    } catch (error) {
        if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
            return res.status(401).json({ error: 'Token inválido o expirado' });
        }
        console.error('Error al validar autenticación:', error);
        res.status(500).json({ error: 'No se pudo validar la sesión' });
    }
}

function requireAdmin(req, res, next) {
    if (req.user.rol !== 'admin') {
        return res.status(403).json({ error: 'Se requieren permisos de administrador' });
    }
    next();
}

// ================= RUTAS API =================

app.post('/api/auth/register', async (req, res) => {
    try {
        const nombre = typeof req.body.nombre === 'string' ? req.body.nombre.trim() : '';
        const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        const password = typeof req.body.password === 'string' ? req.body.password : '';

        if (!nombre || nombre.length > 150 || !email || email.length > 255 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
            return res.status(400).json({ error: 'Ingresa nombre, email válido y contraseña de al menos 8 caracteres' });
        }

        const [existingUsers] = await pool.query('SELECT id_usuario FROM usuarios WHERE email = ?', [email]);
        if (existingUsers.length > 0) return res.status(409).json({ error: 'Ese email ya está registrado' });
        const passwordHash = await bcrypt.hash(password, 12);
        const [result] = await pool.query(
            'INSERT INTO usuarios (nombre, email, password_hash, rol, activo) VALUES (?, ?, ?, ?, TRUE)',
            [nombre, email, passwordHash, 'cliente']
        );
        const usuario = { id_usuario: result.insertId, nombre, email, rol: 'cliente' };
        const token = jwt.sign({ id_usuario: result.insertId }, jwtSecret, { expiresIn: '8h' });
        res.status(201).json({ id_usuario: result.insertId, token, usuario, message: 'Cuenta creada correctamente.' });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Ese email ya está registrado' });
        console.error('Error al registrar usuario:', error);
        res.status(500).json({ error: 'No se pudo completar el registro' });
    }
});

app.post('/api/auth/login', async (req, res) => {
    try {
        const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        const password = typeof req.body.password === 'string' ? req.body.password : '';
        const [users] = await pool.query(
            'SELECT id_usuario, nombre, email, password_hash, rol FROM usuarios WHERE email = ? AND activo = TRUE',
            [email]
        );
        if (users.length === 0 || !(await bcrypt.compare(password, users[0].password_hash))) {
            return res.status(401).json({ error: 'Email o contraseña incorrectos' });
        }

        const user = users[0];
        if (!['admin', 'cliente'].includes(user.rol)) {
            return res.status(403).json({ error: 'El rol de esta cuenta no está permitido' });
        }
        const usuario = { id_usuario: user.id_usuario, nombre: user.nombre, email: user.email, rol: user.rol };
        const token = jwt.sign({ id_usuario: user.id_usuario }, jwtSecret, { expiresIn: '8h' });
        res.json({ token, usuario });
    } catch (error) {
        console.error('Error al iniciar sesión:', error);
        res.status(500).json({ error: 'No se pudo iniciar sesión' });
    }
});

app.get('/api/auth/me', authenticate, (req, res) => {
    res.json({ usuario: req.user });
});

app.get('/api/config', (req, res) => {
    res.json({ whatsapp: process.env.WHATSAPP_NUMBER || '' });
});

async function leerConfiguracionEmpresa() {
    const [rows] = await pool.query(
        `SELECT id_usuario, COALESCE(nombre_empresa, 'EASYPRODUCT') AS nombre_empresa,
                logo_url, logo_public_id
         FROM usuarios
         WHERE rol = 'admin'
         ORDER BY id_usuario ASC
         LIMIT 1`
    );
    return rows[0] || {
        id_usuario: null,
        nombre_empresa: 'EASYPRODUCT',
        logo_url: null,
        logo_public_id: null
    };
}

app.get('/api/empresa', async (req, res) => {
    try {
        const empresa = await leerConfiguracionEmpresa();
        res.json({
            nombre_empresa: empresa.nombre_empresa || 'EASYPRODUCT',
            logo_url: empresa.logo_url || null
        });
    } catch (error) {
        console.error('Error al obtener la identidad de la empresa:', error);
        res.status(500).json({ error: 'No se pudo cargar la configuración de empresa' });
    }
});

app.put('/api/empresa', authenticate, requireAdmin, recibirLogo, async (req, res) => {
    let subida = null;
    try {
        const nombreEnviado = Object.prototype.hasOwnProperty.call(req.body, 'nombre_empresa');
        if (nombreEnviado && typeof req.body.nombre_empresa !== 'string') {
            return res.status(400).json({ error: 'El nombre de la empresa no es válido' });
        }
        const nombreSolicitado = nombreEnviado ? req.body.nombre_empresa.trim() : '';
        if (nombreEnviado && (!nombreSolicitado || nombreSolicitado.length > 150)) {
            return res.status(400).json({ error: 'El nombre de la empresa es obligatorio (máx. 150 caracteres)' });
        }
        if (!nombreEnviado && !req.file) {
            return res.status(400).json({ error: 'Indica un nombre o selecciona un logo para guardar' });
        }

        const actual = await leerConfiguracionEmpresa();
        if (!actual.id_usuario) {
            return res.status(404).json({ error: 'No se encontró un usuario administrador para guardar la identidad' });
        }
        if (req.file && !cloudinaryListo) {
            return res.status(503).json({ error: 'El almacenamiento de logos no está configurado en el servidor' });
        }
        if (req.file) {
            subida = await subirACloudinary(req.file.buffer, 'easyproduct/branding', false);
            if (!subida.secure_url || !subida.public_id) {
                throw new Error('Cloudinary no devolvió los datos esperados del logo');
            }
        }

        const nombre_empresa = nombreEnviado ? nombreSolicitado : actual.nombre_empresa;
        const logo_url = subida ? subida.secure_url : actual.logo_url;
        const logo_public_id = subida ? subida.public_id : actual.logo_public_id;
        await pool.query(
            `UPDATE usuarios
             SET nombre_empresa = ?, logo_url = ?, logo_public_id = ?
             WHERE id_usuario = ? AND rol = 'admin'`,
            [nombre_empresa, logo_url, logo_public_id, actual.id_usuario]
        );

        let warning;
        if (subida && actual.logo_public_id && actual.logo_public_id !== subida.public_id) {
            try {
                await eliminarLogoCloudinary(actual.logo_public_id);
            } catch (error) {
                console.error('No se pudo eliminar el logo anterior de Cloudinary:', error);
                warning = 'La identidad se guardó, pero no se pudo eliminar el archivo anterior de Cloudinary.';
            }
        }

        res.json({ nombre_empresa, logo_url, ...(warning ? { warning } : {}) });
    } catch (error) {
        if (subida) await borrarImagen(subida.public_id);
        console.error('Error al actualizar la identidad de la empresa:', error);
        res.status(500).json({ error: 'No se pudo actualizar la configuración de empresa' });
    }
});

app.delete('/api/empresa/logo', authenticate, requireAdmin, async (req, res) => {
    try {
        const actual = await leerConfiguracionEmpresa();
        if (!actual.id_usuario) {
            return res.status(404).json({ error: 'No se encontró un usuario administrador para quitar el logo' });
        }
        await pool.query(
            `UPDATE usuarios
             SET logo_url = NULL, logo_public_id = NULL
             WHERE id_usuario = ? AND rol = 'admin'`,
            [actual.id_usuario]
        );

        let warning;
        if (actual.logo_public_id) {
            try {
                await eliminarLogoCloudinary(actual.logo_public_id);
            } catch (error) {
                console.error('No se pudo eliminar el logo de Cloudinary:', error);
                warning = 'Se quitó el logo de la tienda, pero no se pudo eliminar el archivo anterior de Cloudinary.';
            }
        }

        res.json({
            nombre_empresa: actual.nombre_empresa || 'EASYPRODUCT',
            logo_url: null,
            ...(warning ? { warning } : {})
        });
    } catch (error) {
        console.error('Error al quitar el logo de la empresa:', error);
        res.status(500).json({ error: 'No se pudo quitar el logo de la empresa' });
    }
});

app.get('/api/categorias', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT * FROM categorias WHERE activo = TRUE');
        res.json(rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.post('/api/categorias', authenticate, requireAdmin, async (req, res) => {
    const nombre = typeof req.body.nombre === 'string' ? req.body.nombre.trim() : '';
    if (!nombre) return res.status(400).json({ error: 'El nombre de la categoría es obligatorio' });
    try {
        const [result] = await pool.query('INSERT INTO categorias (nombre, activo) VALUES (?, TRUE)', [nombre]);
        res.status(201).json({ id_categoria: result.insertId, nombre, message: 'Categoría creada' });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Ya existe una categoría con ese nombre' });
        console.error('Error al crear categoría:', error);
        res.status(500).json({ error: 'No se pudo crear la categoría' });
    }
});

// 1. READ: Público (solo disponibles) y Admin (todos)
app.get('/api/productos', async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT p.*, c.nombre AS categoria_nombre 
            FROM productos p
            INNER JOIN categorias c ON p.id_categoria = c.id_categoria
            WHERE p.disponible = TRUE
            ORDER BY p.id_producto DESC
        `);
        res.json(rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/admin/productos', authenticate, requireAdmin, async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT p.*, c.nombre AS categoria_nombre 
            FROM productos p
            INNER JOIN categorias c ON p.id_categoria = c.id_categoria
            ORDER BY p.id_producto DESC
        `);
        res.json(rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// 2. CREATE: Crear producto + subir imagen a Cloudinary
app.post('/api/productos', authenticate, requireAdmin, recibirImagen, async (req, res) => {
    let subida = null;
    try {
        const p = leerProducto(req.body);
        if (p.error) return res.status(400).json({ error: p.error });

        let imagen_url = IMAGEN_POR_DEFECTO;
        let imagen_public_id = null;

        if (req.file) {
            if (!cloudinaryListo) {
                return res.status(503).json({ error: 'El almacenamiento de imágenes no está configurado en el servidor' });
            }
            subida = await subirACloudinary(req.file.buffer);
            imagen_url = subida.secure_url;
            imagen_public_id = subida.public_id;
        }

        const [result] = await pool.query(
            `INSERT INTO productos (id_categoria, nombre, descripcion, precio, imagen_url, imagen_public_id, stock, disponible)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [p.id_categoria, p.nombre, p.descripcion, p.precio, imagen_url, imagen_public_id, p.stock, p.disponible]
        );

        res.status(201).json({ id_producto: result.insertId, message: 'Producto creado correctamente' });
    } catch (error) {
        if (subida) await borrarImagen(subida.public_id);
        if (error.code === 'ER_NO_REFERENCED_ROW_2') return res.status(400).json({ error: 'La categoría no existe' });
        console.error('Error al crear producto:', error);
        res.status(500).json({ error: 'No se pudo crear el producto' });
    }
});

// 3. UPDATE: Actualizar producto
app.put('/api/productos/:id', authenticate, requireAdmin, recibirImagen, async (req, res) => {
    let subida = null;
    try {
        const p = leerProducto(req.body);
        if (p.error) return res.status(400).json({ error: p.error });

        const [actual] = await pool.query('SELECT imagen_url, imagen_public_id FROM productos WHERE id_producto = ?', [req.params.id]);
        if (actual.length === 0) return res.status(404).json({ error: 'Producto no encontrado' });

        let imagen_url = actual[0].imagen_url;
        let imagen_public_id = actual[0].imagen_public_id;
        const anterior = actual[0].imagen_public_id;

        if (req.file) {
            if (!cloudinaryListo) {
                return res.status(503).json({ error: 'El almacenamiento de imágenes no está configurado en el servidor' });
            }
            subida = await subirACloudinary(req.file.buffer);
            imagen_url = subida.secure_url;
            imagen_public_id = subida.public_id;
        }

        await pool.query(
            `UPDATE productos 
             SET id_categoria = ?, nombre = ?, descripcion = ?, precio = ?, imagen_url = ?, imagen_public_id = ?, stock = ?, disponible = ?
             WHERE id_producto = ?`,
            [p.id_categoria, p.nombre, p.descripcion, p.precio, imagen_url, imagen_public_id, p.stock, p.disponible, req.params.id]
        );

        if (subida) await borrarImagen(anterior);
        res.json({ message: 'Producto actualizado correctamente' });
    } catch (error) {
        if (subida) await borrarImagen(subida.public_id);
        if (error.code === 'ER_NO_REFERENCED_ROW_2') return res.status(400).json({ error: 'La categoría no existe' });
        console.error('Error al actualizar producto:', error);
        res.status(500).json({ error: 'No se pudo actualizar el producto' });
    }
});

app.get('/api/admin/stats', authenticate, requireAdmin, async (req, res) => {
    try {
        const [orderRows, productRows, categoryRows] = await Promise.all([
            pool.query(`
                SELECT
                    COALESCE(SUM(CASE WHEN estado IN ('confirmado', 'entregado') THEN total ELSE 0 END), 0) AS ganancias_totales,
                    COALESCE(SUM(CASE WHEN estado = 'pendiente' THEN total ELSE 0 END), 0) AS ingresos_pendientes,
                    COUNT(*) AS pedidos_totales,
                    COALESCE(SUM(estado = 'pendiente'), 0) AS pedidos_pendientes,
                    COALESCE(SUM(estado = 'entregado'), 0) AS pedidos_completados
                FROM pedidos
            `),
            pool.query('SELECT COUNT(*) AS productos_activos FROM productos WHERE disponible = TRUE'),
            pool.query('SELECT COUNT(*) AS categorias_totales FROM categorias WHERE activo = TRUE')
        ]);
        const orders = orderRows[0][0];
        res.json({
            ganancias_totales: Number(orders.ganancias_totales),
            ingresos_pendientes: Number(orders.ingresos_pendientes),
            pedidos_totales: Number(orders.pedidos_totales),
            pedidos_pendientes: Number(orders.pedidos_pendientes),
            pedidos_completados: Number(orders.pedidos_completados),
            productos_activos: Number(productRows[0][0].productos_activos),
            categorias_totales: Number(categoryRows[0][0].categorias_totales)
        });
    } catch (error) {
        console.error('Error al obtener métricas del administrador:', error);
        res.status(500).json({ error: 'No se pudieron cargar las métricas' });
    }
});

// Toggle catalog visibility without deleting the product or its order history.
app.patch('/api/productos/:id/visibilidad', authenticate, requireAdmin, async (req, res) => {
    try {
        const [result] = await pool.query(
            'UPDATE productos SET disponible = NOT disponible WHERE id_producto = ?',
            [req.params.id]
        );
        if (result.affectedRows === 0) return res.status(404).json({ error: 'Producto no encontrado' });

        const [rows] = await pool.query('SELECT disponible FROM productos WHERE id_producto = ?', [req.params.id]);
        res.json({ disponible: Boolean(rows[0].disponible), message: 'Visibilidad del producto actualizada' });
    } catch (error) {
        console.error('Error al cambiar la visibilidad del producto:', error);
        res.status(500).json({ error: 'No se pudo cambiar la visibilidad del producto' });
    }
});

// Keep older clients non-destructive while they migrate to the visibility endpoint.
app.delete('/api/productos/:id', authenticate, requireAdmin, async (req, res) => {
    try {
        const [result] = await pool.query(
            'UPDATE productos SET disponible = FALSE WHERE id_producto = ?',
            [req.params.id]
        );
        if (result.affectedRows === 0) {
            const [rows] = await pool.query('SELECT id_producto FROM productos WHERE id_producto = ?', [req.params.id]);
            if (rows.length === 0) return res.status(404).json({ error: 'Producto no encontrado' });
        }
        res.json({ message: 'Producto ocultado del catálogo' });
    } catch (error) {
        console.error('Error al ocultar el producto:', error);
        res.status(500).json({ error: 'No se pudo ocultar el producto' });
    }
});

// 5. PEDIDOS: Requiere cliente autenticado y recalcula precios desde la BD.
app.post('/api/pedidos', authenticate, async (req, res) => {
    let conn;
    try {
        const usuario = req.user;
        if (usuario.rol !== 'cliente') {
            return res.status(403).json({ error: 'Solo los clientes pueden registrar pedidos' });
        }

        const { telefono_cliente, direccion_entrega, notas, items } = req.body;
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ error: 'El pedido debe incluir al menos un producto' });
        }

        const cantidadesPorProducto = new Map();
        for (const item of items) {
            const id_producto = Number(item && item.id_producto);
            const cantidad = Number(item && item.cantidad);
            if (!Number.isInteger(id_producto) || id_producto <= 0) {
                return res.status(400).json({ error: 'Producto inválido en el pedido' });
            }
            if (!Number.isSafeInteger(cantidad) || cantidad <= 0) {
                return res.status(400).json({ error: 'Cantidad inválida en el carrito' });
            }
            const cantidadAcumulada = (cantidadesPorProducto.get(id_producto) || 0) + cantidad;
            if (!Number.isSafeInteger(cantidadAcumulada)) {
                return res.status(400).json({ error: 'Cantidad inválida en el carrito' });
            }
            cantidadesPorProducto.set(id_producto, cantidadAcumulada);
        }

        conn = await pool.getConnection();
        await conn.beginTransaction();

        const ids = [...cantidadesPorProducto.keys()].sort((a, b) => a - b);

        const [productosDb] = await conn.query(
            'SELECT id_producto, nombre, precio, disponible, stock FROM productos WHERE id_producto IN (?) ORDER BY id_producto FOR UPDATE',
            [ids]
        );
        const mapaProductos = new Map(productosDb.map(producto => [Number(producto.id_producto), producto]));

        let totalCalculado = 0;
        const itemsValidados = [];

        for (const [id_producto, cantidad] of cantidadesPorProducto) {
            const prodDb = mapaProductos.get(id_producto);
            if (!prodDb || !prodDb.disponible) {
                await conn.rollback();
                return res.status(400).json({
                    error: prodDb
                        ? `El producto "${prodDb.nombre}" no está disponible`
                        : `El producto #${id_producto} ya no está disponible`
                });
            }
            const stockDisponible = Number(prodDb.stock);
            if (stockDisponible < cantidad) {
                await conn.rollback();
                return res.status(400).json({
                    error: `Stock insuficiente para "${prodDb.nombre}": quedan ${stockDisponible} unidad${stockDisponible === 1 ? '' : 'es'} y solicitaste ${cantidad}.`
                });
            }

            const precioReal = Number(prodDb.precio);
            totalCalculado += precioReal * cantidad;
            itemsValidados.push({
                id_producto,
                nombre: prodDb.nombre,
                precio: precioReal,
                cantidad
            });
        }

        for (const item of itemsValidados) {
            const [result] = await conn.query(
                'UPDATE productos SET stock = stock - ? WHERE id_producto = ? AND disponible = TRUE AND stock >= ?',
                [item.cantidad, item.id_producto, item.cantidad]
            );
            if (result.affectedRows !== 1) {
                await conn.rollback();
                return res.status(400).json({
                    error: `No hay stock suficiente para "${item.nombre}". Actualiza el carrito e inténtalo de nuevo.`
                });
            }
        }

        const [pedidoRes] = await conn.query(
            `INSERT INTO pedidos (id_usuario, nombre_cliente, telefono_cliente, direccion_entrega, notas, total) 
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
                usuario.id_usuario,
                usuario.nombre,
                telefono_cliente ? String(telefono_cliente).trim() : null,
                direccion_entrega ? String(direccion_entrega).trim() : null,
                notas ? String(notas).trim() : null,
                totalCalculado
            ]
        );
        const id_pedido = pedidoRes.insertId;

        for (const item of itemsValidados) {
            await conn.query(
                `INSERT INTO detalle_pedidos (id_pedido, id_producto, nombre_producto, precio_unitario, cantidad) 
                 VALUES (?, ?, ?, ?, ?)`,
                [id_pedido, item.id_producto, item.nombre, item.precio, item.cantidad]
            );
        }

        await conn.commit();
        res.status(201).json({ id_pedido, message: 'Pedido registrado' });
    } catch (error) {
        if (conn) {
            try {
                await conn.rollback();
            } catch (rollbackError) {
                console.error('No se pudo revertir la transacción del pedido:', rollbackError);
            }
        }
        console.error('Error al registrar pedido:', error);
        res.status(500).json({ error: 'Error al registrar pedido' });
    } finally {
        if (conn) conn.release();
    }
});

app.get('/api/mis-pedidos', authenticate, async (req, res) => {
    if (req.user.rol !== 'cliente') {
        return res.status(403).json({ error: 'El historial de pedidos está disponible para cuentas de cliente' });
    }
    try {
        const [pedidos] = await pool.query(
            `SELECT id_pedido, id_usuario, nombre_cliente, telefono_cliente,
                    direccion_entrega, fecha_pedido, estado, total
             FROM pedidos
             WHERE id_usuario = ?
             ORDER BY fecha_pedido DESC`,
            [req.user.id_usuario]
        );
        if (!pedidos.length) return res.json([]);

        const [detalles] = await pool.query(
            `SELECT d.id_pedido, d.id_producto, d.nombre_producto, d.cantidad,
                    d.precio_unitario, (d.precio_unitario * d.cantidad) AS subtotal
             FROM detalle_pedidos d
             INNER JOIN pedidos p ON p.id_pedido = d.id_pedido
             WHERE p.id_usuario = ?
             ORDER BY p.fecha_pedido DESC, d.id_producto ASC`,
            [req.user.id_usuario]
        );
        const detallesPorPedido = new Map();
        for (const detalle of detalles) {
            if (!detallesPorPedido.has(detalle.id_pedido)) detallesPorPedido.set(detalle.id_pedido, []);
            detallesPorPedido.get(detalle.id_pedido).push(detalle);
        }
        res.json(pedidos.map(pedido => ({
            ...pedido,
            detalles: detallesPorPedido.get(pedido.id_pedido) || []
        })));
    } catch (error) {
        console.error('Error al obtener los pedidos del cliente:', error);
        res.status(500).json({ error: 'No se pudieron cargar tus pedidos' });
    }
});

app.get('/api/admin/reportes/ventas', authenticate, requireAdmin, async (req, res) => {
    const { inicio, fin } = req.query;
    const estado = req.query.estado || 'todos';
    const cantidad = req.query.cantidad || 'todos';
    const estadosValidos = ['todos', 'pendiente', 'confirmado', 'entregado', 'cancelado'];
    if (!estadosValidos.includes(estado)) {
        return res.status(400).json({ error: 'Estado de pedido inválido para el reporte' });
    }
    const cantidadesValidas = ['todos', '100', '200', '300', '500', '1000'];
    if (!cantidadesValidas.includes(cantidad)) {
        return res.status(400).json({ error: 'Cantidad de pedidos inválida para el reporte' });
    }
    const fechaValida = value => {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
        const fecha = new Date(`${value}T00:00:00.000Z`);
        return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === value;
    };
    if (!fechaValida(inicio) || !fechaValida(fin)) {
        return res.status(400).json({ error: 'Indica un rango de fechas válido en formato YYYY-MM-DD' });
    }
    if (inicio > fin) {
        return res.status(400).json({ error: 'La fecha inicial no puede ser posterior a la fecha final' });
    }

    try {
        const condiciones = ['fecha_pedido >= ?', 'fecha_pedido < DATE_ADD(?, INTERVAL 1 DAY)'];
        const parametrosPedidos = [inicio, fin];
        if (estado !== 'todos') {
            condiciones.push('estado = ?');
            parametrosPedidos.push(estado);
        }
        let consultaPedidos =
            `SELECT id_pedido, fecha_pedido, nombre_cliente, telefono_cliente,
                    direccion_entrega, estado, total
             FROM pedidos
             WHERE ${condiciones.join(' AND ')}
             ORDER BY fecha_pedido DESC, id_pedido DESC`;
        if (cantidad !== 'todos') {
            consultaPedidos += ' LIMIT ?';
            parametrosPedidos.push(Number(cantidad));
        }
        const [pedidos] = await pool.query(consultaPedidos, parametrosPedidos);

        let detalles = [];
        if (pedidos.length) {
            const marcadores = pedidos.map(() => '?').join(', ');
            [detalles] = await pool.query(
                `SELECT d.id_pedido, d.id_producto, d.nombre_producto, d.cantidad,
                        d.precio_unitario, (d.precio_unitario * d.cantidad) AS subtotal
                 FROM detalle_pedidos d
                 WHERE d.id_pedido IN (${marcadores})
                 ORDER BY d.id_pedido DESC, d.id_producto ASC`,
                pedidos.map(pedido => pedido.id_pedido)
            );
        }
        const detallesPorPedido = new Map();
        for (const detalle of detalles) {
            if (!detallesPorPedido.has(detalle.id_pedido)) detallesPorPedido.set(detalle.id_pedido, []);
            detallesPorPedido.get(detalle.id_pedido).push(detalle);
        }
        const pedidosConDetalles = pedidos.map(pedido => ({
            ...pedido,
            detalles: detallesPorPedido.get(pedido.id_pedido) || []
        }));
        const pedidosNoCancelados = pedidosConDetalles.filter(pedido => pedido.estado !== 'cancelado');
        const totalVendido = pedidosNoCancelados.reduce((total, pedido) => total + Number(pedido.total || 0), 0);
        const pedidosCompletados = pedidosConDetalles.filter(pedido => pedido.estado === 'entregado').length;

        res.json({
            inicio,
            fin,
            estado,
            cantidad,
            pedidos_totales: pedidosConDetalles.length,
            total_vendido: totalVendido,
            pedidos_completados: pedidosCompletados,
            ticket_promedio: pedidosNoCancelados.length ? totalVendido / pedidosNoCancelados.length : 0,
            pedidos: pedidosConDetalles
        });
    } catch (error) {
        console.error('Error al generar el reporte de ventas:', error);
        res.status(500).json({ error: 'No se pudo generar el reporte de ventas' });
    }
});

app.get('/api/pedidos', authenticate, requireAdmin, async (req, res) => {
    try {
        const [pedidos] = await pool.query(
            `SELECT p.*, u.nombre AS usuario_nombre
             FROM pedidos p LEFT JOIN usuarios u ON p.id_usuario = u.id_usuario
            ORDER BY p.fecha_pedido DESC, p.id_pedido DESC`
        );
        const [detalles] = await pool.query(
            'SELECT * FROM detalle_pedidos ORDER BY id_pedido DESC'
        );
        const detallesPorPedido = new Map();
        for (const detalle of detalles) {
            if (!detallesPorPedido.has(detalle.id_pedido)) detallesPorPedido.set(detalle.id_pedido, []);
            detallesPorPedido.get(detalle.id_pedido).push(detalle);
        }
        res.json(pedidos.map(pedido => ({
            ...pedido,
            detalles: detallesPorPedido.get(pedido.id_pedido) || []
        })));
    } catch (error) {
        console.error('Error al obtener pedidos:', error);
        res.status(500).json({ error: 'No se pudieron cargar los pedidos' });
    }
});

app.put('/api/pedidos/:id/estado', authenticate, requireAdmin, async (req, res) => {
    const estados = ['pendiente', 'confirmado', 'entregado', 'cancelado'];
    const { estado } = req.body;
    if (!estados.includes(estado)) return res.status(400).json({ error: 'Estado de pedido inválido' });
    let conn;
    try {
        conn = await pool.getConnection();
        await conn.beginTransaction();

        const [pedidos] = await conn.query(
            'SELECT estado FROM pedidos WHERE id_pedido = ? FOR UPDATE',
            [req.params.id]
        );
        if (pedidos.length === 0) {
            await conn.rollback();
            return res.status(404).json({ error: 'Pedido no encontrado' });
        }

        const estadoAnterior = pedidos[0].estado;
        if (estadoAnterior === 'cancelado' && estado !== 'cancelado') {
            await conn.rollback();
            return res.status(400).json({ error: 'Un pedido cancelado no se puede reactivar; crea un pedido nuevo.' });
        }

        if (estadoAnterior !== 'cancelado' && estado === 'cancelado') {
            const [detalles] = await conn.query(
                'SELECT id_producto, cantidad FROM detalle_pedidos WHERE id_pedido = ? ORDER BY id_producto',
                [req.params.id]
            );
            for (const detalle of detalles) {
                if (detalle.id_producto === null) continue;
                await conn.query(
                    'UPDATE productos SET stock = stock + ? WHERE id_producto = ?',
                    [detalle.cantidad, detalle.id_producto]
                );
            }
        }

        await conn.query('UPDATE pedidos SET estado = ? WHERE id_pedido = ?', [estado, req.params.id]);
        await conn.commit();
        res.json({ message: 'Estado del pedido actualizado' });
    } catch (error) {
        if (conn) {
            try {
                await conn.rollback();
            } catch (rollbackError) {
                console.error('No se pudo revertir el cambio de estado del pedido:', rollbackError);
            }
        }
        console.error('Error al actualizar pedido:', error);
        res.status(500).json({ error: 'No se pudo actualizar el pedido' });
    } finally {
        if (conn) conn.release();
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`🚀 EASYPRODUCT corriendo en http://localhost:${PORT}`);
});