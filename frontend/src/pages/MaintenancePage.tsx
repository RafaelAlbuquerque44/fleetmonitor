import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { Icon, type IconName } from "../components/Icon";
import { Button } from "../components/ui/button";
import { useCurrentUser } from "../features/auth/useCurrentUser";
import { listDrivers } from "../features/drivers/api";
import type { Driver } from "../features/drivers/types";
import {
  getPreventiveMaintenance,
  serviceLabels,
  type PreventiveMaintenanceData,
  type PreventiveServiceType,
} from "../features/maintenance/api";
import { MaintenanceModals } from "../features/maintenance/MaintenanceModals";
import { PreventiveKanbanBoard } from "../features/maintenance/PreventiveKanbanBoard";
import { FleetAppShell } from "../features/navigation/FleetAppShell";
import { FleetRecords, type MaintenanceTab } from "../features/fleet-records/FleetRecords";
import { listVehicles } from "../features/vehicles/api";
import type { Vehicle } from "../features/vehicles/types";
import { PREVENTIVE_OIL_CHANGE_INTERVAL_KM } from "../lib/constants";

function localDateValue(daysFromNow = 0) {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

function daysUntil(date: string) {
  const today = Date.parse(`${localDateValue()}T00:00:00Z`);
  const dueDate = Date.parse(`${date}T00:00:00Z`);
  return Math.round((dueDate - today) / (24 * 60 * 60 * 1000));
}

function formatKm(value: number | null) {
  return value === null ? "—" : `${value.toLocaleString("pt-BR")} km`;
}

const fieldClass =
  "mt-1 w-full rounded-lg border border-[#dce3da] bg-white px-3 py-2.5 text-sm text-[#17221c] dark:border-fleet-border dark:bg-fleet-base dark:text-[#eff4ef]";

const tabs: { id: MaintenanceTab; label: string; icon: IconName; description: string }[] = [
  { id: "preventive", label: "Preventiva (Kanban)", icon: "calendar", description: "Revisões programadas e avisos" },
  { id: "fuel", label: "Abastecimentos", icon: "fuel", description: "Consumo e histórico km/L" },
  { id: "maintenance", label: "Ordens de Serviço", icon: "clipboard", description: "Ocorrências, serviços e custos" },
  { id: "tires", label: "Controle de Pneus", icon: "tire", description: "Desgaste, vida útil e rodagem" },
  { id: "checklists", label: "Checklists", icon: "checkSquare", description: "Inspeções e conformidade" },
];

export function MaintenancePage() {
  const { user } = useCurrentUser();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlTab = searchParams.get("tab");
  const activeTab: MaintenanceTab =
    urlTab === "fuel" || urlTab === "maintenance" || urlTab === "tires" || urlTab === "preventive" || urlTab === "checklists"
      ? urlTab
      : "preventive";

  const handleTabChange = (tab: MaintenanceTab) => {
    setSearchParams({ tab });
  };
  const [viewMode, setViewMode] = useState<"kanban" | "split">("kanban");
  const [data, setData] = useState<PreventiveMaintenanceData | null>(null);
  const [allVehicles, setAllVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  // Controle de Modais de Ação Rápida
  const [activeModal, setActiveModal] = useState<"reading" | "plan" | "service" | null>(null);
  const [serviceContext, setServiceContext] = useState<{
    vehicleId: number;
    serviceType: PreventiveServiceType;
  } | null>(null);

  const openServiceModal = (ctx: { vehicleId: number; serviceType: PreventiveServiceType } | null = null) => {
    setServiceContext(ctx);
    setActiveModal("service");
  };

  const refresh = useCallback(() => setRefreshKey((current) => current + 1), []);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [maintenance, driverResult, vehicleResult] = await Promise.all([
          getPreventiveMaintenance(),
          listDrivers(1, 100, "", "active"),
          listVehicles(1, 100, "", "all").catch(() => ({ items: [], total: 0 })),
        ]);
        if (!active) return;
        setData(maintenance);
        setDrivers(driverResult.items);
        setAllVehicles(vehicleResult.items);
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Não foi possível carregar a manutenção.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const duePlans = useMemo(() => {
    if (!data) return [];
    return data.plans.map((plan) => {
      const vehicle = data.vehicles.find((item) => item.id === plan.vehicleId);
      const daysRemaining = daysUntil(plan.nextServiceAt);
      return {
        ...plan,
        vehicleMake: vehicle?.make ?? "",
        vehicleModel: vehicle?.model ?? "",
        daysRemaining,
      };
    });
  }, [data]);

  const lateCount = duePlans.filter((plan) => plan.status === "scheduled" && plan.daysRemaining < 0).length;
  const activePlansCount = duePlans.filter((plan) => plan.status !== "completed").length;

  const vehicleOdometerMap = useMemo(() => {
    const map = new Map<number, number | null>();
    for (const v of data?.vehicles ?? []) {
      map.set(v.id, v.currentOdometerKm);
    }
    return map;
  }, [data]);

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const nextIndex = event.key === "ArrowRight" ? (currentIndex + 1) % buttons.length
      : event.key === "ArrowLeft" ? (currentIndex - 1 + buttons.length) % buttons.length
        : event.key === "Home" ? 0
          : event.key === "End" ? buttons.length - 1
            : -1;
    if (nextIndex < 0) return;
    event.preventDefault();
    buttons[nextIndex]?.focus();
    buttons[nextIndex]?.click();
  }

  const shellSection =
    activeTab === "fuel"
      ? "fuel"
      : activeTab === "tires"
        ? "tires"
        : activeTab === "checklists"
          ? "checklists"
          : activeTab === "maintenance"
            ? "service_orders"
            : "preventive";

  const pageTitle =
    activeTab === "fuel"
      ? "Abastecimentos"
      : activeTab === "tires"
        ? "Pneus"
        : activeTab === "checklists"
          ? "Checklists"
          : activeTab === "maintenance"
            ? "Ordens de Serviço"
            : "Manutenção Preventiva";

  return (
    <FleetAppShell active={shellSection} title={pageTitle}>
      <section className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10 lg:px-10">
        {/* Modern Header Section */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#84ad45]/40 bg-[#c4f36b]/15 px-3 py-1 text-xs font-semibold text-[#3d5a1c] dark:border-[#c4f36b]/30 dark:bg-[#c4f36b]/10 dark:text-[#c4f36b] mb-2">
              <span className="size-1.5 rounded-full bg-[#557c26] dark:bg-[#c4f36b] animate-pulse dark:shadow-[0_0_8px_#c4f36b]" />
              CENTRO OPERACIONAL DE MANUTENÇÃO
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              Manutenção & Registros da Frota
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-2xl">
              Gestão integrada de revisões preventivas, abastecimentos, ordens de serviço, desgaste de pneus e checklists.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={refresh}
              disabled={loading}
              className="h-9 gap-1.5 rounded-xl border-slate-200 dark:border-fleet-border text-xs font-semibold shadow-xs hover:bg-slate-100 dark:hover:bg-fleet-raised transition-all"
            >
              <Icon name="refresh" className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
              Atualizar
            </Button>

            {!user?.readOnly && data && (
              <>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setActiveModal("reading")}
                  className="h-9 gap-1.5 rounded-xl bg-[#557c26] hover:bg-[#43641c] text-white dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d] px-3.5 text-xs font-bold shadow-md dark:shadow-[0_0_20px_rgba(196,243,107,0.25)] active:scale-95 transition-all"
                >
                  <Icon name="gauge" className="size-3.5" />
                  Registrar KM
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setActiveModal("plan")}
                  className="h-9 gap-1.5 rounded-xl border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 dark:border-fleet-border dark:bg-fleet-raised dark:text-slate-200 dark:hover:bg-fleet-highlight transition-all"
                >
                  <Icon name="calendar" className="size-3.5" />
                  Novo Lembrete
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openServiceModal(null)}
                  className="h-9 gap-1.5 rounded-xl border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 dark:border-fleet-border dark:bg-fleet-raised dark:text-slate-200 dark:hover:bg-fleet-highlight transition-all"
                >
                  <Icon name="clipboard" className="size-3.5" />
                  Registrar Serviço
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Modern Segmented Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Áreas de manutenção e registros"
          onKeyDown={handleTabKeyDown}
          className="mt-6 flex flex-wrap gap-1.5 rounded-2xl border border-slate-200/80 bg-slate-100/80 p-1.5 dark:border-fleet-border dark:bg-fleet-surface/80 backdrop-blur-md"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`fleet-records-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={`fleet-records-panel-${tab.id}`}
                tabIndex={isActive ? 0 : -1}
                onClick={() => handleTabChange(tab.id)}
                className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-all duration-200 ${
                  isActive
                    ? "bg-white text-[#3d5a1c] shadow-sm border border-slate-200/60 dark:bg-[#c4f36b] dark:text-[#17221c] dark:shadow-[0_0_20px_rgba(196,243,107,0.2)] font-bold"
                    : "text-slate-600 hover:text-slate-900 hover:bg-white/50 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-fleet-raised/50"
                }`}
              >
                <Icon
                  name={tab.icon}
                  className={`size-4 shrink-0 transition-transform ${isActive ? "scale-110 text-[#557c26] dark:text-[#17221c]" : "text-slate-400"}`}
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {error && (
          <p role="alert" className="mt-5 rounded-2xl border border-red-200 bg-red-50/80 px-4 py-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
            {notice}
          </p>
        )}

        <div id="fleet-records-panel-preventive" role="tabpanel" aria-labelledby="fleet-records-tab-preventive" tabIndex={0} hidden={activeTab !== "preventive"}>

        {loading ? (
          <div className="mt-10 flex flex-col items-center justify-center p-12 text-center">
            <Icon name="refresh" className="size-8 text-[#84ad45] dark:text-[#c4f36b] animate-spin" />
            <p className="mt-3 text-sm font-medium text-slate-500 dark:text-slate-400">
              Carregando dados de manutenção preventiva...
            </p>
          </div>
        ) : !data ? (
          <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm dark:border-fleet-border dark:bg-fleet-raised shadow-xs">
            <p className="text-slate-500 dark:text-slate-400">Aguardando dados de manutenção...</p>
            <Button type="button" variant="outline" size="sm" onClick={refresh} className="mt-3 rounded-xl">
              Recarregar
            </Button>
          </div>
        ) : (
          <>
            {/* Modern 4-Column KPI Cards */}
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {/* Card 1: Veículos Acompanhados */}
              <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-fleet-border dark:bg-fleet-surface shadow-xs transition-all hover:shadow-md hover:border-[#c4f36b]/40">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Veículos Monitorados
                  </span>
                  <div className="flex size-9 items-center justify-center rounded-xl bg-[#c4f36b]/15 text-[#557c26] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                    <Icon name="fleet" className="size-4.5" />
                  </div>
                </div>
                <p className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  {data.vehicles.length}
                </p>
                <div className="mt-2 flex items-center gap-1.5 text-xs text-[#557c26] dark:text-[#c4f36b]">
                  <span className="size-1.5 rounded-full bg-[#557c26] dark:bg-[#c4f36b] dark:shadow-[0_0_6px_#c4f36b]" />
                  <span>100% da frota ativa sob controle</span>
                </div>
              </div>

              {/* Card 2: Manutenções Vencidas (Crítico) */}
              <div className={`relative overflow-hidden rounded-2xl border p-5 shadow-xs transition-all hover:shadow-md ${
                lateCount > 0
                  ? "border-rose-300 bg-rose-50/50 dark:border-rose-900/50 dark:bg-rose-950/20"
                  : "border-slate-200/80 bg-white dark:border-fleet-border dark:bg-fleet-surface"
              }`}>
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-bold uppercase tracking-wider ${
                    lateCount > 0 ? "text-rose-700 dark:text-rose-400" : "text-slate-500 dark:text-slate-400"
                  }`}>
                    Revisões Vencidas
                  </span>
                  <div className={`flex size-9 items-center justify-center rounded-xl ${
                    lateCount > 0
                      ? "bg-rose-500/20 text-rose-600 dark:bg-rose-500/30 dark:text-rose-400"
                      : "bg-slate-100 text-slate-500 dark:bg-fleet-highlight dark:text-slate-400"
                  }`}>
                    <Icon name="alertTriangle" className="size-4.5" />
                  </div>
                </div>
                <p className={`mt-2 text-3xl font-extrabold tracking-tight ${
                  lateCount > 0 ? "text-rose-700 dark:text-rose-300" : "text-slate-900 dark:text-white"
                }`}>
                  {lateCount}
                </p>
                <div className="mt-2 flex items-center gap-1.5 text-xs">
                  {lateCount > 0 ? (
                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                      Requer intervenção urgente
                    </span>
                  ) : (
                    <span className="text-emerald-600 dark:text-emerald-400">
                      Nenhuma preventiva atrasada
                    </span>
                  )}
                </div>
              </div>

              {/* Card 3: Lembretes Programados */}
              <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-fleet-border dark:bg-fleet-surface shadow-xs transition-all hover:shadow-md">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Lembretes Ativos
                  </span>
                  <div className="flex size-9 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                    <Icon name="calendar" className="size-4.5" />
                  </div>
                </div>
                <p className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  {activePlansCount}
                </p>
                <div className="mt-2 flex items-center gap-1.5 text-xs text-blue-600 dark:text-blue-400">
                  <span>Revisões periódicas agendadas</span>
                </div>
              </div>

              {/* Card 4: Veículos em Oficina */}
              <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-fleet-border dark:bg-fleet-surface shadow-xs transition-all hover:shadow-md">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Em Oficina / Espera
                  </span>
                  <div className="flex size-9 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400">
                    <Icon name="maintenance" className="size-4.5" />
                  </div>
                </div>
                <p className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  {allVehicles.filter((v) => v.status === "maintenance" || v.status === "waiting_service" || v.status === "waiting_part").length}
                </p>
                <div className="mt-2 flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                  <span>Veículos fora de operação</span>
                </div>
              </div>
            </div>

            {/* Alerta de Manutenção Automática por Quilometragem */}
            {data.vehicles.some((v) => {
              if (v.currentOdometerKm === null) return false;
              const lastOilServiceKm = data.services
                .filter((s) => s.vehicleId === v.id && s.serviceType === "oil_change" && s.odometerKm !== null)
                .reduce((maxKm, s) => Math.max(maxKm, s.odometerKm ?? 0), 0);
              return v.currentOdometerKm - lastOilServiceKm >= PREVENTIVE_OIL_CHANGE_INTERVAL_KM;
            }) && (
              <div className="mt-5 rounded-2xl border border-amber-300/80 bg-gradient-to-r from-amber-500/10 to-orange-500/10 p-4.5 dark:border-amber-700/40 dark:bg-amber-950/20 backdrop-blur-md shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-700 dark:bg-amber-500/30 dark:text-amber-300 mt-0.5">
                      <Icon name="alertTriangle" className="size-5" />
                    </div>
                    <div>
                      <h3 className="text-xs font-extrabold text-amber-900 dark:text-amber-200 uppercase tracking-wider">
                        Sinalização Automática: Limite de Quilometragem Atingido
                      </h3>
                      <p className="mt-0.5 text-xs text-amber-800 dark:text-amber-300/90 leading-relaxed">
                        Veículos da frota atingiram ou superaram o limite de {PREVENTIVE_OIL_CHANGE_INTERVAL_KM.toLocaleString("pt-BR")} km rodados. Abra uma Ordem de Serviço preventiva para troca de óleo e filtros para preservar a garantia operacional.
                      </p>
                    </div>
                  </div>
                  {!user?.readOnly && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setSearchParams({ tab: "maintenance", openNewOs: "1" });
                      }}
                      className="shrink-0 h-9 px-4 text-xs font-bold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-600 dark:hover:bg-amber-500 shadow-md shadow-amber-600/20 transition-all"
                    >
                      Abrir OS Preventiva
                    </Button>
                  )}
                </div>
              </div>
            )}

            {/* Alternador de Visualização: Kanban vs Lista */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-xl bg-slate-200/80 p-1 text-xs font-semibold dark:bg-fleet-surface border border-slate-200 dark:border-fleet-border">
                <button
                  type="button"
                  onClick={() => setViewMode("kanban")}
                  className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition-all duration-200 ${
                    viewMode === "kanban"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-fleet-highlight dark:text-white font-bold"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <Icon name="columns" className="size-3.5" />
                  Quadro Kanban (5 Etapas)
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("split")}
                  className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition-all duration-200 ${
                    viewMode === "split"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-fleet-highlight dark:text-white font-bold"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <Icon name="list" className="size-3.5" />
                  Visão em Lista & Histórico
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="size-2 rounded-full bg-emerald-500" />
                <span className="font-semibold text-slate-700 dark:text-slate-200">{duePlans.length}</span> manutenções no radar
              </div>
            </div>

            {/* VISUALIZAÇÃO KANBAN INTERATIVA (DRAG & DROP) */}
            {viewMode === "kanban" && (
              <PreventiveKanbanBoard
                duePlans={duePlans}
                allVehicles={allVehicles}
                services={data.services}
                vehicleOdometerMap={vehicleOdometerMap}
                readOnly={Boolean(user?.readOnly)}
                onRefresh={refresh}
                onNotice={(msg) => setNotice(msg)}
                onError={(err) => setError(err || null)}
                onOpenPlanModal={() => setActiveModal("plan")}
                onOpenServiceModal={(ctx) => openServiceModal(ctx)}
                onInspectVehicleOs={(plate) => setSearchParams({ tab: "maintenance", vehiclePlate: plate })}
              />
            )}

            {/* VISUALIZAÇÃO EM LISTA E HISTÓRICO (SPLIT) */}
            {viewMode === "split" && (
            <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
              {/* Coluna 1: Próximas manutenções */}
              <section className="rounded-2xl border border-[#e5eae2] bg-white p-5 dark:border-fleet-border dark:bg-fleet-raised">
                <div className="flex items-center justify-between pb-3 border-b border-[#edf0eb] dark:border-fleet-border">
                  <div>
                    <h2 className="text-base font-bold text-[#17221c] dark:text-[#eff4ef]">Próximas revisões e lembretes</h2>
                    <p className="text-xs text-[#748078] dark:text-[#a7b2a9]">
                      Alertas programados por data para cada veículo da frota.
                    </p>
                  </div>
                  {!user?.readOnly && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setActiveModal("plan")}
                      className="h-8 text-xs font-semibold text-[#557c26] dark:text-[#c4f36b]"
                    >
                      + Lembrete
                    </Button>
                  )}
                </div>
                {duePlans.length === 0 ? (
                  <p className="mt-5 rounded-xl bg-[#f7f7f7] p-4 text-center text-sm text-[#748078] dark:bg-fleet-surface dark:text-[#a7b2a9]">
                    Nenhum lembrete cadastrado.
                  </p>
                ) : (
                  <ul className="mt-4 max-h-[380px] overflow-y-auto divide-y divide-[#edf0eb] dark:divide-fleet-border" tabIndex={0} aria-label="Lembretes de manutenção">
                    {duePlans.map((plan) => {
                      const overdue = plan.daysRemaining < 0;
                      return (
                        <li key={plan.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1">
                          <div>
                            <p className="font-semibold text-sm text-[#17221c] dark:text-[#eff4ef]">
                              {plan.vehiclePlate} <span className="font-normal text-xs text-[#748078] dark:text-[#a7b2a9]">· {plan.vehicleMake} {plan.vehicleModel}</span>
                            </p>
                            <p className="mt-0.5 text-xs text-[#526f37] dark:text-[#c4f36b] font-medium">
                              {serviceLabels[plan.serviceType]}
                            </p>
                            <p className="text-[11px] text-[#748078] dark:text-[#a7b2a9]">
                              Previsão: {new Date(`${plan.nextServiceAt}T00:00:00`).toLocaleDateString("pt-BR")}
                            </p>
                          </div>
                          {overdue ? (
                            <span className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-700 dark:bg-red-950/50 dark:text-red-300">
                              Vencida há {Math.abs(plan.daysRemaining)}d
                            </span>
                          ) : plan.daysRemaining === 0 ? (
                            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                              Revisão hoje
                            </span>
                          ) : (
                            <span className="rounded-full bg-[#f0f5ec] px-2.5 py-1 text-xs font-medium text-[#526f37] dark:bg-fleet-highlight dark:text-[#c4f36b]">
                              Em {plan.daysRemaining} {plan.daysRemaining === 1 ? "dia" : "dias"}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* Coluna 2: Atividade recente (timeline) */}
              <section className="rounded-2xl border border-[#e5eae2] bg-white p-5 dark:border-fleet-border dark:bg-fleet-raised">
                <div className="flex items-center justify-between pb-3 border-b border-[#edf0eb] dark:border-fleet-border">
                  <div>
                    <h2 className="text-base font-bold text-[#17221c] dark:text-[#eff4ef]">Atividade Recente</h2>
                    <p className="text-xs text-[#748078] dark:text-[#a7b2a9]">
                      Histórico recente de leituras e intervenções realizadas.
                    </p>
                  </div>
                  {!user?.readOnly && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setActiveModal("reading")}
                      className="h-8 text-xs font-semibold text-[#557c26] dark:text-[#c4f36b]"
                    >
                      + Leitura KM
                    </Button>
                  )}
                </div>
                {(data?.readings ?? []).length === 0 && (data?.services ?? []).length === 0 ? (
                  <p className="mt-5 rounded-xl bg-[#f7f7f7] p-4 text-center text-sm text-[#748078] dark:bg-fleet-surface dark:text-[#a7b2a9]">
                    Nenhum registro recente encontrado.
                  </p>
                ) : (
                  <ul className="mt-4 max-h-[380px] overflow-y-auto divide-y divide-[#edf0eb] dark:divide-fleet-border">
                    {[
                      ...(data?.services ?? []).map((service) => ({
                        id: `service-${service.id}`,
                        date: service.occurredAt,
                        type: "service" as const,
                        title: `${service.vehiclePlate} · ${serviceLabels[service.serviceType]}`,
                        detail: [
                          service.odometerKm === null ? null : formatKm(service.odometerKm),
                          service.driverName,
                          service.description,
                        ].filter(Boolean).join(" · "),
                      })),
                      ...(data?.readings ?? []).map((reading) => ({
                        id: `reading-${reading.id}`,
                        date: reading.occurredAt,
                        type: "reading" as const,
                        title: `${reading.vehiclePlate} · Leitura de Odômetro`,
                        detail: `${formatKm(reading.odometerKm)}${reading.distanceKm === null ? " · inicial" : ` (+${formatKm(reading.distanceKm)})`}${reading.driverName ? ` · ${reading.driverName}` : ""}`,
                      })),
                    ]
                      .sort((a, b) => b.date.localeCompare(a.date))
                      .slice(0, 10)
                      .map((item) => (
                        <li key={item.id} className="flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-1">
                          <div className="flex items-start gap-2.5">
                            <div className="mt-0.5 rounded-full p-1.5 bg-[#f0f5ec] text-[#526f37] dark:bg-fleet-highlight dark:text-[#c4f36b]">
                              <Icon name={item.type === "service" ? "clipboard" : "gauge"} className="size-3.5" />
                            </div>
                            <div>
                              <p className="text-xs font-semibold text-[#17221c] dark:text-[#eff4ef]">{item.title}</p>
                              <p className="text-[11px] text-[#748078] dark:text-[#a7b2a9]">{item.detail}</p>
                            </div>
                          </div>
                          <time className="text-[11px] text-[#748078] dark:text-[#a7b2a9] whitespace-nowrap">
                            {new Date(`${item.date}T00:00:00`).toLocaleDateString("pt-BR")}
                          </time>
                        </li>
                      ))}
                  </ul>
                )}
              </section>
            </div>
            )}

          </>
        )}
        </div>
        {user && (
          <FleetRecords
            readOnly={user.readOnly}
            onChanged={refresh}
            activeTab={activeTab}
            externalRefreshKey={refreshKey}
          />
        )}

        {/* Modais de Ações Rápidas (acessíveis em qualquer aba do módulo de Manutenção) */}
        <MaintenanceModals
          activeModal={activeModal}
          initialServiceContext={serviceContext}
          onClose={() => {
            setActiveModal(null);
            setServiceContext(null);
          }}
          onSuccess={(msg) => {
            setNotice(msg);
            refresh();
          }}
          onError={(err) => setError(err)}
          data={data}
          drivers={drivers}
        />
      </section>
    </FleetAppShell>
  );
}
