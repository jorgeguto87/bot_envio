const qrcode = require('qrcode-terminal');
const { Client, LocalAuth } = require('whatsapp-web.js');
const { GoogleSpreadsheet } = require('google-spreadsheet');
const { JWT } = require('google-auth-library');
const creds = require('./credenciais.json');
//const creds = JSON.parse(process.env.CREDENCIAIS_JSON);


const SHEET_ID = '11oEVQpVFjmrjn5vKHRVLJGdJNBSx9ru1SCHFqnmDxXE';

// ─── CLIENTE WHATSAPP ─────────────────────────

const client = new Client({
  authStrategy: new LocalAuth(),
  puppeteer: {
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--no-first-run',
      '--no-zygote',
      '--single-process',
      '--disable-gpu'
    ]
  }
});
// ─── MENSAGEM ─────────────────────────

// ─── MENSAGEM ─────────────────────────

function gerarMensagem(nome) {
  return `😃 *Olá, ${nome}! Tudo bem?*\n\nEstava pesquisando empresas da região e encontrei a sua no Google.\n\nTrabalho com:\n🔷 *Sites Profissionais*\n🔷 *Landing Pages de alta conversão*\n🔷 *Automação de atendimento para WhatsApp*\n\n💡 Muitas empresas acabam *perdendo clientes* por demora no atendimento.\n\nCom automação e uma boa presença digital, é possível atender melhor e aumentar os resultados.\n\n😉 Se quiser, posso te mostrar como isso funcionaria no seu negócio\n\n🌐 https://devaugusto.com.br\n\n📲 Posso te explicar melhor?\n21999363578`;
}

// ─── CONEXÃO ─────────────────────────

client.on('qr', qr => {
  qrcode.generate(qr, { small: true });
});

client.on('ready', async () => {
  console.log('✅ Conectado com sucesso!');

  // TESTE MANUAL (descomente para testar imediatamente)
  // await processarLeads(client);

  iniciarAgendamento(client);
});

client.initialize();

// ─── UTIL ─────────────────────────

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ─── PLANILHA ─────────────────────────

/**
 * Acessa a planilha e retorna os dados.
 *
 * A planilha tem 2 linhas de cabeçalho:
 *   - Linha 1: título "TABELA DE LEADS DEV AUGUSTO"
 *   - Linha 2: colunas (NOME, SEGMENTO, TELEFONE, STATUS, RESPOSTA, OBS)
 *
 * Por isso usamos loadCells + getCell por índice (base 0),
 * evitando o problema do getRows() que lê a linha 1 como header.
 *
 * Colunas:
 *   A (0) = NOME
 *   B (1) = SEGMENTO
 *   C (2) = TELEFONE
 *   D (3) = STATUS
 *   E (4) = RESPOSTA
 *   F (5) = OBS
 *
 * Dados começam na linha 3 (índice 2).
 */
async function acessarPlanilha() {
  const auth = new JWT({
    email: creds.client_email,
    key: creds.private_key.replace(/\\n/g, '\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  const doc = new GoogleSpreadsheet(SHEET_ID, auth);
  await doc.loadInfo();

  const sheet = doc.sheetsByIndex[0];

  // Carrega as células do intervalo de dados (linhas 3 a 200)
  await sheet.loadCells('A3:F200');

  const dados = [];

  // Índice base 0: linha 3 da planilha = índice 2
  for (let i = 2; i < 200; i++) {
    const cellNome = sheet.getCell(i, 0); // coluna A - NOME
    const cellTelefone = sheet.getCell(i, 2); // coluna C - TELEFONE
    const cellStatus = sheet.getCell(i, 3); // coluna D - STATUS

    // Para quando não há mais dados
    if (!cellNome.value) break;

    dados.push({
      nome: String(cellNome.value).trim(),
      telefone: String(cellTelefone.value || '').trim(),
      status: String(cellStatus.value || '').trim(),
      cellStatus, // referência para atualizar a célula depois
    });
  }

  return { sheet, dados };
}

// ─── FILTRO ─────────────────────────

function pegarNovos(dados) {
  return dados
    .filter(row => row.status === 'NOVO')
    .slice(0, 30);
}

// ─── PROCESSAMENTO ─────────────────────────

async function processarLeads(client) {
  const { sheet, dados } = await acessarPlanilha();
  const novos = pegarNovos(dados);

  if (novos.length === 0) {
    console.log('⚠️ Nenhum lead novo encontrado.');
    return;
  }

  console.log(`🚀 Enviando para ${novos.length} leads...`);

  for (const row of novos) {

    // 🔒 Segurança extra
    if (row.status !== 'NOVO') continue;

    const telefone = `55${row.telefone}@c.us`;

    try {
      const existe = await client.isRegisteredUser(telefone);

      if (!existe) {
        console.log(`❌ Sem WhatsApp: ${row.nome} (${telefone})`);
        continue;
      }

      // 🚨 PASSO 1 — MARCA COMO PROCESSANDO (ANTES DE ENVIAR)
      row.cellStatus.value = 'PROCESSANDO';
      row.status = 'PROCESSANDO';
      await sheet.saveUpdatedCells();

      const mensagem = gerarMensagem(row.nome);

      // 🚀 PASSO 2 — ENVIO
      await client.sendMessage(telefone, mensagem);

      // ✅ PASSO 3 — FINALIZA COMO CONTATO FEITO
      row.cellStatus.value = 'CONTATO FEITO';
      row.status = 'CONTATO FEITO';
      await sheet.saveUpdatedCells();

      console.log(`✅ Enviado para ${row.nome} (${telefone})`);

    } catch (err) {
      console.log(`❌ Erro ao enviar para ${row.nome} (${telefone}):`, err.message);

      // 🔁 Se der erro, volta para NOVO
      row.cellStatus.value = 'NOVO';
      row.status = 'NOVO';
      await sheet.saveUpdatedCells();
    }

    // ⏳ Delay anti-bloqueio (3 a 5 min)
    const tempo = Math.floor(Math.random() * (300000 - 180000) + 180000);
    console.log(`⏳ Aguardando ${Math.round(tempo / 1000)}s...`);
    await delay(tempo);
  }

  console.log('✅ Processo finalizado.');
}

// ─── AGENDAMENTO ─────────────────────────

let emExecucao = false;

function iniciarAgendamento(client) {
  setInterval(async () => {
    const agora = new Date();
    const hora = agora.getHours();
    const diaSemana = agora.getDay(); // 0 = domingo

    // 🚫 Bloqueia domingo
    if (diaSemana === 0) {
      if (!global.domingoLogado) {
        console.log('🚫 Domingo — nenhum envio será feito hoje.');
        global.domingoLogado = true;
      }
      return;
    }

    global.domingoLogado = false;

    // 🚀 Executa às 11h APENAS UMA VEZ
    if (hora === 12 && !global.executadoHoje && !emExecucao) {
      global.executadoHoje = true;
      emExecucao = true;

      console.log('📅 Iniciando envio automático...');

      try {
        await processarLeads(client);
      } finally {
        emExecucao = false;
      }
    }

    // 🔄 Reset fora do horário
    if (hora !== 12) {
      global.executadoHoje = false;
    }

  }, 60000);
}
