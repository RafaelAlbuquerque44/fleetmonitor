import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Icon } from "../../components/Icon";
import { Button } from "../../components/ui/button";
import type { Vehicle } from "../vehicles/types";
import { analyzeMaintenance, type InsightSeverity } from "./analytics";
import {
  createMaintenanceRecord,
  listMaintenanceRecords,
  updateMaintenanceRecord,
  type MaintenanceRecord,
  type MaintenanceRecordDraft,
  type MaintenanceRecordStatus,
} from "./api";
import { RecordPagination, useRecordPagination } from "./RecordPagination";
import {
  buildDefaultMeta,
  calculateOrderTotals,
  exportServiceOrderPdf,
  formatCurrencyBrl,
  formatOsCode,
  getSlaInfo,
  loadServiceOrderMetaMap,
  localTodayIso,
  OS_PRIORITY_META,
  OS_STATUS_META,
  OS_TYPE_LABELS,
  saveServiceOrderMetaMap,
  summarizePartsFromItems,
  type ServiceOrderMeta,
  type ServiceOrderPriority,
} from "./service-order-meta";
import { ServiceOrderDrawer } from "./ServiceOrderDrawer";
import { ServiceOrderModal } from "./ServiceOrderModal";

type Props = {
  vehicles: Vehicle[];
  readOnly: boolean;
  refreshKey: number;
  onChanged: () => void;
};

type ViewMode = "kanban" | "table" | "analytics";
type StatusFilter = "all" | "active" | "overdue" | MaintenanceRecordStatus;

const KANBAN_COLUMNS: MaintenanceRecordStatus[] = [
  "open",
  "waiting_part",
  "waiting_service",
  "in_progress",
  "completed",
];

const NEXT_STAGE: Partial<Record<MaintenanceRecordStatus, { next: MaintenanceRecordStatus; label: string }>> = {
  open: { next: "in_progress", label: "Iniciar →" },
  waiting_part: { next: "in_progress", label: "Retomar →" },
  waiting_service: { next: "in_progress", label: "Iniciar →" },
  in_progress: { next: "completed", label: "Concluir ✓" },
};

const severityStyles: Record<InsightSeverity, string> = {
  critical:
    "border-rose-200 bg-rose-50/80 text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300",
  warning:
    "border-amber-200 bg-amber-50/80 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300",
  info:
    "border-[#84ad45]/40 bg-[#c4f36b]/10 text-[#3d5a1c] dark:border-[#c4f36b]/30 dark:bg-[#c4f36b]/10 dark:text-[#c4f36b]",
};

const severityLabels: Record<InsightSeverity, string> = {
  critical: "Crítico",
  warning: "Atenção",
  info: "Informativo",
};

export function MaintenanceRecordsPanel({ vehicles, readOnly, refreshKey, onChanged }: Props) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [records, setRecords] = useState<MaintenanceRecord[]>([]);
  const [metaMap, setMetaMap] = useState<Record<number, ServiceOrderMeta>>(() => loadServiceOrderMetaMap());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingStatusId, setUpdatingStatusId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  // Filtros e visualizações
  const [viewMode, setViewMode] = useState<ViewMode>("kanban");
  const [search, setSearch] = useState(() => searchParams.get("vehiclePlate") ?? "");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [priorityFilter, setPriorityFilter] = useState<"all" | ServiceOrderPriority>("all");
  const [vehicleFilter, setVehicleFilter] = useState<string>("all");

  // Modal e Drawer
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<MaintenanceRecord | null>(null);
  const [selectedRecordId, setSelectedRecordId] = useState<number | null>(null);

  // Estado de Drag & Drop no Kanban de OS
  const [draggingOsId, setDraggingOsId] = useState<number | null>(null);
  const [dragOverOsCol, setDragOverOsCol] = useState<MaintenanceRecordStatus | null>(null);

  // Abre modal automaticamente caso ?openNewOs=1 seja passado pela Preventiva
  useEffect(() => {
    if (searchParams.get("openNewOs") === "1") {
      if (!readOnly) {
        setEditingRecord(null);
        setModalOpen(true);
      }
      const next = new URLSearchParams(searchParams);
      next.delete("openNewOs");
      setSearchParams(next, { replace: true });
    }
    const urlPlate = searchParams.get("vehiclePlate");
    if (urlPlate) {
      setSearch(urlPlate);
    }
  }, [searchParams, readOnly, setSearchParams]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      setMetaMap(loadServiceOrderMetaMap());
      try {
        const result = await listMaintenanceRecords();
        if (active) setRecords(result);
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Não foi possível carregar as Ordens de Serviço.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [refreshKey, refresh]);

  // Helper para obter metadados de qualquer OS (com fallback inteligente determinístico)
  const resolvedMetaById = useMemo(() => {
    const map: Record<number, ServiceOrderMeta> = {};
    for (const record of records) {
      map[record.id] = metaMap[record.id] ?? buildDefaultMeta(record);
    }
    return map;
  }, [records, metaMap]);

  function getMeta(record: MaintenanceRecord): ServiceOrderMeta {
    return resolvedMetaById[record.id] ?? buildDefaultMeta(record);
  }

  function persistMeta(recordId: number, meta: ServiceOrderMeta) {
    setMetaMap((prev) => {
      const next = { ...prev, [recordId]: meta };
      saveServiceOrderMetaMap(next);
      return next;
    });
  }

  const vehiclesById = useMemo(() => {
    const map = new Map<number, Vehicle>();
    for (const v of vehicles) map.set(v.id, v);
    return map;
  }, [vehicles]);

  const analysis = useMemo(() => analyzeMaintenance(records, localTodayIso()), [records]);

  // KPIs agregados
  const kpis = useMemo(() => {
    let activeCount = 0;
    let inProgressCount = 0;
    let overdueCount = 0;
    let totalCostCents = 0;
    let criticalActiveCount = 0;

    for (const record of records) {
      const meta = getMeta(record);
      const totals = calculateOrderTotals(meta.items);
      totalCostCents += totals.totalCents;

      if (record.status !== "completed") {
        activeCount += 1;
        if (meta.priority === "critical") criticalActiveCount += 1;
      }
      if (record.status === "in_progress") inProgressCount += 1;
      if (getSlaInfo(record).state === "overdue") overdueCount += 1;
    }

    return {
      activeCount,
      inProgressCount,
      overdueCount,
      totalCostCents,
      criticalActiveCount,
      mttrDays: analysis.averageResolutionDays,
    };
  }, [records, resolvedMetaById, analysis.averageResolutionDays]);

  // Filtragem completa
  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((record) => {
      const meta = getMeta(record);
      if (statusFilter === "active" && record.status === "completed") return false;
      if (statusFilter === "overdue" && getSlaInfo(record).state !== "overdue") return false;
      if (
        statusFilter !== "all" &&
        statusFilter !== "active" &&
        statusFilter !== "overdue" &&
        record.status !== statusFilter
      ) {
        return false;
      }
      if (priorityFilter !== "all" && meta.priority !== priorityFilter) return false;
      if (vehicleFilter !== "all" && String(record.vehicleId) !== vehicleFilter) return false;

      if (q) {
        const haystack = [
          formatOsCode(record.id),
          record.vehiclePlate,
          record.problem,
          record.responsible,
          record.partsUsed ?? "",
          meta.category,
          meta.workshop,
          OS_TYPE_LABELS[meta.type],
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [records, resolvedMetaById, search, statusFilter, priorityFilter, vehicleFilter]);

  const pagination = useRecordPagination(filteredRecords);

  // Análises visuais por categoria
  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { category: string; count: number; costCents: number }>();
    for (const record of records) {
      const meta = getMeta(record);
      const totals = calculateOrderTotals(meta.items);
      const existing = map.get(meta.category) ?? { category: meta.category, count: 0, costCents: 0 };
      existing.count += 1;
      existing.costCents += totals.totalCents;
      map.set(meta.category, existing);
    }
    return [...map.values()].sort((a, b) => b.costCents - a.costCents);
  }, [records, resolvedMetaById]);

  const vehicleCostMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const record of records) {
      const totals = calculateOrderTotals(getMeta(record).items);
      map.set(record.vehicleId, (map.get(record.vehicleId) ?? 0) + totals.totalCents);
    }
    return map;
  }, [records, resolvedMetaById]);

  const selectedRecord = useMemo(
    () => records.find((r) => r.id === selectedRecordId) ?? null,
    [records, selectedRecordId],
  );

  // Handlers de CRUD
  async function handleSaveOrder(draft: MaintenanceRecordDraft, meta: ServiceOrderMeta) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (editingRecord === null) {
        const created = await createMaintenanceRecord(draft);
        if (created?.id) {
          persistMeta(created.id, meta);
        }
        setNotice(`Ordem de Serviço ${created?.id ? formatOsCode(created.id) : ""} emitida com sucesso!`);
      } else {
        await updateMaintenanceRecord(editingRecord.id, draft);
        persistMeta(editingRecord.id, meta);
        setNotice(`${formatOsCode(editingRecord.id)} atualizada com sucesso!`);
      }
      setModalOpen(false);
      setEditingRecord(null);
      setRefresh((c) => c + 1);
      onChanged();
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickStatusChange(record: MaintenanceRecord, nextStatus: MaintenanceRecordStatus) {
    if (readOnly || updatingStatusId !== null) return;
    setUpdatingStatusId(record.id);
    setError(null);
    setNotice(null);
    try {
      const today = localTodayIso();
      const draft: MaintenanceRecordDraft = {
        vehicleId: record.vehicleId,
        problem: record.problem,
        responsible: record.responsible,
        dueAt: record.dueAt ? record.dueAt.slice(0, 10) : null,
        partsUsed: record.partsUsed,
        status: nextStatus,
        occurredAt: record.occurredAt.slice(0, 10),
        completedAt: nextStatus === "completed" ? today : null,
      };
      await updateMaintenanceRecord(record.id, draft);

      const currentMeta = getMeta(record);
      const updatedChecklist =
        nextStatus === "completed"
          ? currentMeta.checklist.map((step) => ({ ...step, done: true }))
          : currentMeta.checklist;

      persistMeta(record.id, {
        ...currentMeta,
        checklist: updatedChecklist,
        logs: [
          ...currentMeta.logs,
          {
            id: `log-st-${Date.now()}`,
            timestamp: new Date().toISOString(),
            author: "Gestão de Frotas",
            action: `Status alterado para "${OS_STATUS_META[nextStatus].label}"`,
            detail:
              nextStatus === "completed"
                ? "Veículo liberado como operacional e checklist finalizado."
                : undefined,
          },
        ],
      });

      setNotice(`${formatOsCode(record.id)} movida para "${OS_STATUS_META[nextStatus].label}".`);
      setRefresh((c) => c + 1);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível alterar o status da OS.");
    } finally {
      setUpdatingStatusId(null);
    }
  }

  async function handleUpdateMeta(recordId: number, updatedMeta: ServiceOrderMeta, syncParts = false) {
    persistMeta(recordId, updatedMeta);
    if (syncParts && !readOnly) {
      const target = records.find((r) => r.id === recordId);
      if (target) {
        try {
          await updateMaintenanceRecord(recordId, {
            vehicleId: target.vehicleId,
            problem: target.problem,
            responsible: target.responsible,
            dueAt: target.dueAt ? target.dueAt.slice(0, 10) : null,
            partsUsed: summarizePartsFromItems(updatedMeta.items),
            status: target.status,
            occurredAt: target.occurredAt.slice(0, 10),
            completedAt: target.completedAt ? target.completedAt.slice(0, 10) : null,
          });
          setRefresh((c) => c + 1);
          onChanged();
        } catch {
          // Mantém atualização local mesmo se houver erro transitório
        }
      }
    }
  }

  function openNewModal() {
    setEditingRecord(null);
    setModalOpen(true);
  }

  function openEditModal(record: MaintenanceRecord) {
    setEditingRecord(record);
    setModalOpen(true);
  }

  function clearFilters() {
    setSearch("");
    setStatusFilter("all");
    setPriorityFilter("all");
    setVehicleFilter("all");
    pagination.setPage(1);
    if (searchParams.has("vehiclePlate")) {
      const next = new URLSearchParams(searchParams);
      next.delete("vehiclePlate");
      setSearchParams(next, { replace: true });
    }
  }

  const hasActiveFilters =
    search.trim().length > 0 ||
    statusFilter !== "all" ||
    priorityFilter !== "all" ||
    vehicleFilter !== "all";

  return (
    <div className="space-y-5">
      {/* Alertas de Feedback */}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300"
        >
          <div className="flex items-center gap-2">
            <Icon name="alertTriangle" className="size-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="opacity-70 hover:opacity-100">
            <Icon name="close" className="size-3.5" />
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-[#84ad45]/40 bg-[#c4f36b]/15 px-4 py-3 text-xs font-semibold text-[#3d5a1c] dark:border-[#c4f36b]/30 dark:bg-[#c4f36b]/10 dark:text-[#c4f36b]"
        >
          <div className="flex items-center gap-2">
            <Icon name="checkCircle" className="size-4 shrink-0" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="opacity-70 hover:opacity-100">
            <Icon name="close" className="size-3.5" />
          </button>
        </div>
      )}

      {/* 5 KPIs Executivos da Central de OS */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === "active" ? "all" : "active")}
          className={`text-left rounded-2xl border p-4 transition-all hover:shadow-md ${
            statusFilter === "active"
              ? "border-[#557c26] bg-[#c4f36b]/10 dark:border-[#c4f36b] dark:bg-[#c4f36b]/10"
              : "border-slate-200/80 bg-white dark:border-fleet-border dark:bg-fleet-surface"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              OS Ativas
            </span>
            <div className="flex size-8 items-center justify-center rounded-xl bg-[#c4f36b]/15 text-[#557c26] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
              <Icon name="clipboard" className="size-4" />
            </div>
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
            {kpis.activeCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {kpis.criticalActiveCount > 0
              ? `${kpis.criticalActiveCount} prioridade crítica`
              : `${records.length} OS no total`}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === "in_progress" ? "all" : "in_progress")}
          className={`text-left rounded-2xl border p-4 transition-all hover:shadow-md ${
            statusFilter === "in_progress"
              ? "border-blue-500 bg-blue-50/50 dark:border-blue-400 dark:bg-blue-950/20"
              : "border-slate-200/80 bg-white dark:border-fleet-border dark:bg-fleet-surface"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Em Execução
            </span>
            <div className="flex size-8 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
              <Icon name="maintenance" className="size-4" />
            </div>
          </div>
          <p className="mt-2 text-2xl font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
            {kpis.inProgressCount}
          </p>
          <p className="mt-0.5 text-[11px] text-blue-600/80 dark:text-blue-400/80">
            Veículos no box agora
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === "overdue" ? "all" : "overdue")}
          className={`text-left rounded-2xl border p-4 transition-all hover:shadow-md ${
            kpis.overdueCount > 0
              ? "border-rose-300 bg-rose-50/40 dark:border-rose-900/60 dark:bg-rose-950/20"
              : "border-slate-200/80 bg-white dark:border-fleet-border dark:bg-fleet-surface"
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-[11px] font-bold uppercase tracking-wider ${
                kpis.overdueCount > 0
                  ? "text-rose-700 dark:text-rose-400"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              SLA Vencido
            </span>
            <div
              className={`flex size-8 items-center justify-center rounded-xl ${
                kpis.overdueCount > 0
                  ? "bg-rose-500/20 text-rose-600 dark:text-rose-400"
                  : "bg-slate-100 text-slate-500 dark:bg-fleet-highlight dark:text-slate-400"
              }`}
            >
              <Icon name="alertTriangle" className="size-4" />
            </div>
          </div>
          <p
            className={`mt-2 text-2xl font-extrabold tabular-nums ${
              kpis.overdueCount > 0
                ? "text-rose-700 dark:text-rose-300"
                : "text-slate-900 dark:text-white"
            }`}
          >
            {kpis.overdueCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {kpis.overdueCount > 0 ? "Ação imediata necessária" : "Todos os prazos em dia"}
          </p>
        </button>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-fleet-border dark:bg-fleet-surface shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Custo Acumulado
            </span>
            <div className="flex size-8 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:bg-[#c4f36b]/15 dark:text-[#c4f36b]">
              <Icon name="chart" className="size-4" />
            </div>
          </div>
          <p className="mt-2 text-xl font-extrabold text-slate-900 dark:text-white tabular-nums truncate">
            {formatCurrencyBrl(kpis.totalCostCents)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#557c26] dark:text-[#c4f36b]">
            Peças + Mão de obra
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-fleet-border dark:bg-fleet-surface shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              MTTR Médio
            </span>
            <div className="flex size-8 items-center justify-center rounded-xl bg-purple-500/10 text-purple-600 dark:bg-purple-500/20 dark:text-purple-400">
              <Icon name="gauge" className="size-4" />
            </div>
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
            {kpis.mttrDays === null
              ? "—"
              : `${kpis.mttrDays.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}d`}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Tempo médio de resolução
          </p>
        </div>
      </div>

      {/* Barra de Comando, Filtros e Seletor de Modo */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-fleet-border dark:bg-fleet-surface shadow-xs space-y-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Modo de Visualização */}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 text-xs font-semibold dark:border-fleet-border dark:bg-fleet-base">
            {[
              { id: "kanban" as const, label: "Quadro Kanban", icon: "columns" as const },
              { id: "table" as const, label: "Tabela Operacional", icon: "list" as const },
              { id: "analytics" as const, label: "Inteligência & Histórico", icon: "chart" as const },
            ].map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setViewMode(mode.id)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  viewMode === mode.id
                    ? "bg-white text-slate-900 shadow-xs font-bold dark:bg-fleet-highlight dark:text-[#c4f36b]"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                <Icon name={mode.icon} className="size-3.5" />
                <span>{mode.label}</span>
              </button>
            ))}
          </div>

          {/* Ação Principal */}
          <div className="flex flex-wrap items-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-50 dark:border-fleet-border dark:text-slate-400 dark:hover:bg-fleet-raised"
              >
                Limpar filtros
              </button>
            )}
            {!readOnly && (
              <Button
                type="button"
                size="sm"
                onClick={openNewModal}
                className="h-9 gap-1.5 rounded-xl bg-[#557c26] px-4 text-xs font-bold text-white shadow-md hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d] dark:shadow-[0_0_20px_rgba(196,243,107,0.2)]"
              >
                <Icon name="plus" className="size-3.5" />
                Nova Ordem de Serviço
              </Button>
            )}
          </div>
        </div>

        {/* Linha de Busca + Selects */}
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
          <div className="relative lg:col-span-5">
            <Icon
              name="search"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
            />
            <input
              type="search"
              placeholder="Buscar por OS-000X, placa, problema, peça, oficina..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-3 text-xs text-slate-900 outline-none transition focus:border-[#557c26] focus:bg-white dark:border-fleet-border dark:bg-fleet-base dark:text-slate-100 dark:focus:border-[#c4f36b] dark:focus:bg-fleet-surface"
            />
          </div>

          <select
            aria-label="Filtrar por status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="h-9 rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-xs font-semibold text-slate-700 outline-none dark:border-fleet-border dark:bg-fleet-base dark:text-slate-200 lg:col-span-2"
          >
            <option value="all">Todos os status</option>
            <option value="active">Somente ativas</option>
            <option value="overdue">SLA atrasado</option>
            <option value="open">Abertas</option>
            <option value="waiting_part">Aguardando peça</option>
            <option value="waiting_service">Aguardando serviço</option>
            <option value="in_progress">Em andamento</option>
            <option value="completed">Concluídas</option>
          </select>

          <select
            aria-label="Filtrar por prioridade"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as "all" | ServiceOrderPriority)}
            className="h-9 rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-xs font-semibold text-slate-700 outline-none dark:border-fleet-border dark:bg-fleet-base dark:text-slate-200 lg:col-span-2"
          >
            <option value="all">Todas prioridades</option>
            <option value="critical">Crítica</option>
            <option value="high">Alta</option>
            <option value="medium">Média</option>
            <option value="low">Baixa</option>
          </select>

          <select
            aria-label="Filtrar por veículo"
            value={vehicleFilter}
            onChange={(e) => setVehicleFilter(e.target.value)}
            className="h-9 rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-xs font-semibold text-slate-700 outline-none dark:border-fleet-border dark:bg-fleet-base dark:text-slate-200 lg:col-span-3"
          >
            <option value="all">Todos os veículos ({vehicles.length})</option>
            {vehicles.map((v) => (
              <option key={v.id} value={String(v.id)}>
                {v.plate} · {v.make} {v.model}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Estado de Carregamento / Vazio */}
      {loading ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white py-14 dark:border-fleet-border dark:bg-fleet-surface">
          <Icon name="refresh" className="size-7 animate-spin text-[#557c26] dark:text-[#c4f36b]" />
          <p className="mt-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
            Sincronizando central de Ordens de Serviço...
          </p>
        </div>
      ) : (
        <>
          {/* MODO 1: QUADRO KANBAN (5 COLUNAS INTERATIVAS COM DRAG & DROP) */}
          {viewMode === "kanban" && (
            <div className="space-y-3">
              {!readOnly && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/70 bg-slate-50/70 px-3.5 py-2 text-[11px] text-slate-600 dark:border-fleet-border dark:bg-fleet-surface/60 dark:text-slate-400">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex size-5 items-center justify-center rounded-md bg-[#c4f36b]/25 text-[#3d5a1c] dark:text-[#c4f36b]">
                      <Icon name="columns" className="size-3" />
                    </span>
                    <span>
                      <strong className="font-bold text-slate-800 dark:text-slate-200">Kanban Interativo:</strong>{" "}
                      arraste qualquer Ordem de Serviço entre colunas para alterar seu status ou clique no card para inspeção 360°.
                    </span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
                {KANBAN_COLUMNS.map((colStatus) => {
                  const colMeta = OS_STATUS_META[colStatus];
                  const colItems = filteredRecords.filter((r) => r.status === colStatus);
                  const draggedRecord = draggingOsId !== null ? records.find((r) => r.id === draggingOsId) : null;
                  const isTarget =
                    draggedRecord !== null &&
                    draggedRecord !== undefined &&
                    draggedRecord.status !== colStatus &&
                    dragOverOsCol === colStatus;
                  const isValidDest =
                    draggedRecord !== null &&
                    draggedRecord !== undefined &&
                    draggedRecord.status !== colStatus;

                  return (
                    <div
                      key={colStatus}
                      onDragOver={(e) => {
                        if (!isValidDest) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (dragOverOsCol !== colStatus) setDragOverOsCol(colStatus);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          setDragOverOsCol((cur) => (cur === colStatus ? null : cur));
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverOsCol(null);
                        if (draggedRecord && draggedRecord.status !== colStatus) {
                          void handleQuickStatusChange(draggedRecord, colStatus);
                        }
                        setDraggingOsId(null);
                      }}
                      className={`flex min-h-[300px] flex-col rounded-2xl border p-3.5 transition-all duration-200 ${colMeta.columnAccent} ${
                        isTarget
                          ? "ring-2 ring-[#557c26] dark:ring-[#c4f36b] scale-[1.01]"
                          : isValidDest
                            ? "border-dashed"
                            : ""
                      }`}
                    >
                      <div className="flex items-center justify-between pb-3 border-b border-slate-200/70 dark:border-fleet-border">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`size-2 shrink-0 rounded-full ${colMeta.dotClass}`} />
                          <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">
                            {colMeta.shortLabel}
                          </span>
                        </div>
                        <span className="rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-extrabold text-slate-700 shadow-2xs dark:bg-fleet-base dark:text-slate-200 tabular-nums">
                          {colItems.length}
                        </span>
                      </div>

                      {isTarget && (
                        <div className="mt-2.5 rounded-xl border border-dashed border-[#557c26] bg-[#c4f36b]/20 px-2.5 py-1.5 text-center text-[11px] font-bold text-[#3d5a1c] dark:border-[#c4f36b] dark:text-[#c4f36b]">
                          Solte para mover para &ldquo;{colMeta.shortLabel}&rdquo;
                        </div>
                      )}

                      <div className="mt-3 flex-1 space-y-3">
                        {colItems.length === 0 ? (
                          <div className="rounded-xl border border-dashed border-slate-200/80 py-8 text-center text-[11px] text-slate-400 dark:border-fleet-border">
                            Nenhuma OS nesta etapa
                          </div>
                        ) : (
                          colItems.map((record) => {
                            const meta = getMeta(record);
                            const priority = OS_PRIORITY_META[meta.priority];
                            const sla = getSlaInfo(record);
                            const totals = calculateOrderTotals(meta.items);
                            const doneSteps = meta.checklist.filter((s) => s.done).length;
                            const pct =
                              meta.checklist.length > 0
                                ? Math.round((doneSteps / meta.checklist.length) * 100)
                                : 0;
                            const quickAdvance = NEXT_STAGE[record.status];
                            const isBeingDragged = draggingOsId === record.id;

                            return (
                              <article
                                key={record.id}
                                draggable={!readOnly && updatingStatusId === null}
                                onDragStart={(e) => {
                                  if (readOnly || updatingStatusId !== null) {
                                    e.preventDefault();
                                    return;
                                  }
                                  setDraggingOsId(record.id);
                                  e.dataTransfer.effectAllowed = "move";
                                  e.dataTransfer.setData("text/plain", String(record.id));
                                }}
                                onDragEnd={() => {
                                  setDraggingOsId(null);
                                  setDragOverOsCol(null);
                                }}
                                onClick={() => setSelectedRecordId(record.id)}
                                className={`group rounded-xl border border-l-4 border-slate-200/90 ${priority.borderClass} bg-white p-3.5 shadow-xs transition-all dark:border-fleet-border dark:bg-fleet-raised ${
                                  !readOnly ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
                                } ${
                                  isBeingDragged
                                    ? "opacity-45 scale-[0.97] ring-2 ring-[#c4f36b]"
                                    : "hover:-translate-y-0.5 hover:shadow-md"
                                }`}
                              >
                                {/* Topo: Código + Placa + Prioridade */}
                                <div className="flex items-center justify-between gap-1.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono text-[10px] font-extrabold text-slate-500 dark:text-slate-400">
                                      {formatOsCode(record.id)}
                                    </span>
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-800 border border-slate-200 dark:bg-fleet-base dark:text-slate-100 dark:border-slate-700">
                                      {record.vehiclePlate}
                                    </span>
                                  </div>
                                  <span
                                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${priority.badgeClass}`}
                                  >
                                    {priority.label}
                                  </span>
                                </div>

                                {/* Diagnóstico */}
                                <p className="mt-2 line-clamp-2 text-xs font-bold text-slate-800 dark:text-slate-100 leading-snug">
                                  {record.problem}
                                </p>

                                {/* Tags Categoria + SLA */}
                                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-fleet-base dark:text-slate-300">
                                    {meta.category}
                                  </span>
                                  <span className={`rounded-md px-1.5 py-0.5 text-[10px] ${sla.badgeClass}`}>
                                    {sla.label}
                                  </span>
                                </div>

                                {/* Progresso do Checklist Técnico */}
                                <div className="mt-2.5">
                                  <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                                    <span>Checklist técnico</span>
                                    <span className="font-bold tabular-nums">{pct}%</span>
                                  </div>
                                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-fleet-base">
                                    <div
                                      className="h-full rounded-full bg-gradient-to-r from-[#557c26] to-[#c4f36b]"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </div>

                                {/* Rodapé: Custo + Ação 1-Clique */}
                                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-fleet-border">
                                  <span className="text-[11px] font-extrabold text-slate-800 dark:text-[#c4f36b] tabular-nums">
                                    {formatCurrencyBrl(totals.totalCents)}
                                  </span>
                                  {!readOnly && quickAdvance ? (
                                    <button
                                      type="button"
                                      disabled={updatingStatusId === record.id}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void handleQuickStatusChange(record, quickAdvance.next);
                                      }}
                                      className="rounded-lg bg-[#c4f36b]/20 px-2 py-1 text-[10px] font-extrabold text-[#3d5a1c] transition hover:bg-[#c4f36b]/40 disabled:opacity-50 dark:text-[#c4f36b]"
                                    >
                                      {updatingStatusId === record.id ? "..." : quickAdvance.label}
                                    </button>
                                  ) : (
                                    <span className="text-[10px] font-semibold text-slate-400 group-hover:text-[#557c26] dark:group-hover:text-[#c4f36b]">
                                      Detalhes &rarr;
                                    </span>
                                  )}
                                </div>
                              </article>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* MODO 2: TABELA OPERACIONAL COMPLETA */}
          {viewMode === "table" && (
            <div className="rounded-2xl border border-slate-200/80 bg-white dark:border-fleet-border dark:bg-fleet-surface shadow-xs overflow-hidden">
              {filteredRecords.length === 0 ? (
                <div className="py-14 text-center text-xs text-slate-400">
                  Nenhuma Ordem de Serviço encontrada com os filtros aplicados.
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[60rem] text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-fleet-border dark:bg-fleet-base/80 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3">OS / Veículo</th>
                          <th className="px-4 py-3">Diagnóstico & Categoria</th>
                          <th className="px-4 py-3">Prioridade</th>
                          <th className="px-4 py-3">Status & SLA</th>
                          <th className="px-4 py-3">Responsável</th>
                          <th className="px-4 py-3">Checklist</th>
                          <th className="px-4 py-3 text-right">Custo Total</th>
                          <th className="px-4 py-3 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-fleet-border">
                        {pagination.items.map((record) => {
                          const meta = getMeta(record);
                          const priority = OS_PRIORITY_META[meta.priority];
                          const statusInfo = OS_STATUS_META[record.status];
                          const sla = getSlaInfo(record);
                          const totals = calculateOrderTotals(meta.items);
                          const doneSteps = meta.checklist.filter((s) => s.done).length;
                          const pct =
                            meta.checklist.length > 0
                              ? Math.round((doneSteps / meta.checklist.length) * 100)
                              : 0;
                          const vehicle = vehiclesById.get(record.vehicleId);

                          return (
                            <tr
                              key={record.id}
                              onClick={() => setSelectedRecordId(record.id)}
                              className="cursor-pointer transition hover:bg-slate-50/80 dark:hover:bg-fleet-raised/50"
                            >
                              <td className="px-4 py-3.5 whitespace-nowrap">
                                <div className="font-mono text-[11px] font-extrabold text-[#557c26] dark:text-[#c4f36b]">
                                  {formatOsCode(record.id)}
                                </div>
                                <div className="mt-0.5 flex items-center gap-1.5">
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-800 dark:bg-fleet-base dark:text-slate-100">
                                    {record.vehiclePlate}
                                  </span>
                                  {vehicle && (
                                    <span className="text-[11px] text-slate-400 truncate max-w-[110px]">
                                      {vehicle.model}
                                    </span>
                                  )}
                                </div>
                              </td>

                              <td className="px-4 py-3.5 max-w-[260px]">
                                <p className="font-bold text-slate-800 dark:text-slate-100 line-clamp-1">
                                  {record.problem}
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-400">
                                  {meta.category} · {OS_TYPE_LABELS[meta.type]}
                                </p>
                              </td>

                              <td className="px-4 py-3.5 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${priority.badgeClass}`}
                                >
                                  <span className={`size-1.5 rounded-full ${priority.dotClass}`} />
                                  {priority.label}
                                </span>
                              </td>

                              <td className="px-4 py-3.5 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${statusInfo.badgeClass}`}
                                >
                                  <span className={`size-1.5 rounded-full ${statusInfo.dotClass}`} />
                                  {statusInfo.shortLabel}
                                </span>
                                <div className="mt-1">
                                  <span className={`rounded px-1.5 py-0.5 text-[10px] ${sla.badgeClass}`}>
                                    {sla.label}
                                  </span>
                                </div>
                              </td>

                              <td className="px-4 py-3.5">
                                <p className="font-semibold text-slate-700 dark:text-slate-200 truncate max-w-[150px]">
                                  {record.responsible}
                                </p>
                                <p className="text-[10px] text-slate-400">
                                  Abertura: {new Date(`${record.occurredAt.slice(0, 10)}T00:00:00`).toLocaleDateString("pt-BR")}
                                </p>
                              </td>

                              <td className="px-4 py-3.5 w-28">
                                <div className="flex items-center justify-between text-[10px] text-slate-500 mb-1">
                                  <span>{doneSteps}/{meta.checklist.length}</span>
                                  <span className="font-bold">{pct}%</span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-fleet-base">
                                  <div
                                    className="h-full rounded-full bg-gradient-to-r from-[#557c26] to-[#c4f36b]"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </td>

                              <td className="px-4 py-3.5 text-right whitespace-nowrap">
                                <p className="font-extrabold text-slate-900 dark:text-[#c4f36b] tabular-nums">
                                  {formatCurrencyBrl(totals.totalCents)}
                                </p>
                                <p className="text-[10px] text-slate-400">
                                  {meta.items.length} {meta.items.length === 1 ? "item" : "itens"}
                                </p>
                              </td>

                              <td className="px-4 py-3.5 text-right whitespace-nowrap">
                                <div
                                  className="inline-flex items-center gap-1"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    title="Inspecionar OS 360°"
                                    onClick={() => setSelectedRecordId(record.id)}
                                    className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-fleet-border dark:text-slate-300 dark:hover:bg-fleet-raised"
                                  >
                                    <Icon name="eye" className="size-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Baixar PDF da OS"
                                    onClick={() => {
                                      void exportServiceOrderPdf(record, meta, vehicle).catch((cause) => {
                                        setError(
                                          cause instanceof Error
                                            ? cause.message
                                            : "Não foi possível gerar o PDF da Ordem de Serviço.",
                                        );
                                      });
                                    }}
                                    className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-fleet-border dark:text-slate-300 dark:hover:bg-fleet-raised"
                                  >
                                    <Icon name="download" className="size-3.5" />
                                  </button>
                                  {!readOnly && (
                                    <button
                                      type="button"
                                      title="Editar OS"
                                      onClick={() => openEditModal(record)}
                                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-fleet-border dark:text-slate-200 dark:hover:bg-fleet-raised"
                                    >
                                      Editar
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {pagination.totalPages > 1 && (
                    <div className="border-t border-slate-100 px-4 py-3 dark:border-fleet-border">
                      <RecordPagination
                        label="ordens de serviço"
                        page={pagination.page}
                        totalPages={pagination.totalPages}
                        onPageChange={pagination.setPage}
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* MODO 3: INTELIGÊNCIA, CUSTOS POR SISTEMA & HISTÓRICO */}
          {viewMode === "analytics" && (
            <div className="space-y-5">
              <div className="grid gap-5 lg:grid-cols-2">
                {/* Gráfico de Custos por Sistema/Categoria */}
                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-fleet-border dark:bg-fleet-surface shadow-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-fleet-border">
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                        Investimento por Sistema Veicular
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Distribuição de custos (Peças + M.O.) por categoria técnica
                      </p>
                    </div>
                    <span className="rounded-full bg-[#c4f36b]/20 px-2.5 py-0.5 text-[11px] font-bold text-[#3d5a1c] dark:text-[#c4f36b]">
                      {formatCurrencyBrl(kpis.totalCostCents)}
                    </span>
                  </div>

                  {categoryBreakdown.length === 0 ? (
                    <p className="py-10 text-center text-xs text-slate-400">Sem dados de OS registrados.</p>
                  ) : (
                    <div className="mt-4 space-y-3.5">
                      {categoryBreakdown.map((item) => {
                        const maxCents = categoryBreakdown[0]?.costCents || 1;
                        const pct = Math.max(8, Math.round((item.costCents / maxCents) * 100));
                        return (
                          <div key={item.category}>
                            <div className="flex items-center justify-between text-xs mb-1">
                              <span className="font-bold text-slate-700 dark:text-slate-200">
                                {item.category}{" "}
                                <span className="font-normal text-slate-400">({item.count} OS)</span>
                              </span>
                              <span className="font-extrabold text-[#557c26] dark:text-[#c4f36b] tabular-nums">
                                {formatCurrencyBrl(item.costCents)}
                              </span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-fleet-base">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-[#557c26] to-[#c4f36b]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Alertas & Recomendações Automáticas (RF 09) */}
                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-fleet-border dark:bg-fleet-surface shadow-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-fleet-border">
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                        Diagnósticos & Recomendações Automáticas
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Detecção de recorrências, atrasos de SLA e gargalos de peças
                      </p>
                    </div>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-fleet-highlight dark:text-slate-300">
                      {analysis.insights.length} alertas
                    </span>
                  </div>

                  {analysis.insights.length === 0 ? (
                    <div className="mt-4 rounded-xl border border-[#84ad45]/40 bg-[#c4f36b]/10 p-4 text-xs font-semibold text-[#3d5a1c] dark:text-[#c4f36b]">
                      Excelente! Todos os prazos estão sob controle e não há falhas recorrentes detectadas.
                    </div>
                  ) : (
                    <ul className="mt-4 max-h-64 space-y-2.5 overflow-y-auto pr-1">
                      {analysis.insights.slice(0, 8).map((insight) => (
                        <li
                          key={insight.id}
                          className={`rounded-xl border px-3.5 py-2.5 text-xs ${severityStyles[insight.severity]}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-extrabold">
                              {insight.vehiclePlate} · {insight.title}
                            </span>
                            <span className="rounded-full bg-black/10 px-2 py-0.5 text-[10px] font-bold dark:bg-white/10">
                              {severityLabels[insight.severity]}
                            </span>
                          </div>
                          <p className="mt-1 leading-relaxed opacity-90">{insight.detail}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              {/* Histórico Consolidado por Veículo */}
              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-fleet-border dark:bg-fleet-surface shadow-xs">
                <div className="mb-3">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Prontuário Consolidado por Veículo
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Histórico completo de intervenções, peças aplicadas, tempo médio de resolução e custo total por placa.
                  </p>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-fleet-border">
                  <table className="w-full min-w-[42rem] text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 dark:bg-fleet-base dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5 font-bold">Veículo</th>
                        <th className="px-4 py-2.5 font-bold">Total OS</th>
                        <th className="px-4 py-2.5 font-bold">Ativas</th>
                        <th className="px-4 py-2.5 font-bold">Última OS</th>
                        <th className="px-4 py-2.5 font-bold">Resolução Média</th>
                        <th className="px-4 py-2.5 font-bold">Custo Acumulado</th>
                        <th className="px-4 py-2.5 font-bold">Peças Aplicadas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-fleet-border">
                      {analysis.history.map((item) => (
                        <tr key={item.vehicleId} className="hover:bg-slate-50/70 dark:hover:bg-fleet-raised/40">
                          <td className="px-4 py-3 font-mono font-extrabold text-slate-800 dark:text-slate-100">
                            {item.vehiclePlate}
                          </td>
                          <td className="px-4 py-3 font-bold tabular-nums">{item.total}</td>
                          <td className="px-4 py-3 tabular-nums">
                            {item.open > 0 ? (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                                {item.open} aberta(s)
                              </span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>
                          <td className="px-4 py-3 tabular-nums">
                            {new Date(`${item.lastOccurredAt.slice(0, 10)}T00:00:00`).toLocaleDateString("pt-BR")}
                          </td>
                          <td className="px-4 py-3 tabular-nums">
                            {item.averageResolutionDays === null
                              ? "—"
                              : `${item.averageResolutionDays.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} dia(s)`}
                          </td>
                          <td className="px-4 py-3 font-extrabold text-[#557c26] dark:text-[#c4f36b] tabular-nums">
                            {formatCurrencyBrl(vehicleCostMap.get(item.vehicleId) ?? 0)}
                          </td>
                          <td className="px-4 py-3 text-slate-500 dark:text-slate-400 max-w-[260px] truncate">
                            {item.parts.length === 0 ? "—" : item.parts.join(", ")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </>
      )}

      {/* Modal Completo de Criação / Edição de OS */}
      <ServiceOrderModal
        open={modalOpen}
        editingRecord={editingRecord}
        editingMeta={editingRecord ? getMeta(editingRecord) : null}
        vehicles={vehicles}
        defaultVehicleId={
          vehicleFilter !== "all"
            ? Number(vehicleFilter)
            : vehicles.find((v) => v.plate.toLowerCase() === search.trim().toLowerCase())?.id
        }
        saving={saving}
        onClose={() => {
          setModalOpen(false);
          setEditingRecord(null);
        }}
        onSubmit={handleSaveOrder}
      />

      {/* Drawer Lateral 360° de Inspeção da OS */}
      <ServiceOrderDrawer
        record={selectedRecord}
        meta={selectedRecord ? getMeta(selectedRecord) : null}
        vehicle={selectedRecord ? vehiclesById.get(selectedRecord.vehicleId) : undefined}
        readOnly={readOnly}
        updatingStatus={selectedRecord !== null && updatingStatusId === selectedRecord.id}
        onClose={() => setSelectedRecordId(null)}
        onEdit={(record) => {
          setSelectedRecordId(null);
          openEditModal(record);
        }}
        onQuickStatusChange={handleQuickStatusChange}
        onUpdateMeta={handleUpdateMeta}
      />
    </div>
  );
}
