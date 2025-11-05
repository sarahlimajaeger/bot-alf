// --- 1. Importações ---
import express from 'express';
import cors from 'cors';
import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';
import XLSX from 'xlsx';
import session from 'express-session';
import FileStore from 'session-file-store';
import { generateAnalysis } from './aiService.js';

// --- 2. Configuração inicial ---
const app = express();
const PORT = process.env.PORT || 3000;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PERSISTENT_DATA_PASTA = path.join(__dirname, 'data_persistent'); 
const SESSION_PASTA = path.join(__dirname, 'sessions');             
const PUBLIC_PASTA = path.join(__dirname, 'public');              
const AppFileStore = FileStore(session);

// --- 3. Middlewares ---
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(PUBLIC_PASTA, { index: false })); 

// --- 4. Configuração de Sessão (CORRIGIDA) ---
app.use(session({
  store: new AppFileStore({ path: SESSION_PASTA }), 
  secret: process.env.SESSION_SECRET || 'um-segredo-muito-forte',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
  }
}));

// --- 5. Middlewares de Auth ---
const checkAuth = (req, res, next) => {
  if (!req.session.role) {
    return res.status(401).json({ error: 'Acesso não autorizado. Faça o login.' });
  }
  next();
};
const checkAdmin = (req, res, next) => {
  if (req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Acesso negado. Requer privilégios de administrador.' });
  }
  next();
};

// --- 6. Multer ---
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// --- 7. Cache (Apenas para o Admin) ---
let adminSheetCache = {}; 
let adminIndexCache = null; 
const CACHE_DURATION_MS = 60 * 60 * 1000; 
let lastAdminIndexTime = 0;

// --- 8. Funções Auxiliares (getLatestMesAno) ---
function getLatestMesAno(index) {
  const keys = Object.keys(index);
  if (keys.length === 0) return null;
  return keys.sort((a, b) => {
    const dateA = a.split('/')[1] + a.split('/')[0];
    const dateB = b.split('/')[1] + b.split('/')[0];
    if (dateA > dateB) return -1;
    if (dateA < dateB) return 1;
    return 0;
  })[0];
}

// --- 9. Funções de Gerenciamento de Pastas ---
async function ensureDataFolder(folderPath) {
  try {
    await fs.access(folderPath);
  } catch (error) {
    console.log(`Criando pasta: ${folderPath}`);
    await fs.mkdir(folderPath, { recursive: true });
  }
}

// --- 10. Funções de Leitura de Dados ---
async function loadPersistentDataIntoSession() {
  const index = {};
  const cache = {};
  try {
    const files = await fs.readdir(PERSISTENT_DATA_PASTA);
    const regex = /Vendas_Alpha_Insights_(\d{2})-(\d{4})\.xlsx$/;
    for (const file of files) {
      const match = file.match(regex);
      if (match) {
        const mes = match[1];
        const ano = match[2];
        const mesAnoKey = `${mes}/${ano}`;
        const filePath = path.join(PERSISTENT_DATA_PASTA, file);
        const buffer = await fs.readFile(filePath);
        const workbook = XLSX.read(buffer, { type: 'buffer' });
        const sheet = workbook.Sheets['Vendas mes'];
        if (sheet) {
          // CORREÇÃO (de antes): Garante que as datas sejam lidas como texto
          const data = XLSX.utils.sheet_to_json(sheet, { cellDates: true }); 
          cache[mesAnoKey] = data; 
          index[mesAnoKey] = file; 
        }
      }
    }
  } catch (err) {
    if (err.code !== 'ENOENT') {
        console.error("[Sessão] Erro ao carregar dados persistentes:", err.message);
    }
  }
  return { index, cache };
}

async function getAdminFileIndex() {
  const now = Date.now();
  if (adminIndexCache && (now - lastAdminIndexTime < CACHE_DURATION_MS)) {
    return adminIndexCache;
  }
  const index = {};
  try {
    const files = await fs.readdir(PERSISTENT_DATA_PASTA);
    const regex = /Vendas_Alpha_Insights_(\d{2})-(\d{4})\.xlsx$/;
    for (const file of files) {
      const match = file.match(regex);
      if (match) {
        const mes = match[1];
        const ano = match[2];
        const mesAnoKey = `${mes}/${ano}`;
        index[mesAnoKey] = file;
      }
    }
  } catch (err) {
    console.error("Erro ao ler diretório de admin:", err.message);
    if (err.code === 'ENOENT') {
      await ensureDataFolder(PERSISTENT_DATA_PASTA);
    }
  }
  adminIndexCache = index;
  lastAdminIndexTime = now;
  return index;
}

async function getAdminSheetDataByMonth(mesAno) {
  if (adminSheetCache[mesAno]) return adminSheetCache[mesAno];
  const index = await getAdminFileIndex();
  const fileName = index[mesAno];
  if (!fileName) throw new Error(`Planilha ${mesAno} não encontrada (Admin).`);
  const filePath = path.join(PERSISTENT_DATA_PASTA, fileName);
  try {
    const buffer = await fs.readFile(filePath);
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const sheet = workbook.Sheets['Vendas mes'];
    if (!sheet) throw new Error(`Aba "Vendas mes" não encontrada em ${fileName}.`);
    // CORREÇÃO (de antes): Garante que as datas sejam lidas como texto
    const data = XLSX.utils.sheet_to_json(sheet, { cellDates: true });
    adminSheetCache[mesAno] = data;
    return data;
  } catch (err) {
    delete adminSheetCache[mesAno];
    throw err;
  }
}

// --- 11. Função (getDataForQuery) (ATUALIZADA) ---

function isGenericQuery(pergunta) {
  const termosGenericos = ["total de vendas", "receita total", "lucro total", "performance geral", "todos os meses", "análise completa", "resumo anual", "qual o total", "qual a receita", "qual o lucro"];
  const perguntaLower = pergunta.toLowerCase();
  return termosGenericos.some(termo => perguntaLower.includes(termo));
}
function detectLiteralMesAno(pergunta, indexKeys) {
  const perguntaLower = pergunta.toLowerCase();
  const mesesDetectados = [];
  for (const mesAno of indexKeys) {
    if (perguntaLower.includes(mesAno)) {
      mesesDetectados.push(mesAno);
    }
  }
  return mesesDetectados;
}

// --- NOVO: Função para detectar o ano ---
function detectAno(pergunta, indexKeys) {
    const anosDetectados = new Set();
    // Regex para um ano de 4 dígitos (ex: 2024)
    const anoRegex = /\b(20\d{2})\b/g; 
    let match;
    
    while ((match = anoRegex.exec(pergunta)) !== null) {
        // Verifica se este ano existe no nosso índice
        const anoEncontrado = match[1];
        if (indexKeys.some(key => key.endsWith(anoEncontrado))) {
            anosDetectados.add(anoEncontrado);
        }
    }
    return Array.from(anosDetectados);
}

async function getDataForQuery(pergunta, session) {
  let index, getSheetData;
  
  if (session.role === 'admin') {
    index = await getAdminFileIndex();
    getSheetData = (mes) => getAdminSheetDataByMonth(mes);
    console.log(`[Query Admin] Buscando no disco...`);
  } else {
    index = session.sheetIndex || {};
    getSheetData = (mes) => Promise.resolve(session.sheetCache[mes]);
    console.log(`[Query User] Buscando na sessão...`);
  }
  
  const todosOsMesesDoIndice = Object.keys(index); // Ex: ["01/2024", "02/2024", ..., "12/2024"]
  let mesesParaBuscar = [];

  // --- LÓGICA DE BUSCA ATUALIZADA ---
  
  // 1. Prioridade 1: Detecção literal de Mês/Ano (ex: "em 05/2024")
  mesesParaBuscar = detectLiteralMesAno(pergunta, todosOsMesesDoIndice);

  // 2. Prioridade 2: Detecção de Ano (ex: "em 2024")
  if (mesesParaBuscar.length === 0) {
      const anosDetectados = detectAno(pergunta, todosOsMesesDoIndice); // Ex: ["2024"]
      if (anosDetectados.length > 0) {
          // Pega todos os meses que terminam com os anos detectados
          mesesParaBuscar = todosOsMesesDoIndice.filter(mesAno => {
              return anosDetectados.some(ano => mesAno.endsWith(ano));
          });
          console.log(`[Query] Ano detectado: ${anosDetectados.join(', ')}. Buscando ${mesesParaBuscar.length} meses.`);
      }
  }

  // 3. Prioridade 3: Detecção de Pergunta Genérica (ex: "qual o total de vendas")
  if (mesesParaBuscar.length === 0 && isGenericQuery(pergunta)) {
      console.log(`[Query] Pergunta genérica detectada. Buscando TODOS os ${todosOsMesesDoIndice.length} meses.`);
      mesesParaBuscar = todosOsMesesDoIndice;
  }

  // 4. Prioridade 4 (Fallback): Se NADA for detectado, usa o mês mais recente
  if (mesesParaBuscar.length === 0) {
      const latestMonth = getLatestMesAno(index);
      if (latestMonth) {
          console.log(`[Query] Nenhum período detectado. Usando fallback do mês mais recente: ${latestMonth}`);
          mesesParaBuscar = [latestMonth];
      } else {
          return []; // Nenhum dado
      }
  }
  // --- FIM DA LÓGICA ATUALIZADA ---
  
  mesesParaBuscar = [...new Set(mesesParaBuscar)]; // Garante que não haja duplicatas
  
  let registros = [];
  for (const mes of mesesParaBuscar) {
    try {
      const dados = await getSheetData(mes);
      if (dados) registros = registros.concat(dados);
    } catch (err) {
      console.warn(`[Query] Não foi possível carregar dados para ${mes}: ${err.message}`);
    }
  }
  return registros;
}

// --- 12. Rota: Login (CORRIGIDA) ---
app.post('/api/login', async (req, res) => {
  const { matricula, senha } = req.body;
  const potentialRole = (matricula === '102030' && senha === 'alpha123') ? 'user' :
                        (matricula === 'sljaeger' && senha === '27122001') ? 'admin' :
                        null;

  if (!potentialRole) {
    console.warn(`[Login] Falha no login com matrícula: ${matricula}`);
    return res.status(401).json({ success: false, message: 'Matrícula ou senha inválida.' });
  }

  req.session.regenerate(async (err) => {
    if (err) {
      console.error("Erro ao regenerar sessão:", err);
      return res.status(500).json({ success: false, message: 'Erro ao iniciar sessão.' });
    }
    if (potentialRole === 'user') {
      req.session.role = 'user';
      const { index, cache } = await loadPersistentDataIntoSession();
      req.session.sheetIndex = index;
      req.session.sheetCache = cache;
      console.log(`[Login] Usuário 'user' logado. ${Object.keys(index || {}).length} arquivos carregados na sessão.`);
      return res.json({ success: true, role: 'user', message: 'Login (Usuário) bem-sucedido!' });
    }
    if (potentialRole === 'admin') {
      req.session.role = 'admin';
      console.log("[Login] Usuário 'admin' logado com sucesso.");
      return res.json({ success: true, role: 'admin', message: 'Login (Admin) bem-sucedido!' });
    }
  });
});

// --- 13. Rota: Logout ---
app.post('/api/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ message: 'Erro ao fazer logout.' });
    }
    res.clearCookie('connect.sid'); 
    return res.json({ success: true, message: 'Logout bem-sucedido.' });
  });
});

// --- 14. Rota: Consulta AI ---
app.post('/api/query', checkAuth, async (req, res) => {
  try {
    const { pergunta } = req.body;
    if (!pergunta) return res.status(400).json({ error: 'Nenhuma pergunta fornecida.' });
    const registros = await getDataForQuery(pergunta, req.session);
    const plainText = await generateAnalysis(pergunta, registros);
    res.json({ resposta: plainText });
  } catch (err) {
    console.error("Erro /query:", err.message);
    res.status(500).json({ error: 'Erro ao processar sua solicitação.' });
  }
});

// --- 15. Rota: Upload ---
app.post('/api/upload', checkAuth, upload.single('file'), async (req, res) => {
  try {
    const { mes, ano, force } = req.body;
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'Nenhum arquivo enviado.' });
    if (!mes || !ano) return res.status(400).json({ error: 'Mês ou Ano não fornecidos.' });
    let records;
    try {
      const workbook = XLSX.read(file.buffer, { type: 'buffer' });
      const sheetName = workbook.SheetNames[0];
      records = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { cellDates: true });
      if (records.length === 0) {
        return res.status(400).json({ error: 'A planilha enviada está vazia.' });
      }
    } catch (e) {
      return res.status(400).json({ error: 'Erro ao processar o arquivo.' });
    }
    const mesAnoKey = `${mes}/${ano}`;
    const fileName = `Vendas_Alpha_Insights_${mes}-${ano}.xlsx`;
    if (req.session.role === 'admin') {
      const filePath = path.join(PERSISTENT_DATA_PASTA, fileName);
      let fileExists = false;
      try { await fs.access(filePath); fileExists = true; } catch (e) {}
      if (fileExists && !force) {
        return res.status(409).json({ error: `Planilha ${mesAnoKey} já existe. Use 'force=true'.` });
      }
      const newSheet = XLSX.utils.json_to_sheet(records);
      const newWorkbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(newWorkbook, newSheet, 'Vendas mes');
      const outputBuffer = XLSX.write(newWorkbook, { type: 'buffer', bookType: 'xlsx' });
      await fs.writeFile(filePath, outputBuffer);
      adminIndexCache = null;
      delete adminSheetCache[mesAnoKey];
    } else {
      if (!req.session.sheetIndex) req.session.sheetIndex = {};
      if (!req.session.sheetCache) req.session.sheetCache = {};
      if (req.session.sheetIndex[mesAnoKey] && !force) {
         return res.status(409).json({ error: `Planilha ${mesAnoKey} já existe na sessão. Use 'force=true'.` });
      }
      req.session.sheetCache[mesAnoKey] = records;
      req.session.sheetIndex[mesAnoKey] = fileName;
    }
    res.json({ 
      message: `Planilha ${fileName} ${force ? 'atualizada' : 'criada'} com sucesso!`,
      fileId: fileName 
    });
  } catch (err) {
    console.error("Erro /upload:", err.message);
    res.status(500).json({ error: 'Erro ao processar o upload da planilha.' });
  }
});

// --- 16. Rota: Download (CORRIGIDA) ---
app.get('/api/download', checkAuth, async (req, res) => {
  const { mes, ano, formato } = req.query;
  if (!mes || !ano || !formato) {
    return res.status(400).json({ error: 'Parâmetros incompletos.' });
  }
  const mesAnoKey = `${mes}/${ano}`;
  const downloadFileName = `Vendas_${mes}_${ano}`;
  let dataToConvert;
  try {
    if (req.session.role === 'admin') {
      const index = await getAdminFileIndex();
      const fileName = index[mesAnoKey];
      if (!fileName) {
        return res.status(404).json({ error: `Planilha ${mesAnoKey} não encontrada (Admin).` });
      }
      const filePath = path.join(PERSISTENT_DATA_PASTA, fileName);
      if (formato === 'xlsx') {
        return res.download(filePath, `${downloadFileName}.xlsx`);
      }
      dataToConvert = await getAdminSheetDataByMonth(mesAnoKey); 
    } else {
      if (!req.session.sheetCache) req.session.sheetCache = {};
      dataToConvert = req.session.sheetCache[mesAnoKey];
      if (!dataToConvert) {
         return res.status(404).json({ error: `Planilha ${mesAnoKey} não encontrada (Sessão).` });
      }
    }
    const sheet = XLSX.utils.json_to_sheet(dataToConvert);
    if (formato === 'xlsx') {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, sheet, 'Vendas mes');
      const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${downloadFileName}.xlsx"`);
      return res.send(buffer);
    }
    if (formato === 'csv') {
      const csvData = XLSX.utils.sheet_to_csv(sheet);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${downloadFileName}.csv"`);
      return res.send(csvData);
    }
    res.status(400).json({ error: 'Formato inválido.' });
  } catch (err) {
    console.error(`Erro /download:`, err.message);
    res.status(500).json({ error: 'Erro ao gerar o arquivo para download.' });
  }
});

// --- 17. ROTAS DE ADMIN ---
app.get('/api/admin/files', checkAuth, checkAdmin, async (req, res) => {
  try {
    const files = await fs.readdir(PERSISTENT_DATA_PASTA);
    const regex = /Vendas_Alpha_Insights_(\d{2})-(\d{4})\.xlsx$/;
    const fileList = [];
    for (const file of files) {
      if (regex.test(file)) {
        fileList.push(file);
      }
    }
    res.json({ files: fileList.sort() });
  } catch (err) {
    if(err.code === 'ENOENT') {
        return res.json({ files: [] }); 
    }
    res.status(500).json({ error: 'Erro ao listar arquivos de admin.' });
  }
});
app.delete('/api/admin/files/:fileName', checkAuth, checkAdmin, async (req, res) => {
  const { fileName } = req.params;
  if (!fileName || fileName.includes('..') || fileName.includes('/')) {
    return res.status(400).json({ error: 'Nome de arquivo inválido.' });
  }
  try {
    const filePath = path.join(PERSISTENT_DATA_PASTA, fileName);
    await fs.unlink(filePath);
    adminIndexCache = null;
    adminSheetCache = {}; 
    console.log(`[Admin] Arquivo excluído: ${fileName}`);
    res.json({ success: true, message: `Arquivo ${fileName} excluído.` });
  } catch (err) {
    console.error(`[Admin] Erro ao excluir ${fileName}:`, err.message);
    if (err.code === 'ENOENT') {
      return res.status(404).json({ error: 'Arquivo não encontrado.' });
    }
    res.status(500).json({ error: 'Erro ao excluir o arquivo.' });
  }
});

// --- 18. ROTAS DE PÁGINA ---
app.get('/app', (req, res) => {
  res.sendFile(path.join(PUBLIC_PASTA, 'app.html'));
});
app.get(['/', '/login'], (req, res) => {
  res.sendFile(path.join(PUBLIC_PASTA, 'login.html'));
});

// --- 19. Início do Servidor (LIMPO) ---
app.listen(PORT, async () => {
  await ensureDataFolder(PERSISTENT_DATA_PASTA);
  await ensureDataFolder(SESSION_PASTA);
  console.log(`[INFO] O servidor agora depende do ADMIN para popular a pasta 'data_persistent'.`);
  console.log(`Servidor rodando na porta ${PORT}`);
});