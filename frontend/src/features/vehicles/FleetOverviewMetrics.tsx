import { Icon } from "../../components/Icon";
import type { FleetSummary, VehicleStatus } from "./types";
import type { FuelRecord, MaintenanceRecord } from "../fleet-records/api";
import { Card } from "../../components/ui/card";

const statusLabels: Record<VehicleStatus, string> = {
  operational: "Disponíveis",
  in_operation: "Em operação",
  stopped: "Parados",
  maintenance: "Em manutenção",
  waiting_part: "Aguardando peça",
  waiting_service: "Aguardando serviço",
  maintenance_completed: "Manutenção finalizada",
  inactive: "Inativos",
};

const statusColors: Record<VehicleStatus, string> = {
  operational: "#c4f36b",
  in_operation: "#84ad45",
  stopped: "#64748b",
  maintenance: "#f59e0b",
  waiting_part: "#f97316",
  waiting_service: "#eab308",
  maintenance_completed: "#719d54",
  inactive: "#94a3b8",
};

type CompositionItem = {
  label: string;
  count: number;
  color: string;
};

function CompositionChart({
  title,
  description,
  total,
  unit,
  items,
}: {
  title: string;
  description: string;
  total: number;
  unit: string;
  items: CompositionItem[];
}) {
  let end = 0;
  const segments = items.map((item) => {
    const start = end;
    end += total === 0 ? 0 : (item.count / total) * 100;
    return `${item.color} ${start}% ${end}%`;
  });
  const distribution = `conic-gradient(${segments.join(", ")})`;
  const chartDescription = items
    .map((item) => `${item.count} ${item.label.toLowerCase()}`)
    .join(", ");

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-fleet-border dark:bg-fleet-surface shadow-xs transition-all hover:shadow-md">
      <div>
        <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">{title}</h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{description}</p>
      </div>
      <div className="mt-5 flex flex-col items-center gap-6 sm:flex-row sm:justify-around">
        <div
          className="relative flex size-44 shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-fleet-border shadow-inner"
          style={total > 0 ? { background: distribution } : undefined}
          role="img"
          aria-label={`${title}: ${chartDescription}`}
        >
          <div className="flex size-30 flex-col items-center justify-center rounded-full bg-white dark:bg-fleet-surface shadow-xs">
            <span className="text-2xl font-extrabold text-slate-800 dark:text-white">{total}</span>
            <span className="mt-0.5 text-[11px] font-medium text-slate-400 dark:text-slate-400">{unit}</span>
          </div>
        </div>
        <div className="w-full space-y-3 sm:max-w-xs">
          {items.map((item) => {
            const percent = total ? Math.round((item.count / total) * 100) : 0;
            return (
              <div key={item.label}>
                <div className="flex items-center justify-between gap-4 text-xs">
                  <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <span className="size-2 rounded-full" style={{ backgroundColor: item.color }} />
                    {item.label}
                  </span>
                  <span className="font-semibold text-xs tabular-nums text-slate-800 dark:text-slate-200">
                    {item.count}{" "}
                    <span className="font-normal text-slate-400">({percent}%)</span>
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-fleet-base">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${percent}%`, backgroundColor: item.color }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function FleetOverviewMetrics({
  summary,
  fuelRecords = [],
  maintenanceRecords = [],
}: {
  summary: FleetSummary;
  fuelRecords?: FuelRecord[];
  maintenanceRecords?: MaintenanceRecord[];
}) {
  const counts = summary.statusCounts;
  const inService = counts.operational + counts.in_operation + counts.maintenance_completed;

  // Gastos totais com combustível e manutenção
  const totalFuelCostCents = fuelRecords.reduce((sum, r) => sum + r.amountCents, 0);
  const totalMaintenanceOS = maintenanceRecords.length;
  const completedOS = maintenanceRecords.filter((r) => r.status === "completed").length;
  const pendingOS = totalMaintenanceOS - completedOS;

  return (
    <div className="space-y-6">
      {/* Ordens de Serviço e Custos Operacionais */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-fleet-border dark:bg-fleet-surface shadow-xs transition-all hover:shadow-md">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-fleet-border">
          <div>
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
              Ordens de Serviço e Manutenção
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Taxa de resolução e atendimentos operacionais
            </p>
          </div>
          <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
            {totalMaintenanceOS} OS no total
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 text-center dark:border-fleet-border dark:bg-fleet-base">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">OS Concluídas</p>
            <p className="mt-1 text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {completedOS}
            </p>
            <p className="text-[10px] text-slate-400 mt-0.5">
              {totalMaintenanceOS > 0 ? Math.round((completedOS / totalMaintenanceOS) * 100) : 0}% resolvidas
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 text-center dark:border-fleet-border dark:bg-fleet-base">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">OS Pendentes</p>
            <p className="mt-1 text-2xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
              {pendingOS}
            </p>
            <p className="text-[10px] text-slate-400 mt-0.5">
              {totalMaintenanceOS > 0 ? Math.round((pendingOS / totalMaintenanceOS) * 100) : 0}% em aberto
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 text-center dark:border-fleet-border dark:bg-fleet-base">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Combustível Registrado</p>
            <p className="mt-1 text-2xl font-extrabold text-slate-800 dark:text-slate-100 tabular-nums">
              {(totalFuelCostCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
            </p>
            <p className="text-[10px] text-slate-400 mt-0.5">
              Total acumulado em abastecimentos
            </p>
          </div>
        </div>
      </section>

      {/* Gráficos de Composição Operacional */}
      <div className="grid gap-5 xl:grid-cols-2">
        <CompositionChart
          title="Status da Frota"
          description="Distribuição operacional dos veículos em tempo real"
          total={summary.totalVehicles}
          unit="veículos"
          items={(Object.keys(statusLabels) as VehicleStatus[]).map((status) => ({
            label: statusLabels[status],
            count: counts[status],
            color: statusColors[status],
          }))}
        />

        <CompositionChart
          title="Quadro de Motoristas"
          description="Situação cadastral dos condutores habilitados"
          total={summary.totalDrivers}
          unit="condutores"
          items={[
            {
              label: "Ativos e Disponíveis",
              count: summary.driverStatusCounts.active,
              color: statusColors.operational,
            },
            {
              label: "Inativos / Licença",
              count: summary.driverStatusCounts.inactive,
              color: statusColors.inactive,
            },
          ]}
        />
      </div>

      {/* Barra de Eficiência e Prontidão */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-fleet-border dark:bg-fleet-surface shadow-xs transition-all hover:shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
              Prontidão Operacional da Frota
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Percentual de veículos em condições imediatas de rodagem
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-2xl font-extrabold tracking-tight text-[#557c26] dark:text-[#c4f36b] tabular-nums">
              {summary.operationalRate}%
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              ({inService} de {summary.totalVehicles} aptos)
            </span>
          </div>
        </div>

        <div className="mt-3.5 h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-fleet-base">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#84ad45] to-[#c4f36b] transition-all duration-500"
            style={{ width: `${summary.operationalRate}%` }}
          />
        </div>
      </section>
    </div>
  );
}
