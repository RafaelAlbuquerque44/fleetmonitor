import type { Vehicle } from "../vehicles/types";
import type { MaintenanceRecord, MaintenanceRecordStatus } from "./api";

export type ServiceOrderPriority = "critical" | "high" | "medium" | "low";
export type ServiceOrderType = "corrective" | "preventive" | "predictive" | "inspection";
export type ServiceOrderCategory =
  | "Motor"
  | "Freios"
  | "Arrefecimento"
  | "Elétrica"
  | "Suspensão & Direção"
  | "Transmissão"
  | "Pneus & Rodas"
  | "Documentação & Segurança"
  | "Geral";

export type ServiceOrderCostItem = {
  id: string;
  description: string;
  kind: "part" | "labor";
  quantity: number;
  unitPriceCents: number;
  code?: string;
};

export type ServiceOrderChecklistStep = {
  id: string;
  label: string;
  done: boolean;
};

export type ServiceOrderLogEntry = {
  id: string;
  timestamp: string;
  author: string;
  action: string;
  detail?: string;
};

export type ServiceOrderMeta = {
  priority: ServiceOrderPriority;
  type: ServiceOrderType;
  category: ServiceOrderCategory;
  workshop: string;
  odometerKm: number | null;
  warrantyDays: number;
  items: ServiceOrderCostItem[];
  checklist: ServiceOrderChecklistStep[];
  notes: string;
  logs: ServiceOrderLogEntry[];
};

export const OS_CATEGORIES: ServiceOrderCategory[] = [
  "Motor",
  "Freios",
  "Arrefecimento",
  "Elétrica",
  "Suspensão & Direção",
  "Transmissão",
  "Pneus & Rodas",
  "Documentação & Segurança",
  "Geral",
];

export const OS_PRIORITY_META: Record<
  ServiceOrderPriority,
  { label: string; badgeClass: string; dotClass: string; borderClass: string }
> = {
  critical: {
    label: "Crítica",
    badgeClass:
      "bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/60",
    dotClass: "bg-rose-500 animate-pulse",
    borderClass: "border-l-rose-500",
  },
  high: {
    label: "Alta",
    badgeClass:
      "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60",
    dotClass: "bg-amber-500",
    borderClass: "border-l-amber-500",
  },
  medium: {
    label: "Média",
    badgeClass:
      "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/60",
    dotClass: "bg-blue-500",
    borderClass: "border-l-blue-500",
  },
  low: {
    label: "Baixa",
    badgeClass:
      "bg-slate-100 text-slate-700 border-slate-200 dark:bg-fleet-highlight dark:text-slate-300 dark:border-fleet-border",
    dotClass: "bg-slate-400",
    borderClass: "border-l-slate-400",
  },
};

export const OS_TYPE_LABELS: Record<ServiceOrderType, string> = {
  corrective: "Corretiva",
  preventive: "Preventiva",
  predictive: "Preditiva",
  inspection: "Inspeção Técnica",
};

export const OS_STATUS_META: Record<
  MaintenanceRecordStatus,
  { label: string; shortLabel: string; badgeClass: string; dotClass: string; columnAccent: string }
> = {
  open: {
    label: "Aberta",
    shortLabel: "Aberta",
    badgeClass:
      "bg-slate-100 text-slate-700 border-slate-200 dark:bg-fleet-highlight dark:text-slate-200 dark:border-fleet-border",
    dotClass: "bg-slate-400",
    columnAccent: "border-slate-200/80 bg-slate-50/50 dark:border-fleet-border dark:bg-fleet-surface/60",
  },
  waiting_part: {
    label: "Aguardando peça",
    shortLabel: "Aguard. Peça",
    badgeClass:
      "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/50",
    dotClass: "bg-amber-500",
    columnAccent: "border-amber-200/80 bg-amber-50/30 dark:border-amber-900/40 dark:bg-amber-950/15",
  },
  waiting_service: {
    label: "Aguardando serviço",
    shortLabel: "Aguard. Box",
    badgeClass:
      "bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800/50",
    dotClass: "bg-purple-500",
    columnAccent: "border-purple-200/80 bg-purple-50/30 dark:border-purple-900/40 dark:bg-purple-950/15",
  },
  in_progress: {
    label: "Em andamento",
    shortLabel: "Em Execução",
    badgeClass:
      "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/50",
    dotClass: "bg-blue-500 animate-pulse",
    columnAccent: "border-blue-200/80 bg-blue-50/30 dark:border-blue-900/40 dark:bg-blue-950/15",
  },
  completed: {
    label: "Concluída",
    shortLabel: "Concluída",
    badgeClass:
      "bg-[#c4f36b]/25 text-[#3d5a1c] border-[#84ad45]/40 dark:bg-[#c4f36b]/20 dark:text-[#c4f36b] dark:border-[#c4f36b]/30",
    dotClass: "bg-[#557c26] dark:bg-[#c4f36b]",
    columnAccent: "border-[#84ad45]/30 bg-[#f6faf0]/60 dark:border-[#c4f36b]/20 dark:bg-[#c4f36b]/[0.03]",
  },
};

export type ServiceOrderTemplate = {
  id: string;
  label: string;
  category: ServiceOrderCategory;
  type: ServiceOrderType;
  priority: ServiceOrderPriority;
  problem: string;
  workshop: string;
  warrantyDays: number;
  items: Omit<ServiceOrderCostItem, "id">[];
};

export const SERVICE_ORDER_TEMPLATES: ServiceOrderTemplate[] = [
  {
    id: "oil-preventive",
    label: "Troca de Óleo & Filtros",
    category: "Motor",
    type: "preventive",
    priority: "medium",
    problem: "Troca preventiva de óleo lubrificante do motor, filtro de óleo, filtro de combustível e inspeção de correias.",
    workshop: "Oficina Interna — Box 01",
    warrantyDays: 90,
    items: [
      { description: "Óleo Sintético 15W40 Diesel (Balde 20L)", kind: "part", quantity: 1, unitPriceCents: 68000, code: "LUB-1540" },
      { description: "Filtro de Óleo Original", kind: "part", quantity: 1, unitPriceCents: 14500, code: "FLT-092" },
      { description: "Filtro Separador de Combustível", kind: "part", quantity: 1, unitPriceCents: 12000, code: "FLT-218" },
      { description: "Mão de Obra — Revisão de Lubrificação", kind: "labor", quantity: 2, unitPriceCents: 15000 },
    ],
  },
  {
    id: "brakes-overhaul",
    label: "Revisão de Freios",
    category: "Freios",
    type: "corrective",
    priority: "critical",
    problem: "Substituição de lonas/pastilhas de freio dianteiras, inspeção de discos, válvulas pneumáticas e sangria do sistema.",
    workshop: "Centro Automotivo Freios & Pesados",
    warrantyDays: 180,
    items: [
      { description: "Jogo de Pastilhas de Freio Dianteiras", kind: "part", quantity: 1, unitPriceCents: 89000, code: "FR-440" },
      { description: "Sensor de Desgaste de Pastilha", kind: "part", quantity: 2, unitPriceCents: 9500, code: "SNS-108" },
      { description: "Fluido de Freio DOT4 (1L)", kind: "part", quantity: 2, unitPriceCents: 6500, code: "DOT4-1L" },
      { description: "Mão de Obra — Substituição e Calibração de Freios", kind: "labor", quantity: 3, unitPriceCents: 18000 },
    ],
  },
  {
    id: "cooling-system",
    label: "Sistema de Arrefecimento",
    category: "Arrefecimento",
    type: "corrective",
    priority: "high",
    problem: "Diagnóstico de superaquecimento, teste de estanqueidade, troca de válvula termostática e limpeza completa do radiador.",
    workshop: "Concessionária Autorizada",
    warrantyDays: 180,
    items: [
      { description: "Válvula Termostática Original", kind: "part", quantity: 1, unitPriceCents: 42000, code: "ARF-312" },
      { description: "Aditivo de Radiador Orgânico (5L)", kind: "part", quantity: 2, unitPriceCents: 11500, code: "ADT-500" },
      { description: "Mão de Obra — Limpeza e Reparo Arrefecimento", kind: "labor", quantity: 4, unitPriceCents: 19000 },
    ],
  },
  {
    id: "electrical-diag",
    label: "Elétrica & Alternador",
    category: "Elétrica",
    type: "corrective",
    priority: "high",
    problem: "Diagnóstico via scanner OBD-II, revisão de alternador 24V, teste de carga de baterias e chicote principal.",
    workshop: "Auto Elétrica Diesel Pro",
    warrantyDays: 90,
    items: [
      { description: "Regulador de Voltagem 24V", kind: "part", quantity: 1, unitPriceCents: 34000, code: "ELT-24V" },
      { description: "Diagnóstico Computadorizado (Scanner)", kind: "labor", quantity: 1, unitPriceCents: 22000 },
      { description: "Mão de Obra — Elétrica Pesada", kind: "labor", quantity: 2, unitPriceCents: 16500 },
    ],
  },
  {
    id: "suspension-align",
    label: "Suspensão & Alinhamento",
    category: "Suspensão & Direção",
    type: "predictive",
    priority: "medium",
    problem: "Inspeção de terminais de direção, buchas do estabilizador, alinhamento a laser e balanceamento dos eixos.",
    workshop: "Truck Center Alinhamento",
    warrantyDays: 90,
    items: [
      { description: "Terminal de Direção Reforçado", kind: "part", quantity: 2, unitPriceCents: 26000, code: "SUS-810" },
      { description: "Alinhamento a Laser + Balanceamento", kind: "labor", quantity: 1, unitPriceCents: 38000 },
    ],
  },
];

const STORAGE_KEY = "fleetmonitor_service_order_meta_v1";

export function formatOsCode(id: number): string {
  return `OS-${String(id).padStart(4, "0")}`;
}

export function formatCurrencyBrl(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export function localTodayIso(): string {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

export function calculateOrderTotals(items: ServiceOrderCostItem[]) {
  let partsCents = 0;
  let laborCents = 0;
  for (const item of items) {
    const subtotal = Math.round(item.quantity * item.unitPriceCents);
    if (item.kind === "part") {
      partsCents += subtotal;
    } else {
      laborCents += subtotal;
    }
  }
  return {
    partsCents,
    laborCents,
    totalCents: partsCents + laborCents,
  };
}

export function summarizePartsFromItems(items: ServiceOrderCostItem[]): string | null {
  const parts = items
    .filter((i) => i.kind === "part" && i.description.trim().length > 0)
    .map((i) => (i.quantity > 1 ? `${i.quantity}x ${i.description.trim()}` : i.description.trim()));
  return parts.length > 0 ? parts.join(", ") : null;
}

export type SlaInfo = {
  state: "completed" | "overdue" | "due_soon" | "on_track" | "no_sla";
  label: string;
  daysDelta: number | null;
  badgeClass: string;
};

export function getSlaInfo(record: MaintenanceRecord, referenceDate = localTodayIso()): SlaInfo {
  if (record.status === "completed") {
    if (record.dueAt && record.completedAt) {
      const doneDay = record.completedAt.slice(0, 10);
      if (doneDay > record.dueAt) {
        return {
          state: "completed",
          label: "Entregue com atraso",
          daysDelta: 0,
          badgeClass: "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
        };
      }
      return {
        state: "completed",
        label: "Concluída no SLA",
        daysDelta: 0,
        badgeClass: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
      };
    }
    return {
      state: "completed",
      label: "Finalizada",
      daysDelta: 0,
      badgeClass: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
    };
  }

  if (!record.dueAt) {
    return {
      state: "no_sla",
      label: "Sem SLA",
      daysDelta: null,
      badgeClass: "bg-slate-100 text-slate-600 dark:bg-fleet-highlight dark:text-slate-400",
    };
  }

  const refMs = Date.parse(`${referenceDate}T00:00:00Z`);
  const dueMs = Date.parse(`${record.dueAt.slice(0, 10)}T00:00:00Z`);
  const diffDays = Math.round((dueMs - refMs) / (24 * 60 * 60 * 1000));

  if (diffDays < 0) {
    return {
      state: "overdue",
      label: `Atrasada há ${Math.abs(diffDays)}d`,
      daysDelta: diffDays,
      badgeClass: "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 font-bold",
    };
  }
  if (diffDays === 0) {
    return {
      state: "due_soon",
      label: "Vence hoje",
      daysDelta: 0,
      badgeClass: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-bold",
    };
  }
  if (diffDays <= 3) {
    return {
      state: "due_soon",
      label: `Vence em ${diffDays}d`,
      daysDelta: diffDays,
      badgeClass: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
    };
  }
  return {
    state: "on_track",
    label: `SLA em ${diffDays}d`,
    daysDelta: diffDays,
    badgeClass: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  };
}

function inferCategory(problem: string): ServiceOrderCategory {
  const lower = problem.toLowerCase();
  if (lower.includes("freio") || lower.includes("pastilha") || lower.includes("lona")) return "Freios";
  if (lower.includes("arrefec") || lower.includes("radiador") || lower.includes("termost")) return "Arrefecimento";
  if (lower.includes("elétric") || lower.includes("eletric") || lower.includes("alternador") || lower.includes("bateria") || lower.includes("ilumina")) return "Elétrica";
  if (lower.includes("direção") || lower.includes("direcao") || lower.includes("suspens") || lower.includes("alinhamento")) return "Suspensão & Direção";
  if (lower.includes("pneu") || lower.includes("roda")) return "Pneus & Rodas";
  if (lower.includes("câmbio") || lower.includes("cambio") || lower.includes("embreagem") || lower.includes("transmiss")) return "Transmissão";
  if (lower.includes("tacógrafo") || lower.includes("tacografo") || lower.includes("checklist")) return "Documentação & Segurança";
  if (lower.includes("óleo") || lower.includes("oleo") || lower.includes("motor") || lower.includes("filtro")) return "Motor";
  return "Geral";
}

function inferPriority(record: MaintenanceRecord): ServiceOrderPriority {
  const lower = record.problem.toLowerCase();
  const sla = getSlaInfo(record);
  if (sla.state === "overdue" || lower.includes("superaquec") || lower.includes("freio")) return "critical";
  if (lower.includes("falha") || lower.includes("alternador") || lower.includes("vazamento")) return "high";
  if (lower.includes("preventiv") || lower.includes("calibra")) return "low";
  return "medium";
}

function inferType(problem: string): ServiceOrderType {
  const lower = problem.toLowerCase();
  if (lower.includes("preventiv") || lower.includes("óleo") || lower.includes("oleo")) return "preventive";
  if (lower.includes("calibra") || lower.includes("inspe") || lower.includes("checklist")) return "inspection";
  if (lower.includes("alinhamento")) return "predictive";
  return "corrective";
}

export function createDefaultChecklist(status: MaintenanceRecordStatus): ServiceOrderChecklistStep[] {
  const isDone = status === "completed";
  const inProgress = status === "in_progress";
  const waiting = status === "waiting_part" || status === "waiting_service";
  return [
    { id: "chk-1", label: "Recebimento do veículo e diagnóstico inicial", done: isDone || inProgress || waiting },
    { id: "chk-2", label: "Aprovação de orçamento e requisição de peças", done: isDone || inProgress },
    { id: "chk-3", label: "Execução técnica do reparo / substituição", done: isDone },
    { id: "chk-4", label: "Teste de rodagem e inspeção de segurança", done: isDone },
    { id: "chk-5", label: "Liberação operacional e entrega ao gestor", done: isDone },
  ];
}

export function buildDefaultMeta(record: MaintenanceRecord): ServiceOrderMeta {
  const category = inferCategory(record.problem);
  const priority = inferPriority(record);
  const type = inferType(record.problem);

  const items: ServiceOrderCostItem[] = [];
  if (record.partsUsed) {
    const rawParts = record.partsUsed
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    rawParts.forEach((partName, idx) => {
      // Preço realista determinístico por item para demonstração
      const basePrice = 14500 + ((record.id * 7 + idx * 13) % 6) * 8500;
      items.push({
        id: `part-${record.id}-${idx}`,
        description: partName,
        kind: "part",
        quantity: 1,
        unitPriceCents: basePrice,
        code: `PC-${record.id}${idx + 1}0`,
      });
    });
  }

  // Sempre adiciona uma mão de obra técnica estimada
  items.push({
    id: `labor-${record.id}-1`,
    description: `Mão de Obra Especializada (${category})`,
    kind: "labor",
    quantity: record.status === "completed" ? 3 : 2,
    unitPriceCents: 17500,
  });

  const logs: ServiceOrderLogEntry[] = [
    {
      id: `log-open-${record.id}`,
      timestamp: `${record.occurredAt.slice(0, 10)}T08:30:00`,
      author: "Sistema FleetMonitor",
      action: "Ordem de Serviço aberta",
      detail: `Atribuída para ${record.responsible}`,
    },
  ];

  if (record.status === "waiting_part") {
    logs.push({
      id: `log-part-${record.id}`,
      timestamp: `${record.occurredAt.slice(0, 10)}T14:15:00`,
      author: record.responsible,
      action: "Aguardando peça em estoque/fornecedor",
      detail: record.partsUsed ?? "Peças solicitadas ao setor de compras.",
    });
  } else if (record.status === "in_progress") {
    logs.push({
      id: `log-prog-${record.id}`,
      timestamp: `${record.occurredAt.slice(0, 10)}T10:00:00`,
      author: record.responsible,
      action: "Execução iniciada no box de manutenção",
    });
  } else if (record.status === "completed" && record.completedAt) {
    logs.push({
      id: `log-done-${record.id}`,
      timestamp: `${record.completedAt.slice(0, 10)}T17:40:00`,
      author: record.responsible,
      action: "Ordem de Serviço concluída",
      detail: "Veículo aprovado no teste de rodagem e liberado para operação.",
    });
  }

  return {
    priority,
    type,
    category,
    workshop: record.responsible.includes("(")
      ? record.responsible
      : `${record.responsible} · Oficina Credenciada`,
    odometerKm: 42000 + record.vehicleId * 3450,
    warrantyDays: type === "preventive" ? 90 : 180,
    items,
    checklist: createDefaultChecklist(record.status),
    notes: "",
    logs,
  };
}

export function loadServiceOrderMetaMap(): Record<number, ServiceOrderMeta> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ServiceOrderMeta>;
    const map: Record<number, ServiceOrderMeta> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const id = Number(k);
      if (Number.isFinite(id) && v && typeof v === "object") {
        map[id] = v;
      }
    }
    return map;
  } catch {
    return {};
  }
}

export function saveServiceOrderMetaMap(map: Record<number, ServiceOrderMeta>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignora erro de quota do localStorage
  }
}

export async function exportServiceOrderPdf(
  record: MaintenanceRecord,
  meta: ServiceOrderMeta,
  vehicle?: Vehicle,
) {
  const { default: jsPDF } = await import("jspdf");
  const { default: autoTable } = await import("jspdf-autotable");

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const code = formatOsCode(record.id);
  const totals = calculateOrderTotals(meta.items);

  // Header corporativo
  doc.setFillColor(20, 29, 22);
  doc.rect(0, 0, 210, 34, "F");

  doc.setFillColor(196, 243, 107);
  doc.rect(0, 34, 210, 1.8, "F");

  doc.setTextColor(196, 243, 107);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("FLEETMONITOR ERP", 14, 15);

  doc.setTextColor(215, 226, 218);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text("ORDEM DE SERVIÇO DE MANUTENÇÃO VEICULAR", 14, 22);
  doc.text(`Emitido em: ${new Date().toLocaleString("pt-BR")}`, 14, 28);

  // Box número da OS
  doc.setFillColor(35, 48, 38);
  doc.roundedRect(148, 8, 48, 19, 2.5, 2.5, "F");
  doc.setTextColor(196, 243, 107);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(code, 172, 16.5, { align: "center" });
  doc.setTextColor(235, 244, 235);
  doc.setFontSize(8.5);
  doc.text(OS_STATUS_META[record.status].label.toUpperCase(), 172, 23, { align: "center" });

  // Bloco 1: Identificação do Veículo e OS
  let y = 44;
  doc.setTextColor(23, 34, 28);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("1. IDENTIFICAÇÃO DO ATIVO E CHAMADO", 14, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    theme: "grid",
    styles: { fontSize: 9, cellPadding: 3, textColor: [30, 41, 35] },
    headStyles: { fillColor: [241, 245, 238], textColor: [23, 34, 28], fontStyle: "bold" },
    body: [
      [
        `Placa: ${record.vehiclePlate}`,
        `Veículo: ${vehicle ? `${vehicle.make} ${vehicle.model} (${vehicle.year})` : "Cadastrado na frota"}`,
        `Odômetro: ${meta.odometerKm ? `${meta.odometerKm.toLocaleString("pt-BR")} km` : "Não informado"}`,
      ],
      [
        `Tipo: ${OS_TYPE_LABELS[meta.type]}`,
        `Categoria: ${meta.category}`,
        `Prioridade: ${OS_PRIORITY_META[meta.priority].label}`,
      ],
      [
        `Responsável: ${record.responsible}`,
        `Oficina: ${meta.workshop}`,
        `Garantia: ${meta.warrantyDays} dias`,
      ],
      [
        `Abertura: ${new Date(`${record.occurredAt.slice(0, 10)}T00:00:00`).toLocaleDateString("pt-BR")}`,
        `Prazo (SLA): ${record.dueAt ? new Date(`${record.dueAt.slice(0, 10)}T00:00:00`).toLocaleDateString("pt-BR") : "Sem prazo"}`,
        `Conclusão: ${record.completedAt ? new Date(`${record.completedAt.slice(0, 10)}T00:00:00`).toLocaleDateString("pt-BR") : "Em aberto"}`,
      ],
    ],
  });

  // Bloco 2: Diagnóstico Técnico
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 35) + 8;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("2. DIAGNÓSTICO E ESCOPO DO SERVIÇO", 14, y);
  y += 4;
  doc.setFillColor(248, 250, 247);
  doc.setDrawColor(218, 226, 216);
  const splitProblem = doc.splitTextToSize(record.problem, 174);
  const boxHeight = Math.max(14, splitProblem.length * 5 + 7);
  doc.roundedRect(14, y, 182, boxHeight, 2, 2, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text(splitProblem, 18, y + 6);
  y += boxHeight + 8;

  // Bloco 3: Orçamento (Peças e Mão de Obra)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("3. DISCRIMINAÇÃO DE PEÇAS E MÃO DE OBRA", 14, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    head: [["Código", "Item / Descrição", "Tipo", "Qtd", "Valor Unit.", "Subtotal"]],
    body: meta.items.map((item) => [
      item.code ?? "—",
      item.description,
      item.kind === "part" ? "Peça" : "Mão de Obra",
      String(item.quantity),
      formatCurrencyBrl(item.unitPriceCents),
      formatCurrencyBrl(Math.round(item.quantity * item.unitPriceCents)),
    ]),
    foot: [
      ["", "", "", "", "Subtotal Peças:", formatCurrencyBrl(totals.partsCents)],
      ["", "", "", "", "Subtotal M.O.:", formatCurrencyBrl(totals.laborCents)],
      ["", "", "", "", "TOTAL GERAL:", formatCurrencyBrl(totals.totalCents)],
    ],
    theme: "striped",
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [23, 34, 28], textColor: [196, 243, 107], fontStyle: "bold" },
    footStyles: { fillColor: [241, 245, 238], textColor: [23, 34, 28], fontStyle: "bold" },
  });

  // Bloco 4: Checklist de Execução Técnica
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 40) + 8;
  if (y > 235) {
    doc.addPage();
    y = 20;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("4. CHECKLIST DE QUALIDADE E LIBERAÇÃO", 14, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    head: [["Status", "Etapa Técnica de Verificação"]],
    body: meta.checklist.map((step) => [step.done ? "[ OK ] Concluído" : "[    ] Pendente", step.label]),
    theme: "grid",
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [241, 245, 238], textColor: [23, 34, 28], fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 36, fontStyle: "bold" } },
  });

  // Assinaturas
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 35) + 18;
  if (y > 265) {
    doc.addPage();
    y = 30;
  }
  doc.setDrawColor(120, 130, 125);
  doc.line(18, y, 92, y);
  doc.line(118, y, 192, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text("Assinatura do Responsável Técnico / Oficina", 55, y + 5, { align: "center" });
  doc.text("Aprovação da Gestão de Frotas", 155, y + 5, { align: "center" });

  doc.save(`${code}_${record.vehiclePlate}.pdf`);
}
