import { useState, useEffect, type FormEvent } from "react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { NativeSelect } from "../../components/ui/native-select";
import { Icon } from "../../components/Icon";
import {
  saveOdometerReading,
  savePreventivePlan,
  saveVehicleService,
  serviceLabels,
  type PreventiveMaintenanceData,
  type PreventivePlanServiceType,
  type PreventiveServiceType,
} from "./api";
import type { Driver } from "../drivers/types";

export interface MaintenanceModalsProps {
  activeModal: "reading" | "plan" | "service" | null;
  initialServiceContext?: { vehicleId: number; serviceType: PreventiveServiceType } | null;
  onClose: () => void;
  onSuccess: (notice: string) => void;
  onError: (error: string) => void;
  data: PreventiveMaintenanceData | null;
  drivers: Driver[];
}

function localDateValue(offsetDays = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

function formatKm(value: number | null): string {
  return value === null ? "KM não informado" : `${value.toLocaleString("pt-BR")} km`;
}

const fieldClass = "mt-1.5 h-9 w-full text-xs";

export function MaintenanceModals({
  activeModal,
  initialServiceContext,
  onClose,
  onSuccess,
  onError,
  data,
  drivers,
}: MaintenanceModalsProps) {
  const [saving, setSaving] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  // Leitura de Odômetro
  const [readingVehicleId, setReadingVehicleId] = useState("");
  const [readingDriverId, setReadingDriverId] = useState("");
  const [readingOdometerKm, setReadingOdometerKm] = useState("");
  const [readingDate, setReadingDate] = useState(localDateValue);

  // Plano Preventivo
  const [planVehicleId, setPlanVehicleId] = useState("");
  const [planType, setPlanType] = useState<PreventivePlanServiceType>("oil_change");
  const [planNextServiceAt, setPlanNextServiceAt] = useState(() => localDateValue(30));

  // Serviço ou Lavagem
  const [serviceVehicleId, setServiceVehicleId] = useState("");
  const [serviceDriverId, setServiceDriverId] = useState("");
  const [serviceType, setServiceType] = useState<PreventiveServiceType>("washing");
  const [serviceDescription, setServiceDescription] = useState("");
  const [serviceOdometerKm, setServiceOdometerKm] = useState("");
  const [serviceDate, setServiceDate] = useState(localDateValue);

  // Sincroniza defaults ao abrir
  useEffect(() => {
    if (data?.vehicles.length) {
      const firstVehicle = data.vehicles[0];
      if (firstVehicle) {
        setReadingVehicleId((prev) => prev || String(firstVehicle.id));
        setPlanVehicleId((prev) => prev || String(firstVehicle.id));
        setServiceVehicleId((prev) => prev || String(firstVehicle.id));
        const activeReadingVehicle =
          data.vehicles.find((v) => String(v.id) === readingVehicleId) ?? firstVehicle;
        const activeServiceVehicle =
          data.vehicles.find((v) => String(v.id) === serviceVehicleId) ?? firstVehicle;
        setReadingOdometerKm((prev) => prev || String(activeReadingVehicle.currentOdometerKm ?? ""));
        setServiceOdometerKm((prev) => prev || String(activeServiceVehicle.currentOdometerKm ?? ""));
      }
    }
    if (drivers.length) {
      setReadingDriverId((prev) => prev || String(drivers[0]?.id ?? ""));
    }
  }, [data, drivers, readingVehicleId, serviceVehicleId]);

  // Preenche veículo e tipo de serviço ao clicar em Concluir/Executar de um card do Kanban
  useEffect(() => {
    if (activeModal === "service" && initialServiceContext) {
      setServiceVehicleId(String(initialServiceContext.vehicleId));
      setServiceType(initialServiceContext.serviceType);
      const vehicle = data?.vehicles.find((v) => v.id === initialServiceContext.vehicleId);
      if (vehicle?.currentOdometerKm !== null && vehicle?.currentOdometerKm !== undefined) {
        setServiceOdometerKm(String(vehicle.currentOdometerKm));
      }
    }
  }, [activeModal, initialServiceContext, data]);

  const existingPlan = data?.plans.find(
    (plan) =>
      plan.vehicleId === Number(planVehicleId) &&
      plan.serviceType === planType,
  );

  useEffect(() => {
    setPlanNextServiceAt(existingPlan?.nextServiceAt ?? localDateValue(30));
  }, [existingPlan]);

  // Limpa erro e fecha ao pressionar Escape
  useEffect(() => {
    setModalError(null);
    if (!activeModal) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeModal, saving, onClose]);

  if (!activeModal) return null;

  async function submitReading(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving("reading");
    setModalError(null);
    try {
      const result = await saveOdometerReading({
        vehicleId: Number(readingVehicleId),
        driverId: Number(readingDriverId),
        occurredAt: readingDate,
        odometerKm: Number(readingOdometerKm),
      });
      onSuccess(
        result.distanceKm === null
          ? "Leitura inicial registrada. A próxima leitura calculará a distância percorrida."
          : `Quilometragem registrada: ${formatKm(result.distanceKm)} percorridos desde a leitura anterior.`,
      );
      setReadingOdometerKm("");
      onClose();
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : "Não foi possível registrar a quilometragem.";
      setModalError(msg);
    } finally {
      setSaving(null);
    }
  }

  async function submitPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving("plan");
    setModalError(null);
    try {
      await savePreventivePlan({
        vehicleId: Number(planVehicleId),
        serviceType: planType,
        nextServiceAt: planNextServiceAt,
      });
      onSuccess(`Lembrete de ${serviceLabels[planType].toLocaleLowerCase("pt-BR")} salvo com sucesso.`);
      onClose();
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : "Não foi possível salvar o lembrete.";
      setModalError(msg);
    } finally {
      setSaving(null);
    }
  }

  async function submitService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving("service");
    setModalError(null);
    try {
      await saveVehicleService({
        vehicleId: Number(serviceVehicleId),
        driverId: serviceDriverId ? Number(serviceDriverId) : null,
        serviceType,
        description: serviceDescription.trim() || null,
        occurredAt: serviceDate,
        odometerKm: serviceType === "washing" ? null : Number(serviceOdometerKm),
      });
      onSuccess(`Serviço de ${serviceLabels[serviceType]} registrado com sucesso.`);
      setServiceDescription("");
      onClose();
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : "Não foi possível registrar o serviço.";
      setModalError(msg);
    } finally {
      setSaving(null);
    }
  }

  return (
    <>
      {/* Modal: Registrar Quilometragem */}
      {activeModal === "reading" && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !saving) onClose();
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-[#dce3da] bg-white p-6 shadow-2xl dark:border-fleet-border dark:bg-fleet-raised animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-[#edf0eb] dark:border-fleet-border">
              <div className="flex items-center gap-2">
                <div className="rounded-lg bg-[#f0f5ec] p-2 text-[#526f37] dark:bg-fleet-highlight dark:text-[#c4f36b]">
                  <Icon name="gauge" className="size-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#17221c] dark:text-[#eff4ef]">Registrar Quilometragem</h3>
                  <p className="text-xs text-[#748078] dark:text-[#a7b2a9]">Atualização de odômetro por motorista</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1 text-[#748078] hover:bg-gray-100 dark:hover:bg-fleet-highlight"
              >
                <Icon name="close" className="size-5" />
              </button>
            </div>

            {modalError && (
              <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                {modalError}
              </p>
            )}

            <form onSubmit={submitReading} className="mt-4 space-y-3.5">
              <label className="block text-xs font-semibold text-[#17221c] dark:text-[#eff4ef]">
                Veículo
                <NativeSelect
                  required
                  value={readingVehicleId}
                  onChange={(event) => {
                    const id = event.target.value;
                    setReadingVehicleId(id);
                    setReadingOdometerKm(
                      String((data?.vehicles ?? []).find((vehicle) => vehicle.id === Number(id))?.currentOdometerKm ?? ""),
                    );
                  }}
                  className={fieldClass}
                >
                  {(data?.vehicles ?? []).map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.plate} · {vehicle.make} {vehicle.model} ({formatKm(vehicle.currentOdometerKm)})
                    </option>
                  ))}
                </NativeSelect>
              </label>

              <label className="block text-xs font-semibold text-[#17221c] dark:text-[#eff4ef]">
                Motorista
                <NativeSelect
                  required
                  value={readingDriverId}
                  onChange={(event) => setReadingDriverId(event.target.value)}
                  className={fieldClass}
                >
                  {drivers.map((driver) => (
                    <option key={driver.id} value={driver.id}>{driver.fullName}</option>
                  ))}
                </NativeSelect>
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-[#17221c] dark:text-[#eff4ef]">
                  Quilometragem atual
                  <Input
                    required
                    type="number"
                    min={0}
                    step={1}
                    value={readingOdometerKm}
                    onChange={(event) => setReadingOdometerKm(event.target.value)}
                    className={fieldClass}
                  />
                </label>
                <label className="block text-xs font-semibold text-[#17221c] dark:text-[#eff4ef]">
                  Data da Leitura
                  <Input
                    required
                    type="date"
                    value={readingDate}
                    onChange={(event) => setReadingDate(event.target.value)}
                    className={fieldClass}
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#edf0eb] dark:border-fleet-border">
                <Button type="button" variant="outline" size="sm" onClick={onClose}>
                  Cancelar
                </Button>
                <Button type="submit" size="sm" disabled={saving !== null} className="bg-[#557c26] text-white hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c]">
                  {saving === "reading" ? "Salvando..." : "Salvar Leitura"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Configurar Lembrete Preventivo */}
      {activeModal === "plan" && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !saving) onClose();
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-[#dce3da] bg-white p-6 shadow-2xl dark:border-fleet-border dark:bg-fleet-raised animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-[#edf0eb] dark:border-fleet-border">
              <div className="flex items-center gap-2">
                <div className="rounded-lg bg-[#f0f5ec] p-2 text-[#526f37] dark:bg-fleet-highlight dark:text-[#c4f36b]">
                  <Icon name="calendar" className="size-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#17221c] dark:text-[#eff4ef]">
                    {existingPlan ? "Atualizar Lembrete" : "Novo Lembrete Preventivo"}
                  </h3>
                  <p className="text-xs text-[#748078] dark:text-[#a7b2a9]">Programação de revisão periódica</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1 text-[#748078] hover:bg-gray-100 dark:hover:bg-fleet-highlight"
              >
                <Icon name="close" className="size-5" />
              </button>
            </div>

            {modalError && (
              <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                {modalError}
              </p>
            )}

            <form onSubmit={submitPlan} className="mt-4 space-y-3.5">
              <label className="block text-xs font-semibold text-[#17221c] dark:text-[#eff4ef]">
                Veículo
                <NativeSelect
                  required
                  value={planVehicleId}
                  onChange={(event) => setPlanVehicleId(event.target.value)}
                  className={fieldClass}
                >
                  {(data?.vehicles ?? []).map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.plate} · {vehicle.make} {vehicle.model}
                    </option>
                  ))}
                </NativeSelect>
              </label>

              <label className="block text-xs font-semibold text-[#17221c] dark:text-[#eff4ef]">
                Item da Revisão
                <NativeSelect
                  value={planType}
                  onChange={(event) => setPlanType(event.target.value as typeof planType)}
                  className={fieldClass}
                >
                  {(Object.entries(serviceLabels) as [PreventiveServiceType, string][])
                    .filter(([value]) => value !== "washing" && value !== "other")
                    .map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                </NativeSelect>
              </label>

              <label className="block text-xs font-semibold text-[#17221c] dark:text-[#eff4ef]">
                Data Prevista da Revisão
                <Input
                  required
                  type="date"
                  value={planNextServiceAt}
                  onChange={(event) => setPlanNextServiceAt(event.target.value)}
                  className={fieldClass}
                />
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#edf0eb] dark:border-fleet-border">
                <Button type="button" variant="outline" size="sm" onClick={onClose}>
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving !== null || (data?.vehicles.length ?? 0) === 0 || !planVehicleId}
                  className="bg-[#557c26] text-white hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c]"
                >
                  {saving === "plan" ? "Salvando..." : existingPlan ? "Atualizar Lembrete" : "Salvar Lembrete"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Registrar Serviço ou Lavagem */}
      {activeModal === "service" && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !saving) onClose();
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-[#dce3da] bg-white p-6 shadow-2xl dark:border-fleet-border dark:bg-fleet-raised animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-[#edf0eb] dark:border-fleet-border">
              <div className="flex items-center gap-2">
                <div className="rounded-lg bg-[#f0f5ec] p-2 text-[#526f37] dark:bg-fleet-highlight dark:text-[#c4f36b]">
                  <Icon name="clipboard" className="size-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#17221c] dark:text-[#eff4ef]">Registrar Serviço ou Lavagem</h3>
                  <p className="text-xs text-[#748078] dark:text-[#a7b2a9]">Anotação de manutenção preventiva realizada</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1 text-[#748078] hover:bg-gray-100 dark:hover:bg-fleet-highlight"
              >
                <Icon name="close" className="size-5" />
              </button>
            </div>

            {modalError && (
              <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                {modalError}
              </p>
            )}

            <form onSubmit={submitService} className="mt-4 space-y-3.5">
              <label className="block text-xs font-semibold text-[#17221c] dark:text-[#eff4ef]">
                Veículo
                <NativeSelect
                  required
                  value={serviceVehicleId}
                  onChange={(event) => {
                    const id = event.target.value;
                    setServiceVehicleId(id);
                    setServiceOdometerKm(
                      String((data?.vehicles ?? []).find((vehicle) => vehicle.id === Number(id))?.currentOdometerKm ?? ""),
                    );
                  }}
                  className={fieldClass}
                >
                  {(data?.vehicles ?? []).map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.plate} · {formatKm(vehicle.currentOdometerKm)}
                    </option>
                  ))}
                </NativeSelect>
              </label>

              <label className="block text-xs font-semibold text-[#17221c] dark:text-[#eff4ef]">
                Tipo de Serviço
                <NativeSelect
                  value={serviceType}
                  onChange={(event) => setServiceType(event.target.value as PreventiveServiceType)}
                  className={fieldClass}
                >
                  {(Object.entries(serviceLabels) as [PreventiveServiceType, string][]).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </NativeSelect>
              </label>

              <label className="block text-xs font-semibold text-[#17221c] dark:text-[#eff4ef]">
                Motorista (opcional)
                <NativeSelect
                  value={serviceDriverId}
                  onChange={(event) => setServiceDriverId(event.target.value)}
                  className={fieldClass}
                >
                  <option value="">Não informado</option>
                  {drivers.map((driver) => (
                    <option key={driver.id} value={driver.id}>{driver.fullName}</option>
                  ))}
                </NativeSelect>
              </label>

              {serviceType === "other" && (
                <label className="block text-xs font-semibold text-[#17221c] dark:text-[#eff4ef]">
                  Descrição do Serviço
                  <Input
                    required
                    maxLength={1000}
                    value={serviceDescription}
                    onChange={(event) => setServiceDescription(event.target.value)}
                    placeholder="Detalhes do serviço efetuado"
                    className={fieldClass}
                  />
                </label>
              )}

              <div className={`grid gap-3 ${serviceType === "washing" ? "" : "sm:grid-cols-2"}`}>
                {serviceType !== "washing" && (
                  <label className="block text-xs font-semibold text-[#17221c] dark:text-[#eff4ef]">
                    Quilometragem
                    <Input
                      required
                      type="number"
                      min={0}
                      value={serviceOdometerKm}
                      onChange={(event) => setServiceOdometerKm(event.target.value)}
                      className={fieldClass}
                    />
                  </label>
                )}
                <label className="block text-xs font-semibold text-[#17221c] dark:text-[#eff4ef]">
                  Data da Realização
                  <Input
                    required
                    type="date"
                    value={serviceDate}
                    onChange={(event) => setServiceDate(event.target.value)}
                    className={fieldClass}
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#edf0eb] dark:border-fleet-border">
                <Button type="button" variant="outline" size="sm" onClick={onClose}>
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving !== null || (data?.vehicles.length ?? 0) === 0}
                  className="bg-[#557c26] text-white hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c]"
                >
                  {saving === "service" ? "Salvando..." : "Salvar Serviço"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
