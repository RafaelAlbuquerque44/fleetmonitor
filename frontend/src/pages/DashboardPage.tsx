import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useEffect, useState, useMemo, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { useCurrentUser } from "../features/auth/useCurrentUser";
import { FleetAppShell } from "../features/navigation/FleetAppShell";
import { DashboardStat, VehicleActions, VehicleStatusBadge } from "../features/vehicles/components";
import { VehicleDetailsDrawer, type VehicleDrawerTab } from "../features/vehicles/VehicleDetailsDrawer";
import { useVehicles } from "../features/vehicles/useVehicles";
import {
  isVehicleStatus,
  vehiclePageSize,
  vehicleStatusLabels,
  vehicleStatuses,
  type Vehicle,
  type VehicleDraft,
  type VehicleStatus,
} from "../features/vehicles/types";

function emptyVehicleDraft(): VehicleDraft {
  return {
    plate: "",
    chassisNumber: "",
    make: "",
    model: "",
    year: new Date().getFullYear(),
    status: "operational",
    initialOdometerKm: 0,
    averageConsumptionKmpl: 10,
  };
}

export function DashboardPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, isLoading, error: userError } = useCurrentUser();
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [isSaving, setIsSaving] = useState(false);
  const [maintenancePendingId, setMaintenancePendingId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | VehicleStatus>(() => {
    const status = searchParams.get("status");
    return status && isVehicleStatus(status) ? status : "all";
  });
  const [brandFilter, setBrandFilter] = useState("all");
  const [pendingMaintenanceOnly, setPendingMaintenanceOnly] = useState(
    () => searchParams.get("pendingMaintenance") === "1",
  );
  const [drawerVehicle, setDrawerVehicle] = useState<Vehicle | null>(null);
  const [drawerTab, setDrawerTab] = useState<VehicleDrawerTab>("general");

  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [isVehicleFormOpen, setIsVehicleFormOpen] = useState(false);
  const [draft, setDraft] = useState<VehicleDraft>(emptyVehicleDraft());

  useEffect(() => {
    const status = searchParams.get("status");
    setStatusFilter(status && isVehicleStatus(status) ? status : "all");
    setPendingMaintenanceOnly(searchParams.get("pendingMaintenance") === "1");
    setPage(1);
  }, [searchParams]);

  useEffect(() => {
    if (!isVehicleFormOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSaving) setIsVehicleFormOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isVehicleFormOpen, isSaving]);
  const vehicleData = useVehicles(
    user !== null,
    page,
    setPage,
    query,
    statusFilter,
  );
  const {
    vehicles,
    statusCounts,
    totalItems,
    totalPages,
    isLoading: isVehiclesLoading,
  } = vehicleData;
  const error = actionError ?? vehicleData.error ?? userError;
  const setError = (message: string | null) => {
    setActionError(message);
    vehicleData.setError(null);
  };

  const availableBrands = useMemo(() => {
    const set = new Set<string>();
    vehicles.forEach((v) => {
      if (v.make) set.add(v.make);
    });
    return Array.from(set).sort();
  }, [vehicles]);

  const displayedVehicles = useMemo(() => {
    return vehicles.filter((v) => {
      if (brandFilter !== "all" && v.make.toLowerCase() !== brandFilter.toLowerCase()) {
        return false;
      }
      if (pendingMaintenanceOnly) {
        return v.status === "maintenance" || v.status === "waiting_part" || v.status === "waiting_service";
      }
      return true;
    });
  }, [vehicles, brandFilter, pendingMaintenanceOnly]);

  function openDrawer(vehicle: Vehicle, tab: VehicleDrawerTab = "general") {
    setDrawerVehicle(vehicle);
    setDrawerTab(tab);
  }

  function openCreateVehicle() {
    setEditingVehicle(null);
    setDraft(emptyVehicleDraft());
    setError(null);
    setIsVehicleFormOpen(true);
  }

  function openEditVehicle(vehicle: Vehicle) {
    setEditingVehicle(vehicle);
    setDraft({
      plate: vehicle.plate,
      chassisNumber: vehicle.chassisNumber ?? "",
      make: vehicle.make,
      model: vehicle.model,
      year: vehicle.year,
      status: vehicle.status,
      averageConsumptionKmpl: vehicle.averageConsumptionKmpl ?? 10,
    });
    setError(null);
    setIsVehicleFormOpen(true);
  }

  async function saveVehicle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    setNotice(null);

    try {
      await vehicleData.save(draft, editingVehicle?.id);
      setNotice(editingVehicle ? "Veículo atualizado com sucesso." : "Veículo cadastrado com sucesso.");
      setIsVehicleFormOpen(false);
    } catch (error) {
      setError(
        error instanceof TypeError
          ? "Não foi possível conectar à API para salvar o veículo."
          : error instanceof Error
            ? error.message
            : "Não foi possível salvar o veículo.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteVehicle(vehicle: Vehicle) {
    if (!window.confirm(`Deseja remover o veículo ${vehicle.plate}? Esta ação não pode ser desfeita.`)) {
      return;
    }

    setError(null);
    setNotice(null);
    try {
      await vehicleData.remove(vehicle);
      setNotice(`Veículo ${vehicle.plate} removido.`);
    } catch (error) {
      setError(
        error instanceof TypeError
          ? "Não foi possível conectar à API para remover o veículo."
          : error instanceof Error
            ? error.message
            : "Não foi possível remover o veículo.",
      );
    }
  }

  async function sendVehicleToMaintenance(vehicle: Vehicle) {
    if (!window.confirm(`Enviar o veículo ${vehicle.plate} para manutenção?`)) {
      return;
    }

    setMaintenancePendingId(vehicle.id);
    setError(null);
    setNotice(null);
    try {
      await vehicleData.save({
        plate: vehicle.plate,
        chassisNumber: vehicle.chassisNumber ?? "",
        make: vehicle.make,
        model: vehicle.model,
        year: vehicle.year,
        status: "maintenance",
      }, vehicle.id);
      setNotice(
        `Veículo ${vehicle.plate} enviado para manutenção. Registre os detalhes na tela de manutenção preventiva.`,
      );
    } catch (error) {
      setError(
        error instanceof TypeError
          ? "Não foi possível conectar à API para atualizar o veículo."
          : error instanceof Error
            ? error.message
            : "Não foi possível enviar o veículo para manutenção.",
      );
    } finally {
      setMaintenancePendingId(null);
    }
  }

  return (
    <FleetAppShell active="vehicles" title="Veículos" statusCounts={statusCounts}>
          <section id="veiculos" className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10 lg:px-10">
            {error && !isVehicleFormOpen && (
              <p role="alert" className="mb-5 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className="mb-5 rounded-xl bg-[#eeeeee] px-4 py-3 text-sm text-[#526f37] dark:bg-fleet-highlight dark:text-[#c4f36b]">
                {notice}
              </p>
            )}

            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-[#84ad45]/40 bg-[#c4f36b]/15 px-3 py-1 text-xs font-semibold text-[#3d5a1c] dark:border-[#c4f36b]/30 dark:bg-[#c4f36b]/10 dark:text-[#c4f36b] mb-2">
                  <span className="size-1.5 rounded-full bg-[#557c26] dark:bg-[#c4f36b] animate-pulse dark:shadow-[0_0_8px_#c4f36b]" />
                  CONTROLE DE ATIVOS OPERACIONAIS
                </div>
                <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl text-slate-900 dark:text-white">
                  Gestão da Frota de Veículos
                </h1>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-2xl">
                  Controle cadastral centralizado, situação operacional, odômetro e histórico completo de intervenções.
                </p>
              </div>
              {!user?.readOnly && (
                <Button
                  type="button"
                  onClick={openCreateVehicle}
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-xl bg-[#557c26] hover:bg-[#43641c] text-white dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d] px-4 text-xs font-bold shadow-md dark:shadow-[0_0_20px_rgba(196,243,107,0.2)] transition-all active:scale-95"
                >
                  <Icon name="plus" className="size-4" />
                  Cadastrar Veículo
                </Button>
              )}
            </div>

            {isLoading ||
            (isVehiclesLoading && vehicles.length === 0 && totalItems === 0 && !error) ? (
              <div className="mt-12 flex flex-col items-center justify-center py-16 text-center text-xs text-slate-400">
                <Icon name="refresh" className="size-7 animate-spin text-[#84ad45] dark:text-[#c4f36b] mb-3" />
                <p className="text-sm font-medium">Carregando dados da frota...</p>
              </div>
            ) : error && !user ? (
              <p role="alert" className="mt-10 text-sm text-red-600 dark:text-red-400">
                {error}
              </p>
            ) : (
              <>
                {/* 4 Cards de Resumo Executivo da Frota */}
                <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <DashboardStat
                    label="Total de Veículos"
                    value={Object.values(statusCounts).reduce((sum, count) => sum + count, 0)}
                    icon="fleet"
                    detail="Total de ativos registrados"
                  />
                  <DashboardStat
                    label="Aptos / Em Operação"
                    value={statusCounts.operational + statusCounts.in_operation + statusCounts.maintenance_completed}
                    icon="check"
                    detail="Disponíveis para rota"
                    tone="green"
                  />
                  <DashboardStat
                    label="Manutenção / Aguardando"
                    value={statusCounts.maintenance + statusCounts.waiting_part + statusCounts.waiting_service}
                    icon="maintenance"
                    detail="Em oficina ou esperando peças"
                    tone="amber"
                  />
                  <DashboardStat
                    label="Parados / Inativos"
                    value={statusCounts.stopped + statusCounts.inactive}
                    icon="fleet"
                    detail="Fora de circulação"
                    tone="slate"
                  />
                </div>

                {/* Filtros em Abas de Status Rápidas */}
                <div className="mt-6 flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/80 bg-slate-100/80 p-1.5 dark:border-fleet-border dark:bg-fleet-surface/80 backdrop-blur-md">
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter("all");
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all duration-200 ${
                      statusFilter === "all"
                        ? "bg-white text-[#3d5a1c] shadow-sm border border-slate-200/60 dark:bg-[#c4f36b] dark:text-[#17221c] dark:shadow-[0_0_15px_rgba(196,243,107,0.2)] font-bold"
                        : "text-slate-600 hover:text-slate-900 hover:bg-white/50 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-fleet-raised/50"
                    }`}
                  >
                    <span>Todos</span>
                    <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-fleet-base dark:text-slate-300">
                      {Object.values(statusCounts).reduce((sum, count) => sum + count, 0)}
                    </span>
                  </button>

                  {vehicleStatuses.map((status) => {
                    const count = statusCounts[status];
                    const isActive = statusFilter === status;
                    return (
                      <button
                        key={status}
                        type="button"
                        onClick={() => {
                          setStatusFilter(status);
                          setPage(1);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all duration-200 ${
                          isActive
                            ? "bg-white text-[#3d5a1c] shadow-sm border border-slate-200/60 dark:bg-[#c4f36b] dark:text-[#17221c] dark:shadow-[0_0_15px_rgba(196,243,107,0.2)] font-bold"
                            : "text-slate-600 hover:text-slate-900 hover:bg-white/50 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-fleet-raised/50"
                        }`}
                      >
                        <span>{vehicleStatusLabels[status]}</span>
                        <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-fleet-base dark:text-slate-300">
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div
                  aria-busy={isVehiclesLoading}
                  className="mt-4 rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-fleet-border dark:bg-fleet-surface overflow-hidden"
                >
                  <div className="flex flex-col gap-3 border-b border-slate-100 p-4 dark:border-fleet-border lg:flex-row lg:items-center lg:justify-between sm:px-6">
                    <div>
                      <h2 className="text-base font-bold text-slate-800 dark:text-slate-100">
                        Lista de Veículos
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {totalItems === 0 ? 0 : (page - 1) * vehiclePageSize + 1}
                        {"–"}
                        {Math.min(page * vehiclePageSize, totalItems)} de {totalItems} veículos cadastrados
                      </p>
                    </div>
                    
                    {/* Filtros Funcionais Adicionais */}
                    <div className="flex flex-wrap items-center gap-2.5">
                      {/* Busca */}
                      <div className="relative flex-1 sm:w-64">
                        <Icon name="search" className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
                        <Input
                          value={query}
                          onChange={(event) => {
                            setQuery(event.target.value);
                            setPage(1);
                          }}
                          placeholder="Buscar placa, chassi, modelo..."
                          className="h-8.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 py-1 pl-8.5 pr-3 text-xs outline-none focus:border-emerald-500 dark:border-fleet-border dark:bg-fleet-base shadow-xs"
                        />
                      </div>

                      {/* Filtro por Marca */}
                      {availableBrands.length > 0 && (
                        <select
                          value={brandFilter}
                          onChange={(e) => setBrandFilter(e.target.value)}
                          className="h-8.5 rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-xs font-semibold text-slate-700 dark:border-fleet-border dark:bg-fleet-base dark:text-slate-100 shadow-xs"
                        >
                          <option value="all">Todas as Marcas</option>
                          {availableBrands.map((b) => (
                            <option key={b} value={b}>{b}</option>
                          ))}
                        </select>
                      )}

                      {/* Filtro Manutenção Pendente */}
                      <button
                        type="button"
                        onClick={() => setPendingMaintenanceOnly((prev) => !prev)}
                        className={`h-8.5 rounded-xl border px-3 text-xs font-semibold transition-all shadow-xs ${
                          pendingMaintenanceOnly
                            ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-fleet-border dark:bg-fleet-base dark:text-slate-300 dark:hover:bg-fleet-raised"
                        }`}
                      >
                        Manutenção Pendente
                      </button>
                    </div>
                  </div>

                  {displayedVehicles.length === 0 ? (
                    <div className="px-6 py-14 text-center">
                      <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-[#eeeeee] text-[#6d9144] dark:bg-fleet-highlight dark:text-[#c4f36b]">
                        <Icon name="fleet" className="size-6" />
                      </span>
                      <h3 className="mt-4 font-semibold text-sm">
                        {totalItems === 0 && query.trim().length === 0 && statusFilter === "all"
                          ? "Sua frota começa aqui"
                          : "Nenhum veículo encontrado com os filtros aplicados"}
                      </h3>
                      <p className="mx-auto mt-1 max-w-sm text-xs text-[#748078] dark:text-[#a7b2a9]">
                        {totalItems === 0 && query.trim().length === 0 && statusFilter === "all"
                          ? "Cadastre o primeiro veículo para começar a acompanhar sua operação."
                          : "Tente ajustar a busca, a marca ou desmarcar os filtros."}
                      </p>
                      {totalItems === 0 && query.trim().length === 0 && statusFilter === "all" && !user?.readOnly && (
                        <Button
                          variant="unstyled"
                          size="auto"
                          type="button"
                          onClick={openCreateVehicle}
                          className="mt-4 text-xs font-semibold text-[#66883f] hover:underline dark:text-[#c4f36b]"
                        >
                          Cadastrar primeiro veículo
                        </Button>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="hidden overflow-x-auto md:block">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50/80 text-[11px] font-bold text-slate-500 uppercase tracking-wider dark:bg-fleet-surface dark:text-slate-400 border-b border-slate-100 dark:border-fleet-border">
                            <tr>
                              <th className="px-5 py-3.5">Veículo / Modelo</th>
                              <th className="px-5 py-3.5">Placa</th>
                              <th className="px-5 py-3.5">Ano / Chassi</th>
                              <th className="px-5 py-3.5">Status Operacional</th>
                              <th className="px-5 py-3.5 text-right">Ações Rápidas</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-fleet-border">
                            {displayedVehicles.map((vehicle) => (
                              <tr
                                key={vehicle.id}
                                className="transition hover:bg-slate-50/80 dark:hover:bg-fleet-raised/70 cursor-pointer"
                                onClick={() => openDrawer(vehicle, "general")}
                              >
                                <td className="px-5 py-3.5">
                                  <div className="flex items-center gap-3">
                                    <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400 shadow-2xs">
                                      <Icon name="fleet" className="size-4.5" />
                                    </span>
                                    <div>
                                      <span className="block font-bold text-slate-900 dark:text-white">
                                        {vehicle.make} {vehicle.model}
                                      </span>
                                      <span className="text-[11px] font-mono text-slate-400">
                                        ID #{vehicle.id}
                                      </span>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-5 py-3.5">
                                  <span className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-fleet-base px-2.5 py-1 font-mono text-xs font-bold text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 shadow-2xs tracking-wider">
                                    {vehicle.plate}
                                  </span>
                                </td>
                                <td className="px-5 py-3.5 text-slate-600 dark:text-slate-400">
                                  <span className="font-semibold text-slate-800 dark:text-slate-200">{vehicle.year}</span>
                                  {vehicle.chassisNumber && (
                                    <span className="block text-[10px] font-mono text-slate-400">
                                      {vehicle.chassisNumber}
                                    </span>
                                  )}
                                </td>
                                <td className="px-5 py-3.5">
                                  <VehicleStatusBadge status={vehicle.status} />
                                </td>
                                <td className="px-5 py-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => openDrawer(vehicle, "general")}
                                      className="rounded-lg px-2.5 py-1 text-xs font-semibold text-[#3d5a1c] bg-[#c4f36b]/20 hover:bg-[#c4f36b]/35 dark:text-[#c4f36b] dark:bg-[#c4f36b]/15 dark:hover:bg-[#c4f36b]/25 transition-colors"
                                      title="Ver Detalhes do Veículo"
                                    >
                                      Detalhes
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openDrawer(vehicle, "maintenance")}
                                      className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 dark:text-slate-300 dark:bg-fleet-base dark:hover:bg-fleet-highlight transition-colors"
                                      title="Histórico de Manutenções"
                                    >
                                      Histórico
                                    </button>
                                    {!user?.readOnly && (
                                      <button
                                        type="button"
                                        onClick={() => navigate(`/app/maintenance?tab=maintenance&vehiclePlate=${vehicle.plate}&openNewOs=1`)}
                                        className="rounded-lg px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 dark:text-blue-400 dark:bg-blue-950/40 dark:hover:bg-blue-900/60 transition-colors"
                                        title="Abrir Ordem de Serviço"
                                      >
                                        Abrir OS
                                      </button>
                                    )}
                                    {!user?.readOnly && (
                                      <VehicleActions
                                        vehicle={vehicle}
                                        onEdit={openEditVehicle}
                                        onDelete={deleteVehicle}
                                        onSendToMaintenance={sendVehicleToMaintenance}
                                        maintenancePending={maintenancePendingId === vehicle.id}
                                      />
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Mobile Cards */}
                      <div className="divide-y divide-[#edf0eb] md:hidden dark:divide-fleet-border">
                        {displayedVehicles.map((vehicle) => (
                          <article
                            key={vehicle.id}
                            className="p-4 cursor-pointer hover:bg-[#f8fbf6] dark:hover:bg-fleet-highlight"
                            onClick={() => openDrawer(vehicle, "general")}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <p className="font-bold text-sm text-[#17221c] dark:text-[#eff4ef]">
                                  {vehicle.make} {vehicle.model}
                                </p>
                                <p className="mt-0.5 text-xs text-[#849087]">
                                  {vehicle.plate} · {vehicle.year}
                                </p>
                              </div>
                              <VehicleStatusBadge status={vehicle.status} />
                            </div>

                            <div className="mt-3 flex items-center justify-between border-t border-[#edf0eb] pt-2 dark:border-fleet-border text-xs" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => openDrawer(vehicle, "general")}
                                className="font-semibold text-[#557c26] dark:text-[#c4f36b]"
                              >
                                Ver Detalhes &gt;
                              </button>
                              {!user?.readOnly && (
                                <VehicleActions
                                  vehicle={vehicle}
                                  onEdit={openEditVehicle}
                                  onDelete={deleteVehicle}
                                  onSendToMaintenance={sendVehicleToMaintenance}
                                  maintenancePending={maintenancePendingId === vehicle.id}
                                />
                              )}
                            </div>
                          </article>
                        ))}
                      </div>
                    </>
                  )}
                  {totalItems > 0 && totalPages > 1 && (
                    <nav
                      aria-label="Paginação de veículos"
                      className="flex items-center justify-between gap-4 border-t border-[#edf0eb] px-5 py-4 dark:border-fleet-border sm:px-6"
                    >
                      <p className="text-xs text-[#748078] dark:text-[#a7b2a9]">
                        Página {page} de {totalPages}
                      </p>
                      <div className="flex gap-2">
                        <Button variant="unstyled" size="auto"
                          type="button"
                          onClick={() => setPage((current) => Math.max(1, current - 1))}
                          disabled={page === 1 || isVehiclesLoading}
                          className="rounded-lg border border-[#dfe5dd] px-3 py-2 text-sm font-medium text-[#526056] transition hover:bg-[#f3f3f3] disabled:cursor-not-allowed disabled:opacity-50 dark:border-fleet-input-border dark:text-[#d9e1da] dark:hover:bg-fleet-highlight"
                        >
                          Anterior
                        </Button>
                        <Button variant="unstyled" size="auto"
                          type="button"
                          onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                          disabled={page === totalPages || isVehiclesLoading}
                          className="rounded-lg border border-[#dfe5dd] px-3 py-2 text-sm font-medium text-[#526056] transition hover:bg-[#f3f3f3] disabled:cursor-not-allowed disabled:opacity-50 dark:border-fleet-input-border dark:text-[#d9e1da] dark:hover:bg-fleet-highlight"
                        >
                          Próxima
                        </Button>
                      </div>
                    </nav>
                  )}
                </div>
              </>
            )}
          </section>

        {isVehicleFormOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs transition-opacity"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !isSaving) {
                setIsVehicleFormOpen(false);
              }
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="vehicle-form-title"
              className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-fleet-raised border border-[#e2e7df] dark:border-fleet-border animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="flex items-center justify-between border-b border-[#edf0eb] px-6 py-4 dark:border-fleet-border">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-[#f0f4ec] text-[#4d7224] dark:bg-fleet-highlight dark:text-[#c4f36b]">
                    <Icon name="fleet" className="size-4" />
                  </span>
                  <div>
                    <h2 id="vehicle-form-title" className="text-base font-bold text-[#17221c] dark:text-[#eff4ef]">
                      {editingVehicle ? "Editar Veículo" : "Novo Veículo na Frota"}
                    </h2>
                    <p className="text-[11px] text-[#748078] dark:text-[#a7b2a9]">
                      Preencha as informações do ativo automotivo
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsVehicleFormOpen(false)}
                  disabled={isSaving}
                  aria-label="Fechar modal"
                  className="rounded-lg p-1 text-[#748078] hover:bg-[#f0f3ee] hover:text-[#17221c] dark:hover:bg-fleet-highlight dark:hover:text-white transition"
                >
                  <Icon name="close" className="size-4.5" />
                </button>
              </div>

              {error && (
                <div className="mx-6 mt-4 rounded-xl bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
                  {error}
                </div>
              )}

              <form onSubmit={saveVehicle} className="p-6 space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-[#48564a] dark:text-[#c2cec5]">
                      Placa do Veículo *
                    </span>
                    <Input
                      required
                      maxLength={7}
                      pattern="[A-Za-z]{3}[0-9][A-Za-z0-9][0-9]{2}"
                      title="Informe uma placa válida no padrão Mercosul ou convencional com 7 caracteres."
                      value={draft.plate}
                      onChange={(event) => setDraft((current) => ({ ...current, plate: event.target.value }))}
                      placeholder="Ex.: ABC1D23"
                      className="h-9.5 rounded-lg border-[#dfe5dd] bg-[#fcfdfb] px-3 text-xs uppercase font-mono tracking-wider dark:border-fleet-input-border dark:bg-fleet-input"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-[#48564a] dark:text-[#c2cec5]">
                      Ano de Fabricação *
                    </span>
                    <Input
                      required
                      type="number"
                      min={1900}
                      max={new Date().getFullYear() + 1}
                      value={draft.year}
                      onChange={(event) => setDraft((current) => ({ ...current, year: Number(event.target.value) }))}
                      className="h-9.5 rounded-lg border-[#dfe5dd] bg-[#fcfdfb] px-3 text-xs dark:border-fleet-input-border dark:bg-fleet-input"
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[#48564a] dark:text-[#c2cec5]">
                    Número do Chassi
                  </span>
                  <Input
                    maxLength={50}
                    value={draft.chassisNumber}
                    onChange={(event) => setDraft((current) => ({ ...current, chassisNumber: event.target.value }))}
                    placeholder="Opcional (17 caracteres VIN)"
                    className="h-9.5 rounded-lg border-[#dfe5dd] bg-[#fcfdfb] px-3 text-xs uppercase font-mono dark:border-fleet-input-border dark:bg-fleet-input"
                  />
                </label>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-[#48564a] dark:text-[#c2cec5]">
                      Marca / Fabricante *
                    </span>
                    <Input
                      required
                      maxLength={100}
                      value={draft.make}
                      onChange={(event) => setDraft((current) => ({ ...current, make: event.target.value }))}
                      placeholder="Ex.: Volvo, Scania, Mercedes..."
                      className="h-9.5 rounded-lg border-[#dfe5dd] bg-[#fcfdfb] px-3 text-xs dark:border-fleet-input-border dark:bg-fleet-input"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-[#48564a] dark:text-[#c2cec5]">
                      Modelo *
                    </span>
                    <Input
                      required
                      maxLength={100}
                      value={draft.model}
                      onChange={(event) => setDraft((current) => ({ ...current, model: event.target.value }))}
                      placeholder="Ex.: FH 540, R 450..."
                      className="h-9.5 rounded-lg border-[#dfe5dd] bg-[#fcfdfb] px-3 text-xs dark:border-fleet-input-border dark:bg-fleet-input"
                    />
                  </label>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-[#48564a] dark:text-[#c2cec5]">
                      Situação Operacional *
                    </span>
                    <NativeSelect
                      value={draft.status}
                      onChange={(event) => {
                        const status = event.target.value;
                        if (isVehicleStatus(status)) {
                          setDraft((current) => ({ ...current, status }));
                        }
                      }}
                      className="h-9.5 rounded-lg border-[#dfe5dd] bg-[#fcfdfb] px-3 text-xs dark:border-fleet-input-border dark:bg-fleet-input"
                    >
                      {vehicleStatuses.map((status) => (
                        <option key={status} value={status}>{vehicleStatusLabels[status]}</option>
                      ))}
                    </NativeSelect>
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-[#48564a] dark:text-[#c2cec5]">
                      Consumo Médio (km/L)
                    </span>
                    <Input
                      type="number"
                      step="0.1"
                      min={1}
                      max={50}
                      value={draft.averageConsumptionKmpl ?? 10}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          averageConsumptionKmpl: Number(event.target.value),
                        }))
                      }
                      placeholder="Ex.: 10"
                      className="h-9.5 rounded-lg border-[#dfe5dd] bg-[#fcfdfb] px-3 text-xs dark:border-fleet-input-border dark:bg-fleet-input"
                    />
                  </label>
                </div>

                {/* Quilometragem Inicial (obrigatória na criação; protegida contra edição manual após cadastro) */}
                {!editingVehicle ? (
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-[#48564a] dark:text-[#c2cec5]">
                      Quilometragem Inicial (Hodômetro Atual em km) *
                    </span>
                    <Input
                      required
                      type="number"
                      min={0}
                      step={1}
                      value={draft.initialOdometerKm ?? 0}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          initialOdometerKm: Math.max(0, Math.floor(Number(event.target.value) || 0)),
                        }))
                      }
                      placeholder="Ex.: 50000"
                      className="h-9.5 rounded-lg border-[#dfe5dd] bg-[#fcfdfb] px-3 text-xs dark:border-fleet-input-border dark:bg-fleet-input"
                    />
                    <span className="text-[11px] text-[#6d7a70] dark:text-[#93a097]">
                      Referência central compartilhada com Abastecimentos, Saídas, Manutenção e Pneus.
                    </span>
                  </label>
                ) : (
                  <div className="rounded-xl border border-[#dfe5dd] bg-[#f7faf6] px-3.5 py-2.5 text-xs dark:border-fleet-border dark:bg-fleet-base">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#48564a] dark:text-[#c2cec5]">
                        Hodômetro Central (Protegido)
                      </span>
                      <span className="font-mono font-bold text-[#17221c] dark:text-[#c4f36b] tabular-nums">
                        {(editingVehicle.currentOdometerKm ?? 0).toLocaleString("pt-BR")} km
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#6d7a70] dark:text-[#93a097]">
                      Atualizado automaticamente pelas operações. Para ajustes excepcionais, abra a ficha do veículo &rarr; aba Hodômetro.
                    </p>
                  </div>
                )}

                <div className="mt-5 flex items-center justify-end gap-2.5 border-t border-[#edf0eb] pt-4 dark:border-fleet-border">
                  <button
                    type="button"
                    onClick={() => setIsVehicleFormOpen(false)}
                    disabled={isSaving}
                    className="h-9 rounded-lg border border-[#d8dfd5] px-4 text-xs font-semibold text-[#516054] hover:bg-[#f0f3ee] transition dark:border-fleet-border dark:text-[#c2cec5] dark:hover:bg-fleet-highlight disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="h-9 rounded-lg bg-[#557c26] px-4 text-xs font-semibold text-white shadow-xs hover:bg-[#43641c] transition dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d] disabled:opacity-60 flex items-center gap-1.5"
                  >
                    {isSaving && <Icon name="refresh" className="size-3.5 animate-spin" />}
                    <span>{isSaving ? "Salvando..." : editingVehicle ? "Salvar Alterações" : "Cadastrar Veículo"}</span>
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}

        {/* Drawer de Detalhes Completos do Veículo */}
        <VehicleDetailsDrawer
          vehicle={drawerVehicle}
          isOpen={drawerVehicle !== null}
          readOnly={Boolean(user?.readOnly)}
          initialTab={drawerTab}
          onClose={() => setDrawerVehicle(null)}
          onEdit={(v) => {
            setDrawerVehicle(null);
            openEditVehicle(v);
          }}
        />
    </FleetAppShell>
  );
}
