import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon, type IconName } from "../../components/Icon";
import { useTheme } from "../../lib/theme";
import { useCurrentUser } from "../auth/useCurrentUser";
import { listDrivers } from "../drivers/api";
import { listMaintenanceRecords } from "../fleet-records/api";
import { formatOsCode } from "../fleet-records/service-order-meta";
import { listVehicles } from "../vehicles/api";

type CommandItem = {
  id: string;
  group: "Navegação" | "Ações Rápidas" | "Veículos" | "Motoristas" | "Ordens de Serviço";
  title: string;
  subtitle: string;
  icon: IconName;
  keywords: string;
  onSelect: () => void;
};

export function CommandPalette() {
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const { theme, toggleTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [dynamicItems, setDynamicItems] = useState<CommandItem[]>([]);
  const [loadedDynamic, setLoadedDynamic] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Atalho global Ctrl+K / Cmd+K
  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((prev) => !prev);
      } else if (event.key === "Escape" && open) {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [open]);

  // Foco automático + carregamento sob demanda de entidades reais
  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIndex(0);
      return;
    }
    window.setTimeout(() => inputRef.current?.focus(), 20);

    if (loadedDynamic) return;
    let active = true;
    Promise.all([
      listVehicles(1, 50, "", "all").catch(() => ({ items: [] })),
      listDrivers(1, 50, "", "all").catch(() => ({ items: [] })),
      listMaintenanceRecords().catch(() => []),
    ]).then(([vRes, dRes, osList]) => {
      if (!active) return;
      const items: CommandItem[] = [
        ...vRes.items.map((v) => ({
          id: `veh-${v.id}`,
          group: "Veículos" as const,
          title: `${v.plate} · ${v.make} ${v.model}`,
          subtitle: `Ano ${v.year} · Abrir Ordens de Serviço da placa`,
          icon: "fleet" as IconName,
          keywords: `${v.plate} ${v.make} ${v.model} veiculo placa`,
          onSelect: () => navigate(`/app/maintenance?tab=maintenance&vehiclePlate=${v.plate}`),
        })),
        ...dRes.items.map((d) => ({
          id: `drv-${d.id}`,
          group: "Motoristas" as const,
          title: d.fullName,
          subtitle: `CNH Cat. ${d.licenseCategory} · Validade ${d.licenseExpiresAt}`,
          icon: "driver" as IconName,
          keywords: `${d.fullName} ${d.licenseNumber} motorista cnh`,
          onSelect: () => navigate("/app/drivers"),
        })),
        ...osList.slice(0, 12).map((os) => ({
          id: `os-${os.id}`,
          group: "Ordens de Serviço" as const,
          title: `${formatOsCode(os.id)} · ${os.vehiclePlate}`,
          subtitle: os.problem,
          icon: "clipboard" as IconName,
          keywords: `${formatOsCode(os.id)} ${os.vehiclePlate} ${os.problem} ${os.responsible} os manutencao`,
          onSelect: () => navigate(`/app/maintenance?tab=maintenance&vehiclePlate=${os.vehiclePlate}`),
        })),
      ];
      setDynamicItems(items);
      setLoadedDynamic(true);
    });
    return () => {
      active = false;
    };
  }, [open, loadedDynamic, navigate]);

  const staticItems = useMemo<CommandItem[]>(
    () => [
      {
        id: "nav-overview",
        group: "Navegação",
        title: "Dashboard & Saúde da Frota",
        subtitle: "Indicadores executivos, Health Score e Modo TV",
        icon: "chart",
        keywords: "dashboard inicio overview saude tv",
        onSelect: () => navigate("/app/overview"),
      },
      {
        id: "nav-costs",
        group: "Navegação",
        title: "Financeiro & TCO",
        subtitle: "Custo por KM, orçamento mensal e simulador de economia",
        icon: "chart",
        keywords: "financeiro custos tco opex simulador economia dinheiro",
        onSelect: () => navigate("/app/costs"),
      },
      {
        id: "nav-vehicles",
        group: "Navegação",
        title: "Veículos da Frota",
        subtitle: "Cadastro, filtros e ficha técnica 360°",
        icon: "fleet",
        keywords: "veiculos frota caminhoes carros cadastro",
        onSelect: () => navigate("/app"),
      },
      {
        id: "nav-trips",
        group: "Navegação",
        title: "Controle de Saída & Retorno",
        subtitle: "Despacho de viagens e controle de hodômetro",
        icon: "trip",
        keywords: "saidas retornos viagens despacho",
        onSelect: () => navigate("/app/trips"),
      },
      {
        id: "nav-preventive",
        group: "Navegação",
        title: "Manutenção Preventiva (Kanban)",
        subtitle: "Quadro interativo Drag & Drop de revisões",
        icon: "calendar",
        keywords: "manutencao preventiva kanban revisao lembrete",
        onSelect: () => navigate("/app/maintenance?tab=preventive"),
      },
      {
        id: "nav-os",
        group: "Navegação",
        title: "Central de Ordens de Serviço (OS)",
        subtitle: "Kanban de OS, orçamento de peças/M.O. e ficha PDF",
        icon: "clipboard",
        keywords: "ordens servico os oficina pecas",
        onSelect: () => navigate("/app/maintenance?tab=maintenance"),
      },
      {
        id: "nav-fuel",
        group: "Navegação",
        title: "Abastecimentos & Consumo",
        subtitle: "Registro de combustível e rendimento km/L",
        icon: "fuel",
        keywords: "abastecimentos combustivel diesel gasolina",
        onSelect: () => navigate("/app/maintenance?tab=fuel"),
      },
      {
        id: "nav-tires",
        group: "Navegação",
        title: "Controle de Pneus",
        subtitle: "Vida útil, rodízios e desgaste por posição",
        icon: "tire",
        keywords: "pneus desgaste rodizio",
        onSelect: () => navigate("/app/maintenance?tab=tires"),
      },
      {
        id: "nav-checklists",
        group: "Navegação",
        title: "Checklists de Inspeção",
        subtitle: "Inspeção pré-saída com abertura automática de OS",
        icon: "checkSquare",
        keywords: "checklists inspecao vistoria",
        onSelect: () => navigate("/app/maintenance?tab=checklists"),
      },
      {
        id: "nav-drivers",
        group: "Navegação",
        title: "Motoristas & CNH",
        subtitle: "Condutores habilitados e auditoria de validade",
        icon: "driver",
        keywords: "motoristas condutores cnh",
        onSelect: () => navigate("/app/drivers"),
      },
      {
        id: "nav-exports",
        group: "Navegação",
        title: "Relatórios & Exportação",
        subtitle: "Download em CSV, Excel (XLSX) e PDF corporativo",
        icon: "download",
        keywords: "relatorios exportar pdf excel csv",
        onSelect: () => navigate("/app/exports"),
      },
      {
        id: "nav-assistant",
        group: "Navegação",
        title: "Assistente FleetAI (Dados Reais)",
        subtitle: "Consulte a IA sobre placas, alertas e custos reais",
        icon: "chat",
        keywords: "assistente ia chat inteligencia artificial",
        onSelect: () => navigate("/app/assistant"),
      },
      ...(!user?.readOnly
        ? [
            {
              id: "act-new-os",
              group: "Ações Rápidas" as const,
              title: "Emitir Nova Ordem de Serviço",
              subtitle: "Abre diretamente o modal de criação de OS",
              icon: "plus" as IconName,
              keywords: "nova ordem servico abrir os criar",
              onSelect: () => navigate("/app/maintenance?tab=maintenance&openNewOs=1"),
            },
          ]
        : []),
      {
        id: "act-theme",
        group: "Ações Rápidas",
        title: `Alternar para Tema ${theme === "dark" ? "Claro" : "Escuro"}`,
        subtitle: "Muda imediatamente a aparência do sistema",
        icon: theme === "dark" ? "sun" : "moon",
        keywords: "tema escuro claro dark light",
        onSelect: () => toggleTheme(),
      },
    ],
    [navigate, theme, toggleTheme, user?.readOnly],
  );

  const results = useMemo(() => {
    const all = [...staticItems, ...dynamicItems];
    const q = query.trim().toLowerCase();
    if (!q) return staticItems.slice(0, 10);
    return all
      .filter((item) =>
        `${item.title} ${item.subtitle} ${item.keywords} ${item.group}`.toLowerCase().includes(q),
      )
      .slice(0, 12);
  }, [staticItems, dynamicItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  function runSelected(item: CommandItem | undefined) {
    if (!item) return;
    setOpen(false);
    item.onSelect();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="hidden md:inline-flex h-8.5 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-xs text-slate-500 transition hover:border-[#84ad45] hover:bg-white hover:text-slate-800 dark:border-fleet-border dark:bg-fleet-base/80 dark:text-slate-400 dark:hover:border-[#c4f36b]/50 dark:hover:bg-fleet-raised dark:hover:text-slate-200"
        title="Busca global e comandos rápidos (Ctrl + K)"
      >
        <Icon name="search" className="size-3.5" />
        <span>Buscar placa, OS ou ação...</span>
        <kbd className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-500 dark:border-fleet-border dark:bg-fleet-surface dark:text-slate-300">
          Ctrl K
        </kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[12vh] backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Paleta de comandos FleetMonitor"
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-fleet-border dark:bg-fleet-surface"
          >
            <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3.5 dark:border-fleet-border">
              <Icon name="search" className="size-4.5 text-[#557c26] dark:text-[#c4f36b]" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActiveIndex((i) => Math.min(results.length - 1, i + 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActiveIndex((i) => Math.max(0, i - 1));
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    runSelected(results[activeIndex]);
                  }
                }}
                placeholder="Digite uma placa (ex: BRA2E19), motorista, OS ou comando..."
                className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 outline-none dark:text-white"
              />
              <kbd className="rounded-md border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 dark:border-fleet-border">
                ESC
              </kbd>
            </div>

            <div className="max-h-80 overflow-y-auto p-2">
              {results.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">
                  Nenhum resultado encontrado para &ldquo;{query}&rdquo;.
                </p>
              ) : (
                <ul className="space-y-1">
                  {results.map((item, idx) => {
                    const isFocused = idx === activeIndex;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => runSelected(item)}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                            isFocused
                              ? "bg-[#c4f36b]/20 text-slate-900 dark:bg-[#c4f36b]/15 dark:text-white"
                              : "text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-fleet-raised/60"
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${
                                isFocused
                                  ? "bg-[#557c26] text-white dark:bg-[#c4f36b] dark:text-[#17221c]"
                                  : "bg-slate-100 text-slate-500 dark:bg-fleet-base dark:text-slate-400"
                              }`}
                            >
                              <Icon name={item.icon} className="size-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold">{item.title}</p>
                              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                                {item.subtitle}
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-fleet-base dark:text-slate-400">
                            {item.group}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-4 py-2 text-[10px] text-slate-400 dark:border-fleet-border dark:bg-fleet-base/70">
              <span>Use ↑ ↓ para navegar e Enter para abrir</span>
              <span className="font-bold text-[#557c26] dark:text-[#c4f36b]">FleetMonitor Command</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
