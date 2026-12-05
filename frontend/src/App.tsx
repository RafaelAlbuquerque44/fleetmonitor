import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { CurrentUserProvider, useCurrentUser } from "./features/auth/useCurrentUser";

const DashboardPage = lazy(() =>
  import("./pages/DashboardPage").then((module) => ({ default: module.DashboardPage })),
);
const DriversPage = lazy(() =>
  import("./pages/DriversPage").then((module) => ({ default: module.DriversPage })),
);
const FleetOverviewPage = lazy(() =>
  import("./pages/FleetOverviewPage").then((module) => ({
    default: module.FleetOverviewPage,
  })),
);
const LandingPage = lazy(() =>
  import("./pages/LandingPage").then((module) => ({ default: module.LandingPage })),
);
const LoginPage = lazy(() =>
  import("./pages/LoginPage").then((module) => ({ default: module.LoginPage })),
);
const ExportsPage = lazy(() =>
  import("./pages/ExportsPage").then((module) => ({ default: module.ExportsPage })),
);
const AssistantPage = lazy(() =>
  import("./pages/AssistantPage").then((module) => ({ default: module.AssistantPage })),
);
const MaintenancePage = lazy(() =>
  import("./pages/MaintenancePage").then((module) => ({ default: module.MaintenancePage })),
);
const TripsPage = lazy(() =>
  import("./pages/TripsPage").then((module) => ({ default: module.TripsPage })),
);
const CostsPage = lazy(() =>
  import("./pages/CostsPage").then((module) => ({ default: module.CostsPage })),
);

function AuthenticatedRoute({ children }: { children: ReactNode }) {
  const { user, isLoading, error } = useCurrentUser();

  if (isLoading) {
    return (
      <main
        className="flex min-h-screen items-center justify-center bg-[#f7f8f5] text-[#526056] dark:bg-fleet-canvas dark:text-[#d9e1da]"
        aria-busy="true"
      >
        <p role="status">Validando sua sessão...</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#f7f8f5] px-5 text-center text-[#526056] dark:bg-fleet-canvas dark:text-[#d9e1da]">
        <p role="alert">
          {error ?? "Sua sessão não está autenticada. Entre para acessar a plataforma."}
        </p>
        <a
          href="/login"
          className="rounded-full bg-[#17221c] px-5 py-2.5 text-sm font-semibold text-white dark:bg-[#c4f36b] dark:text-[#17221c]"
        >
          Ir para o login
        </a>
      </main>
    );
  }

  return children;
}

function protect(page: ReactNode) {
  return <AuthenticatedRoute>{page}</AuthenticatedRoute>;
}

function AppRoutes() {
  return (
    <Suspense
      fallback={
        <main
          className="flex min-h-screen items-center justify-center bg-[#f7f8f5] text-[#526056] dark:bg-fleet-canvas dark:text-[#d9e1da]"
          role="status"
        >
          Carregando página...
        </main>
      }
    >
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/app" element={protect(<DashboardPage />)} />
        <Route path="/app/drivers" element={protect(<DriversPage />)} />
        <Route path="/app/overview" element={protect(<FleetOverviewPage />)} />
        <Route path="/app/trips" element={protect(<TripsPage />)} />
        <Route path="/app/maintenance" element={protect(<MaintenancePage />)} />
        <Route path="/app/costs" element={protect(<CostsPage />)} />
        <Route path="/app/preventive" element={<Navigate to="/app/maintenance" replace />} />
        <Route path="/app/exports" element={protect(<ExportsPage />)} />
        <Route path="/app/assistant" element={protect(<AssistantPage />)} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <CurrentUserProvider>
        <AppRoutes />
      </CurrentUserProvider>
    </BrowserRouter>
  );
}
