import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Icon } from "../components/Icon";
import { useCurrentUser } from "../features/auth/useCurrentUser";
import { FleetAppShell } from "../features/navigation/FleetAppShell";
import { listVehicles } from "../features/vehicles/api";
import { listDrivers } from "../features/drivers/api";
import {
  cancelTrip,
  completeTripReturn,
  createTripDeparture,
  listTrips,
  type TripRecord,
} from "../features/trips/api";
import type { Vehicle } from "../features/vehicles/types";
import type { Driver } from "../features/drivers/types";

function localDateTimeValue(): string {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return now.toISOString().slice(0, 16);
}

export type { TripRecord };

export function TripsPage() {
  const { user } = useCurrentUser();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Modais
  const [isDepartureModalOpen, setIsDepartureModalOpen] = useState(false);
  const [returningTrip, setReturningTrip] = useState<TripRecord | null>(null);

  // Filtros
  const [filterStatus, setFilterStatus] = useState<"all" | "in_progress" | "completed" | "cancelled">("all");
  const [filterVehicle, setFilterVehicle] = useState("all");
  const [filterDriver, setFilterDriver] = useState("all");

  // Form de Saída
  const [depVehicleId, setDepVehicleId] = useState("");
  const [depDriverId, setDepDriverId] = useState("");
  const [depDateTime, setDepDateTime] = useState(localDateTimeValue);
  const [depKm, setDepKm] = useState("");
  const [depDestination, setDepDestination] = useState("");
  const [depReason, setDepReason] = useState("");
  const [depChecklist, setDepChecklist] = useState<"ok" | "with_issues">("ok");
  const [depNotes, setDepNotes] = useState("");

  // Form de Retorno
  const [retDateTime, setRetDateTime] = useState(localDateTimeValue);
  const [retKm, setRetKm] = useState("");
  const [retNotes, setRetNotes] = useState("");
  const [retIssues, setRetIssues] = useState("");

  useEffect(() => {
    let active = true;
    async function loadData() {
      setLoading(true);
      try {
        const [vRes, dRes, tRes] = await Promise.all([
          listVehicles(1, 100, "", "all"),
          listDrivers(1, 100, "", "active"),
          listTrips(),
        ]);
        if (!active) return;
        setVehicles(vRes.items);
        setDrivers(dRes.items);
        setTrips(tRes);
        if (vRes.items.length > 0) {
          setDepVehicleId(String(vRes.items[0]?.id));
        }
        if (dRes.items.length > 0) {
          setDepDriverId(String(dRes.items[0]?.id));
        }
      } catch (err) {
        if (active) setError("Não foi possível carregar a frota, condutores ou viagens.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadData();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isDepartureModalOpen && !returningTrip) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) {
        setIsDepartureModalOpen(false);
        setReturningTrip(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isDepartureModalOpen, returningTrip, saving]);

  // Veículos disponíveis para saída (não em operação, parados ou em manutenção)
  const availableVehiclesForDeparture = useMemo(() => {
    const vehiclesInTrip = new Set(
      trips.filter((t) => t.status === "in_progress").map((t) => t.vehicleId),
    );
    return vehicles.filter(
      (v) => (v.status === "operational" || v.status === "stopped") && !vehiclesInTrip.has(v.id),
    );
  }, [vehicles, trips]);

  // Filtragem da Listagem
  const filteredTrips = useMemo(() => {
    return trips.filter((t) => {
      if (filterStatus !== "all" && t.status !== filterStatus) return false;
      if (filterVehicle !== "all" && String(t.vehicleId) !== filterVehicle) return false;
      if (filterDriver !== "all" && String(t.driverId) !== filterDriver) return false;
      return true;
    });
  }, [trips, filterStatus, filterVehicle, filterDriver]);

  // Estatísticas
  const activeTripsCount = useMemo(() => trips.filter((t) => t.status === "in_progress").length, [trips]);
  const cancelledTripsCount = useMemo(() => trips.filter((t) => t.status === "cancelled").length, [trips]);
  const filterDriverOptions = useMemo(() => {
    const byId = new Map<number, string>();
    for (const d of drivers) byId.set(d.id, d.fullName);
    for (const t of trips) {
      if (!byId.has(t.driverId)) byId.set(t.driverId, t.driverName);
    }
    return Array.from(byId.entries())
      .map(([id, fullName]) => ({ id, fullName }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [drivers, trips]);
  const completedTripsCount = useMemo(() => trips.filter((t) => t.status === "completed").length, [trips]);
  const totalKmDriven = useMemo(() => trips.reduce((sum, t) => sum + (t.distanceKm ?? 0), 0), [trips]);
  const activeTripsList = useMemo(() => trips.filter((t) => t.status === "in_progress"), [trips]);
  const avgKm = completedTripsCount > 0 ? Math.round(totalKmDriven / completedTripsCount) : 0;
  const fleetReadiness = vehicles.length > 0 ? Math.round((availableVehiclesForDeparture.length / vehicles.length) * 100) : 0;

  // Submissão da Saída
  async function submitDeparture(e: FormEvent) {
    e.preventDefault();
    if (saving) return;

    const vId = Number(depVehicleId);
    const dId = Number(depDriverId);
    const km = Number(depKm);

    if (!vId || !dId || isNaN(km) || km < 0 || !depDestination.trim() || !depReason.trim()) {
      setError("Preencha todos os campos obrigatórios da saída.");
      return;
    }

    const vehicleObj = vehicles.find((v) => v.id === vId);
    const driverObj = drivers.find((d) => d.id === dId);
    if (!vehicleObj || !driverObj) return;

    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      await createTripDeparture({
        vehicleId: vId,
        driverId: dId,
        departureAt: depDateTime,
        departureKm: km,
        destination: depDestination.trim(),
        reason: depReason.trim(),
        checklistStatus: depChecklist,
        departureNotes: depNotes.trim() || undefined,
      });

      const freshTrips = await listTrips();
      setTrips(freshTrips);
      setVehicles((prev) =>
        prev.map((v) => (v.id === vehicleObj.id ? { ...v, status: "in_operation" } : v)),
      );

      setIsDepartureModalOpen(false);
      setDepDestination("");
      setDepReason("");
      setDepKm("");
      setDepNotes("");
      setNotice(`Saída do veículo ${vehicleObj.plate} com o condutor ${driverObj.fullName} registrada com sucesso!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao registrar a saída do veículo.");
    } finally {
      setSaving(false);
    }
  }

  // Abrir Modal de Retorno
  function openReturnModal(trip: TripRecord) {
    setReturningTrip(trip);
    setRetDateTime(localDateTimeValue());
    setRetKm(String(trip.departureKm + 10));
    setRetNotes("");
    setRetIssues("");
    setError(null);
  }

  // Cancelar saída em trânsito
  async function handleCancelTrip(trip: TripRecord) {
    if (saving) return;
    if (!window.confirm(`Cancelar a saída do veículo ${trip.vehiclePlate} e liberá-lo como disponível?`)) {
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await cancelTrip(trip.id);
      const freshTrips = await listTrips();
      setTrips(freshTrips);
      setVehicles((prev) =>
        prev.map((v) => (v.id === trip.vehicleId ? { ...v, status: "operational" } : v)),
      );
      setNotice(`Saída de ${trip.vehiclePlate} cancelada e veículo liberado como disponível.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cancelar a saída.");
    } finally {
      setSaving(false);
    }
  }

  // Submissão do Retorno
  async function submitReturn(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!returningTrip) return;

    const km = Number(retKm);
    if (isNaN(km) || km < returningTrip.departureKm) {
      setError(`A quilometragem de retorno (${km} km) não pode ser inferior à saída (${returningTrip.departureKm} km).`);
      return;
    }

    const depDate = new Date(returningTrip.departureAt).getTime();
    const retDate = new Date(retDateTime).getTime();
    if (isNaN(retDate) || retDate < depDate) {
      setError("A data e hora de retorno não pode ser anterior à data e hora de saída.");
      return;
    }

    if (!window.confirm(`Confirmar o retorno do veículo ${returningTrip.vehiclePlate}?`)) {
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    const distance = km - returningTrip.departureKm;

    try {
      const result = await completeTripReturn(returningTrip.id, {
        returnAt: retDateTime,
        returnKm: km,
        returnNotes: retNotes.trim() || undefined,
        issuesIdentified: retIssues.trim() || undefined,
      });

      const [freshTrips, freshVehicles] = await Promise.all([
        listTrips(),
        listVehicles(1, 100, "", "all").catch(() => null),
      ]);
      setTrips(freshTrips);
      if (freshVehicles) {
        setVehicles(freshVehicles.items);
      } else {
        setVehicles((prev) =>
          prev.map((v) =>
            v.id === returningTrip.vehicleId
              ? {
                  ...v,
                  status: "operational",
                  currentOdometerKm: Math.max(v.currentOdometerKm ?? 0, km),
                  fuelBalanceMl: result.remainingFuelBalanceMl ?? v.fuelBalanceMl,
                }
              : v,
          ),
        );
      }

      const consumedLiters = ((result.fuelConsumedMl ?? 0) / 1000).toLocaleString("pt-BR", {
        maximumFractionDigits: 1,
      });
      const remainingLiters = ((result.remainingFuelBalanceMl ?? 0) / 1000).toLocaleString("pt-BR", {
        maximumFractionDigits: 1,
      });

      setReturningTrip(null);
      setNotice(
        `Retorno de ${returningTrip.vehiclePlate} concluído! Distância: ${distance.toLocaleString("pt-BR")} km · Consumo descontado: ${consumedLiters} L · Saldo restante: ${remainingLiters} L.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao concluir o retorno do veículo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <FleetAppShell active="trips" title="Controle de Saída" breadcrumb="Operação">
      <section className="mx-auto max-w-7xl px-5 py-6 sm:px-8 sm:py-8 lg:px-10 space-y-6">
        {/* Top Header */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#c4f36b]/20 px-2.5 py-0.5 text-[11px] font-bold text-[#45691c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                <span className="size-1.5 rounded-full bg-[#557c26] dark:bg-[#c4f36b] animate-pulse" />
                DESPACHO & CONTROLE LOGÍSTICO
              </span>
            </div>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl text-slate-900 dark:text-white">
              Controle de Saídas & Retornos
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Rastreamento de rotas ativas, hodômetros de saída/retorno, checklist de conformidade e condutores em trânsito.
            </p>
          </div>

          {!user?.readOnly && (
            <Button
              type="button"
              onClick={() => {
                if (availableVehiclesForDeparture.length === 0) {
                  setError("Nenhum veículo disponível para saída no momento. Todos estão em operação, inativos ou em oficina.");
                  return;
                }
                if (drivers.length === 0) {
                  setError("Nenhum motorista ativo cadastrado. Cadastre um motorista antes de registrar uma saída.");
                  return;
                }
                setDepVehicleId(String(availableVehiclesForDeparture[0]?.id));
                setDepDriverId((prev) => prev || String(drivers[0]?.id ?? ""));
                setDepDateTime(localDateTimeValue());
                setDepKm("");
                setError(null);
                setIsDepartureModalOpen(true);
              }}
              className="inline-flex h-9 items-center gap-2 rounded-xl bg-[#557c26] px-4 text-xs font-bold text-white shadow-md shadow-[#557c26]/20 hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:shadow-[#c4f36b]/15 dark:hover:bg-[#d2fb8d] transition-all hover:scale-[1.02]"
            >
              <Icon name="trip" className="size-4" />
              <span>Registrar Nova Saída</span>
            </Button>
          )}
        </div>

        {/* 4 Cards de Métricas Visuais (Bento Grid) */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* Card 1: Em Operação (Radar Ativo) */}
          <div className="relative overflow-hidden rounded-2xl border border-blue-200/70 bg-blue-50/40 p-4.5 shadow-xs dark:border-blue-900/40 dark:bg-blue-950/20 backdrop-blur-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-blue-800 dark:text-blue-300">Em Rota Operacional</span>
              <span className="flex size-7 items-center justify-center rounded-lg bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300">
                <span className="size-2 rounded-full bg-blue-600 animate-ping" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-extrabold text-blue-700 dark:text-blue-300 tabular-nums">
                {activeTripsCount}
              </span>
              <span className="text-xs font-medium text-blue-600/80 dark:text-blue-400/80">veículos na rua</span>
            </div>
            <p className="mt-3 text-[11px] font-medium text-blue-700/80 dark:text-blue-300/80">
              Despachos em trânsito com retorno pendente
            </p>
          </div>

          {/* Card 2: Viagens Concluídas */}
          <div className="rounded-2xl border border-slate-200/80 bg-white/80 p-4.5 shadow-xs dark:border-fleet-border dark:bg-fleet-raised/80 backdrop-blur-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Viagens Concluídas</span>
              <span className="rounded-lg bg-slate-100 p-2 text-slate-600 dark:bg-fleet-surface dark:text-[#c4f36b]">
                <Icon name="checkCircle" className="size-4" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {completedTripsCount}
              </span>
              <span className="text-xs font-medium text-slate-400">retornos</span>
            </div>
            <p className="mt-3 text-[11px] text-slate-400">
              Média de {avgKm} km rodados por viagem
            </p>
          </div>

          {/* Card 3: Km Total Rodado */}
          <div className="rounded-2xl border border-slate-200/80 bg-white/80 p-4.5 shadow-xs dark:border-fleet-border dark:bg-fleet-raised/80 backdrop-blur-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Distância Acumulada</span>
              <span className="rounded-lg bg-slate-100 p-2 text-slate-600 dark:bg-fleet-surface dark:text-[#c4f36b]">
                <Icon name="gauge" className="size-4" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-extrabold text-[#557c26] dark:text-[#c4f36b] tabular-nums">
                {totalKmDriven.toLocaleString("pt-BR")}
              </span>
              <span className="text-xs font-bold text-slate-500">km</span>
            </div>
            <p className="mt-3 text-[11px] text-slate-400">
              Distância total controlada pela plataforma
            </p>
          </div>

          {/* Card 4: Veículos Prontos & Prontidão */}
          <div className="rounded-2xl border border-slate-200/80 bg-white/80 p-4.5 shadow-xs dark:border-fleet-border dark:bg-fleet-raised/80 backdrop-blur-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Prontidão no Pátio</span>
              <span className="rounded-full bg-[#c4f36b]/20 px-2 py-0.5 text-[10px] font-bold text-[#45691c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                {fleetReadiness}% Livre
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {availableVehiclesForDeparture.length}
              </span>
              <span className="text-xs font-medium text-slate-400">de {vehicles.length} veículos</span>
            </div>
            <div className="mt-3">
              <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-fleet-border overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#84ad45] to-[#c4f36b] transition-all duration-500"
                  style={{ width: `${fleetReadiness}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Mensagens de Alerta e Notificação */}
        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="rounded-xl bg-[#c4f36b]/15 border border-[#c4f36b]/30 px-4 py-3 text-xs font-semibold text-[#3d5a1c] dark:text-[#c4f36b]">
            {notice}
          </p>
        )}

        {/* SEÇÃO VISUAL DE DESTAQUE: VEÍCULOS EM ROTA AGORA */}
        {activeTripsList.length > 0 && (
          <div className="rounded-2xl border border-blue-200/80 bg-blue-50/20 p-5 dark:border-blue-900/40 dark:bg-blue-950/10 backdrop-blur-xs">
            <div className="flex items-center justify-between pb-3 border-b border-blue-100 dark:border-blue-900/30">
              <div className="flex items-center gap-2.5">
                <span className="size-2.5 rounded-full bg-blue-500 animate-ping" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Radar Operacional • Veículos em Trânsito ({activeTripsList.length})
                </h2>
              </div>
              <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                Aguardando retorno ao pátio
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {activeTripsList.map((trip) => (
                <div
                  key={trip.id}
                  className="relative flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-4.5 shadow-xs transition-all hover:shadow-md hover:border-[#c4f36b]/60 dark:border-fleet-border dark:bg-fleet-raised"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-flex items-center rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-extrabold text-slate-900 border border-slate-300 dark:bg-fleet-base dark:text-[#c4f36b] dark:border-fleet-border">
                          {trip.vehiclePlate}
                        </span>
                        <p className="mt-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                          {trip.vehicleModel}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-extrabold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                        <span className="size-1.5 rounded-full bg-blue-600 animate-pulse" />
                        EM ROTA
                      </span>
                    </div>

                    <div className="mt-3.5 space-y-1.5 text-xs">
                      <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                        <Icon name="driver" className="size-3.5 text-[#557c26] dark:text-[#c4f36b]" />
                        <span className="font-semibold">{trip.driverName}</span>
                      </div>
                      <div className="flex items-start gap-2 text-slate-600 dark:text-slate-300">
                        <Icon name="arrow" className="size-3.5 text-slate-400 mt-0.5 rotate-45" />
                        <div>
                          <span className="font-medium text-slate-800 dark:text-white">{trip.destination}</span>
                          <span className="block text-[11px] text-slate-400 truncate">{trip.reason}</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100 dark:border-fleet-border">
                        <span>Saída: {new Date(trip.departureAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                        <span className="font-mono font-medium">Km {trip.departureKm.toLocaleString("pt-BR")}</span>
                      </div>
                    </div>
                  </div>

                  {!user?.readOnly && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => openReturnModal(trip)}
                      className="mt-4 w-full h-8.5 rounded-xl bg-[#557c26] text-xs font-bold text-white shadow-xs hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d] transition-all"
                    >
                      Registrar Retorno
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tabela de Saídas e Retornos com Filtros Modernos */}
        <div className="rounded-2xl border border-slate-200/80 bg-white/90 shadow-xs dark:border-fleet-border dark:bg-fleet-surface/90 backdrop-blur-md overflow-hidden">
          {/* Barra de Filtros */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 p-4 dark:border-fleet-border">
            <div className="flex items-center gap-3">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                Histórico de Despacho & Viagens
              </span>
              <span className="rounded-full bg-[#c4f36b]/15 px-2.5 py-0.5 text-xs font-bold text-[#45691c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                {filteredTrips.length} registros
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {/* Segmented Filtro Status */}
              <div className="flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-fleet-border dark:bg-fleet-raised">
                <button
                  type="button"
                  onClick={() => setFilterStatus("all")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-all ${
                    filterStatus === "all"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-fleet-surface dark:text-[#c4f36b]"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  Todas ({trips.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterStatus("in_progress")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-all ${
                    filterStatus === "in_progress"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-fleet-surface dark:text-[#c4f36b]"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  Em Rota ({activeTripsCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterStatus("completed")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-all ${
                    filterStatus === "completed"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-fleet-surface dark:text-[#c4f36b]"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  Concluídas ({completedTripsCount})
                </button>
                {cancelledTripsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilterStatus("cancelled")}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-all ${
                      filterStatus === "cancelled"
                        ? "bg-white text-slate-900 shadow-xs dark:bg-fleet-surface dark:text-[#c4f36b]"
                        : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                    }`}
                  >
                    Canceladas ({cancelledTripsCount})
                  </button>
                )}
              </div>

              {/* Filtro Veículo */}
              <select
                aria-label="Filtrar por veículo"
                value={filterVehicle}
                onChange={(e) => setFilterVehicle(e.target.value)}
                className="h-8.5 rounded-xl border border-slate-200 bg-white px-3 text-xs outline-none focus:border-[#84ad45] dark:border-fleet-border dark:bg-fleet-raised"
              >
                <option value="all">Todos os Veículos</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={String(v.id)}>{v.plate} · {v.model}</option>
                ))}
              </select>

              {/* Filtro Motorista */}
              <select
                aria-label="Filtrar por motorista"
                value={filterDriver}
                onChange={(e) => setFilterDriver(e.target.value)}
                className="h-8.5 rounded-xl border border-slate-200 bg-white px-3 text-xs outline-none focus:border-[#84ad45] dark:border-fleet-border dark:bg-fleet-raised"
              >
                <option value="all">Todos os Motoristas</option>
                {filterDriverOptions.map((d) => (
                  <option key={d.id} value={String(d.id)}>{d.fullName}</option>
                ))}
              </select>
            </div>
          </div>

          {loading ? (
            <div className="py-14 text-center text-xs text-slate-500 dark:text-slate-400">
              <Icon name="refresh" className="mx-auto mb-2 size-5 animate-spin text-[#557c26] dark:text-[#c4f36b]" />
              Carregando despacho de frota...
            </div>
          ) : filteredTrips.length === 0 ? (
            <div className="py-14 text-center text-xs text-slate-500 dark:text-slate-400">
              <Icon name="trip" className="mx-auto mb-2 size-8 text-slate-400" />
              Nenhum despacho de saída ou retorno encontrado com os filtros selecionados.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 text-[11px] font-semibold text-slate-500 dark:bg-fleet-surface dark:text-slate-400 border-b border-slate-200/70 dark:border-fleet-border">
                  <tr>
                    <th className="px-5 py-3.5">Status</th>
                    <th className="px-5 py-3.5">Veículo</th>
                    <th className="px-5 py-3.5">Condutor</th>
                    <th className="px-5 py-3.5">Destino & Motivo</th>
                    <th className="px-5 py-3.5">Saída</th>
                    <th className="px-5 py-3.5">Retorno</th>
                    <th className="px-5 py-3.5">Distância</th>
                    <th className="px-5 py-3.5 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-fleet-border">
                  {filteredTrips.map((trip) => {
                    const isInProgress = trip.status === "in_progress";
                    return (
                      <tr key={trip.id} className="hover:bg-slate-50/60 dark:hover:bg-fleet-raised/60 transition">
                        <td className="px-5 py-3.5">
                          {isInProgress ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-100 px-2.5 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                              <span className="size-1.5 rounded-full bg-blue-600 animate-pulse" />
                              Em rota
                            </span>
                          ) : trip.status === "cancelled" ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-bold text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                              Cancelada
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                              Concluído
                            </span>
                          )}
                        </td>

                        <td className="px-5 py-3.5">
                          <span className="font-mono font-bold text-xs text-slate-900 dark:text-white block">
                            {trip.vehiclePlate}
                          </span>
                          <span className="text-[11px] text-slate-400 block truncate max-w-xs">
                            {trip.vehicleModel}
                          </span>
                        </td>

                        <td className="px-5 py-3.5 font-medium text-slate-800 dark:text-slate-100">
                          {trip.driverName}
                        </td>

                        <td className="px-5 py-3.5">
                          <span className="font-semibold text-slate-800 dark:text-slate-100 block">{trip.destination}</span>
                          <span className="text-[11px] text-slate-400 block truncate max-w-xs">{trip.reason}</span>
                        </td>

                        <td className="px-5 py-3.5 tabular-nums">
                          <span className="block font-medium text-slate-700 dark:text-slate-200">
                            {new Date(trip.departureAt).toLocaleDateString("pt-BR")} {new Date(trip.departureAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            Km {trip.departureKm.toLocaleString("pt-BR")}
                          </span>
                        </td>

                        <td className="px-5 py-3.5 tabular-nums">
                          {trip.returnAt ? (
                            <>
                              <span className="block font-medium text-slate-700 dark:text-slate-200">
                                {new Date(trip.returnAt).toLocaleDateString("pt-BR")} {new Date(trip.returnAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                              </span>
                              <span className="text-[11px] text-slate-400">
                                Km {trip.returnKm?.toLocaleString("pt-BR")}
                              </span>
                            </>
                          ) : (
                            <span className="text-blue-500 font-medium">Em trânsito</span>
                          )}
                        </td>

                        <td className="px-5 py-3.5 font-bold text-[#557c26] dark:text-[#c4f36b] tabular-nums">
                          {trip.distanceKm !== null ? `+${trip.distanceKm.toLocaleString("pt-BR")} km` : "—"}
                          {trip.fuelConsumedMl !== null && trip.fuelConsumedMl !== undefined && trip.fuelConsumedMl > 0 && (
                            <span className="block text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                              -{(trip.fuelConsumedMl / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L
                            </span>
                          )}
                        </td>

                        <td className="px-5 py-3.5 text-right">
                          {isInProgress && !user?.readOnly ? (
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => openReturnModal(trip)}
                                className="h-8 rounded-xl bg-[#557c26] px-3 text-xs font-bold text-white shadow-xs hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d]"
                              >
                                Retornar
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={saving}
                                onClick={() => void handleCancelTrip(trip)}
                                className="h-8 rounded-xl border-rose-200 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                              >
                                Cancelar
                              </Button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {trip.status === "cancelled" ? "Cancelada" : "Finalizado"}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* MODAL 1: REGISTRAR SAÍDA */}
        {isDepartureModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in duration-150"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !saving) setIsDepartureModalOpen(false);
            }}
          >
            <div className="w-full max-w-lg rounded-2xl border border-[#dce3da] bg-white p-6 shadow-2xl dark:border-fleet-border dark:bg-fleet-raised animate-in zoom-in-95 duration-150">
              <div className="flex items-center justify-between border-b border-[#edf0eb] pb-3.5 dark:border-fleet-border">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-[#eaf4db] text-[#44661f] dark:bg-fleet-highlight dark:text-[#c4f36b]">
                    <Icon name="trip" className="size-5" />
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-[#17221c] dark:text-[#eff4ef]">
                      Registrar Saída de Veículo
                    </h3>
                    <p className="text-xs text-[#748078] dark:text-[#a7b2a9]">
                      Despacho operacional de veículo para rota
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDepartureModalOpen(false)}
                  className="rounded-lg p-1 text-[#748078] hover:bg-gray-100 dark:hover:bg-fleet-highlight"
                >
                  <Icon name="close" className="size-5" />
                </button>
              </div>

              {error && (
                <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                  {error}
                </p>
              )}

              <form onSubmit={submitDeparture} className="mt-4 space-y-3.5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold">
                    Veículo Disponível *
                    <select
                      required
                      value={depVehicleId}
                      onChange={(e) => setDepVehicleId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#dce3da] bg-white px-3 py-2 text-xs font-medium dark:border-fleet-border dark:bg-fleet-base"
                    >
                      {availableVehiclesForDeparture.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.plate} · {v.make} {v.model}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-xs font-semibold">
                    Condutor / Motorista *
                    <select
                      required
                      value={depDriverId}
                      onChange={(e) => setDepDriverId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#dce3da] bg-white px-3 py-2 text-xs font-medium dark:border-fleet-border dark:bg-fleet-base"
                    >
                      {drivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.fullName} (CNH {d.licenseCategory})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold">
                    Data e Horário de Saída *
                    <Input
                      required
                      type="datetime-local"
                      value={depDateTime}
                      onChange={(e) => setDepDateTime(e.target.value)}
                      className="mt-1 h-9 text-xs"
                    />
                  </label>

                  <label className="block text-xs font-semibold">
                    Quilometragem de Saída (Km) *
                    <Input
                      required
                      type="number"
                      min={0}
                      placeholder="Km atual do painel"
                      value={depKm}
                      onChange={(e) => setDepKm(e.target.value)}
                      className="mt-1 h-9 text-xs"
                    />
                  </label>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold">
                    Destino da Viagem *
                    <Input
                      required
                      placeholder="Ex.: Campinas - CD Central"
                      maxLength={150}
                      value={depDestination}
                      onChange={(e) => setDepDestination(e.target.value)}
                      className="mt-1 h-9 text-xs"
                    />
                  </label>

                  <label className="block text-xs font-semibold">
                    Motivo da Saída *
                    <Input
                      required
                      placeholder="Ex.: Entrega de Carga / Serviço"
                      maxLength={150}
                      value={depReason}
                      onChange={(e) => setDepReason(e.target.value)}
                      className="mt-1 h-9 text-xs"
                    />
                  </label>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold">
                    Checklist Pré-Saída
                    <select
                      value={depChecklist}
                      onChange={(e) => setDepChecklist(e.target.value as typeof depChecklist)}
                      className="mt-1 w-full rounded-lg border border-[#dce3da] bg-white px-3 py-2 text-xs font-medium dark:border-fleet-border dark:bg-fleet-base"
                    >
                      <option value="ok">Conforme / Aprovado</option>
                      <option value="with_issues">Com Pequenas Observações</option>
                    </select>
                  </label>

                  <label className="block text-xs font-semibold">
                    Observações de Saída
                    <Input
                      placeholder="Ex.: Pneus calibrados, tanque 1/2"
                      maxLength={200}
                      value={depNotes}
                      onChange={(e) => setDepNotes(e.target.value)}
                      className="mt-1 h-9 text-xs"
                    />
                  </label>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-[#edf0eb] dark:border-fleet-border">
                  <Button type="button" variant="outline" size="sm" onClick={() => setIsDepartureModalOpen(false)}>
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={saving}
                    className="bg-[#557c26] text-white hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c]"
                  >
                    {saving ? "Salvando..." : "Confirmar Saída"}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL 2: REGISTRAR RETORNO */}
        {returningTrip && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in duration-150"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !saving) setReturningTrip(null);
            }}
          >
            <div className="w-full max-w-md rounded-2xl border border-[#dce3da] bg-white p-6 shadow-2xl dark:border-fleet-border dark:bg-fleet-raised animate-in zoom-in-95 duration-150">
              <div className="flex items-center justify-between border-b border-[#edf0eb] pb-3.5 dark:border-fleet-border">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800 dark:bg-fleet-highlight dark:text-[#c4f36b]">
                    <Icon name="checkCircle" className="size-5" />
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-[#17221c] dark:text-[#eff4ef]">
                      Registrar Retorno de Viagem
                    </h3>
                    <p className="text-xs text-[#748078] dark:text-[#a7b2a9]">
                      {returningTrip.vehiclePlate} · Condutor: {returningTrip.driverName}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReturningTrip(null)}
                  className="rounded-lg p-1 text-[#748078] hover:bg-gray-100 dark:hover:bg-fleet-highlight"
                >
                  <Icon name="close" className="size-5" />
                </button>
              </div>

              <form onSubmit={submitReturn} className="mt-4 space-y-3.5">
                {error && (
                  <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                    {error}
                  </p>
                )}
                <div className="rounded-lg border border-[#e2e7df] bg-[#fafbf9] p-3 text-xs dark:border-fleet-border dark:bg-fleet-surface">
                  <div className="flex justify-between">
                    <span className="text-[#748078]">Destino percorrido:</span>
                    <span className="font-semibold">{returningTrip.destination}</span>
                  </div>
                  <div className="flex justify-between mt-1">
                    <span className="text-[#748078]">Km de Saída registrado:</span>
                    <span className="font-bold">{returningTrip.departureKm.toLocaleString("pt-BR")} km</span>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold">
                    Data e Hora do Retorno *
                    <Input
                      required
                      type="datetime-local"
                      value={retDateTime}
                      onChange={(e) => setRetDateTime(e.target.value)}
                      className="mt-1 h-9 text-xs"
                    />
                  </label>

                  <label className="block text-xs font-semibold">
                    Quilometragem no Retorno *
                    <Input
                      required
                      type="number"
                      min={returningTrip.departureKm}
                      placeholder={`Mínimo: ${returningTrip.departureKm}`}
                      value={retKm}
                      onChange={(e) => setRetKm(e.target.value)}
                      className="mt-1 h-9 text-xs font-bold text-[#557c26] dark:text-[#c4f36b]"
                    />
                  </label>
                </div>

                {Number(retKm) >= returningTrip.departureKm && (() => {
                  const vehicleObj = vehicles.find((v) => v.id === returningTrip.vehicleId);
                  const dist = Number(retKm) - returningTrip.departureKm;
                  const kmpl = vehicleObj?.averageConsumptionKmpl && vehicleObj.averageConsumptionKmpl > 0
                    ? vehicleObj.averageConsumptionKmpl
                    : 10;
                  const estConsumedL = dist > 0 ? dist / kmpl : 0;
                  const currentBalanceL = (vehicleObj?.fuelBalanceMl ?? 0) / 1000;
                  const remainingL = Math.max(0, currentBalanceL - estConsumedL);
                  return (
                    <div className="space-y-1 rounded-lg bg-emerald-50 p-2.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400">
                      <p>Distância percorrida: +{dist.toLocaleString("pt-BR")} km</p>
                      <p className="text-[11px] font-medium text-emerald-800/90 dark:text-emerald-300/90">
                        Consumo automático ({kmpl.toFixed(1)} km/L): -{estConsumedL.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L · Saldo após retorno: {remainingL.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L
                      </p>
                    </div>
                  );
                })()}

                <label className="block text-xs font-semibold">
                  Problemas ou Avarias Identificadas (se houver)
                  <Input
                    placeholder="Ex.: Ruído no freio, luz de injeção acesa"
                    maxLength={200}
                    value={retIssues}
                    onChange={(e) => setRetIssues(e.target.value)}
                    className="mt-1 h-9 text-xs"
                  />
                </label>

                <label className="block text-xs font-semibold">
                  Observações Gerais do Retorno
                  <Input
                    placeholder="Ex.: Veículo abastecido, pronto para próxima rota"
                    maxLength={200}
                    value={retNotes}
                    onChange={(e) => setRetNotes(e.target.value)}
                    className="mt-1 h-9 text-xs"
                  />
                </label>

                <div className="flex justify-end gap-2 pt-3 border-t border-[#edf0eb] dark:border-fleet-border">
                  <Button type="button" variant="outline" size="sm" onClick={() => setReturningTrip(null)}>
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={saving}
                    className="bg-[#557c26] text-white hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c]"
                  >
                    {saving ? "Salvando..." : "Confirmar e Liberar Veículo"}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}
      </section>
    </FleetAppShell>
  );
}
