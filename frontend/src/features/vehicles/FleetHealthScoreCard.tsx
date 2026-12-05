import { Link } from "react-router-dom";
import { Icon } from "../../components/Icon";

export interface FleetHealthScoreCardProps {
  availabilityScore: number;
  preventiveScore: number;
  cnhScore: number;
  slaScore: number;
}

export function FleetHealthScoreCard({
  availabilityScore,
  preventiveScore,
  cnhScore,
  slaScore,
}: FleetHealthScoreCardProps) {
  const overall = Math.round(
    availabilityScore * 0.3 +
      preventiveScore * 0.25 +
      cnhScore * 0.2 +
      slaScore * 0.25,
  );

  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (overall / 100) * circumference;

  const grade =
    overall >= 85
      ? {
          label: "Excelente",
          strokeClass: "text-[#557c26] dark:text-[#c4f36b]",
          badge: "bg-[#c4f36b]/25 text-[#3d5a1c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]",
        }
      : overall >= 70
        ? {
            label: "Operação Saudável",
            strokeClass: "text-emerald-600 dark:text-[#84ad45]",
            badge: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
          }
        : overall >= 50
          ? {
              label: "Requer Atenção",
              strokeClass: "text-amber-500",
              badge: "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
            }
          : {
              label: "Crítico",
              strokeClass: "text-rose-500",
              badge: "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
            };

  const pillars = [
    { label: "Disponibilidade", value: availabilityScore, href: "/app" },
    { label: "Preventivas em Dia", value: preventiveScore, href: "/app/maintenance?tab=preventive" },
    { label: "Conformidade CNH", value: cnhScore, href: "/app/drivers" },
    { label: "SLA de Oficina / OS", value: slaScore, href: "/app/maintenance?tab=maintenance" },
  ];

  return (
    <section className="rounded-2xl border border-[#84ad45]/35 bg-gradient-to-r from-[#c4f36b]/10 via-white to-white p-5 shadow-xs dark:border-[#c4f36b]/25 dark:from-[#c4f36b]/[0.08] dark:via-fleet-surface dark:to-fleet-surface">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        {/* Gauge Circular + Título */}
        <div className="flex items-center gap-5">
          <div className="relative flex size-28 shrink-0 items-center justify-center">
            <svg className="size-28 -rotate-90" viewBox="0 0 100 100">
              <circle
                cx="50"
                cy="50"
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth="8"
                className="text-slate-200 dark:text-fleet-base"
              />
              <circle
                cx="50"
                cy="50"
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                className={`transition-all duration-700 ease-out ${grade.strokeClass}`}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-none">
                {overall}
              </span>
              <span className="text-[10px] font-bold uppercase text-slate-400 mt-0.5">/ 100</span>
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Fleet Health Score
              </h2>
              <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${grade.badge}`}>
                {grade.label}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-sm">
              Índice consolidado de saúde operacional calculado em tempo real pelos 4 pilares do ERP.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Link
                to="/app/trips"
                className="inline-flex items-center gap-1 rounded-lg bg-[#17221c] px-2.5 py-1 text-[11px] font-bold text-[#c4f36b] transition hover:bg-[#24342b]"
              >
                <Icon name="trip" className="size-3" />
                Controle de Saída &rarr;
              </Link>
              <Link
                to="/app/costs"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:bg-slate-50 dark:border-fleet-border dark:bg-fleet-raised dark:text-slate-200 dark:hover:bg-fleet-highlight"
              >
                <Icon name="chart" className="size-3" />
                Financeiro & TCO &rarr;
              </Link>
            </div>
          </div>
        </div>

        {/* 4 Pilares */}
        <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4 lg:max-w-xl">
          {pillars.map((p) => (
            <Link
              key={p.label}
              to={p.href}
              className="group rounded-xl border border-slate-200/80 bg-white/80 p-3 transition hover:border-[#84ad45] dark:border-fleet-border dark:bg-fleet-base/70 dark:hover:border-[#c4f36b]/50"
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-500 dark:text-slate-400 truncate">
                  {p.label}
                </span>
              </div>
              <p className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
                {p.value}%
              </p>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-fleet-surface">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    p.value >= 80
                      ? "bg-gradient-to-r from-[#557c26] to-[#c4f36b]"
                      : p.value >= 55
                        ? "bg-amber-500"
                        : "bg-rose-500"
                  }`}
                  style={{ width: `${p.value}%` }}
                />
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
