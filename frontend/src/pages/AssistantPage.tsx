import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button } from "../components/ui/button";
import { Textarea } from "../components/ui/textarea";
import { Icon, type IconName } from "../components/Icon";
import { FleetAppShell } from "../features/navigation/FleetAppShell";
import {
  createChatSession,
  deleteChatSession,
  getChatSession,
  listChatSessions,
  sendChatMessage,
  type ChatMessage,
  type ChatSession,
} from "../features/assistant/api";

const suggestions: { icon: IconName; title: string; prompt: string }[] = [
  {
    icon: "chart",
    title: "Resumo Executivo Hoje",
    prompt: "Me dê um resumo executivo da situação real da frota hoje.",
  },
  {
    icon: "alertTriangle",
    title: "Alertas Críticos & OS Atrasadas",
    prompt: "Quais veículos estão críticos, em oficina ou com manutenção/OS atrasada?",
  },
  {
    icon: "shield",
    title: "Auditoria Real de CNH",
    prompt: "Quais motoristas da frota estão com CNH vencida ou vencendo em breve?",
  },
  {
    icon: "fuel",
    title: "Raio-X de Custos & Combustível",
    prompt: "Como estão os custos reais de combustível e o rendimento médio da frota?",
  },
];

function renderFormattedText(text: string) {
  return text.split("\n").map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <span key={lineIdx} className="block min-h-[1rem]">
        {parts.map((part, partIdx) =>
          part.startsWith("**") && part.endsWith("**") ? (
            <strong key={partIdx} className="font-bold">
              {part.slice(2, -2)}
            </strong>
          ) : (
            <span key={partIdx}>{part}</span>
          ),
        )}
      </span>
    );
  });
}

export function AssistantPage() {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [loadingSession, setLoadingSession] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const refreshSessions = useCallback(async () => {
    const result = await listChatSessions();
    setSessions(result);
    return result;
  }, []);

  useEffect(() => {
    let active = true;
    async function loadHistory() {
      try {
        const result = await listChatSessions();
        if (active) setSessions(result);
      } catch (cause) {
        if (active) {
          setHistoryError(cause instanceof Error ? cause.message : "Não foi possível carregar o histórico.");
        }
      } finally {
        if (active) setLoadingHistory(false);
      }
    }
    void loadHistory();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [busy, messages]);

  async function openSession(session: ChatSession) {
    if (busy || loadingSession) return;
    setHistoryError(null);
    setError(null);
    setLoadingSession(true);
    try {
      const details = await getChatSession(session.id);
      setSessionId(details.id);
      setMessages(details.messages.map(({ role, content }) => ({ role, content })));
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : "Não foi possível abrir a conversa.");
    } finally {
      setLoadingSession(false);
    }
  }

  function startNewChat() {
    if (busy) return;
    setSessionId(null);
    setMessages([]);
    setDraft("");
    setError(null);
  }

  async function removeSession(session: ChatSession) {
    if (busy || deletingId !== null) return;
    if (!window.confirm(`Excluir a conversa "${session.title}" e todas as mensagens?`)) return;
    setDeletingId(session.id);
    setHistoryError(null);
    try {
      await deleteChatSession(session.id);
      const remaining = sessions.filter((item) => item.id !== session.id);
      setSessions(remaining);
      if (sessionId === session.id) {
        setSessionId(null);
        setMessages([]);
        setError(null);
      }
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : "Não foi possível excluir a conversa.");
    } finally {
      setDeletingId(null);
    }
  }

  async function submitMessage(text: string) {
    const content = text.trim();
    if (!content || busy) return;

    setMessages((current) => [...current, { role: "user", content }]);
    setDraft("");
    setError(null);
    setBusy(true);
    try {
      let activeSessionId = sessionId;
      if (activeSessionId === null) {
        const session = await createChatSession(content.slice(0, 80));
        activeSessionId = session.id;
        setSessionId(session.id);
        setSessions((current) => [session, ...current]);
      }
      const answer = await sendChatMessage(activeSessionId, content);
      setMessages((current) => [...current, { role: "assistant", content: answer }]);
      await refreshSessions();
    } catch (cause) {
      setMessages((current) => current.slice(0, -1));
      setDraft(content);
      setError(cause instanceof Error ? cause.message : "Não foi possível obter uma resposta da IA.");
      try {
        await refreshSessions();
      } catch (refreshCause) {
        setHistoryError(
          refreshCause instanceof Error ? refreshCause.message : "Não foi possível atualizar o histórico.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitMessage(draft);
  }

  function onComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submitMessage(draft);
    }
  }

  return (
    <FleetAppShell active="assistant" title="Assistente IA">
      <section className="mx-auto max-w-7xl px-5 py-6 sm:px-8 sm:py-8 lg:px-10 space-y-6">
        {/* Top Header */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#c4f36b]/20 px-2.5 py-0.5 text-[11px] font-bold text-[#45691c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                <span className="size-1.5 rounded-full bg-[#557c26] dark:bg-[#c4f36b] animate-pulse" />
                FLEETAI COPILOT • INTELIGÊNCIA OPERACIONAL
              </span>
            </div>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl text-slate-900 dark:text-white">
              Assistente de IA & Diagnóstico
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Consultor inteligente em gestão de ativos, manutenção preventiva, economia de diesel e conformidade de trânsito.
            </p>
          </div>

          <Button
            type="button"
            disabled={busy}
            onClick={startNewChat}
            className="inline-flex h-9 items-center gap-2 rounded-xl bg-[#557c26] px-4 text-xs font-bold text-white shadow-md shadow-[#557c26]/20 hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:shadow-[#c4f36b]/15 dark:hover:bg-[#d2fb8d] transition-all hover:scale-[1.02]"
          >
            <Icon name="plus" className="size-4" />
            <span>Nova Conversa</span>
          </Button>
        </div>

        {/* Layout do Chat: Histórico Lateral + Área de Conversa */}
        <div className="grid min-h-[38rem] gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
          {/* Barra Lateral de Conversas */}
          <aside
            aria-label="Histórico de conversas"
            className="flex flex-col rounded-2xl border border-slate-200/80 bg-white/90 p-4 shadow-xs dark:border-fleet-border dark:bg-fleet-surface/90 backdrop-blur-md"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200/70 dark:border-fleet-border">
              <span className="text-xs font-bold text-slate-800 dark:text-white">Sessões Anteriores</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-fleet-raised dark:text-slate-300">
                {sessions.length}
              </span>
            </div>

            {historyError && (
              <p role="alert" className="mt-3 rounded-xl bg-red-50 p-2.5 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
                {historyError}
              </p>
            )}

            <div className="mt-3 flex-1 overflow-y-auto">
              {loadingHistory ? (
                <p role="status" className="py-8 text-center text-xs text-slate-400">
                  <Icon name="refresh" className="mx-auto mb-2 size-4 animate-spin text-[#557c26] dark:text-[#c4f36b]" />
                  Carregando histórico...
                </p>
              ) : sessions.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  <Icon name="chat" className="mx-auto mb-2 size-6 text-slate-300 dark:text-slate-600" />
                  Nenhuma conversa salva ainda.
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {sessions.map((session) => {
                    const isCurrent = sessionId === session.id;
                    return (
                      <li key={session.id} className="group flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void openSession(session)}
                          disabled={busy || deletingId !== null}
                          aria-current={isCurrent ? "page" : undefined}
                          className={`min-w-0 flex-1 rounded-xl px-3 py-2 text-left text-xs transition-all ${
                            isCurrent
                              ? "bg-[#557c26] font-bold text-white shadow-xs dark:bg-[#c4f36b] dark:text-[#17221c]"
                              : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-fleet-raised"
                          }`}
                        >
                          <span className="block truncate">{session.title}</span>
                          <span className={`mt-0.5 block text-[10px] font-normal ${
                            isCurrent ? "text-white/80 dark:text-black/70" : "text-slate-400"
                          }`}>
                            {new Date(session.updatedAt).toLocaleDateString("pt-BR", {
                              day: "2-digit",
                              month: "2-digit",
                            })} · {new Date(session.updatedAt).toLocaleTimeString("pt-BR", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeSession(session)}
                          disabled={busy || deletingId !== null}
                          aria-label={`Excluir conversa ${session.title}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 transition-colors"
                        >
                          {deletingId === session.id ? (
                            <span className="text-[10px]">...</span>
                          ) : (
                            <Icon name="trash" className="size-3.5" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>

          {/* Área Principal de Mensagens */}
          <div className="flex min-h-[38rem] flex-col rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-xs dark:border-fleet-border dark:bg-fleet-surface/90 backdrop-blur-md">
            {/* Header Interno do Chat */}
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-200/70 dark:border-fleet-border">
              <div className="flex items-center gap-2.5">
                <span className="flex size-8 items-center justify-center rounded-xl bg-[#557c26] text-white dark:bg-[#c4f36b] dark:text-[#17221c] shadow-xs">
                  <Icon name="chat" className="size-4" />
                </span>
                <div>
                  <h2 className="text-xs font-bold text-slate-900 dark:text-white">
                    Sessão Ativa com FleetAI
                  </h2>
                  <span className="flex items-center gap-1.5 text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                    <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Online • Especialista em Frotas SaaS
                  </span>
                </div>
              </div>
            </div>

            {/* Lista de Mensagens ou Tela Inicial com Sugestões Visuais */}
            <div
              className="flex-1 space-y-4 overflow-y-auto py-4"
              aria-live="polite"
              aria-relevant="additions text"
              aria-busy={busy}
            >
              {messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
                  <span className="flex size-14 items-center justify-center rounded-2xl bg-[#c4f36b]/15 text-[#557c26] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b] shadow-inner">
                    <Icon name="fleet" className="size-7" />
                  </span>
                  <h3 className="mt-4 text-base font-extrabold text-slate-900 dark:text-white">
                    Como posso otimizar a sua frota hoje?
                  </h3>
                  <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Selecione uma recomendação inteligente abaixo ou digite sua pergunta sobre manutenções, hodômetro, abastecimento ou desvios de consumo.
                  </p>

                  {/* Grid Visual de Prompt Starters */}
                  <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 max-w-2xl w-full text-left">
                    {suggestions.map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => void submitMessage(item.prompt)}
                        disabled={busy}
                        className="group flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-[#c4f36b] hover:shadow-md dark:border-fleet-border dark:bg-fleet-raised text-left"
                      >
                        <div className="flex items-center gap-2">
                          <span className="rounded-lg bg-slate-100 p-1.5 text-[#557c26] dark:bg-fleet-surface dark:text-[#c4f36b] group-hover:bg-[#c4f36b]/20 transition-colors">
                            <Icon name={item.icon} className="size-3.5" />
                          </span>
                          <span className="text-xs font-bold text-slate-800 dark:text-white group-hover:text-[#557c26] dark:group-hover:text-[#c4f36b] transition-colors">
                            {item.title}
                          </span>
                        </div>
                        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          {item.prompt}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((message, index) => {
                  const isUser = message.role === "user";
                  return (
                    <article
                      key={`${index}-${message.role}`}
                      className={`flex gap-3 max-w-[85%] ${isUser ? "ml-auto flex-row-reverse" : "mr-auto"}`}
                    >
                      <span className={`flex size-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${
                        isUser
                          ? "bg-slate-200 text-slate-700 dark:bg-fleet-raised dark:text-slate-200"
                          : "bg-[#557c26] text-white dark:bg-[#c4f36b] dark:text-[#17221c]"
                      }`}>
                        {isUser ? "VOCÊ" : "IA"}
                      </span>

                      <div className={`rounded-2xl p-4 text-xs leading-relaxed shadow-xs ${
                        isUser
                          ? "bg-[#557c26] text-white dark:bg-[#c4f36b] dark:text-[#17221c] font-medium"
                          : "border border-slate-200/80 bg-slate-50/80 text-slate-800 dark:border-fleet-border dark:bg-fleet-raised/80 dark:text-slate-100"
                      }`}>
                        <span className="block text-[10px] font-bold uppercase tracking-wider mb-1 opacity-70">
                          {isUser ? "Sua solicitação" : "FleetAI Diagnóstico"}
                        </span>
                        <div className="space-y-0.5">
                          {renderFormattedText(message.content)}
                        </div>
                      </div>
                    </article>
                  );
                })
              )}

              {busy && (
                <div className="flex items-center gap-3 mr-auto max-w-[85%]">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#557c26] text-white dark:bg-[#c4f36b] dark:text-[#17221c] text-xs font-bold">
                    IA
                  </span>
                  <div className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5 text-xs text-slate-600 dark:border-fleet-border dark:bg-fleet-raised dark:text-slate-300">
                    <span className="size-2 rounded-full bg-[#557c26] dark:bg-[#c4f36b] animate-ping" />
                    <span>Analisando parâmetros operacionais e calculando resposta...</span>
                  </div>
                </div>
              )}

              {error && (
                <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
                  {error}
                </p>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Barra de Envio de Mensagens */}
            <form onSubmit={onSubmit} className="mt-3 pt-3 border-t border-slate-200/70 dark:border-fleet-border">
              <div className="flex items-end gap-2.5">
                <label className="sr-only" htmlFor="assistant-message">Sua mensagem</label>
                <Textarea
                  id="assistant-message"
                  value={draft}
                  maxLength={2000}
                  rows={2}
                  placeholder="Pergunte ao FleetAI Copilot... (Enter envia, Shift+Enter pula linha)"
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={onComposerKeyDown}
                  disabled={busy}
                  className="min-h-12 flex-1 resize-none rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-[#84ad45] focus:ring-2 focus:ring-[#c4f36b]/30 dark:border-fleet-border dark:bg-fleet-raised dark:text-slate-100"
                />
                <Button
                  type="submit"
                  disabled={busy || !draft.trim()}
                  aria-label="Enviar mensagem"
                  className="h-12 gap-1.5 rounded-xl bg-[#557c26] px-4 text-xs font-bold text-white shadow-xs hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d] disabled:opacity-50 transition-all"
                >
                  <Icon name="arrow" className="size-4 rotate-45" />
                  <span className="hidden sm:inline">Enviar</span>
                </Button>
              </div>
            </form>
          </div>
        </div>
      </section>
    </FleetAppShell>
  );
}
