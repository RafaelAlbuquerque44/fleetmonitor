import { useEffect, useState, useMemo, type FormEvent } from "react";
import { Icon } from "../../components/Icon";
import { VehicleStatusBadge } from "./components";
import {
  odometerOperationLabels,
  type OdometerHistoryEntry,
  type Vehicle,
} from "./types";
import { correctVehicleOdometer, listVehicleOdometerHistory } from "./api";
import { listFuelRecords, listMaintenanceRecords, listTires, type FuelRecord, type MaintenanceRecord, type Tire } from "../fleet-records/api";
import { standardTireLifeKm } from "../fleet-records/analytics";
import { OS_STATUS_META } from "../fleet-records/service-order-meta";
import { getPreventiveMaintenance, serviceLabels, type PreventiveMaintenanceData } from "../maintenance/api";
import { listTrips, type TripRecord } from "../trips/api";

export type VehicleDrawerTab =
  | "general"
  | "odometer"
  | "fuel"
  | "maintenance"
  | "tires"
  | "service_orders"
  | "trips";

export function VehicleDetailsDrawer({
  vehicle,
  isOpen,
  readOnly = false,
  initialTab = "general",
  onClose,
  onEdit,
}: {
  vehicle: Vehicle | null;
  isOpen: boolean;
  readOnly?: boolean;
  initialTab?: VehicleDrawerTab;
  onClose: () => void;
  onEdit: (vehicle: Vehicle) => void;
}) {
  const [activeTab, setActiveTab] = useState<VehicleDrawerTab>(initialTab);
  const [loading, setLoading] = useState(false);
  const [fuelList, setFuelList] = useState<FuelRecord[]>([]);
  const [maintenanceList, setMaintenanceList] = useState<MaintenanceRecord[]>([]);
  const [tireList, setTireList] = useState<Tire[]>([]);
  const [preventiveData, setPreventiveData] = useState<PreventiveMaintenanceData | null>(null);
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [odometerHistory, setOdometerHistory] = useState<OdometerHistoryEntry[]>([]);
  const [overrideKm, setOverrideKm] = useState<number | null>(null);

  // Procedimento auditado de correção de hodômetro
  const [showCorrectionForm, setShowCorrectionForm] = useState(false);
  const [correctionKm, setCorrectionKm] = useState("");
  const [correctionJustification, setCorrectionJustification] = useState("");
  const [correctionSaving, setCorrectionSaving] = useState(false);
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [correctionNotice, setCorrectionNotice] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, vehicle]);

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !vehicle) return;
    let active = true;
    setLoading(true);

    async function loadVehicleDetails() {
      try {
        const [fuel, maint, tires, prev, tripList, odoHistory] = await Promise.all([
          listFuelRecords().catch(() => []),
          listMaintenanceRecords().catch(() => []),
          listTires().catch(() => []),
          getPreventiveMaintenance().catch(() => null),
          listTrips().catch(() => []),
          vehicle ? listVehicleOdometerHistory(vehicle.id).catch(() => []) : Promise.resolve([]),
        ]);
        if (!active) return;
        setFuelList(fuel.filter((r) => r.vehicleId === vehicle?.id || r.vehiclePlate === vehicle?.plate));
        setMaintenanceList(maint.filter((r) => r.vehicleId === vehicle?.id || r.vehiclePlate === vehicle?.plate));
        setTireList(tires.filter((t) => t.vehicleId === vehicle?.id || t.vehiclePlate === vehicle?.plate));
        setPreventiveData(prev);
        setTrips(tripList.filter((t) => t.vehicleId === vehicle?.id || t.vehiclePlate === vehicle?.plate));
        setOdometerHistory(odoHistory);
        setOverrideKm(null);
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadVehicleDetails();
    return () => {
      active = false;
    };
  }, [isOpen, vehicle]);

  // Encontrar quilometragem central mais recente do veículo
  const currentKm = useMemo(() => {
    if (!vehicle) return 0;
    if (overrideKm !== null) return overrideKm;
    if (typeof vehicle.currentOdometerKm === "number") return vehicle.currentOdometerKm;
    const fromPreventive = preventiveData?.vehicles.find((v) => v.id === vehicle.id)?.currentOdometerKm;
    if (fromPreventive !== undefined && fromPreventive !== null) return fromPreventive;

    const highestFuelKm = Math.max(0, ...fuelList.map((f) => f.odometerKm));
    return highestFuelKm;
  }, [vehicle, overrideKm, preventiveData, fuelList]);

  async function submitOdometerCorrection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!vehicle) return;
    setCorrectionSaving(true);
    setCorrectionError(null);
    setCorrectionNotice(null);
    try {
      const result = await correctVehicleOdometer(vehicle.id, {
        newOdometerKm: Math.max(0, Math.floor(Number(correctionKm))),
        justification: correctionJustification.trim(),
      });
      setOverrideKm(result.newOdometerKm);
      setShowCorrectionForm(false);
      setCorrectionJustification("");
      setCorrectionNotice(
        `Hodômetro corrigido de ${result.previousOdometerKm.toLocaleString("pt-BR")} km para ${result.newOdometerKm.toLocaleString("pt-BR")} km com auditoria registrada.`,
      );
      const updatedHistory = await listVehicleOdometerHistory(vehicle.id).catch(() => odometerHistory);
      setOdometerHistory(updatedHistory);
    } catch (cause) {
      setCorrectionError(cause instanceof Error ? cause.message : "Não foi possível corrigir o hodômetro.");
    } finally {
      setCorrectionSaving(false);
    }
  }

  // Próxima revisão prevista
  const nextPreventivePlan = useMemo(() => {
    if (!vehicle || !preventiveData) return null;
    return preventiveData.plans
      .filter((p) => p.vehicleId === vehicle.id)
      .sort((a, b) => a.nextServiceAt.localeCompare(b.nextServiceAt))[0] ?? null;
  }, [vehicle, preventiveData]);

  if (!isOpen || !vehicle) return null;

  const tabs: { id: VehicleDrawerTab; label: string; count?: number }[] = [
    { id: "general", label: "Ficha Geral" },
    { id: "odometer", label: "Hodômetro", count: odometerHistory.length },
    { id: "fuel", label: "Abastecimentos", count: fuelList.length },
    { id: "maintenance", label: "Manutenção", count: preventiveData?.plans.filter((p) => p.vehicleId === vehicle.id).length },
    { id: "tires", label: "Pneus", count: tireList.length },
    { id: "service_orders", label: "Ordens de Serviço", count: maintenanceList.length },
    { id: "trips", label: "Histórico de Saídas", count: trips.length },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs transition-opacity duration-200"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="vehicle-drawer-title"
        className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl dark:bg-fleet-raised border-l border-[#e2e7df] dark:border-fleet-border animate-in slide-in-from-right duration-200"
      >
        {/* Header do Drawer */}
        <div className="flex items-center justify-between border-b border-[#edf0eb] px-6 py-4.5 dark:border-fleet-border">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-[#f0f4ec] text-[#4d7224] dark:bg-fleet-highlight dark:text-[#c4f36b]">
              <Icon name="fleet" className="size-5" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="vehicle-drawer-title" className="text-lg font-bold text-[#17221c] dark:text-[#eff4ef]">
                  {vehicle.plate}
                </h2>
                <VehicleStatusBadge status={vehicle.status} />
              </div>
              <p className="text-xs text-[#748078] dark:text-[#a7b2a9]">
                {vehicle.make} {vehicle.model} · Ano {vehicle.year}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!readOnly && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(vehicle);
                }}
                className="rounded-lg border border-[#d8dfd5] px-3 py-1.5 text-xs font-semibold text-[#4a584c] hover:bg-[#f0f3ee] dark:border-fleet-border dark:text-[#eff4ef] dark:hover:bg-fleet-highlight transition"
              >
                Editar
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar painel"
              className="rounded-lg p-1.5 text-[#748078] hover:bg-gray-100 dark:hover:bg-fleet-highlight transition"
            >
              <Icon name="close" className="size-5" />
            </button>
          </div>
        </div>

        {/* Abas do Drawer */}
        <div className="flex overflow-x-auto border-b border-[#edf0eb] px-6 text-xs font-semibold dark:border-fleet-border bg-[#fafbf9] dark:bg-fleet-surface">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 border-b-2 py-3 px-3 transition-colors whitespace-nowrap ${
                  isActive
                    ? "border-[#557c26] text-[#3d5a1c] dark:border-[#c4f36b] dark:text-[#c4f36b]"
                    : "border-transparent text-[#67776b] hover:text-[#17221c] dark:text-[#90a094] dark:hover:text-white"
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && tab.count > 0 && (
                  <span className="rounded-full bg-black/5 px-1.5 py-0.2 text-[10px] dark:bg-white/10">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Conteúdo da Aba */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-xs text-[#748078] dark:text-[#a7b2a9]">
              <Icon name="refresh" className="size-5 animate-spin text-[#65912c] mb-2" />
              <p>Carregando histórico do veículo...</p>
            </div>
          ) : (
            <>
              {/* ABA 1: GERAL */}
              {activeTab === "general" && (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-[#e2e7df] bg-[#fcfdfb] p-3.5 dark:border-fleet-border dark:bg-fleet-surface">
                      <p className="text-[11px] text-[#748078] dark:text-[#a7b2a9]">Quilometragem Atual</p>
                      <p className="mt-1 text-xl font-bold text-[#17221c] dark:text-[#eff4ef] tabular-nums">
                        {currentKm > 0 ? `${currentKm.toLocaleString("pt-BR")} km` : "Não informada"}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[#e2e7df] bg-[#fcfdfb] p-3.5 dark:border-fleet-border dark:bg-fleet-surface">
                      <p className="text-[11px] text-[#748078] dark:text-[#a7b2a9]">Próxima Revisão</p>
                      <p className="mt-1 text-sm font-bold text-[#526f37] dark:text-[#c4f36b]">
                        {nextPreventivePlan
                          ? new Date(`${nextPreventivePlan.nextServiceAt}T00:00:00`).toLocaleDateString("pt-BR")
                          : "Em dia / Não agendada"}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[#e2e7df] bg-[#fcfdfb] p-3.5 dark:border-fleet-border dark:bg-fleet-surface">
                      <p className="text-[11px] text-[#748078] dark:text-[#a7b2a9]">Situação da OS</p>
                      <p className="mt-1 text-sm font-bold text-[#17221c] dark:text-[#eff4ef]">
                        {maintenanceList.filter((m) => m.status !== "completed").length > 0
                          ? `${maintenanceList.filter((m) => m.status !== "completed").length} aberta(s)`
                          : "Nenhuma pendente"}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#e2e7df] bg-white p-4.5 dark:border-fleet-border dark:bg-fleet-surface space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#69796c] dark:text-[#90a294]">
                      Dados Cadastrais do Ativo
                    </h3>
                    <div className="grid grid-cols-2 gap-y-3 text-xs">
                      <div>
                        <span className="text-[#748078] dark:text-[#a7b2a9] block">Placa</span>
                        <span className="font-semibold text-sm">{vehicle.plate}</span>
                      </div>
                      <div>
                        <span className="text-[#748078] dark:text-[#a7b2a9] block">Número do Chassi (VIN)</span>
                        <span className="font-semibold font-mono">{vehicle.chassisNumber ?? "Não cadastrado"}</span>
                      </div>
                      <div>
                        <span className="text-[#748078] dark:text-[#a7b2a9] block">Fabricante / Marca</span>
                        <span className="font-semibold">{vehicle.make}</span>
                      </div>
                      <div>
                        <span className="text-[#748078] dark:text-[#a7b2a9] block">Modelo Comercial</span>
                        <span className="font-semibold">{vehicle.model}</span>
                      </div>
                      <div>
                        <span className="text-[#748078] dark:text-[#a7b2a9] block">Ano de Fabricação</span>
                        <span className="font-semibold">{vehicle.year}</span>
                      </div>
                      <div>
                        <span className="text-[#748078] dark:text-[#a7b2a9] block">Status Operacional</span>
                        <VehicleStatusBadge status={vehicle.status} />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ABA 2: ABASTECIMENTOS */}
              {activeTab === "fuel" && (
                <div className="space-y-4">
                  {fuelList.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[#748078] dark:text-[#a7b2a9]">
                      Nenhum registro de abastecimento para este veículo.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-[#e2e7df] dark:border-fleet-border">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#f8faf7] text-[11px] font-semibold text-[#77837a] dark:bg-fleet-surface dark:text-[#a7b2a9]">
                          <tr>
                            <th className="px-3.5 py-2.5">Data</th>
                            <th className="px-3.5 py-2.5">Motorista</th>
                            <th className="px-3.5 py-2.5">Litros</th>
                            <th className="px-3.5 py-2.5">Valor</th>
                            <th className="px-3.5 py-2.5">Odômetro</th>
                            <th className="px-3.5 py-2.5">Consumo</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#edf0eb] dark:divide-fleet-border">
                          {fuelList.map((r) => (
                            <tr key={r.id}>
                              <td className="px-3.5 py-2.5">{new Date(`${r.occurredAt.slice(0, 10)}T00:00:00`).toLocaleDateString("pt-BR")}</td>
                              <td className="px-3.5 py-2.5">{r.driverName}</td>
                              <td className="px-3.5 py-2.5">{(r.litersMilliliters / 1000).toFixed(1)} L</td>
                              <td className="px-3.5 py-2.5">{(r.amountCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</td>
                              <td className="px-3.5 py-2.5">{r.odometerKm.toLocaleString("pt-BR")} km</td>
                              <td className="px-3.5 py-2.5 font-bold text-[#557c26] dark:text-[#c4f36b]">
                                {r.consumptionKmpl ? `${r.consumptionKmpl.toFixed(1)} km/L` : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* ABA 3: MANUTENÇÃO PREVENTIVA */}
              {activeTab === "maintenance" && (
                <div className="space-y-3">
                  {!preventiveData || preventiveData.plans.filter((p) => p.vehicleId === vehicle.id).length === 0 ? (
                    <p className="py-8 text-center text-xs text-[#748078] dark:text-[#a7b2a9]">
                      Nenhum plano preventivo configurado para este veículo.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {preventiveData.plans
                        .filter((p) => p.vehicleId === vehicle.id)
                        .map((p) => {
                          const todayDate = new Date();
                          todayDate.setMinutes(todayDate.getMinutes() - todayDate.getTimezoneOffset());
                          const todayIso = todayDate.toISOString().slice(0, 10);
                          const dueDate = new Date(`${p.nextServiceAt.slice(0, 10)}T00:00:00`);
                          const isOverdue = p.nextServiceAt.slice(0, 10) < todayIso;
                          return (
                            <div
                              key={p.id}
                              className="flex items-center justify-between rounded-lg border border-[#e2e7df] p-3 dark:border-fleet-border dark:bg-fleet-surface"
                            >
                              <div>
                                <p className="font-bold text-xs">{serviceLabels[p.serviceType]}</p>
                                <p className="text-[11px] text-[#748078] dark:text-[#a7b2a9]">
                                  Data Prevista: {dueDate.toLocaleDateString("pt-BR")}
                                </p>
                              </div>
                              <span
                                className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                                  isOverdue
                                    ? "bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300"
                                    : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                                }`}
                              >
                                {isOverdue ? "Vencida" : "Em dia"}
                              </span>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              )}

              {/* ABA 4: PNEUS */}
              {activeTab === "tires" && (
                <div className="space-y-3">
                  {tireList.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[#748078] dark:text-[#a7b2a9]">
                      Nenhum pneu vinculado a este veículo.
                    </p>
                  ) : (
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {tireList.map((t) => {
                        const lifePercent = Math.min(100, Math.round((t.usageKm / standardTireLifeKm) * 100));
                        return (
                          <div
                            key={t.id}
                            className="rounded-lg border border-[#e2e7df] p-3 dark:border-fleet-border dark:bg-fleet-surface"
                          >
                            <div className="flex justify-between items-start text-xs">
                              <div>
                                <p className="font-bold">{t.position}</p>
                                <p className="text-[11px] text-[#748078] dark:text-[#a7b2a9]">{t.brand} · Inst.: {t.installedOdometerKm.toLocaleString("pt-BR")} km</p>
                              </div>
                              <span className="text-[10px] font-bold text-[#557c26] dark:text-[#c4f36b]">
                                {t.usageKm.toLocaleString("pt-BR")} km
                              </span>
                            </div>
                            <div className="mt-2.5 h-1.5 w-full rounded-full bg-gray-100 dark:bg-fleet-border overflow-hidden">
                              <div
                                className={`h-full rounded-full ${lifePercent > 90 ? "bg-red-500" : lifePercent > 70 ? "bg-amber-500" : "bg-[#557c26] dark:bg-[#c4f36b]"}`}
                                style={{ width: `${lifePercent}%` }}
                              />
                            </div>
                            <p className="mt-1 text-right text-[10px] text-[#748078] dark:text-[#a7b2a9]">{lifePercent}% vida gasta</p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* ABA 5: ORDENS DE SERVIÇO */}
              {activeTab === "service_orders" && (
                <div className="space-y-3">
                  {maintenanceList.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[#748078] dark:text-[#a7b2a9]">
                      Nenhuma ordem de serviço aberta ou concluída para este veículo.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {maintenanceList.map((os) => (
                        <div
                          key={os.id}
                          className="flex items-center justify-between rounded-lg border border-[#e2e7df] p-3 dark:border-fleet-border dark:bg-fleet-surface text-xs"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold">OS #{os.id}</span>
                              <span className="text-[11px] text-[#748078] dark:text-[#a7b2a9]">{os.problem}</span>
                            </div>
                            <p className="text-[11px] text-[#748078] dark:text-[#a7b2a9] mt-0.5">
                              Resp.: {os.responsible} · Aberta em {new Date(`${os.startedAt.slice(0, 10)}T00:00:00`).toLocaleDateString("pt-BR")}
                            </p>
                          </div>
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold ${OS_STATUS_META[os.status].badgeClass}`}
                          >
                            {OS_STATUS_META[os.status].label}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ABA 6: HISTÓRICO DE SAÍDAS */}
              {activeTab === "trips" && (
                <div className="space-y-3">
                  {trips.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[#748078] dark:text-[#a7b2a9]">
                      Nenhuma saída registrada para este veículo.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {trips.map((t) => (
                        <div
                          key={t.id}
                          className="rounded-lg border border-[#e2e7df] p-3 dark:border-fleet-border dark:bg-fleet-surface text-xs"
                        >
                          <div className="flex justify-between items-center font-semibold">
                            <span>Destino: {t.destination}</span>
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                                t.status === "in_progress"
                                  ? "bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300"
                                  : t.status === "cancelled"
                                    ? "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300"
                                    : "bg-slate-100 text-slate-700 dark:bg-fleet-highlight dark:text-slate-300"
                              }`}
                            >
                              {t.status === "in_progress" ? "Em rota" : t.status === "cancelled" ? "Cancelada" : "Retornado"}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#748078] dark:text-[#a7b2a9] mt-1">
                            Condutor: {t.driverName} · Saída: {new Date(t.departureAt).toLocaleDateString("pt-BR")} ({t.departureKm.toLocaleString("pt-BR")} km)
                          </p>
                          {t.returnKm !== null && (
                            <p className="text-[11px] text-[#557c26] dark:text-[#c4f36b] mt-0.5 font-medium">
                              Retorno: {t.returnKm.toLocaleString("pt-BR")} km (+{(t.returnKm - t.departureKm).toLocaleString("pt-BR")} km rodados)
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ABA: HISTÓRICO CENTRALIZADO E CORREÇÃO AUDITADA DE HODÔMETRO */}
              {activeTab === "odometer" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e2e7df] bg-[#f8faf7] p-4 dark:border-fleet-border dark:bg-fleet-base">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#6d7a70] dark:text-[#93a097]">
                        Hodômetro Central Atual
                      </span>
                      <p className="mt-1 font-mono text-2xl font-extrabold text-[#17221c] dark:text-[#c4f36b] tabular-nums">
                        {currentKm.toLocaleString("pt-BR")} km
                      </p>
                    </div>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowCorrectionForm((open) => !open);
                          setCorrectionKm(String(currentKm));
                          setCorrectionError(null);
                        }}
                        className="rounded-lg border border-[#d8dfd5] bg-white px-3 py-1.5 text-xs font-bold text-[#3d5a1c] hover:bg-[#f0f3ee] transition dark:border-fleet-border dark:bg-fleet-surface dark:text-[#c4f36b] dark:hover:bg-fleet-highlight"
                      >
                        {showCorrectionForm ? "Fechar Correção" : "Corrigir Hodômetro"}
                      </button>
                    )}
                  </div>

                  {correctionNotice && (
                    <p role="status" className="rounded-xl border border-[#84ad45]/30 bg-[#c4f36b]/15 px-3.5 py-2.5 text-xs font-semibold text-[#3d5a1c] dark:text-[#c4f36b]">
                      {correctionNotice}
                    </p>
                  )}

                  {showCorrectionForm && !readOnly && (
                    <form
                      onSubmit={submitOdometerCorrection}
                      className="space-y-3 rounded-xl border border-amber-300/70 bg-amber-50/50 p-4 text-xs dark:border-amber-800/60 dark:bg-amber-950/20"
                    >
                      <p className="font-bold text-amber-900 dark:text-amber-200">
                        Procedimento Auditado de Correção de Quilometragem
                      </p>
                      <p className="text-[11px] text-amber-800 dark:text-amber-300/90">
                        O valor anterior ({currentKm.toLocaleString("pt-BR")} km), o novo valor, a data/hora e o seu usuário ficarão salvos permanentemente no histórico.
                      </p>
                      {correctionError && (
                        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                          {correctionError}
                        </p>
                      )}
                      <label className="block font-semibold text-[#17221c] dark:text-slate-200">
                        Nova Quilometragem Corrigida (km) *
                        <input
                          required
                          type="number"
                          min={0}
                          step={1}
                          value={correctionKm}
                          onChange={(e) => setCorrectionKm(e.target.value)}
                          className="mt-1 block w-full rounded-lg border border-[#dfe5dd] bg-white px-3 py-2 text-xs text-[#17221c] dark:border-fleet-border dark:bg-fleet-base dark:text-white"
                        />
                      </label>
                      <label className="block font-semibold text-[#17221c] dark:text-slate-200">
                        Justificativa Obrigatória (mín. 10 caracteres) *
                        <textarea
                          required
                          minLength={10}
                          maxLength={500}
                          rows={2}
                          value={correctionJustification}
                          onChange={(e) => setCorrectionJustification(e.target.value)}
                          placeholder="Ex.: Erro de digitação no abastecimento anterior (digitado 550.000 em vez de 55.000 km)."
                          className="mt-1 block w-full rounded-lg border border-[#dfe5dd] bg-white px-3 py-2 text-xs text-[#17221c] dark:border-fleet-border dark:bg-fleet-base dark:text-white"
                        />
                      </label>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowCorrectionForm(false)}
                          className="rounded-lg border border-[#d8dfd5] px-3 py-1.5 text-xs font-semibold text-[#516054] dark:border-fleet-border dark:text-slate-300"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={correctionSaving}
                          className="rounded-lg bg-[#557c26] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] disabled:opacity-60"
                        >
                          {correctionSaving ? "Registrando..." : "Confirmar Correção"}
                        </button>
                      </div>
                    </form>
                  )}

                  {odometerHistory.length === 0 ? (
                    <p className="text-center py-8 text-xs text-[#748078] dark:text-[#a7b2a9]">
                      Nenhuma movimentação registrada no histórico central de hodômetro ainda.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {odometerHistory.map((entry) => (
                        <div
                          key={entry.id}
                          className="rounded-xl border border-[#e2e7df] p-3.5 text-xs dark:border-fleet-border dark:bg-fleet-surface"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                entry.operationType === "correction"
                                  ? "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                                  : "bg-[#c4f36b]/20 text-[#3d5a1c] dark:text-[#c4f36b]"
                              }`}
                            >
                              {odometerOperationLabels[entry.operationType]}
                            </span>
                            <span className="font-mono text-[11px] text-[#748078] dark:text-[#a7b2a9] tabular-nums">
                              {new Date(entry.recordedAt).toLocaleString("pt-BR")}
                            </span>
                          </div>
                          <div className="mt-2 flex items-center gap-2 font-mono text-xs font-bold text-[#17221c] dark:text-white tabular-nums">
                            <span className="text-[#748078] dark:text-[#a7b2a9]">
                              {entry.previousOdometerKm.toLocaleString("pt-BR")} km
                            </span>
                            <span>&rarr;</span>
                            <span className="text-[#557c26] dark:text-[#c4f36b]">
                              {entry.newOdometerKm.toLocaleString("pt-BR")} km
                            </span>
                            {entry.sourceRecordId !== null && (
                              <span className="ml-auto text-[10px] font-normal text-[#748078] dark:text-[#a7b2a9]">
                                Ref. #{entry.sourceRecordId}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-[11px] text-[#748078] dark:text-[#a7b2a9]">
                            Responsável: <strong className="font-semibold">{entry.responsibleUser}</strong>
                          </p>
                          {entry.justification && (
                            <p className="mt-1 text-[11px] text-[#48564a] dark:text-slate-300">
                              {entry.justification}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
