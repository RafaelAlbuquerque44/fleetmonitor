import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../../components/Icon";
import { listLicenseAlerts } from "../drivers/api";
import { listMaintenanceRecords, listTires } from "../fleet-records/api";
import { standardTireLifeKm } from "../fleet-records/analytics";
import { formatOsCode } from "../fleet-records/service-order-meta";
import { getPreventiveMaintenance } from "../maintenance/api";

type LiveNotification = {
  id: string;
  severity: "critical" | "warning" | "info";
  title: string;
  detail: string;
  href: string;
};

function todayIso(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

function daysDiff(isoDate: string): number {
  const a = Date.parse(`${todayIso()}T00:00:00Z`);
  const b = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`);
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

const DISMISSED_STORAGE_KEY = "fleetmonitor:dismissed-notifications";

function loadDismissedIds(): string[] {
  try {
    const raw = window.sessionStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<LiveNotification[]>([]);
  const [dismissedIds, setDismissedIds] = useState<string[]>(loadDismissedIds);
  const containerRef = useRef<HTMLDivElement>(null);

  function markAllRead() {
    const ids = items.map((i) => i.id);
    setDismissedIds(ids);
    try {
      window.sessionStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(ids));
    } catch {
      // ignora restrições de storage
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      getPreventiveMaintenance().catch(() => null),
      listMaintenanceRecords().catch(() => []),
      listLicenseAlerts().catch(() => []),
      listTires().catch(() => []),
    ]).then(([prev, osList, cnhAlerts, tires]) => {
      if (!active) return;
      const list: LiveNotification[] = [];

      // 1. Preventivas vencidas ou em até 7 dias
      for (const plan of prev?.plans ?? []) {
        const diff = daysDiff(plan.nextServiceAt);
        if (diff < 0) {
          list.push({
            id: `prev-${plan.id}`,
            severity: "critical",
            title: `Revisão vencida · ${plan.vehiclePlate}`,
            detail: `Atrasada há ${Math.abs(diff)} dia(s). Clique para resolver no Kanban.`,
            href: "/app/maintenance?tab=preventive",
          });
        } else if (diff <= 7) {
          list.push({
            id: `prev-soon-${plan.id}`,
            severity: "warning",
            title: `Revisão próxima · ${plan.vehiclePlate}`,
            detail: diff === 0 ? "Vence hoje." : `Vence em ${diff} dia(s).`,
            href: "/app/maintenance?tab=preventive",
          });
        }
      }

      // 2. OS com SLA vencido
      for (const os of osList) {
        if (os.status !== "completed" && os.dueAt && daysDiff(os.dueAt) < 0) {
          list.push({
            id: `os-${os.id}`,
            severity: "critical",
            title: `${formatOsCode(os.id)} com SLA vencido · ${os.vehiclePlate}`,
            detail: os.problem,
            href: `/app/maintenance?tab=maintenance&vehiclePlate=${os.vehiclePlate}`,
          });
        }
      }

      // 3. CNH vencida ou vencendo
      for (const cnh of cnhAlerts) {
        const diff = daysDiff(cnh.dueAt);
        list.push({
          id: `cnh-${cnh.id}`,
          severity: diff < 0 ? "critical" : "warning",
          title: diff < 0 ? `CNH vencida · ${cnh.name}` : `CNH vencendo · ${cnh.name}`,
          detail: `Validade: ${new Date(`${cnh.dueAt}T00:00:00`).toLocaleDateString("pt-BR")}`,
          href: "/app/drivers",
        });
      }

      // 4. Pneus críticos (>= 85% de 60.000 km)
      for (const tire of tires) {
        if (tire.removedAt !== null) continue;
        const pct = Math.round((tire.usageKm / standardTireLifeKm) * 100);
        if (pct >= 85) {
          list.push({
            id: `tire-${tire.id}`,
            severity: "warning",
            title: `Pneu em alerta (${pct}%) · ${tire.vehiclePlate}`,
            detail: `${tire.position} (${tire.brand}) com ${tire.usageKm.toLocaleString("pt-BR")} km.`,
            href: "/app/maintenance?tab=tires",
          });
        }
      }

      setItems(list);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    function onOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("mousedown", onOutsideClick);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onOutsideClick);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const unreadItems = items.filter((item) => !dismissedIds.includes(item.id));
  const criticalCount = unreadItems.filter((i) => i.severity === "critical").length;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Central de notificações"
        className="relative flex size-8.5 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-fleet-border dark:text-slate-300 dark:hover:bg-fleet-raised dark:hover:text-white"
      >
        <Icon name="bell" className="size-4" />
        {unreadItems.length > 0 && (
          <span
            className={`absolute -right-1 -top-1 flex min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-extrabold text-white shadow-xs ${
              criticalCount > 0 ? "bg-rose-600 animate-pulse" : "bg-amber-500"
            }`}
          >
            {unreadItems.length}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-fleet-border dark:bg-fleet-surface z-50">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-fleet-border">
            <div>
              <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">
                Central de Alertas Operacionais
              </h3>
              <p className="text-[10px] text-slate-400">
                {unreadItems.length} pendência(s) ativa(s) em tempo real
              </p>
            </div>
            {unreadItems.length > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="text-[11px] font-bold text-[#557c26] hover:underline dark:text-[#c4f36b]"
              >
                Marcar lidas
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-fleet-border">
            {unreadItems.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                <Icon name="checkCircle" className="mx-auto mb-1.5 size-6 text-[#557c26] dark:text-[#c4f36b]" />
                Tudo em dia! Nenhum alerta pendente.
              </div>
            ) : (
              unreadItems.map((item) => (
                <Link
                  key={item.id}
                  to={item.href}
                  onClick={() => setOpen(false)}
                  className="flex items-start gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-fleet-raised/60"
                >
                  <span
                    className={`mt-1 size-2 shrink-0 rounded-full ${
                      item.severity === "critical"
                        ? "bg-rose-500"
                        : item.severity === "warning"
                          ? "bg-amber-500"
                          : "bg-blue-500"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                      {item.detail}
                    </p>
                  </div>
                  <Icon name="chevronRight" className="size-3.5 shrink-0 text-slate-400 mt-1" />
                </Link>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
