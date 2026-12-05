import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Icon } from "../../components/Icon";
import type { Driver } from "../drivers/types";
import type { Vehicle } from "../vehicles/types";
import { RecordPagination, useRecordPagination } from "./RecordPagination";
import {
  createFuelRecord,
  getFuelSummary,
  listFuelRecords,
  type FleetFuelSummary,
  type FuelRecord,
} from "./api";
import {
  getFuelDeviation,
  summarizeFuelByVehicle,
} from "./analytics";

type Props = {
  vehicles: Vehicle[];
  drivers: Pick<Driver, "id" | "fullName" | "status">[];
  readOnly: boolean;
  refreshKey: number;
  onChanged: () => void;
};

const DONUT_COLORS = [
  "#84cc16",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#f43f5e",
];

function localDateValue() {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

function formatLiters(valueMl: number) {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(valueMl / 1000);
}

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function formatPricePerLiter(amountCents: number, litersMl: number) {
  if (litersMl <= 0) return "—";
  const value = (amountCents / 100) / (litersMl / 1000);
  return `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/L`;
}

function parseRouteMeta(rawRoute: string): { fuelTag: string | null; note: string } {
  const parts = rawRoute.split("·").map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const first = parts[0] ?? "";
    const rest = parts.slice(1).join(" · ");
    const knownFuel = /diesel|gasolina|etanol|gnv|el[eé]trico|recarga/i.test(first);
    if (knownFuel) {
      return {
        fuelTag: first,
        note: rest === "Sem observações" ? "" : rest,
      };
    }
  }
  return { fuelTag: null, note: rawRoute.trim() };
}

export function FuelRecordsPanel({ vehicles, drivers, readOnly, refreshKey, onChanged }: Props) {
  const [records, setRecords] = useState<FuelRecord[]>([]);
  const [fuelSummary, setFuelSummary] = useState<FleetFuelSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  // Modal & View Mode
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");

  // Filtros
  const [filterVehicleId, setFilterVehicleId] = useState("all");
  const [filterDriver, setFilterDriver] = useState("all");
  const [filterStation, setFilterStation] = useState("");

  // Form states
  const [vehicleId, setVehicleId] = useState(String(vehicles[0]?.id ?? ""));
  const [driverId, setDriverId] = useState(String(drivers.find((driver) => driver.status === "active")?.id ?? ""));
  const [fuelType, setFuelType] = useState("Diesel S10");
  const [liters, setLiters] = useState("");
  const [pricePerLiter, setPricePerLiter] = useState("");
  const [amount, setAmount] = useState("");
  const [occurredAt, setOccurredAt] = useState(localDateValue);
  const [odometerKm, setOdometerKm] = useState("");
  const [station, setStation] = useState("");
  const [route, setRoute] = useState("");

  const activeDrivers = useMemo(
    () => drivers.filter((d) => d.status === "active"),
    [drivers],
  );

  useEffect(() => {
    if (!vehicleId && vehicles.length > 0) {
      setVehicleId(String(vehicles[0]?.id));
    }
  }, [vehicles, vehicleId]);

  useEffect(() => {
    if (!driverId && activeDrivers.length > 0) {
      setDriverId(String(activeDrivers[0]?.id ?? ""));
    }
  }, [activeDrivers, driverId]);

  useEffect(() => {
    if (!isModalOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) setIsModalOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isModalOpen, saving]);

  function handleLitersChange(value: string) {
    setLiters(value);
    const l = parseFloat(value);
    const p = parseFloat(pricePerLiter);
    if (!isNaN(l) && !isNaN(p) && l > 0 && p > 0) {
      setAmount((l * p).toFixed(2));
    }
  }

  function handlePriceChange(value: string) {
    setPricePerLiter(value);
    const l = parseFloat(liters);
    const p = parseFloat(value);
    if (!isNaN(l) && !isNaN(p) && l > 0 && p > 0) {
      setAmount((l * p).toFixed(2));
    }
  }

  function handleAmountChange(value: string) {
    setAmount(value);
    const a = parseFloat(value);
    const l = parseFloat(liters);
    if (!isNaN(a) && !isNaN(l) && l > 0 && a > 0) {
      setPricePerLiter((a / l).toFixed(3));
    }
  }

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [result, summary] = await Promise.all([
          listFuelRecords(),
          getFuelSummary().catch(() => null),
        ]);
        if (active) {
          setRecords(result);
          setFuelSummary(summary);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Não foi possível carregar os abastecimentos.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [refreshKey, refresh]);

  // Filtragem
  const visibleRecords = useMemo(() => {
    return records.filter((record) => {
      if (filterVehicleId !== "all" && record.vehicleId !== Number(filterVehicleId)) {
        return false;
      }
      if (filterDriver !== "all" && record.driverName !== filterDriver) {
        return false;
      }
      if (filterStation.trim().length > 0) {
        const q = filterStation.toLowerCase();
        const matchesStation = record.station?.toLowerCase().includes(q);
        const matchesRoute = record.route.toLowerCase().includes(q);
        const matchesPlate = record.vehiclePlate.toLowerCase().includes(q);
        if (!matchesStation && !matchesRoute && !matchesPlate) return false;
      }
      return true;
    });
  }, [records, filterVehicleId, filterDriver, filterStation]);

  const allVehicleSummaries = useMemo(() => summarizeFuelByVehicle(records), [records]);
  const pagination = useRecordPagination(visibleRecords);

  // Métricas Globais (usando resumo real integrado Abastecimentos + Rotas)
  const totalFleetLiters = useMemo(() => {
    if (fuelSummary) return fuelSummary.totalFueledLiters;
    return records.reduce((sum, r) => sum + r.litersMilliliters / 1000, 0);
  }, [fuelSummary, records]);

  const totalFleetConsumedLiters = fuelSummary?.totalConsumedLiters ?? 0;
  const totalFleetBalanceLiters = fuelSummary?.totalFuelBalanceLiters ?? 0;

  const totalFleetCost = useMemo(() => {
    if (fuelSummary) return fuelSummary.totalSpentCents / 100;
    return records.reduce((sum, r) => sum + r.amountCents / 100, 0);
  }, [fuelSummary, records]);

  const averagePricePerLiter = useMemo(() => {
    if (fuelSummary?.averagePricePerLiterCents !== undefined && fuelSummary.averagePricePerLiterCents !== null) {
      return fuelSummary.averagePricePerLiterCents / 100;
    }
    if (totalFleetLiters <= 0) return null;
    return totalFleetCost / totalFleetLiters;
  }, [fuelSummary, totalFleetCost, totalFleetLiters]);

  const fleetAverageKmplNum = useMemo(() => {
    if (fuelSummary) return fuelSummary.fleetAverageKmpl;
    let totalDistance = 0;
    let totalLiters = 0;
    for (const r of records) {
      if (r.consumptionKmpl !== null && r.consumptionKmpl >= 0.5 && r.consumptionKmpl <= 50) {
        const l = r.litersMilliliters / 1000;
        totalDistance += r.consumptionKmpl * l;
        totalLiters += l;
      }
    }
    return totalLiters > 0 ? totalDistance / totalLiters : null;
  }, [fuelSummary, records]);

  // Lista combinada por veículo para os gráficos (prioriza eficiência real de rotas + abastecimentos válidos)
  const vehicleChartRows = useMemo(() => {
    const devByVehicle = new Map(allVehicleSummaries.map((s) => [s.vehicleId, s]));
    if (fuelSummary && fuelSummary.vehicles.length > 0) {
      return fuelSummary.vehicles
        .filter((v) => v.fuelRecordsCount > 0 || v.completedTripsCount > 0 || v.fuelBalanceMl > 0)
        .map((v) => {
          const local = devByVehicle.get(v.vehicleId);
          return {
            vehicleId: v.vehicleId,
            vehiclePlate: v.vehiclePlate,
            vehicleModel: v.vehicleModel,
            currentOdometerKm: v.currentOdometerKm,
            fuelBalanceLiters: v.fuelBalanceLiters,
            averageConsumptionKmpl: v.averageConsumptionKmpl,
            totalLiters: v.totalFueledLiters,
            totalConsumedLiters: v.totalConsumedLiters,
            totalTripDistanceKm: v.totalTripDistanceKm,
            totalCostCents: v.totalSpentCents,
            averageKmpl: v.realEfficiencyKmpl ?? local?.averageKmpl ?? null,
            lastKmpl: local?.lastKmpl ?? null,
            costPerKmCents: v.costPerKmCents ?? local?.costPerKmCents ?? null,
            deviationCount: local?.deviationCount ?? 0,
          };
        });
    }
    return allVehicleSummaries.map((s) => ({
      ...s,
      vehicleModel: "",
      currentOdometerKm: 0,
      fuelBalanceLiters: 0,
      averageConsumptionKmpl: 10,
      totalConsumedLiters: 0,
      totalTripDistanceKm: 0,
    }));
  }, [fuelSummary, allVehicleSummaries]);

  const totalDeviations = useMemo(
    () => allVehicleSummaries.reduce((sum, item) => sum + item.deviationCount, 0),
    [allVehicleSummaries],
  );

  // Gráficos: escala de km/L e fatias do Donut de gasto
  const maxKmplScale = useMemo(() => {
    const values = vehicleChartRows.map((s) => s.averageKmpl ?? s.lastKmpl ?? 0);
    const peak = Math.max(...values, fleetAverageKmplNum ?? 0, 10);
    return peak * 1.15;
  }, [vehicleChartRows, fleetAverageKmplNum]);

  const maxCardLiters = useMemo(() => {
    return Math.max(...visibleRecords.map((r) => r.litersMilliliters / 1000), 1);
  }, [visibleRecords]);

  const donutSlices = useMemo(() => {
    const sorted = [...vehicleChartRows]
      .filter((s) => s.totalCostCents > 0)
      .sort((a, b) => b.totalCostCents - a.totalCostCents);
    const totalCents = sorted.reduce((acc, s) => acc + s.totalCostCents, 0);
    if (totalCents === 0) return [];

    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    let accumulatedPercent = 0;

    return sorted.map((item, idx) => {
      const percent = item.totalCostCents / totalCents;
      const strokeLength = percent * circumference;
      const offset = -accumulatedPercent * circumference;
      accumulatedPercent += percent;

      return {
        ...item,
        percent: Math.round(percent * 100),
        strokeDasharray: `${Math.max(strokeLength - 2, 1)} ${circumference}`,
        strokeDashoffset: offset,
        color: DONUT_COLORS[idx % DONUT_COLORS.length] ?? "#84cc16",
      };
    });
  }, [vehicleChartRows]);

  const selectedFormVehicleSummary = useMemo(
    () => fuelSummary?.vehicles.find((v) => String(v.vehicleId) === vehicleId) ?? null,
    [fuelSummary, vehicleId],
  );

  const distinctDrivers = useMemo(() => {
    const set = new Set<string>();
    records.forEach((r) => {
      if (r.driverName) set.add(r.driverName);
    });
    return Array.from(set).sort();
  }, [records]);

  const hasActiveFilter =
    filterVehicleId !== "all" || filterDriver !== "all" || filterStation.trim().length > 0;

  function toggleVehicleFilter(targetVehicleId: number) {
    const next = String(targetVehicleId);
    setFilterVehicleId((curr) => (curr === next ? "all" : next));
    pagination.setPage(1);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const litersValue = Number(liters);
    const amountValue = Number(amount);
    const odometerValue = Number(odometerKm);
    if (
      !Number.isFinite(litersValue) || litersValue <= 0 ||
      !Number.isFinite(amountValue) || amountValue <= 0 ||
      !Number.isSafeInteger(odometerValue) || odometerValue < 0
    ) {
      setModalError("Informe litros, valor e quilometragem válidos.");
      return;
    }

    setSaving(true);
    setModalError(null);
    setNotice(null);
    try {
      const fullRoute = fuelType ? `${fuelType} · ${route.trim() || "Sem observações"}` : route.trim();
      await createFuelRecord({
        vehicleId: Number(vehicleId),
        driverId: Number(driverId),
        litersMilliliters: Math.round(litersValue * 1000),
        amountCents: Math.round(amountValue * 100),
        occurredAt,
        odometerKm: odometerValue,
        station: station.trim() || null,
        route: fullRoute,
      });
      setLiters("");
      setPricePerLiter("");
      setAmount("");
      setOdometerKm("");
      setStation("");
      setRoute("");
      setIsModalOpen(false);
      setNotice("Abastecimento registrado!");
      setRefresh((current) => current + 1);
      onChanged();
    } catch (cause) {
      setModalError(cause instanceof Error ? cause.message : "Não foi possível registrar o abastecimento.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* 4 KPIs Executivos Limpos */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="flex items-center gap-3.5 rounded-2xl border border-[#e2e7df] bg-white p-4 shadow-2xs dark:border-fleet-border dark:bg-fleet-raised">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#eaf4db] text-[#557c26] dark:bg-[#c4f36b]/15 dark:text-[#c4f36b]">
            <Icon name="fuel" className="size-5" />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#748078] dark:text-[#a7b2a9]">
              Média Frota
            </span>
            <p className="truncate text-2xl font-black tracking-tight text-[#17221c] dark:text-[#eff4ef] tabular-nums">
              {fleetAverageKmplNum !== null ? `${fleetAverageKmplNum.toFixed(1)} km/L` : "—"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-2xl border border-[#e2e7df] bg-white p-4 shadow-2xs dark:border-fleet-border dark:bg-fleet-raised">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400">
            <Icon name="gauge" className="size-5" />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#748078] dark:text-[#a7b2a9]">
              Volume Abastecido
            </span>
            <p className="truncate text-2xl font-black tracking-tight text-[#17221c] dark:text-[#eff4ef] tabular-nums">
              {totalFleetLiters.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L
            </p>
            <span className="block truncate text-[10px] font-semibold text-[#68786c] dark:text-[#a7b2a9] tabular-nums">
              Saldo: {totalFleetBalanceLiters.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L · Rotas: -{totalFleetConsumedLiters.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-2xl border border-[#e2e7df] bg-white p-4 shadow-2xs dark:border-fleet-border dark:bg-fleet-raised">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
            <Icon name="chart" className="size-5" />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#748078] dark:text-[#a7b2a9]">
              Gasto Total
            </span>
            <p className="truncate text-2xl font-black tracking-tight text-[#17221c] dark:text-[#eff4ef] tabular-nums">
              {currency.format(totalFleetCost)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-2xl border border-[#e2e7df] bg-white p-4 shadow-2xs dark:border-fleet-border dark:bg-fleet-raised">
          <div
            className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${
              totalDeviations > 0
                ? "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400"
                : "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400"
            }`}
          >
            <Icon name={totalDeviations > 0 ? "alertTriangle" : "checkCircle"} className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#748078] dark:text-[#a7b2a9]">
                Preço Médio
              </span>
              {totalDeviations > 0 && (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                  {totalDeviations} desvio{totalDeviations > 1 ? "s" : ""}
                </span>
              )}
            </div>
            <p className="truncate text-2xl font-black tracking-tight text-[#17221c] dark:text-[#eff4ef] tabular-nums">
              {averagePricePerLiter !== null
                ? `R$ ${averagePricePerLiter.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/L`
                : "—"}
            </p>
          </div>
        </div>
      </div>

      {/* Feedback rápido */}
      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </p>
      )}

      {/* Saldo de Tanque & Consumo Automático em Rotas por Veículo */}
      {!loading && vehicleChartRows.length > 0 && (
        <div className="rounded-2xl border border-[#e2e7df] bg-white p-4 shadow-2xs dark:border-fleet-border dark:bg-fleet-raised">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-lg bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400">
                <Icon name="fuel" className="size-4" />
              </span>
              <h3 className="text-sm font-bold text-[#17221c] dark:text-[#eff4ef]">
                Saldo de Combustível & Consumo em Rotas
              </h3>
            </div>
            <span className="rounded-full bg-[#f0f3ee] px-2.5 py-0.5 text-[11px] font-bold text-[#44661f] dark:bg-fleet-surface dark:text-[#c4f36b] tabular-nums">
              Disponível na frota: {totalFleetBalanceLiters.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {vehicleChartRows.map((v) => {
              const capacityRef = Math.max(v.totalLiters, v.fuelBalanceLiters, 1);
              const remainingPct = Math.min(100, Math.max(0, Math.round((v.fuelBalanceLiters / capacityRef) * 100)));
              const isLow = v.fuelBalanceLiters > 0 && remainingPct <= 25;
              const isSelected = filterVehicleId === String(v.vehicleId);

              return (
                <button
                  key={v.vehicleId}
                  type="button"
                  onClick={() => toggleVehicleFilter(v.vehicleId)}
                  className={`rounded-xl border p-3.5 text-left transition ${
                    isSelected
                      ? "border-[#557c26] bg-[#f4faeb] dark:border-[#c4f36b] dark:bg-[#c4f36b]/10"
                      : "border-[#e6ebe4] bg-[#fafbf9] hover:border-[#cfd8cc] dark:border-fleet-border dark:bg-fleet-surface dark:hover:border-[#c4f36b]/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="rounded-md bg-white px-2 py-0.5 font-mono text-xs font-black text-[#17221c] ring-1 ring-[#dce3da] dark:bg-fleet-raised dark:text-[#eff4ef] dark:ring-fleet-border">
                        {v.vehiclePlate}
                      </span>
                      <span className="rounded-md bg-[#eaf4db] px-1.5 py-0.5 text-[10px] font-bold text-[#44661f] dark:bg-[#c4f36b]/15 dark:text-[#c4f36b] tabular-nums">
                        {v.averageConsumptionKmpl.toFixed(1)} km/L
                      </span>
                    </div>
                    <span
                      className={`text-sm font-black tabular-nums ${
                        isLow
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-[#44661f] dark:text-[#c4f36b]"
                      }`}
                    >
                      {v.fuelBalanceLiters.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L
                    </span>
                  </div>

                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#e4e9e2] dark:bg-fleet-base">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isLow
                          ? "bg-rose-500"
                          : "bg-gradient-to-r from-[#557c26] to-[#8fd13c] dark:from-[#8ec23e] dark:to-[#c4f36b]"
                      }`}
                      style={{ width: `${Math.max(v.fuelBalanceLiters > 0 ? 6 : 0, remainingPct)}%` }}
                    />
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[10px] font-semibold text-[#68786c] dark:text-[#a7b2a9] tabular-nums">
                    <span>Abast.: {v.totalLiters.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L</span>
                    <span>Rotas: -{v.totalConsumedLiters.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L ({v.totalTripDistanceKm.toLocaleString("pt-BR")} km)</span>
                    <span>{v.currentOdometerKm.toLocaleString("pt-BR")} km</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 2 Gráficos Visuais Lado a Lado */}
      {!loading && vehicleChartRows.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Esquerda: Ranking Visual de Eficiência (km/L) */}
          <div className="rounded-2xl border border-[#e2e7df] bg-white p-5 shadow-2xs dark:border-fleet-border dark:bg-fleet-raised lg:col-span-7">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-lg bg-[#eaf4db] text-[#557c26] dark:bg-[#c4f36b]/15 dark:text-[#c4f36b]">
                  <Icon name="gauge" className="size-4" />
                </span>
                <h3 className="text-sm font-bold text-[#17221c] dark:text-[#eff4ef]">
                  Eficiência por Veículo
                </h3>
              </div>

              {fleetAverageKmplNum !== null && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#dce3da] bg-[#f8faf7] px-2.5 py-1 text-[11px] font-bold text-[#44661f] dark:border-fleet-border dark:bg-fleet-surface dark:text-[#c4f36b]">
                  <span className="size-1.5 rounded-full bg-[#557c26] dark:bg-[#c4f36b]" />
                  Média: {fleetAverageKmplNum.toFixed(1)} km/L
                </span>
              )}
            </div>

            <div className="space-y-3">
              {vehicleChartRows.map((item) => {
                const kmpl = item.averageKmpl ?? item.lastKmpl ?? 0;
                const widthPct = Math.min(100, Math.max(6, (kmpl / maxKmplScale) * 100));
                const avgLinePct = fleetAverageKmplNum
                  ? Math.min(96, (fleetAverageKmplNum / maxKmplScale) * 100)
                  : null;
                const isSelected = filterVehicleId === String(item.vehicleId);
                const isBelowAvg = fleetAverageKmplNum !== null && kmpl > 0 && kmpl < fleetAverageKmplNum * 0.9;

                return (
                  <button
                    key={item.vehicleId}
                    type="button"
                    onClick={() => toggleVehicleFilter(item.vehicleId)}
                    className={`group w-full rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? "border-[#557c26] bg-[#f4faeb] dark:border-[#c4f36b] dark:bg-[#c4f36b]/10"
                        : "border-transparent bg-[#f8faf7] hover:border-[#d8dfd5] dark:bg-fleet-surface dark:hover:border-fleet-border"
                    }`}
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-white px-2 py-0.5 font-mono text-xs font-extrabold tracking-wider text-[#17221c] shadow-2xs ring-1 ring-[#e2e7df] dark:bg-fleet-raised dark:text-[#eff4ef] dark:ring-fleet-border">
                          {item.vehiclePlate}
                        </span>
                        {item.costPerKmCents !== null && (
                          <span className="text-[11px] font-semibold text-[#748078] dark:text-[#a7b2a9] tabular-nums">
                            {currency.format(item.costPerKmCents / 100)}/km
                          </span>
                        )}
                        {item.deviationCount > 0 && (
                          <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                            {item.deviationCount} alerta{item.deviationCount > 1 ? "s" : ""}
                          </span>
                        )}
                      </div>

                      <span
                        className={`text-sm font-black tabular-nums ${
                          kmpl === 0
                            ? "text-[#8b968d]"
                            : isBelowAvg
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-[#44661f] dark:text-[#c4f36b]"
                        }`}
                      >
                        {kmpl > 0 ? `${kmpl.toFixed(1)} km/L` : "Inicial"}
                      </span>
                    </div>

                    {/* Barra visual com marca da média */}
                    <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[#e6ebe4] dark:bg-fleet-base">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          kmpl === 0
                            ? "bg-slate-400/50"
                            : isBelowAvg
                              ? "bg-gradient-to-r from-amber-500 to-amber-400"
                              : "bg-gradient-to-r from-[#557c26] to-[#8fd13c] dark:from-[#8ec23e] dark:to-[#c4f36b]"
                        }`}
                        style={{ width: `${kmpl > 0 ? widthPct : 8}%` }}
                      />
                      {avgLinePct !== null && (
                        <span
                          className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#17221c]/40 dark:bg-white/60"
                          style={{ left: `${avgLinePct}%` }}
                          title="Média da frota"
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Direita: Donut Chart de Gasto por Veículo */}
          <div className="rounded-2xl border border-[#e2e7df] bg-white p-5 shadow-2xs dark:border-fleet-border dark:bg-fleet-raised lg:col-span-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                  <Icon name="chart" className="size-4" />
                </span>
                <h3 className="text-sm font-bold text-[#17221c] dark:text-[#eff4ef]">
                  Distribuição de Gastos
                </h3>
              </div>
              <span className="text-[11px] font-semibold text-[#748078] dark:text-[#a7b2a9]">
                {records.length} registro{records.length !== 1 ? "s" : ""}
              </span>
            </div>

            <div className="flex flex-col items-center gap-5 sm:flex-row">
              {/* SVG Donut */}
              <div className="relative flex size-36 shrink-0 items-center justify-center">
                <svg viewBox="0 0 140 140" className="size-full -rotate-90">
                  <circle
                    cx="70"
                    cy="70"
                    r="56"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="16"
                    className="text-[#edf0eb] dark:text-fleet-surface"
                  />
                  {donutSlices.map((slice) => (
                    <circle
                      key={slice.vehicleId}
                      cx="70"
                      cy="70"
                      r="56"
                      fill="none"
                      stroke={slice.color}
                      strokeWidth="16"
                      strokeLinecap="butt"
                      strokeDasharray={slice.strokeDasharray}
                      strokeDashoffset={slice.strokeDashoffset}
                      className="cursor-pointer transition-opacity hover:opacity-80"
                      onClick={() => toggleVehicleFilter(slice.vehicleId)}
                    />
                  ))}
                </svg>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#748078] dark:text-[#a7b2a9]">
                    Total
                  </span>
                  <span className="text-sm font-black text-[#17221c] dark:text-[#eff4ef] tabular-nums">
                    {currency.format(totalFleetCost)}
                  </span>
                </div>
              </div>

              {/* Legenda Compacta Clicável */}
              <div className="w-full min-w-0 flex-1 space-y-2">
                {donutSlices.slice(0, 5).map((slice) => {
                  const isSelected = filterVehicleId === String(slice.vehicleId);
                  return (
                    <button
                      key={slice.vehicleId}
                      type="button"
                      onClick={() => toggleVehicleFilter(slice.vehicleId)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                        isSelected
                          ? "bg-[#f4faeb] ring-1 ring-[#557c26] dark:bg-[#c4f36b]/10 dark:ring-[#c4f36b]"
                          : "hover:bg-[#f8faf7] dark:hover:bg-fleet-surface"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: slice.color }}
                        />
                        <span className="truncate font-mono font-bold text-[#17221c] dark:text-[#eff4ef]">
                          {slice.vehiclePlate}
                        </span>
                        <span className="text-[10px] font-semibold text-[#748078] dark:text-[#a7b2a9]">
                          {slice.percent}%
                        </span>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <span className="font-bold text-[#17221c] dark:text-[#eff4ef]">
                          {currency.format(slice.totalCostCents / 100)}
                        </span>
                        <span className="ml-1.5 text-[10px] text-[#748078] dark:text-[#a7b2a9]">
                          {slice.totalLiters.toFixed(0)}L
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Barra de Controle Visual: Filtros + Alternador Cartões/Tabela + CTA */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#e2e7df] bg-white p-3.5 shadow-2xs dark:border-fleet-border dark:bg-fleet-raised lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {/* Switcher Visual: Cartões (Padrão) vs Tabela */}
          <div className="inline-flex rounded-xl bg-[#f0f3ee] p-1 text-xs font-semibold dark:bg-fleet-surface">
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                viewMode === "cards"
                  ? "bg-white text-[#17221c] shadow-2xs dark:bg-fleet-highlight dark:text-[#c4f36b]"
                  : "text-[#68786c] hover:text-[#17221c] dark:text-[#a7b2a9] dark:hover:text-white"
              }`}
            >
              <Icon name="columns" className="size-3.5" />
              <span>Cartões</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                viewMode === "table"
                  ? "bg-white text-[#17221c] shadow-2xs dark:bg-fleet-highlight dark:text-[#c4f36b]"
                  : "text-[#68786c] hover:text-[#17221c] dark:text-[#a7b2a9] dark:hover:text-white"
              }`}
            >
              <Icon name="list" className="size-3.5" />
              <span>Tabela</span>
            </button>
          </div>

          <select
            value={filterVehicleId}
            onChange={(e) => {
              setFilterVehicleId(e.target.value);
              pagination.setPage(1);
            }}
            className="h-9 rounded-xl border border-[#d8dfd5] bg-[#fafbf9] px-3 text-xs font-medium text-[#17221c] dark:border-fleet-border dark:bg-fleet-surface dark:text-[#eff4ef]"
          >
            <option value="all">Veículo: Todos</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.plate} · {v.model}
              </option>
            ))}
          </select>

          <select
            value={filterDriver}
            onChange={(e) => {
              setFilterDriver(e.target.value);
              pagination.setPage(1);
            }}
            className="h-9 rounded-xl border border-[#d8dfd5] bg-[#fafbf9] px-3 text-xs font-medium text-[#17221c] dark:border-fleet-border dark:bg-fleet-surface dark:text-[#eff4ef]"
          >
            <option value="all">Motorista: Todos</option>
            {distinctDrivers.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <div className="relative min-w-[180px] flex-1 sm:flex-none">
            <Icon name="search" className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[#8b968d]" />
            <Input
              value={filterStation}
              onChange={(e) => {
                setFilterStation(e.target.value);
                pagination.setPage(1);
              }}
              placeholder="Posto, placa ou rota..."
              className="h-9 w-full rounded-xl border border-[#d8dfd5] bg-[#fafbf9] pl-8 pr-3 text-xs dark:border-fleet-border dark:bg-fleet-surface"
            />
          </div>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setFilterVehicleId("all");
                setFilterDriver("all");
                setFilterStation("");
                pagination.setPage(1);
              }}
              className="inline-flex h-9 items-center gap-1 rounded-xl border border-[#dce3da] px-2.5 text-xs font-semibold text-[#68786c] hover:bg-[#f0f3ee] dark:border-fleet-border dark:text-[#a7b2a9] dark:hover:bg-fleet-surface"
            >
              <Icon name="close" className="size-3.5" />
              <span>Limpar</span>
            </button>
          )}
        </div>

        {!readOnly && (
          <Button
            type="button"
            onClick={() => {
              setModalError(null);
              setIsModalOpen(true);
            }}
            disabled={activeDrivers.length === 0 || vehicles.length === 0}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#557c26] px-4 text-xs font-bold text-white shadow-xs hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#b5e65b]"
          >
            <Icon name="plus" className="size-4" />
            <span>Novo Abastecimento</span>
          </Button>
        )}
      </div>

      {/* Área Principal: Cartões Visuais (Padrão) ou Tabela */}
      {loading ? (
        <div className="rounded-2xl border border-[#e2e7df] bg-white py-14 text-center text-xs text-[#748078] dark:border-fleet-border dark:bg-fleet-raised dark:text-[#a7b2a9]">
          <Icon name="refresh" className="mx-auto mb-2 size-5 animate-spin text-[#557c26] dark:text-[#c4f36b]" />
          Carregando abastecimentos...
        </div>
      ) : visibleRecords.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#d8dfd5] bg-white py-14 text-center dark:border-fleet-border dark:bg-fleet-raised">
          <Icon name="fuel" className="mx-auto mb-2 size-8 text-[#9aa69d] dark:text-[#5c6a60]" />
          <p className="text-sm font-bold text-[#17221c] dark:text-[#eff4ef]">
            Nenhum abastecimento encontrado
          </p>
        </div>
      ) : viewMode === "cards" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {pagination.items.map((record) => {
              const dev = getFuelDeviation(record);
              const litersNum = record.litersMilliliters / 1000;
              const volumeBarPct = Math.min(100, Math.max(12, (litersNum / maxCardLiters) * 100));
              const { fuelTag } = parseRouteMeta(record.route);

              return (
                <div
                  key={record.id}
                  className="group relative overflow-hidden rounded-2xl border border-[#e2e7df] bg-white p-4 shadow-2xs transition hover:border-[#557c26]/50 hover:shadow-md dark:border-fleet-border dark:bg-fleet-raised dark:hover:border-[#c4f36b]/40"
                >
                  {/* Topo: Placa + Data + Badge de Eficiência */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-lg bg-[#f3f6f1] px-2.5 py-1 font-mono text-xs font-black tracking-wider text-[#17221c] ring-1 ring-[#dce3da] dark:bg-fleet-surface dark:text-[#eff4ef] dark:ring-fleet-border">
                        {record.vehiclePlate}
                      </span>
                      {fuelTag && (
                        <span className="rounded-md bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                          {fuelTag}
                        </span>
                      )}
                    </div>

                    {record.consumptionKmpl !== null ? (
                      <div className="flex items-center gap-1">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-black tabular-nums ${
                            dev?.level === "worse"
                              ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                              : "bg-[#eaf4db] text-[#44661f] dark:bg-[#c4f36b]/15 dark:text-[#c4f36b]"
                          }`}
                        >
                          {record.consumptionKmpl.toFixed(1)} km/L
                        </span>
                        {dev?.level === "worse" && (
                          <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                            {Math.round(dev.variationPercent)}%
                          </span>
                        )}
                        {dev?.level === "better" && (
                          <span className="rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                            +{Math.round(dev.variationPercent)}%
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="rounded-full bg-[#f0f3ee] px-2.5 py-0.5 text-[10px] font-bold text-[#748078] dark:bg-fleet-surface dark:text-[#a7b2a9]">
                        Base inicial
                      </span>
                    )}
                  </div>

                  {/* Bloco Central: Valor + Litros + R$/L */}
                  <div className="mt-4 rounded-xl bg-[#f8faf7] p-3 dark:bg-fleet-surface">
                    <div className="flex items-end justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#748078] dark:text-[#a7b2a9]">
                          Valor Pago
                        </span>
                        <p className="text-xl font-black tracking-tight text-[#17221c] dark:text-[#eff4ef] tabular-nums">
                          {currency.format(record.amountCents / 100)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="rounded-lg bg-white px-2 py-1 text-xs font-extrabold text-[#17221c] ring-1 ring-[#e2e7df] dark:bg-fleet-raised dark:text-[#eff4ef] dark:ring-fleet-border tabular-nums">
                          {formatLiters(record.litersMilliliters)} L
                        </span>
                        <span className="rounded-lg bg-white px-2 py-1 text-[11px] font-bold text-[#557c26] ring-1 ring-[#e2e7df] dark:bg-fleet-raised dark:text-[#c4f36b] dark:ring-fleet-border tabular-nums">
                          {formatPricePerLiter(record.amountCents, record.litersMilliliters)}
                        </span>
                      </div>
                    </div>

                    {/* Medidor visual de tanque / volume */}
                    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e4e9e2] dark:bg-fleet-base">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#557c26] to-[#8fd13c] dark:from-[#8ec23e] dark:to-[#c4f36b]"
                        style={{ width: `${volumeBarPct}%` }}
                      />
                    </div>
                  </div>

                  {/* Rodapé Compacto com Ícones */}
                  <div className="mt-3.5 flex flex-wrap items-center justify-between gap-y-1.5 text-[11px] font-medium text-[#68786c] dark:text-[#a7b2a9]">
                    <div className="flex min-w-0 items-center gap-1.5 truncate">
                      <Icon name="fuel" className="size-3.5 shrink-0 text-[#557c26] dark:text-[#c4f36b]" />
                      <span className="truncate font-semibold text-[#17221c] dark:text-[#dfe7e0]">
                        {record.station ?? "Posto Conveniado"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 tabular-nums">
                      <Icon name="calendar" className="size-3 text-[#8b968d]" />
                      <span>{new Date(`${record.occurredAt}T00:00:00`).toLocaleDateString("pt-BR")}</span>
                    </div>
                  </div>

                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#748078] dark:text-[#98a59b]">
                    <div className="flex min-w-0 items-center gap-1.5 truncate">
                      <Icon name="driver" className="size-3.5 shrink-0 text-[#8b968d]" />
                      <span className="truncate">{record.driverName}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 font-semibold tabular-nums">
                      <Icon name="gauge" className="size-3 text-[#8b968d]" />
                      <span>{record.odometerKm.toLocaleString("pt-BR")} km</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {pagination.totalPages > 1 && (
            <div className="rounded-2xl border border-[#e2e7df] bg-white px-4 py-2.5 dark:border-fleet-border dark:bg-fleet-raised">
              <RecordPagination
                label="abastecimentos"
                page={pagination.page}
                totalPages={pagination.totalPages}
                onPageChange={pagination.setPage}
              />
            </div>
          )}
        </div>
      ) : (
        /* Visão em Tabela Compacta */
        <div className="overflow-hidden rounded-2xl border border-[#e2e7df] bg-white shadow-2xs dark:border-fleet-border dark:bg-fleet-raised">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#f8faf7] text-[11px] font-semibold uppercase tracking-wider text-[#77837a] dark:bg-fleet-surface dark:text-[#a7b2a9]">
                <tr>
                  <th className="px-4 py-3">Data</th>
                  <th className="px-4 py-3">Placa</th>
                  <th className="px-4 py-3">Motorista</th>
                  <th className="px-4 py-3">Posto</th>
                  <th className="px-4 py-3">Volume</th>
                  <th className="px-4 py-3">R$/L</th>
                  <th className="px-4 py-3">Total</th>
                  <th className="px-4 py-3">Odômetro</th>
                  <th className="px-4 py-3">Eficiência</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf0eb] dark:divide-fleet-border">
                {pagination.items.map((record) => {
                  const dev = getFuelDeviation(record);
                  return (
                    <tr key={record.id} className="transition hover:bg-[#f8fbf6] dark:hover:bg-fleet-highlight">
                      <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums">
                        {new Date(`${record.occurredAt}T00:00:00`).toLocaleDateString("pt-BR")}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold tracking-wider text-[#17221c] dark:text-[#eff4ef]">
                        {record.vehiclePlate}
                      </td>
                      <td className="px-4 py-3 text-[#556457] dark:text-[#c2cec5]">
                        {record.driverName}
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#17221c] dark:text-[#eff4ef]">
                        {record.station ?? "Posto Conveniado"}
                      </td>
                      <td className="px-4 py-3 font-semibold tabular-nums">
                        {formatLiters(record.litersMilliliters)} L
                      </td>
                      <td className="px-4 py-3 font-medium text-[#557c26] dark:text-[#c4f36b] tabular-nums">
                        {formatPricePerLiter(record.amountCents, record.litersMilliliters)}
                      </td>
                      <td className="px-4 py-3 font-bold text-[#17221c] dark:text-[#eff4ef] tabular-nums">
                        {currency.format(record.amountCents / 100)}
                      </td>
                      <td className="px-4 py-3 text-[#748078] dark:text-[#a7b2a9] tabular-nums">
                        {record.odometerKm.toLocaleString("pt-BR")} km
                      </td>
                      <td className="px-4 py-3">
                        {record.consumptionKmpl === null ? (
                          <span className="text-[#8b968d]">Inicial</span>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-[#44661f] dark:text-[#c4f36b] tabular-nums">
                              {record.consumptionKmpl.toFixed(1)} km/L
                            </span>
                            {dev?.level === "worse" && (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                                {Math.round(dev.variationPercent)}%
                              </span>
                            )}
                            {dev?.level === "better" && (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                +{Math.round(dev.variationPercent)}%
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {pagination.totalPages > 1 && (
            <div className="border-t border-[#edf0eb] p-3 dark:border-fleet-border">
              <RecordPagination
                label="abastecimentos"
                page={pagination.page}
                totalPages={pagination.totalPages}
                onPageChange={pagination.setPage}
              />
            </div>
          )}
        </div>
      )}

      {/* MODAL DE NOVO ABASTECIMENTO */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !saving) setIsModalOpen(false);
          }}
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#dce3da] bg-white p-6 shadow-2xl dark:border-fleet-border dark:bg-fleet-raised">
            <div className="flex items-center justify-between border-b border-[#edf0eb] pb-3.5 dark:border-fleet-border">
              <div className="flex items-center gap-2.5">
                <span className="flex size-9 items-center justify-center rounded-xl bg-[#eaf4db] text-[#44661f] dark:bg-[#c4f36b]/15 dark:text-[#c4f36b]">
                  <Icon name="fuel" className="size-5" />
                </span>
                <h3 className="text-base font-bold text-[#17221c] dark:text-[#eff4ef]">
                  Novo Abastecimento
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="rounded-lg p-1 text-[#748078] hover:bg-gray-100 dark:hover:bg-fleet-highlight"
              >
                <Icon name="close" className="size-5" />
              </button>
            </div>

            <form onSubmit={submit} className="mt-4 space-y-3.5">
              {modalError && (
                <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                  {modalError}
                </p>
              )}

              <div className="grid gap-3.5 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-[#17221c] dark:text-[#dfe7e0]">
                  <span>Veículo *</span>
                  <select
                    required
                    value={vehicleId}
                    onChange={(e) => setVehicleId(e.target.value)}
                    className="h-9.5 w-full rounded-xl border border-[#dce3da] bg-white px-3 text-xs font-medium text-[#17221c] dark:border-fleet-border dark:bg-fleet-base dark:text-[#eff4ef]"
                  >
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plate} · {v.make} {v.model}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-[#17221c] dark:text-[#dfe7e0]">
                  <span>Motorista *</span>
                  <select
                    required
                    value={driverId}
                    onChange={(e) => setDriverId(e.target.value)}
                    className="h-9.5 w-full rounded-xl border border-[#dce3da] bg-white px-3 text-xs font-medium text-[#17221c] dark:border-fleet-border dark:bg-fleet-base dark:text-[#eff4ef]"
                  >
                    {activeDrivers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.fullName}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-[#17221c] dark:text-[#dfe7e0]">
                  <span>Combustível</span>
                  <select
                    value={fuelType}
                    onChange={(e) => setFuelType(e.target.value)}
                    className="h-9.5 w-full rounded-xl border border-[#dce3da] bg-white px-3 text-xs font-medium text-[#17221c] dark:border-fleet-border dark:bg-fleet-base dark:text-[#eff4ef]"
                  >
                    <option value="Diesel S10">Diesel S10</option>
                    <option value="Diesel S500">Diesel S500</option>
                    <option value="Gasolina Comum">Gasolina Comum</option>
                    <option value="Gasolina Aditivada">Gasolina Aditivada</option>
                    <option value="Etanol">Etanol</option>
                    <option value="GNV">GNV</option>
                    <option value="Elétrico">Recarga Elétrica</option>
                  </select>
                </label>

                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-[#17221c] dark:text-[#dfe7e0]">
                  <span>Data *</span>
                  <Input
                    required
                    type="date"
                    value={occurredAt}
                    onChange={(e) => setOccurredAt(e.target.value)}
                    className="h-9.5 w-full rounded-xl py-0 text-xs"
                  />
                </label>
              </div>

              {/* Bloco visual de Bomba (Litros x R$/L = Total) */}
              <div className="rounded-xl border border-[#e2e7df] bg-[#f8faf7] p-3.5 dark:border-fleet-border dark:bg-fleet-surface">
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-[#17221c] dark:text-[#dfe7e0]">
                    <span>Litros *</span>
                    <Input
                      required
                      type="number"
                      step="0.001"
                      min="0.001"
                      placeholder="50"
                      value={liters}
                      onChange={(e) => handleLitersChange(e.target.value)}
                      className="h-9.5 w-full rounded-lg bg-white py-0 text-xs dark:bg-fleet-base"
                    />
                  </label>

                  <label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-[#17221c] dark:text-[#dfe7e0]">
                    <span>Preço/L (R$)</span>
                    <Input
                      type="number"
                      step="0.001"
                      placeholder="5.89"
                      value={pricePerLiter}
                      onChange={(e) => handlePriceChange(e.target.value)}
                      className="h-9.5 w-full rounded-lg bg-white py-0 text-xs dark:bg-fleet-base"
                    />
                  </label>

                  <label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-[#17221c] dark:text-[#dfe7e0]">
                    <span>Total (R$) *</span>
                    <Input
                      required
                      type="number"
                      step="0.01"
                      min="0.01"
                      placeholder="294.50"
                      value={amount}
                      onChange={(e) => handleAmountChange(e.target.value)}
                      className="h-9.5 w-full rounded-lg bg-white py-0 text-xs font-bold dark:bg-fleet-base"
                    />
                  </label>
                </div>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-[#17221c] dark:text-[#dfe7e0]">
                  <span>
                    Odômetro (km) *
                    {selectedFormVehicleSummary && selectedFormVehicleSummary.currentOdometerKm > 0 && (
                      <span className="ml-1.5 font-normal text-[#68786c] dark:text-[#a7b2a9]">
                        (Atual: {selectedFormVehicleSummary.currentOdometerKm.toLocaleString("pt-BR")} km)
                      </span>
                    )}
                  </span>
                  <Input
                    required
                    type="number"
                    min={0}
                    step={1}
                    placeholder={
                      selectedFormVehicleSummary && selectedFormVehicleSummary.currentOdometerKm > 0
                        ? `Ex.: ${selectedFormVehicleSummary.currentOdometerKm + 100}`
                        : "Km no painel"
                    }
                    value={odometerKm}
                    onChange={(e) => setOdometerKm(e.target.value)}
                    className="h-9.5 w-full rounded-xl py-0 text-xs"
                  />
                </label>

                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-[#17221c] dark:text-[#dfe7e0]">
                  <span>Posto</span>
                  <Input
                    placeholder="Ex.: Posto Shell Rodoanel"
                    maxLength={200}
                    value={station}
                    onChange={(e) => setStation(e.target.value)}
                    className="h-9.5 w-full rounded-xl py-0 text-xs"
                  />
                </label>
              </div>

              <label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-[#17221c] dark:text-[#dfe7e0]">
                <span>Rota / Observação</span>
                <Input
                  placeholder="Ex.: SP - Campinas"
                  maxLength={240}
                  value={route}
                  onChange={(e) => setRoute(e.target.value)}
                  className="h-9.5 w-full rounded-xl py-0 text-xs"
                />
              </label>

              <div className="flex justify-end gap-2 border-t border-[#edf0eb] pt-3 dark:border-fleet-border">
                <Button type="button" variant="outline" size="sm" onClick={() => setIsModalOpen(false)}>
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving}
                  className="bg-[#557c26] font-bold text-white hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c]"
                >
                  {saving ? "Salvando..." : "Salvar Abastecimento"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
