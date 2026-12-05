import { useState, useMemo, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "../../components/ui/button";
import { Icon } from "../../components/Icon";
import type { Vehicle } from "../vehicles/types";
import { createMaintenanceRecord } from "./api";
import {
  createDefaultChecklist,
  formatOsCode,
  loadServiceOrderMetaMap,
  localTodayIso,
  saveServiceOrderMetaMap,
} from "./service-order-meta";

export type ChecklistItem = {
  id: string;
  category: string;
  label: string;
  description: string;
  status: "approved" | "pending" | "na" | "issue";
  observation?: string;
};

export type ChecklistType = "pre_trip" | "preventive" | "tires";

const standardChecklists: Record<ChecklistType, { title: string; desc: string; items: Omit<ChecklistItem, "status" | "observation">[] }> = {
  pre_trip: {
    title: "Checklist Pré-Saída Operacional",
    desc: "Inspeção visual e funcional obrigatória antes da liberação do veículo para rota.",
    items: [
      { id: "fluid_oil", category: "Fluidos & Motor", label: "Nível de Óleo do Motor", description: "Verificar vareta de nível entre marcas mín/máx." },
      { id: "fluid_coolant", category: "Fluidos & Motor", label: "Líquido de Arrefecimento", description: "Nível no reservatório de expansão com motor frio." },
      { id: "fluid_brake", category: "Fluidos & Motor", label: "Fluido de Freio & Embreagem", description: "Verificar transparência e nível do reservatório." },
      { id: "lights_head", category: "Iluminação & Sinalização", label: "Faróis Altos e Baixos", description: "Funcionamento e alinhamento do facho de luz." },
      { id: "lights_brake", category: "Iluminação & Sinalização", label: "Luzes de Freio e Ré", description: "Acionamento simultâneo com o pedal de freio." },
      { id: "lights_blinkers", category: "Iluminação & Sinalização", label: "Setas e Pisca-Alerta", description: "Frequência e funcionamento em ambos os lados." },
      { id: "tires_pressure", category: "Pneus & Rodas", label: "Calibragem e Pressão dos Pneus", description: "Pressão conforme carga especificada pelo fabricante." },
      { id: "tires_tread", category: "Pneus & Rodas", label: "Desgaste da Banda (TWI)", description: "Sulcos acima de 1,6 mm, sem bolhas ou cortes." },
      { id: "safety_kit", category: "Equipamentos de Segurança", label: "Triângulo, Macaco e Chave de Roda", description: "Itens presentes e operacionais a bordo." },
      { id: "docs_valid", category: "Documentação & CNH", label: "CRLV e Licenciamento Anual", description: "Porte do documento ou aplicativo digital em dia." },
    ],
  },
  preventive: {
    title: "Checklist de Manutenção Preventiva",
    desc: "Roteiro técnico periódico para avaliação de desgaste mecânico.",
    items: [
      { id: "prev_belts", category: "Transmissão & Correias", label: "Correia Dentada / Acessórios", description: "Verificar trincas, desfiamento e tensão correta." },
      { id: "prev_brakes", category: "Freios & Suspensão", label: "Espessura das Pastilhas e Discos", description: "Inspeção visual de desgaste antes do limite metálico." },
      { id: "prev_susp", category: "Freios & Suspensão", label: "Amortecedores e Batentes", description: "Ausência de vazamento de óleo ou folga em buchas." },
      { id: "prev_battery", category: "Sistema Elétrico", label: "Tensão e Terminais da Bateria", description: "Terminais limpos sem zinabre e carga acima de 12.4V." },
      { id: "prev_filter_air", category: "Filtros & Ar", label: "Filtro de Ar e Cabine", description: "Desobstrução e substituição periódica." },
      { id: "prev_exhaust", category: "Escapamento", label: "Sistema de Exaustão e Catalisador", description: "Ausência de furos, vazamento de gases ou ruídos." },
    ],
  },
  tires: {
    title: "Checklist de Inspeção de Pneus",
    desc: "Avaliação do conjunto pneumático, sulcos, alinhamento e balanceamento.",
    items: [
      { id: "tire_fl", category: "Eixo Dianteiro", label: "Pneu Dianteiro Esquerdo", description: "Medição de profundidade de sulco e simetria de desgaste." },
      { id: "tire_fr", category: "Eixo Dianteiro", label: "Pneu Dianteiro Direito", description: "Medição de profundidade de sulco e simetria de desgaste." },
      { id: "tire_rl", category: "Eixo Traseiro", label: "Pneu Traseiro Esquerdo", description: "Verificação de calibração e integridade do talão." },
      { id: "tire_rr", category: "Eixo Traseiro", label: "Pneu Traseiro Direito", description: "Verificação de calibração e integridade do talão." },
      { id: "tire_spare", category: "Estepe", label: "Estepe / Roda Sobressalente", description: "Pressão com +5 PSI da média e pronto para uso." },
    ],
  },
};

export function ChecklistsPanel({
  vehicles,
  readOnly = false,
  onChanged,
}: {
  vehicles: Vehicle[];
  readOnly?: boolean;
  onChanged?: () => void;
}) {
  const [, setSearchParams] = useSearchParams();
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(() => String(vehicles[0]?.id ?? ""));
  const [checklistType, setChecklistType] = useState<ChecklistType>("pre_trip");
  const [itemsState, setItemsState] = useState<Record<string, { status: "approved" | "pending" | "na" | "issue"; observation: string }>>({});
  const [osNotice, setOsNotice] = useState<string | null>(null);
  const [osError, setOsError] = useState<string | null>(null);
  const [creatingOs, setCreatingOs] = useState(false);
  const [savedHistory, setSavedHistory] = useState<
    {
      id: string;
      vehiclePlate: string;
      typeLabel: string;
      savedAt: string;
      approved: number;
      issues: number;
      total: number;
    }[]
  >(() => {
    try {
      const raw = localStorage.getItem("fleetmonitor_saved_checklists_v1");
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const redirectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  function saveCompletedChecklist() {
    if (!vehicleObj || readOnly || progress.evaluated === 0) return;
    setOsError(null);
    const entry = {
      id: `chk-hist-${Date.now()}`,
      vehiclePlate: vehicleObj.plate,
      typeLabel: activeTemplate.title,
      savedAt: new Date().toISOString(),
      approved: progress.approved,
      issues: progress.issues,
      total: progress.total,
    };
    const next = [entry, ...savedHistory].slice(0, 12);
    setSavedHistory(next);
    try {
      localStorage.setItem("fleetmonitor_saved_checklists_v1", JSON.stringify(next));
    } catch {
      // ignore storage error
    }
    setOsNotice(
      `Inspeção "${activeTemplate.title}" do veículo ${vehicleObj.plate} registrada com sucesso (${progress.approved}/${progress.total} aprovados).`,
    );
  }

  useEffect(() => {
    if (!selectedVehicleId && vehicles.length > 0) {
      setSelectedVehicleId(String(vehicles[0]?.id));
    }
  }, [vehicles, selectedVehicleId]);

  const activeTemplate = standardChecklists[checklistType];

  const vehicleObj = useMemo(() => {
    return vehicles.find((v) => String(v.id) === selectedVehicleId) ?? vehicles[0];
  }, [vehicles, selectedVehicleId]);

  // Atualizar estado de um item
  function setItemStatus(id: string, status: "approved" | "pending" | "na" | "issue") {
    setItemsState((prev) => ({
      ...prev,
      [id]: {
        status,
        observation: prev[id]?.observation ?? "",
      },
    }));
  }

  function setItemObservation(id: string, observation: string) {
    setItemsState((prev) => ({
      ...prev,
      [id]: {
        status: prev[id]?.status ?? "pending",
        observation,
      },
    }));
  }

  // Progresso de conformidade
  const progress = useMemo(() => {
    const total = activeTemplate.items.length;
    let approved = 0;
    let issues = 0;
    let na = 0;

    activeTemplate.items.forEach((item) => {
      const state = itemsState[item.id]?.status ?? "pending";
      if (state === "approved") approved += 1;
      if (state === "issue") issues += 1;
      if (state === "na") na += 1;
    });

    const evaluated = approved + issues + na;
    const percent = Math.round((evaluated / total) * 100);
    const approvedPercent = Math.round((approved / total) * 100);

    return { total, evaluated, approved, issues, na, percent, approvedPercent };
  }, [activeTemplate, itemsState]);

  // Gerar OS automática real a partir de falha no checklist
  async function generateServiceOrderFromIssues() {
    const issueItems = activeTemplate.items.filter((item) => itemsState[item.id]?.status === "issue");
    if (issueItems.length === 0 || !vehicleObj || creatingOs || readOnly) return;

    setCreatingOs(true);
    setOsNotice(null);
    const descriptions = issueItems
      .map((item) => `${item.label}: ${itemsState[item.id]?.observation || "Não conforme na inspeção"}`)
      .join("; ");

    try {
      const today = localTodayIso();
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + 3);
      dueDate.setMinutes(dueDate.getMinutes() - dueDate.getTimezoneOffset());

      const created = await createMaintenanceRecord({
        vehicleId: vehicleObj.id,
        problem: `[${activeTemplate.title}] ${descriptions}`,
        responsible: "Oficina Central (Triagem Checklist)",
        dueAt: dueDate.toISOString().slice(0, 10),
        partsUsed: null,
        status: "open",
        occurredAt: today,
        completedAt: null,
      });

      if (created?.id) {
        const currentMap = loadServiceOrderMetaMap();
        currentMap[created.id] = {
          priority: issueItems.length >= 2 ? "critical" : "high",
          type: "inspection",
          category: checklistType === "tires" ? "Pneus & Rodas" : "Documentação & Segurança",
          workshop: "Oficina Interna — Box Triagem",
          odometerKm: null,
          warrantyDays: 90,
          items: [
            {
              id: `chk-labor-${Date.now()}`,
              description: `Diagnóstico e Correção de ${issueItems.length} pendência(s) do Checklist`,
              kind: "labor",
              quantity: Math.max(1, issueItems.length),
              unitPriceCents: 16000,
            },
          ],
          checklist: createDefaultChecklist("open"),
          notes: `OS aberta automaticamente via ${activeTemplate.title}.`,
          logs: [
            {
              id: `log-chk-os-${Date.now()}`,
              timestamp: new Date().toISOString(),
              author: "Inspeção Checklist",
              action: "Ordem de Serviço gerada automaticamente",
              detail: descriptions,
            },
          ],
        };
        saveServiceOrderMetaMap(currentMap);
      }

      onChanged?.();
      setOsNotice(
        `${created?.id ? formatOsCode(created.id) : "Ordem de Serviço"} aberta com sucesso para ${vehicleObj.plate}! Redirecionando para Ordens de Serviço...`,
      );

      redirectTimerRef.current = window.setTimeout(() => {
        setSearchParams({ tab: "maintenance", vehiclePlate: vehicleObj.plate });
      }, 900);
    } catch (cause) {
      setOsError(cause instanceof Error ? cause.message : "Não foi possível abrir a Ordem de Serviço.");
    } finally {
      setCreatingOs(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Controls: Seleção de Veículo e Tipo de Checklist */}
      <div className="flex flex-col gap-4 rounded-xl border border-[#e2e7df] bg-white p-5 dark:border-fleet-border dark:bg-fleet-raised shadow-2xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs font-semibold">
            <span className="block text-[#748078] dark:text-[#a7b2a9] mb-1">Veículo em Inspeção:</span>
            <select
              value={selectedVehicleId}
              onChange={(e) => {
                setSelectedVehicleId(e.target.value);
                setItemsState({});
                setOsNotice(null);
              }}
              className="h-9 rounded-lg border border-[#d8dfd5] bg-white px-3 text-xs font-bold dark:border-fleet-border dark:bg-fleet-base"
            >
              {vehicles.map((v) => (
                <option key={v.id} value={String(v.id)}>
                  {v.plate} · {v.make} {v.model}
                </option>
              ))}
            </select>
          </label>

          <label className="text-xs font-semibold">
            <span className="block text-[#748078] dark:text-[#a7b2a9] mb-1">Tipo de Checklist:</span>
            <select
              value={checklistType}
              onChange={(e) => {
                setChecklistType(e.target.value as ChecklistType);
                setItemsState({});
                setOsNotice(null);
              }}
              className="h-9 rounded-lg border border-[#d8dfd5] bg-white px-3 text-xs font-bold dark:border-fleet-border dark:bg-fleet-base"
            >
              <option value="pre_trip">Pré-Saída Operacional</option>
              <option value="preventive">Manutenção Preventiva</option>
              <option value="tires">Inspeção de Pneus</option>
            </select>
          </label>
        </div>

        {/* Ações da Inspeção: Salvar Checklist + Gerar OS */}
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            {progress.evaluated > 0 && (
              <Button
                type="button"
                onClick={saveCompletedChecklist}
                className="h-9 gap-1.5 rounded-lg bg-[#557c26] px-3.5 text-xs font-bold text-white shadow-xs hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d]"
              >
                <Icon name="checkCircle" className="size-4" />
                <span>Salvar Inspeção ({progress.percent}%)</span>
              </Button>
            )}
            {progress.issues > 0 && (
              <Button
                type="button"
                disabled={creatingOs}
                onClick={() => void generateServiceOrderFromIssues()}
                className="h-9 gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-bold text-white shadow-xs hover:bg-red-700 animate-pulse disabled:opacity-60"
              >
                <Icon name="alertTriangle" className="size-4" />
                <span>{creatingOs ? "Abrindo OS..." : `Gerar Ordem de Serviço (${progress.issues} pendências)`}</span>
              </Button>
            )}
          </div>
        )}
      </div>

      {osError && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
          {osError}
        </p>
      )}
      {osNotice && (
        <p role="status" className="rounded-xl border border-[#84ad45]/40 bg-[#c4f36b]/15 p-4 text-xs font-semibold text-[#3d5a1c] dark:border-[#c4f36b]/30 dark:bg-[#c4f36b]/10 dark:text-[#c4f36b]">
          {osNotice}
        </p>
      )}

      {/* Barra de Progresso e Conformidade */}
      <div className="rounded-xl border border-[#e2e7df] bg-white p-5 dark:border-fleet-border dark:bg-fleet-raised shadow-2xs space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div>
            <h4 className="font-bold text-sm text-[#17221c] dark:text-[#eff4ef]">
              {activeTemplate.title}
            </h4>
            <p className="text-[11px] text-[#748078] dark:text-[#a7b2a9]">
              {activeTemplate.desc}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-bold text-[#557c26] dark:text-[#c4f36b] text-base tabular-nums">
              {progress.percent}% avaliado
            </span>
            <span className="text-[11px] text-[#748078]">
              ({progress.evaluated} de {progress.total} itens)
            </span>
          </div>
        </div>

        <div className="h-2 w-full rounded-full bg-[#edf1ec] dark:bg-fleet-border overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              progress.issues > 0 ? "bg-amber-500" : "bg-[#557c26] dark:bg-[#c4f36b]"
            }`}
            style={{ width: `${progress.percent}%` }}
          />
        </div>

        <div className="flex items-center gap-4 text-[11px] pt-1">
          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
            ✓ {progress.approved} Aprovados
          </span>
          {progress.issues > 0 && (
            <span className="text-red-700 dark:text-red-400 font-semibold">
              ⚠ {progress.issues} Não Conformes
            </span>
          )}
          {progress.na > 0 && (
            <span className="text-[#748078] dark:text-[#a7b2a9]">
              — {progress.na} Não Aplicáveis
            </span>
          )}
        </div>
      </div>

      {/* Lista de Itens do Checklist Agrupados por Categoria */}
      <div className="rounded-xl border border-[#e2e7df] bg-white shadow-2xs dark:border-fleet-border dark:bg-fleet-raised overflow-hidden">
        <div className="border-b border-[#edf0eb] px-5 py-3.5 dark:border-fleet-border font-bold text-xs">
          Roteiro de Verificação Técnica
        </div>

        <div className="divide-y divide-[#edf0eb] dark:divide-fleet-border">
          {activeTemplate.items.map((item) => {
            const currentStatus = itemsState[item.id]?.status ?? "pending";
            const currentObs = itemsState[item.id]?.observation ?? "";

            return (
              <div key={item.id} className="p-4.5 hover:bg-[#fafbf9] dark:hover:bg-fleet-surface transition space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-[#f0f3ee] px-2 py-0.5 text-[10px] font-bold text-[#67776b] dark:bg-fleet-highlight dark:text-[#c4f36b]">
                        {item.category}
                      </span>
                      <p className="font-bold text-xs text-[#17221c] dark:text-[#eff4ef]">
                        {item.label}
                      </p>
                    </div>
                    <p className="text-[11px] text-[#748078] dark:text-[#a7b2a9] mt-0.5">
                      {item.description}
                    </p>
                  </div>

                  {/* Botões de Ação por Item */}
                  <div className="flex items-center gap-1.5 shrink-0 text-xs">
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => setItemStatus(item.id, "approved")}
                      className={`rounded-lg px-2.5 py-1.5 font-semibold transition disabled:opacity-60 ${
                        currentStatus === "approved"
                          ? "bg-emerald-600 text-white shadow-2xs"
                          : "border border-[#d8dfd5] bg-white text-[#526056] hover:bg-emerald-50 dark:border-fleet-border dark:bg-fleet-base dark:text-[#d0dad2] dark:hover:bg-emerald-950/50"
                      }`}
                    >
                      ✓ Aprovado
                    </button>

                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => setItemStatus(item.id, "issue")}
                      className={`rounded-lg px-2.5 py-1.5 font-semibold transition disabled:opacity-60 ${
                        currentStatus === "issue"
                          ? "bg-red-600 text-white shadow-2xs"
                          : "border border-[#d8dfd5] bg-white text-[#526056] hover:bg-red-50 dark:border-fleet-border dark:bg-fleet-base dark:text-[#d0dad2] dark:hover:bg-red-950/50"
                      }`}
                    >
                      ⚠ Problema
                    </button>

                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => setItemStatus(item.id, "na")}
                      className={`rounded-lg px-2.5 py-1.5 font-semibold transition disabled:opacity-60 ${
                        currentStatus === "na"
                          ? "bg-zinc-700 text-white"
                          : "border border-[#d8dfd5] bg-white text-[#526056] hover:bg-zinc-100 dark:border-fleet-border dark:bg-fleet-base dark:text-[#d0dad2] dark:hover:bg-fleet-raised"
                      }`}
                    >
                      N/A
                    </button>
                  </div>
                </div>

                {/* Campo de observação / problema identificado */}
                {(currentStatus === "issue" || currentObs.length > 0) && (
                  <div className="pt-1">
                    <input
                      type="text"
                      disabled={readOnly}
                      placeholder={currentStatus === "issue" ? "Descreva o problema encontrado para a Ordem de Serviço..." : "Adicionar observação..."}
                      value={currentObs}
                      onChange={(e) => setItemObservation(item.id, e.target.value)}
                      className={`h-8 w-full rounded-lg border px-3 text-xs outline-none disabled:opacity-60 ${
                        currentStatus === "issue"
                          ? "border-red-300 bg-red-50/50 text-red-900 placeholder:text-red-400 dark:border-red-900 dark:bg-red-950/20 dark:text-red-300"
                          : "border-[#d8dfd5] bg-white text-[#17221c] dark:border-fleet-border dark:bg-fleet-base dark:text-slate-100"
                      }`}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Histórico de Inspeções Salvas */}
      {savedHistory.length > 0 && (
        <div className="rounded-xl border border-[#e2e7df] bg-white p-5 shadow-2xs dark:border-fleet-border dark:bg-fleet-raised">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-3">
            Inspeções Registradas Recentemente ({savedHistory.length})
          </h4>
          <ul className="divide-y divide-[#edf0eb] dark:divide-fleet-border text-xs">
            {savedHistory.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono font-bold text-slate-800 dark:bg-fleet-base dark:text-slate-100">
                    {item.vehiclePlate}
                  </span>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">{item.typeLabel}</span>
                </div>
                <div className="flex items-center gap-3 text-[11px]">
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                    ✓ {item.approved}/{item.total} aprovados
                  </span>
                  {item.issues > 0 && (
                    <span className="font-bold text-rose-600 dark:text-rose-400">
                      ⚠ {item.issues} pendência(s)
                    </span>
                  )}
                  <time className="text-slate-400 tabular-nums">
                    {new Date(item.savedAt).toLocaleString("pt-BR", {
                      day: "2-digit",
                      month: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
