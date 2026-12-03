const authForm = document.getElementById('authForm');
const nameGroup = document.getElementById('nameGroup');
const nameInput = document.getElementById('authName');
const passwordInput = document.getElementById('authPassword');
const message = document.getElementById('authMessage');
let modoRegistro = false;

const notice = sessionStorage.getItem('easyproduct_login_notice');
if (notice) {
    message.textContent = notice;
    message.classList.add('info');
    sessionStorage.removeItem('easyproduct_login_notice');
}

document.getElementById('loginTab').addEventListener('click', () => cambiarModo(false));
document.getElementById('registerTab').addEventListener('click', () => cambiarModo(true));
document.getElementById('togglePassword').addEventListener('click', () => {
    const button = document.getElementById('togglePassword');
    const visible = passwordInput.type === 'password';
    passwordInput.type = visible ? 'text' : 'password';
    button.textContent = visible ? 'Ocultar' : 'Mostrar';
    button.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña');
    button.setAttribute('aria-pressed', String(visible));
});

function cambiarModo(registro) {
    modoRegistro = registro;
    document.getElementById('loginTab').classList.toggle('active', !registro);
    document.getElementById('registerTab').classList.toggle('active', registro);
    nameGroup.hidden = !registro;
    nameInput.required = registro;
    passwordInput.autocomplete = registro ? 'new-password' : 'current-password';
    document.getElementById('passwordHint').hidden = !registro;
    document.getElementById('authTitle').textContent = registro ? 'Crea tu cuenta' : 'Bienvenido de nuevo';
    document.getElementById('authSubtitle').textContent = registro
        ? 'Regístrate para realizar tus pedidos'
        : 'Inicia sesión para continuar';
    document.getElementById('submitButton').textContent = registro ? 'Crear Cuenta' : 'Iniciar Sesión';
    message.textContent = notice || '';
    message.className = notice ? 'auth-message info' : 'auth-message';
}

authForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = document.getElementById('submitButton');
    button.disabled = true;
    message.textContent = '';
    message.className = 'auth-message';

    const body = {
        email: document.getElementById('authEmail').value.trim(),
        password: passwordInput.value
    };
    if (modoRegistro) body.nombre = nameInput.value.trim();

    try {
        const response = await fetch(`/api/auth/${modoRegistro ? 'register' : 'login'}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'No se pudo completar la solicitud');
        if (!data.token || !data.usuario) throw new Error('La autenticación no devolvió una sesión válida');
        sessionStorage.setItem('easyproduct_token', data.token);
        sessionStorage.setItem('easyproduct_usuario', JSON.stringify(data.usuario));
        const volverAlCheckout = sessionStorage.getItem('easyproduct_checkout_redirect') === 'true';
        sessionStorage.removeItem('easyproduct_checkout_redirect');
        if (volverAlCheckout && data.usuario.rol === 'cliente') {
            sessionStorage.setItem('easyproduct_checkout_continue', 'true');
        }
        window.location.href = data.usuario.rol === 'admin' ? 'admin.html' : 'index.html';
    } catch (error) {
        message.textContent = error.message;
        message.classList.add('error');
    } finally {
        button.disabled = false;
    }
});
