import { ChatOpenAI } from '@langchain/openai';
import { HumanMessage, SystemMessage, AIMessage, ToolMessage } from '@langchain/core/messages';
import { searchMercadoPhoneInventory, fetchMercadoPhoneInventory } from './mercadoPhoneInventory.js';
import {
  DEFAULT_INSTAGRAM_SYSTEM_PROMPT,
  DEFAULT_WELCOME_MESSAGE,
  evaluateInstagramSchedule
} from './instagramSchedule.js';

let cachedPageCreds = null;
let cachedPageCredsAt = 0;
const PAGE_CREDS_TTL_MS = 10 * 60 * 1000;

export function getCleanMetaToken() {
  return (process.env.META_ACCESS_TOKEN || '').trim().replace(/^["']|["']$/g, '');
}

export async function getMetaPageCredentials(forceRefresh = false) {
  const metaToken = getCleanMetaToken();
  if (!metaToken) {
    throw new Error('META_ACCESS_TOKEN nao configurado no .env');
  }

  if (!forceRefresh && cachedPageCreds && (Date.now() - cachedPageCredsAt) < PAGE_CREDS_TTL_MS) {
    return cachedPageCreds;
  }

  const res = await fetch(
    `https://graph.facebook.com/v19.0/me/accounts?fields=id,name,access_token,instagram_business_account&access_token=${encodeURIComponent(metaToken)}`
  );
  const data = await res.json();

  if (data.error) {
    throw new Error(`Erro Meta Graph API (/me/accounts): ${data.error.message}`);
  }
  if (!data.data || data.data.length === 0) {
    throw new Error('Nenhuma pagina Meta vinculada ao META_ACCESS_TOKEN');
  }

  const pageWithIg = data.data.find(p => p.instagram_business_account?.id) || data.data[0];
  cachedPageCreds = {
    pageId: pageWithIg.id,
    pageName: pageWithIg.name,
    pageToken: pageWithIg.access_token || metaToken,
    igBusinessId: pageWithIg.instagram_business_account?.id || null
  };
  cachedPageCredsAt = Date.now();
  return cachedPageCreds;
}

function splitInstagramText(text, maxLen = 950) {
  const clean = String(text || '').trim();
  if (clean.length <= maxLen) return [clean];

  const chunks = [];
  let remaining = clean;
  while (remaining.length > maxLen) {
    let sliceAt = remaining.lastIndexOf('\n', maxLen);
    if (sliceAt < maxLen * 0.4) {
      sliceAt = remaining.lastIndexOf(' ', maxLen);
    }
    if (sliceAt <= 0) sliceAt = maxLen;
    chunks.push(remaining.slice(0, sliceAt).trim());
    remaining = remaining.slice(sliceAt).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

export async function sendInstagramDirectMessage({ recipientId, text }) {
  const { pageId, pageToken } = await getMetaPageCredentials();
  const chunks = splitInstagramText(text, 950);
  const sentMessages = [];

  for (const chunk of chunks) {
    const url = `https://graph.facebook.com/v19.0/${pageId}/messages?access_token=${encodeURIComponent(pageToken)}`;
    const fbRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipient: { id: recipientId },
        message: { text: chunk }
      })
    });
    const fbData = await fbRes.json();

    if (fbData.error) {
      // Se o token em cache expirou, limpa o cache uma vez
      cachedPageCreds = null;
      throw new Error(fbData.error.message || 'Erro ao enviar mensagem via Instagram Graph API');
    }

    sentMessages.push({
      content: chunk,
      messageId: fbData.message_id || null
    });
  }

  return sentMessages;
}

const agentTools = [
  {
    name: 'consultar_estoque_mercadophone',
    description:
      'Consulta em tempo real os aparelhos/produtos disponiveis no estoque da loja no Mercado Phone. Use sempre que o cliente perguntar por modelos, cores, armazenamento (GB), disponibilidade ou precos.',
    schema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Termo de busca com modelo ou palavras-chave (ex: "iPhone 15", "Redmi 14C", "Realme"). Pode ser vazio para listar todos.'
        },
        cor: {
          type: 'string',
          description: 'Filtro opcional de cor (ex: "PRETO", "DOURADO", "AZUL")'
        },
        armazenamento: {
          type: 'string',
          description: 'Filtro opcional de capacidade (ex: "128GB", "256GB")'
        },
        estado: {
          type: 'string',
          description: 'Filtro opcional de estado (ex: "NOVO", "SEMINOVO")'
        },
        preco_maximo: {
          type: 'number',
          description: 'Filtro opcional de preco maximo de venda em reais'
        }
      },
      required: ['query']
    }
  },
  {
    name: 'listar_modelos_disponiveis',
    description:
      'Lista o resumo agrupado de todos os modelos atualmente em estoque com quantidade e menor preco. Use quando o cliente fizer perguntas amplas como "quais aparelhos voces tem?" ou quando a busca especifica nao encontrar o modelo exato.',
    schema: {
      type: 'object',
      properties: {},
      required: []
    }
  },
  {
    name: 'registrar_interesse_compra',
    description:
      'Registra que o cliente demonstrou interesse real em comprar um produto disponivel e sinaliza a equipe humana para finalizar o atendimento no proximo horario comercial.',
    schema: {
      type: 'object',
      properties: {
        produto: {
          type: 'string',
          description: 'Modelo, capacidade, cor e estado do aparelho escolhido pelo cliente'
        },
        valor: {
          type: 'number',
          description: 'Valor de venda informado ao cliente, se aplicavel'
        },
        observacao: {
          type: 'string',
          description: 'Resumo curto da condicao ou duvida do cliente para o vendedor humano'
        }
      },
      required: ['produto']
    }
  }
];

async function buildCatalogOverview(unitId) {
  const items = await fetchMercadoPhoneInventory({ unitId });
  const grouped = new Map();
  for (const item of items) {
    const key = `${item.modelo}|${item.armazenamento || ''}|${item.estado || ''}`;
    const current = grouped.get(key) || {
      modelo: item.modelo,
      armazenamento: item.armazenamento,
      estado: item.estado,
      cores: new Set(),
      quantidade: 0,
      valorVenda: item.valorVenda,
      valorPrazo: item.valorPrazo,
      parcelas: item.parcelas
    };
    if (item.cor) current.cores.add(item.cor);
    current.quantidade += item.quantidade;
    if (item.valorVenda !== null && (current.valorVenda === null || item.valorVenda < current.valorVenda)) {
      current.valorVenda = item.valorVenda;
    }
    grouped.set(key, current);
  }
  return {
    totalUnidadesEmEstoque: items.length,
    modelos: Array.from(grouped.values()).map(g => ({
      ...g,
      cores: Array.from(g.cores)
    }))
  };
}

export async function generateInstagramAgentReply({
  pool,
  leadId = null,
  senderName = 'Cliente',
  historyMessages = [],
  incomingText,
  config,
  scheduleInfo,
  createNotification = null,
  dryRun = false
}) {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY nao configurada no .env');
  }

  const unitId = config?.mercadoPhoneUnitId || process.env.MERCADOPHONE_UNIT_ID || null;
  const modelName = config?.model || 'gpt-4o-mini';
  const customPrompt = (config?.systemPrompt || '').trim() || DEFAULT_INSTAGRAM_SYSTEM_PROMPT;
  const welcomeMessage = (config?.welcomeMessage || '').trim() || DEFAULT_WELCOME_MESSAGE;

  const hasAgentRepliedBefore = historyMessages.some(m => m.sender === 'agent');

  let trainingRulesBlock = '';
  if (pool) {
    try {
      const rulesRes = await pool.query(
        'SELECT trigger, correction FROM "InstagramTrainingRule" WHERE active = TRUE ORDER BY "createdAt" ASC'
      );
      if (rulesRes.rows.length > 0) {
        trainingRulesBlock =
          '\n\nAPRENDIZADOS E CORREÇÕES DA LOJA (PRIORIDADE MÁXIMA — SIGA À RISCA):\n' +
          rulesRes.rows.map((r, i) => `${i + 1}. Quando o cliente disser/perguntar: "${r.trigger}" -> Responda/siga esta orientação: ${r.correction}`).join('\n');
      }
    } catch {
      // tabela ainda não existe ou erro transitório
    }
  }

  const systemInstruction = `${customPrompt}${trainingRulesBlock}

CONTEXTO DA SESSÃO ATUAL:
- Nome do cliente no Instagram: ${senderName}
- Horário local atual da loja (${scheduleInfo.timezone}): ${scheduleInfo.formattedDate} ${scheduleInfo.formattedTime}
- Status do turno: ${scheduleInfo.reason}
- Primeira interação da IA com este cliente hoje: ${hasAgentRepliedBefore ? 'NÃO (continue a conversa naturalmente sem repetir boas-vindas)' : 'SIM (inclua de forma natural a ideia da saudação fora do expediente: "' + welcomeMessage + '")'}

TRAVAS DE SEGURANÇA INVIOLÁVEIS:
- JAMAIS invente aparelhos, preços, cores, capacidades ou disponibilidade. Se precisar saber o estoque, chame consultar_estoque_mercadophone ou listar_modelos_disponiveis.
- JAMAIS mencione IMEI, IMEI2, número de série, fornecedor ou preço de custo.
- Mantenha as mensagens curtas, naturais para Instagram Direct (máximo 700 caracteres), usando quebras de linha leves para facilitar a leitura no celular.`;

  const llm = new ChatOpenAI({
    modelName,
    temperature: 0.3,
    maxRetries: 1,
    openAIApiKey: process.env.OPENAI_API_KEY
  });

  const llmWithTools = llm.bindTools(agentTools);
  const lcMessages = [new SystemMessage(systemInstruction)];

  for (const msg of historyMessages.slice(-12)) {
    if (!msg.content) continue;
    if (msg.sender === 'agent') {
      lcMessages.push(new AIMessage(msg.content));
    } else {
      lcMessages.push(new HumanMessage(msg.content));
    }
  }

  lcMessages.push(new HumanMessage(incomingText));

  let interestRegistered = null;
  const toolsUsed = [];

  let response = await llmWithTools.invoke(lcMessages);
  let iterations = 0;

  while (response.tool_calls && response.tool_calls.length > 0 && iterations < 4) {
    iterations += 1;
    lcMessages.push(response);

    for (const toolCall of response.tool_calls) {
      let toolResult;
      toolsUsed.push(toolCall.name);

      try {
        if (toolCall.name === 'consultar_estoque_mercadophone') {
          toolResult = await searchMercadoPhoneInventory({
            query: toolCall.args?.query || '',
            cor: toolCall.args?.cor || '',
            armazenamento: toolCall.args?.armazenamento || '',
            estado: toolCall.args?.estado || '',
            maxPrice: toolCall.args?.preco_maximo ?? null,
            unitId
          });
        } else if (toolCall.name === 'listar_modelos_disponiveis') {
          toolResult = await buildCatalogOverview(unitId);
        } else if (toolCall.name === 'registrar_interesse_compra') {
          const produto = toolCall.args?.produto || 'Aparelho não especificado';
          const valor = toolCall.args?.valor ? ` (R$ ${toolCall.args.valor})` : '';
          const obs = toolCall.args?.observacao ? ` | Obs: ${toolCall.args.observacao}` : '';
          interestRegistered = `${produto}${valor}${obs}`;

          if (!dryRun && pool && leadId) {
            const leadRes = await pool.query('SELECT tags FROM "Lead" WHERE id = $1', [leadId]);
            const currentTags = Array.isArray(leadRes.rows[0]?.tags) ? leadRes.rows[0].tags : [];
            const nextTags = Array.from(new Set([...currentTags, 'Interessado IA']));

            await pool.query(
              'UPDATE "Lead" SET status = $1, tags = $2, "interestedProduct" = $3, "updatedAt" = NOW() WHERE id = $4',
              ['Qualificado', nextTags, interestRegistered, leadId]
            );

            if (createNotification) {
              await createNotification(
                'lead',
                'Cliente Interessado (Atendente IG)',
                `${senderName} demonstrou interesse em: ${interestRegistered}. Pronto para fechamento no expediente.`
              );
            }
          }

          toolResult = {
            ok: true,
            registered: interestRegistered,
            dryRun
          };
        } else {
          toolResult = { error: 'Ferramenta desconhecida' };
        }
      } catch (toolErr) {
        console.error(`[IG AGENT TOOL ERROR] ${toolCall.name}:`, toolErr.message);
        toolResult = { error: toolErr.message };
      }

      lcMessages.push(
        new ToolMessage({
          tool_call_id: toolCall.id,
          name: toolCall.name,
          content: JSON.stringify(toolResult)
        })
      );
    }

    response = await llmWithTools.invoke(lcMessages);
  }

  return {
    replyText: String(response.content || '').trim(),
    toolsUsed,
    interestRegistered
  };
}

async function transcribeInstagramAudio(audioUrl) {
  if (!process.env.OPENAI_API_KEY || !audioUrl) return null;
  try {
    const audioRes = await fetch(audioUrl);
    if (!audioRes.ok) {
      throw new Error(`Falha ao baixar áudio (${audioRes.status})`);
    }
    const contentType = audioRes.headers.get('content-type') || 'audio/mp4';
    const arrayBuffer = await audioRes.arrayBuffer();
    const ext = contentType.includes('ogg') ? 'ogg' : (contentType.includes('mpeg') ? 'mp3' : 'm4a');

    const formData = new FormData();
    formData.append('file', new Blob([arrayBuffer], { type: contentType }), `audio.${ext}`);
    formData.append('model', 'whisper-1');
    formData.append('language', 'pt');

    const whisperRes = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: formData
    });
    const whisperData = await whisperRes.json();
    if (whisperData.text) {
      return whisperData.text.trim();
    }
    return null;
  } catch (err) {
    console.error('[IG BOT AUDIO ERROR]', err.message);
    return null;
  }
}

export async function processIncomingInstagramAutoReply({
  pool,
  leadId,
  recipientId,
  senderName,
  incomingText,
  createNotification
}) {
  try {
    if (!incomingText) {
      return { replied: false, reason: 'Mensagem vazia' };
    }

    let effectiveText = incomingText;
    if (incomingText.startsWith('MEDIA:AUDIO:')) {
      const audioUrl = incomingText.slice('MEDIA:AUDIO:'.length);
      const transcribed = await transcribeInstagramAudio(audioUrl);
      if (!transcribed) {
        return { replied: false, reason: 'Não foi possível transcrever o áudio recebido' };
      }
      effectiveText = `[Áudio do cliente transcrito]: ${transcribed}`;
      console.log(`🎙️ [IG BOT] Áudio transcrito de ${senderName}: "${transcribed}"`);
    } else if (incomingText.startsWith('MEDIA:')) {
      return { replied: false, reason: 'Mídia não suportada para resposta automática' };
    }

    const cfgRes = await pool.query('SELECT * FROM "InstagramBotConfig" WHERE id = $1', ['default']);
    const config = cfgRes.rows[0];
    if (!config) {
      return { replied: false, reason: 'Configuração InstagramBotConfig não encontrada' };
    }

    const scheduleInfo = evaluateInstagramSchedule(config);
    if (!scheduleInfo.isAiActive) {
      console.log(`[IG BOT] Silenciado (${scheduleInfo.reason}) às ${scheduleInfo.formattedTime} (${scheduleInfo.timezone})`);
      return { replied: false, reason: scheduleInfo.reason };
    }

    const leadRes = await pool.query(
      'SELECT status, "aiPaused", "aiPausedUntil" FROM "Lead" WHERE id = $1',
      [leadId]
    );
    const lead = leadRes.rows[0];
    if (lead?.aiPaused) {
      return { replied: false, reason: 'IA pausada manualmente para este lead' };
    }
    if (lead?.aiPausedUntil && new Date(lead.aiPausedUntil) > new Date()) {
      return { replied: false, reason: 'IA em pausa temporária por atendimento humano' };
    }

    if (!process.env.OPENAI_API_KEY) {
      console.warn('[IG BOT] OPENAI_API_KEY não configurada — resposta automática ignorada.');
      return { replied: false, reason: 'OPENAI_API_KEY não configurada' };
    }

    const historyRes = await pool.query(
      'SELECT content, sender, "createdAt" FROM "Message" WHERE "leadId" = $1 ORDER BY "createdAt" DESC LIMIT 13',
      [leadId]
    );
    // Exclui a mensagem atual (mais recente) se ela acabou de ser gravada para evitar duplicidade no prompt
    const orderedHistory = historyRes.rows.reverse();
    if (orderedHistory.length > 0 && orderedHistory[orderedHistory.length - 1].content === incomingText) {
      orderedHistory.pop();
    }

    const { replyText, toolsUsed, interestRegistered } = await generateInstagramAgentReply({
      pool,
      leadId,
      senderName,
      historyMessages: orderedHistory,
      incomingText: effectiveText,
      config,
      scheduleInfo,
      createNotification,
      dryRun: false
    });

    if (!replyText) {
      return { replied: false, reason: 'IA retornou resposta vazia' };
    }

    const sent = await sendInstagramDirectMessage({
      recipientId,
      text: replyText
    });

    for (const item of sent) {
      await pool.query(
        'INSERT INTO "Message" (id, content, sender, "leadId", "createdAt", mid, "sentByAi") VALUES (gen_random_uuid(), $1, \'agent\', $2, NOW(), $3, TRUE) ON CONFLICT (mid) DO NOTHING',
        [item.content, leadId, item.messageId || `ig-ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`]
      );
    }

    if (!interestRegistered && lead?.status === 'Novo') {
      await pool.query('UPDATE "Lead" SET status = $1, "updatedAt" = NOW() WHERE id = $2', ['Em Atendimento', leadId]);
    }

    console.log(`🤖 [IG BOT] Respondeu para ${senderName} (tools: ${toolsUsed.join(', ') || 'nenhuma'})`);
    return { replied: true, replyText, toolsUsed, interestRegistered };
  } catch (err) {
    console.error('❌ [IG BOT ERROR]:', err.message);
    return { replied: false, reason: err.message };
  }
}
