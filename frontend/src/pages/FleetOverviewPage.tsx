import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Icon } from "../components/Icon";
import { useCurrentUser } from "../features/auth/useCurrentUser";
import { FleetAppShell } from "../features/navigation/FleetAppShell";
import { useFleetSummary } from "../features/vehicles/useFleetSummary";
import { listLicenseAlerts, type LicenseAlert } from "../features/drivers/api";
import { getPreventiveMaintenance, type PreventiveMaintenanceData } from "../features/maintenance/api";
import { listFuelRecords, listMaintenanceRecords, listTires, type FuelRecord, type MaintenanceRecord, type Tire } from "../features/fleet-records/api";
import { standardTireLifeKm } from "../features/fleet-records/analytics";
import { FleetHealthScoreCard } from "../features/vehicles/FleetHealthScoreCard";
import { FleetOverviewMetrics } from "../features/vehicles/FleetOverviewMetrics";

function localTodayIso(): string {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

function diffDaysFromToday(isoDate: string): number {
  const todayMs = Date.parse(`${localTodayIso()}T00:00:00Z`);
  const targetMs = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`);
  return Math.round((targetMs - todayMs) / (24 * 60 * 60 * 1000));
}

export function FleetOverviewPage() {
  const { user, isLoading: isUserLoading, error: userError } = useCurrentUser();
  const { summary, error: summaryError, isRefreshing, refresh } = useFleetSummary(user !== null);
  
  const [preventiveData, setPreventiveData] = useState<PreventiveMaintenanceData | null>(null);
  const [fuelRecords, setFuelRecords] = useState<FuelRecord[]>([]);
  const [maintenanceRecords, setMaintenanceRecords] = useState<MaintenanceRecord[]>([]);
  const [tires, setTires] = useState<Tire[]>([]);
  const [licenseAlerts, setLicenseAlerts] = useState<LicenseAlert[]>([]);
  const [periodDays, setPeriodDays] = useState<number>(30);
  const [extraLoading, setExtraLoading] = useState(false);
  const [tvMode, setTvMode] = useState(false);
  const [clockText, setClockText] = useState(() => new Date().toLocaleTimeString("pt-BR"));
  const [tvCountdown, setTvCountdown] = useState(30);

  const loadExtraData = useCallback(async () => {
    if (!user) return;
    setExtraLoading(true);
    try {
      const [prev, fuel, maint, tireList, cnhList] = await Promise.all([
        getPreventiveMaintenance().catch(() => null),
        listFuelRecords().catch(() => []),
        listMaintenanceRecords().catch(() => []),
        listTires().catch(() => []),
        listLicenseAlerts().catch(() => []),
      ]);
      setPreventiveData(prev);
      setFuelRecords(fuel);
      setMaintenanceRecords(maint);
      setTires(tireList);
      setLicenseAlerts(cnhList);
    } finally {
      setExtraLoading(false);
    }
  }, [user]);

  // Modo TV / Sala de Controle (relógio ao vivo + auto-refresh a cada 30s)
  useEffect(() => {
    if (!tvMode) return;
    const timer = window.setInterval(() => {
      setClockText(new Date().toLocaleTimeString("pt-BR"));
      setTvCountdown((prev) => {
        if (prev <= 1) {
          refresh();
          void loadExtraData();
          return 30;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [tvMode, refresh, loadExtraData]);

  useEffect(() => {
    function onFsChange() {
      if (!document.fullscreenElement) setTvMode(false);
    }
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  async function toggleTvMode() {
    if (!tvMode) {
      setTvMode(true);
      setTvCountdown(30);
      try {
        await document.documentElement.requestFullscreen();
      } catch {
        // Fallback visual mesmo se o navegador bloquear fullscreen
      }
    } else {
      setTvMode(false);
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
    }
  }

  useEffect(() => {
    void loadExtraData();
  }, [loadExtraData]);

  // Filtragem pelo período selecionado ("Últimos 30 / 60 / 90 / 365 dias")
  const filteredFuelRecords = useMemo(() => {
    const cutoffMs = Date.now() - periodDays * 24 * 60 * 60 * 1000;
    return fuelRecords.filter((r) => Date.parse(`${r.occurredAt.slice(0, 10)}T00:00:00`) >= cutoffMs);
  }, [fuelRecords, periodDays]);

  const filteredMaintenanceRecords = useMemo(() => {
    const cutoffMs = Date.now() - periodDays * 24 * 60 * 60 * 1000;
    return maintenanceRecords.filter(
      (r) => r.status !== "completed" || Date.parse(`${r.occurredAt.slice(0, 10)}T00:00:00`) >= cutoffMs,
    );
  }, [maintenanceRecords, periodDays]);

  const overduePreventiveCount = useMemo(() => {
    if (!preventiveData) return 0;
    return preventiveData.plans.filter(
      (p) => p.status === "scheduled" && diffDaysFromToday(p.nextServiceAt) < 0,
    ).length;
  }, [preventiveData]);

  // Alertas prioritários
  const priorityAlerts = useMemo(() => {
    const alerts: {
      id: string;
      title: string;
      desc: string;
      type: "critical" | "warning" | "info";
      href: string;
      badge: string;
    }[] = [];

    // 1. Manutenções preventivas vencidas ou próximas
    if (preventiveData) {
      preventiveData.plans.forEach((plan) => {
        if (plan.status !== "scheduled") return;
        const diffDays = diffDaysFromToday(plan.nextServiceAt);
        const dueDate = new Date(`${plan.nextServiceAt}T00:00:00`);
        const vehicle = preventiveData.vehicles.find((v) => v.id === plan.vehicleId);
        const plate = vehicle?.plate ?? `Veículo #${plan.vehicleId}`;

        if (diffDays < 0) {
          alerts.push({
            id: `plan-late-${plan.id}`,
            title: `Revisão Vencida: ${plate}`,
            desc: `Plano de revisão atrasado há ${Math.abs(diffDays)} dias.`,
            type: "critical",
            href: "/app/maintenance?tab=preventive",
            badge: "Atrasada",
          });
        } else if (diffDays <= 7) {
          alerts.push({
            id: `plan-soon-${plan.id}`,
            title: `Revisão Próxima: ${plate}`,
            desc:
              diffDays === 0
                ? "Revisão agendada para hoje."
                : `Revisão agendada para ${dueDate.toLocaleDateString("pt-BR")} (em ${diffDays} dias).`,
            type: "warning",
            href: "/app/maintenance?tab=preventive",
            badge: diffDays === 0 ? "Vence hoje" : "Vence em breve",
          });
        }
      });
    }

    // 2. Ordens de serviço abertas atrasadas
    filteredMaintenanceRecords.forEach((record) => {
      if (record.status !== "completed" && record.dueAt && diffDaysFromToday(record.dueAt) < 0) {
        alerts.push({
          id: `os-late-${record.id}`,
          title: `OS Atrasada: ${record.vehiclePlate}`,
          desc: `Prazo da OS #${record.id} (${record.problem}) ultrapassado.`,
          type: "critical",
          href: `/app/maintenance?tab=maintenance&vehiclePlate=${record.vehiclePlate}`,
          badge: "OS Vencida",
        });
      }
    });

    // 3. Pneus ativos em condição crítica (>= 90% de 60.000 km)
    tires.forEach((tire) => {
      if (tire.removedAt !== null) return;
      const lifeUsed = Math.round((tire.usageKm / standardTireLifeKm) * 100);
      if (lifeUsed >= 90) {
        alerts.push({
          id: `tire-warn-${tire.id}`,
          title: `Desgaste de Pneu: ${tire.vehiclePlate} (${tire.position})`,
          desc: `Pneu ${tire.brand} atingiu ${tire.usageKm.toLocaleString("pt-BR")} km (${lifeUsed}% da vida útil prevista).`,
          type: "warning",
          href: "/app/maintenance?tab=tires",
          badge: "Troca recomendada",
        });
      }
    });

    // 4. Veículos em operação (rota)
    if (summary && summary.statusCounts.in_operation > 0) {
      alerts.push({
        id: "vehicles-in-op",
        title: `${summary.statusCounts.in_operation} veículos em rota operacional`,
        desc: "Veículos com saída registrada rodando no momento.",
        type: "info",
        href: "/app/trips",
        badge: "Em trânsito",
      });
    }

    return alerts.slice(0, 6);
  }, [preventiveData, filteredMaintenanceRecords, tires, summary]);

  // Contagem de Ordens de Serviço abertas
  const openServiceOrdersCount = useMemo(() => {
    return filteredMaintenanceRecords.filter((r) => r.status !== "completed").length;
  }, [filteredMaintenanceRecords]);

  // 4 Pilares reais do Fleet Health Score (0-100)
  const healthScores = useMemo(() => {
    const availabilityScore = summary ? Math.round(summary.operationalRate) : 100;
    const totalPlans = preventiveData?.plans.length ?? 0;
    const preventiveScore =
      totalPlans > 0
        ? Math.max(0, Math.round(((totalPlans - overduePreventiveCount) / totalPlans) * 100))
        : 100;
    const activeDriversCount = summary?.driverStatusCounts.active ?? 0;
    const cnhScore =
      activeDriversCount > 0
        ? Math.max(0, Math.round(((activeDriversCount - licenseAlerts.length) / activeDriversCount) * 100))
        : 100;
    const totalOs = maintenanceRecords.length;
    const overdueOs = maintenanceRecords.filter(
      (r) => r.status !== "completed" && r.dueAt && diffDaysFromToday(r.dueAt) < 0,
    ).length;
    const slaScore =
      totalOs > 0 ? Math.max(0, Math.round(((totalOs - overdueOs) / totalOs) * 100)) : 100;
    return { availabilityScore, preventiveScore, cnhScore, slaScore };
  }, [summary, preventiveData, overduePreventiveCount, licenseAlerts, maintenanceRecords]);

  return (
    <FleetAppShell
      active="overview"
      title="Dashboard"
      breadcrumb="Gestão de Frotas"
      statusCounts={summary?.statusCounts}
      headerActions={
        <div className="flex items-center gap-2">
          <select
            value={periodDays}
            onChange={(e) => setPeriodDays(Number(e.target.value))}
            className="h-8.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-fleet-border dark:bg-fleet-base dark:text-slate-100 shadow-xs"
          >
            <option value={30}>Últimos 30 dias</option>
            <option value={60}>Últimos 60 dias</option>
            <option value={90}>Últimos 90 dias</option>
            <option value={365}>Último ano</option>
          </select>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void toggleTvMode()}
            className={`h-8.5 gap-1.5 rounded-xl text-xs font-bold shadow-xs ${
              tvMode
                ? "border-[#c4f36b] bg-[#c4f36b]/20 text-[#3d5a1c] dark:text-[#c4f36b]"
                : "border-slate-200 dark:border-fleet-border hover:bg-slate-100 dark:hover:bg-fleet-raised"
            }`}
          >
            <Icon name="columns" className="size-3.5" />
            <span className="hidden sm:inline">{tvMode ? "Sair Modo TV" : "Modo TV"}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void refresh();
              void loadExtraData();
            }}
            disabled={isRefreshing || extraLoading}
            className="h-8.5 gap-1.5 rounded-xl text-xs font-semibold border-slate-200 dark:border-fleet-border hover:bg-slate-100 dark:hover:bg-fleet-raised shadow-xs"
          >
            <Icon name="refresh" className={`size-3.5 ${isRefreshing || extraLoading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Atualizar</span>
          </Button>
        </div>
      }
    >
      <section className="mx-auto max-w-7xl px-5 py-6 sm:px-8 sm:py-8 lg:px-10">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#84ad45]/40 bg-[#c4f36b]/15 px-3 py-1 text-xs font-semibold text-[#3d5a1c] dark:border-[#c4f36b]/30 dark:bg-[#c4f36b]/10 dark:text-[#c4f36b] mb-2">
              <span className="size-1.5 rounded-full bg-[#557c26] dark:bg-[#c4f36b] animate-pulse dark:shadow-[0_0_8px_#c4f36b]" />
              CENTRO DE COMANDO OPERACIONAL
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl text-slate-900 dark:text-white">
              Painel Geral da Frota
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-2xl">
              Visão estratégica consolidada de disponibilidade, custos, pendências e alertas operacionais em tempo real.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/app"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#557c26] hover:bg-[#43641c] text-white dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d] px-3.5 text-xs font-bold shadow-md dark:shadow-[0_0_20px_rgba(196,243,107,0.2)] active:scale-95 transition-all"
            >
              <Icon name="fleet" className="size-3.5" />
              <span>Ver Veículos</span>
            </Link>
            {!user?.readOnly && (
              <Link
                to="/app/maintenance?tab=maintenance&openNewOs=1"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 dark:border-fleet-border dark:bg-fleet-raised dark:text-slate-200 dark:hover:bg-fleet-highlight transition-all"
              >
                <Icon name="clipboard" className="size-3.5" />
                <span>Nova OS</span>
              </Link>
            )}
            <Link
              to="/app/trips"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 dark:border-fleet-border dark:bg-fleet-raised dark:text-slate-200 dark:hover:bg-fleet-highlight transition-all"
            >
              <Icon name="trip" className="size-3.5" />
              <span>Saída & Retorno</span>
            </Link>
          </div>
        </div>

        {(summaryError || userError) && (
          <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-300">
            {summaryError ?? userError}
          </p>
        )}

        {isUserLoading || (!summary && isRefreshing) ? (
          <div className="mt-12 flex flex-col items-center justify-center py-16 text-center text-xs text-slate-400">
            <Icon name="refresh" className="size-7 animate-spin text-[#84ad45] dark:text-[#c4f36b] mb-3" />
            <p className="text-sm font-medium">Carregando indicadores em tempo real...</p>
          </div>
        ) : !summary ? (
          <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm dark:border-fleet-border dark:bg-fleet-raised shadow-xs">
            <p className="text-slate-500 dark:text-slate-400">Aguardando dados da frota...</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                refresh();
                void loadExtraData();
              }}
              className="mt-3 rounded-xl"
            >
              Recarregar
            </Button>
          </div>
        ) : (
          <div className="mt-6 space-y-6">
            {/* Banner Sala de Controle (Modo TV Operacional) */}
            {tvMode && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#c4f36b]/40 bg-[#17221c] px-5 py-3.5 text-white shadow-lg">
                <div className="flex items-center gap-3">
                  <span className="size-2.5 rounded-full bg-[#c4f36b] animate-ping" />
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-widest text-[#c4f36b]">
                      SALA DE CONTROLE OPERACIONAL · MODO TV AO VIVO
                    </p>
                    <p className="text-[11px] text-slate-300">
                      Atualização automática em {tvCountdown}s · Pressione ESC para sair da tela cheia
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <span className="font-mono text-2xl font-extrabold text-[#c4f36b] tabular-nums">
                    {clockText}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void toggleTvMode()}
                    className="h-8 rounded-xl bg-white/10 px-3 text-xs font-bold text-white hover:bg-white/20"
                  >
                    Sair
                  </Button>
                </div>
              </div>
            )}

            {/* Fleet Health Score (0-100) */}
            <FleetHealthScoreCard
              availabilityScore={healthScores.availabilityScore}
              preventiveScore={healthScores.preventiveScore}
              cnhScore={healthScores.cnhScore}
              slaScore={healthScores.slaScore}
            />

            {/* 5 Indicadores Principais em Cards Compactos Clicáveis */}
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 xl:grid-cols-5">
              <Link
                to="/app"
                className="group rounded-2xl border border-slate-200/80 bg-white p-4 transition-all hover:shadow-md hover:border-[#c4f36b]/40 dark:border-fleet-border dark:bg-fleet-surface shadow-xs"
              >
                <div className="flex items-center justify-between text-slate-400">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Total Frota</span>
                  <div className="flex size-7 items-center justify-center rounded-lg bg-[#c4f36b]/15 text-[#557c26] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                    <Icon name="fleet" className="size-4" />
                  </div>
                </div>
                <p className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  {summary.totalVehicles}
                </p>
                <span className="mt-1 block text-[11px] font-medium text-slate-400">
                  Ativos cadastrados
                </span>
              </Link>

              <Link
                to="/app?status=operational"
                className="group rounded-2xl border border-slate-200/80 bg-white p-4 transition-all hover:shadow-md hover:border-[#c4f36b]/40 dark:border-fleet-border dark:bg-fleet-surface shadow-xs"
              >
                <div className="flex items-center justify-between text-slate-400">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Disponíveis</span>
                  <div className="flex size-7 items-center justify-center rounded-lg bg-[#c4f36b]/15 text-[#557c26] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                    <Icon name="checkCircle" className="size-4" />
                  </div>
                </div>
                <p className="mt-2 text-2xl font-extrabold tracking-tight text-[#557c26] dark:text-[#c4f36b]">
                  {summary.statusCounts.operational}
                </p>
                <span className="mt-1 block text-[11px] font-medium text-[#557c26] dark:text-[#c4f36b]">
                  Prontos para rota
                </span>
              </Link>

              <Link
                to="/app?pendingMaintenance=1"
                className="group rounded-2xl border border-slate-200/80 bg-white p-4 transition-all hover:shadow-md hover:border-amber-500/40 dark:border-fleet-border dark:bg-fleet-surface shadow-xs"
              >
                <div className="flex items-center justify-between text-slate-400">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Em Manutenção</span>
                  <div className="flex size-7 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400">
                    <Icon name="maintenance" className="size-4" />
                  </div>
                </div>
                <p className="mt-2 text-2xl font-extrabold tracking-tight text-amber-600 dark:text-amber-400">
                  {summary.statusCounts.maintenance + summary.statusCounts.waiting_part + summary.statusCounts.waiting_service}
                </p>
                <span className="mt-1 block text-[11px] font-medium text-amber-600 dark:text-amber-400">
                  Oficina ou peças
                </span>
              </Link>

              <Link
                to="/app/maintenance?tab=maintenance"
                className="group rounded-2xl border border-slate-200/80 bg-white p-4 transition-all hover:shadow-md hover:border-blue-500/40 dark:border-fleet-border dark:bg-fleet-surface shadow-xs"
              >
                <div className="flex items-center justify-between text-slate-400">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">OS Abertas</span>
                  <div className="flex size-7 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
                    <Icon name="clipboard" className="size-4" />
                  </div>
                </div>
                <p className="mt-2 text-2xl font-extrabold tracking-tight text-blue-600 dark:text-blue-400">
                  {openServiceOrdersCount}
                </p>
                <span className="mt-1 block text-[11px] font-medium text-blue-600 dark:text-blue-400">
                  Chamados pendentes
                </span>
              </Link>

              <Link
                to="/app/maintenance?tab=preventive"
                className="group rounded-2xl border border-slate-200/80 bg-white p-4 transition-all hover:shadow-md hover:border-rose-500/40 dark:border-fleet-border dark:bg-fleet-surface shadow-xs"
              >
                <div className="flex items-center justify-between text-slate-400">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Preventivas</span>
                  <div className="flex size-7 items-center justify-center rounded-lg bg-rose-500/10 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400">
                    <Icon name="calendar" className="size-4" />
                  </div>
                </div>
                <p className="mt-2 text-2xl font-extrabold tracking-tight text-rose-600 dark:text-rose-400">
                  {overduePreventiveCount}
                </p>
                <span className="mt-1 block text-[11px] font-medium text-rose-600 dark:text-rose-400">
                  Vencidas por data
                </span>
              </Link>
            </div>

            {/* Central de Alertas Prioritários */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-fleet-border dark:bg-fleet-surface shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-fleet-border pb-3">
                <div className="flex items-center gap-2">
                  <Icon name="bell" className="size-4 text-amber-500" />
                  <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    Alertas e Ações Prioritárias
                  </h2>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-fleet-highlight dark:text-slate-300">
                  {priorityAlerts.length} {priorityAlerts.length === 1 ? "alerta ativo" : "alertas ativos"}
                </span>
              </div>

              {priorityAlerts.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  <Icon name="checkCircle" className="mx-auto mb-2 size-7 text-emerald-500" />
                  Nenhuma pendência crítica ou anomalia identificada no momento. Toda a frota operando nos conformes.
                </div>
              ) : (
                <div className="mt-3.5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {priorityAlerts.map((alert) => (
                    <Link
                      key={alert.id}
                      to={alert.href}
                      className={`group flex items-start justify-between gap-3 rounded-xl border p-3.5 transition-all hover:shadow-xs ${
                        alert.type === "critical"
                          ? "border-rose-200 bg-rose-50/50 hover:bg-rose-50 dark:border-rose-950/40 dark:bg-rose-950/20 dark:hover:bg-rose-950/45"
                          : alert.type === "warning"
                            ? "border-amber-200 bg-amber-50/50 hover:bg-amber-50 dark:border-amber-950/40 dark:bg-amber-950/20 dark:hover:bg-amber-950/45"
                            : "border-blue-200 bg-blue-50/50 hover:bg-blue-50 dark:border-blue-950/40 dark:bg-blue-950/20 dark:hover:bg-blue-950/45"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                              alert.type === "critical"
                                ? "bg-rose-600 text-white"
                                : alert.type === "warning"
                                  ? "bg-amber-600 text-white"
                                  : "bg-blue-600 text-white"
                            }`}
                          >
                            {alert.badge}
                          </span>
                          <p className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                            {alert.title}
                          </p>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                          {alert.desc}
                        </p>
                      </div>
                      <Icon name="chevronRight" className="size-4 shrink-0 text-slate-400 group-hover:translate-x-1 group-hover:text-slate-700 dark:group-hover:text-white transition-all" />
                    </Link>
                  ))}
                </div>
              )}
            </section>

            {/* Gráficos e Métricas Principais */}
            <FleetOverviewMetrics
              summary={summary}
              fuelRecords={filteredFuelRecords}
              maintenanceRecords={filteredMaintenanceRecords}
            />
          </div>
        )}
      </section>
    </FleetAppShell>
  );
}
