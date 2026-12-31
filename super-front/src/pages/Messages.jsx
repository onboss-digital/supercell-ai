import React, { useState, useEffect, useRef } from 'react';
import { API_URL } from '../api/config';

const STATUS_OPTIONS = ['Novo', 'Em Atendimento', 'Qualificado', 'Remarketing', 'Venda Concluída', 'Perdido'];

function formatDateTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  if (isToday) {
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
  return (
    d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) +
    ' ' +
    d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  );
}

function Messages() {
  const [leads, setLeads] = useState([]);
  const [loadingLeads, setLoadingLeads] = useState(true);
  const [selectedLeadId, setSelectedLeadId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [filterTab, setFilterTab] = useState('todos'); // todos | interessados | nao_lidas | pausadas

  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);

  const messagesEndRef = useRef(null);

  const fetchLeads = async (silent = false) => {
    if (!silent) setLoadingLeads(true);
    try {
      const res = await fetch(`${API_URL}/api/leads`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setLeads(data);
          setSelectedLeadId((prev) => {
            if (prev && data.some((l) => l.id === prev)) return prev;
            return data.length > 0 ? data[0].id : null;
          });
        }
      }
    } catch (err) {
      console.error('Erro ao carregar conversas:', err);
    }
    if (!silent) setLoadingLeads(false);
  };

  const fetchMessages = async (leadId, silent = false) => {
    if (!leadId) return;
    if (!silent) setLoadingMessages(true);
    try {
      const res = await fetch(`${API_URL}/api/leads/${leadId}/messages`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setMessages(data);
        }
      }
    } catch (err) {
      console.error('Erro ao carregar mensagens:', err);
    }
    if (!silent) setLoadingMessages(false);
  };

  const markAsRead = async (leadId) => {
    try {
      await fetch(`${API_URL}/api/leads/${leadId}/read`, { method: 'PATCH' });
      setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, hasUnread: false, unreadCount: 0 } : l)));
    } catch (err) {
      console.error('Erro ao marcar como lida:', err);
    }
  };

  useEffect(() => {
    fetchLeads();
    const timer = setInterval(() => {
      fetchLeads(true);
    }, 8000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!selectedLeadId) {
      setMessages([]);
      return;
    }
    fetchMessages(selectedLeadId);
    const current = leads.find((l) => l.id === selectedLeadId);
    if (current?.hasUnread || current?.unreadCount > 0) {
      markAsRead(selectedLeadId);
    }

    const msgTimer = setInterval(() => {
      fetchMessages(selectedLeadId, true);
    }, 5000);
    return () => clearInterval(msgTimer);
  }, [selectedLeadId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const selectedLead = leads.find((l) => l.id === selectedLeadId) || null;

  const handleSendReply = async (e) => {
    e.preventDefault();
    if (!selectedLead || !replyText.trim() || sending) return;

    setSending(true);
    setSendError(null);
    try {
      const res = await fetch(`${API_URL}/api/leads/${selectedLead.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: replyText.trim() })
      });
      const data = await res.json();
      if (res.ok) {
        setReplyText('');
        await fetchMessages(selectedLead.id, true);
        await fetchLeads(true);
      } else {
        setSendError(data.details || data.error || 'Falha ao enviar mensagem pelo Instagram.');
      }
    } catch (err) {
      setSendError('Erro de conexão ao enviar mensagem.');
    }
    setSending(false);
  };

  const handleToggleAiPause = async (lead) => {
    try {
      const res = await fetch(`${API_URL}/api/instagram-bot/leads/${lead.id}/ai-pause`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aiPaused: !lead.aiPaused })
      });
      if (res.ok) {
        fetchLeads(true);
      }
    } catch (err) {
      console.error('Erro ao pausar/retomar IA:', err);
    }
  };

  const handleChangeStatus = async (leadId, status) => {
    try {
      const res = await fetch(`${API_URL}/api/leads/${leadId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });
      if (res.ok) {
        fetchLeads(true);
      }
    } catch (err) {
      console.error('Erro ao atualizar status:', err);
    }
  };

  const filteredLeads = leads.filter((lead) => {
    const q = searchTerm.toLowerCase().trim();
    if (q) {
      const haystack = `${lead.name || ''} ${lead.instagramHandle || ''} ${lead.phone || ''} ${lead.interestedProduct || ''} ${lead.lastMessage || ''}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    if (filterTab === 'interessados') {
      return Boolean(lead.interestedProduct) || lead.status === 'Qualificado';
    }
    if (filterTab === 'nao_lidas') {
      return Boolean(lead.hasUnread) || Number(lead.unreadCount || 0) > 0;
    }
    if (filterTab === 'pausadas') {
      return Boolean(lead.aiPaused) || (lead.aiPausedUntil && new Date(lead.aiPausedUntil) > new Date());
    }
    return true;
  });

  const isTempPaused = (lead) =>
    !lead.aiPaused && lead.aiPausedUntil && new Date(lead.aiPausedUntil) > new Date();

  const renderMessageContent = (msg) => {
    if (msg.content?.startsWith('MEDIA:')) {
      const parts = msg.content.split(':');
      const mediaType = parts[1] || 'MÍDIA';
      const url = parts.slice(2).join(':');
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <span style={{ fontSize: '0.72rem', fontWeight: '800', opacity: 0.8 }}>[{mediaType}]</span>
          {url && (
            <a href={url} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'underline', fontSize: '0.82rem' }}>
              Abrir anexo do Instagram
            </a>
          )}
        </div>
      );
    }
    return <span style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{msg.content}</span>;
  };

  return (
    <main className="main-content" style={{ paddingBottom: '2rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.5rem', fontWeight: '900', letterSpacing: '0.03em' }}>Mensagens — Instagram Direct</h1>
          <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.85rem', color: 'var(--color-on-surface-variant)' }}>
            Acompanhe as conversas recebidas pelo webhook, as respostas automáticas da IA e assuma o atendimento quando quiser.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            fetchLeads();
            if (selectedLeadId) fetchMessages(selectedLeadId);
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.65rem 1.1rem',
            borderRadius: '0.6rem',
            border: '1px solid var(--color-outline-variant)',
            background: 'var(--color-surface-container-low)',
            color: 'var(--color-on-surface)',
            fontWeight: '800',
            fontSize: '0.8rem',
            cursor: 'pointer'
          }}
        >
          <span className="material-icons-outlined" style={{ fontSize: '1.1rem' }}>refresh</span>
          Atualizar
        </button>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(290px, 360px) 1fr',
          gap: '1.25rem',
          height: 'calc(100vh - 220px)',
          minHeight: '540px'
        }}
      >
        {/* COLUNA ESQUERDA: LISTA DE CONVERSAS */}
        <section
          style={{
            background: 'var(--color-surface-container-lowest)',
            border: '1px solid var(--color-surface-container-low)',
            borderRadius: '1.25rem',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        >
          <div style={{ padding: '1rem', borderBottom: '1px solid var(--color-surface-container-low)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar cliente, aparelho ou mensagem..."
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '0.7rem 0.9rem',
                borderRadius: '0.6rem',
                border: '1px solid var(--color-outline-variant)',
                background: 'var(--color-surface)',
                color: 'var(--color-on-surface)',
                outline: 'none',
                fontSize: '0.85rem'
              }}
            />

            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
              {[
                { key: 'todos', label: `Todos (${leads.length})` },
                { key: 'interessados', label: 'Com Interesse' },
                { key: 'nao_lidas', label: 'Não Lidas' },
                { key: 'pausadas', label: 'IA Pausada' }
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilterTab(tab.key)}
                  style={{
                    padding: '0.35rem 0.65rem',
                    borderRadius: '999px',
                    border: 'none',
                    background: filterTab === tab.key ? 'var(--color-primary)' : 'var(--color-surface-container-low)',
                    color: filterTab === tab.key ? 'black' : 'var(--color-on-surface-variant)',
                    fontSize: '0.72rem',
                    fontWeight: '800',
                    cursor: 'pointer'
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: '0.5rem', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {loadingLeads ? (
              <div style={{ padding: '2rem 1rem', textAlign: 'center', fontSize: '0.85rem', color: 'var(--color-on-surface-variant)' }}>
                Carregando conversas...
              </div>
            ) : filteredLeads.length === 0 ? (
              <div style={{ padding: '2rem 1rem', textAlign: 'center', fontSize: '0.85rem', color: 'var(--color-on-surface-variant)', lineHeight: 1.5 }}>
                Nenhuma conversa encontrada ainda. Assim que um cliente enviar mensagem no Instagram, ela aparecerá aqui.
              </div>
            ) : (
              filteredLeads.map((lead) => {
                const isSelected = lead.id === selectedLeadId;
                return (
                  <button
                    key={lead.id}
                    type="button"
                    onClick={() => setSelectedLeadId(lead.id)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '0.85rem',
                      borderRadius: '0.85rem',
                      border: isSelected ? '1px solid var(--color-primary)' : '1px solid transparent',
                      background: isSelected ? 'rgba(76, 214, 251, 0.08)' : 'transparent',
                      color: 'var(--color-on-surface)',
                      cursor: 'pointer',
                      display: 'flex',
                      gap: '0.75rem',
                      alignItems: 'flex-start'
                    }}
                  >
                    <img
                      src={lead.profilePic || `https://ui-avatars.com/api/?name=${encodeURIComponent(lead.name || 'IG')}&background=1b2023&color=4cd6fb`}
                      alt={lead.name || 'Cliente'}
                      style={{ width: '42px', height: '42px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                        <span style={{ fontWeight: '800', fontSize: '0.88rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {lead.name || lead.phone}
                        </span>
                        <span style={{ fontSize: '0.68rem', color: 'var(--color-on-surface-variant)', flexShrink: 0 }}>
                          {formatDateTime(lead.lastInteractionAt || lead.createdAt)}
                        </span>
                      </div>

                      <div style={{ fontSize: '0.78rem', color: 'var(--color-on-surface-variant)', marginTop: '0.2rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {lead.lastMessage || 'Sem mensagens registradas'}
                      </div>

                      <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.45rem' }}>
                        <span style={{ fontSize: '0.65rem', fontWeight: '800', padding: '0.15rem 0.45rem', borderRadius: '999px', background: 'rgba(59, 130, 246, 0.16)', color: '#60A5FA' }}>
                          {lead.status}
                        </span>
                        {lead.interestedProduct && (
                          <span style={{ fontSize: '0.65rem', fontWeight: '800', padding: '0.15rem 0.45rem', borderRadius: '999px', background: 'rgba(16, 185, 129, 0.16)', color: '#10B981' }}>
                            Interessado
                          </span>
                        )}
                        {(lead.aiPaused || isTempPaused(lead)) && (
                          <span style={{ fontSize: '0.65rem', fontWeight: '800', padding: '0.15rem 0.45rem', borderRadius: '999px', background: 'rgba(245, 158, 11, 0.16)', color: '#F59E0B' }}>
                            IA Pausada
                          </span>
                        )}
                        {lead.unreadCount > 0 && (
                          <span style={{ marginLeft: 'auto', fontSize: '0.68rem', fontWeight: '900', minWidth: '18px', height: '18px', padding: '0 5px', borderRadius: '999px', background: 'var(--color-primary)', color: 'black', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                            {lead.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* COLUNA DIREITA: CHAT DA CONVERSA */}
        <section
          style={{
            background: 'var(--color-surface-container-lowest)',
            border: '1px solid var(--color-surface-container-low)',
            borderRadius: '1.25rem',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        >
          {!selectedLead ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '2rem', color: 'var(--color-on-surface-variant)', textAlign: 'center' }}>
              <span className="material-icons-outlined" style={{ fontSize: '3.2rem', opacity: 0.35, marginBottom: '0.75rem' }}>forum</span>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800' }}>Nenhuma conversa selecionada</h3>
              <p style={{ margin: '0.4rem 0 0 0', fontSize: '0.85rem', maxWidth: '380px' }}>
                Selecione um cliente na lista à esquerda para visualizar todo o histórico do Direct e as respostas da Atendente IG.
              </p>
            </div>
          ) : (
            <>
              {/* CABEÇALHO DO CHAT */}
              <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid var(--color-surface-container-low)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                  <img
                    src={selectedLead.profilePic || `https://ui-avatars.com/api/?name=${encodeURIComponent(selectedLead.name || 'IG')}&background=1b2023&color=4cd6fb`}
                    alt={selectedLead.name || 'Cliente'}
                    style={{ width: '44px', height: '44px', borderRadius: '50%', objectFit: 'cover' }}
                  />
                  <div>
                    <div style={{ fontWeight: '900', fontSize: '1rem' }}>
                      {selectedLead.name || selectedLead.phone}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-on-surface-variant)', display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                      <span>{selectedLead.platform === 'instagram' ? 'Instagram Direct' : selectedLead.platform}</span>
                      <span>•</span>
                      <span>{selectedLead.campaignName || 'Orgânico'}</span>
                      {selectedLead.instagramHandle && <span>• @{selectedLead.instagramHandle}</span>}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <select
                    value={selectedLead.status || 'Novo'}
                    onChange={(e) => handleChangeStatus(selectedLead.id, e.target.value)}
                    style={{
                      padding: '0.45rem 0.75rem',
                      borderRadius: '0.5rem',
                      border: '1px solid var(--color-outline-variant)',
                      background: 'var(--color-surface)',
                      color: 'var(--color-on-surface)',
                      fontSize: '0.78rem',
                      fontWeight: '700',
                      outline: 'none'
                    }}
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => handleToggleAiPause(selectedLead)}
                    style={{
                      padding: '0.45rem 0.85rem',
                      borderRadius: '0.5rem',
                      border: '1px solid var(--color-outline-variant)',
                      background: selectedLead.aiPaused ? 'rgba(239, 68, 68, 0.16)' : 'rgba(16, 185, 129, 0.16)',
                      color: selectedLead.aiPaused ? '#EF4444' : '#10B981',
                      fontWeight: '800',
                      fontSize: '0.76rem',
                      cursor: 'pointer'
                    }}
                  >
                    {selectedLead.aiPaused ? 'IA Pausada (Retomar)' : 'IA Ativa (Pausar)'}
                  </button>
                </div>
              </div>

              {selectedLead.interestedProduct && (
                <div style={{ padding: '0.65rem 1.25rem', background: 'rgba(16, 185, 129, 0.1)', borderBottom: '1px solid rgba(16, 185, 129, 0.2)', fontSize: '0.8rem', fontWeight: '800', color: '#10B981', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span className="material-icons-outlined" style={{ fontSize: '1.1rem' }}>shopping_bag</span>
                  <span>Interesse registrado para fechamento: {selectedLead.interestedProduct}</span>
                </div>
              )}

              {/* HISTÓRICO DE MENSAGENS */}
              <div style={{ flex: 1, overflowY: 'auto', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem', background: 'var(--color-surface)' }}>
                {loadingMessages ? (
                  <div style={{ color: 'var(--color-on-surface-variant)', fontSize: '0.85rem' }}>Carregando histórico...</div>
                ) : messages.length === 0 ? (
                  <div style={{ color: 'var(--color-on-surface-variant)', fontSize: '0.85rem' }}>Nenhuma mensagem trocada ainda.</div>
                ) : (
                  messages.map((msg) => {
                    const isAgent = msg.sender === 'agent';
                    return (
                      <div
                        key={msg.id}
                        style={{
                          alignSelf: isAgent ? 'flex-end' : 'flex-start',
                          maxWidth: '75%',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: isAgent ? 'flex-end' : 'flex-start',
                          gap: '0.25rem'
                        }}
                      >
                        <div style={{ fontSize: '0.68rem', fontWeight: '800', color: 'var(--color-on-surface-variant)', display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                          <span>{isAgent ? (msg.sentByAi ? 'Atendente IA' : 'Equipe Humana') : (selectedLead.name || 'Cliente')}</span>
                          <span>•</span>
                          <span>{formatDateTime(msg.createdAt)}</span>
                        </div>
                        <div
                          style={{
                            padding: '0.75rem 1rem',
                            borderRadius: isAgent ? '1rem 1rem 0.25rem 1rem' : '1rem 1rem 1rem 0.25rem',
                            background: isAgent
                              ? (msg.sentByAi ? 'rgba(76, 214, 251, 0.16)' : 'var(--color-primary)')
                              : 'var(--color-surface-container-high)',
                            border: isAgent && msg.sentByAi ? '1px solid rgba(76, 214, 251, 0.35)' : 'none',
                            color: isAgent && !msg.sentByAi ? 'black' : 'var(--color-on-surface)',
                            fontSize: '0.88rem'
                          }}
                        >
                          {renderMessageContent(msg)}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* CAMPO DE RESPOSTA HUMANA */}
              <form onSubmit={handleSendReply} style={{ padding: '1rem 1.25rem', borderTop: '1px solid var(--color-surface-container-low)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {sendError && (
                  <div style={{ fontSize: '0.78rem', color: '#EF4444', fontWeight: '700' }}>{sendError}</div>
                )}
                <div style={{ display: 'flex', gap: '0.75rem' }}>
                  <input
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Responder como equipe humana direto no Instagram Direct..."
                    style={{
                      flex: 1,
                      padding: '0.85rem 1rem',
                      borderRadius: '0.7rem',
                      border: '1px solid var(--color-outline-variant)',
                      background: 'var(--color-surface)',
                      color: 'var(--color-on-surface)',
                      outline: 'none',
                      fontSize: '0.9rem'
                    }}
                  />
                  <button
                    type="submit"
                    disabled={sending || !replyText.trim()}
                    style={{
                      padding: '0 1.4rem',
                      borderRadius: '0.7rem',
                      border: 'none',
                      background: 'var(--color-primary)',
                      color: 'black',
                      fontWeight: '900',
                      cursor: sending || !replyText.trim() ? 'not-allowed' : 'pointer',
                      opacity: sending || !replyText.trim() ? 0.6 : 1,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem'
                    }}
                  >
                    <span className="material-icons-outlined" style={{ fontSize: '1.1rem' }}>send</span>
                    {sending ? 'Enviando...' : 'Enviar'}
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>
    </main>
  );
}

export default Messages;
