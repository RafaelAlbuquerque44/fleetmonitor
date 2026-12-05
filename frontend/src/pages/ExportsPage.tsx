import { useState } from "react";
import { Button } from "../components/ui/button";
import { Icon } from "../components/Icon";
import { FleetAppShell } from "../features/navigation/FleetAppShell";
import { datasets, fetchExportData, type Dataset, type ExportFormat } from "../features/exports/data";
import { downloadExport } from "../features/exports/download";

const formatDetails: Record<ExportFormat, { label: string; badge: string; desc: string; icon: string }> = {
  csv: {
    label: "CSV (Valores Separados)",
    badge: "Bruto / UTF-8",
    desc: "Formato padrão ideal para integração com Python, Excel, Power BI e bancos de dados.",
    icon: "clipboard",
  },
  xlsx: {
    label: "Planilha Microsoft Excel",
    badge: "Formatado .XLSX",
    desc: "Planilha pronta com cabeçalhos destacados, larguras automáticas e formatação de colunas.",
    icon: "chart",
  },
  pdf: {
    label: "Relatório Executivo PDF",
    badge: "Apresentação & Impressão",
    desc: "Documento tabular formal com cabeçalho corporativo, paginação e carimbo de autenticidade.",
    icon: "columns",
  },
};

export function ExportsPage() {
  const [dataset, setDataset] = useState<Dataset>("vehicles");
  const [format, setFormat] = useState<ExportFormat>("xlsx");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const data = await fetchExportData(dataset);
      await downloadExport(data, dataset, format);
      setNotice(`Arquivo gerado com sucesso! ${data.rows.length} ${data.rows.length === 1 ? "registro exportado" : "registros exportados"}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível gerar o arquivo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <FleetAppShell active="exports" title="Exportação">
      <section className="mx-auto max-w-7xl px-5 py-6 sm:px-8 sm:py-8 lg:px-10 space-y-6">
        {/* Top Header */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#c4f36b]/20 px-2.5 py-0.5 text-[11px] font-bold text-[#45691c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                <span className="size-1.5 rounded-full bg-[#557c26] dark:bg-[#c4f36b] animate-pulse" />
                CENTRAL DE DADOS & BUSINESS INTELLIGENCE
              </span>
            </div>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl text-slate-900 dark:text-white">
              Exportação de Relatórios & BI
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Extraia dados operacionais auditados para apresentações executivas, planilhas gerenciais e auditoria.
            </p>
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="rounded-xl bg-[#c4f36b]/15 border border-[#c4f36b]/30 px-4 py-3 text-xs font-semibold text-[#3d5a1c] dark:text-[#c4f36b]">
            {notice}
          </p>
        )}

        <form onSubmit={submit} className="grid gap-6 lg:grid-cols-3">
          {/* Passo 1: Selecionar Coleção de Dados */}
          <div className="lg:col-span-2 rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-xs dark:border-fleet-border dark:bg-fleet-surface/90 backdrop-blur-md">
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-200/70 dark:border-fleet-border">
              <div className="flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-lg bg-[#557c26] text-xs font-bold text-white dark:bg-[#c4f36b] dark:text-[#17221c]">
                  1
                </span>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Escolha o Conjunto de Dados da Frota
                </h2>
              </div>
              <span className="text-xs text-slate-400">Base em tempo real</span>
            </div>

            <fieldset className="mt-4">
              <legend className="sr-only">Tipo de dados</legend>
              <div className="grid gap-3.5 sm:grid-cols-2">
                {(Object.entries(datasets) as [Dataset, (typeof datasets)[Dataset]][]).map(([key, item]) => {
                  const isSelected = dataset === key;
                  return (
                    <label
                      key={key}
                      className={`relative flex cursor-pointer flex-col justify-between rounded-xl border p-4.5 transition-all duration-200 ${
                        isSelected
                          ? "border-[#557c26] bg-[#c4f36b]/10 shadow-sm ring-1 ring-[#557c26] dark:border-[#c4f36b] dark:bg-[#c4f36b]/15 dark:ring-[#c4f36b]"
                          : "border-slate-200/80 bg-white hover:border-slate-300 dark:border-fleet-border dark:bg-fleet-raised dark:hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span className={`flex size-10 items-center justify-center rounded-xl transition-colors ${
                            isSelected
                              ? "bg-[#557c26] text-white dark:bg-[#c4f36b] dark:text-[#17221c]"
                              : "bg-slate-100 text-slate-600 dark:bg-fleet-surface dark:text-slate-300"
                          }`}>
                            <Icon name={key === "vehicles" ? "fleet" : "driver"} className="size-5" />
                          </span>
                          <div>
                            <span className="block text-sm font-bold text-slate-900 dark:text-white leading-tight">
                              {item.label}
                            </span>
                            <span className="mt-0.5 inline-block text-[11px] font-semibold text-[#557c26] dark:text-[#c4f36b]">
                              {key === "vehicles" ? "Cadastros, KM e Status" : "CNH, Contato e Validade"}
                            </span>
                          </div>
                        </div>
                        <input
                          className="mt-1 size-4 accent-[#557c26] dark:accent-[#c4f36b]"
                          type="radio"
                          name="dataset"
                          value={key}
                          checked={isSelected}
                          onChange={() => setDataset(key)}
                        />
                      </div>
                      <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                        {item.description}
                      </p>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {/* Aviso de Proteção de Dados LGPD */}
            <div className="mt-5 rounded-xl border border-slate-200/60 bg-slate-50/70 p-3.5 dark:border-fleet-border/60 dark:bg-fleet-raised/60 flex items-start gap-3">
              <Icon name="shield" className="size-4 text-[#557c26] dark:text-[#c4f36b] mt-0.5 shrink-0" />
              <div className="text-xs text-slate-600 dark:text-slate-300">
                <span className="font-bold text-slate-800 dark:text-white">Conformidade e Sigilo (LGPD):</span>
                <p className="mt-0.5 text-slate-500 dark:text-slate-400 text-[11px]">
                  Os dados são gerados localmente no seu navegador para máxima segurança. Relatórios de condutores contêm informações de CNH e CPF; utilize apenas para finalidades operacionais autorizadas.
                </p>
              </div>
            </div>
          </div>

          {/* Coluna Direita: Passo 2 (Formato) & Passo 3 (Download) */}
          <div className="space-y-6">
            {/* Passo 2: Formato */}
            <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-xs dark:border-fleet-border dark:bg-fleet-surface/90 backdrop-blur-md">
              <div className="flex items-center gap-2 pb-3.5 border-b border-slate-200/70 dark:border-fleet-border">
                <span className="flex size-6 items-center justify-center rounded-lg bg-[#557c26] text-xs font-bold text-white dark:bg-[#c4f36b] dark:text-[#17221c]">
                  2
                </span>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Formato do Arquivo
                </h2>
              </div>

              <fieldset className="mt-4 space-y-2.5">
                <legend className="sr-only">Formato do arquivo</legend>
                {(Object.entries(formatDetails) as [ExportFormat, (typeof formatDetails)[ExportFormat]][]).map(([val, info]) => {
                  const isSelected = format === val;
                  return (
                    <label
                      key={val}
                      className={`flex cursor-pointer items-start justify-between rounded-xl border p-3.5 transition-all duration-200 ${
                        isSelected
                          ? "border-[#557c26] bg-[#c4f36b]/10 shadow-xs ring-1 ring-[#557c26] dark:border-[#c4f36b] dark:bg-[#c4f36b]/15 dark:ring-[#c4f36b]"
                          : "border-slate-200/80 bg-white hover:border-slate-300 dark:border-fleet-border dark:bg-fleet-raised dark:hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <input
                          className="mt-1 size-3.5 accent-[#557c26] dark:accent-[#c4f36b]"
                          type="radio"
                          name="format"
                          value={val}
                          checked={isSelected}
                          onChange={() => setFormat(val)}
                        />
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              {val.toUpperCase()}
                            </span>
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.2 text-[10px] font-semibold text-slate-600 dark:bg-fleet-surface dark:text-slate-300">
                              {info.badge}
                            </span>
                          </div>
                          <span className="mt-1 block text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                            {info.desc}
                          </span>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </fieldset>
            </div>

            {/* Passo 3: Card de Ação & Pré-visualização */}
            <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-xs dark:border-fleet-border dark:bg-fleet-surface/90 backdrop-blur-md">
              <div className="flex items-center gap-2 pb-3 border-b border-slate-200/70 dark:border-fleet-border">
                <span className="flex size-6 items-center justify-center rounded-lg bg-[#557c26] text-xs font-bold text-white dark:bg-[#c4f36b] dark:text-[#17221c]">
                  3
                </span>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Gerar & Baixar
                </h2>
              </div>

              <div className="mt-3.5 space-y-2 text-xs">
                <div className="flex justify-between text-slate-500">
                  <span>Coleção selecionada:</span>
                  <span className="font-bold text-slate-900 dark:text-white">{datasets[dataset].label}</span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>Tipo de relatório:</span>
                  <span className="font-bold text-[#557c26] dark:text-[#c4f36b]">{format.toUpperCase()}</span>
                </div>
              </div>

              <Button
                type="submit"
                disabled={busy}
                className="mt-4 w-full h-10 gap-2 rounded-xl bg-[#557c26] text-xs font-bold text-white shadow-md shadow-[#557c26]/20 hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:shadow-[#c4f36b]/15 dark:hover:bg-[#d2fb8d] transition-all hover:scale-[1.01]"
              >
                <Icon name={busy ? "refresh" : "download"} className={`size-4 ${busy ? "animate-spin" : ""}`} />
                <span>{busy ? "Processando relatório..." : "Baixar Relatório Agora"}</span>
              </Button>
            </div>
          </div>
        </form>
      </section>
    </FleetAppShell>
  );
}
