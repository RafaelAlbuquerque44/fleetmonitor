import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { useCurrentUser } from "../features/auth/useCurrentUser";
import { listLicenseAlerts, type LicenseAlert } from "../features/drivers/api";
import { FleetAppShell } from "../features/navigation/FleetAppShell";
import {
  DriverActions,
  DriverIdentityIcon,
  DriverStatusBadge,
  formatCpf,
} from "../features/drivers/components";
import { useDrivers } from "../features/drivers/useDrivers";
import {
  driverLicenseCategories,
  driverPageSize,
  type Driver,
  type DriverDraft,
  type DriverStatus,
} from "../features/drivers/types";

function emptyDriverDraft(): DriverDraft {
  return {
    fullName: "",
    cpf: "",
    licenseNumber: "",
    licenseCategory: "B",
    licenseExpiresAt: "",
    phone: "",
    status: "active",
  };
}

function localTodayIso() {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

function daysUntilDate(isoDate: string, todayIso: string): number {
  const a = Date.parse(`${todayIso}T00:00:00Z`);
  const b = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`);
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

export function DriversPage() {
  const [searchParams] = useSearchParams();
  const { user, isLoading: isUserLoading, error: userError } = useCurrentUser();
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [statusFilter, setStatusFilter] = useState<"all" | DriverStatus>("all");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [editingDriver, setEditingDriver] = useState<Driver | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [draft, setDraft] = useState<DriverDraft>(emptyDriverDraft());
  const [isSaving, setIsSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fleetLicenseAlerts, setFleetLicenseAlerts] = useState<LicenseAlert[] | null>(null);
  const driverData = useDrivers(user !== null, page, setPage, query, statusFilter);
  const {
    drivers,
    statusCounts,
    totalItems,
    totalPages,
    isLoading,
  } = driverData;
  const error = actionError ?? driverData.error ?? userError;
  const todayIso = localTodayIso();

  useEffect(() => {
    const nextQ = searchParams.get("q") ?? "";
    setQuery(nextQ);
    setPage(1);
  }, [searchParams]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    listLicenseAlerts()
      .then((alerts) => {
        if (active) setFleetLicenseAlerts(alerts);
      })
      .catch(() => {
        // fallback para cálculo local
      });
    return () => {
      active = false;
    };
  }, [user, drivers]);

  useEffect(() => {
    if (!isFormOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSaving) setIsFormOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFormOpen, isSaving]);

  // Estatísticas avançadas de CNH e Conformidade
  const driverStats = useMemo(() => {
    const total = statusCounts.active + statusCounts.inactive;
    const activeRate = total > 0 ? Math.round((statusCounts.active / total) * 100) : 0;

    // Categorias presentes (incluindo combinadas AB, AC, AD, AE)
    const categoryCounts: Record<string, number> = {};
    let expiredCount = 0;
    let expiringSoonCount = 0;

    for (const d of drivers) {
      categoryCounts[d.licenseCategory] = (categoryCounts[d.licenseCategory] ?? 0) + 1;
    }

    if (fleetLicenseAlerts !== null) {
      for (const alert of fleetLicenseAlerts) {
        const diff = daysUntilDate(alert.dueAt, todayIso);
        if (diff < 0) expiredCount += 1;
        else if (diff <= 60) expiringSoonCount += 1;
      }
    } else {
      for (const d of drivers) {
        if (d.status !== "active") continue;
        const diff = daysUntilDate(d.licenseExpiresAt, todayIso);
        if (diff < 0) expiredCount += 1;
        else if (diff <= 60) expiringSoonCount += 1;
      }
    }

    return { total, activeRate, categoryCounts, expiredCount, expiringSoonCount };
  }, [drivers, statusCounts, fleetLicenseAlerts, todayIso]);

  function setError(message: string | null) {
    setActionError(message);
    driverData.setError(null);
  }

  function openCreateDriver() {
    setEditingDriver(null);
    setDraft(emptyDriverDraft());
    setError(null);
    setIsFormOpen(true);
  }

  function openEditDriver(driver: Driver) {
    setEditingDriver(driver);
    setDraft({
      ...driver,
      phone: driver.phone ?? "",
    });
    setError(null);
    setIsFormOpen(true);
  }

  async function saveDriver(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    setNotice(null);
    try {
      await driverData.save(
        { ...draft, cpf: draft.cpf.replace(/\D/g, ""), licenseNumber: draft.licenseNumber.replace(/\D/g, "") },
        editingDriver?.id,
      );
      setNotice(editingDriver ? "Motorista atualizado com sucesso." : "Motorista cadastrado com sucesso.");
      setIsFormOpen(false);
    } catch (saveError) {
      setError(
        saveError instanceof TypeError
          ? "Não foi possível conectar à API para salvar o motorista."
          : saveError instanceof Error
            ? saveError.message
            : "Não foi possível salvar o motorista.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function removeDriver(driver: Driver) {
    if (!window.confirm(`Deseja remover o cadastro de ${driver.fullName}? Esta ação não pode ser desfeita.`)) {
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await driverData.remove(driver);
      setNotice(`Motorista ${driver.fullName} removido.`);
    } catch (removeError) {
      setError(
        removeError instanceof TypeError
          ? "Não foi possível conectar à API para remover o motorista."
          : removeError instanceof Error
            ? removeError.message
            : "Não foi possível remover o motorista.",
      );
    }
  }

  return (
    <FleetAppShell active="drivers" title="Motoristas">
      <section className="mx-auto max-w-7xl px-5 py-6 sm:px-8 sm:py-8 lg:px-10 space-y-6">
        {error && !isFormOpen && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="rounded-xl bg-[#c4f36b]/15 border border-[#c4f36b]/30 px-4 py-3 text-xs font-semibold text-[#3d5a1c] dark:text-[#c4f36b]">
            {notice}
          </p>
        )}

        {/* Header Visual Moderno */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#c4f36b]/20 px-2.5 py-0.5 text-[11px] font-bold text-[#45691c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                <span className="size-1.5 rounded-full bg-[#557c26] dark:bg-[#c4f36b] animate-pulse" />
                GESTÃO OPERACIONAL DE CONDUTORES
              </span>
            </div>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl text-slate-900 dark:text-white">
              Motoristas & Condutores
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Controle de habilitações, disponibilidade para rotas, categorias e conformidade legal da frota.
            </p>
          </div>
          {!user?.readOnly && (
            <Button
              type="button"
              onClick={openCreateDriver}
              className="inline-flex h-9 items-center gap-2 rounded-xl bg-[#557c26] px-4 text-xs font-bold text-white shadow-md shadow-[#557c26]/20 hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:shadow-[#c4f36b]/15 dark:hover:bg-[#d2fb8d] transition-all hover:scale-[1.02]"
            >
              <Icon name="plus" className="size-4" />
              <span>Cadastrar Motorista</span>
            </Button>
          )}
        </div>

        {/* 4 Cards de Métricas Visuais (Bento Grid) */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* Card 1: Total & Taxa */}
          <div className="rounded-2xl border border-slate-200/80 bg-white/80 p-4.5 shadow-xs dark:border-fleet-border dark:bg-fleet-raised/80 backdrop-blur-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Total de Motoristas</span>
              <span className="rounded-lg bg-slate-100 p-2 text-slate-600 dark:bg-fleet-surface dark:text-[#c4f36b]">
                <Icon name="driver" className="size-4" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {driverStats.total}
              </span>
              <span className="text-xs font-medium text-slate-400">cadastrados</span>
            </div>
            <div className="mt-3">
              <div className="flex justify-between text-[11px] mb-1 font-medium">
                <span className="text-slate-500">Taxa de Atividade</span>
                <span className="text-[#557c26] dark:text-[#c4f36b] font-bold">{driverStats.activeRate}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-fleet-border overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#84ad45] to-[#c4f36b] transition-all duration-500"
                  style={{ width: `${driverStats.activeRate}%` }}
                />
              </div>
            </div>
          </div>

          {/* Card 2: Ativos Disponíveis */}
          <div className="rounded-2xl border border-emerald-200/60 bg-emerald-50/30 p-4.5 shadow-xs dark:border-emerald-950/40 dark:bg-emerald-950/10 backdrop-blur-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">Aptos para Viagem</span>
              <span className="rounded-lg bg-emerald-100 p-2 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
                <Icon name="checkCircle" className="size-4" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {statusCounts.active}
              </span>
              <span className="text-xs font-medium text-emerald-600/80 dark:text-emerald-400/80">condutores ativos</span>
            </div>
            <p className="mt-3 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              Prontos para despacho imediato
            </p>
          </div>

          {/* Card 3: Inativos / Férias */}
          <div className="rounded-2xl border border-slate-200/80 bg-white/80 p-4.5 shadow-xs dark:border-fleet-border dark:bg-fleet-raised/80 backdrop-blur-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Fora de Operação</span>
              <span className="rounded-lg bg-slate-100 p-2 text-slate-600 dark:bg-fleet-surface dark:text-slate-300">
                <Icon name="alertTriangle" className="size-4" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-extrabold text-slate-700 dark:text-slate-300 tabular-nums">
                {statusCounts.inactive}
              </span>
              <span className="text-xs font-medium text-slate-400">inativos</span>
            </div>
            <p className="mt-3 text-[11px] text-slate-400">
              Licença, férias ou afastamento
            </p>
          </div>

          {/* Card 4: Auditoria de CNH & Categorias */}
          <div className="rounded-2xl border border-slate-200/80 bg-white/80 p-4.5 shadow-xs dark:border-fleet-border dark:bg-fleet-raised/80 backdrop-blur-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Auditoria de CNH</span>
              <span className="rounded-full bg-[#c4f36b]/20 px-2 py-0.5 text-[10px] font-bold text-[#45691c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                Conformidade
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {Object.entries(driverStats.categoryCounts).map(([cat, count]) => (
                <span
                  key={cat}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold dark:border-fleet-border dark:bg-fleet-surface"
                >
                  <span className="text-[#557c26] dark:text-[#c4f36b]">CNH {cat}:</span>
                  <span className="text-slate-800 dark:text-white">{count}</span>
                </span>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-slate-400">
              {driverStats.expiredCount > 0 || driverStats.expiringSoonCount > 0 ? (
                <span className="flex flex-wrap gap-2 font-semibold">
                  {driverStats.expiredCount > 0 && (
                    <span className="text-rose-600 dark:text-rose-400">
                      {driverStats.expiredCount} CNH vencida(s)
                    </span>
                  )}
                  {driverStats.expiringSoonCount > 0 && (
                    <span className="text-amber-600 dark:text-amber-400">
                      {driverStats.expiringSoonCount} vencendo em até 60 dias
                    </span>
                  )}
                </span>
              ) : (
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  ✓ Nenhuma CNH vencida ou crítica
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Painel Principal de Motoristas */}
        <div aria-busy={isLoading} className="rounded-2xl border border-slate-200/80 bg-white/90 shadow-xs dark:border-fleet-border dark:bg-fleet-surface/90 backdrop-blur-md overflow-hidden">
          {/* Barra de Filtros e Alternador de Visão */}
          <div className="flex flex-col gap-3.5 border-b border-slate-200/70 p-4 dark:border-fleet-border sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex items-center gap-3">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                Condutores Registrados
              </span>
              <span className="rounded-full bg-[#c4f36b]/15 px-2.5 py-0.5 text-xs font-bold text-[#45691c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                {totalItems} motoristas
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Alternador Grade vs Tabela */}
              <div className="flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-fleet-border dark:bg-fleet-raised">
                <button
                  type="button"
                  onClick={() => setViewMode("cards")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-all ${
                    viewMode === "cards"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-fleet-surface dark:text-[#c4f36b]"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <Icon name="columns" className="size-3.5" />
                  Cartões
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-all ${
                    viewMode === "table"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-fleet-surface dark:text-[#c4f36b]"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <Icon name="list" className="size-3.5" />
                  Tabela
                </button>
              </div>

              {/* Busca */}
              <label className="relative">
                <span className="sr-only">Buscar motorista</span>
                <Icon name="search" className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
                <Input
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setPage(1);
                  }}
                  placeholder="Nome, CPF ou CNH..."
                  className="h-8.5 w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-8.5 pr-3 text-xs outline-none focus:border-[#84ad45] focus:ring-2 focus:ring-[#c4f36b]/30 dark:border-fleet-border dark:bg-fleet-raised sm:w-48"
                />
              </label>

              {/* Filtro Status */}
              <NativeSelect
                value={statusFilter}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === "all" || value === "active" || value === "inactive") {
                    setStatusFilter(value);
                    setPage(1);
                  }
                }}
                className="h-8.5 rounded-xl border border-slate-200 bg-white px-3 text-xs outline-none focus:border-[#84ad45] dark:border-fleet-border dark:bg-fleet-raised sm:w-36"
              >
                <option value="all">Todos os Status</option>
                <option value="active">Somente Ativos</option>
                <option value="inactive">Somente Inativos</option>
              </NativeSelect>
            </div>
          </div>

          {/* Conteúdo: Carregando, Estado Vazio ou Listagem */}
          {isLoading && drivers.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <Icon name="refresh" className="mx-auto size-7 animate-spin text-[#557c26] dark:text-[#c4f36b]" />
              <p className="mt-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
                Carregando motoristas...
              </p>
            </div>
          ) : drivers.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-[#c4f36b]/15 text-[#557c26] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                <Icon name="driver" className="size-6" />
              </span>
              <h3 className="mt-4 font-bold text-slate-800 dark:text-slate-100 text-sm">
                {totalItems === 0 && query.trim() === "" && statusFilter === "all" ? "Nenhum motorista cadastrado" : "Nenhum motorista encontrado"}
              </h3>
              <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                {totalItems === 0 && query.trim() === "" && statusFilter === "all"
                  ? "Cadastre os motoristas da sua frota para atribuí-los a rotas e viagens."
                  : "Ajuste os filtros ou o termo de busca."}
              </p>
              {totalItems === 0 && query.trim() === "" && statusFilter === "all" && !user?.readOnly && (
                <Button variant="unstyled" size="auto" type="button" onClick={openCreateDriver} className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-[#557c26] hover:underline dark:text-[#c4f36b]">
                  <Icon name="plus" className="size-3.5" />
                  Cadastrar primeiro motorista
                </Button>
              )}
            </div>
          ) : viewMode === "cards" ? (
            /* VISÃO EM GRADE DE CARTÕES (ULTRA-VISUAL DRIVER PASSPORT) */
            <div className="p-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {drivers.map((driver) => {
                const expDate = new Date(`${driver.licenseExpiresAt}T00:00:00`);
                const diffDays = daysUntilDate(driver.licenseExpiresAt, todayIso);
                const isExpired = !isNaN(expDate.getTime()) && diffDays < 0;
                const isExpiringSoon = !isNaN(expDate.getTime()) && diffDays <= 60;

                return (
                  <div
                    key={driver.id}
                    className="group relative flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-[#c4f36b]/50 dark:border-fleet-border dark:bg-fleet-raised"
                  >
                    <div>
                      {/* Topo do Card: Avatar, Nome e Status */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="relative">
                            <span className="flex size-11 items-center justify-center rounded-xl bg-slate-100 font-bold text-slate-800 text-sm border border-slate-200 dark:bg-fleet-surface dark:border-fleet-border dark:text-[#c4f36b]">
                              {driver.fullName.slice(0, 2).toUpperCase()}
                            </span>
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-white dark:border-fleet-raised ${
                                driver.status === "active" ? "bg-emerald-500" : "bg-slate-400"
                              }`}
                            />
                          </div>
                          <div>
                            <h3 className="font-bold text-sm text-slate-900 dark:text-white leading-tight">
                              {driver.fullName}
                            </h3>
                            <span className="mt-0.5 inline-block text-[11px] font-mono text-slate-400">
                              CPF {formatCpf(driver.cpf)}
                            </span>
                          </div>
                        </div>
                        <DriverStatusBadge status={driver.status} />
                      </div>

                      {/* Informações Centrais: CNH, Categoria & Validade */}
                      <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-fleet-border/60 dark:bg-fleet-surface/60 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-500 font-medium">Categoria CNH:</span>
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#c4f36b]/20 px-2 py-0.5 font-extrabold text-[#3b5717] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                            CAT {driver.licenseCategory}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-500 font-medium">Registro CNH:</span>
                          <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                            {driver.licenseNumber}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-200/50 dark:border-fleet-border/40">
                          <span className="text-slate-500 font-medium">Validade:</span>
                          <span className={`font-semibold ${
                            isExpired
                              ? "text-rose-600 dark:text-rose-400"
                              : isExpiringSoon
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-slate-700 dark:text-slate-300"
                          }`}>
                            {expDate.toLocaleDateString("pt-BR")}
                            {isExpired && " (Vencida)"}
                          </span>
                        </div>
                      </div>

                      {/* Contato Telefone se existir */}
                      <div className="mt-3 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="size-1.5 rounded-full bg-slate-300 dark:bg-slate-600" />
                        <span>Contato:</span>
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {driver.phone || "Não informado"}
                        </span>
                      </div>
                    </div>

                    {/* Ações no Rodapé */}
                    {!user?.readOnly && (
                      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-fleet-border flex justify-end">
                        <DriverActions driver={driver} onEdit={openEditDriver} onDelete={removeDriver} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            /* VISÃO EM TABELA */
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50/80 text-xs font-semibold text-slate-500 dark:bg-fleet-surface dark:text-slate-400 border-b border-slate-200/70 dark:border-fleet-border">
                  <tr>
                    <th className="px-6 py-3.5">Motorista</th>
                    <th className="px-6 py-3.5">CPF</th>
                    <th className="px-6 py-3.5">Categoria CNH</th>
                    <th className="px-6 py-3.5">Validade</th>
                    <th className="px-6 py-3.5">Status</th>
                    {!user?.readOnly && <th className="px-6 py-3.5 text-right">Ações</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-fleet-border">
                  {drivers.map((driver) => (
                    <tr key={driver.id} className="transition hover:bg-slate-50/60 dark:hover:bg-fleet-raised/60">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <DriverIdentityIcon />
                          <div>
                            <span className="block font-bold text-slate-900 dark:text-white text-xs">{driver.fullName}</span>
                            <span className="mt-0.5 block text-[11px] text-slate-400">{driver.phone || "Sem telefone"}</span>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 font-mono text-xs text-slate-600 dark:text-slate-300">{formatCpf(driver.cpf)}</td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center rounded-md bg-[#c4f36b]/15 px-2 py-0.5 font-mono text-xs font-bold text-[#45691c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                          Cat {driver.licenseCategory} · {driver.licenseNumber}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-xs font-medium">
                        {(() => {
                          const expDate = new Date(`${driver.licenseExpiresAt}T00:00:00`);
                          const diffDays = daysUntilDate(driver.licenseExpiresAt, todayIso);
                          const isExpired = !isNaN(expDate.getTime()) && diffDays < 0;
                          const isSoon = !isNaN(expDate.getTime()) && !isExpired && diffDays <= 60;
                          return (
                            <span
                              className={
                                isExpired
                                  ? "font-bold text-rose-600 dark:text-rose-400"
                                  : isSoon
                                    ? "font-bold text-amber-600 dark:text-amber-400"
                                    : "text-slate-600 dark:text-slate-300"
                              }
                            >
                              {expDate.toLocaleDateString("pt-BR")}
                              {isExpired && " (Vencida)"}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="px-6 py-4"><DriverStatusBadge status={driver.status} /></td>
                      {!user?.readOnly && (
                        <td className="px-6 py-4 text-right">
                          <DriverActions driver={driver} onEdit={openEditDriver} onDelete={removeDriver} />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Paginação */}
          {totalItems > 0 && totalPages > 1 && (
            <nav aria-label="Paginação de motoristas" className="flex items-center justify-between gap-4 border-t border-slate-200/70 px-5 py-3.5 dark:border-fleet-border sm:px-6">
              <p className="text-xs text-slate-500 dark:text-slate-400">Página {page} de {totalPages}</p>
              <div className="flex gap-2">
                <Button variant="unstyled" size="auto" type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page === 1 || isLoading} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-fleet-border dark:text-slate-300 dark:hover:bg-fleet-raised">Anterior</Button>
                <Button variant="unstyled" size="auto" type="button" onClick={() => setPage((current) => Math.min(totalPages, current + 1))} disabled={page === totalPages || isLoading} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-fleet-border dark:text-slate-300 dark:hover:bg-fleet-raised">Próxima</Button>
              </div>
            </nav>
          )}
        </div>
      </section>

      {isFormOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#101612]/55 p-0 backdrop-blur-sm sm:items-center sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isSaving) setIsFormOpen(false);
          }}
        >
          <section role="dialog" aria-modal="true" aria-labelledby="driver-form-title" className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl dark:bg-fleet-raised sm:rounded-3xl sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold tracking-[0.16em] text-[#779b4d] dark:text-[#c4f36b]">GESTÃO DE PESSOAS</p>
                <h2 id="driver-form-title" className="mt-2 text-2xl font-semibold tracking-tight">{editingDriver ? "Editar motorista" : "Cadastrar motorista"}</h2>
                <p className="mt-1 text-sm text-[#748078] dark:text-[#a7b2a9]">Informe os dados pessoais e da habilitação.</p>
              </div>
              <Button variant="unstyled" size="auto" type="button" onClick={() => setIsFormOpen(false)} disabled={isSaving} aria-label="Fechar formulário" className="rounded-lg px-3 py-2 text-sm text-[#748078] hover:bg-[#f3f3f3] dark:hover:bg-fleet-highlight">Fechar</Button>
            </div>
            {error && <p role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
            <form onSubmit={saveDriver} className="mt-6 space-y-4">
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium">Nome completo</span>
                <Input required minLength={2} maxLength={150} value={draft.fullName} onChange={(event) => setDraft({ ...draft, fullName: event.target.value })} autoFocus className="w-full rounded-xl border border-[#dfe5dd] bg-[#fcfdfb] px-3 py-2.5 text-sm outline-none focus:border-[#8eb94b] dark:border-fleet-input-border dark:bg-fleet-input" />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium">CPF</span>
                  <Input required inputMode="numeric" maxLength={14} placeholder="000.000.000-00" value={draft.cpf} onChange={(event) => setDraft({ ...draft, cpf: event.target.value })} className="w-full rounded-xl border border-[#dfe5dd] bg-[#fcfdfb] px-3 py-2.5 text-sm outline-none focus:border-[#8eb94b] dark:border-fleet-input-border dark:bg-fleet-input" />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium">Telefone <span className="font-normal text-[#849087]">(opcional)</span></span>
                  <Input type="tel" maxLength={30} value={draft.phone ?? ""} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} className="w-full rounded-xl border border-[#dfe5dd] bg-[#fcfdfb] px-3 py-2.5 text-sm outline-none focus:border-[#8eb94b] dark:border-fleet-input-border dark:bg-fleet-input" />
                </label>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium">Número da CNH</span>
                  <Input required inputMode="numeric" maxLength={11} value={draft.licenseNumber} onChange={(event) => setDraft({ ...draft, licenseNumber: event.target.value })} className="w-full rounded-xl border border-[#dfe5dd] bg-[#fcfdfb] px-3 py-2.5 text-sm outline-none focus:border-[#8eb94b] dark:border-fleet-input-border dark:bg-fleet-input" />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium">Categoria</span>
                  <NativeSelect value={draft.licenseCategory} onChange={(event) => setDraft({ ...draft, licenseCategory: event.target.value as DriverDraft["licenseCategory"] })} className="w-full rounded-xl border border-[#dfe5dd] bg-[#fcfdfb] px-3 py-2.5 text-sm outline-none focus:border-[#8eb94b] dark:border-fleet-input-border dark:bg-fleet-input">
                    {driverLicenseCategories.map((category) => <option key={category} value={category}>{category}</option>)}
                  </NativeSelect>
                </label>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium">Validade da CNH</span>
                  <Input required type="date" value={draft.licenseExpiresAt} onChange={(event) => setDraft({ ...draft, licenseExpiresAt: event.target.value })} className="w-full rounded-xl border border-[#dfe5dd] bg-[#fcfdfb] px-3 py-2.5 text-sm outline-none focus:border-[#8eb94b] dark:border-fleet-input-border dark:bg-fleet-input" />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium">Status</span>
                  <NativeSelect value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as DriverStatus })} className="w-full rounded-xl border border-[#dfe5dd] bg-[#fcfdfb] px-3 py-2.5 text-sm outline-none focus:border-[#8eb94b] dark:border-fleet-input-border dark:bg-fleet-input">
                    <option value="active">Ativo</option>
                    <option value="inactive">Inativo</option>
                  </NativeSelect>
                </label>
              </div>
              <div className="flex flex-col-reverse gap-3 border-t border-[#edf0eb] pt-5 dark:border-fleet-border sm:flex-row sm:justify-end">
                <Button variant="unstyled" size="auto" type="button" onClick={() => setIsFormOpen(false)} disabled={isSaving} className="rounded-xl border border-[#dfe5dd] px-4 py-2.5 text-sm font-medium text-[#526056] transition hover:bg-[#f3f3f3] disabled:opacity-60 dark:border-fleet-input-border dark:text-[#d9e1da] dark:hover:bg-fleet-highlight">Cancelar</Button>
                <Button variant="unstyled" size="auto" type="submit" disabled={isSaving} className="rounded-xl bg-[#17221c] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#2b3b30] disabled:cursor-wait disabled:opacity-60 dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d]">{isSaving ? "Salvando..." : editingDriver ? "Salvar alterações" : "Cadastrar motorista"}</Button>
              </div>
            </form>
          </section>
        </div>
      )}
    </FleetAppShell>
  );
}
