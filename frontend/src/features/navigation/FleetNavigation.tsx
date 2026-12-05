import { Icon, type IconName } from "../../components/Icon";
import { Link } from "react-router-dom";
import type { VehicleStatusCounts } from "../vehicles/types";

export type FleetNavigationSection =
  | "overview"
  | "vehicles"
  | "costs"
  | "fuel"
  | "trips"
  | "maintenance"
  | "service_orders"
  | "preventive"
  | "checklists"
  | "tires"
  | "drivers"
  | "exports"
  | "assistant";

type NavItem = {
  id: FleetNavigationSection;
  label: string;
  href: string;
  icon: IconName;
  badge?: (statusCounts?: VehicleStatusCounts) => number | undefined;
  subItems?: { id: FleetNavigationSection; label: string; href: string }[];
};

type NavGroup = {
  sectionTitle?: string;
  items: NavItem[];
};

const navGroups: NavGroup[] = [
  {
    sectionTitle: "PRINCIPAL",
    items: [
      { id: "overview", label: "Dashboard", href: "/app/overview", icon: "chart" },
      {
        id: "vehicles",
        label: "Veículos",
        href: "/app",
        icon: "fleet",
        badge: (counts) => (counts ? Object.values(counts).reduce((a, b) => a + b, 0) : undefined),
      },
    ],
  },
  {
    sectionTitle: "OPERAÇÕES & CAMPO",
    items: [
      { id: "fuel", label: "Abastecimentos", href: "/app/maintenance?tab=fuel", icon: "fuel" },
      { id: "trips", label: "Controle de Saída", href: "/app/trips", icon: "trip" },
      {
        id: "maintenance",
        label: "Manutenção",
        href: "/app/maintenance",
        icon: "maintenance",
        subItems: [
          { id: "service_orders", label: "Ordens de Serviço", href: "/app/maintenance?tab=maintenance" },
          { id: "preventive", label: "Preventivas (Kanban)", href: "/app/maintenance?tab=preventive" },
          { id: "checklists", label: "Checklists", href: "/app/maintenance?tab=checklists" },
        ],
      },
      { id: "tires", label: "Pneus", href: "/app/maintenance?tab=tires", icon: "tire" },
      { id: "drivers", label: "Motoristas", href: "/app/drivers", icon: "driver" },
    ],
  },
  {
    sectionTitle: "INTELIGÊNCIA & DADOS",
    items: [
      { id: "costs", label: "Financeiro & TCO", href: "/app/costs", icon: "chart" },
      { id: "exports", label: "Relatórios & Export", href: "/app/exports", icon: "download" },
      { id: "assistant", label: "Assistente IA", href: "/app/assistant", icon: "chat" },
    ],
  },
];

export function FleetNavigation({
  active,
  statusCounts,
  isCollapsed = false,
}: {
  active: FleetNavigationSection;
  statusCounts?: VehicleStatusCounts;
  isCollapsed?: boolean;
}) {
  return (
    <nav aria-label="Navegação da frota" className="mt-4 space-y-4">
      {navGroups.map((group, groupIndex) => (
        <div key={group.sectionTitle ?? groupIndex} className="space-y-1">
          {!isCollapsed && group.sectionTitle && (
            <p className="px-3 pb-1 text-[10px] font-bold tracking-wider text-slate-400 dark:text-slate-500 uppercase">
              {group.sectionTitle}
            </p>
          )}

          <div className="space-y-1">
            {group.items.map((item) => {
              const count = item.badge ? item.badge(statusCounts) : undefined;
              const isCurrentActive =
                active === item.id ||
                (item.subItems && item.subItems.some((sub) => sub.id === active));

              return (
                <div key={item.id} className="space-y-1">
                  <Link
                    to={item.href}
                    aria-current={isCurrentActive ? "page" : undefined}
                    title={isCollapsed ? item.label : undefined}
                    className={`group relative flex items-center ${
                      isCollapsed ? "justify-center px-2 py-2.5" : "gap-3 px-3 py-2"
                    } rounded-xl text-sm font-medium transition-all duration-200 ${
                      isCurrentActive
                        ? "bg-[#eaf4db] text-[#3d5a1c] border border-[#84ad45]/40 font-semibold shadow-xs dark:bg-[#c4f36b]/15 dark:text-[#c4f36b] dark:border-[#c4f36b]/30 dark:shadow-[0_0_15px_rgba(196,243,107,0.1)]"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-fleet-raised dark:hover:text-slate-100"
                    }`}
                  >
                    {isCurrentActive && (
                      <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-1 rounded-r-full bg-[#557c26] dark:bg-[#c4f36b] dark:shadow-[0_0_8px_#c4f36b]" />
                    )}
                    <Icon
                      name={item.icon}
                      className={`size-4.5 shrink-0 transition-transform duration-200 group-hover:scale-110 ${
                        isCurrentActive
                          ? "text-[#4f7523] dark:text-[#c4f36b]"
                          : "text-slate-400 group-hover:text-slate-700 dark:text-slate-500 dark:group-hover:text-slate-200"
                      }`}
                    />
                    {!isCollapsed && (
                      <>
                        <span className="flex-1 truncate">{item.label}</span>
                        {count !== undefined && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                              isCurrentActive
                                ? "bg-[#3d5a1c]/10 text-[#3d5a1c] dark:bg-[#c4f36b]/25 dark:text-[#c4f36b]"
                                : "bg-slate-100 text-slate-600 dark:bg-fleet-highlight dark:text-slate-400"
                            }`}
                          >
                            {count}
                          </span>
                        )}
                      </>
                    )}
                  </Link>

                  {/* Sub-itens quando expandido e na seção de manutenção */}
                  {!isCollapsed && item.subItems && (isCurrentActive || active === "maintenance") && (
                    <div className="ml-7 space-y-0.5 border-l-2 border-slate-200 pl-2.5 dark:border-fleet-border">
                      {item.subItems.map((sub) => {
                        const isSubActive = active === sub.id;
                        return (
                          <Link
                            key={sub.id}
                            to={sub.href}
                            className={`block rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                              isSubActive
                                ? "text-[#3d5a1c] dark:text-[#c4f36b] bg-[#c4f36b]/15 font-semibold"
                                : "text-slate-500 hover:text-slate-900 hover:bg-slate-100/60 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-fleet-raised/50"
                            }`}
                          >
                            {sub.label}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
