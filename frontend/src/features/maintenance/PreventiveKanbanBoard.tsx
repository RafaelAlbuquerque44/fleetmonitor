import { useState, type DragEvent } from "react";
import { Icon } from "../../components/Icon";
import {
  savePreventivePlan,
  serviceLabels,
  updatePreventivePlanStatus,
  type PreventiveKanbanTargetColumn,
  type PreventiveMaintenancePlan,
  type PreventivePlanServiceType,
  type PreventiveServiceType,
  type VehicleService,
} from "./api";
import { saveVehicle } from "../vehicles/api";
import type { Vehicle } from "../vehicles/types";

export type PreventiveKanbanColumn = PreventiveKanbanTargetColumn;

export type EnrichedPlan = PreventiveMaintenancePlan & {
  vehicleMake: string;
  vehicleModel: string;
  daysRemaining: number;
};

type DragPayload =
  | {
      kind: "plan";
      planId: number;
      vehicleId: number;
      vehiclePlate: string;
      serviceType: PreventivePlanServiceType;
      sourceColumn: PreventiveKanbanColumn;
    }
  | {
      kind: "workshop";
      vehicleId: number;
      vehiclePlate: string;
      sourceColumn: "workshop";
    };

export interface PreventiveKanbanBoardProps {
  duePlans: EnrichedPlan[];
  allVehicles: Vehicle[];
  services: VehicleService[];
  vehicleOdometerMap: Map<number, number | null>;
  readOnly: boolean;
  onRefresh: () => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onOpenPlanModal: () => void;
  onOpenServiceModal: (ctx: { vehicleId: number; serviceType: PreventiveServiceType }) => void;
  onInspectVehicleOs: (plate: string) => void;
}

function localDateOffset(daysFromNow = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

function GripDots() {
  return (
    <span
      className="inline-flex flex-col gap-[2px] opacity-35 group-hover:opacity-80 transition-opacity"
      aria-hidden="true"
    >
      <span className="flex gap-[2px]">
        <span className="size-[3px] rounded-full bg-current" />
        <span className="size-[3px] rounded-full bg-current" />
      </span>
      <span className="flex gap-[2px]">
        <span className="size-[3px] rounded-full bg-current" />
        <span className="size-[3px] rounded-full bg-current" />
      </span>
      <span className="flex gap-[2px]">
        <span className="size-[3px] rounded-full bg-current" />
        <span className="size-[3px] rounded-full bg-current" />
      </span>
    </span>
  );
}

const DROP_HINTS: Record<PreventiveKanbanColumn, string> = {
  overdue: "Solte para marcar como urgente / atrasada",
  soon: "Solte para priorizar nos próximos 3 dias",
  upcoming: "Solte para reagendar (+20 dias)",
  workshop: "Solte para enviar veículo à oficina",
  completed: "Solte para concluir serviço e liberar",
};

export function PreventiveKanbanBoard({
  duePlans,
  allVehicles,
  readOnly,
  onRefresh,
  onNotice,
  onError,
  onOpenPlanModal,
  onInspectVehicleOs,
}: PreventiveKanbanBoardProps) {
  const [dragging, setDragging] = useState<DragPayload | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<PreventiveKanbanColumn | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Particionamento exclusivo por (status, prazo): cada plano aparece em EXATAMENTE UMA coluna.
  const overduePlans = duePlans.filter((p) => p.status === "scheduled" && p.daysRemaining < 0);
  const soonPlans = duePlans.filter(
    (p) => p.status === "scheduled" && p.daysRemaining >= 0 && p.daysRemaining <= 7,
  );
  const upcomingPlans = duePlans.filter((p) => p.status === "scheduled" && p.daysRemaining > 7);
  const workshopPlans = duePlans.filter((p) => p.status === "in_workshop");
  const workshopVehicleIdsWithPlan = new Set(workshopPlans.map((p) => p.vehicleId));
  const standaloneWorkshopVehicles = allVehicles.filter(
    (v) =>
      (v.status === "maintenance" || v.status === "waiting_service" || v.status === "waiting_part") &&
      !workshopVehicleIdsWithPlan.has(v.id),
  );
  const completedPlans = duePlans.filter((p) => p.status === "completed");
  const workshopTotalCount = workshopPlans.length + standaloneWorkshopVehicles.length;

  function startDrag(event: DragEvent<HTMLElement>, payload: DragPayload) {
    if (readOnly || busyKey) {
      event.preventDefault();
      return;
    }
    setDragging(payload);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", JSON.stringify(payload));
  }

  function endDrag() {
    setDragging(null);
    setDragOverColumn(null);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>, column: PreventiveKanbanColumn) {
    if (!dragging || dragging.sourceColumn === column) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dragOverColumn !== column) {
      setDragOverColumn(column);
    }
  }

  async function updateVehicleStatus(vehicleId: number, status: Vehicle["status"]) {
    const vehicle = allVehicles.find((v) => v.id === vehicleId);
    if (!vehicle) return;
    if (vehicle.status === status) return;
    await saveVehicle(
      {
        plate: vehicle.plate,
        chassisNumber: vehicle.chassisNumber ?? "",
        make: vehicle.make,
        model: vehicle.model,
        year: vehicle.year,
        status,
      },
      vehicle.id,
    );
  }

  async function executeMove(payload: DragPayload, targetColumn: PreventiveKanbanColumn) {
    if (readOnly || busyKey || payload.sourceColumn === targetColumn) return;

    const actionKey =
      payload.kind === "plan"
        ? `plan-${payload.planId}-${targetColumn}`
        : `workshop-${payload.vehicleId}-${targetColumn}`;
    setBusyKey(actionKey);
    onError("");

    try {
      if (payload.kind === "plan") {
        // Sempre executa UPDATE no registro existente (preservando plan.id, sem INSERT duplicado)
        const updated = await updatePreventivePlanStatus(payload.planId, targetColumn);

        if (targetColumn === "overdue") {
          onNotice(
            `${payload.vehiclePlate} (${serviceLabels[payload.serviceType]}) movido para Atrasadas (prioridade imediata).`,
          );
        } else if (targetColumn === "soon") {
          onNotice(
            `${payload.vehiclePlate} (${serviceLabels[payload.serviceType]}) priorizado para Próximas (3 dias).`,
          );
        } else if (targetColumn === "upcoming") {
          onNotice(
            `${payload.vehiclePlate} (${serviceLabels[payload.serviceType]}) movido para A Fazer (+20 dias).`,
          );
        } else if (targetColumn === "workshop") {
          onNotice(
            `${payload.vehiclePlate} (${serviceLabels[payload.serviceType]}) movido para Em Oficina / Execução.`,
          );
        } else if (targetColumn === "completed") {
          onNotice(
            updated.alreadyCompleted
              ? `${serviceLabels[payload.serviceType]} de ${payload.vehiclePlate} já estava concluído.`
              : `${serviceLabels[payload.serviceType]} de ${payload.vehiclePlate} concluído com sucesso!`,
          );
        }
      } else if (payload.kind === "workshop") {
        if (targetColumn === "completed") {
          await updateVehicleStatus(payload.vehicleId, "operational");
          onNotice(`Veículo ${payload.vehiclePlate} liberado da oficina e marcado como Disponível!`);
        } else {
          const offsetDays = targetColumn === "overdue" ? -1 : targetColumn === "soon" ? 3 : 20;
          await updateVehicleStatus(payload.vehicleId, "operational");
          await savePreventivePlan({
            vehicleId: payload.vehicleId,
            serviceType: "general_inspection",
            nextServiceAt: localDateOffset(offsetDays),
          });
          onNotice(
            `Veículo ${payload.vehiclePlate} liberado da oficina e revisão reagendada no Kanban.`,
          );
        }
      }

      onRefresh();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "Não foi possível mover o cartão no Kanban.");
    } finally {
      setBusyKey(null);
      setDragging(null);
      setDragOverColumn(null);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>, targetColumn: PreventiveKanbanColumn) {
    event.preventDefault();
    setDragOverColumn(null);
    if (!dragging) return;
    void executeMove(dragging, targetColumn);
  }

  function isDropTarget(col: PreventiveKanbanColumn) {
    return dragging !== null && dragging.sourceColumn !== col && dragOverColumn === col;
  }

  function isValidDestination(col: PreventiveKanbanColumn) {
    return dragging !== null && dragging.sourceColumn !== col;
  }

  return (
    <div className="mt-4 space-y-3">
      {/* Barra de dica interativa Kanban */}
      {!readOnly && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/70 bg-slate-50/70 px-3.5 py-2 text-[11px] text-slate-600 dark:border-fleet-border dark:bg-fleet-surface/60 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <span className="inline-flex size-5 items-center justify-center rounded-md bg-[#c4f36b]/25 text-[#3d5a1c] dark:text-[#c4f36b]">
              <Icon name="columns" className="size-3" />
            </span>
            <span>
              <strong className="font-bold text-slate-800 dark:text-slate-200">Kanban Interativo:</strong>{" "}
              arraste qualquer cartão entre colunas para reagendar prazos, enviar veículos à oficina ou concluir revisões.
            </span>
          </div>
          {busyKey && (
            <span className="inline-flex items-center gap-1.5 font-bold text-[#557c26] dark:text-[#c4f36b]">
              <Icon name="refresh" className="size-3 animate-spin" />
              Salvando alteração...
            </span>
          )}
        </div>
      )}

      {/* Grid 5 Colunas Kanban */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {/* COLUNA 1: ATRASADAS */}
        <div
          onDragOver={(e) => handleDragOver(e, "overdue")}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDragOverColumn((cur) => (cur === "overdue" ? null : cur));
            }
          }}
          onDrop={(e) => handleDrop(e, "overdue")}
          className={`flex min-h-[300px] flex-col rounded-2xl border p-3.5 transition-all duration-200 backdrop-blur-xs ${
            isDropTarget("overdue")
              ? "border-rose-500 bg-rose-50/70 ring-2 ring-rose-500/40 dark:border-rose-400 dark:bg-rose-950/35"
              : isValidDestination("overdue")
                ? "border-dashed border-rose-300 bg-rose-50/40 dark:border-rose-800/70 dark:bg-rose-950/15"
                : "border-rose-200/80 bg-rose-50/30 dark:border-rose-950/40 dark:bg-rose-950/10"
          }`}
        >
          <div className="flex items-center justify-between pb-3 border-b border-rose-200/60 dark:border-rose-900/30">
            <div className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-rose-500 animate-pulse" />
              <span className="text-xs font-bold text-rose-800 dark:text-rose-300">Atrasadas</span>
            </div>
            <span className="rounded-full bg-rose-200/80 px-2 py-0.5 text-[11px] font-extrabold text-rose-900 dark:bg-rose-900/60 dark:text-rose-200 tabular-nums">
              {overduePlans.length}
            </span>
          </div>

          {isDropTarget("overdue") && (
            <div className="mt-2.5 rounded-xl border border-dashed border-rose-400 bg-rose-100/70 px-2.5 py-2 text-center text-[11px] font-bold text-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
              {DROP_HINTS.overdue}
            </div>
          )}

          <div className="mt-3 space-y-3 flex-1">
            {overduePlans.map((plan) => {
              const isBeingDragged = dragging?.kind === "plan" && dragging.planId === plan.id;
              return (
                <div
                  key={plan.id}
                  draggable={!readOnly}
                  onDragStart={(e) =>
                    startDrag(e, {
                      kind: "plan",
                      planId: plan.id,
                      vehicleId: plan.vehicleId,
                      vehiclePlate: plan.vehiclePlate,
                      serviceType: plan.serviceType,
                      sourceColumn: "overdue",
                    })
                  }
                  onDragEnd={endDrag}
                  className={`group rounded-xl border border-rose-200/90 bg-white p-3.5 shadow-xs dark:border-fleet-border dark:bg-fleet-raised text-xs transition-all ${
                    !readOnly ? "cursor-grab active:cursor-grabbing" : ""
                  } ${
                    isBeingDragged
                      ? "opacity-45 scale-[0.97] ring-2 ring-rose-400"
                      : "hover:-translate-y-0.5 hover:shadow-md hover:border-rose-300 dark:hover:border-rose-800/60"
                  }`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <div className="flex items-center gap-1.5">
                      {!readOnly && <GripDots />}
                      <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-800 border border-slate-300 dark:bg-fleet-base dark:text-slate-100 dark:border-slate-700">
                        {plan.vehiclePlate}
                      </span>
                    </div>
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-extrabold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                      Alta Prioridade
                    </span>
                  </div>
                  <p className="mt-2 font-bold text-slate-800 dark:text-slate-100 text-xs">
                    {serviceLabels[plan.serviceType]}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    Atrasada há {Math.abs(plan.daysRemaining)} dias
                  </p>
                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-fleet-border flex justify-between items-center gap-1 text-[11px]">
                    {!readOnly ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void executeMove(
                              {
                                kind: "plan",
                                planId: plan.id,
                                vehicleId: plan.vehicleId,
                                vehiclePlate: plan.vehiclePlate,
                                serviceType: plan.serviceType,
                                sourceColumn: "overdue",
                              },
                              "workshop",
                            )
                          }
                          className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/60"
                        >
                          Oficina
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void executeMove(
                              {
                                kind: "plan",
                                planId: plan.id,
                                vehicleId: plan.vehicleId,
                                vehiclePlate: plan.vehiclePlate,
                                serviceType: plan.serviceType,
                                sourceColumn: "overdue",
                              },
                              "completed",
                            )
                          }
                          className="font-bold text-[#557c26] hover:text-[#43641c] dark:text-[#c4f36b] dark:hover:text-[#d2fb8d] transition-colors"
                        >
                          Concluir &rarr;
                        </button>
                      </>
                    ) : (
                      <span className="text-slate-400 font-medium">Revisão Vencida</span>
                    )}
                  </div>
                </div>
              );
            })}
            {overduePlans.length === 0 && (
              <div className="py-8 text-center text-xs text-slate-400">
                <Icon name="checkCircle" className="size-6 text-[#84ad45] dark:text-[#c4f36b] mx-auto mb-1" />
                Nenhuma revisão atrasada!
              </div>
            )}
          </div>
        </div>

        {/* COLUNA 2: PRÓXIMAS (7 DIAS) */}
        <div
          onDragOver={(e) => handleDragOver(e, "soon")}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDragOverColumn((cur) => (cur === "soon" ? null : cur));
            }
          }}
          onDrop={(e) => handleDrop(e, "soon")}
          className={`flex min-h-[300px] flex-col rounded-2xl border p-3.5 transition-all duration-200 backdrop-blur-xs ${
            isDropTarget("soon")
              ? "border-amber-500 bg-amber-50/70 ring-2 ring-amber-500/40 dark:border-amber-400 dark:bg-amber-950/35"
              : isValidDestination("soon")
                ? "border-dashed border-amber-300 bg-amber-50/40 dark:border-amber-800/70 dark:bg-amber-950/15"
                : "border-amber-200/80 bg-amber-50/30 dark:border-amber-950/40 dark:bg-amber-950/10"
          }`}
        >
          <div className="flex items-center justify-between pb-3 border-b border-amber-200/60 dark:border-amber-900/30">
            <div className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-amber-500" />
              <span className="text-xs font-bold text-amber-800 dark:text-amber-300">Próximas (7 dias)</span>
            </div>
            <span className="rounded-full bg-amber-200/80 px-2 py-0.5 text-[11px] font-extrabold text-amber-900 dark:bg-amber-900/60 dark:text-amber-200 tabular-nums">
              {soonPlans.length}
            </span>
          </div>

          {isDropTarget("soon") && (
            <div className="mt-2.5 rounded-xl border border-dashed border-amber-400 bg-amber-100/70 px-2.5 py-2 text-center text-[11px] font-bold text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
              {DROP_HINTS.soon}
            </div>
          )}

          <div className="mt-3 space-y-3 flex-1">
            {soonPlans.map((plan) => {
              const isBeingDragged = dragging?.kind === "plan" && dragging.planId === plan.id;
              return (
                <div
                  key={plan.id}
                  draggable={!readOnly}
                  onDragStart={(e) =>
                    startDrag(e, {
                      kind: "plan",
                      planId: plan.id,
                      vehicleId: plan.vehicleId,
                      vehiclePlate: plan.vehiclePlate,
                      serviceType: plan.serviceType,
                      sourceColumn: "soon",
                    })
                  }
                  onDragEnd={endDrag}
                  className={`group rounded-xl border border-amber-200/90 bg-white p-3.5 shadow-xs dark:border-fleet-border dark:bg-fleet-raised text-xs transition-all ${
                    !readOnly ? "cursor-grab active:cursor-grabbing" : ""
                  } ${
                    isBeingDragged
                      ? "opacity-45 scale-[0.97] ring-2 ring-amber-400"
                      : "hover:-translate-y-0.5 hover:shadow-md hover:border-amber-300 dark:hover:border-amber-800/60"
                  }`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <div className="flex items-center gap-1.5">
                      {!readOnly && <GripDots />}
                      <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-800 border border-slate-300 dark:bg-fleet-base dark:text-slate-100 dark:border-slate-700">
                        {plan.vehiclePlate}
                      </span>
                    </div>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      Atenção
                    </span>
                  </div>
                  <p className="mt-2 font-bold text-slate-800 dark:text-slate-100 text-xs">
                    {serviceLabels[plan.serviceType]}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                    {plan.daysRemaining === 0 ? "Vence hoje!" : `Vence em ${plan.daysRemaining} dias`}
                  </p>
                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-fleet-border flex justify-between items-center gap-1 text-[11px]">
                    {!readOnly ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void executeMove(
                              {
                                kind: "plan",
                                planId: plan.id,
                                vehicleId: plan.vehicleId,
                                vehiclePlate: plan.vehiclePlate,
                                serviceType: plan.serviceType,
                                sourceColumn: "soon",
                              },
                              "workshop",
                            )
                          }
                          className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/60"
                        >
                          Oficina
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void executeMove(
                              {
                                kind: "plan",
                                planId: plan.id,
                                vehicleId: plan.vehicleId,
                                vehiclePlate: plan.vehiclePlate,
                                serviceType: plan.serviceType,
                                sourceColumn: "soon",
                              },
                              "completed",
                            )
                          }
                          className="font-bold text-[#557c26] hover:text-[#43641c] dark:text-[#c4f36b] dark:hover:text-[#d2fb8d] transition-colors"
                        >
                          Concluir &rarr;
                        </button>
                      </>
                    ) : (
                      <span className="text-slate-400 font-medium">Programada</span>
                    )}
                  </div>
                </div>
              );
            })}
            {soonPlans.length === 0 && (
              <div className="py-8 text-center text-xs text-slate-400">
                Nenhuma revisão nos próximos 7 dias.
              </div>
            )}
          </div>
        </div>

        {/* COLUNA 3: A FAZER (EM DIA) */}
        <div
          onDragOver={(e) => handleDragOver(e, "upcoming")}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDragOverColumn((cur) => (cur === "upcoming" ? null : cur));
            }
          }}
          onDrop={(e) => handleDrop(e, "upcoming")}
          className={`flex min-h-[300px] flex-col rounded-2xl border p-3.5 transition-all duration-200 backdrop-blur-xs ${
            isDropTarget("upcoming")
              ? "border-[#557c26] bg-[#c4f36b]/15 ring-2 ring-[#c4f36b]/50 dark:border-[#c4f36b] dark:bg-[#c4f36b]/10"
              : isValidDestination("upcoming")
                ? "border-dashed border-slate-300 bg-slate-100/60 dark:border-slate-600 dark:bg-fleet-surface"
                : "border-slate-200/80 bg-slate-100/40 dark:border-fleet-border dark:bg-fleet-surface"
          }`}
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-fleet-border">
            <div className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-slate-400 dark:bg-slate-500" />
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">A Fazer (Em dia)</span>
            </div>
            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-extrabold text-slate-700 dark:bg-fleet-highlight dark:text-slate-300 tabular-nums">
              {upcomingPlans.length}
            </span>
          </div>

          {isDropTarget("upcoming") && (
            <div className="mt-2.5 rounded-xl border border-dashed border-[#84ad45] bg-[#c4f36b]/20 px-2.5 py-2 text-center text-[11px] font-bold text-[#3d5a1c] dark:text-[#c4f36b]">
              {DROP_HINTS.upcoming}
            </div>
          )}

          <div className="mt-3 space-y-3 flex-1">
            {upcomingPlans.map((plan) => {
              const isBeingDragged = dragging?.kind === "plan" && dragging.planId === plan.id;
              return (
                <div
                  key={plan.id}
                  draggable={!readOnly}
                  onDragStart={(e) =>
                    startDrag(e, {
                      kind: "plan",
                      planId: plan.id,
                      vehicleId: plan.vehicleId,
                      vehiclePlate: plan.vehiclePlate,
                      serviceType: plan.serviceType,
                      sourceColumn: "upcoming",
                    })
                  }
                  onDragEnd={endDrag}
                  className={`group rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-xs dark:border-fleet-border dark:bg-fleet-raised text-xs transition-all ${
                    !readOnly ? "cursor-grab active:cursor-grabbing" : ""
                  } ${
                    isBeingDragged
                      ? "opacity-45 scale-[0.97] ring-2 ring-[#c4f36b]"
                      : "hover:-translate-y-0.5 hover:shadow-md hover:border-slate-300 dark:hover:border-slate-700"
                  }`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <div className="flex items-center gap-1.5">
                      {!readOnly && <GripDots />}
                      <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-800 border border-slate-300 dark:bg-fleet-base dark:text-slate-100 dark:border-slate-700">
                        {plan.vehiclePlate}
                      </span>
                    </div>
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-[#3d5a1c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                      Normal
                    </span>
                  </div>
                  <p className="mt-2 font-bold text-slate-800 dark:text-slate-100 text-xs">
                    {serviceLabels[plan.serviceType]}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Previsão: {new Date(`${plan.nextServiceAt}T00:00:00`).toLocaleDateString("pt-BR")} ({plan.daysRemaining}d)
                  </p>
                  {!readOnly && (
                    <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-fleet-border flex justify-between items-center text-[11px]">
                      <button
                        type="button"
                        onClick={() =>
                          void executeMove(
                            {
                              kind: "plan",
                              planId: plan.id,
                              vehicleId: plan.vehicleId,
                              vehiclePlate: plan.vehiclePlate,
                              serviceType: plan.serviceType,
                              sourceColumn: "upcoming",
                            },
                            "workshop",
                          )
                        }
                        className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/60"
                      >
                        Oficina
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void executeMove(
                            {
                              kind: "plan",
                              planId: plan.id,
                              vehicleId: plan.vehicleId,
                              vehiclePlate: plan.vehiclePlate,
                              serviceType: plan.serviceType,
                              sourceColumn: "upcoming",
                            },
                            "completed",
                          )
                        }
                        className="font-bold text-[#557c26] hover:text-[#43641c] dark:text-[#c4f36b] dark:hover:text-[#d2fb8d] transition-colors"
                      >
                        Concluir &rarr;
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {upcomingPlans.length === 0 && (
              <div className="py-8 text-center text-xs text-slate-400">
                Nenhum lembrete futuro.
              </div>
            )}
          </div>

          {!readOnly && (
            <button
              type="button"
              onClick={onOpenPlanModal}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 py-2 text-[11px] font-bold text-slate-500 transition hover:border-[#84ad45] hover:bg-[#c4f36b]/10 hover:text-[#3d5a1c] dark:border-fleet-border dark:text-slate-400 dark:hover:border-[#c4f36b]/50 dark:hover:text-[#c4f36b]"
            >
              <Icon name="plus" className="size-3.5" />
              Agendar Revisão
            </button>
          )}
        </div>

        {/* COLUNA 4: EM OFICINA / EXECUÇÃO */}
        <div
          onDragOver={(e) => handleDragOver(e, "workshop")}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDragOverColumn((cur) => (cur === "workshop" ? null : cur));
            }
          }}
          onDrop={(e) => handleDrop(e, "workshop")}
          className={`flex min-h-[300px] flex-col rounded-2xl border p-3.5 transition-all duration-200 backdrop-blur-xs ${
            isDropTarget("workshop")
              ? "border-blue-500 bg-blue-50/75 ring-2 ring-blue-500/40 dark:border-blue-400 dark:bg-blue-950/35"
              : isValidDestination("workshop")
                ? "border-dashed border-blue-300 bg-blue-50/40 dark:border-blue-800/70 dark:bg-blue-950/15"
                : "border-blue-200/80 bg-blue-50/30 dark:border-blue-950/40 dark:bg-blue-950/10"
          }`}
        >
          <div className="flex items-center justify-between pb-3 border-b border-blue-200/60 dark:border-blue-900/30">
            <div className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-blue-500" />
              <span className="text-xs font-bold text-blue-800 dark:text-blue-300">Em Oficina / Execução</span>
            </div>
            <span className="rounded-full bg-blue-200/80 px-2 py-0.5 text-[11px] font-extrabold text-blue-900 dark:bg-blue-900/60 dark:text-blue-200 tabular-nums">
              {workshopTotalCount}
            </span>
          </div>

          {isDropTarget("workshop") && (
            <div className="mt-2.5 rounded-xl border border-dashed border-blue-400 bg-blue-100/70 px-2.5 py-2 text-center text-[11px] font-bold text-blue-800 dark:bg-blue-950/60 dark:text-blue-200">
              {DROP_HINTS.workshop}
            </div>
          )}

          <div className="mt-3 space-y-3 flex-1">
            {workshopPlans.map((plan) => {
              const isBeingDragged = dragging?.kind === "plan" && dragging.planId === plan.id;
              return (
                <div
                  key={`plan-${plan.id}`}
                  draggable={!readOnly}
                  onDragStart={(e) =>
                    startDrag(e, {
                      kind: "plan",
                      planId: plan.id,
                      vehicleId: plan.vehicleId,
                      vehiclePlate: plan.vehiclePlate,
                      serviceType: plan.serviceType,
                      sourceColumn: "workshop",
                    })
                  }
                  onDragEnd={endDrag}
                  className={`group rounded-xl border border-blue-200/90 bg-white p-3.5 shadow-xs dark:border-fleet-border dark:bg-fleet-raised text-xs transition-all ${
                    !readOnly ? "cursor-grab active:cursor-grabbing" : ""
                  } ${
                    isBeingDragged
                      ? "opacity-45 scale-[0.97] ring-2 ring-blue-400"
                      : "hover:-translate-y-0.5 hover:shadow-md hover:border-blue-300 dark:hover:border-blue-800/60"
                  }`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <div className="flex items-center gap-1.5">
                      {!readOnly && <GripDots />}
                      <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-800 border border-slate-300 dark:bg-fleet-base dark:text-slate-100 dark:border-slate-700">
                        {plan.vehiclePlate}
                      </span>
                    </div>
                    <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                      Em Oficina
                    </span>
                  </div>
                  <p className="mt-2 font-bold text-slate-800 dark:text-slate-100 text-xs">
                    {serviceLabels[plan.serviceType]}
                  </p>
                  <p className="mt-0.5 text-[11px] text-blue-600 dark:text-blue-400">
                    {plan.vehicleMake || plan.vehicleModel
                      ? `${plan.vehicleMake} ${plan.vehicleModel}`.trim()
                      : "Em Execução"}
                  </p>
                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-fleet-border flex items-center justify-between gap-2 text-[11px]">
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() =>
                          void executeMove(
                            {
                              kind: "plan",
                              planId: plan.id,
                              vehicleId: plan.vehicleId,
                              vehiclePlate: plan.vehiclePlate,
                              serviceType: plan.serviceType,
                              sourceColumn: "workshop",
                            },
                            "completed",
                          )
                        }
                        className="font-bold text-[#557c26] hover:text-[#43641c] dark:text-[#c4f36b] dark:hover:text-[#d2fb8d] transition-colors"
                      >
                        Concluir ✓
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onInspectVehicleOs(plan.vehiclePlate)}
                      className="font-bold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors ml-auto"
                    >
                      Ver OS &rarr;
                    </button>
                  </div>
                </div>
              );
            })}

            {standaloneWorkshopVehicles.map((v) => {
              const isBeingDragged = dragging?.kind === "workshop" && dragging.vehicleId === v.id;
              return (
                <div
                  key={`vehicle-${v.id}`}
                  draggable={!readOnly}
                  onDragStart={(e) =>
                    startDrag(e, {
                      kind: "workshop",
                      vehicleId: v.id,
                      vehiclePlate: v.plate,
                      sourceColumn: "workshop",
                    })
                  }
                  onDragEnd={endDrag}
                  className={`group rounded-xl border border-blue-200/90 bg-white p-3.5 shadow-xs dark:border-fleet-border dark:bg-fleet-raised text-xs transition-all ${
                    !readOnly ? "cursor-grab active:cursor-grabbing" : ""
                  } ${
                    isBeingDragged
                      ? "opacity-45 scale-[0.97] ring-2 ring-blue-400"
                      : "hover:-translate-y-0.5 hover:shadow-md hover:border-blue-300 dark:hover:border-blue-800/60"
                  }`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <div className="flex items-center gap-1.5">
                      {!readOnly && <GripDots />}
                      <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-800 border border-slate-300 dark:bg-fleet-base dark:text-slate-100 dark:border-slate-700">
                        {v.plate}
                      </span>
                    </div>
                    <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                      {v.status === "waiting_part" ? "Peça" : "Serviço"}
                    </span>
                  </div>
                  <p className="mt-2 font-bold text-slate-800 dark:text-slate-100 text-xs">
                    {v.make} {v.model}
                  </p>
                  <p className="mt-0.5 text-[11px] text-blue-600 dark:text-blue-400">
                    {v.status === "waiting_part"
                      ? "Aguardando Peça"
                      : v.status === "waiting_service"
                        ? "Aguardando Box"
                        : "Em Manutenção"}
                  </p>
                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-fleet-border flex items-center justify-between gap-2 text-[11px]">
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() =>
                          void executeMove(
                            {
                              kind: "workshop",
                              vehicleId: v.id,
                              vehiclePlate: v.plate,
                              sourceColumn: "workshop",
                            },
                            "completed",
                          )
                        }
                        className="font-bold text-[#557c26] hover:text-[#43641c] dark:text-[#c4f36b] dark:hover:text-[#d2fb8d] transition-colors"
                      >
                        Liberar ✓
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onInspectVehicleOs(v.plate)}
                      className="font-bold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors ml-auto"
                    >
                      Ver OS &rarr;
                    </button>
                  </div>
                </div>
              );
            })}
            {workshopTotalCount === 0 && (
              <div className="py-8 text-center text-xs text-slate-400">
                Nenhum veículo em oficina.
              </div>
            )}
          </div>
        </div>

        {/* COLUNA 5: CONCLUÍDAS */}
        <div
          onDragOver={(e) => handleDragOver(e, "completed")}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDragOverColumn((cur) => (cur === "completed" ? null : cur));
            }
          }}
          onDrop={(e) => handleDrop(e, "completed")}
          className={`flex min-h-[300px] flex-col rounded-2xl border p-3.5 transition-all duration-200 backdrop-blur-xs ${
            isDropTarget("completed")
              ? "border-[#557c26] bg-[#c4f36b]/20 ring-2 ring-[#c4f36b]/60 dark:border-[#c4f36b] dark:bg-[#c4f36b]/15"
              : isValidDestination("completed")
                ? "border-dashed border-[#84ad45]/70 bg-[#f6faf0]/70 dark:border-[#c4f36b]/50 dark:bg-[#c4f36b]/[0.05]"
                : "border-slate-200/80 bg-white/60 dark:border-fleet-border dark:bg-fleet-surface/80"
          }`}
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-200/60 dark:border-fleet-border">
            <div className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-[#557c26] dark:bg-[#c4f36b] dark:shadow-[0_0_8px_#c4f36b]" />
              <span className="text-xs font-bold text-slate-700 dark:text-[#c4f36b]">Concluídas</span>
            </div>
            <span className="rounded-full bg-[#c4f36b]/20 px-2 py-0.5 text-[11px] font-extrabold text-[#3d5a1c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b] tabular-nums">
              {completedPlans.length}
            </span>
          </div>

          {isDropTarget("completed") && (
            <div className="mt-2.5 rounded-xl border border-dashed border-[#557c26] bg-[#c4f36b]/25 px-2.5 py-2 text-center text-[11px] font-bold text-[#3d5a1c] dark:border-[#c4f36b] dark:text-[#c4f36b]">
              {DROP_HINTS.completed}
            </div>
          )}

          <div className="mt-3 space-y-3 flex-1">
            {completedPlans.map((plan) => {
              const isBeingDragged = dragging?.kind === "plan" && dragging.planId === plan.id;
              const completedDate = plan.completedAt ?? plan.nextServiceAt;
              return (
                <div
                  key={plan.id}
                  draggable={!readOnly}
                  onDragStart={(e) =>
                    startDrag(e, {
                      kind: "plan",
                      planId: plan.id,
                      vehicleId: plan.vehicleId,
                      vehiclePlate: plan.vehiclePlate,
                      serviceType: plan.serviceType,
                      sourceColumn: "completed",
                    })
                  }
                  onDragEnd={endDrag}
                  className={`group rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-xs dark:border-fleet-border dark:bg-fleet-raised text-xs transition-all ${
                    !readOnly ? "cursor-grab active:cursor-grabbing" : ""
                  } ${
                    isBeingDragged
                      ? "opacity-45 scale-[0.97] ring-2 ring-[#c4f36b]"
                      : "hover:-translate-y-0.5 hover:shadow-md hover:border-[#c4f36b]/40"
                  }`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <div className="flex items-center gap-1.5">
                      {!readOnly && <GripDots />}
                      <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-800 border border-slate-300 dark:bg-fleet-base dark:text-slate-100 dark:border-slate-700">
                        {plan.vehiclePlate}
                      </span>
                    </div>
                    <span className="rounded-full bg-[#c4f36b]/20 px-2 py-0.5 text-[10px] font-bold text-[#3d5a1c] dark:bg-[#c4f36b]/20 dark:text-[#c4f36b]">
                      OK
                    </span>
                  </div>
                  <p className="mt-2 font-bold text-slate-800 dark:text-slate-100 text-xs">
                    {serviceLabels[plan.serviceType]}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#557c26] dark:text-[#c4f36b]">
                    Concluída em {new Date(`${completedDate}T00:00:00`).toLocaleDateString("pt-BR")}
                  </p>
                </div>
              );
            })}
            {completedPlans.length === 0 && (
              <div className="py-8 text-center text-xs text-slate-400">
                Nenhuma revisão concluída no quadro.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
