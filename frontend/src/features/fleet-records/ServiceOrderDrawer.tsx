import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../components/Icon";
import { Button } from "../../components/ui/button";
import type { Vehicle } from "../vehicles/types";
import type { MaintenanceRecord, MaintenanceRecordStatus } from "./api";
import {
  calculateOrderTotals,
  exportServiceOrderPdf,
  formatCurrencyBrl,
  formatOsCode,
  getSlaInfo,
  OS_PRIORITY_META,
  OS_STATUS_META,
  OS_TYPE_LABELS,
  type ServiceOrderCostItem,
  type ServiceOrderMeta,
} from "./service-order-meta";

type DrawerTab = "overview" | "checklist" | "timeline";

export interface ServiceOrderDrawerProps {
  record: MaintenanceRecord | null;
  meta: ServiceOrderMeta | null;
  vehicle?: Vehicle;
  readOnly: boolean;
  updatingStatus: boolean;
  onClose: () => void;
  onEdit: (record: MaintenanceRecord) => void;
  onQuickStatusChange: (record: MaintenanceRecord, nextStatus: MaintenanceRecordStatus) => Promise<void>;
  onUpdateMeta: (recordId: number, updatedMeta: ServiceOrderMeta, syncParts?: boolean) => Promise<void>;
}

const WORKFLOW_ORDER: MaintenanceRecordStatus[] = [
  "open",
  "waiting_part",
  "waiting_service",
  "in_progress",
  "completed",
];

export function ServiceOrderDrawer({
  record,
  meta,
  vehicle,
  readOnly,
  updatingStatus,
  onClose,
  onEdit,
  onQuickStatusChange,
  onUpdateMeta,
}: ServiceOrderDrawerProps) {
  const [activeTab, setActiveTab] = useState<DrawerTab>("overview");
  const [exportingPdf, setExportingPdf] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);

  // Inline add cost item
  const [showAddItem, setShowAddItem] = useState(false);
  const [itemKind, setItemKind] = useState<"part" | "labor">("part");
  const [itemDesc, setItemDesc] = useState("");
  const [itemQty, setItemQty] = useState("1");
  const [itemPrice, setItemPrice] = useState("");

  // Inline add checklist item
  const [newCheckLabel, setNewCheckLabel] = useState("");

  // Inline add log/note
  const [newLogNote, setNewLogNote] = useState("");

  useEffect(() => {
    if (!record) return;
    setActiveTab("overview");
    setShowAddItem(false);
    setDrawerError(null);
    setNewCheckLabel("");
    setNewLogNote("");
  }, [record?.id]);

  useEffect(() => {
    if (!record) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [record, onClose]);

  const totals = useMemo(
    () => (meta ? calculateOrderTotals(meta.items) : { partsCents: 0, laborCents: 0, totalCents: 0 }),
    [meta],
  );

  if (!record || !meta) return null;

  const currentRecord = record;
  const currentMeta = meta;
  const sla = getSlaInfo(currentRecord);
  const priorityInfo = OS_PRIORITY_META[currentMeta.priority];
  const statusInfo = OS_STATUS_META[currentRecord.status];

  const checklistDone = currentMeta.checklist.filter((c) => c.done).length;
  const checklistTotal = currentMeta.checklist.length;
  const checklistPercent = checklistTotal > 0 ? Math.round((checklistDone / checklistTotal) * 100) : 0;

  async function handleExportPdf() {
    setExportingPdf(true);
    setDrawerError(null);
    try {
      await exportServiceOrderPdf(currentRecord, currentMeta, vehicle);
    } catch (cause) {
      setDrawerError(
        cause instanceof Error ? cause.message : "Não foi possível gerar o PDF da Ordem de Serviço.",
      );
    } finally {
      setExportingPdf(false);
    }
  }

  async function toggleChecklistStep(stepId: string) {
    if (readOnly) return;
    const target = currentMeta.checklist.find((s) => s.id === stepId);
    const nextChecklist = currentMeta.checklist.map((step) =>
      step.id === stepId ? { ...step, done: !step.done } : step,
    );
    const nextMeta: ServiceOrderMeta = {
      ...currentMeta,
      checklist: nextChecklist,
      logs: [
        ...currentMeta.logs,
        {
          id: `log-chk-${Date.now()}`,
          timestamp: new Date().toISOString(),
          author: currentRecord.responsible,
          action: target?.done ? "Etapa desmarcada no checklist" : "Etapa técnica concluída",
          detail: target?.label,
        },
      ],
    };
    await onUpdateMeta(currentRecord.id, nextMeta, false);
  }

  async function handleAddChecklistStep() {
    const label = newCheckLabel.trim();
    if (!label || readOnly) return;
    const nextMeta: ServiceOrderMeta = {
      ...currentMeta,
      checklist: [
        ...currentMeta.checklist,
        { id: `chk-${Date.now()}`, label, done: false },
      ],
    };
    setNewCheckLabel("");
    await onUpdateMeta(currentRecord.id, nextMeta, false);
  }

  async function handleAddInlineItem() {
    const desc = itemDesc.trim();
    const qty = Number(itemQty.replace(",", "."));
    const price = Number(itemPrice.replace(",", "."));
    if (!desc || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
      setDrawerError("Informe descrição, quantidade maior que zero e valor unitário válido.");
      return;
    }
    setDrawerError(null);

    const newItem: ServiceOrderCostItem = {
      id: `item-${Date.now()}`,
      description: desc,
      kind: itemKind,
      quantity: qty,
      unitPriceCents: Math.round(price * 100),
    };
    const nextMeta: ServiceOrderMeta = {
      ...currentMeta,
      items: [...currentMeta.items, newItem],
      logs: [
        ...currentMeta.logs,
        {
          id: `log-item-${Date.now()}`,
          timestamp: new Date().toISOString(),
          author: currentRecord.responsible,
          action: itemKind === "part" ? "Peça adicionada à OS" : "Mão de obra adicionada à OS",
          detail: `${qty}x ${desc} (${formatCurrencyBrl(Math.round(qty * price * 100))})`,
        },
      ],
    };
    setItemDesc("");
    setItemQty("1");
    setItemPrice("");
    setShowAddItem(false);
    await onUpdateMeta(currentRecord.id, nextMeta, itemKind === "part");
  }

  async function handleRemoveItem(itemId: string) {
    if (readOnly) return;
    const removed = currentMeta.items.find((i) => i.id === itemId);
    const nextMeta: ServiceOrderMeta = {
      ...currentMeta,
      items: currentMeta.items.filter((i) => i.id !== itemId),
      logs: [
        ...currentMeta.logs,
        {
          id: `log-rm-${Date.now()}`,
          timestamp: new Date().toISOString(),
          author: currentRecord.responsible,
          action: "Item removido do orçamento",
          detail: removed?.description,
        },
      ],
    };
    await onUpdateMeta(currentRecord.id, nextMeta, removed?.kind === "part");
  }

  async function handleAddLogNote() {
    const text = newLogNote.trim();
    if (!text || readOnly) return;
    const nextMeta: ServiceOrderMeta = {
      ...currentMeta,
      logs: [
        ...currentMeta.logs,
        {
          id: `log-note-${Date.now()}`,
          timestamp: new Date().toISOString(),
          author: "Gestão de Frotas",
          action: "Anotação técnica registrada",
          detail: text,
        },
      ],
    };
    setNewLogNote("");
    await onUpdateMeta(currentRecord.id, nextMeta, false);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Detalhes da ${formatOsCode(currentRecord.id)}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-fleet-border dark:bg-fleet-surface">
        {drawerError && (
          <div role="alert" className="border-b border-rose-200 bg-rose-50 px-6 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-300">
            {drawerError}
          </div>
        )}
        {/* Cabeçalho 360° */}
        <div className="border-b border-slate-200 px-6 py-4 dark:border-fleet-border">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg bg-[#17221c] px-2.5 py-1 font-mono text-xs font-extrabold text-[#c4f36b]">
                  {formatOsCode(currentRecord.id)}
                </span>
                <span className="rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 font-mono text-xs font-bold text-slate-800 dark:border-fleet-border dark:bg-fleet-base dark:text-slate-100">
                  {currentRecord.vehiclePlate}
                </span>
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${priorityInfo.badgeClass}`}>
                  <span className={`size-1.5 rounded-full ${priorityInfo.dotClass}`} />
                  Prioridade {priorityInfo.label}
                </span>
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${sla.badgeClass}`}>
                  {sla.label}
                </span>
              </div>
              <h3 className="mt-2.5 text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                {vehicle ? `${vehicle.make} ${vehicle.model} (${vehicle.year})` : currentRecord.vehiclePlate}
                <span className="mx-2 text-slate-300 dark:text-slate-600">·</span>
                <span className="text-sm font-semibold text-[#557c26] dark:text-[#c4f36b]">
                  {currentMeta.category} ({OS_TYPE_LABELS[currentMeta.type]})
                </span>
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-fleet-raised dark:hover:text-slate-200"
              aria-label="Fechar painel"
            >
              <Icon name="close" className="size-4" />
            </button>
          </div>

          {/* Workflow Stepper Interativo (1-clique) */}
          <div className="mt-4">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              <span>Fluxo de Execução (clique para alterar etapa)</span>
              <span className="text-slate-600 dark:text-slate-300">{statusInfo.label}</span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {WORKFLOW_ORDER.map((st) => {
                const stMeta = OS_STATUS_META[st];
                const isCurrent = currentRecord.status === st;
                return (
                  <button
                    key={st}
                    type="button"
                    disabled={readOnly || updatingStatus || isCurrent}
                    onClick={() => void onQuickStatusChange(currentRecord, st)}
                    className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-[10px] font-bold transition ${
                      isCurrent
                        ? `${stMeta.badgeClass} ring-2 ring-current/30 shadow-xs`
                        : "border-slate-200 bg-slate-50/70 text-slate-500 hover:border-slate-300 hover:bg-white hover:text-slate-800 disabled:opacity-50 dark:border-fleet-border dark:bg-fleet-base/50 dark:text-slate-400 dark:hover:bg-fleet-raised dark:hover:text-slate-100"
                    }`}
                  >
                    <span className={`size-1.5 rounded-full ${stMeta.dotClass}`} />
                    <span className="truncate max-w-full">{stMeta.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Abas internas */}
          <div className="mt-4 flex gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-fleet-base">
            {[
              { id: "overview" as const, label: "Visão Geral & Custos" },
              { id: "checklist" as const, label: `Checklist (${checklistDone}/${checklistTotal})` },
              { id: "timeline" as const, label: `Diário (${currentMeta.logs.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === tab.id
                    ? "bg-white text-slate-900 shadow-xs dark:bg-fleet-raised dark:text-[#c4f36b] font-bold"
                    : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Corpo com scroll independente */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* ABA 1: VISÃO GERAL & ORÇAMENTO */}
          {activeTab === "overview" && (
            <>
              {/* Diagnóstico */}
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 dark:border-fleet-border dark:bg-fleet-base/60">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Diagnóstico & Escopo Técnico
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                  {currentRecord.problem}
                </p>
                {currentMeta.notes && (
                  <p className="mt-2 border-t border-slate-200/70 pt-2 text-xs text-slate-500 dark:border-fleet-border dark:text-slate-400">
                    <strong>Obs.:</strong> {currentMeta.notes}
                  </p>
                )}
              </div>

              {/* Grade Técnica */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-fleet-border dark:bg-fleet-raised/60">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Responsável</span>
                  <p className="mt-1 font-bold text-slate-800 dark:text-slate-100 truncate">
                    {currentRecord.responsible}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-fleet-border dark:bg-fleet-raised/60">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Oficina / Box</span>
                  <p className="mt-1 font-bold text-slate-800 dark:text-slate-100 truncate">
                    {currentMeta.workshop}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-fleet-border dark:bg-fleet-raised/60">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Odômetro Entrada</span>
                  <p className="mt-1 font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                    {currentMeta.odometerKm ? `${currentMeta.odometerKm.toLocaleString("pt-BR")} km` : "—"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-fleet-border dark:bg-fleet-raised/60">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Abertura</span>
                  <p className="mt-1 font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                    {new Date(`${currentRecord.occurredAt.slice(0, 10)}T00:00:00`).toLocaleDateString("pt-BR")}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-fleet-border dark:bg-fleet-raised/60">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Prazo (SLA)</span>
                  <p className="mt-1 font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                    {currentRecord.dueAt
                      ? new Date(`${currentRecord.dueAt.slice(0, 10)}T00:00:00`).toLocaleDateString("pt-BR")
                      : "Sem prazo"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-fleet-border dark:bg-fleet-raised/60">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Garantia</span>
                  <p className="mt-1 font-bold text-[#557c26] dark:text-[#c4f36b] tabular-nums">
                    {currentMeta.warrantyDays} dias
                  </p>
                </div>
              </div>

              {/* Resumo Financeiro */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-fleet-border dark:bg-fleet-base">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Peças & Insumos</span>
                  <p className="mt-1 text-base font-extrabold text-slate-900 dark:text-white tabular-nums">
                    {formatCurrencyBrl(totals.partsCents)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-fleet-border dark:bg-fleet-base">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Mão de Obra</span>
                  <p className="mt-1 text-base font-extrabold text-slate-900 dark:text-white tabular-nums">
                    {formatCurrencyBrl(totals.laborCents)}
                  </p>
                </div>
                <div className="rounded-xl border border-[#84ad45]/40 bg-[#c4f36b]/15 p-3.5 dark:border-[#c4f36b]/30 dark:bg-[#c4f36b]/10">
                  <span className="text-[10px] font-bold uppercase text-[#3d5a1c] dark:text-[#c4f36b]">
                    Custo Total OS
                  </span>
                  <p className="mt-1 text-base font-extrabold text-[#3d5a1c] dark:text-[#c4f36b] tabular-nums">
                    {formatCurrencyBrl(totals.totalCents)}
                  </p>
                </div>
              </div>

              {/* Tabela de Peças e Mão de Obra */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    Discriminação de Itens ({currentMeta.items.length})
                  </h4>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => setShowAddItem((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#c4f36b]/20 px-2.5 py-1 text-[11px] font-bold text-[#3d5a1c] hover:bg-[#c4f36b]/35 dark:text-[#c4f36b]"
                    >
                      <Icon name="plus" className="size-3" />
                      {showAddItem ? "Fechar" : "Adicionar Item"}
                    </button>
                  )}
                </div>

                {showAddItem && !readOnly && (
                  <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-fleet-border dark:bg-fleet-base space-y-2.5">
                    <div className="grid grid-cols-12 gap-2">
                      <select
                        value={itemKind}
                        onChange={(e) => setItemKind(e.target.value as "part" | "labor")}
                        className="col-span-4 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-fleet-border dark:bg-fleet-surface dark:text-slate-100"
                      >
                        <option value="part">Peça</option>
                        <option value="labor">Mão de Obra</option>
                      </select>
                      <input
                        type="text"
                        placeholder="Descrição do item"
                        value={itemDesc}
                        onChange={(e) => setItemDesc(e.target.value)}
                        className="col-span-8 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-fleet-border dark:bg-fleet-surface dark:text-slate-100"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        step="0.5"
                        placeholder="Qtd"
                        value={itemQty}
                        onChange={(e) => setItemQty(e.target.value)}
                        className="w-20 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-fleet-border dark:bg-fleet-surface dark:text-slate-100"
                      />
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="Valor unit. (R$)"
                        value={itemPrice}
                        onChange={(e) => setItemPrice(e.target.value)}
                        className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-fleet-border dark:bg-fleet-surface dark:text-slate-100"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleAddInlineItem()}
                        className="h-8 rounded-lg bg-[#557c26] px-3 text-xs font-bold text-white dark:bg-[#c4f36b] dark:text-[#17221c]"
                      >
                        Salvar
                      </Button>
                    </div>
                  </div>
                )}

                <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-fleet-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 dark:bg-fleet-base dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Descrição</th>
                        <th className="px-2 py-2 font-semibold">Tipo</th>
                        <th className="px-2 py-2 font-semibold text-right">Qtd</th>
                        <th className="px-3 py-2 font-semibold text-right">Subtotal</th>
                        {!readOnly && <th className="px-2 py-2" />}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-fleet-border">
                      {currentMeta.items.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-6 text-center text-slate-400">
                            Nenhum item lançado no orçamento.
                          </td>
                        </tr>
                      ) : (
                        currentMeta.items.map((item) => (
                          <tr key={item.id}>
                            <td className="px-3 py-2.5">
                              <p className="font-semibold text-slate-800 dark:text-slate-100">{item.description}</p>
                              {item.code && (
                                <span className="font-mono text-[10px] text-slate-400">{item.code}</span>
                              )}
                            </td>
                            <td className="px-2 py-2.5">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  item.kind === "part"
                                    ? "bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300"
                                    : "bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300"
                                }`}
                              >
                                {item.kind === "part" ? "Peça" : "M.O."}
                              </span>
                            </td>
                            <td className="px-2 py-2.5 text-right tabular-nums">{item.quantity}</td>
                            <td className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                              {formatCurrencyBrl(Math.round(item.quantity * item.unitPriceCents))}
                            </td>
                            {!readOnly && (
                              <td className="px-2 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => void handleRemoveItem(item.id)}
                                  className="rounded-md p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                                  aria-label="Remover item"
                                >
                                  <Icon name="trash" className="size-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* ABA 2: CHECKLIST TÉCNICO */}
          {activeTab === "checklist" && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-fleet-border dark:bg-fleet-base">
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    Progresso do Roteiro de Oficina
                  </span>
                  <span className="font-extrabold text-[#557c26] dark:text-[#c4f36b] tabular-nums">
                    {checklistPercent}% ({checklistDone}/{checklistTotal})
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-fleet-raised">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#557c26] to-[#c4f36b] transition-all duration-300"
                    style={{ width: `${checklistPercent}%` }}
                  />
                </div>
              </div>

              <ul className="space-y-2">
                {currentMeta.checklist.map((step) => (
                  <li key={step.id}>
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => void toggleChecklistStep(step.id)}
                      className={`flex w-full items-center gap-3 rounded-xl border p-3.5 text-left text-xs transition ${
                        step.done
                          ? "border-[#84ad45]/40 bg-[#c4f36b]/10 text-slate-800 dark:border-[#c4f36b]/30 dark:bg-[#c4f36b]/10 dark:text-slate-100"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-fleet-border dark:bg-fleet-raised/60 dark:text-slate-300 dark:hover:bg-fleet-raised"
                      }`}
                    >
                      <span
                        className={`flex size-5 shrink-0 items-center justify-center rounded-md border transition ${
                          step.done
                            ? "border-[#557c26] bg-[#557c26] text-white dark:border-[#c4f36b] dark:bg-[#c4f36b] dark:text-[#17221c]"
                            : "border-slate-300 dark:border-slate-600"
                        }`}
                      >
                        {step.done && <Icon name="check" className="size-3.5" />}
                      </span>
                      <span className={step.done ? "font-semibold line-through opacity-80" : "font-semibold"}>
                        {step.label}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>

              {!readOnly && (
                <div className="flex gap-2 pt-2">
                  <input
                    type="text"
                    placeholder="Adicionar nova etapa de verificação técnica..."
                    value={newCheckLabel}
                    onChange={(e) => setNewCheckLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleAddChecklistStep();
                      }
                    }}
                    className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-fleet-border dark:bg-fleet-base dark:text-slate-100"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleAddChecklistStep()}
                    className="h-9 rounded-xl bg-[#557c26] px-3.5 text-xs font-bold text-white dark:bg-[#c4f36b] dark:text-[#17221c]"
                  >
                    + Etapa
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* ABA 3: DIÁRIO DE BORDO / TIMELINE */}
          {activeTab === "timeline" && (
            <div className="space-y-4">
              {!readOnly && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Registrar atualização técnica, peça recebida ou parecer do mecânico..."
                    value={newLogNote}
                    onChange={(e) => setNewLogNote(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleAddLogNote();
                      }
                    }}
                    className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-fleet-border dark:bg-fleet-base dark:text-slate-100"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleAddLogNote()}
                    className="h-9 rounded-xl bg-[#557c26] px-4 text-xs font-bold text-white dark:bg-[#c4f36b] dark:text-[#17221c]"
                  >
                    Registrar
                  </Button>
                </div>
              )}

              <ol className="relative ml-2.5 space-y-4 border-l-2 border-slate-200 pl-5 dark:border-fleet-border">
                {[...currentMeta.logs].reverse().map((log) => (
                  <li key={log.id} className="relative">
                    <span className="absolute -left-[27px] top-1 flex size-3.5 items-center justify-center rounded-full border-2 border-white bg-[#557c26] dark:border-fleet-surface dark:bg-[#c4f36b]" />
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-fleet-border dark:bg-fleet-base">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-slate-900 dark:text-slate-100">{log.action}</span>
                        <time className="text-slate-400 tabular-nums">
                          {new Date(log.timestamp).toLocaleString("pt-BR", {
                            day: "2-digit",
                            month: "2-digit",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </time>
                      </div>
                      {log.detail && (
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{log.detail}</p>
                      )}
                      <p className="mt-1 text-[10px] font-semibold text-slate-400">Por: {log.author}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>

        {/* Rodapé de Ações */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/80 px-6 py-3.5 dark:border-fleet-border dark:bg-fleet-base/80">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={exportingPdf}
            onClick={() => void handleExportPdf()}
            className="h-9 gap-1.5 rounded-xl text-xs font-bold"
          >
            <Icon name="download" className="size-3.5" />
            {exportingPdf ? "Gerando PDF..." : "Baixar Ficha PDF"}
          </Button>

          <div className="flex items-center gap-2">
            {!readOnly && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onEdit(currentRecord)}
                className="h-9 rounded-xl px-3.5 text-xs font-bold"
              >
                Editar OS
              </Button>
            )}
            {!readOnly && currentRecord.status !== "completed" && (
              <Button
                type="button"
                size="sm"
                disabled={updatingStatus}
                onClick={() => void onQuickStatusChange(currentRecord, "completed")}
                className="h-9 gap-1.5 rounded-xl bg-[#557c26] px-4 text-xs font-bold text-white shadow-md hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d]"
              >
                <Icon name="checkCircle" className="size-3.5" />
                {updatingStatus ? "Atualizando..." : "Concluir OS"}
              </Button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
