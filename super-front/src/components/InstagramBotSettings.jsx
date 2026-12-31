import React, { useState, useEffect } from 'react';
import { API_URL } from '../api/config';

const DAYS = [
  { key: 'mon', label: 'Segunda-feira' },
  { key: 'tue', label: 'Terça-feira' },
  { key: 'wed', label: 'Quarta-feira' },
  { key: 'thu', label: 'Quinta-feira' },
  { key: 'fri', label: 'Sexta-feira' },
  { key: 'sat', label: 'Sábado' },
  { key: 'sun', label: 'Domingo' }
];

const TIMEZONES = [
  { value: 'America/Rio_Branco', label: 'Acre / Rio Branco (UTC-5)' },
  { value: 'America/Manaus', label: 'Amazonas / Manaus (UTC-4)' },
  { value: 'America/Cuiaba', label: 'Mato Grosso / Cuiabá (UTC-4)' },
  { value: 'America/Sao_Paulo', label: 'Brasília / São Paulo (UTC-3)' },
  { value: 'America/Fortaleza', label: 'Nordeste / Fortaleza (UTC-3)' },
  { value: 'America/Belem', label: 'Pará / Belém (UTC-3)' },
  { value: 'America/Noronha', label: 'Fernando de Noronha (UTC-2)' },
  { value: 'UTC', label: 'UTC (Global)' }
];

const DEFAULT_SCHEDULE = {
  mon: { enabled: true, start: '18:00', end: '07:50' },
  tue: { enabled: true, start: '18:00', end: '07:50' },
  wed: { enabled: true, start: '18:00', end: '07:50' },
  thu: { enabled: true, start: '18:00', end: '07:50' },
  fri: { enabled: true, start: '18:00', end: '07:50' },
  sat: { enabled: true, start: '18:00', end: '07:50' },
  sun: { enabled: true, start: '00:00', end: '23:59' }
};

function InstagramBotSettings({ showNotification }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [enabled, setEnabled] = useState(true);
  const [timezone, setTimezone] = useState('America/Rio_Branco');
  const [model, setModel] = useState('gpt-4o-mini');
  const [welcomeMessage, setWelcomeMessage] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [mercadoPhoneUnitId, setMercadoPhoneUnitId] = useState('2436');
  const [autoPauseOnHumanReply, setAutoPauseOnHumanReply] = useState(true);
  const [humanTakeoverMinutes, setHumanTakeoverMinutes] = useState(120);
  const [followUpEnabled, setFollowUpEnabled] = useState(true);
  const [followUpDelays, setFollowUpDelays] = useState([45, 240, 600, 1260]);
  const [weeklySchedule, setWeeklySchedule] = useState(DEFAULT_SCHEDULE);

  const [scheduleStatus, setScheduleStatus] = useState(null);
  const [integrations, setIntegrations] = useState({
    openAiConfigured: false,
    metaConfigured: false,
    metaInfo: null,
    mercadoPhoneConfigured: false
  });

  const [stores, setStores] = useState([]);
  const [inventoryQuery, setInventoryQuery] = useState('');
  const [inventoryItems, setInventoryItems] = useState([]);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [inventoryTotal, setInventoryTotal] = useState(null);

  const [simMessages, setSimMessages] = useState([]);
  const [simInput, setSimInput] = useState('');
  const [simLoading, setSimLoading] = useState(false);
  const [simIgnoreSchedule, setSimIgnoreSchedule] = useState(true);

  const [leads, setLeads] = useState([]);

  const fetchConfig = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/instagram-bot/config`);
      const data = await res.json();
      if (res.ok) {
        setEnabled(Boolean(data.enabled));
        setTimezone(data.timezone || 'America/Rio_Branco');
        setModel(data.model || 'gpt-4o-mini');
        setWelcomeMessage(data.welcomeMessage || '');
        setSystemPrompt(data.systemPrompt || '');
        setMercadoPhoneUnitId(data.mercadoPhoneUnitId || '2436');
        setAutoPauseOnHumanReply(data.autoPauseOnHumanReply !== false);
        setHumanTakeoverMinutes(data.humanTakeoverMinutes || 120);
        setFollowUpEnabled(data.followUpEnabled !== false);
        if (Array.isArray(data.followUpDelays) && data.followUpDelays.length === 4) {
          setFollowUpDelays(data.followUpDelays);
        }
        if (data.weeklySchedule) setWeeklySchedule(data.weeklySchedule);
        setScheduleStatus(data.scheduleStatus || null);
        if (data.integrations) setIntegrations(data.integrations);
      }
    } catch (err) {
      console.error('Erro ao carregar Atendente IG:', err);
    }
    setLoading(false);
  };

  const fetchStores = async () => {
    try {
      const res = await fetch(`${API_URL}/api/instagram-bot/stores`);
      const data = await res.json();
      if (res.ok && Array.isArray(data.stores)) {
        setStores(data.stores);
      }
    } catch (err) {
      console.error('Erro ao buscar lojas Mercado Phone:', err);
    }
  };

  const fetchLeads = async () => {
    try {
      const res = await fetch(`${API_URL}/api/instagram-bot/leads`);
      const data = await res.json();
      if (res.ok && Array.isArray(data)) {
        setLeads(data);
      }
    } catch (err) {
      console.error('Erro ao buscar leads Instagram:', err);
    }
  };

  const handleSearchInventory = async (overrideQuery) => {
    setInventoryLoading(true);
    try {
      const q = overrideQuery !== undefined ? overrideQuery : inventoryQuery;
      const params = new URLSearchParams({ q, unitId: mercadoPhoneUnitId || '' });
      const res = await fetch(`${API_URL}/api/instagram-bot/inventory/preview?${params.toString()}`);
      const data = await res.json();
      if (res.ok) {
        setInventoryItems(data.items || []);
        setInventoryTotal(data.totalInStock ?? null);
      } else {
        showNotification?.('error', 'Erro no Estoque', data.error || 'Falha ao consultar Mercado Phone.');
      }
    } catch (err) {
      showNotification?.('error', 'Erro de Conexão', 'Não foi possível consultar o estoque agora.');
    }
    setInventoryLoading(false);
  };

  useEffect(() => {
    fetchConfig();
    fetchStores();
    fetchLeads();
    handleSearchInventory('');
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch(`${API_URL}/api/instagram-bot/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled,
          timezone,
          model,
          welcomeMessage,
          systemPrompt,
          mercadoPhoneUnitId,
          autoPauseOnHumanReply,
          humanTakeoverMinutes: Number(humanTakeoverMinutes || 120),
          followUpEnabled,
          followUpDelays: followUpDelays.map(Number),
          weeklySchedule
        })
      });
      const data = await res.json();
      if (res.ok) {
        setScheduleStatus(data.scheduleStatus);
        showNotification?.('success', 'Atendente IG Salva', 'Horário local, loja Mercado Phone e regras foram salvos.');
      } else {
        showNotification?.('error', 'Erro ao Salvar', data.error || 'Falha ao salvar configuração.');
      }
    } catch (err) {
      showNotification?.('error', 'Erro de Conexão', 'Não foi possível falar com o backend.');
    }
    setSaving(false);
  };

  const updateDay = (dayKey, patch) => {
    setWeeklySchedule(prev => ({
      ...prev,
      [dayKey]: { ...prev[dayKey], ...patch }
    }));
  };

  const applyNightPreset = () => {
    setWeeklySchedule({
      mon: { enabled: true, start: '18:00', end: '07:50' },
      tue: { enabled: true, start: '18:00', end: '07:50' },
      wed: { enabled: true, start: '18:00', end: '07:50' },
      thu: { enabled: true, start: '18:00', end: '07:50' },
      fri: { enabled: true, start: '18:00', end: '07:50' },
      sat: { enabled: true, start: '18:00', end: '07:50' },
      sun: { enabled: true, start: '00:00', end: '23:59' }
    });
  };

  const copyMondayToWeekdays = () => {
    const mon = weeklySchedule.mon;
    setWeeklySchedule(prev => ({
      ...prev,
      tue: { ...mon },
      wed: { ...mon },
      thu: { ...mon },
      fri: { ...mon }
    }));
  };

  const apply24hPreset = () => {
    const allDay = { enabled: true, start: '00:00', end: '23:59' };
    setWeeklySchedule({
      mon: { ...allDay },
      tue: { ...allDay },
      wed: { ...allDay },
      thu: { ...allDay },
      fri: { ...allDay },
      sat: { ...allDay },
      sun: { ...allDay }
    });
  };

  const handleSimulate = async (e) => {
    e.preventDefault();
    if (!simInput.trim()) return;

    const userMsg = { sender: 'lead', content: simInput.trim() };
    const nextHistory = [...simMessages, userMsg];
    setSimMessages(nextHistory);
    setSimInput('');
    setSimLoading(true);

    try {
      const res = await fetch(`${API_URL}/api/instagram-bot/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userMsg.content,
          history: simMessages,
          ignoreSchedule: simIgnoreSchedule
        })
      });
      const data = await res.json();
      if (res.ok) {
        if (data.blockedBySchedule) {
          setSimMessages(prev => [...prev, { sender: 'system', content: data.message }]);
        } else {
          setSimMessages(prev => [
            ...prev,
            {
              sender: 'agent',
              content: data.replyText || '(Sem resposta)',
              toolsUsed: data.toolsUsed || [],
              interestRegistered: data.interestRegistered || null
            }
          ]);
        }
      } else {
        setSimMessages(prev => [...prev, { sender: 'system', content: `Erro: ${data.error}` }]);
      }
    } catch (err) {
      setSimMessages(prev => [...prev, { sender: 'system', content: 'Erro ao conectar no simulador.' }]);
    }
    setSimLoading(false);
  };

  const handleToggleLeadPause = async (lead) => {
    try {
      const res = await fetch(`${API_URL}/api/instagram-bot/leads/${lead.id}/ai-pause`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aiPaused: !lead.aiPaused })
      });
      if (res.ok) {
        fetchLeads();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const cardStyle = {
    background: 'var(--color-surface-container-lowest)',
    padding: '2rem',
    borderRadius: '1.5rem',
    border: '1px solid var(--color-surface-container-low)'
  };

  const inputStyle = {
    padding: '0.75rem 1rem',
    borderRadius: '0.5rem',
    border: '1px solid var(--color-outline-variant)',
    background: 'var(--color-surface)',
    color: 'var(--color-on-surface)',
    outline: 'none',
    fontWeight: '600'
  };

  if (loading) {
    return <div style={{ padding: '2rem', color: 'var(--color-on-surface-variant)' }}>Carregando configurações da Atendente IG...</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem', animation: 'fadeIn 0.3s ease' }}>
      {/* HEADER + STATUS AO VIVO */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', borderBottom: '1px solid var(--color-surface-container-low)', paddingBottom: '1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: 'linear-gradient(135deg, #EC4899, #8B5CF6)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white' }}>
            <span className="material-icons-outlined" style={{ fontSize: '1.7rem' }}>smart_toy</span>
          </div>
          <div>
            <h3 style={{ fontSize: '1.25rem', fontWeight: '900', margin: 0 }}>Atendente Virtual Instagram</h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--color-on-surface-variant)', margin: 0 }}>
              Atendimento próprio no Direct com horário local personalizável e estoque ao vivo do Mercado Phone.
            </p>
          </div>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer', background: enabled ? 'rgba(16, 185, 129, 0.12)' : 'rgba(100, 116, 139, 0.12)', padding: '0.6rem 1.1rem', borderRadius: '2rem', border: `1px solid ${enabled ? '#10B981' : '#64748b'}` }}>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            style={{ width: '18px', height: '18px', cursor: 'pointer' }}
          />
          <span style={{ fontWeight: '800', fontSize: '0.85rem', color: enabled ? '#10B981' : '#94a3b8' }}>
            {enabled ? 'Atendente Ligada' : 'Atendente Desligada'}
          </span>
        </label>
      </div>

      {/* BARRA DE STATUS DO TURNO E INTEGRAÇÕES */}
      <div style={{ ...cardStyle, padding: '1.25rem 1.5rem', display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ fontSize: '0.72rem', fontWeight: '900', color: 'var(--color-on-surface-variant)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            STATUS NO HORÁRIO LOCAL ({scheduleStatus?.timezone || timezone})
          </div>
          <div style={{ fontSize: '1rem', fontWeight: '800', marginTop: '0.25rem', color: scheduleStatus?.isAiActive ? '#10B981' : '#F59E0B' }}>
            {scheduleStatus ? `${scheduleStatus.formattedTime} (${scheduleStatus.formattedDate}) — ${scheduleStatus.reason}` : 'Salve para avaliar o horário'}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.72rem', fontWeight: '800', padding: '0.35rem 0.75rem', borderRadius: '999px', background: integrations.metaConfigured ? '#10B98120' : '#EF444420', color: integrations.metaConfigured ? '#10B981' : '#EF4444' }}>
            Meta IG: {integrations.metaInfo?.pageName ? `Conectado (${integrations.metaInfo.pageName})` : (integrations.metaConfigured ? 'Token OK' : 'Sem Token')}
          </span>
          <span style={{ fontSize: '0.72rem', fontWeight: '800', padding: '0.35rem 0.75rem', borderRadius: '999px', background: integrations.mercadoPhoneConfigured ? '#10B98120' : '#EF444420', color: integrations.mercadoPhoneConfigured ? '#10B981' : '#EF4444' }}>
            Mercado Phone: {integrations.mercadoPhoneConfigured ? 'API Conectada' : 'Sem Chave'}
          </span>
          <span style={{ fontSize: '0.72rem', fontWeight: '800', padding: '0.35rem 0.75rem', borderRadius: '999px', background: integrations.openAiConfigured ? '#10B98120' : '#F59E0B20', color: integrations.openAiConfigured ? '#10B981' : '#F59E0B' }}>
            OpenAI: {integrations.openAiConfigured ? 'Conectada' : 'Falta OPENAI_API_KEY no .env'}
          </span>
        </div>
      </div>

      {/* AGENDA PERSONALIZÁVEL POR HORÁRIO LOCAL */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
          <div>
            <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '900' }}>Horário Local Personalizado da IA</h4>
            <p style={{ margin: '0.35rem 0 0 0', fontSize: '0.82rem', color: 'var(--color-on-surface-variant)' }}>
              Defina exatamente em quais dias e horários a IA atende no Direct. Fora dessas janelas, apenas sua equipe humana responde.
              (Ex.: <b>18:00 até 07:50</b> atravessa a madrugada automaticamente.)
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" onClick={applyNightPreset} style={{ padding: '0.45rem 0.85rem', borderRadius: '0.5rem', border: '1px solid var(--color-outline-variant)', background: 'transparent', color: 'var(--color-on-surface)', fontSize: '0.75rem', fontWeight: '700', cursor: 'pointer' }}>
              Padrão Noturno (18:00–07:50)
            </button>
            <button type="button" onClick={copyMondayToWeekdays} style={{ padding: '0.45rem 0.85rem', borderRadius: '0.5rem', border: '1px solid var(--color-outline-variant)', background: 'transparent', color: 'var(--color-on-surface)', fontSize: '0.75rem', fontWeight: '700', cursor: 'pointer' }}>
              Copiar Seg para Seg–Sex
            </button>
            <button type="button" onClick={apply24hPreset} style={{ padding: '0.45rem 0.85rem', borderRadius: '0.5rem', border: '1px solid var(--color-outline-variant)', background: 'transparent', color: 'var(--color-on-surface)', fontSize: '0.75rem', fontWeight: '700', cursor: 'pointer' }}>
              24h Todos os Dias
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <label style={{ fontSize: '0.72rem', fontWeight: '800', color: 'var(--color-on-surface-variant)' }}>FUSO HORÁRIO LOCAL</label>
            <select value={timezone} onChange={(e) => setTimezone(e.target.value)} style={inputStyle}>
              {TIMEZONES.map(tz => (
                <option key={tz.value} value={tz.value}>{tz.label}</option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <label style={{ fontSize: '0.72rem', fontWeight: '800', color: 'var(--color-on-surface-variant)' }}>PAUSA AUTOMÁTICA QUANDO HUMANO RESPONDER (MIN)</label>
            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={autoPauseOnHumanReply}
                onChange={(e) => setAutoPauseOnHumanReply(e.target.checked)}
                style={{ width: '18px', height: '18px', cursor: 'pointer' }}
              />
              <input
                type="number"
                min="5"
                max="1440"
                disabled={!autoPauseOnHumanReply}
                value={humanTakeoverMinutes}
                onChange={(e) => setHumanTakeoverMinutes(e.target.value)}
                style={{ ...inputStyle, flex: 1, opacity: autoPauseOnHumanReply ? 1 : 0.5 }}
              />
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {DAYS.map(({ key, label }) => {
            const rule = weeklySchedule[key] || { enabled: false, start: '18:00', end: '07:50' };
            return (
              <div
                key={key}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '170px 1fr 1fr',
                  gap: '1rem',
                  alignItems: 'center',
                  padding: '0.75rem 1rem',
                  borderRadius: '0.75rem',
                  background: 'var(--color-surface)',
                  border: '1px solid var(--color-surface-container-low)',
                  opacity: rule.enabled ? 1 : 0.55
                }}
              >
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', cursor: 'pointer', fontWeight: '700', fontSize: '0.88rem' }}>
                  <input
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={(e) => updateDay(key, { enabled: e.target.checked })}
                    style={{ width: '17px', height: '17px', cursor: 'pointer' }}
                  />
                  <span>{label}</span>
                </label>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: '800', color: 'var(--color-on-surface-variant)' }}>INÍCIO</span>
                  <input
                    type="time"
                    disabled={!rule.enabled}
                    value={rule.start}
                    onChange={(e) => updateDay(key, { start: e.target.value })}
                    style={{ ...inputStyle, padding: '0.45rem 0.65rem', flex: 1 }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: '800', color: 'var(--color-on-surface-variant)' }}>FIM</span>
                  <input
                    type="time"
                    disabled={!rule.enabled}
                    value={rule.end}
                    onChange={(e) => updateDay(key, { end: e.target.value })}
                    style={{ ...inputStyle, padding: '0.45rem 0.65rem', flex: 1 }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* LOJA MERCADO PHONE + REGRAS DA VENDEDORA VIRTUAL */}
      <div style={cardStyle}>
        <h4 style={{ margin: '0 0 1.25rem 0', fontSize: '1.05rem', fontWeight: '900' }}>Estoque Mercado Phone & Personalidade</h4>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <label style={{ fontSize: '0.72rem', fontWeight: '800', color: 'var(--color-on-surface-variant)' }}>LOJA NO MERCADO PHONE (X-Unit-Id)</label>
            {stores.length > 0 ? (
              <select value={mercadoPhoneUnitId} onChange={(e) => setMercadoPhoneUnitId(e.target.value)} style={inputStyle}>
                {stores.map(store => (
                  <option key={store.system_unit_id} value={String(store.system_unit_id)}>
                    {store.name} — {store.city || 'Sem cidade'} (ID {store.system_unit_id})
                  </option>
                ))}
              </select>
            ) : (
              <input value={mercadoPhoneUnitId} onChange={(e) => setMercadoPhoneUnitId(e.target.value)} placeholder="2436" style={inputStyle} />
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <label style={{ fontSize: '0.72rem', fontWeight: '800', color: 'var(--color-on-surface-variant)' }}>MODELO DE IA</label>
            <select value={model} onChange={(e) => setModel(e.target.value)} style={inputStyle}>
              <option value="gpt-4o-mini">gpt-4o-mini (Rápido e econômico)</option>
              <option value="gpt-4o">gpt-4o (Mais preciso)</option>
              <option value="gpt-4.1-mini">gpt-4.1-mini</option>
            </select>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginBottom: '1.25rem' }}>
          <label style={{ fontSize: '0.72rem', fontWeight: '800', color: 'var(--color-on-surface-variant)' }}>MENSAGEM INICIAL FORA DO EXPEDIENTE</label>
          <textarea
            rows={2}
            value={welcomeMessage}
            onChange={(e) => setWelcomeMessage(e.target.value)}
            style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginBottom: '1.25rem' }}>
          <label style={{ fontSize: '0.72rem', fontWeight: '800', color: 'var(--color-on-surface-variant)' }}>REGRAS E TOM DE VOZ DA ATENDENTE</label>
          <textarea
            rows={7}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }}
          />
        </div>

        <div style={{ padding: '0.9rem 1rem', borderRadius: '0.75rem', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.25)', fontSize: '0.8rem', color: '#10B981', fontWeight: '700', marginBottom: '1.5rem' }}>
          Proteção ativa no servidor: IMEI, IMEI2, número de série, fornecedor e preço de custo são removidos no backend antes de qualquer dado ir para a IA.
        </div>

        {/* FUNIL DE FOLLOW-UP AUTOMÁTICO (4 TOQUES EM 24H) */}
        <div style={{ padding: '1.25rem', borderRadius: '1rem', background: 'var(--color-surface)', border: '1px solid var(--color-surface-container-low)', marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
            <div>
              <div style={{ fontWeight: '900', fontSize: '0.95rem' }}>Funil de Follow-up Automático (4 Toques em 24h)</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--color-on-surface-variant)', marginTop: '0.2rem' }}>
                Retoma clientes que pararam de responder dentro da janela de 24h da Meta e dentro do turno da IA.
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontWeight: '800', fontSize: '0.82rem' }}>
              <input
                type="checkbox"
                checked={followUpEnabled}
                onChange={(e) => setFollowUpEnabled(e.target.checked)}
                style={{ width: '17px', height: '17px', cursor: 'pointer' }}
              />
              <span>{followUpEnabled ? 'Follow-up Ativo' : 'Follow-up Desligado'}</span>
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.75rem', opacity: followUpEnabled ? 1 : 0.5 }}>
            {[
              { idx: 0, label: 'TOQUE 1 (DESTRAVE - MIN)' },
              { idx: 1, label: 'TOQUE 2 (OBJEÇÃO - MIN)' },
              { idx: 2, label: 'TOQUE 3 (ESCASSEZ - MIN)' },
              { idx: 3, label: 'TOQUE 4 (BREAK-UP - MIN)' }
            ].map((step) => (
              <div key={step.idx} style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                <label style={{ fontSize: '0.68rem', fontWeight: '800', color: 'var(--color-on-surface-variant)' }}>{step.label}</label>
                <input
                  type="number"
                  min="5"
                  max="1380"
                  disabled={!followUpEnabled}
                  value={followUpDelays[step.idx]}
                  onChange={(e) => {
                    const next = [...followUpDelays];
                    next[step.idx] = e.target.value;
                    setFollowUpDelays(next);
                  }}
                  style={{ ...inputStyle, padding: '0.55rem 0.75rem' }}
                />
              </div>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          style={{
            padding: '0.95rem 1.8rem',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--color-primary)',
            color: 'black',
            border: 'none',
            fontWeight: '900',
            cursor: saving ? 'not-allowed' : 'pointer',
            fontFamily: 'var(--font-mono)',
            textTransform: 'uppercase',
            opacity: saving ? 0.7 : 1
          }}
        >
          {saving ? 'Salvando...' : 'Salvar Configuração da Atendente IG'}
        </button>
      </div>

      {/* TESTADOR DE ESTOQUE AO VIVO */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
          <div>
            <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '900' }}>Estoque em Tempo Real (Visão da IA)</h4>
            <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.8rem', color: 'var(--color-on-surface-variant)' }}>
              {inventoryTotal !== null ? `${inventoryTotal} unidade(s) disponíveis no Mercado Phone agora.` : 'Consulte os itens disponíveis diretamente da API.'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              value={inventoryQuery}
              onChange={(e) => setInventoryQuery(e.target.value)}
              placeholder="Buscar ex: redmi, 128gb, preto..."
              style={{ ...inputStyle, minWidth: '230px' }}
            />
            <button
              type="button"
              onClick={() => handleSearchInventory()}
              disabled={inventoryLoading}
              style={{ padding: '0.7rem 1.1rem', borderRadius: '0.5rem', background: 'var(--color-primary)', color: 'black', border: 'none', fontWeight: '900', cursor: 'pointer' }}
            >
              {inventoryLoading ? '...' : 'Buscar'}
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '0.85rem', maxHeight: '300px', overflowY: 'auto' }}>
          {inventoryItems.map(item => (
            <div key={item.id} style={{ padding: '0.9rem', borderRadius: '0.75rem', background: 'var(--color-surface)', border: '1px solid var(--color-surface-container-low)' }}>
              <div style={{ fontWeight: '800', fontSize: '0.9rem' }}>{item.modelo}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--color-on-surface-variant)', marginTop: '0.2rem' }}>
                {[item.armazenamento, item.cor, item.estado].filter(Boolean).join(' • ')}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.6rem', fontSize: '0.82rem', fontWeight: '800' }}>
                <span style={{ color: '#10B981' }}>
                  {item.valorVenda ? `R$ ${Number(item.valorVenda).toLocaleString('pt-BR')}` : 'Sob consulta'}
                </span>
                <span style={{ color: 'var(--color-on-surface-variant)' }}>Qtd: {item.quantidade}</span>
              </div>
            </div>
          ))}
          {!inventoryLoading && inventoryItems.length === 0 && (
            <div style={{ fontSize: '0.85rem', color: 'var(--color-on-surface-variant)' }}>Nenhum aparelho encontrado para essa busca.</div>
          )}
        </div>
      </div>

      {/* SIMULADOR DE CONVERSA */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
          <div>
            <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '900' }}>Simulador da Vendedora Virtual</h4>
            <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.8rem', color: 'var(--color-on-surface-variant)' }}>
              Teste como a IA responde consultando o estoque real do Mercado Phone antes de ligar no Instagram.
            </p>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.78rem', fontWeight: '700', cursor: 'pointer' }}>
            <input type="checkbox" checked={simIgnoreSchedule} onChange={(e) => setSimIgnoreSchedule(e.target.checked)} />
            Ignorar trava de horário neste teste
          </label>
        </div>

        <div style={{ background: 'var(--color-surface)', borderRadius: '0.9rem', border: '1px solid var(--color-surface-container-low)', padding: '1rem', minHeight: '160px', maxHeight: '300px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1rem' }}>
          {simMessages.length === 0 && (
            <div style={{ color: 'var(--color-on-surface-variant)', fontSize: '0.82rem' }}>
              Ex: "Olá, quais celulares vocês têm em estoque hoje?" ou "Tem Realme C65?"
            </div>
          )}
          {simMessages.map((m, idx) => (
            <div key={idx} style={{ alignSelf: m.sender === 'lead' ? 'flex-end' : 'flex-start', maxWidth: '80%', padding: '0.75rem 1rem', borderRadius: '0.9rem', background: m.sender === 'lead' ? 'var(--color-primary)' : (m.sender === 'system' ? 'rgba(245,158,11,0.15)' : 'var(--color-surface-container-high)'), color: m.sender === 'lead' ? 'black' : 'var(--color-on-surface)', fontSize: '0.85rem', whiteSpace: 'pre-wrap' }}>
              <div>{m.content}</div>
              {m.toolsUsed && m.toolsUsed.length > 0 && (
                <div style={{ marginTop: '0.4rem', fontSize: '0.68rem', opacity: 0.75 }}>
                  Ferramentas usadas: {m.toolsUsed.join(', ')}
                </div>
              )}
              {m.interestRegistered && (
                <div style={{ marginTop: '0.35rem', fontSize: '0.72rem', color: '#10B981', fontWeight: '800' }}>
                  Interesse registrado: {m.interestRegistered}
                </div>
              )}
            </div>
          ))}
        </div>

        <form onSubmit={handleSimulate} style={{ display: 'flex', gap: '0.75rem' }}>
          <input
            value={simInput}
            onChange={(e) => setSimInput(e.target.value)}
            placeholder="Digite como se fosse um cliente no Direct..."
            style={{ ...inputStyle, flex: 1 }}
          />
          <button
            type="submit"
            disabled={simLoading}
            style={{ padding: '0.75rem 1.4rem', borderRadius: '0.5rem', background: 'var(--color-primary)', color: 'black', border: 'none', fontWeight: '900', cursor: 'pointer' }}
          >
            {simLoading ? 'Pensando...' : 'Testar'}
          </button>
          {simMessages.length > 0 && (
            <button
              type="button"
              onClick={() => setSimMessages([])}
              style={{ padding: '0.75rem 1rem', borderRadius: '0.5rem', background: 'transparent', border: '1px solid var(--color-outline-variant)', color: 'var(--color-on-surface)', fontWeight: '700', cursor: 'pointer' }}
            >
              Limpar
            </button>
          )}
        </form>
      </div>

      {/* LEADS CAPTADOS NO INSTAGRAM */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '900' }}>Atendimentos do Instagram (Handoff Manhã)</h4>
          <button type="button" onClick={fetchLeads} style={{ background: 'transparent', border: '1px solid var(--color-outline-variant)', color: 'var(--color-on-surface)', padding: '0.4rem 0.8rem', borderRadius: '0.5rem', fontSize: '0.75rem', fontWeight: '700', cursor: 'pointer' }}>
            Atualizar
          </button>
        </div>

        {leads.length === 0 ? (
          <div style={{ fontSize: '0.85rem', color: 'var(--color-on-surface-variant)' }}>
            Nenhum atendimento do Instagram registrado ainda. Quando o webhook receber mensagens, eles aparecerão aqui.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {leads.map(lead => (
              <div key={lead.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', padding: '0.9rem 1rem', borderRadius: '0.75rem', background: 'var(--color-surface)', border: '1px solid var(--color-surface-container-low)' }}>
                <div>
                  <div style={{ fontWeight: '800', fontSize: '0.9rem' }}>
                    {lead.name || lead.phone} <span style={{ fontSize: '0.72rem', padding: '0.15rem 0.5rem', borderRadius: '999px', background: 'rgba(59,130,246,0.15)', color: '#60A5FA', marginLeft: '0.4rem' }}>{lead.status}</span>
                  </div>
                  {lead.interestedProduct && (
                    <div style={{ fontSize: '0.78rem', color: '#10B981', fontWeight: '700', marginTop: '0.2rem' }}>
                      Interesse: {lead.interestedProduct}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleLeadPause(lead)}
                  style={{
                    padding: '0.45rem 0.85rem',
                    borderRadius: '0.5rem',
                    border: '1px solid var(--color-outline-variant)',
                    background: lead.aiPaused ? '#EF444420' : '#10B98120',
                    color: lead.aiPaused ? '#EF4444' : '#10B981',
                    fontWeight: '800',
                    fontSize: '0.75rem',
                    cursor: 'pointer'
                  }}
                >
                  {lead.aiPaused ? 'IA Pausada (Retomar)' : 'IA Ativa (Pausar)'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default InstagramBotSettings;
