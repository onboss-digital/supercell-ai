import { ChatOpenAI } from '@langchain/openai';
import { HumanMessage, SystemMessage, AIMessage } from '@langchain/core/messages';
import { evaluateInstagramSchedule } from './instagramSchedule.js';
import { sendInstagramDirectMessage } from './instagramAgent.js';
import { searchMercadoPhoneInventory } from './mercadoPhoneInventory.js';

export const DEFAULT_FOLLOWUP_DELAYS = [45, 240, 600, 1260]; // 45min, 4h, 10h, 21h

let isRunningFollowUps = false;

export function normalizeFollowUpDelays(raw) {
  if (!Array.isArray(raw) || raw.length !== 4) return [...DEFAULT_FOLLOWUP_DELAYS];
  return raw.map((val, idx) => {
    const num = Number(val);
    return Number.isFinite(num) && num >= 5 && num <= 1380 ? Math.round(num) : DEFAULT_FOLLOWUP_DELAYS[idx];
  });
}

async function generateFollowUpText({ lead, history, stageIndex, config, scheduleInfo }) {
  if (!process.env.OPENAI_API_KEY) return null;

  let stockHint = '';
  if (stageIndex === 2 && lead.interestedProduct) {
    try {
      const inv = await searchMercadoPhoneInventory({
        query: lead.interestedProduct.split('(')[0].trim(),
        unitId: config.mercadoPhoneUnitId || process.env.MERCADOPHONE_UNIT_ID || null,
        limit: 3
      });
      if (inv.items?.length > 0) {
        stockHint = `Estoque ao vivo agora para esse aparelho: ${inv.items.map(i => `${i.titulo} (Qtd: ${i.quantidade}, R$ ${i.valorVenda})`).join(' | ')}`;
      }
    } catch {
      // ignora erro de estoque no follow-up
    }
  }

  const stageInstructions = [
    'TOQUE 1 (Destrave Leve): O cliente se distraiu e parou de responder. Mande uma mensagem curta (1-2 linhas), super leve e sem cobrança, perguntando se ficou alguma dúvida sobre o aparelho.',
    'TOQUE 2 (Quebra de Objeção - Pagamento/Troca): Quem para de responder após ver preço geralmente travou em pagamento ou quer dar um celular usado na troca. Mencione de forma natural que também avaliamos aparelho na troca ou fazemos simulação de parcelamento.',
    `TOQUE 3 (Escassez Real): Retome com urgência verdadeira usando os dados reais do estoque abaixo (se não houver dado abaixo, apenas pergunte se ainda quer garantir antes da loja abrir). ${stockHint}`,
    'TOQUE 4 (Break-up / Porta Aberta): Último contato antes de encerrar. Diga de forma simpática que vai seguir com os outros atendimentos para não incomodar, mas que se ainda tiver interesse é só chamar que a equipe da loja atende.'
  ];

  const llm = new ChatOpenAI({
    modelName: config.model || 'gpt-4o-mini',
    temperature: 0.4,
    maxRetries: 1,
    openAIApiKey: process.env.OPENAI_API_KEY
  });

  const sys = `${config.systemPrompt || ''}

CONTEXTO DE FOLLOW-UP AUTOMÁTICO:
- Cliente: ${lead.name || 'Cliente'}
- Horário local (${scheduleInfo.timezone}): ${scheduleInfo.formattedTime}
- Etapa atual: ${stageInstructions[stageIndex]}
- REGRAS: Máximo 2 a 3 linhas. NÃO repita apresentação ("Me chamo Celine") se já se apresentou antes. NÃO use emoji repetido (preferencialmente sem emoji). NUNCA mencione IMEI, serial ou custo.`;

  const msgs = [new SystemMessage(sys)];
  for (const m of history.slice(-8)) {
    if (!m.content) continue;
    msgs.push(m.sender === 'agent' ? new AIMessage(m.content) : new HumanMessage(m.content));
  }
  msgs.push(new HumanMessage('[SISTEMA: Gere agora apenas a mensagem de follow-up para enviar ao cliente no Direct.]'));

  const res = await llm.invoke(msgs);
  return String(res.content || '').trim();
}

export async function processInstagramFollowUps({ pool }) {
  if (isRunningFollowUps) return;
  isRunningFollowUps = true;

  try {
    const cfgRes = await pool.query('SELECT * FROM "InstagramBotConfig" WHERE id = $1', ['default']);
    const config = cfgRes.rows[0];
    if (!config || !config.enabled || config.followUpEnabled === false) return;

    const scheduleInfo = evaluateInstagramSchedule(config);
    if (!scheduleInfo.isAiActive) return;

    const delays = normalizeFollowUpDelays(config.followUpDelays);

    const leadsRes = await pool.query(`
      SELECT * FROM "Lead"
      WHERE platform = 'instagram'
        AND COALESCE("aiPaused", false) = false
        AND ("aiPausedUntil" IS NULL OR "aiPausedUntil" <= NOW())
        AND status IN ('Novo', 'Em Atendimento', 'Qualificado')
        AND COALESCE("followUpStage", 0) < 4
        AND "lastLeadMessageAt" IS NOT NULL
        AND "lastLeadMessageAt" > NOW() - interval '23 hours 30 minutes'
      ORDER BY "lastInteractionAt" ASC
      LIMIT 15
    `);

    for (const lead of leadsRes.rows) {
      try {
        const msgRes = await pool.query(
          'SELECT content, sender, "createdAt" FROM "Message" WHERE "leadId" = $1 ORDER BY "createdAt" DESC LIMIT 10',
          [lead.id]
        );
        if (msgRes.rows.length === 0) continue;

        const lastMsg = msgRes.rows[0];
        // Só dispara follow-up se a última mensagem foi da loja/IA (cliente parou de responder)
        if (lastMsg.sender !== 'agent') continue;

        const stageIndex = Number(lead.followUpStage || 0);
        const requiredMinutes = delays[stageIndex];
        const elapsedMinutes = (Date.now() - new Date(lastMsg.createdAt).getTime()) / 60000;

        if (elapsedMinutes < requiredMinutes) continue;

        const orderedHistory = [...msgRes.rows].reverse();
        const followUpText = await generateFollowUpText({
          lead,
          history: orderedHistory,
          stageIndex,
          config,
          scheduleInfo
        });

        if (!followUpText) continue;

        const sent = await sendInstagramDirectMessage({
          recipientId: lead.phone,
          text: followUpText
        });

        for (const item of sent) {
          await pool.query(
            'INSERT INTO "Message" (id, content, sender, "leadId", "createdAt", mid, "sentByAi") VALUES (gen_random_uuid(), $1, \'agent\', $2, NOW(), $3, TRUE) ON CONFLICT (mid) DO NOTHING',
            [item.content, lead.id, item.messageId || `ig-fu-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`]
          );
        }

        const nextStage = stageIndex + 1;
        const nextStatus = nextStage >= 4 ? 'Remarketing' : lead.status;
        await pool.query(
          'UPDATE "Lead" SET "followUpStage" = $1, "lastFollowUpAt" = NOW(), status = $2, "updatedAt" = NOW() WHERE id = $3',
          [nextStage, nextStatus, lead.id]
        );

        console.log(`📩 [IG FOLLOW-UP] Toque ${nextStage}/4 enviado para ${lead.name || lead.phone}`);
      } catch (leadErr) {
        console.error(`[IG FOLLOW-UP LEAD ERROR] ${lead.id}:`, leadErr.message);
      }
    }
  } catch (err) {
    console.error('❌ [IG FOLLOW-UP ERROR]:', err.message);
  } finally {
    isRunningFollowUps = false;
  }
}
