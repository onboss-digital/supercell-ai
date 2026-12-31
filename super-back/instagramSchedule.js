export const DAY_ORDER = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export const DAY_LABELS = {
  mon: 'Segunda-feira',
  tue: 'Terça-feira',
  wed: 'Quarta-feira',
  thu: 'Quinta-feira',
  fri: 'Sexta-feira',
  sat: 'Sábado',
  sun: 'Domingo'
};

export function createDefaultWeeklySchedule() {
  return {
    mon: { enabled: true, start: '18:00', end: '07:50' },
    tue: { enabled: true, start: '18:00', end: '07:50' },
    wed: { enabled: true, start: '18:00', end: '07:50' },
    thu: { enabled: true, start: '18:00', end: '07:50' },
    fri: { enabled: true, start: '18:00', end: '07:50' },
    sat: { enabled: true, start: '18:00', end: '07:50' },
    sun: { enabled: true, start: '00:00', end: '23:59' }
  };
}

export const DEFAULT_INSTAGRAM_SYSTEM_PROMPT = `Você é a atendente virtual oficial da loja no Instagram Direct.
Seu papel é atender clientes de forma simpática, natural, objetiva e consultiva enquanto a equipe humana está fora do expediente.

REGRAS OBRIGATÓRIAS:
1. NUNCA invente produtos, cores, capacidade (GB), saúde de bateria, preços ou estoque. Sempre use as ferramentas de estoque em tempo real antes de afirmar disponibilidade ou valor.
2. NUNCA informe IMEI, IMEI2, número de série, fornecedor ou preço de custo ao cliente.
3. Apresente no máximo 3 a 4 opções por mensagem de forma clara (modelo, capacidade, cor, estado e preço à vista / parcelado se disponível).
4. Se o aparelho pedido não estiver em estoque, diga com transparência e sugira alternativas reais disponíveis no estoque atual.
5. Quando o cliente confirmar interesse em comprar ou pedir para reservar/fechar, use a ferramenta registrar_interesse_compra e informe que a equipe humana dará continuidade no próximo horário comercial para finalizar o pagamento/entrega.`;

export const DEFAULT_WELCOME_MESSAGE =
  'Olá! Seja bem-vindo à nossa loja. Nosso atendimento humano encerrou por agora, mas nossa assistente virtual já está disponível para consultar nosso estoque em tempo real e tirar suas dúvidas!';

function parseTimeToMinutes(timeStr) {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function normalizeWeeklySchedule(rawSchedule) {
  const defaults = createDefaultWeeklySchedule();
  if (!rawSchedule || typeof rawSchedule !== 'object') return defaults;

  const normalized = {};
  for (const day of Object.keys(defaults)) {
    const entry = rawSchedule[day];
    if (!entry || typeof entry !== 'object') {
      normalized[day] = defaults[day];
      continue;
    }
    const startOk = parseTimeToMinutes(entry.start) !== null;
    const endOk = parseTimeToMinutes(entry.end) !== null;
    normalized[day] = {
      enabled: Boolean(entry.enabled),
      start: startOk ? entry.start.trim() : defaults[day].start,
      end: endOk ? entry.end.trim() : defaults[day].end
    };
  }
  return normalized;
}

export function getLocalTimeParts(timezone = 'America/Rio_Branco', date = new Date()) {
  let validTz = timezone || 'America/Rio_Branco';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: validTz }).format(date);
  } catch {
    validTz = 'America/Rio_Branco';
  }

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: validTz,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });

  const parts = {};
  for (const part of formatter.formatToParts(date)) {
    parts[part.type] = part.value;
  }

  const weekdayMap = { Sun: 'sun', Mon: 'mon', Tue: 'tue', Wed: 'wed', Thu: 'thu', Fri: 'fri', Sat: 'sat' };
  const dayKey = weekdayMap[parts.weekday] || 'mon';
  const hour = Number(parts.hour === '24' ? '0' : parts.hour);
  const minute = Number(parts.minute);
  const minutesOfDay = hour * 60 + minute;
  const formattedTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const formattedDate = `${parts.day}/${parts.month}/${parts.year}`;

  return {
    timezone: validTz,
    dayKey,
    hour,
    minute,
    minutesOfDay,
    formattedTime,
    formattedDate
  };
}

/**
 * Avalia se a IA deve responder no horario local configurado.
 * Suporta janelas no mesmo dia (ex: 00:00 -> 23:59) e janelas que atravessam a meia-noite (ex: 18:00 -> 07:50).
 */
export function evaluateInstagramSchedule(config = {}, date = new Date()) {
  const local = getLocalTimeParts(config.timezone || 'America/Rio_Branco', date);

  if (!config.enabled) {
    return {
      isAiActive: false,
      reason: 'Atendente virtual desativada nas configurações',
      ...local
    };
  }

  const schedule = normalizeWeeklySchedule(config.weeklySchedule);
  const todayRule = schedule[local.dayKey];
  const dayIdx = DAY_ORDER.indexOf(local.dayKey);
  const prevDayKey = DAY_ORDER[(dayIdx + 6) % 7];
  const prevRule = schedule[prevDayKey];

  let activeWindow = null;

  // 1. Verifica regra de hoje
  if (todayRule?.enabled) {
    const startMin = parseTimeToMinutes(todayRule.start);
    const endMin = parseTimeToMinutes(todayRule.end);
    if (startMin !== null && endMin !== null) {
      if (startMin < endMin) {
        if (local.minutesOfDay >= startMin && local.minutesOfDay <= endMin) {
          activeWindow = `${DAY_LABELS[local.dayKey]} (${todayRule.start}–${todayRule.end})`;
        }
      } else if (startMin > endMin) {
        // Janela noturna que comeca hoje e termina amanha
        if (local.minutesOfDay >= startMin) {
          activeWindow = `${DAY_LABELS[local.dayKey]} (${todayRule.start}–${todayRule.end})`;
        }
      } else if (startMin === endMin) {
        // Mesmo horario = 24h ativo naquele dia
        activeWindow = `${DAY_LABELS[local.dayKey]} (24h)`;
      }
    }
  }

  // 2. Verifica continuacao da janela noturna iniciada ontem (start > end)
  if (!activeWindow && prevRule?.enabled) {
    const prevStartMin = parseTimeToMinutes(prevRule.start);
    const prevEndMin = parseTimeToMinutes(prevRule.end);
    if (prevStartMin !== null && prevEndMin !== null && prevStartMin > prevEndMin) {
      if (local.minutesOfDay < prevEndMin) {
        activeWindow = `${DAY_LABELS[prevDayKey]} (${prevRule.start}–${prevRule.end})`;
      }
    }
  }

  if (activeWindow) {
    return {
      isAiActive: true,
      reason: `Turno da IA ativo: ${activeWindow}`,
      ...local
    };
  }

  return {
    isAiActive: false,
    reason: 'Horário de expediente humano (IA em silêncio)',
    ...local
  };
}
