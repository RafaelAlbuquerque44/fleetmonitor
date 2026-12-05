import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Icon } from "../../components/Icon";
import { Button } from "../../components/ui/button";
import type { Vehicle } from "../vehicles/types";
import type {
  MaintenanceRecord,
  MaintenanceRecordDraft,
  MaintenanceRecordStatus,
} from "./api";
import {
  calculateOrderTotals,
  createDefaultChecklist,
  formatCurrencyBrl,
  formatOsCode,
  localTodayIso,
  OS_CATEGORIES,
  OS_PRIORITY_META,
  OS_STATUS_META,
  OS_TYPE_LABELS,
  SERVICE_ORDER_TEMPLATES,
  summarizePartsFromItems,
  type ServiceOrderCategory,
  type ServiceOrderCostItem,
  type ServiceOrderMeta,
  type ServiceOrderPriority,
  type ServiceOrderTemplate,
  type ServiceOrderType,
} from "./service-order-meta";

type ModalStep = "general" | "execution" | "budget";

export interface ServiceOrderModalProps {
  open: boolean;
  editingRecord: MaintenanceRecord | null;
  editingMeta: ServiceOrderMeta | null;
  vehicles: Vehicle[];
  defaultVehicleId?: number;
  saving: boolean;
  onClose: () => void;
  onSubmit: (draft: MaintenanceRecordDraft, meta: ServiceOrderMeta) => Promise<void>;
}

const inputBase =
  "mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none transition focus:border-[#557c26] focus:ring-2 focus:ring-[#c4f36b]/30 disabled:opacity-60 dark:border-fleet-border dark:bg-fleet-base dark:text-slate-100 dark:focus:border-[#c4f36b]";

export function ServiceOrderModal({
  open,
  editingRecord,
  editingMeta,
  vehicles,
  defaultVehicleId,
  saving,
  onClose,
  onSubmit,
}: ServiceOrderModalProps) {
  const [step, setStep] = useState<ModalStep>("general");

  // Dados da API (MaintenanceRecordDraft)
  const [vehicleId, setVehicleId] = useState<string>("");
  const [problem, setProblem] = useState("");
  const [responsible, setResponsible] = useState("");
  const [status, setStatus] = useState<MaintenanceRecordStatus>("open");
  const [occurredAt, setOccurredAt] = useState(localTodayIso);
  const [dueAt, setDueAt] = useState("");
  const [completedAt, setCompletedAt] = useState("");

  // Metadados avançados da OS
  const [priority, setPriority] = useState<ServiceOrderPriority>("medium");
  const [type, setType] = useState<ServiceOrderType>("corrective");
  const [category, setCategory] = useState<ServiceOrderCategory>("Motor");
  const [workshop, setWorkshop] = useState("");
  const [odometerKm, setOdometerKm] = useState("");
  const [warrantyDays, setWarrantyDays] = useState("90");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<ServiceOrderCostItem[]>([]);

  // Novo item no construtor de orçamento
  const [newItemKind, setNewItemKind] = useState<"part" | "labor">("part");
  const [newItemDesc, setNewItemDesc] = useState("");
  const [newItemCode, setNewItemCode] = useState("");
  const [newItemQty, setNewItemQty] = useState("1");
  const [newItemPrice, setNewItemPrice] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  const prevOpenRef = useRef(false);
  const prevEditingIdRef = useRef<number | null>(null);

  useEffect(() => {
    const currentEditingId = editingRecord?.id ?? null;
    const justOpened = open && !prevOpenRef.current;
    const switchedRecord = open && currentEditingId !== prevEditingIdRef.current;
    prevOpenRef.current = open;
    prevEditingIdRef.current = currentEditingId;
    if (!justOpened && !switchedRecord) return;
    setStep("general");
    setLocalError(null);
    if (editingRecord && editingMeta) {
      setVehicleId(String(editingRecord.vehicleId));
      setProblem(editingRecord.problem);
      setResponsible(editingRecord.responsible);
      setStatus(editingRecord.status);
      setOccurredAt(editingRecord.occurredAt.slice(0, 10));
      setDueAt(editingRecord.dueAt ? editingRecord.dueAt.slice(0, 10) : "");
      setCompletedAt(editingRecord.completedAt ? editingRecord.completedAt.slice(0, 10) : "");
      setPriority(editingMeta.priority);
      setType(editingMeta.type);
      setCategory(editingMeta.category);
      setWorkshop(editingMeta.workshop);
      setOdometerKm(editingMeta.odometerKm !== null ? String(editingMeta.odometerKm) : "");
      setWarrantyDays(String(editingMeta.warrantyDays));
      setNotes(editingMeta.notes);
      setItems(editingMeta.items);
    } else {
      const initialVehicle =
        vehicles.find((v) => v.id === defaultVehicleId) ?? vehicles[0];
      setVehicleId(initialVehicle ? String(initialVehicle.id) : "");
      setProblem("");
      setResponsible("");
      setStatus("open");
      setOccurredAt(localTodayIso());
      // Prazo padrão +5 dias
      const d = new Date();
      d.setDate(d.getDate() + 5);
      d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
      setDueAt(d.toISOString().slice(0, 10));
      setCompletedAt("");
      setPriority("medium");
      setType("corrective");
      setCategory("Motor");
      setWorkshop("Oficina Interna — Box 01");
      setOdometerKm("");
      setWarrantyDays("90");
      setNotes("");
      setItems([]);
    }
    setNewItemDesc("");
    setNewItemCode("");
    setNewItemQty("1");
    setNewItemPrice("");
  }, [open, editingRecord, editingMeta, vehicles, defaultVehicleId]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, saving, onClose]);

  const totals = useMemo(() => calculateOrderTotals(items), [items]);

  if (!open) return null;

  function applyTemplate(tpl: ServiceOrderTemplate) {
    setCategory(tpl.category);
    setType(tpl.type);
    setPriority(tpl.priority);
    setProblem(tpl.problem);
    setWorkshop(tpl.workshop);
    setWarrantyDays(String(tpl.warrantyDays));
    setItems(
      tpl.items.map((item, idx) => ({
        ...item,
        id: `tpl-${Date.now()}-${idx}`,
      })),
    );
  }

  function addBudgetItem() {
    const desc = newItemDesc.trim();
    const qty = Number(newItemQty.replace(",", "."));
    const priceReais = Number(newItemPrice.replace(",", "."));
    if (!desc) {
      setLocalError("Informe a descrição da peça ou serviço.");
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setLocalError("Informe uma quantidade válida maior que zero.");
      return;
    }
    if (!Number.isFinite(priceReais) || priceReais < 0) {
      setLocalError("Informe um valor unitário válido.");
      return;
    }
    setLocalError(null);
    setItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        description: desc,
        kind: newItemKind,
        quantity: qty,
        unitPriceCents: Math.round(priceReais * 100),
        code: newItemCode.trim() || undefined,
      },
    ]);
    setNewItemDesc("");
    setNewItemCode("");
    setNewItemQty("1");
    setNewItemPrice("");
  }

  function removeBudgetItem(id: string) {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError(null);

    if (!vehicleId) {
      setLocalError("Selecione um veículo para abrir a Ordem de Serviço.");
      setStep("general");
      return;
    }
    if (!problem.trim()) {
      setLocalError("Descreva o diagnóstico ou escopo do serviço.");
      setStep("general");
      return;
    }
    if (!responsible.trim()) {
      setLocalError("Informe o responsável técnico ou oficina.");
      setStep("execution");
      return;
    }
    if (status === "completed" && !completedAt) {
      setLocalError("Informe a data de conclusão para finalizar a Ordem de Serviço.");
      setStep("execution");
      return;
    }

    const partsSummary = summarizePartsFromItems(items);
    const draft: MaintenanceRecordDraft = {
      vehicleId: Number(vehicleId),
      problem: problem.trim(),
      responsible: responsible.trim(),
      dueAt: dueAt || null,
      partsUsed: partsSummary,
      status,
      occurredAt,
      completedAt: status === "completed" ? completedAt : null,
    };

    const existingLogs = editingMeta?.logs ?? [];
    const newLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toISOString(),
      author: responsible.trim(),
      action: editingRecord ? "Ordem de Serviço atualizada" : "Ordem de Serviço aberta",
      detail: `Status: ${OS_STATUS_META[status].label} · Prioridade: ${OS_PRIORITY_META[priority].label} · Orçamento: ${formatCurrencyBrl(totals.totalCents)}`,
    };

    const meta: ServiceOrderMeta = {
      priority,
      type,
      category,
      workshop: workshop.trim() || responsible.trim(),
      odometerKm: odometerKm.trim() ? Number(odometerKm) : null,
      warrantyDays: Number.isFinite(Number(warrantyDays)) && warrantyDays.trim() !== "" ? Number(warrantyDays) : 90,
      items,
      checklist: editingMeta?.checklist ?? createDefaultChecklist(status),
      notes: notes.trim(),
      logs: [...existingLogs, newLog],
    };

    try {
      await onSubmit(draft, meta);
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : "Não foi possível salvar a Ordem de Serviço.");
    }
  }

  const tabs: { id: ModalStep; label: string; badge?: string }[] = [
    { id: "general", label: "1. Diagnóstico & Classificação" },
    { id: "execution", label: "2. Oficina, SLA & Prazos" },
    { id: "budget", label: "3. Peças & Orçamento", badge: items.length > 0 ? String(items.length) : undefined },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={editingRecord ? `Editar ${formatOsCode(editingRecord.id)}` : "Nova Ordem de Serviço"}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-fleet-border dark:bg-fleet-surface">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-fleet-border">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-[#c4f36b]/20 text-[#3d5a1c] dark:bg-[#c4f36b]/15 dark:text-[#c4f36b]">
              <Icon name="clipboard" className="size-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {editingRecord ? `Editar ${formatOsCode(editingRecord.id)}` : "Abrir Nova Ordem de Serviço"}
                </h3>
                {editingRecord && (
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-700 dark:bg-fleet-base dark:text-slate-200">
                    {editingRecord.vehiclePlate}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Preencha o diagnóstico técnico, prazos de SLA e discriminação de peças/mão de obra.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-fleet-raised dark:hover:text-slate-200"
            aria-label="Fechar modal"
          >
            <Icon name="close" className="size-4" />
          </button>
        </div>

        {/* Stepper Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-slate-200 bg-slate-50/70 px-6 py-2.5 dark:border-fleet-border dark:bg-fleet-base/50">
          {tabs.map((tab) => {
            const active = step === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStep(tab.id)}
                className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-[#557c26] text-white shadow-xs dark:bg-[#c4f36b] dark:text-[#17221c] font-bold"
                    : "text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-fleet-raised dark:hover:text-slate-100"
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                      active
                        ? "bg-white/25 text-white dark:bg-[#17221c]/20 dark:text-[#17221c]"
                        : "bg-slate-200 text-slate-700 dark:bg-fleet-highlight dark:text-slate-200"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            {localError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300"
              >
                <Icon name="alertTriangle" className="size-4 shrink-0" />
                <span>{localError}</span>
              </div>
            )}

            {/* STEP 1: DIAGNÓSTICO E CLASSIFICAÇÃO */}
            {step === "general" && (
              <div className="space-y-5">
                {!editingRecord && (
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                      Modelos Rápidos de OS (preenchimento automático)
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {SERVICE_ORDER_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => applyTemplate(tpl)}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-[#84ad45] hover:bg-[#c4f36b]/15 hover:text-[#3d5a1c] dark:border-fleet-border dark:bg-fleet-raised dark:text-slate-300 dark:hover:border-[#c4f36b]/50 dark:hover:text-[#c4f36b]"
                        >
                          + {tpl.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Veículo da Frota *
                    <select
                      required
                      disabled={editingRecord !== null}
                      value={vehicleId}
                      onChange={(e) => setVehicleId(e.target.value)}
                      className={inputBase}
                    >
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.plate} · {v.make} {v.model} ({v.year})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Sistema / Categoria Técnica
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as ServiceOrderCategory)}
                      className={inputBase}
                    >
                      {OS_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Tipo de Manutenção
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {(Object.keys(OS_TYPE_LABELS) as ServiceOrderType[]).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setType(t)}
                          className={`rounded-xl border px-3 py-2 text-xs font-semibold transition text-left ${
                            type === t
                              ? "border-[#557c26] bg-[#c4f36b]/20 text-[#3d5a1c] dark:border-[#c4f36b] dark:bg-[#c4f36b]/15 dark:text-[#c4f36b]"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-fleet-border dark:bg-fleet-base dark:text-slate-400 dark:hover:bg-fleet-raised"
                          }`}
                        >
                          {OS_TYPE_LABELS[t]}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Nível de Prioridade / Criticidade
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {(["critical", "high", "medium", "low"] as ServiceOrderPriority[]).map((p) => {
                        const meta = OS_PRIORITY_META[p];
                        const selected = priority === p;
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setPriority(p)}
                            className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                              selected
                                ? `${meta.badgeClass} ring-2 ring-offset-1 ring-current dark:ring-offset-fleet-surface`
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-fleet-border dark:bg-fleet-base dark:text-slate-400 dark:hover:bg-fleet-raised"
                            }`}
                          >
                            <span className={`size-2 rounded-full ${meta.dotClass}`} />
                            <span>{meta.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Diagnóstico / Descrição Detalhada do Serviço *
                  <textarea
                    required
                    rows={3}
                    maxLength={2000}
                    placeholder="Descreva os sintomas relatados pelo motorista, falhas identificadas na inspeção e procedimentos necessários..."
                    value={problem}
                    onChange={(e) => setProblem(e.target.value)}
                    className={inputBase}
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Observações Internas / Recomendações Técnicas
                  <textarea
                    rows={2}
                    placeholder="Ex: Solicitar peças originais, validar garantia do último serviço..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className={inputBase}
                  />
                </label>
              </div>
            )}

            {/* STEP 2: OFICINA, SLA E PRAZOS */}
            {step === "execution" && (
              <div className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Responsável Técnico / Mecânico *
                    <input
                      required
                      maxLength={160}
                      placeholder="Ex: Carlos Mendes (Mecânico Sênior)"
                      value={responsible}
                      onChange={(e) => setResponsible(e.target.value)}
                      className={inputBase}
                    />
                  </label>

                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Oficina / Prestador de Serviço
                    <input
                      maxLength={160}
                      placeholder="Ex: Concessionária Volvo / Oficina Interna Box 02"
                      value={workshop}
                      onChange={(e) => setWorkshop(e.target.value)}
                      className={inputBase}
                    />
                  </label>
                </div>

                <div>
                  <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Estágio Atual no Fluxo da Oficina
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {(Object.keys(OS_STATUS_META) as MaintenanceRecordStatus[]).map((st) => {
                      const stMeta = OS_STATUS_META[st];
                      const active = status === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => {
                            setStatus(st);
                            if (st === "completed" && !completedAt) {
                              setCompletedAt(localTodayIso());
                            }
                          }}
                          className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-[11px] font-semibold transition ${
                            active
                              ? `${stMeta.badgeClass} ring-2 ring-current/30 font-bold`
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-fleet-border dark:bg-fleet-base dark:text-slate-400 dark:hover:bg-fleet-raised"
                          }`}
                        >
                          <span className={`size-2 rounded-full ${stMeta.dotClass}`} />
                          <span>{stMeta.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Data de Abertura *
                    <input
                      required
                      type="date"
                      value={occurredAt}
                      onChange={(e) => setOccurredAt(e.target.value)}
                      className={inputBase}
                    />
                  </label>

                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Prazo Limite (SLA)
                    <input
                      type="date"
                      value={dueAt}
                      onChange={(e) => setDueAt(e.target.value)}
                      className={inputBase}
                    />
                  </label>

                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Data de Conclusão {status === "completed" ? "*" : "(opcional)"}
                    <input
                      type="date"
                      required={status === "completed"}
                      disabled={status !== "completed"}
                      min={occurredAt}
                      value={completedAt}
                      onChange={(e) => setCompletedAt(e.target.value)}
                      className={inputBase}
                    />
                  </label>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Odômetro na Entrada (km)
                    <input
                      type="number"
                      min={0}
                      placeholder="Ex: 58420"
                      value={odometerKm}
                      onChange={(e) => setOdometerKm(e.target.value)}
                      className={inputBase}
                    />
                  </label>

                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Garantia do Serviço (dias)
                    <input
                      type="number"
                      min={0}
                      max={1095}
                      value={warrantyDays}
                      onChange={(e) => setWarrantyDays(e.target.value)}
                      className={inputBase}
                    />
                  </label>
                </div>
              </div>
            )}

            {/* STEP 3: ORÇAMENTO (PEÇAS & MÃO DE OBRA) */}
            {step === "budget" && (
              <div className="space-y-4">
                {/* Formulário de adição rápida de item */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-fleet-border dark:bg-fleet-base/60 space-y-3">
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Adicionar Peça ou Mão de Obra ao Orçamento
                  </p>
                  <div className="grid gap-2.5 sm:grid-cols-12">
                    <div className="sm:col-span-3">
                      <select
                        value={newItemKind}
                        onChange={(e) => setNewItemKind(e.target.value as "part" | "labor")}
                        className={inputBase}
                      >
                        <option value="part">Peça / Insumo</option>
                        <option value="labor">Mão de Obra</option>
                      </select>
                    </div>
                    <div className="sm:col-span-4">
                      <input
                        type="text"
                        placeholder="Descrição da peça ou serviço"
                        value={newItemDesc}
                        onChange={(e) => setNewItemDesc(e.target.value)}
                        className={inputBase}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        min={1}
                        step="0.5"
                        placeholder="Qtd"
                        value={newItemQty}
                        onChange={(e) => setNewItemQty(e.target.value)}
                        className={inputBase}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="Unit. (R$)"
                        value={newItemPrice}
                        onChange={(e) => setNewItemPrice(e.target.value)}
                        className={inputBase}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      type="text"
                      placeholder="Código/SKU opcional (ex: FLT-092)"
                      value={newItemCode}
                      onChange={(e) => setNewItemCode(e.target.value)}
                      className="h-8 w-56 rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-fleet-border dark:bg-fleet-surface dark:text-slate-200"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={addBudgetItem}
                      className="h-8 gap-1.5 rounded-xl bg-[#557c26] px-3.5 text-xs font-bold text-white hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d]"
                    >
                      <Icon name="plus" className="size-3.5" />
                      Incluir Item
                    </Button>
                  </div>
                </div>

                {/* Tabela de Itens */}
                {items.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500 dark:border-fleet-border dark:text-slate-400">
                    Nenhum item no orçamento ainda. Adicione peças e mão de obra acima ou selecione um modelo rápido na aba 1.
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-fleet-border">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 dark:bg-fleet-base dark:text-slate-400">
                        <tr>
                          <th className="px-3.5 py-2.5 font-semibold">Item / Descrição</th>
                          <th className="px-3 py-2.5 font-semibold">Tipo</th>
                          <th className="px-3 py-2.5 font-semibold text-right">Qtd</th>
                          <th className="px-3 py-2.5 font-semibold text-right">Unitário</th>
                          <th className="px-3 py-2.5 font-semibold text-right">Subtotal</th>
                          <th className="px-2 py-2.5" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-fleet-border">
                        {items.map((item) => (
                          <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-fleet-raised/40">
                            <td className="px-3.5 py-2.5">
                              <p className="font-semibold text-slate-800 dark:text-slate-100">{item.description}</p>
                              {item.code && (
                                <span className="font-mono text-[10px] text-slate-400">SKU: {item.code}</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  item.kind === "part"
                                    ? "bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300"
                                    : "bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300"
                                }`}
                              >
                                {item.kind === "part" ? "Peça" : "M.O."}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums">{item.quantity}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums">
                              {formatCurrencyBrl(item.unitPriceCents)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                              {formatCurrencyBrl(Math.round(item.quantity * item.unitPriceCents))}
                            </td>
                            <td className="px-2 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => removeBudgetItem(item.id)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                                aria-label="Remover item"
                              >
                                <Icon name="trash" className="size-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Resumo Financeiro */}
                <div className="grid grid-cols-3 gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-fleet-border dark:bg-fleet-base">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400">Subtotal Peças</span>
                    <p className="mt-0.5 text-sm font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                      {formatCurrencyBrl(totals.partsCents)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400">Subtotal Mão de Obra</span>
                    <p className="mt-0.5 text-sm font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                      {formatCurrencyBrl(totals.laborCents)}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] font-bold uppercase text-[#557c26] dark:text-[#c4f36b]">
                      Total Estimado
                    </span>
                    <p className="mt-0.5 text-base font-extrabold text-[#3d5a1c] dark:text-[#c4f36b] tabular-nums">
                      {formatCurrencyBrl(totals.totalCents)}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer fixo */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/80 px-6 py-3.5 dark:border-fleet-border dark:bg-fleet-base/80">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Total da OS:{" "}
              <strong className="font-extrabold text-slate-900 dark:text-[#c4f36b] tabular-nums">
                {formatCurrencyBrl(totals.totalCents)}
              </strong>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
                disabled={saving}
                className="h-9 rounded-xl px-4 text-xs font-semibold"
              >
                Cancelar
              </Button>
              {step !== "budget" ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setStep(step === "general" ? "execution" : "budget")}
                  className="h-9 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800 dark:bg-fleet-highlight dark:text-white dark:hover:bg-fleet-raised"
                >
                  Próxima Etapa &rarr;
                </Button>
              ) : null}
              <Button
                type="submit"
                size="sm"
                disabled={saving}
                className="h-9 rounded-xl bg-[#557c26] px-5 text-xs font-bold text-white shadow-md hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d]"
              >
                {saving
                  ? "Salvando OS..."
                  : editingRecord
                    ? "Salvar Alterações"
                    : "Emitir Ordem de Serviço"}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
