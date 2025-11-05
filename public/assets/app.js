// --- 0. VERIFICAÇÃO DE AUTENTICAÇÃO ---
if (localStorage.getItem('isAuthenticated') !== 'true') {
    window.location.href = '/login';
}

// Espera o DOM carregar antes de rodar qualquer script
document.addEventListener("DOMContentLoaded", () => {
    
    console.log("--- DEBUG: app.js v1.6 (COMPLETO) CARREGADO ---");

    // Endereço do seu backend
    const API_URL = '/api';
    const USER_ROLE = localStorage.getItem('userRole') || 'user';

    // --- 1. SELETORES DE ELEMENTOS (App) ---
    const logoutBtn = document.getElementById("logout-btn");
    const navChat = document.getElementById("nav-chat");
    const navUpload = document.getElementById("nav-upload");
    const navDocs = document.getElementById("nav-docs");
    const navAdminLink = document.getElementById("nav-admin-link");
    const navAdmin = document.getElementById("nav-admin");
    const navLinks = document.querySelectorAll('.nav-link'); 
    const contentPanels = document.querySelectorAll('.content-panel');
    const chatPanel = document.getElementById("chat-panel");
    const uploadPanel = document.getElementById("upload-panel");
    const docsPanel = document.getElementById("docs-panel");
    const adminPanel = document.getElementById("admin-panel"); 
    const sidebar = document.querySelector(".sidebar");
    const hamburgerBtn = document.getElementById("hamburger-btn");
    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('file-input');
    const browseFilesBtn = document.getElementById('browse-files-btn'); 
    const fileList = document.getElementById('file-list'); 
    const startUploadBtn = document.getElementById('start-upload-btn');
    const mesInput = document.getElementById('mes-input');
    const anoInput = document.getElementById('ano-input');
    const uploadFeedback = document.getElementById('upload-feedback');
    const dropZoneContent = document.getElementById('drop-zone-content');
    const previewContainer = document.getElementById('preview-container');
    const previewTableWrapper = document.getElementById('preview-table-wrapper');
    const previewFileName = document.getElementById('preview-file-name');
    const previewRemoveBtn = document.getElementById('preview-remove-btn');
    let selectedFile = null;
    const downloadMesInput = document.getElementById('download-mes-input');
    const downloadAnoInput = document.getElementById('download-ano-input');
    const downloadFormatoSelect = document.getElementById('download-formato');
    const downloadBtn = document.getElementById('download-btn');
    const downloadFeedback = document.getElementById('download-feedback');
    const adminFeedback = document.getElementById("admin-feedback");
    const adminFileListBody = document.getElementById("admin-file-list-body");

    // --- SELETORES DO CHAT (OS MAIS IMPORTANTES) ---
    const messagesContainer = document.getElementById("chat-messages");
    const userInput = document.getElementById("user-input");
    const sendBtn = document.getElementById("send-btn");
    
    console.log("--- DEBUG: Seletores do Chat ---");
    console.log("messagesContainer:", messagesContainer); 
    console.log("userInput:", userInput);                 
    console.log("sendBtn:", sendBtn);                     
    console.log("---------------------------------");


    if (typeof feather !== 'undefined') {
        feather.replace();
    } else {
        console.warn("Biblioteca de ícones 'Feather' não carregou.");
    }

    // --- 2. LÓGICA DE INICIALIZAÇÃO DE ADMIN ---
    if (USER_ROLE === 'admin') {
        console.log("Modo Admin Ativado.");
        if (navAdminLink) {
            navAdminLink.classList.remove('hidden'); 
        }
    } else {
        console.log("Modo Usuário Ativado.");
    }

    // --- 3. LÓGICA DE LOGOUT ---
    if (logoutBtn) {
        logoutBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            try {
                await fetch(`${API_URL}/logout`, { method: 'POST' });
            } catch (error) {
                console.error("Erro ao fazer logout no servidor:", error);
            } finally {
                localStorage.removeItem('isAuthenticated');
                localStorage.removeItem('userRole');
                window.location.href = '/login';
            }
        });
    }

    // --- 4. LÓGICA DE NAVEGAÇÃO ---
    if (navChat) {
        navChat.addEventListener('click', (e) => {
            e.preventDefault();
            showPanel('chat-panel', navChat);
        });
    }
    if (navUpload) {
        navUpload.addEventListener('click', (e) => {
            e.preventDefault();
            showPanel('upload-panel', navUpload);
        });
    }
    if (navDocs) {
        navDocs.addEventListener('click', (e) => {
            e.preventDefault();
            showPanel('docs-panel', navDocs);
        });
    }
    if (navAdmin) {
        navAdmin.addEventListener('click', (e) => {
            e.preventDefault();
            showPanel('admin-panel', navAdmin);
            loadAdminFiles(); 
        });
    }
    function showPanel(panelId, activeLink) {
        contentPanels.forEach(panel => {
            if (panel) {
                panel.classList.add('hidden');
                panel.classList.remove('active');
            }
        });
        navLinks.forEach(link => {
            if (link) {
                link.classList.remove('active');
            }
        });
        const panelToShow = document.getElementById(panelId);
        if (panelToShow) {
            panelToShow.classList.remove('hidden');
            panelToShow.classList.add('active');
        }
        if (activeLink) {
            activeLink.classList.add('active');
        }
    }

    // --- 4.5. LÓGICA DA SIDEBAR (HAMBURGER) ---
    if (hamburgerBtn && sidebar) {
        hamburgerBtn.addEventListener('click', () => {
            sidebar.classList.toggle('expanded');
            const icon = hamburgerBtn.querySelector('i');
            if (sidebar.classList.contains('expanded')) {
                icon.setAttribute('data-feather', 'x');
            } else {
                icon.setAttribute('data-feather', 'menu');
            }
            if (typeof feather !== 'undefined') {
                feather.replace();
            }
        });
    }

    // --- 5. LÓGICA DE CHAT ---
    const handleSend = () => {
        console.log("--- DEBUG: handleSend() foi chamado! ---");
        if (!userInput || !sendBtn || !messagesContainer) {
            console.error("--- DEBUG: ERRO CRÍTICO! Elementos do chat estão NULOS! ---");
            return; 
        }
        const query = userInput.value.trim();
        if (query === "") return;
        addMessage(query, "user"); 
        userInput.value = "";
        userInput.disabled = true;
        sendBtn.disabled = true;
        const typingMessage = addMessage("Analisando dados...", "bot-typing");
        getBotResponse(query, typingMessage);
    };

    const getBotResponse = async (query, typingMessage) => {
        try {
            const response = await fetch(`${API_URL}/query`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ pergunta: query })
            });
            if (response.status === 401) { 
                forceLogout();
                return;
            }
            if (!response.ok) {
                const data = await response.json();
                throw new Error(data.error || 'O servidor retornou um erro.');
            }
            const data = await response.json();
            const bubble = typingMessage.querySelector('.message-bubble p');
            if (bubble) bubble.textContent = data.resposta;
            typingMessage.classList.add("bot-message"); 
            typingMessage.classList.remove("bot-typing");
        } catch (error) {
            console.error("Erro getBotResponse:", error.message);
            const bubble = typingMessage.querySelector('.message-bubble p');
            if (bubble) bubble.textContent = "Desculpe, ocorreu um erro ao tentar processar sua pergunta.";
            typingMessage.classList.add("bot-message");
            typingMessage.classList.remove("bot-typing");
        } finally {
            if (userInput) userInput.disabled = false;
            if (sendBtn) sendBtn.disabled = false;
            if (userInput) userInput.focus();
        }
    };

    const addMessage = (text, sender) => {
        console.log(`--- DEBUG: addMessage(${text}, ${sender}) ---`); // LOG DE ADIÇÃO
        const messageDiv = document.createElement("div");
        messageDiv.classList.add("message", `${sender}-message`);
        const bubbleDiv = document.createElement("div");
        bubbleDiv.classList.add("message-bubble");
        const p = document.createElement("p");
        p.textContent = text;
        bubbleDiv.appendChild(p);
        messageDiv.appendChild(bubbleDiv);
        if (messagesContainer) {
            messagesContainer.appendChild(messageDiv);
            messagesContainer.scrollTop = messagesContainer.scrollHeight;
        } else {
            console.error("--- DEBUG: FALHA NO addMessage! messagesContainer é nulo! ---");
        }
        return messageDiv; 
    };

    if (sendBtn) {
        sendBtn.addEventListener("click", handleSend);
    } else {
        console.error("--- DEBUG: ERRO CRÍTICO! Botão 'sendBtn' é nulo! ---");
    }
    if (userInput) {
        userInput.addEventListener("keyup", (event) => {
            if (event.key === "Enter") handleSend();
        });
    } else {
        console.error("--- DEBUG: ERRO CRÍTICO! Input 'userInput' é nulo! ---");
    }

    // --- 6. LÓGICA DE UPLOAD ---
    if (browseFilesBtn) {
        browseFilesBtn.addEventListener('click', (e) => {
            e.stopPropagation(); 
            if (fileInput) fileInput.click();
        });
    }
    if (dropZoneContent) {
        dropZoneContent.addEventListener('click', () => {
            if (fileInput) fileInput.click();
        });
    }
    if (dropZone) {
        dropZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropZone.classList.add('dragover');
        });
        dropZone.addEventListener('dragleave', () => {
            dropZone.classList.remove('dragover');
        });
        dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            dropZone.classList.remove('dragover');
            handleFileSelect(e.dataTransfer.files[0]); 
        });
    }
    if (fileInput) {
        fileInput.addEventListener('change', (e) => {
            handleFileSelect(e.target.files[0]);
        });
    }
    if (previewRemoveBtn) {
        previewRemoveBtn.addEventListener('click', (e) => {
            e.stopPropagation(); 
            resetUploadForm();
        });
    }
    function handleFileSelect(file) {
        if (!file) return;
        const permitidos = ['.xls', '.xlsx', '.csv'];
        const extensao = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
        if (!permitidos.includes(extensao)) {
            showFeedback('Tipo de arquivo não suportado. Use .xls, .xlsx ou .csv.', 'error');
            return;
        }
        selectedFile = file; 
        if (dropZone) dropZone.classList.add('has-preview');
        if (previewContainer) previewContainer.classList.remove('hidden'); 
        if (dropZoneContent) dropZoneContent.classList.add('hidden'); 
        if (previewFileName) previewFileName.textContent = file.name;
        if (typeof XLSX === 'undefined') {
            if (previewTableWrapper) previewTableWrapper.innerHTML = '<p style="padding: 1rem; text-align: center; color: var(--error-color);">Erro: Biblioteca de planilhas (SheetJS) não carregou.</p>';
            return;
        }
        if (previewTableWrapper) previewTableWrapper.innerHTML = '<p style="padding: 1rem; text-align: center; color: var(--text-secondary);">Carregando pré-visualização...</p>';
        if (typeof feather !== 'undefined') {
            feather.replace();
        }
        const reader = new FileReader();
        reader.onload = function(e) {
            try {
                const data = e.target.result;
                const workbook = XLSX.read(data, { type: 'binary' });
                const firstSheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[firstSheetName];
                const htmlTable = XLSX.utils.sheet_to_html(worksheet, { header: 1, defval: '', raw: false });
                if (previewTableWrapper) previewTableWrapper.innerHTML = htmlTable;
            } catch (err) {
                console.error("Erro ao processar a planilha:", err);
                if (previewTableWrapper) previewTableWrapper.innerHTML = '<p style="padding: 1rem; text-align: center; color: var(--error-color);">Não foi possível gerar o preview.</p>';
            }
        };
        reader.onerror = function() {
            if (previewTableWrapper) previewTableWrapper.innerHTML = '<p style="padding: 1rem; text-align: center; color: var(--error-color);">Erro ao ler o arquivo.</p>';
        };
        reader.readAsBinaryString(file); 
        if (startUploadBtn) startUploadBtn.classList.remove('hidden');
        showFeedback('', 'success');
    }
    if (startUploadBtn) {
        startUploadBtn.addEventListener('click', () => {
            const mes = mesInput.value.trim();
            const ano = anoInput.value.trim();
            if (!selectedFile) {
                showFeedback('Nenhum arquivo selecionado.', 'error');
                return;
            }
            if (!/^\d{2}$/.test(mes) || parseInt(mes) < 1 || parseInt(mes) > 12) {
                showFeedback('Mês inválido. Use o formato MM (ex: 05).', 'error');
                return;
            }
            if (!/^\d{4}$/.test(ano)) {
                showFeedback('Ano inválido. Use o formato AAAA (ex: 2024).', 'error');
                return;
            }
            const formData = new FormData();
            formData.append('file', selectedFile);
            formData.append('mes', mes);
            formData.append('ano', ano);
            uploadFile(formData);
        });
    }
    async function uploadFile(formData) {
        if (!startUploadBtn) return; 
        showFeedback('Enviando arquivo...', 'loading');
        startUploadBtn.disabled = true;
        startUploadBtn.textContent = 'Enviando...';
        try {
            const response = await fetch(`${API_URL}/upload`, {
                method: 'POST',
                body: formData
            });
            if (response.status === 401) { 
                forceLogout();
                return;
            }
            const data = await response.json();
            if (response.ok) { 
                showFeedback(data.message, 'success');
                resetUploadForm();
            } 
            else if (response.status === 409) { 
                const userConfirmed = confirm(data.error + "\nDeseja substituí-lo?");
                if (userConfirmed) {
                    const forceFormData = new FormData();
                    forceFormData.append('file', selectedFile);
                    forceFormData.append('mes', formData.get('mes'));
                    forceFormData.append('ano', formData.get('ano'));
                    forceFormData.append('force', 'true');
                    uploadFile(forceFormData);
                } else {
                    showFeedback('Upload cancelado pelo usuário.', 'info');
                    startUploadBtn.disabled = false;
                    startUploadBtn.textContent = 'Iniciar Upload';
                }
            } 
            else { 
                showFeedback(data.error || 'Erro desconhecido no upload.', 'error');
                startUploadBtn.disabled = false;
                startUploadBtn.textContent = 'Iniciar Upload';
            }
        } catch (error) {
            console.error('Erro de upload:', error);
            showFeedback('Erro de conexão. Não foi possível enviar o arquivo.', 'error');
            startUploadBtn.disabled = false;
            startUploadBtn.textContent = 'Iniciar Upload';
        }
    }
    function showFeedback(message, type) {
        if (!uploadFeedback) return;
        uploadFeedback.textContent = message;
        uploadFeedback.className = `feedback-message ${type}`;
        if(message) {
            uploadFeedback.classList.remove('hidden');
        } else {
            uploadFeedback.classList.add('hidden');
        }
    }
    function resetUploadForm() {
        selectedFile = null;
        if (fileInput) fileInput.value = ''; 
        if (fileList) fileList.innerHTML = '';
        if (mesInput) mesInput.value = '';
        if (anoInput) anoInput.value = '';
        if (dropZone) dropZone.classList.remove('has-preview');
        if (previewContainer) previewContainer.classList.add('hidden'); 
        if (dropZoneContent) dropZoneContent.classList.remove('hidden'); 
        if (previewTableWrapper) previewTableWrapper.innerHTML = '';
        if (previewFileName) previewFileName.textContent = '';
        if (startUploadBtn) {
            startUploadBtn.classList.add('hidden');
            startUploadBtn.disabled = false;
            startUploadBtn.textContent = 'Iniciar Upload';
        }
    }

    // --- 7. DOWNLOAD DE PLANILHAS ---
    if (downloadBtn) {
        downloadBtn.addEventListener('click', async () => {
            const mes = downloadMesInput.value.trim();
            const ano = downloadAnoInput.value.trim();
            const formato = downloadFormatoSelect.value; 
            if (!/^\d{2}$/.test(mes) || parseInt(mes) < 1 || parseInt(mes) > 12) {
                showDownloadFeedback('Mês inválido. Use MM (ex: 05).', 'error');
                return;
            }
            if (!/^\d{4}$/.test(ano)) {
                showDownloadFeedback('Ano inválido. Use AAAA (ex: 2024).', 'error');
                return;
            }
            showDownloadFeedback('Preparando download...', 'loading');
            downloadBtn.disabled = true;
            try {
                const queryParams = new URLSearchParams({ mes, ano, formato });
                const response = await fetch(`${API_URL}/download?${queryParams.toString()}`, {
                    method: 'GET'
                });
                if (response.status === 401) { 
                    forceLogout();
                    return;
                }
                if (response.status === 404) {
                    const data = await response.json();
                    showDownloadFeedback(data.error || 'Arquivo não encontrado.', 'error');
                    return;
                }
                if (!response.ok) {
                    throw new Error('Erro ao baixar arquivo.');
                }
                const blob = await response.blob();
                const a = document.createElement('a');
                const url = window.URL.createObjectURL(blob);
                a.href = url;
                a.download = `Vendas_${mes}_${ano}.${formato}`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                window.URL.revokeObjectURL(url);
                showDownloadFeedback('Download concluído!', 'success');
            } catch (error) {
                console.error('Erro no download:', error);
                showDownloadFeedback('Não foi possível baixar a planilha.', 'error');
            } finally {
                downloadBtn.disabled = false;
            }
        });
    }
    function showDownloadFeedback(message, type) {
        if (!downloadFeedback) return;
        downloadFeedback.textContent = message;
        downloadFeedback.className = `feedback-message ${type}`;
        if(message) downloadFeedback.classList.remove('hidden');
        else downloadFeedback.classList.add('hidden');
    }

    // --- 8. FUNÇÕES DO PAINEL DE ADMIN ---
    function showAdminFeedback(message, type) {
        if (!adminFeedback) return;
        adminFeedback.textContent = message;
        adminFeedback.className = `feedback-message ${type}`;
        if(message) adminFeedback.classList.remove('hidden');
        else adminFeedback.classList.add('hidden');
    }
    async function loadAdminFiles() {
        if (USER_ROLE !== 'admin' || !adminFileListBody) return;
        adminFileListBody.innerHTML = '<tr><td colspan="2">Carregando...</td></tr>';
        try {
            const response = await fetch(`${API_URL}/admin/files`);
            if (response.status === 401) { 
                forceLogout();
                return;
            }
            if (!response.ok) {
                 const data = await response.json();
                 throw new Error(data.error || 'Erro do servidor');
            }
            const data = await response.json();
            if (data.files && data.files.length > 0) {
                adminFileListBody.innerHTML = '';
                data.files.forEach(fileName => {
                    const row = document.createElement('tr');
                    row.innerHTML = `
                        <td>${fileName}</td>
                        <td>
                            <button class="delete-file-btn" data-filename="${fileName}">
                                Excluir
                            </button>
                        </td>
                    `;
                    adminFileListBody.appendChild(row);
                });
                adminFileListBody.querySelectorAll('.delete-file-btn').forEach(btn => {
                   btn.addEventListener('click', handleDeleteFile);
                });
            } else {
                adminFileListBody.innerHTML = '<tr><td colspan="2">Nenhum arquivo persistente encontrado.</td></tr>';
            }
        } catch (error) {
            console.error("Erro loadAdminFiles:", error.message);
            adminFileListBody.innerHTML = `<tr><td colspan="2">Erro: ${error.message}</td></tr>`;
        }
    }
    async function handleDeleteFile(e) {
        const btn = e.target;
        const fileName = btn.dataset.filename;
        if (!confirm(`Tem certeza que deseja excluir permanentemente o arquivo "${fileName}"?`)) {
            return;
        }
        btn.disabled = true;
        btn.textContent = 'Excluindo...';
        showAdminFeedback('', 'info'); 
        try {
            const response = await fetch(`${API_URL}/admin/files/${fileName}`, {
                method: 'DELETE'
            });
            if (response.status === 401) { 
                forceLogout();
                return;
            }
            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.error || 'Erro ao excluir');
            }
            showAdminFeedback(data.message, 'success');
            loadAdminFiles(); 
        } catch (error) {
            console.error("Erro handleDeleteFile:", error.message);
            showAdminFeedback(error.message, 'error');
            btn.disabled = false;
            btn.textContent = 'Excluir';
        }
    }
    
    function forceLogout() {
        alert("Sua sessão expirou. Por favor, faça o login novamente.");
        localStorage.removeItem('isAuthenticated');
        localStorage.removeItem('userRole');
        window.location.href = '/login';
    }

    // --- LOG DE DEBUG FINAL ---
    console.log("--- DEBUG: app.js v1.6 (COMPLETO) Terminou de carregar ---");

}); // Fim do 'DOMContentLoaded'