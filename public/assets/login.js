document.addEventListener("DOMContentLoaded", () => {
    const API_URL = '/api';

    // --- 1. VERIFICA SE JÁ ESTÁ LOGADO ---
    // (A verificação de auth agora é feita pelo app.js, 
    // mas o redirecionamento de /login para /app ainda é útil)
    if (localStorage.getItem('isAuthenticated') === 'true') {
        window.location.href = '/app';
        return; // Para o script se já está logado
    }

    // --- 2. SELETORES DE ELEMENTOS ---
    const loginBtn = document.getElementById("login-btn");
    const matriculaInput = document.getElementById("matricula");
    const senhaInput = document.getElementById("senha");
    const loginError = document.getElementById("login-error");

    // --- 3. LÓGICA DE LOGIN (MODIFICADA) ---
    const handleLogin = async () => {
        const matricula = matriculaInput.value;
        const senha = senhaInput.value;
        loginError.classList.add("hidden");
        loginBtn.disabled = true;
        loginBtn.textContent = 'Entrando...';

        try {
            const response = await fetch(`${API_URL}/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ matricula, senha })
            });
            
            const data = await response.json();

            // CORREÇÃO: Checa se a resposta foi OK (status 2xx) E se 'data.success' é verdadeiro
            if (response.ok && data.success) {
                // --- SUCESSO ---
                // 1. Salva o estado e a FUNÇÃO (role)
                localStorage.setItem('isAuthenticated', 'true');
                localStorage.setItem('userRole', data.role); // 'user' or 'admin'
                
                // 2. Redireciona para a página do app
                window.location.href = '/app';
            
            } else {
                // --- FALHA (vinda do servidor, ex: 401 Senha errada) ---
                loginError.textContent = data.message || 'Matrícula ou senha inválida.';
                loginError.classList.remove("hidden");
                loginBtn.disabled = false;
                loginBtn.textContent = 'Entrar';
            }

        } catch (error) {
            // --- FALHA (Erro de rede, servidor desligado) ---
            console.error("Erro de rede no login:", error);
            loginError.textContent = 'Não foi possível conectar ao servidor.';
            loginError.classList.remove("hidden");
            loginBtn.disabled = false;
            loginBtn.textContent = 'Entrar';
        }
    };
    
    loginBtn.addEventListener("click", handleLogin);
    
    senhaInput.addEventListener("keyup", (event) => {
        if (event.key === "Enter") handleLogin();
    });
    matriculaInput.addEventListener("keyup", (event) => {
        if (event.key === "Enter") handleLogin();
    });
});