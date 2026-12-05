import { Button } from "@/components/ui/button";
import { Icon, type IconName } from "../../components/Icon";
import { vehicleStatusLabels, type Vehicle, type VehicleStatus } from "./types";
import { Card } from "../../components/ui/card";

export function DashboardStat({
  label,
  value,
  icon,
  detail,
  tone = "green",
  className,
}: {
  label: string;
  value: number;
  icon: IconName;
  detail: string;
  tone?: "green" | "amber" | "slate";
  className?: string;
}) {
  const toneClass = {
    green: "bg-[#c4f36b]/15 text-[#3d5a1c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]",
    amber: "bg-amber-500/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400",
    slate: "bg-slate-100 text-slate-600 dark:bg-fleet-highlight dark:text-slate-300",
  }[tone];

  return (
    <div className={`rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-fleet-border dark:bg-fleet-surface shadow-xs transition-all hover:shadow-md ${className ?? ""}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">{label}</p>
          <p className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">{value}</p>
        </div>
        <span className={`flex size-10 items-center justify-center rounded-xl ${toneClass}`}>
          <Icon name={icon} className="size-5" />
        </span>
      </div>
      <p className="mt-2 text-xs text-slate-400 dark:text-slate-400">{detail}</p>
    </div>
  );
}

export function VehicleStatusBadge({ status }: { status: VehicleStatus }) {
  const colorClasses: Record<VehicleStatus, string> = {
    operational: "bg-[#c4f36b]/15 text-[#3d5a1c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b] border border-[#84ad45]/30 dark:border-[#c4f36b]/30",
    in_operation: "bg-[#84ad45]/15 text-[#335619] dark:bg-[#84ad45]/20 dark:text-[#c4f36b] border border-[#84ad45]/30",
    stopped: "bg-slate-100 text-slate-700 dark:bg-fleet-highlight dark:text-slate-300 border border-slate-200 dark:border-fleet-border",
    maintenance: "bg-amber-500/10 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300 border border-amber-500/20",
    waiting_part: "bg-orange-500/10 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300 border border-orange-500/20",
    waiting_service: "bg-yellow-500/10 text-yellow-700 dark:bg-yellow-500/20 dark:text-yellow-300 border border-yellow-500/20",
    maintenance_completed: "bg-[#c4f36b]/15 text-[#3d5a1c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b] border border-[#84ad45]/30 dark:border-[#c4f36b]/30",
    inactive: "bg-slate-100 text-slate-500 dark:bg-fleet-highlight dark:text-slate-400 border border-slate-200 dark:border-fleet-border",
  };
  const colorClass = colorClasses[status];

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${colorClass}`}>
      <span className="size-1.5 rounded-full bg-current" />
      {vehicleStatusLabels[status]}
    </span>
  );
}

export function VehicleActions({
  vehicle,
  onEdit,
  onDelete,
  onSendToMaintenance,
  maintenancePending = false,
}: {
  vehicle: Vehicle;
  onEdit: (vehicle: Vehicle) => void;
  onDelete: (vehicle: Vehicle) => void;
  onSendToMaintenance: (vehicle: Vehicle) => void;
  maintenancePending?: boolean;
}) {
  const canSendToMaintenance = [
    "operational",
    "in_operation",
    "stopped",
    "maintenance_completed",
  ].includes(vehicle.status);

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {canSendToMaintenance && (
        <Button
          variant="unstyled"
          size="auto"
          type="button"
          onClick={() => onSendToMaintenance(vehicle)}
          disabled={maintenancePending}
          aria-label={`Enviar ${vehicle.plate} para manutenção`}
          className="rounded-lg border border-[#eadbb8] px-3 py-1.5 text-xs font-medium text-[#8d6a25] transition hover:bg-[#fbf2df] disabled:cursor-wait disabled:opacity-60 dark:border-[#5b4b2d] dark:text-[#e5c16c] dark:hover:bg-[#3a3020]"
        >
          {maintenancePending ? "Atualizando..." : "Enviar à manutenção"}
        </Button>
      )}
      <Button variant="unstyled" size="auto"
        type="button"
        onClick={() => onEdit(vehicle)}
        className="rounded-lg border border-[#e1e7df] px-3 py-1.5 text-xs font-medium text-[#526056] transition hover:bg-[#f3f3f3] dark:border-fleet-input-border dark:text-[#d9e1da] dark:hover:bg-fleet-highlight"
      >
        Editar
      </Button>
      <Button variant="unstyled" size="auto"
        type="button"
        onClick={() => onDelete(vehicle)}
        className="rounded-lg border border-[#f0dada] px-3 py-1.5 text-xs font-medium text-[#a34848] transition hover:bg-[#fff4f4] dark:border-[#573838] dark:text-[#f2aaaa] dark:hover:bg-[#352323]"
      >
        Remover
      </Button>
    </div>
  );
}
