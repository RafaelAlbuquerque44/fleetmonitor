import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "../components/Icon";
import { Button } from "../components/ui/button";
import {
  listFuelRecords,
  listMaintenanceRecords,
  listTires,
  type FuelRecord,
  type MaintenanceRecord,
  type Tire,
} from "../features/fleet-records/api";
import {
  buildDefaultMeta,
  calculateOrderTotals,
  formatCurrencyBrl,
  loadServiceOrderMetaMap,
} from "../features/fleet-records/service-order-meta";
import { TIRE_DEFAULT_LIFESPAN_KM } from "../lib/constants";
import { FleetAppShell } from "../features/navigation/FleetAppShell";
import { listTrips, type TripRecord } from "../features/trips/api";
import { listVehicles } from "../features/vehicles/api";
import type { Vehicle } from "../features/vehicles/types";

const BUDGET_STORAGE_KEY = "fleetmonitor_monthly_budget_cents_v1";

type VehicleTcoRow = {
  vehicle: Vehicle;
  fuelCents: number;
  maintenancePartsCents: number;
  maintenanceLaborCents: number;
  maintenanceCents: number;
  tireReserveCents: number;
  totalCents: number;
  kmTracked: number;
  costPerKmCents: number | null;
  osCount: number;
  fuelCount: number;
};

export function CostsPage() {
  const navigate = useNavigate();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [fuelRecords, setFuelRecords] = useState<FuelRecord[]>([]);
  const [maintenanceRecords, setMaintenanceRecords] = useState<MaintenanceRecord[]>([]);
  const [tires, setTires] = useState<Tire[]>([]);
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  // Meta de Orçamento Mensal editável
  const [monthlyBudgetCents, setMonthlyBudgetCents] = useState<number>(() => {
    const raw = localStorage.getItem(BUDGET_STORAGE_KEY);
    const parsed = raw ? Number(raw) : 1500000;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1500000;
  });
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetInputReais, setBudgetInputReais] = useState(() => String(Math.round(monthlyBudgetCents / 100)));

  // Simulador Interativo de Economia (What-If)
  const [simFuelReductionPct, setSimFuelReductionPct] = useState(10);
  const [simMaintReductionPct, setSimMaintReductionPct] = useState(20);
  const [simTireReductionPct, setSimTireReductionPct] = useState(12);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [vRes, fuel, maint, tireList, tripList] = await Promise.all([
        listVehicles(1, 100, "", "all").catch(() => ({ items: [] as Vehicle[] })),
        listFuelRecords().catch(() => []),
        listMaintenanceRecords().catch(() => []),
        listTires().catch(() => []),
        listTrips().catch(() => []),
      ]);
      setVehicles(vRes.items);
      setFuelRecords(fuel);
      setMaintenanceRecords(maint);
      setTires(tireList);
      setTrips(tripList);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Calcula TCO real consolidado por veículo
  const tcoRows = useMemo<VehicleTcoRow[]>(() => {
    const metaMap = loadServiceOrderMetaMap();

    return vehicles
      .map((vehicle) => {
        const vFuel = fuelRecords.filter((f) => f.vehicleId === vehicle.id || f.vehiclePlate === vehicle.plate);
        const vMaint = maintenanceRecords.filter((m) => m.vehicleId === vehicle.id || m.vehiclePlate === vehicle.plate);
        const vTires = tires.filter((t) => (t.vehicleId === vehicle.id || t.vehiclePlate === vehicle.plate) && t.removedAt === null);
        const vTrips = trips.filter((t) => t.vehicleId === vehicle.id || t.vehiclePlate === vehicle.plate);

        const fuelCents = vFuel.reduce((sum, r) => sum + r.amountCents, 0);

        let maintenancePartsCents = 0;
        let maintenanceLaborCents = 0;
        for (const rec of vMaint) {
          const meta = metaMap[rec.id] ?? buildDefaultMeta(rec);
          const totals = calculateOrderTotals(meta.items);
          maintenancePartsCents += totals.partsCents;
          maintenanceLaborCents += totals.laborCents;
        }
        const maintenanceCents = maintenancePartsCents + maintenanceLaborCents;

        // Provisão proporcional de desgaste de pneu (R$ 0,03/km por pneu monitorado)
        const tireReserveCents = vTires.reduce(
          (sum, t) => sum + Math.round((t.usageKm / TIRE_DEFAULT_LIFESPAN_KM) * 185000),
          0,
        );

        const tripKm = vTrips.reduce((sum, t) => sum + (t.distanceKm ?? 0), 0);
        const fuelEstimatedKm = vFuel.reduce(
          (sum, f) => sum + Math.round((f.litersMilliliters / 1000) * (f.consumptionKmpl ?? 9.5)),
          0,
        );
        const kmTracked = tripKm + fuelEstimatedKm;

        const totalCents = fuelCents + maintenanceCents + tireReserveCents;
        const costPerKmCents = kmTracked > 0 ? Math.round(totalCents / kmTracked) : null;

        return {
          vehicle,
          fuelCents,
          maintenancePartsCents,
          maintenanceLaborCents,
          maintenanceCents,
          tireReserveCents,
          totalCents,
          kmTracked,
          costPerKmCents,
          osCount: vMaint.length,
          fuelCount: vFuel.length,
        };
      })
      .sort((a, b) => b.totalCents - a.totalCents);
  }, [vehicles, fuelRecords, maintenanceRecords, tires, trips]);

  // Totais da frota
  const totals = useMemo(() => {
    const fuelCents = tcoRows.reduce((s, r) => s + r.fuelCents, 0);
    const maintCents = tcoRows.reduce((s, r) => s + r.maintenanceCents, 0);
    const partsCents = tcoRows.reduce((s, r) => s + r.maintenancePartsCents, 0);
    const laborCents = tcoRows.reduce((s, r) => s + r.maintenanceLaborCents, 0);
    const tireCents = tcoRows.reduce((s, r) => s + r.tireReserveCents, 0);
    const grandTotalCents = fuelCents + maintCents + tireCents;
    const totalKm = tcoRows.reduce((s, r) => s + r.kmTracked, 0);
    const avgCostPerKmCents = totalKm > 0 ? Math.round(grandTotalCents / totalKm) : 0;
    const budgetPercent = monthlyBudgetCents > 0 ? Math.round((grandTotalCents / monthlyBudgetCents) * 100) : 0;
    const villain = tcoRows[0] ?? null;

    return {
      fuelCents,
      maintCents,
      partsCents,
      laborCents,
      tireCents,
      grandTotalCents,
      totalKm,
      avgCostPerKmCents,
      budgetPercent,
      villain,
    };
  }, [tcoRows, monthlyBudgetCents]);

  // Projeção do Simulador de Economia
  const simulation = useMemo(() => {
    const fuelSavings = Math.round((totals.fuelCents * simFuelReductionPct) / 100);
    const maintSavings = Math.round((totals.maintCents * simMaintReductionPct) / 100);
    const tireSavings = Math.round((totals.tireCents * simTireReductionPct) / 100);
    const monthlySavings = fuelSavings + maintSavings + tireSavings;
    const annualSavings = monthlySavings * 12;
    const projectedTotal = Math.max(0, totals.grandTotalCents - monthlySavings);
    const projectedCpk = totals.totalKm > 0 ? Math.round(projectedTotal / totals.totalKm) : 0;
    return {
      fuelSavings,
      maintSavings,
      tireSavings,
      monthlySavings,
      annualSavings,
      projectedCpk,
    };
  }, [totals, simFuelReductionPct, simMaintReductionPct, simTireReductionPct]);

  function saveBudget() {
    const parsedReais = Number(budgetInputReais.replace(",", "."));
    if (Number.isFinite(parsedReais) && parsedReais > 0) {
      const cents = Math.round(parsedReais * 100);
      setMonthlyBudgetCents(cents);
      localStorage.setItem(BUDGET_STORAGE_KEY, String(cents));
    }
    setEditingBudget(false);
  }

  async function handleExportFinancialPdf() {
    setExportingPdf(true);
    setPdfError(null);
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const w = doc.internal.pageSize.getWidth();
      const emitted = new Date().toLocaleString("pt-BR");

      doc.setFillColor(20, 29, 22);
      doc.rect(0, 0, w, 28, "F");
      doc.setFillColor(196, 243, 107);
      doc.rect(0, 28, w, 1.5, "F");

      doc.setTextColor(196, 243, 107);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(16);
      doc.text("FLEETMONITOR ERP — INTELIGÊNCIA FINANCEIRA & TCO", 14, 13);

      doc.setTextColor(225, 234, 228);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.text(`OPEX Consolidado: ${formatCurrencyBrl(totals.grandTotalCents)} · CPK Médio: ${formatCurrencyBrl(totals.avgCostPerKmCents)}/km · Economia Anual Simulada: ${formatCurrencyBrl(simulation.annualSavings)}`, 14, 21);
      doc.text(`Emitido em: ${emitted}`, w - 14, 13, { align: "right" });

      autoTable(doc, {
        startY: 36,
        head: [["Placa", "Veículo", "KM Monitorado", "Combustível", "Manutenção (OS)", "Provisão Pneus", "TCO Total", "R$/km"]],
        body: tcoRows.map((row) => [
          row.vehicle.plate,
          `${row.vehicle.make} ${row.vehicle.model}`,
          `${row.kmTracked.toLocaleString("pt-BR")} km`,
          formatCurrencyBrl(row.fuelCents),
          formatCurrencyBrl(row.maintenanceCents),
          formatCurrencyBrl(row.tireReserveCents),
          formatCurrencyBrl(row.totalCents),
          row.costPerKmCents !== null ? `${formatCurrencyBrl(row.costPerKmCents)}/km` : "—",
        ]),
        theme: "striped",
        styles: { fontSize: 8.5, cellPadding: 2.5 },
        headStyles: { fillColor: [23, 34, 28], textColor: [196, 243, 107], fontStyle: "bold" },
      });

      doc.save(`fleetmonitor-financeiro-tco-${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (cause) {
      setPdfError(cause instanceof Error ? cause.message : "Não foi possível gerar o PDF financeiro.");
    } finally {
      setExportingPdf(false);
    }
  }

  return (
    <FleetAppShell
      active="costs"
      title="Financeiro & TCO"
      breadcrumb="Inteligência Financeira"
      headerActions={
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadData()}
            disabled={loading}
            className="h-8.5 gap-1.5 rounded-xl text-xs font-semibold"
          >
            <Icon name="refresh" className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Atualizar</span>
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={exportingPdf || loading}
            onClick={() => void handleExportFinancialPdf()}
            className="h-8.5 gap-1.5 rounded-xl bg-[#557c26] px-3.5 text-xs font-bold text-white hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d]"
          >
            <Icon name="download" className="size-3.5" />
            <span>{exportingPdf ? "Gerando PDF..." : "Relatório TCO (PDF)"}</span>
          </Button>
        </div>
      }
    >
      <section className="mx-auto max-w-7xl px-5 py-6 sm:px-8 sm:py-8 lg:px-10 space-y-6">
        {pdfError && (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
            {pdfError}
          </p>
        )}
        {/* Cabeçalho */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#84ad45]/40 bg-[#c4f36b]/15 px-3 py-1 text-[11px] font-bold text-[#3d5a1c] dark:border-[#c4f36b]/30 dark:bg-[#c4f36b]/10 dark:text-[#c4f36b] mb-2">
              <span className="size-1.5 rounded-full bg-[#557c26] dark:bg-[#c4f36b] animate-pulse" />
              CUSTOS & PREVISIBILIDADE FINANCEIRA (TCO)
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              Central Financeira & Custo por KM
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Análise consolidada de OPEX (Combustível, Peças, Mão de Obra e Pneus), controle de orçamento e simulador de economia.
            </p>
          </div>
        </div>

        {/* 5 KPIs Financeiros */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4.5 shadow-xs dark:border-fleet-border dark:bg-fleet-surface">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              OPEX Total Frota
            </span>
            <p className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {formatCurrencyBrl(totals.grandTotalCents)}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              {vehicles.length} ativos consolidados
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4.5 shadow-xs dark:border-fleet-border dark:bg-fleet-surface">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Combustível
            </span>
            <p className="mt-2 text-2xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
              {formatCurrencyBrl(totals.fuelCents)}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              {totals.grandTotalCents > 0 ? Math.round((totals.fuelCents / totals.grandTotalCents) * 100) : 0}% do OPEX total
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4.5 shadow-xs dark:border-fleet-border dark:bg-fleet-surface">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Manutenção & OS
            </span>
            <p className="mt-2 text-2xl font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
              {formatCurrencyBrl(totals.maintCents)}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              Peças {formatCurrencyBrl(totals.partsCents)} · M.O. {formatCurrencyBrl(totals.laborCents)}
            </p>
          </div>

          <div className="rounded-2xl border border-[#84ad45]/40 bg-[#c4f36b]/10 p-4.5 shadow-xs dark:border-[#c4f36b]/30 dark:bg-[#c4f36b]/10">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#3d5a1c] dark:text-[#c4f36b]">
              Custo Médio / KM
            </span>
            <p className="mt-2 text-2xl font-extrabold text-[#3d5a1c] dark:text-[#c4f36b] tabular-nums">
              {formatCurrencyBrl(totals.avgCostPerKmCents)}/km
            </p>
            <p className="mt-1 text-[11px] text-[#557c26] dark:text-[#c4f36b]/80">
              Base: {totals.totalKm.toLocaleString("pt-BR")} km rodados
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4.5 shadow-xs dark:border-fleet-border dark:bg-fleet-surface">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Orçamento Meta
              </span>
              <button
                type="button"
                onClick={() => {
                  setBudgetInputReais(String(Math.round(monthlyBudgetCents / 100)));
                  setEditingBudget((v) => !v);
                }}
                className="text-[10px] font-bold text-[#557c26] hover:underline dark:text-[#c4f36b]"
              >
                {editingBudget ? "Cancelar" : "Definir"}
              </button>
            </div>
            {editingBudget ? (
              <div className="mt-2 flex gap-1.5">
                <input
                  type="number"
                  min={100}
                  value={budgetInputReais}
                  onChange={(e) => setBudgetInputReais(e.target.value)}
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-bold dark:border-fleet-border dark:bg-fleet-base"
                />
                <button
                  type="button"
                  onClick={saveBudget}
                  className="rounded-lg bg-[#557c26] px-2.5 text-[11px] font-bold text-white dark:bg-[#c4f36b] dark:text-[#17221c]"
                >
                  OK
                </button>
              </div>
            ) : (
              <>
                <p className="mt-2 text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {totals.budgetPercent}% usado
                </p>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-fleet-base">
                  <div
                    className={`h-full rounded-full transition-all ${
                      totals.budgetPercent > 95
                        ? "bg-rose-500"
                        : totals.budgetPercent > 75
                          ? "bg-amber-500"
                          : "bg-gradient-to-r from-[#557c26] to-[#c4f36b]"
                    }`}
                    style={{ width: `${Math.min(100, totals.budgetPercent)}%` }}
                  />
                </div>
                <p className="mt-1 text-[10px] text-slate-400">
                  Teto: {formatCurrencyBrl(monthlyBudgetCents)}
                </p>
              </>
            )}
          </div>
        </div>

        {/* Destaque Executivo: Veículo Vilão de Custos */}
        {totals.villain && totals.villain.totalCents > 0 && (
          <div className="rounded-2xl border border-rose-300/80 bg-gradient-to-r from-rose-500/10 via-amber-500/5 to-transparent p-4.5 dark:border-rose-900/50 dark:bg-rose-950/20">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 text-rose-600 dark:text-rose-400">
                  <Icon name="alertTriangle" className="size-5" />
                </div>
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-700 dark:text-rose-400">
                    ALERTA DE CONCENTRAÇÃO DE CUSTO · MAIOR OPEX DA FROTA
                  </span>
                  <h2 className="mt-0.5 text-sm font-extrabold text-slate-900 dark:text-white">
                    {totals.villain.vehicle.plate} ({totals.villain.vehicle.make} {totals.villain.vehicle.model}) concentra{" "}
                    <span className="text-rose-600 dark:text-rose-400">
                      {formatCurrencyBrl(totals.villain.totalCents)}
                    </span>{" "}
                    ({totals.grandTotalCents > 0 ? Math.round((totals.villain.totalCents / totals.grandTotalCents) * 100) : 0}% do custo total)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    {totals.villain.costPerKmCents !== null
                      ? `Custo atual de ${formatCurrencyBrl(totals.villain.costPerKmCents)}/km`
                      : "Sem quilometragem registrada no período"}{" "}
                    com {totals.villain.osCount} OS registrada(s). Recomenda-se auditoria técnica preventiva ou avaliação de renovação do ativo.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => navigate(`/app/maintenance?tab=maintenance&vehiclePlate=${totals.villain?.vehicle.plate}`)}
                className="shrink-0 h-9 rounded-xl bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-700"
              >
                Auditar OS da Placa &rarr;
              </Button>
            </div>
          </div>
        )}

        {/* Grid Principal: Composição Visual de Custos + Simulador Interativo de Economia */}
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Gráfico Empilhado de TCO por Veículo */}
          <section className="lg:col-span-7 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-fleet-border dark:bg-fleet-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5 dark:border-fleet-border">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Composição de Custos por Veículo (TCO)
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Comparativo proporcional entre Combustível, Manutenção/OS e Pneus
                </p>
              </div>
              <div className="flex items-center gap-3 text-[10px] font-bold">
                <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
                  <span className="size-2 rounded-full bg-amber-500" /> Combustível
                </span>
                <span className="flex items-center gap-1 text-blue-600 dark:text-blue-400">
                  <span className="size-2 rounded-full bg-blue-500" /> Manutenção
                </span>
                <span className="flex items-center gap-1 text-[#557c26] dark:text-[#c4f36b]">
                  <span className="size-2 rounded-full bg-[#84ad45] dark:bg-[#c4f36b]" /> Pneus
                </span>
              </div>
            </div>

            <div className="mt-4 space-y-4">
              {tcoRows.map((row) => {
                const maxTotal = tcoRows[0]?.totalCents || 1;
                const barWidth = Math.max(8, Math.round((row.totalCents / maxTotal) * 100));
                const fuelShare = row.totalCents > 0 ? (row.fuelCents / row.totalCents) * 100 : 0;
                const maintShare = row.totalCents > 0 ? (row.maintenanceCents / row.totalCents) * 100 : 0;
                const tireShare = row.totalCents > 0 ? (row.tireReserveCents / row.totalCents) * 100 : 0;

                return (
                  <div key={row.vehicle.id}>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-800 dark:border-fleet-border dark:bg-fleet-base dark:text-slate-100">
                          {row.vehicle.plate}
                        </span>
                        <span className="font-semibold text-slate-700 dark:text-slate-300 truncate max-w-[160px]">
                          {row.vehicle.make} {row.vehicle.model}
                        </span>
                      </div>
                      <div className="text-right tabular-nums">
                        <span className="font-extrabold text-slate-900 dark:text-white">
                          {formatCurrencyBrl(row.totalCents)}
                        </span>
                        <span className="ml-2 text-[11px] font-bold text-[#557c26] dark:text-[#c4f36b]">
                          {row.costPerKmCents !== null ? `${formatCurrencyBrl(row.costPerKmCents)}/km` : "—"}
                        </span>
                      </div>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-fleet-base">
                      <div className="flex h-full overflow-hidden rounded-full" style={{ width: `${barWidth}%` }}>
                        <div className="bg-amber-500 transition-all" style={{ width: `${fuelShare}%` }} title={`Combustível: ${formatCurrencyBrl(row.fuelCents)}`} />
                        <div className="bg-blue-500 transition-all" style={{ width: `${maintShare}%` }} title={`Manutenção: ${formatCurrencyBrl(row.maintenanceCents)}`} />
                        <div className="bg-[#84ad45] dark:bg-[#c4f36b] transition-all" style={{ width: `${tireShare}%` }} title={`Pneus: ${formatCurrencyBrl(row.tireReserveCents)}`} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Simulador Interativo de Economia (What-If) */}
          <section className="lg:col-span-5 rounded-2xl border border-[#84ad45]/40 bg-gradient-to-b from-[#c4f36b]/10 via-white to-white p-5 shadow-xs dark:border-[#c4f36b]/30 dark:from-[#c4f36b]/10 dark:via-fleet-surface dark:to-fleet-surface flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between border-b border-slate-200/70 pb-3 dark:border-fleet-border">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Simulador de Economia (ROI)
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Simule metas de eficiência e veja o impacto anual no caixa
                  </p>
                </div>
                <span className="rounded-full bg-[#c4f36b] px-2.5 py-0.5 text-[10px] font-extrabold text-[#17221c]">
                  INTERATIVO
                </span>
              </div>

              <div className="mt-4 space-y-4">
                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span className="text-slate-700 dark:text-slate-200">Redução no Combustível</span>
                    <span className="font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                      -{simFuelReductionPct}% ({formatCurrencyBrl(simulation.fuelSavings)}/mês)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={25}
                    value={simFuelReductionPct}
                    onChange={(e) => setSimFuelReductionPct(Number(e.target.value))}
                    className="w-full accent-[#557c26] dark:accent-[#c4f36b] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span className="text-slate-700 dark:text-slate-200">Redução de Corretivas (via Preventiva)</span>
                    <span className="font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
                      -{simMaintReductionPct}% ({formatCurrencyBrl(simulation.maintSavings)}/mês)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    value={simMaintReductionPct}
                    onChange={(e) => setSimMaintReductionPct(Number(e.target.value))}
                    className="w-full accent-[#557c26] dark:accent-[#c4f36b] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span className="text-slate-700 dark:text-slate-200">Otimização de Vida Útil de Pneus</span>
                    <span className="font-extrabold text-[#557c26] dark:text-[#c4f36b] tabular-nums">
                      -{simTireReductionPct}% ({formatCurrencyBrl(simulation.tireSavings)}/mês)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={20}
                    value={simTireReductionPct}
                    onChange={(e) => setSimTireReductionPct(Number(e.target.value))}
                    className="w-full accent-[#557c26] dark:accent-[#c4f36b] cursor-pointer"
                  />
                </div>
              </div>
            </div>

            {/* Resultado Projetado */}
            <div className="mt-5 rounded-2xl bg-[#17221c] p-4 text-white shadow-lg dark:border dark:border-[#c4f36b]/30">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>Economia Mensal Projetada</span>
                <span className="font-bold text-white tabular-nums">
                  {formatCurrencyBrl(simulation.monthlySavings)}/mês
                </span>
              </div>
              <div className="mt-2 pt-2 border-t border-white/10 flex items-end justify-between">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#c4f36b]">
                    ECONOMIA ANUAL ESTIMADA (12 MESES)
                  </span>
                  <p className="text-2xl font-extrabold text-[#c4f36b] tabular-nums">
                    {formatCurrencyBrl(simulation.annualSavings)}
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 block">Novo CPK</span>
                  <span className="text-sm font-extrabold text-white tabular-nums">
                    {formatCurrencyBrl(simulation.projectedCpk)}/km
                  </span>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Tabela Detalhada de TCO por Veículo */}
        <section className="rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-fleet-border dark:bg-fleet-surface overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-4 dark:border-fleet-border">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              Matriz Detalhada de Rentabilidade & TCO por Ativo
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Ranking ordenado pelo maior custo total acumulado na operação
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[54rem] text-left text-xs">
              <thead className="bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:bg-fleet-base dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3">Ativo / Placa</th>
                  <th className="px-4 py-3 text-right">KM Monitorado</th>
                  <th className="px-4 py-3 text-right">Combustível</th>
                  <th className="px-4 py-3 text-right">Manutenção (OS)</th>
                  <th className="px-4 py-3 text-right">Provisão Pneus</th>
                  <th className="px-4 py-3 text-right">OPEX Total</th>
                  <th className="px-4 py-3 text-right">Custo / KM</th>
                  <th className="px-5 py-3 text-right">Eficiência</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-fleet-border">
                {tcoRows.map((row) => {
                  const ratio =
                    row.costPerKmCents !== null && totals.avgCostPerKmCents > 0
                      ? row.costPerKmCents / totals.avgCostPerKmCents
                      : null;
                  const badge =
                    ratio === null
                      ? { label: "Sem KM", cls: "bg-slate-100 text-slate-600 dark:bg-fleet-base dark:text-slate-400" }
                      : ratio > 1.25
                        ? { label: "Custo Elevado", cls: "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300" }
                        : ratio > 0.9
                          ? { label: "Na Média", cls: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300" }
                          : { label: "Alta Eficiência", cls: "bg-[#c4f36b]/25 text-[#3d5a1c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]" };

                  return (
                    <tr key={row.vehicle.id} className="hover:bg-slate-50/70 dark:hover:bg-fleet-raised/40">
                      <td className="px-5 py-3.5">
                        <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                          {row.vehicle.plate}
                        </span>
                        <span className="block text-[11px] text-slate-400">
                          {row.vehicle.make} {row.vehicle.model} ({row.vehicle.year})
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-slate-600 dark:text-slate-300">
                        {row.kmTracked > 0 ? `${row.kmTracked.toLocaleString("pt-BR")} km` : "—"}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums font-semibold text-amber-700 dark:text-amber-400">
                        {formatCurrencyBrl(row.fuelCents)}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums font-semibold text-blue-700 dark:text-blue-400">
                        {formatCurrencyBrl(row.maintenanceCents)}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-slate-600 dark:text-slate-300">
                        {formatCurrencyBrl(row.tireReserveCents)}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums font-extrabold text-slate-900 dark:text-white">
                        {formatCurrencyBrl(row.totalCents)}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums font-extrabold text-[#557c26] dark:text-[#c4f36b]">
                        {row.costPerKmCents !== null ? `${formatCurrencyBrl(row.costPerKmCents)}/km` : "—"}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </section>
    </FleetAppShell>
  );
}
