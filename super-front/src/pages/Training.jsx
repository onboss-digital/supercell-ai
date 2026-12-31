import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_URL } from '../api/config';

const QUICK_SCENARIOS = [
  'Oi, boa noite! Vocês têm iPhone 13?',
  'Parcela no boleto? Qual o valor da entrada?',
  'Aceita meu celular usado na troca?',
  'Qual o endereço da loja?',
  'Quero reservar um aparelho para amanhã'
];

function Training() {
  const navigate = useNavigate();
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);

  // Gravação de áudio (Whisper)
  const [isRecording, setIsRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const chatEndRef = useRef(null);

  // Status da IA no Instagram real
  const [botEnabled, setBotEnabled] = useState(null);

  // Regras aprendidas (treinamento)
  const [rules, setRules] = useState([]);
  const [loadingRules, setLoadingRules] = useState(true);
  const [newTrigger, setNewTrigger] = useState('');
  const [newCorrection, setNewCorrection] = useState('');
  const [savingRule, setSavingRule] = useState(false);

  // Correção inline em uma resposta da IA
  const [editingMsgIndex, setEditingMsgIndex] = useState(null);
  const [inlineCorrection, setInlineCorrection] = useState('');

  const fetchStatus = async () => {
    try {
      const res = await fetch(`${API_URL}/api/instagram-bot/config`);
      if (res.ok) {
        const data = await res.json();
        setBotEnabled(Boolean(data.enabled));
      }
    } catch (e) {
      console.error('Erro ao verificar status:', e);
    }
  };

  const fetchRules = async () => {
    setLoadingRules(true);
    try {
      const res = await fetch(`${API_URL}/api/instagram-bot/training-rules`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setRules(data);
      }
    } catch (e) {
      console.error('Erro ao carregar regras:', e);
    }
    setLoadingRules(false);
  };

  useEffect(() => {
    fetchStatus();
    fetchRules();
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending, transcribing]);

  const sendMessageToAi = async (text, fromAudio = false) => {
    const clean = String(text || '').trim();
    if (!clean || sending) return;

    const userMsg = { sender: 'lead', content: clean, fromAudio };
    const prevHistory = messages.filter((m) => m.sender === 'lead' || m.sender === 'agent');
    setMessages((prev) => [...prev, userMsg]);
    setInputText('');
    setSending(true);

    try {
      const res = await fetch(`${API_URL}/api/instagram-bot/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: clean,
          history: prevHistory,
          senderName: 'Cliente (Treinamento)',
          ignoreSchedule: true
        })
      });
      const data = await res.json();
      if (res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            sender: 'agent',
            content: data.replyText || '(Sem resposta)',
            toolsUsed: data.toolsUsed || [],
            interestRegistered: data.interestRegistered || null,
            relatedUserPrompt: clean
          }
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          { sender: 'system', content: `Erro ao testar IA: ${data.error || 'Falha desconhecida'}` }
        ]);
      }
    } catch (e) {
      setMessages((prev) => [...prev, { sender: 'system', content: 'Erro de conexão com o servidor.' }]);
    }
    setSending(false);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendMessageToAi(inputText, false);
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      alert('Seu navegador não suporta gravação de áudio.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) return;

        setTranscribing(true);
        try {
          const formData = new FormData();
          formData.append('audio', blob, 'treino.webm');
          const res = await fetch(`${API_URL}/api/instagram-bot/transcribe`, {
            method: 'POST',
            body: formData
          });
          const data = await res.json();
          if (res.ok && data.text) {
            setTranscribing(false);
            await sendMessageToAi(data.text, true);
            return;
          }
          alert(data.error || 'Não foi possível transcrever o áudio.');
        } catch (err) {
          alert('Erro ao enviar áudio para transcrição.');
        }
        setTranscribing(false);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch (err) {
      alert('Permita o acesso ao microfone no navegador para gravar áudio.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  const saveRule = async (trigger, correction) => {
    if (!trigger?.trim() || !correction?.trim()) return false;
    setSavingRule(true);
    try {
      const res = await fetch(`${API_URL}/api/instagram-bot/training-rules`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trigger: trigger.trim(), correction: correction.trim() })
      });
      if (res.ok) {
        await fetchRules();
        setSavingRule(false);
        return true;
      }
    } catch (e) {
      console.error('Erro ao salvar regra:', e);
    }
    setSavingRule(false);
    return false;
  };

  const handleSaveInlineCorrection = async (msg) => {
    const ok = await saveRule(msg.relatedUserPrompt || 'Situação geral', inlineCorrection);
    if (ok) {
      setEditingMsgIndex(null);
      setInlineCorrection('');
      setMessages((prev) => [
        ...prev,
        { sender: 'system', content: 'Correção salva! A IA já vai seguir essa orientação nas próximas respostas.' }
      ]);
    }
  };

  const handleAddRuleForm = async (e) => {
    e.preventDefault();
    const ok = await saveRule(newTrigger, newCorrection);
    if (ok) {
      setNewTrigger('');
      setNewCorrection('');
    }
  };

  const handleToggleRule = async (rule) => {
    try {
      await fetch(`${API_URL}/api/instagram-bot/training-rules/${rule.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !rule.active })
      });
      fetchRules();
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteRule = async (id) => {
    try {
      await fetch(`${API_URL}/api/instagram-bot/training-rules/${id}`, { method: 'DELETE' });
      fetchRules();
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <main className="main-content" style={{ paddingBottom: '2rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.5rem', fontWeight: '900', letterSpacing: '0.03em' }}>
            Treinamento da IA (Ambiente Seguro)
          </h1>
          <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.85rem', color: 'var(--color-on-surface-variant)' }}>
            Simule conversas por texto ou áudio usando o estoque real do Mercado Phone. Nada é enviado para clientes no Instagram.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/settings/atendente-ig')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.6rem 1rem',
            borderRadius: '999px',
            border: `1px solid ${botEnabled ? '#10B981' : '#F59E0B'}`,
            background: botEnabled ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)',
            color: botEnabled ? '#10B981' : '#F59E0B',
            fontWeight: '800',
            fontSize: '0.78rem',
            cursor: 'pointer'
          }}
        >
          <span className="material-icons-outlined" style={{ fontSize: '1rem' }}>
            {botEnabled ? 'check_circle' : 'pause_circle'}
          </span>
          {botEnabled === null
            ? 'Verificando status...'
            : botEnabled
              ? 'Instagram Real: LIGADO (clique p/ ajustar)'
              : 'Instagram Real: DESLIGADO (só treinamento)'}
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.45fr) minmax(300px, 0.85fr)', gap: '1.25rem', alignItems: 'start' }}>
        {/* CHAT DE TREINAMENTO */}
        <section
          style={{
            background: 'var(--color-surface-container-lowest)',
            border: '1px solid var(--color-surface-container-low)',
            borderRadius: '1.25rem',
            display: 'flex',
            flexDirection: 'column',
            height: 'calc(100vh - 220px)',
            minHeight: '540px',
            overflow: 'hidden'
          }}
        >
          {/* Cenários rápidos */}
          <div style={{ padding: '0.85rem 1rem', borderBottom: '1px solid var(--color-surface-container-low)', display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: '0.7rem', fontWeight: '800', color: 'var(--color-on-surface-variant)', marginRight: '0.25rem' }}>TESTES RÁPIDOS:</span>
            {QUICK_SCENARIOS.map((s) => (
              <button
                key={s}
                type="button"
                disabled={sending || transcribing}
                onClick={() => sendMessageToAi(s, false)}
                style={{
                  padding: '0.32rem 0.65rem',
                  borderRadius: '999px',
                  border: '1px solid var(--color-outline-variant)',
                  background: 'var(--color-surface)',
                  color: 'var(--color-on-surface)',
                  fontSize: '0.72rem',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                {s}
              </button>
            ))}
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => { setMessages([]); setEditingMsgIndex(null); }}
                style={{ marginLeft: 'auto', padding: '0.32rem 0.65rem', borderRadius: '0.5rem', border: 'none', background: 'rgba(239,68,68,0.14)', color: '#EF4444', fontSize: '0.72rem', fontWeight: '800', cursor: 'pointer' }}
              >
                Limpar chat
              </button>
            )}
          </div>

          {/* Área de mensagens */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem', background: 'var(--color-surface)' }}>
            {messages.length === 0 && (
              <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--color-on-surface-variant)', maxWidth: '380px' }}>
                <span className="material-icons-outlined" style={{ fontSize: '3rem', opacity: 0.4, marginBottom: '0.5rem' }}>psychology</span>
                <div style={{ fontWeight: '800', fontSize: '0.95rem', marginBottom: '0.35rem' }}>Comece a treinar a Celine</div>
                <div style={{ fontSize: '0.82rem', lineHeight: 1.5 }}>
                  Clique em um dos testes rápidos acima, digite uma mensagem ou grave um áudio no microfone simulando um cliente.
                </div>
              </div>
            )}

            {messages.map((m, idx) => (
              <div
                key={idx}
                style={{
                  alignSelf: m.sender === 'lead' ? 'flex-end' : (m.sender === 'system' ? 'center' : 'flex-start'),
                  maxWidth: m.sender === 'system' ? '90%' : '80%',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.3rem'
                }}
              >
                <div
                  style={{
                    padding: '0.75rem 1rem',
                    borderRadius: '0.9rem',
                    background:
                      m.sender === 'lead'
                        ? 'var(--color-primary)'
                        : m.sender === 'system'
                          ? 'rgba(16,185,129,0.14)'
                          : 'var(--color-surface-container-high)',
                    color: m.sender === 'lead' ? 'black' : 'var(--color-on-surface)',
                    fontSize: '0.87rem',
                    whiteSpace: 'pre-wrap',
                    lineHeight: 1.5
                  }}
                >
                  {m.fromAudio && (
                    <div style={{ fontSize: '0.68rem', fontWeight: '900', opacity: 0.75, marginBottom: '0.2rem' }}>
                      Áudio transcrito
                    </div>
                  )}
                  <div>{m.content}</div>
                  {m.toolsUsed && m.toolsUsed.length > 0 && (
                    <div style={{ marginTop: '0.4rem', fontSize: '0.68rem', opacity: 0.7 }}>
                      Ferramentas: {m.toolsUsed.join(', ')}
                    </div>
                  )}
                  {m.interestRegistered && (
                    <div style={{ marginTop: '0.35rem', fontSize: '0.72rem', color: '#10B981', fontWeight: '800' }}>
                      Interesse simulado: {m.interestRegistered}
                    </div>
                  )}
                </div>

                {m.sender === 'agent' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    {editingMsgIndex === idx ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', padding: '0.65rem', borderRadius: '0.7rem', background: 'var(--color-surface-container-lowest)', border: '1px solid var(--color-primary)' }}>
                        <textarea
                          rows={2}
                          value={inlineCorrection}
                          onChange={(e) => setInlineCorrection(e.target.value)}
                          placeholder="Escreva como a Celine deveria responder nessa situação..."
                          style={{ width: '100%', boxSizing: 'border-box', padding: '0.55rem', borderRadius: '0.5rem', border: '1px solid var(--color-outline-variant)', background: 'var(--color-surface)', color: 'var(--color-on-surface)', fontSize: '0.82rem', outline: 'none' }}
                        />
                        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                          <button type="button" onClick={() => { setEditingMsgIndex(null); setInlineCorrection(''); }} style={{ padding: '0.35rem 0.7rem', borderRadius: '0.45rem', border: 'none', background: 'transparent', color: 'var(--color-on-surface-variant)', fontSize: '0.75rem', fontWeight: '700', cursor: 'pointer' }}>
                            Cancelar
                          </button>
                          <button type="button" disabled={savingRule || !inlineCorrection.trim()} onClick={() => handleSaveInlineCorrection(m)} style={{ padding: '0.35rem 0.85rem', borderRadius: '0.45rem', border: 'none', background: 'var(--color-primary)', color: 'black', fontSize: '0.75rem', fontWeight: '900', cursor: 'pointer' }}>
                            {savingRule ? 'Salvando...' : 'Salvar correção'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => { setEditingMsgIndex(idx); setInlineCorrection(''); }}
                        style={{ alignSelf: 'flex-start', padding: '0.2rem 0.55rem', borderRadius: '0.45rem', border: '1px solid var(--color-outline-variant)', background: 'transparent', color: 'var(--color-on-surface-variant)', fontSize: '0.7rem', fontWeight: '700', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                      >
                        <span className="material-icons-outlined" style={{ fontSize: '0.85rem' }}>edit</span>
                        Corrigir / ensinar
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}

            {(sending || transcribing) && (
              <div style={{ alignSelf: 'flex-start', fontSize: '0.8rem', color: 'var(--color-on-surface-variant)', fontStyle: 'italic' }}>
                {transcribing ? 'Transcrevendo seu áudio...' : 'Celine está consultando o estoque e respondendo...'}
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Barra de envio + microfone */}
          <form onSubmit={handleSubmit} style={{ padding: '0.9rem 1rem', borderTop: '1px solid var(--color-surface-container-low)', display: 'flex', gap: '0.65rem', alignItems: 'center' }}>
            <button
              type="button"
              onClick={isRecording ? stopRecording : startRecording}
              disabled={sending || transcribing}
              title={isRecording ? 'Parar e enviar áudio' : 'Gravar áudio simulando o cliente'}
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '50%',
                border: 'none',
                background: isRecording ? '#EF4444' : 'rgba(76,214,251,0.16)',
                color: isRecording ? 'white' : 'var(--color-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0
              }}
            >
              <span className="material-icons-outlined">{isRecording ? 'stop' : 'mic'}</span>
            </button>

            <input
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={isRecording ? 'Gravando áudio... clique no botão vermelho para enviar' : 'Digite como se fosse um cliente...'}
              disabled={isRecording}
              style={{
                flex: 1,
                padding: '0.8rem 1rem',
                borderRadius: '0.65rem',
                border: '1px solid var(--color-outline-variant)',
                background: 'var(--color-surface)',
                color: 'var(--color-on-surface)',
                outline: 'none',
                fontSize: '0.88rem'
              }}
            />

            <button
              type="submit"
              disabled={sending || transcribing || !inputText.trim() || isRecording}
              style={{
                padding: '0 1.25rem',
                height: '44px',
                borderRadius: '0.65rem',
                border: 'none',
                background: 'var(--color-primary)',
                color: 'black',
                fontWeight: '900',
                cursor: sending || !inputText.trim() ? 'not-allowed' : 'pointer',
                opacity: sending || !inputText.trim() ? 0.6 : 1
              }}
            >
              Enviar
            </button>
          </form>
        </section>

        {/* PAINEL DE APRENDIZADOS / REGRAS */}
        <section
          style={{
            background: 'var(--color-surface-container-lowest)',
            border: '1px solid var(--color-surface-container-low)',
            borderRadius: '1.25rem',
            padding: '1.25rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem',
            maxHeight: 'calc(100vh - 220px)',
            overflowY: 'auto'
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '900' }}>Aprendizados da Celine</h3>
            <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.78rem', color: 'var(--color-on-surface-variant)' }}>
              Tudo que você ensinar aqui entra automaticamente nas respostas de treino e no Instagram real quando ligar.
            </p>
          </div>

          <form onSubmit={handleAddRuleForm} style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', paddingBottom: '1rem', borderBottom: '1px solid var(--color-surface-container-low)' }}>
            <input
              value={newTrigger}
              onChange={(e) => setNewTrigger(e.target.value)}
              placeholder="Quando perguntarem sobre... (ex: garantia)"
              style={{ padding: '0.65rem 0.8rem', borderRadius: '0.55rem', border: '1px solid var(--color-outline-variant)', background: 'var(--color-surface)', color: 'var(--color-on-surface)', fontSize: '0.82rem', outline: 'none' }}
            />
            <textarea
              rows={2}
              value={newCorrection}
              onChange={(e) => setNewCorrection(e.target.value)}
              placeholder="Como a Celine deve responder..."
              style={{ padding: '0.65rem 0.8rem', borderRadius: '0.55rem', border: '1px solid var(--color-outline-variant)', background: 'var(--color-surface)', color: 'var(--color-on-surface)', fontSize: '0.82rem', outline: 'none', resize: 'vertical' }}
            />
            <button
              type="submit"
              disabled={savingRule || !newTrigger.trim() || !newCorrection.trim()}
              style={{ padding: '0.6rem 1rem', borderRadius: '0.55rem', border: 'none', background: 'var(--color-primary)', color: 'black', fontWeight: '900', fontSize: '0.78rem', cursor: 'pointer' }}
            >
              {savingRule ? 'Salvando...' : '+ Adicionar aprendizado'}
            </button>
          </form>

          {loadingRules ? (
            <div style={{ fontSize: '0.82rem', color: 'var(--color-on-surface-variant)' }}>Carregando aprendizados...</div>
          ) : rules.length === 0 ? (
            <div style={{ fontSize: '0.82rem', color: 'var(--color-on-surface-variant)' }}>
              Nenhuma regra adicionada ainda. Use o botão "Corrigir / ensinar" no chat ou adicione acima.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {rules.map((rule) => (
                <div key={rule.id} style={{ padding: '0.75rem', borderRadius: '0.75rem', background: 'var(--color-surface)', border: '1px solid var(--color-surface-container-low)', opacity: rule.active ? 1 : 0.55 }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: '800', color: 'var(--color-primary)' }}>
                    "{rule.trigger}"
                  </div>
                  <div style={{ fontSize: '0.8rem', marginTop: '0.25rem', lineHeight: 1.4 }}>
                    {rule.correction}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.5rem' }}>
                    <button type="button" onClick={() => handleToggleRule(rule)} style={{ background: 'transparent', border: 'none', color: rule.active ? '#10B981' : '#94a3b8', fontSize: '0.7rem', fontWeight: '800', cursor: 'pointer' }}>
                      {rule.active ? 'Ativa' : 'Pausada'}
                    </button>
                    <button type="button" onClick={() => handleDeleteRule(rule.id)} style={{ background: 'transparent', border: 'none', color: '#EF4444', fontSize: '0.7rem', fontWeight: '800', cursor: 'pointer' }}>
                      Remover
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default Training;
