import { useEffect, useRef, useState, type PropsWithChildren, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { Icon } from "../../components/Icon";
import { logout } from "../auth/api";
import { useCurrentUser } from "../auth/useCurrentUser";
import type { VehicleStatusCounts } from "../vehicles/types";
import { FleetNavigation, type FleetNavigationSection } from "./FleetNavigation";
import { CommandPalette } from "./CommandPalette";
import { NotificationBell } from "./NotificationBell";
import { useTheme } from "../../lib/theme";
import { Button } from "../../components/ui/button";
import { AmbientBackground } from "../../components/AmbientBackground";

export function FleetAppShell({
  active,
  title,
  breadcrumb,
  headerActions,
  statusCounts,
  sidebarFooter,
  children,
}: PropsWithChildren<{
  active: FleetNavigationSection;
  title: string;
  breadcrumb?: string;
  headerActions?: ReactNode;
  statusCounts?: VehicleStatusCounts;
  sidebarFooter?: ReactNode;
}>) {
  const { user } = useCurrentUser();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const mobileDetailsRef = useRef<HTMLDetailsElement>(null);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [apiOnline, setApiOnline] = useState<boolean>(true);
  const [isCollapsed, setIsCollapsed] = useState(() => {
    return localStorage.getItem("fleetmonitor_sidebar_collapsed") === "true";
  });

  // Fecha o menu mobile automaticamente ao mudar de rota/aba
  useEffect(() => {
    if (mobileDetailsRef.current) {
      mobileDetailsRef.current.open = false;
    }
  }, [location.pathname, location.search]);

  // Verifica saúde real da API
  useEffect(() => {
    let active = true;
    fetch("/api/health")
      .then((res) => {
        if (active) setApiOnline(res.ok);
      })
      .catch(() => {
        if (active) setApiOnline(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function toggleCollapse() {
    setIsCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("fleetmonitor_sidebar_collapsed", String(next));
      return next;
    });
  }

  async function handleLogout() {
    if (isLoggingOut) return;
    setLogoutError(null);
    setIsLoggingOut(true);
    try {
      await logout();
    } catch {
      setLogoutError("Não foi possível encerrar a sessão. Tente novamente.");
      setIsLoggingOut(false);
    }
  }

  return (
    <div className="relative min-h-screen bg-slate-50 text-slate-800 transition-colors dark:bg-fleet-canvas dark:text-slate-100">
      <AmbientBackground />

      {/* Menu Lateral Fixo no Desktop (Fixed Sidebar) */}
      <aside
        className={`hidden lg:flex lg:flex-col fixed top-0 left-0 bottom-0 z-30 ${
          isCollapsed ? "w-[76px]" : "w-[260px]"
        } border-r border-slate-200/80 bg-white/95 dark:border-fleet-border dark:bg-fleet-surface/95 backdrop-blur-md px-3.5 py-4 shadow-xs transition-[width] duration-200`}
      >
        {/* Topo: Logo & Botão de Recolher */}
        <div className="shrink-0 pb-2">
          <div className={`flex items-center ${isCollapsed ? "justify-center" : "justify-between px-1"}`}>
            <Link to="/app/overview" className="flex items-center gap-2.5 group" aria-label="FleetMonitor, início">
              <span className="flex size-9.5 shrink-0 items-center justify-center rounded-xl bg-[#c4f36b] text-[#17221c] shadow-md shadow-[#c4f36b]/25 transition-transform group-hover:scale-105">
                <Icon name="fleet" className="size-5" />
              </span>
              {!isCollapsed && (
                <div className="flex flex-col">
                  <span className="text-base font-extrabold tracking-tight leading-none text-slate-900 dark:text-white">
                    fleet<span className="text-[#598424] dark:text-[#c4f36b]">monitor</span>
                  </span>
                  <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 tracking-widest mt-1 uppercase">SISTEMA ERP SaaS</span>
                </div>
              )}
            </Link>
            {!isCollapsed && (
              <button
                type="button"
                onClick={toggleCollapse}
                title="Recolher menu lateral"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-fleet-highlight dark:hover:text-slate-200 transition-colors"
              >
                <Icon name="chevronLeft" className="size-4" />
              </button>
            )}
          </div>

          {isCollapsed && (
            <div className="mt-2 flex justify-center">
              <button
                type="button"
                onClick={toggleCollapse}
                title="Expandir menu lateral"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-fleet-highlight dark:hover:text-slate-200 transition-colors"
              >
                <Icon name="chevronRight" className="size-4" />
              </button>
            </div>
          )}
        </div>

        {/* Navegação Central com Rolagem Independente Suave */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden pr-1 py-1">
          <FleetNavigation active={active} statusCounts={statusCounts} isCollapsed={isCollapsed} />
        </div>

        {/* Rodapé do Menu: Status e Avisos */}
        <div className="shrink-0 pt-3 border-t border-slate-200/70 dark:border-fleet-border/70 space-y-2.5">
          {!isCollapsed && (
            <div className="rounded-xl border border-slate-200/80 bg-white/70 dark:border-fleet-border dark:bg-fleet-base/40 backdrop-blur-sm p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  <span className="relative flex size-2">
                    <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${apiOnline ? "bg-[#c4f36b]" : "bg-amber-400"}`}></span>
                    <span className={`relative inline-flex rounded-full size-2 ${apiOnline ? "bg-[#84ad45] dark:bg-[#c4f36b]" : "bg-amber-500"}`}></span>
                  </span>
                  Status da API
                </span>
                <span className={`text-[10px] font-bold ${apiOnline ? "text-[#557c26] dark:text-[#c4f36b]" : "text-amber-600 dark:text-amber-400"}`}>
                  {apiOnline ? "Online" : "Instável"}
                </span>
              </div>
              <p className="mt-1 text-[10px] text-slate-400 dark:text-slate-500">
                FleetEngine v2.4 • {apiOnline ? "Serviço Operacional" : "Reconectando..."}
              </p>
            </div>
          )}

          {!isCollapsed && user?.readOnly && (
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 text-xs text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-300">
              <p className="font-semibold flex items-center gap-1.5">
                <Icon name="shield" className="size-3.5 text-amber-600 dark:text-amber-400" />
                Modo Demonstração
              </p>
              <p className="mt-1 text-[11px] leading-relaxed opacity-90">
                Consulta de dados. Edições desabilitadas.
              </p>
            </div>
          )}
          {!isCollapsed && sidebarFooter}
        </div>
      </aside>

      {/* Conteúdo Principal da Aplicação */}
      <div
        className={`relative z-10 min-h-screen min-w-0 flex flex-col ${
          isCollapsed ? "lg:pl-[76px]" : "lg:pl-[260px]"
        } transition-[padding-left] duration-200`}
      >
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200/80 bg-white/85 px-5 backdrop-blur-md dark:border-fleet-border dark:bg-fleet-surface/85 sm:px-8 lg:px-10 transition-colors">
          <Link to="/app/overview" className="flex items-center gap-2 lg:hidden" aria-label="FleetMonitor, início">
            <span className="flex size-8 items-center justify-center rounded-lg bg-[#c4f36b] text-[#17221c] shadow-xs">
              <Icon name="fleet" className="size-4.5" />
            </span>
            <span className="font-bold tracking-tight text-sm text-slate-900 dark:text-white">
              fleet<span className="text-[#598424] dark:text-[#c4f36b]">monitor</span>
            </span>
          </Link>

          <div className="hidden items-center gap-2 text-xs text-slate-500 dark:text-slate-400 lg:flex">
            <span className="font-medium text-slate-400 dark:text-slate-500">{breadcrumb ?? "Gestão de Frotas"}</span>
            <span className="text-slate-300 dark:text-slate-600">/</span>
            <span className="font-bold text-slate-900 dark:text-slate-100 text-sm tracking-tight">{title}</span>
          </div>

          <div className="flex items-center gap-2.5">
            <CommandPalette />
            {headerActions}
            <NotificationBell />

            <div className="hidden h-5 w-px bg-slate-200 dark:bg-fleet-border sm:block" />

            {user && (
              <div className="hidden text-right sm:block">
                <p className="text-xs font-bold leading-tight text-slate-800 dark:text-slate-100">{user.companyName}</p>
                <p className="text-[11px] text-slate-400 dark:text-slate-400 font-mono">
                  {user.readOnly ? "Acesso somente leitura" : user.email}
                </p>
              </div>
            )}
            <span className="flex size-9 items-center justify-center rounded-xl bg-[#eaf4db] border border-[#c4f36b]/40 text-xs font-bold text-[#3d5a1c] dark:bg-[#c4f36b]/20 dark:border-[#c4f36b]/40 dark:text-[#c4f36b] shadow-xs">
              {(user?.companyName.trim().slice(0, 1).toUpperCase()) || "F"}
            </span>

            <div className="h-5 w-px bg-slate-200 dark:bg-fleet-border mx-0.5" />

            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              aria-label={`Ativar tema ${theme === "dark" ? "claro" : "escuro"}`}
              className="size-8.5 rounded-xl border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-fleet-border dark:text-slate-300 dark:hover:bg-fleet-raised dark:hover:text-white transition-all"
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} className="size-4" />
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isLoggingOut}
              onClick={handleLogout}
              aria-label="Sair do sistema"
              className="h-8.5 gap-1.5 rounded-xl border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-red-50 hover:border-red-200 hover:text-red-700 disabled:opacity-60 dark:border-fleet-border dark:text-slate-300 dark:hover:bg-red-950/30 dark:hover:border-red-900/50 dark:hover:text-red-400 transition-all"
            >
              <Icon name="logout" className="size-3.5" />
              <span className="hidden sm:inline">{isLoggingOut ? "Saindo..." : "Sair"}</span>
            </Button>
          </div>
        </header>

        <div className="border-b border-slate-200/80 bg-white px-5 py-2.5 dark:border-fleet-border dark:bg-fleet-surface lg:hidden">
          <details ref={mobileDetailsRef} className="group">
            <summary className="flex cursor-pointer items-center justify-between rounded-lg py-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span>Navegação & Módulos</span>
              <span className="text-[11px] text-slate-400">Toque para expandir</span>
            </summary>
            <FleetNavigation active={active} statusCounts={statusCounts} />
          </details>
        </div>

        {logoutError && (
          <p role="alert" className="mx-5 mt-4 rounded-xl bg-red-50 px-4 py-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300 sm:mx-8 lg:mx-10">
            {logoutError}
          </p>
        )}

        <div className="flex-1">
          {children}
        </div>
      </div>
    </div>
  );
}
