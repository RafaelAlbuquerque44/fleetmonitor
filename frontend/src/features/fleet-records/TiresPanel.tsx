import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Icon } from "../../components/Icon";
import { Button } from "../../components/ui/button";
import type { Vehicle } from "../vehicles/types";
import {
  analyzeTire,
  standardTireLifeKm,
  summarizeTires,
  tireStateLabels,
  type TireLifespanState,
} from "./analytics";
import {
  createTire,
  createTireEvent,
  listTires,
  type Tire,
  type TireEventDraft,
  type TireEventType,
} from "./api";

type Props = {
  vehicles: Vehicle[];
  readOnly: boolean;
  refreshKey: number;
  onChanged: () => void;
};

const eventLabels: Record<TireEventType, string> = {
  installation: "Instalação",
  replacement: "Substituição",
  rotation: "Rodízio",
  calibration: "Calibragem",
  repair: "Reparo",
  retread: "Recapagem",
  inspection: "Inspeção",
  problem: "Problema",
  removal: "Remoção",
  discard: "Descarte",
};

const manualEventTypes: TireEventType[] = [
  "calibration",
  "repair",
  "retread",
  "rotation",
  "inspection",
  "problem",
  "removal",
  "discard",
];

type ChassisSlot = {
  id: string;
  label: string;
  short: string;
  x: number;
  y: number;
  matchKeys: string[];
};

const CHASSIS_SLOTS: ChassisSlot[] = [
  { id: "de", label: "Dianteiro Esquerdo", short: "DE", x: 54, y: 78, matchKeys: ["dianteiro esquerdo", "fl", "de"] },
  { id: "dd", label: "Dianteiro Direito", short: "DD", x: 206, y: 78, matchKeys: ["dianteiro direito", "fr", "dd"] },
  { id: "tee", label: "Traseiro Esquerdo Externo", short: "TEE", x: 34, y: 215, matchKeys: ["traseiro esquerdo externo", "traseiro esquerdo", "rl", "tee"] },
  { id: "tei", label: "Traseiro Esquerdo Interno", short: "TEI", x: 70, y: 215, matchKeys: ["traseiro esquerdo interno", "tei"] },
  { id: "tdi", label: "Traseiro Direito Interno", short: "TDI", x: 190, y: 215, matchKeys: ["traseiro direito interno", "tdi"] },
  { id: "tde", label: "Traseiro Direito Externo", short: "TDE", x: 226, y: 215, matchKeys: ["traseiro direito externo", "traseiro direito", "rr", "tde"] },
  { id: "estepe", label: "Estepe", short: "EST", x: 130, y: 298, matchKeys: ["estepe", "sobressalente", "spare"] },
];

function localDateValue() {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

function formatDateBr(isoDate: string) {
  return new Date(`${isoDate.slice(0, 10)}T00:00:00`).toLocaleDateString("pt-BR");
}

function matchesSlotKey(position: string, key: string) {
  const norm = position.trim().toLowerCase();
  if (key.length <= 3) {
    return new RegExp(`(^|[\\s\\-_/])${key}($|[\\s\\-_/])`, "i").test(norm);
  }
  return norm.includes(key);
}

function formatTireName(tire: Tire) {
  return [tire.brand, tire.model].filter(Boolean).join(" ");
}

function getTireTone(state: TireLifespanState, usagePercent: number, isRemoved: boolean) {
  if (isRemoved) {
    return {
      stroke: "#94a3b8",
      strokeClass: "text-slate-400",
      barClass: "bg-slate-400",
      fill: "rgba(148,163,184,0.18)",
      text: "text-slate-500 dark:text-slate-400",
      badge: "bg-slate-100 text-slate-600 dark:bg-fleet-highlight dark:text-slate-300",
    };
  }
  if (state === "exceeded" || usagePercent >= 90) {
    return {
      stroke: "#f43f5e",
      strokeClass: "text-rose-500",
      barClass: "bg-rose-500",
      fill: "rgba(244,63,94,0.22)",
      text: "text-rose-600 dark:text-rose-400",
      badge: "bg-rose-500/15 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
    };
  }
  if (state === "attention" || usagePercent >= 75) {
    return {
      stroke: "#f59e0b",
      strokeClass: "text-amber-500",
      barClass: "bg-amber-500",
      fill: "rgba(245,158,11,0.22)",
      text: "text-amber-600 dark:text-amber-400",
      badge: "bg-amber-500/15 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
    };
  }
  return {
    stroke: "#c4f36b",
    strokeClass: "text-[#557c26] dark:text-[#c4f36b]",
    barClass: "bg-[#557c26] dark:bg-[#c4f36b]",
    fill: "rgba(196,243,107,0.22)",
    text: "text-[#557c26] dark:text-[#c4f36b]",
    badge: "bg-[#c4f36b]/25 text-[#3d5a1c] dark:bg-[#c4f36b]/15 dark:text-[#c4f36b]",
  };
}

function getEventBadgeTone(type: TireEventType) {
  switch (type) {
    case "installation":
      return "bg-[#c4f36b]/20 text-[#3d5a1c] dark:text-[#c4f36b]";
    case "replacement":
    case "removal":
    case "discard":
      return "bg-rose-500/15 text-rose-700 dark:text-rose-300";
    case "rotation":
      return "bg-blue-500/15 text-blue-700 dark:text-blue-300";
    case "repair":
    case "retread":
    case "problem":
      return "bg-amber-500/15 text-amber-700 dark:text-amber-300";
    default:
      return "bg-slate-200/70 text-slate-700 dark:bg-fleet-highlight dark:text-slate-300";
  }
}

const inputClass =
  "mt-1 block w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#557c26] focus:outline-none dark:border-fleet-border dark:bg-fleet-base dark:text-white dark:focus:border-[#c4f36b]";

export function TiresPanel({ vehicles, readOnly, refreshKey, onChanged }: Props) {
  const [tires, setTires] = useState<Tire[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  // Seleção do mapa de eixos e inspetor
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(() => String(vehicles[0]?.id ?? ""));
  const [selectedTireId, setSelectedTireId] = useState<number | null>(null);

  // Gaveta de Histórico Permanente
  const [historyTireId, setHistoryTireId] = useState<number | null>(null);

  // Filtros da área inferior
  const [filterVehicleId, setFilterVehicleId] = useState<string>("all");
  const [filterPosition, setFilterPosition] = useState<string>("all");
  const [filterSituation, setFilterSituation] = useState<"active" | "alerts" | "removed" | "all">("active");
  const [searchQuery, setSearchQuery] = useState("");

  // Modais
  const [modalMode, setModalMode] = useState<"install" | "event" | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  // Form instalar / substituir
  const [formVehicleId, setFormVehicleId] = useState(String(vehicles[0]?.id ?? ""));
  const [position, setPosition] = useState("Dianteiro Esquerdo");
  const [brand, setBrand] = useState("");
  const [model, setModel] = useState("");
  const [size, setSize] = useState("295/80 R22.5");
  const [serialCode, setSerialCode] = useState("");
  const [expectedLifeKm, setExpectedLifeKm] = useState(String(standardTireLifeKm));
  const [installedAt, setInstalledAt] = useState(localDateValue);
  const [installedOdometerKm, setInstalledOdometerKm] = useState("");

  // Form evento / rodízio
  const [eventTireId, setEventTireId] = useState("");
  const [eventType, setEventType] = useState<TireEventType>("calibration");
  const [targetPosition, setTargetPosition] = useState("");
  const [description, setDescription] = useState("");
  const [eventDate, setEventDate] = useState(localDateValue);
  const [eventOdometerKm, setEventOdometerKm] = useState("");

  useEffect(() => {
    if (!selectedVehicleId && vehicles.length > 0) {
      setSelectedVehicleId(String(vehicles[0]?.id));
    }
    if (!formVehicleId && vehicles.length > 0) {
      setFormVehicleId(String(vehicles[0]?.id));
    }
  }, [vehicles, selectedVehicleId, formVehicleId]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const result = await listTires();
        if (active) {
          setTires(result);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Não foi possível carregar os pneus.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [refreshKey, refresh]);

  useEffect(() => {
    if (!modalMode && historyTireId === null) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) {
        if (modalMode) setModalMode(null);
        else setHistoryTireId(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalMode, historyTireId, saving]);

  const today = localDateValue();
  const summary = useMemo(() => summarizeTires(tires, today), [tires, today]);
  const activeTires = useMemo(() => tires.filter((t) => t.removedAt === null), [tires]);

  // Estima o hodômetro mais recente conhecido por veículo (a partir dos pneus/eventos existentes)
  const vehicleLatestKmMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const tire of tires) {
      const candidateKm = Math.max(
        tire.installedOdometerKm + tire.usageKm,
        tire.removedOdometerKm ?? 0,
        ...tire.events.map((e) => e.odometerKm),
      );
      map.set(tire.vehicleId, Math.max(map.get(tire.vehicleId) ?? 0, candidateKm));
    }
    return map;
  }, [tires]);

  // Pneus ativos do veículo selecionado no Mapa de Eixos
  const vehicleActiveTires = useMemo(() => {
    const vid = Number(selectedVehicleId);
    return activeTires.filter((t) => t.vehicleId === vid);
  }, [activeTires, selectedVehicleId]);

  // Mapeia cada slot do chassi para o pneu ativo correspondente
  const slotToTire = useMemo(() => {
    const map = new Map<string, Tire>();
    const usedIds = new Set<number>();
    for (const slot of CHASSIS_SLOTS) {
      const match = vehicleActiveTires.find(
        (t) =>
          !usedIds.has(t.id) &&
          slot.matchKeys.some((k) => matchesSlotKey(t.position, k)),
      );
      if (match) {
        map.set(slot.id, match);
        usedIds.add(match.id);
      }
    }
    return map;
  }, [vehicleActiveTires]);

  // Mantém o pneu selecionado sincronizado com o veículo selecionado no Mapa de Eixos
  const selectedTire = useMemo(() => {
    const vid = Number(selectedVehicleId);
    const byId = tires.find((t) => t.id === selectedTireId);
    if (byId && byId.vehicleId === vid) return byId;
    return vehicleActiveTires[0] ?? tires.find((t) => t.vehicleId === vid) ?? null;
  }, [tires, selectedTireId, selectedVehicleId, vehicleActiveTires]);

  const selectedAnalysis = useMemo(
    () => (selectedTire ? analyzeTire(selectedTire, today) : null),
    [selectedTire, today],
  );

  const historyTire = useMemo(
    () => (historyTireId !== null ? tires.find((t) => t.id === historyTireId) ?? null : null),
    [tires, historyTireId],
  );

  const avgActiveUsageKm = useMemo(() => {
    if (activeTires.length === 0) return 0;
    return Math.round(activeTires.reduce((s, t) => s + t.usageKm, 0) / activeTires.length);
  }, [activeTires]);

  // Lista filtrada na área inferior
  const filteredTires = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return tires.filter((tire) => {
      if (filterVehicleId !== "all" && String(tire.vehicleId) !== filterVehicleId) return false;
      if (filterPosition !== "all" && tire.position.toLowerCase() !== filterPosition.toLowerCase()) return false;
      const analysis = analyzeTire(tire, today);
      if (filterSituation === "active" && tire.removedAt !== null) return false;
      if (filterSituation === "removed" && tire.removedAt === null) return false;
      if (filterSituation === "alerts") {
        if (tire.removedAt !== null) return false;
        if (analysis.state !== "attention" && analysis.state !== "exceeded" && analysis.problemCount < 2) {
          return false;
        }
      }
      if (query) {
        const haystack = [
          tire.vehiclePlate,
          tire.position,
          tire.brand,
          tire.model ?? "",
          tire.size ?? "",
          tire.serialCode ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [tires, filterVehicleId, filterPosition, filterSituation, searchQuery, today]);

  // Verifica se já existe pneu ativo na posição selecionada no modal de instalação
  const existingTireInFormPosition = useMemo(() => {
    const vid = Number(formVehicleId);
    return (
      activeTires.find(
        (t) => t.vehicleId === vid && t.position.toLowerCase() === position.toLowerCase(),
      ) ?? null
    );
  }, [activeTires, formVehicleId, position]);

  const eventSelectedTire = useMemo(
    () => activeTires.find((t) => String(t.id) === eventTireId) ?? null,
    [activeTires, eventTireId],
  );

  const rotationSwapTarget = useMemo(() => {
    if (eventType !== "rotation" || !eventSelectedTire || !targetPosition) return null;
    return (
      activeTires.find(
        (t) =>
          t.vehicleId === eventSelectedTire.vehicleId &&
          t.id !== eventSelectedTire.id &&
          t.position.toLowerCase() === targetPosition.toLowerCase(),
      ) ?? null
    );
  }, [eventType, eventSelectedTire, targetPosition, activeTires]);

  function openInstallModal(presetVehicleId?: number, presetPosition?: string) {
    const targetVid = presetVehicleId ?? (Number(selectedVehicleId) || vehicles[0]?.id || 0);
    setModalError(null);
    setFormVehicleId(String(targetVid || ""));
    setPosition(presetPosition ?? "Dianteiro Esquerdo");
    setBrand("");
    setModel("");
    setSize("295/80 R22.5");
    setSerialCode("");
    setExpectedLifeKm(String(standardTireLifeKm));
    setInstalledAt(localDateValue());
    const knownKm = targetVid ? vehicleLatestKmMap.get(targetVid) : undefined;
    setInstalledOdometerKm(knownKm ? String(knownKm) : "");
    setModalMode("install");
  }

  function openEventModal(tire?: Tire, presetType: TireEventType = "calibration") {
    setModalError(null);
    const candidate =
      tire && tire.removedAt === null
        ? tire
        : selectedTire && selectedTire.removedAt === null
          ? selectedTire
          : activeTires[0];
    setEventTireId(candidate ? String(candidate.id) : "");
    setEventType(presetType);
    const firstDifferentSlot = CHASSIS_SLOTS.find(
      (s) => s.label.toLowerCase() !== candidate?.position.toLowerCase(),
    );
    setTargetPosition(presetType === "rotation" ? firstDifferentSlot?.label ?? "" : "");
    setDescription("");
    setEventDate(localDateValue());
    if (candidate) {
      const knownKm = Math.max(
        candidate.installedOdometerKm + candidate.usageKm,
        vehicleLatestKmMap.get(candidate.vehicleId) ?? 0,
      );
      setEventOdometerKm(String(knownKm));
    } else {
      setEventOdometerKm("");
    }
    setModalMode("event");
  }

  async function submitInstall(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setModalError(null);
    try {
      const targetVid = Number(formVehicleId);
      const isReplacement = Boolean(existingTireInFormPosition);
      await createTire({
        vehicleId: targetVid,
        position: position.trim(),
        brand: brand.trim(),
        model: model.trim() || null,
        size: size.trim() || null,
        serialCode: serialCode.trim() || null,
        expectedLifeKm: Number(expectedLifeKm) || standardTireLifeKm,
        installedAt,
        installedOdometerKm: Number(installedOdometerKm),
      });
      setModalMode(null);
      setSelectedVehicleId(String(targetVid));
      setSelectedTireId(null);
      setNotice(
        isReplacement
          ? `Pneu ${brand.trim()} instalado em ${position.trim()} (pneu anterior movido para o histórico permanente).`
          : `Pneu ${brand.trim()} instalado na posição ${position.trim()}.`,
      );
      setRefresh((c) => c + 1);
      onChanged();
    } catch (cause) {
      setModalError(cause instanceof Error ? cause.message : "Não foi possível instalar o pneu.");
    } finally {
      setSaving(false);
    }
  }

  async function submitEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!eventTireId) return;
    setSaving(true);
    setModalError(null);
    const draft: TireEventDraft = {
      type: eventType,
      description: description.trim(),
      occurredAt: eventDate,
      odometerKm: Number(eventOdometerKm),
      targetPosition: eventType === "rotation" && targetPosition ? targetPosition : null,
    };
    try {
      await createTireEvent(Number(eventTireId), draft);
      setModalMode(null);
      if (eventType === "rotation" && targetPosition) {
        setNotice(`Rodízio concluído: pneu movido para ${targetPosition} e registrado no histórico.`);
      } else if (eventType === "removal" || eventType === "discard") {
        setNotice(`Pneu retirado do eixo (${eventLabels[eventType]}) e preservado no histórico permanente.`);
        setSelectedTireId(null);
      } else {
        setNotice(`Evento "${eventLabels[eventType]}" registrado no histórico do pneu.`);
      }
      setRefresh((c) => c + 1);
      onChanged();
    } catch (cause) {
      setModalError(cause instanceof Error ? cause.message : "Não foi possível registrar o evento.");
    } finally {
      setSaving(false);
    }
  }

  const selectedVehicleObj = vehicles.find((v) => String(v.id) === selectedVehicleId) ?? null;

  return (
    <div className="space-y-6">
      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-xl border border-[#84ad45]/30 bg-[#c4f36b]/12 px-4 py-3 text-xs font-semibold text-[#3d5a1c] dark:border-[#c4f36b]/25 dark:bg-[#c4f36b]/10 dark:text-[#c4f36b]">
          {notice}
        </p>
      )}

      {/* 1. PARTE SUPERIOR: 4 Indicadores Limpos */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex items-center justify-between rounded-2xl bg-white px-5 py-4 ring-1 ring-slate-200/80 dark:bg-fleet-surface dark:ring-fleet-border">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Pneus em Utilização
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {summary.active}
            </p>
          </div>
          <span className="flex size-10 items-center justify-center rounded-xl bg-[#c4f36b]/15 text-[#557c26] dark:text-[#c4f36b]">
            <Icon name="tire" className="size-5" />
          </span>
        </div>

        <div
          className={`flex items-center justify-between rounded-2xl px-5 py-4 ring-1 ${
            summary.alerts > 0
              ? "bg-amber-50/60 ring-amber-300/70 dark:bg-amber-950/20 dark:ring-amber-800/60"
              : "bg-white ring-slate-200/80 dark:bg-fleet-surface dark:ring-fleet-border"
          }`}
        >
          <div>
            <p
              className={`text-[11px] font-semibold uppercase tracking-wider ${
                summary.alerts > 0 ? "text-amber-700 dark:text-amber-400" : "text-slate-500 dark:text-slate-400"
              }`}
            >
              Alertas de Desgaste
            </p>
            <p
              className={`mt-1.5 text-2xl font-extrabold tabular-nums ${
                summary.alerts > 0 ? "text-amber-700 dark:text-amber-300" : "text-slate-900 dark:text-white"
              }`}
            >
              {summary.alerts}
            </p>
          </div>
          <span
            className={`flex size-10 items-center justify-center rounded-xl ${
              summary.alerts > 0
                ? "bg-amber-500/20 text-amber-600 dark:text-amber-400"
                : "bg-slate-100 text-slate-500 dark:bg-fleet-highlight dark:text-slate-400"
            }`}
          >
            <Icon name="alertTriangle" className="size-5" />
          </span>
        </div>

        <div className="flex items-center justify-between rounded-2xl bg-white px-5 py-4 ring-1 ring-slate-200/80 dark:bg-fleet-surface dark:ring-fleet-border">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Quilometragem Média
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {avgActiveUsageKm.toLocaleString("pt-BR")}{" "}
              <span className="text-xs font-semibold text-slate-400">km</span>
            </p>
          </div>
          <span className="flex size-10 items-center justify-center rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-400">
            <Icon name="gauge" className="size-5" />
          </span>
        </div>

        <div className="flex items-center justify-between rounded-2xl bg-white px-5 py-4 ring-1 ring-slate-200/80 dark:bg-fleet-surface dark:ring-fleet-border">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total de Substituições
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {summary.replaced}
            </p>
          </div>
          <span className="flex size-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-fleet-highlight dark:text-slate-300">
            <Icon name="refresh" className="size-5" />
          </span>
        </div>
      </div>

      {/* 2. ÁREA PRINCIPAL: Mapa de Eixos + Detalhes do Pneu Selecionado */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Esquerda: Mapa de Eixos Interativo */}
        <section className="lg:col-span-5 flex flex-col rounded-2xl bg-white p-5 ring-1 ring-slate-200/80 dark:bg-fleet-surface dark:ring-fleet-border">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Mapa de Eixos</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Clique em um pneu para inspecionar ou em um espaço livre para instalar
              </p>
            </div>
            <select
              aria-label="Selecionar veículo no mapa de eixos"
              value={selectedVehicleId}
              onChange={(e) => {
                setSelectedVehicleId(e.target.value);
                setSelectedTireId(null);
              }}
              className="h-9 shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs font-bold text-slate-800 dark:border-fleet-border dark:bg-fleet-base dark:text-slate-100"
            >
              {vehicles.map((v) => (
                <option key={v.id} value={String(v.id)}>
                  {v.plate} · {v.model}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-4 flex flex-1 flex-col items-center justify-center rounded-xl bg-slate-900/95 p-4 dark:bg-fleet-base">
            <svg
              viewBox="0 0 280 340"
              className="h-[295px] w-full max-w-[265px] select-none"
              role="img"
              aria-label="Diagrama interativo de pneus por eixo"
            >
              {/* Cabine & Chassi */}
              <rect x="86" y="18" width="108" height="80" rx="18" fill="rgba(255,255,255,0.03)" stroke="rgba(196,243,107,0.35)" strokeWidth="1.5" />
              <path d="M 102 36 Q 140 26 178 36 L 174 56 Q 140 50 106 56 Z" fill="rgba(56,189,248,0.16)" stroke="rgba(56,189,248,0.4)" strokeWidth="1" />
              <rect x="108" y="98" width="64" height="175" rx="6" fill="rgba(255,255,255,0.025)" stroke="rgba(148,163,184,0.28)" strokeWidth="1.5" />

              {/* Eixos */}
              <line x1="65" y1="96" x2="215" y2="96" stroke="rgba(148,163,184,0.4)" strokeWidth="4" />
              <line x1="45" y1="233" x2="235" y2="233" stroke="rgba(148,163,184,0.4)" strokeWidth="5" />
              <circle cx="140" cy="233" r="8" fill="#17221c" stroke="rgba(148,163,184,0.45)" strokeWidth="2" />

              <text x="140" y="148" textAnchor="middle" fill="#64748b" fontSize="9" fontWeight="700" letterSpacing="2">
                {selectedVehicleObj?.plate ?? "CHASSI"}
              </text>
              <text x="140" y="164" textAnchor="middle" fill="#475569" fontSize="8" fontWeight="600">
                {vehicleActiveTires.length} ativo(s)
              </text>

              {/* Pneus Clicáveis */}
              {CHASSIS_SLOTS.map((slot) => {
                const tire = slotToTire.get(slot.id);
                const analysis = tire ? analyzeTire(tire, today) : null;
                const tone = analysis ? getTireTone(analysis.state, analysis.usagePercent, false) : null;
                const isSelected = Boolean(tire && selectedTire?.id === tire.id);
                const isSpare = slot.id === "estepe";
                const w = isSpare ? 46 : 28;
                const h = isSpare ? 22 : 46;
                const x = isSpare ? slot.x - 13 : slot.x - 1;
                const y = isSpare ? slot.y - 2 : slot.y - 2;

                return (
                  <g
                    key={slot.id}
                    onClick={() => {
                      if (tire) {
                        setSelectedTireId(tire.id);
                      } else if (!readOnly) {
                        openInstallModal(Number(selectedVehicleId), slot.label);
                      }
                    }}
                    className="cursor-pointer"
                  >
                    <title>
                      {tire
                        ? `${slot.label}: ${formatTireName(tire)} (${Math.min(100, Math.round(analysis?.usagePercent ?? 0))}% desgaste)`
                        : `${slot.label}: Sem pneu — clique para instalar`}
                    </title>
                    <rect
                      x={x}
                      y={y}
                      width={w}
                      height={h}
                      rx="6"
                      fill={tone ? tone.fill : "rgba(148,163,184,0.06)"}
                      stroke={tone ? tone.stroke : "rgba(148,163,184,0.35)"}
                      strokeWidth={isSelected ? "2.8" : "1.5"}
                      strokeDasharray={tire ? undefined : "4 3"}
                    />
                    <text
                      x={x + w / 2}
                      y={y + h / 2 + 3}
                      textAnchor="middle"
                      fill={tire ? "#f8fafc" : "#64748b"}
                      fontSize="8.5"
                      fontWeight="800"
                    >
                      {tire && analysis ? `${Math.min(100, Math.round(analysis.usagePercent))}%` : slot.short}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-[#c4f36b]" /> Bom estado
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-amber-500" /> Atenção
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-rose-500" /> Crítico
            </span>
            <span className="text-slate-400">Tracejado: instalar</span>
          </div>
        </section>

        {/* Direita: Detalhes do Pneu Selecionado */}
        <section className="lg:col-span-7 flex flex-col justify-between rounded-2xl bg-white p-6 ring-1 ring-slate-200/80 dark:bg-fleet-surface dark:ring-fleet-border">
          {selectedTire && selectedAnalysis ? (
            (() => {
              const pct = Math.min(100, Math.round(selectedAnalysis.usagePercent));
              const isRemoved = selectedTire.removedAt !== null;
              const tone = getTireTone(selectedAnalysis.state, selectedAnalysis.usagePercent, isRemoved);
              const treadMm = Math.max(1.6, Number((12 - (pct / 100) * 10.4).toFixed(1)));
              const expectedLife = selectedTire.expectedLifeKm ?? standardTireLifeKm;
              const r = 44;
              const circ = 2 * Math.PI * r;
              const offset = circ - (pct / 100) * circ;
              const recentEvents = [...selectedTire.events].reverse().slice(0, 3);

              return (
                <>
                  <div>
                    {/* Cabeçalho limpo do pneu */}
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-fleet-border">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg bg-[#17221c] px-2.5 py-1 font-mono text-xs font-extrabold text-[#c4f36b]">
                            {selectedTire.vehiclePlate}
                          </span>
                          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                            {selectedTire.position}
                          </h3>
                          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${tone.badge}`}>
                            {tireStateLabels[selectedAnalysis.state]}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <strong className="font-semibold text-slate-800 dark:text-slate-200">
                            {formatTireName(selectedTire)}
                          </strong>
                          {selectedTire.size ? ` · ${selectedTire.size}` : ""}
                          {selectedTire.serialCode ? ` · Código ${selectedTire.serialCode}` : ""}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setHistoryTireId(selectedTire.id)}
                          className="h-8 rounded-xl text-xs font-semibold"
                        >
                          Histórico ({selectedTire.events.length})
                        </Button>
                        {!readOnly && !isRemoved && (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => openEventModal(selectedTire, "rotation")}
                              className="h-8 rounded-xl text-xs font-semibold"
                            >
                              Rodízio
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => openEventModal(selectedTire, "calibration")}
                              className="h-8 rounded-xl text-xs font-semibold"
                            >
                              + Evento
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => openInstallModal(selectedTire.vehicleId, selectedTire.position)}
                              className="h-8 rounded-xl bg-[#557c26] px-3 text-xs font-bold text-white hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d]"
                            >
                              Substituir
                            </Button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Gauge + Métricas essenciais sem excesso de caixas */}
                    <div className="mt-5 flex flex-col sm:flex-row items-center gap-6">
                      <div className="relative flex size-28 shrink-0 items-center justify-center">
                        <svg className="size-28 -rotate-90" viewBox="0 0 104 104">
                          <circle cx="52" cy="52" r={r} fill="none" stroke="currentColor" strokeWidth="8" className="text-slate-200 dark:text-fleet-base" />
                          <circle
                            cx="52"
                            cy="52"
                            r={r}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="8"
                            strokeLinecap="round"
                            strokeDasharray={circ}
                            strokeDashoffset={offset}
                            className={`transition-all duration-500 ${tone.strokeClass}`}
                          />
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                          <span className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-none">
                            {pct}%
                          </span>
                          <span className="mt-1 text-[10px] font-semibold uppercase text-slate-400">
                            Desgaste
                          </span>
                        </div>
                      </div>

                      <div className="grid flex-1 grid-cols-2 gap-x-6 gap-y-4 w-full text-xs">
                        <div>
                          <span className="text-[11px] font-medium text-slate-400">Rodagem Acumulada</span>
                          <p className="mt-0.5 text-base font-extrabold text-slate-900 dark:text-white tabular-nums">
                            {selectedTire.usageKm.toLocaleString("pt-BR")} km
                          </p>
                        </div>
                        <div>
                          <span className="text-[11px] font-medium text-slate-400">Vida Útil Restante</span>
                          <p className={`mt-0.5 text-base font-extrabold tabular-nums ${tone.text}`}>
                            {selectedAnalysis.remainingKm.toLocaleString("pt-BR")} km
                          </p>
                        </div>
                        <div>
                          <span className="text-[11px] font-medium text-slate-400">Sulco Estimado</span>
                          <p className="mt-0.5 text-sm font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                            {treadMm} mm{" "}
                            <span className="text-[11px] font-normal text-slate-400">(mín. 1,6 mm)</span>
                          </p>
                        </div>
                        <div>
                          <span className="text-[11px] font-medium text-slate-400">Instalação</span>
                          <p className="mt-0.5 text-sm font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                            {formatDateBr(selectedTire.installedAt)} ·{" "}
                            {selectedTire.installedOdometerKm.toLocaleString("pt-BR")} km
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Barra linear de vida útil */}
                    <div className="mt-5">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                        <span>Progresso de desgaste</span>
                        <span className="tabular-nums font-semibold">
                          {selectedTire.usageKm.toLocaleString("pt-BR")} / {expectedLife.toLocaleString("pt-BR")} km
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-fleet-base">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${tone.barClass}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Últimos eventos (resumo limpo + link para histórico permanente) */}
                  <div className="mt-5 pt-4 border-t border-slate-100 dark:border-fleet-border">
                    <div className="flex items-center justify-between mb-2.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Últimas Movimentações
                      </span>
                      <button
                        type="button"
                        onClick={() => setHistoryTireId(selectedTire.id)}
                        className="text-xs font-bold text-[#557c26] hover:underline dark:text-[#c4f36b]"
                      >
                        Ver histórico completo &rarr;
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-fleet-border">
                      {recentEvents.map((ev) => (
                        <div key={ev.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold ${getEventBadgeTone(ev.type)}`}>
                              {eventLabels[ev.type]}
                            </span>
                            <span className="truncate text-slate-700 dark:text-slate-300">
                              {ev.description}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                            {formatDateBr(ev.occurredAt)} · {ev.odometerKm.toLocaleString("pt-BR")} km
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              );
            })()
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center py-14 text-center">
              <Icon name="tire" className="size-10 text-slate-300 dark:text-slate-600 mb-3" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                Nenhum pneu instalado neste veículo
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-xs">
                Clique em qualquer posição tracejada no Mapa de Eixos ou use o botão abaixo para instalar o primeiro pneu.
              </p>
              {!readOnly && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openInstallModal(Number(selectedVehicleId))}
                  className="mt-4 h-9 rounded-xl bg-[#557c26] px-4 text-xs font-bold text-white hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c]"
                >
                  + Instalar Pneu
                </Button>
              )}
            </div>
          )}
        </section>
      </div>

      {/* 3. ÁREA INFERIOR: Lista de Pneus, Filtros e Acesso ao Histórico */}
      <section className="rounded-2xl bg-white ring-1 ring-slate-200/80 dark:bg-fleet-surface dark:ring-fleet-border overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-100 dark:border-fleet-border">
          <div className="flex flex-wrap items-center gap-2">
            {/* Situação */}
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold dark:bg-fleet-base">
              {(
                [
                  { id: "active", label: `Em Utilização (${activeTires.length})` },
                  { id: "alerts", label: `Alertas (${summary.alerts})` },
                  { id: "removed", label: `Histórico / Removidos (${summary.replaced})` },
                  { id: "all", label: `Todos (${tires.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterSituation(tab.id)}
                  className={`rounded-lg px-3 py-1.5 transition ${
                    filterSituation === tab.id
                      ? "bg-white text-slate-900 font-bold shadow-xs dark:bg-fleet-highlight dark:text-[#c4f36b]"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Filtro Veículo */}
            <select
              aria-label="Filtrar pneus por veículo"
              value={filterVehicleId}
              onChange={(e) => setFilterVehicleId(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-fleet-border dark:bg-fleet-base dark:text-slate-200"
            >
              <option value="all">Veículo: Todos</option>
              {vehicles.map((v) => (
                <option key={v.id} value={String(v.id)}>
                  {v.plate} · {v.model}
                </option>
              ))}
            </select>

            {/* Filtro Posição */}
            <select
              aria-label="Filtrar pneus por posição"
              value={filterPosition}
              onChange={(e) => setFilterPosition(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-fleet-border dark:bg-fleet-base dark:text-slate-200"
            >
              <option value="all">Posição: Todas</option>
              {CHASSIS_SLOTS.map((s) => (
                <option key={s.id} value={s.label}>
                  {s.label}
                </option>
              ))}
            </select>

            {/* Busca */}
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar marca, modelo ou código..."
              className="h-9 w-48 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 placeholder:text-slate-400 dark:border-fleet-border dark:bg-fleet-base dark:text-white"
            />
          </div>

          {!readOnly && (
            <Button
              type="button"
              size="sm"
              onClick={() => openInstallModal()}
              className="h-9 gap-1.5 rounded-xl bg-[#557c26] px-4 text-xs font-bold text-white hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] dark:hover:bg-[#d2fb8d]"
            >
              <Icon name="plus" className="size-3.5" />
              Instalar / Substituir Pneu
            </Button>
          )}
        </div>

        {loading ? (
          <div className="py-12 text-center text-xs text-slate-400">Carregando pneus...</div>
        ) : filteredTires.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">
            Nenhum pneu encontrado para os filtros selecionados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:border-fleet-border">
                  <th className="px-5 py-3">Veículo / Posição</th>
                  <th className="px-4 py-3">Pneu</th>
                  <th className="px-4 py-3">Desgaste</th>
                  <th className="px-4 py-3">Rodagem / Restante</th>
                  <th className="px-4 py-3">Situação</th>
                  <th className="px-5 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-fleet-border">
                {filteredTires.map((tire) => {
                  const analysis = analyzeTire(tire, today);
                  const pct = Math.min(100, Math.round(analysis.usagePercent));
                  const isRemoved = tire.removedAt !== null;
                  const tone = getTireTone(analysis.state, analysis.usagePercent, isRemoved);
                  const isSelected = selectedTire?.id === tire.id;

                  return (
                    <tr
                      key={tire.id}
                      onClick={() => {
                        setSelectedVehicleId(String(tire.vehicleId));
                        setSelectedTireId(tire.id);
                      }}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? "bg-[#c4f36b]/10 dark:bg-[#c4f36b]/[0.06]"
                          : "hover:bg-slate-50/80 dark:hover:bg-fleet-raised/60"
                      }`}
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-800 dark:bg-fleet-base dark:text-slate-100">
                            {tire.vehiclePlate}
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {tire.position}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-slate-800 dark:text-slate-100">
                          {formatTireName(tire)}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {[tire.size, tire.serialCode ? `#${tire.serialCode}` : null]
                            .filter(Boolean)
                            .join(" · ") || `Instalado em ${formatDateBr(tire.installedAt)}`}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2.5 w-32">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-fleet-base">
                            <div
                              className={`h-full rounded-full ${tone.barClass}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="w-9 text-right font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                            {pct}%
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums">
                        <p className="font-bold text-slate-800 dark:text-slate-100">
                          {tire.usageKm.toLocaleString("pt-BR")} km
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {isRemoved && tire.removedAt
                            ? `Removido em ${formatDateBr(tire.removedAt)}`
                            : `Restam ${analysis.remainingKm.toLocaleString("pt-BR")} km`}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${tone.badge}`}>
                          {tireStateLabels[analysis.state]}
                        </span>
                      </td>
                      <td
                        className="px-5 py-3.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setHistoryTireId(tire.id)}
                            className="rounded-lg px-2.5 py-1 text-[11px] font-bold text-[#557c26] hover:bg-[#c4f36b]/15 dark:text-[#c4f36b] dark:hover:bg-[#c4f36b]/10 transition"
                          >
                            Histórico ({tire.events.length})
                          </button>
                          {!readOnly && !isRemoved && (
                            <button
                              type="button"
                              onClick={() => openEventModal(tire, "calibration")}
                              className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-fleet-highlight transition"
                            >
                              + Evento
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* GAVETA LATERAL: HISTÓRICO PERMANENTE DO PNEU */}
      {historyTire && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setHistoryTireId(null);
          }}
        >
          <aside className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl dark:bg-fleet-surface border-l border-slate-200 dark:border-fleet-border">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-6 py-5 dark:border-fleet-border">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-[#17221c] px-2 py-0.5 font-mono text-xs font-extrabold text-[#c4f36b]">
                    {historyTire.vehiclePlate}
                  </span>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Histórico Permanente do Pneu
                  </h3>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {formatTireName(historyTire)}
                  {historyTire.size ? ` · ${historyTire.size}` : ""}
                  {historyTire.serialCode ? ` · Código ${historyTire.serialCode}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryTireId(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-fleet-raised"
              >
                <Icon name="close" className="size-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {/* Ficha do Ciclo de Vida */}
              <div className="grid grid-cols-2 gap-4 rounded-2xl bg-slate-50 p-4 text-xs dark:bg-fleet-base">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400">Posição</span>
                  <p className="mt-0.5 font-bold text-slate-900 dark:text-white">{historyTire.position}</p>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400">Status</span>
                  <p className="mt-0.5 font-bold text-slate-900 dark:text-white">
                    {historyTire.removedAt ? `Removido (${formatDateBr(historyTire.removedAt)})` : "Em utilização"}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400">Instalação</span>
                  <p className="mt-0.5 font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                    {formatDateBr(historyTire.installedAt)} · {historyTire.installedOdometerKm.toLocaleString("pt-BR")} km
                  </p>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400">Remoção</span>
                  <p className="mt-0.5 font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                    {historyTire.removedOdometerKm !== null
                      ? `${historyTire.removedOdometerKm.toLocaleString("pt-BR")} km`
                      : "Ainda instalado"}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400">Total Rodado</span>
                  <p className="mt-0.5 text-sm font-extrabold text-[#557c26] dark:text-[#c4f36b] tabular-nums">
                    {historyTire.usageKm.toLocaleString("pt-BR")} km
                  </p>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400">Intervenções</span>
                  <p className="mt-0.5 font-semibold text-slate-800 dark:text-slate-200">
                    {historyTire.events.filter((e) => e.type === "repair").length} reparo(s) ·{" "}
                    {historyTire.events.filter((e) => e.type === "retread").length} recapagem(ns)
                  </p>
                </div>
              </div>

              {/* Linha do Tempo Completa */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">
                  Linha do Tempo Completa ({historyTire.events.length} registro{historyTire.events.length === 1 ? "" : "s"})
                </h4>
                <div className="space-y-3 border-l-2 border-slate-200 pl-4 dark:border-fleet-border">
                  {[...historyTire.events].reverse().map((ev) => (
                    <div key={ev.id} className="relative rounded-xl bg-slate-50/70 p-3.5 text-xs dark:bg-fleet-base">
                      <span className="absolute -left-[23px] top-4 size-2.5 rounded-full bg-[#557c26] ring-4 ring-white dark:bg-[#c4f36b] dark:ring-fleet-surface" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${getEventBadgeTone(ev.type)}`}>
                          {eventLabels[ev.type]}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {formatDateBr(ev.occurredAt)} · {ev.odometerKm.toLocaleString("pt-BR")} km
                        </span>
                      </div>
                      {ev.position && (
                        <p className="mt-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Posição: {ev.position}
                        </p>
                      )}
                      <p className="mt-1 text-slate-700 dark:text-slate-200 leading-relaxed">
                        {ev.description}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {!readOnly && historyTire.removedAt === null && (
              <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-6 py-4 dark:border-fleet-border">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setHistoryTireId(null);
                    openEventModal(historyTire, "calibration");
                  }}
                >
                  + Registrar Evento
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setHistoryTireId(null);
                    openInstallModal(historyTire.vehicleId, historyTire.position);
                  }}
                  className="bg-[#557c26] text-white dark:bg-[#c4f36b] dark:text-[#17221c] font-bold"
                >
                  Substituir Pneu
                </Button>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* MODAL 1: INSTALAR / SUBSTITUIR PNEU */}
      {modalMode === "install" && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !saving) setModalMode(null);
          }}
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-fleet-border dark:bg-fleet-surface">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-fleet-border">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                {existingTireInFormPosition ? "Substituir Pneu" : "Instalar Pneu"}
              </h3>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-fleet-raised"
              >
                <Icon name="close" className="size-4" />
              </button>
            </div>

            {existingTireInFormPosition && (
              <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                A posição <strong>{position}</strong> possui atualmente o pneu{" "}
                <strong>{formatTireName(existingTireInFormPosition)}</strong>. Ao salvar, ele será removido do eixo e
                mantido no histórico permanente.
              </p>
            )}

            {modalError && (
              <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                {modalError}
              </p>
            )}

            <form onSubmit={submitInstall} className="mt-4 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  Veículo *
                  <select
                    required
                    value={formVehicleId}
                    onChange={(e) => {
                      const nextVid = Number(e.target.value);
                      setFormVehicleId(e.target.value);
                      const knownKm = vehicleLatestKmMap.get(nextVid);
                      if (knownKm) setInstalledOdometerKm(String(knownKm));
                    }}
                    className={inputClass}
                  >
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plate} · {v.make} {v.model}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  Posição no Eixo *
                  <select value={position} onChange={(e) => setPosition(e.target.value)} className={inputClass}>
                    {CHASSIS_SLOTS.map((s) => (
                      <option key={s.id} value={s.label}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  Marca *
                  <input
                    required
                    maxLength={100}
                    placeholder="Ex: Michelin"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    className={inputClass}
                  />
                </label>

                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  Modelo
                  <input
                    maxLength={100}
                    placeholder="Ex: X Multi Z"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    className={inputClass}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  Medida
                  <input
                    maxLength={60}
                    placeholder="295/80 R22.5"
                    value={size}
                    onChange={(e) => setSize(e.target.value)}
                    className={inputClass}
                  />
                </label>

                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  Código / Nº Fogo
                  <input
                    maxLength={60}
                    placeholder="Ex: FM-014"
                    value={serialCode}
                    onChange={(e) => setSerialCode(e.target.value)}
                    className={inputClass}
                  />
                </label>

                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  Vida Útil (km)
                  <input
                    required
                    type="number"
                    min="5000"
                    max="300000"
                    value={expectedLifeKm}
                    onChange={(e) => setExpectedLifeKm(e.target.value)}
                    className={inputClass}
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  Data de Instalação *
                  <input
                    required
                    type="date"
                    value={installedAt}
                    onChange={(e) => setInstalledAt(e.target.value)}
                    className={inputClass}
                  />
                </label>

                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  Odômetro Atual (km) *
                  <input
                    required
                    type="number"
                    min="0"
                    value={installedOdometerKm}
                    onChange={(e) => setInstalledOdometerKm(e.target.value)}
                    className={inputClass}
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-fleet-border">
                <Button type="button" variant="outline" size="sm" onClick={() => setModalMode(null)}>
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving}
                  className="bg-[#557c26] text-white hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] font-bold"
                >
                  {saving ? "Salvando..." : existingTireInFormPosition ? "Confirmar Substituição" : "Instalar Pneu"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: REGISTRAR EVENTO DO PNEU (RODÍZIO, CALIBRAGEM, REPARO, RECAPAGEM, REMOÇÃO, DESCARTE) */}
      {modalMode === "event" && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !saving) setModalMode(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-fleet-border dark:bg-fleet-surface">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-fleet-border">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                Registrar Evento de Pneu
              </h3>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-fleet-raised"
              >
                <Icon name="close" className="size-4" />
              </button>
            </div>

            {modalError && (
              <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                {modalError}
              </p>
            )}

            <form onSubmit={submitEvent} className="mt-4 space-y-3.5 text-xs">
              <label className="block font-semibold text-slate-700 dark:text-slate-200">
                Pneu Ativo *
                <select
                  required
                  value={eventTireId}
                  onChange={(e) => {
                    setEventTireId(e.target.value);
                    const picked = activeTires.find((t) => String(t.id) === e.target.value);
                    if (picked) {
                      const knownKm = Math.max(
                        picked.installedOdometerKm + picked.usageKm,
                        vehicleLatestKmMap.get(picked.vehicleId) ?? 0,
                      );
                      setEventOdometerKm(String(knownKm));
                    }
                  }}
                  className={inputClass}
                >
                  {activeTires.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.vehiclePlate} · {t.position} ({formatTireName(t)})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block font-semibold text-slate-700 dark:text-slate-200">
                Tipo de Evento *
                <select
                  value={eventType}
                  onChange={(e) => {
                    const nextType = e.target.value as TireEventType;
                    setEventType(nextType);
                    if (nextType === "rotation" && eventSelectedTire) {
                      const diff = CHASSIS_SLOTS.find(
                        (s) => s.label.toLowerCase() !== eventSelectedTire.position.toLowerCase(),
                      );
                      setTargetPosition(diff?.label ?? "");
                    } else {
                      setTargetPosition("");
                    }
                  }}
                  className={inputClass}
                >
                  {manualEventTypes.map((type) => (
                    <option key={type} value={type}>
                      {eventLabels[type]}
                    </option>
                  ))}
                </select>
              </label>

              {eventType === "rotation" && eventSelectedTire && (
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200">
                    Nova Posição no Veículo ({eventSelectedTire.vehiclePlate}) *
                    <select
                      required
                      value={targetPosition}
                      onChange={(e) => setTargetPosition(e.target.value)}
                      className={inputClass}
                    >
                      {CHASSIS_SLOTS.filter(
                        (s) => s.label.toLowerCase() !== eventSelectedTire.position.toLowerCase(),
                      ).map((s) => (
                        <option key={s.id} value={s.label}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {rotationSwapTarget && (
                    <p className="rounded-lg bg-blue-50 px-3 py-2 text-[11px] text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                      Troca automática: <strong>{formatTireName(rotationSwapTarget)}</strong> será movido para{" "}
                      <strong>{eventSelectedTire.position}</strong>.
                    </p>
                  )}
                </div>
              )}

              {(eventType === "removal" || eventType === "discard") && (
                <p className="rounded-lg bg-rose-50 px-3 py-2 text-[11px] text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                  O pneu será removido do mapa de eixos e preservado integralmente no histórico permanente.
                </p>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  Data *
                  <input
                    required
                    type="date"
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className={inputClass}
                  />
                </label>

                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  Odômetro (km) *
                  <input
                    required
                    type="number"
                    min="0"
                    value={eventOdometerKm}
                    onChange={(e) => setEventOdometerKm(e.target.value)}
                    className={inputClass}
                  />
                </label>
              </div>

              <label className="block font-semibold text-slate-700 dark:text-slate-200">
                Descrição *
                <textarea
                  required
                  rows={3}
                  maxLength={2000}
                  placeholder="Ex: Calibragem 110 PSI, reparo de furo no ombro, recapagem a frio..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className={inputClass}
                />
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-fleet-border">
                <Button type="button" variant="outline" size="sm" onClick={() => setModalMode(null)}>
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving}
                  className="bg-[#557c26] text-white hover:bg-[#43641c] dark:bg-[#c4f36b] dark:text-[#17221c] font-bold"
                >
                  {saving ? "Salvando..." : "Salvar Evento"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
