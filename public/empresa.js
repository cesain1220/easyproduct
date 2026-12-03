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
                        fallback.hidden = Boolean(logoUrl);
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

document.addEventListener('DOMContentLoaded', () => {
    if (!document.body.classList.contains('admin-page')) {
        window.cargarIdentidadEmpresa().catch(error => {
            console.error('No se pudo cargar la identidad de la empresa:', error);
        });
    }
});
