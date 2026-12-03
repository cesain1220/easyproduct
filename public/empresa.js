let identidadEmpresaPromise;

window.cargarIdentidadEmpresa = function (forzar = false) {
    if (forzar) identidadEmpresaPromise = null;
    if (!identidadEmpresaPromise) {
        identidadEmpresaPromise = fetch('/api/empresa')
            .then(async response => {
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || 'No se pudo cargar la identidad de la empresa');

                const nombre = String(data.nombre_empresa || 'EASYPRODUCT').trim() || 'EASYPRODUCT';
                const logoUrl = data.logo_url || null;
                document.querySelectorAll('[data-company-name]').forEach(element => {
                    element.textContent = nombre;
                });
                document.querySelectorAll('[data-company-logo]').forEach(logo => {
                    const fallback = logo.parentElement.querySelector('[data-company-initial]');
                    logo.hidden = !logoUrl;
                    if (fallback) {
                        fallback.hidden = Boolean(logoUrl) && !fallback.classList.contains('admin-company-initial');
                        fallback.textContent = nombre.charAt(0).toUpperCase();
                    }
                    if (logoUrl) {
                        logo.src = logoUrl;
                        logo.alt = `Logo de ${nombre}`;
                        logo.onerror = () => {
                            logo.hidden = true;
                            if (fallback) fallback.hidden = false;
                        };
                    } else {
                        logo.removeAttribute('src');
                        logo.onerror = null;
                    }
                });
                document.querySelectorAll('[data-company-initial]').forEach(element => {
                    if (!element.parentElement.querySelector('[data-company-logo]') ||
                        element.parentElement.querySelector('[data-company-logo]').hidden) {
                        element.textContent = nombre.charAt(0).toUpperCase();
                    }
                });
                document.title = `${nombre} | ${document.body.dataset.titleSuffix || 'EASYPRODUCT'}`;
                return { nombre_empresa: nombre, logo_url: logoUrl };
            });
    }
    return identidadEmpresaPromise;
};

window.cargarLogoEmpresaPdf = async function () {
    const empresa = await window.cargarIdentidadEmpresa();
    if (!empresa.logo_url) return null;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    let objectUrl;
    try {
        const response = await fetch(empresa.logo_url, { signal: controller.signal });
        if (!response.ok) throw new Error('No se pudo descargar el logo');
        objectUrl = URL.createObjectURL(await response.blob());
        const image = new Image();
        await new Promise((resolve, reject) => {
            const imageTimeoutId = setTimeout(() => {
                reject(new Error('El logo tardó demasiado en cargar'));
            }, 8000);
            image.onload = () => {
                clearTimeout(imageTimeoutId);
                resolve();
            };
            image.onerror = () => {
                clearTimeout(imageTimeoutId);
                reject(new Error('El logo no es una imagen válida'));
            };
            image.crossOrigin = 'Anonymous';
            image.src = objectUrl;
        });
        const scale = Math.min(1, 600 / image.naturalWidth, 240 / image.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('No se pudo preparar el logo para el PDF');
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/png');
    } finally {
        clearTimeout(timeoutId);
        if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
};

document.addEventListener('DOMContentLoaded', () => {
    if (!document.body.classList.contains('admin-page')) {
        window.cargarIdentidadEmpresa().catch(error => {
            console.error('No se pudo cargar la identidad de la empresa:', error);
        });
    }
});
