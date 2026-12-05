import { isDbAvailable, recordDbFailure, recordDbSuccess } from "../db";
import { isDatabaseUnavailableError } from "../db/errors";
import { listCompanyDrivers } from "../db/drivers";
import {
  fallbackListDrivers,
  fallbackListFuelRecords,
  fallbackListMaintenanceRecords,
  fallbackListTires,
  fallbackListTrips,
  fallbackListVehicles,
  fallbackPreventiveMaintenance,
} from "../db/fallback-store";
import { listCompanyFuelRecords } from "../db/fuel";
import { listCompanyMaintenanceRecords } from "../db/maintenance-records";
import { listPreventiveMaintenance } from "../db/preventive-maintenance";
import { listCompanyTires } from "../db/tires";
import { listCompanyTrips } from "../db/trips";
import { listCompanyVehicles } from "../db/vehicles";

export type LiveFleetSnapshot = {
  vehicles: { id: number; plate: string; make: string; model: string; year: number; status: string }[];
  drivers: { id: number; fullName: string; licenseCategory: string; licenseExpiresAt: string; status: string }[];
  trips: {
    id: number;
    vehiclePlate: string;
    driverName: string;
    destination: string;
    status: string;
    departureKm: number;
    distanceKm: number | null;
  }[];
  fuelRecords: {
    id: number;
    vehiclePlate: string;
    litersMilliliters: number;
    amountCents: number;
    occurredAt: string;
    consumptionKmpl: number | null;
  }[];
  maintenanceRecords: {
    id: number;
    vehiclePlate: string;
    problem: string;
    responsible: string;
    dueAt: string | null;
    status: string;
    occurredAt: string;
  }[];
  preventivePlans: {
    id: number;
    vehiclePlate: string;
    serviceType: string;
    nextServiceAt: string;
  }[];
  tires: {
    id: number;
    vehiclePlate: string;
    position: string;
    brand: string;
    usageKm: number;
    removedAt: string | null;
  }[];
};

const serviceNames: Record<string, string> = {
  oil_change: "Troca de óleo",
  brake_pads: "Pastilhas de freio",
  air_filter: "Filtro de ar",
  fuel_filter: "Filtro de combustível",
  cooling_system: "Sistema de arrefecimento",
  transmission_oil: "Óleo do câmbio",
  general_inspection: "Revisão geral",
  tire_rotation: "Rodízio de pneus",
  washing: "Lavagem",
  other: "Outro serviço",
};

const vehicleStatusNames: Record<string, string> = {
  operational: "Disponível",
  in_operation: "Em rota",
  stopped: "Parado",
  maintenance: "Em manutenção",
  waiting_part: "Aguardando peça",
  waiting_service: "Aguardando box",
  maintenance_completed: "Manutenção finalizada",
  inactive: "Inativo",
};

function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

function diffDays(targetIso: string): number {
  const a = Date.parse(`${todayIso()}T00:00:00Z`);
  const b = Date.parse(`${targetIso.slice(0, 10)}T00:00:00Z`);
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

function formatBrl(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export async function buildLiveFleetSnapshot(companyId: number): Promise<LiveFleetSnapshot> {
  if (isDbAvailable()) {
    try {
      const [vRes, dRes, trips, fuel, maint, prev, tires] = await Promise.all([
        listCompanyVehicles(companyId, { page: 1, pageSize: 100, offset: 0, query: "", status: undefined }),
        listCompanyDrivers(companyId, { page: 1, pageSize: 100, offset: 0, query: "", status: undefined }),
        listCompanyTrips(companyId),
        listCompanyFuelRecords(companyId),
        listCompanyMaintenanceRecords(companyId),
        listPreventiveMaintenance(companyId),
        listCompanyTires(companyId),
      ]);
      recordDbSuccess();
      return {
        vehicles: vRes.items,
        drivers: dRes.items,
        trips,
        fuelRecords: fuel,
        maintenanceRecords: maint,
        preventivePlans: prev.plans,
        tires,
      };
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const vFb = fallbackListVehicles(companyId, { page: 1, pageSize: 100, offset: 0, query: "" });
  const dFb = fallbackListDrivers(companyId, { page: 1, pageSize: 100, offset: 0, query: "" });
  const prevFb = fallbackPreventiveMaintenance(companyId);

  return {
    vehicles: vFb.rows,
    drivers: dFb.rows,
    trips: fallbackListTrips(companyId),
    fuelRecords: fallbackListFuelRecords(companyId),
    maintenanceRecords: fallbackListMaintenanceRecords(companyId),
    preventivePlans: prevFb.plans,
    tires: fallbackListTires(companyId),
  };
}

export function formatSnapshotForSystemPrompt(snapshot: LiveFleetSnapshot): string {
  const activeTrips = snapshot.trips.filter((t) => t.status === "in_progress");
  const openOs = snapshot.maintenanceRecords.filter((m) => m.status !== "completed");
  const overdueOs = openOs.filter((m) => m.dueAt && diffDays(m.dueAt) < 0);
  const overduePlans = snapshot.preventivePlans.filter((p) => diffDays(p.nextServiceAt) < 0);
  const expiredCnh = snapshot.drivers.filter((d) => d.status === "active" && diffDays(d.licenseExpiresAt) < 0);
  const fuelTotalCents = snapshot.fuelRecords.reduce((s, r) => s + r.amountCents, 0);

  return [
    `DADOS REAIS DA FROTA EM TEMPO REAL (${todayIso()}):`,
    `- Veículos (${snapshot.vehicles.length}): ${snapshot.vehicles.map((v) => `${v.plate} (${v.make} ${v.model}, ${vehicleStatusNames[v.status] ?? v.status})`).join("; ")}`,
    `- Motoristas (${snapshot.drivers.length}): ${snapshot.drivers.map((d) => `${d.fullName} [CNH ${d.licenseCategory}, vence ${d.licenseExpiresAt}, ${d.status}]`).join("; ")}`,
    `- Viagens em rota (${activeTrips.length}): ${activeTrips.map((t) => `${t.vehiclePlate} com ${t.driverName} -> ${t.destination}`).join("; ") || "nenhuma"}`,
    `- OS abertas (${openOs.length}, atrasadas: ${overdueOs.length}): ${openOs.map((o) => `OS-${String(o.id).padStart(4, "0")} ${o.vehiclePlate}: ${o.problem} [${o.status}, prazo ${o.dueAt ?? "sem prazo"}]`).join("; ") || "nenhuma"}`,
    `- Preventivas atrasadas (${overduePlans.length}): ${overduePlans.map((p) => `${p.vehiclePlate} ${serviceNames[p.serviceType] ?? p.serviceType} (${p.nextServiceAt})`).join("; ") || "nenhuma"}`,
    `- CNHs vencidas (${expiredCnh.length}): ${expiredCnh.map((d) => `${d.fullName} (${d.licenseExpiresAt})`).join("; ") || "nenhuma"}`,
    `- Combustível acumulado: ${formatBrl(fuelTotalCents)} em ${snapshot.fuelRecords.length} abastecimentos.`,
  ].join("\n");
}

export function generateLiveFleetAnswer(prompt: string, snapshot: LiveFleetSnapshot): string {
  const lower = prompt.toLowerCase();
  const upper = prompt.toUpperCase();

  // 1. Consulta específica por placa mencionada na pergunta
  const matchedVehicle = snapshot.vehicles.find((v) => upper.includes(v.plate.toUpperCase()));
  if (matchedVehicle) {
    const vOs = snapshot.maintenanceRecords.filter((m) => m.vehiclePlate === matchedVehicle.plate);
    const openOs = vOs.filter((m) => m.status !== "completed");
    const vPlans = snapshot.preventivePlans.filter((p) => p.vehiclePlate === matchedVehicle.plate);
    const vFuel = snapshot.fuelRecords.filter((f) => f.vehiclePlate === matchedVehicle.plate);
    const vTrips = snapshot.trips.filter((t) => t.vehiclePlate === matchedVehicle.plate);
    const vTires = snapshot.tires.filter((t) => t.vehiclePlate === matchedVehicle.plate && t.removedAt === null);
    const totalFuel = vFuel.reduce((s, r) => s + r.amountCents, 0);
    const avgKmplItems = vFuel.filter((f) => f.consumptionKmpl !== null);
    const avgKmpl =
      avgKmplItems.length > 0
        ? (avgKmplItems.reduce((s, f) => s + (f.consumptionKmpl ?? 0), 0) / avgKmplItems.length).toFixed(1)
        : null;

    return [
      `**Dossiê em Tempo Real — ${matchedVehicle.plate} (${matchedVehicle.make} ${matchedVehicle.model} ${matchedVehicle.year})**`,
      "",
      `• **Status Atual:** ${vehicleStatusNames[matchedVehicle.status] ?? matchedVehicle.status}`,
      `• **Ordens de Serviço:** ${openOs.length} aberta(s) de ${vOs.length} registrada(s)${openOs[0] ? ` — destaque: **OS-${String(openOs[0].id).padStart(4, "0")}** (${openOs[0].problem})` : ""}`,
      `• **Preventivas Agendadas:** ${vPlans.length > 0 ? vPlans.map((p) => `${serviceNames[p.serviceType] ?? p.serviceType} (${p.nextServiceAt})`).join(", ") : "nenhum lembrete pendente"}`,
      `• **Combustível:** ${formatBrl(totalFuel)} em ${vFuel.length} abastecimento(s)${avgKmpl ? ` · média de **${avgKmpl} km/L**` : ""}`,
      `• **Pneus Monitorados:** ${vTires.length} ativo(s)${vTires[0] ? ` (maior rodagem: ${Math.max(...vTires.map((t) => t.usageKm)).toLocaleString("pt-BR")} km)` : ""}`,
      `• **Viagens Registradas:** ${vTrips.length} (${vTrips.filter((t) => t.status === "in_progress").length} em trânsito agora)`,
    ].join("\n");
  }

  // 2. Auditoria de CNH / Motoristas
  if (lower.includes("cnh") || lower.includes("motorista") || lower.includes("condutor") || lower.includes("habilita")) {
    const active = snapshot.drivers.filter((d) => d.status === "active");
    const expired = active.filter((d) => diffDays(d.licenseExpiresAt) < 0);
    const soon = active.filter((d) => {
      const days = diffDays(d.licenseExpiresAt);
      return days >= 0 && days <= 60;
    });

    return [
      `**Auditoria de Motoristas & CNH (Dados Reais)**`,
      "",
      `• **Quadro Geral:** ${snapshot.drivers.length} motoristas cadastrados (**${active.length} ativos**).`,
      expired.length > 0
        ? `• **CNHs Vencidas (${expired.length}):** ${expired.map((d) => `**${d.fullName}** (Cat. ${d.licenseCategory}, venceu em ${d.licenseExpiresAt})`).join("; ")}.`
        : "• **CNHs Vencidas:** Nenhuma CNH vencida no momento.",
      soon.length > 0
        ? `• **Vencendo em até 60 dias (${soon.length}):** ${soon.map((d) => `**${d.fullName}** (${d.licenseExpiresAt})`).join("; ")}.`
        : "• **Próximos 60 dias:** Nenhum vencimento iminente.",
      "",
      "**Plano de Ação:** Bloqueie o despacho de motoristas com CNH vencida no módulo **Controle de Saída** e solicite o protocolo de renovação + exame toxicológico para categorias C/D/E.",
    ].join("\n");
  }

  // 3. Viagens / Em Rota / Telemetria
  if (lower.includes("rota") || lower.includes("viagem") || lower.includes("viagens") || lower.includes("trânsito") || lower.includes("saída")) {
    const activeTrips = snapshot.trips.filter((t) => t.status === "in_progress");
    const completedTrips = snapshot.trips.filter((t) => t.status === "completed");
    const totalKm = completedTrips.reduce((s, t) => s + (t.distanceKm ?? 0), 0);

    return [
      `**Monitoramento de Rotas & Despachos (Tempo Real)**`,
      "",
      `• **Veículos em Trânsito Agora (${activeTrips.length}):**`,
      ...(activeTrips.length > 0
        ? activeTrips.map((t) => `  - **${t.vehiclePlate}** · Condutor: **${t.driverName}** · Destino: ${t.destination} (saída com ${t.departureKm.toLocaleString("pt-BR")} km)`)
        : ["  - Nenhum veículo em trânsito no momento."]),
      "",
      `• **Histórico Concluído:** ${completedTrips.length} viagem(ns) encerrada(s) somando **${totalKm.toLocaleString("pt-BR")} km** percorridos.`,
      "• **Dica:** Acompanhe todas as saídas e retornos pela tela **Controle de Saída**.",
    ].join("\n");
  }

  // 4. Custos, Combustível, TCO e OPEX
  if (lower.includes("custo") || lower.includes("gasto") || lower.includes("combust") || lower.includes("consumo") || lower.includes("tco") || lower.includes("opex") || lower.includes("financeir")) {
    const totalFuelCents = snapshot.fuelRecords.reduce((s, r) => s + r.amountCents, 0);
    const totalLiters = snapshot.fuelRecords.reduce((s, r) => s + r.litersMilliliters / 1000, 0);
    const validKmpl = snapshot.fuelRecords.filter((f) => f.consumptionKmpl !== null);
    const avgKmpl =
      validKmpl.length > 0
        ? (validKmpl.reduce((s, f) => s + (f.consumptionKmpl ?? 0), 0) / validKmpl.length).toFixed(1)
        : "—";
    const openOsCount = snapshot.maintenanceRecords.filter((m) => m.status !== "completed").length;

    return [
      `**Raio-X Financeiro & Eficiência Energética (Dados Reais)**`,
      "",
      `• **Gasto Registrado em Combustível:** **${formatBrl(totalFuelCents)}** (${totalLiters.toFixed(1)} litros em ${snapshot.fuelRecords.length} abastecimentos).`,
      `• **Rendimento Médio da Frota:** **${avgKmpl} km/L**.`,
      `• **Passivo de Oficina:** ${openOsCount} Ordem(ns) de Serviço em aberto impactando disponibilidade e OPEX.`,
      "",
      "**Recomendação Executiva:** Acesse o módulo **Financeiro & TCO** para visualizar o **Custo por KM (R$/km)** de cada placa, identificar o veículo vilão de custos e simular metas de economia anual.",
    ].join("\n");
  }

  // 5. Pneus
  if (lower.includes("pneu") || lower.includes("desgaste") || lower.includes("rodízio")) {
    const activeTires = snapshot.tires.filter((t) => t.removedAt === null);
    const criticalTires = activeTires.filter((t) => t.usageKm >= 48000);
    return [
      `**Auditoria do Conjunto Pneumático (Dados Reais)**`,
      "",
      `• **Pneus Ativos Monitorados:** ${activeTires.length} unidades instaladas.`,
      criticalTires.length > 0
        ? `• **Atenção / Próximos do Limite (>= 80% de 60.000 km):** ${criticalTires.map((t) => `**${t.vehiclePlate}** (${t.position} · ${t.brand} · ${t.usageKm.toLocaleString("pt-BR")} km)`).join("; ")}.`
        : "• **Desgaste Crítico:** Nenhum pneu acima de 80% da vida útil no momento.",
      "",
      "**Ação Sugerida:** Agende rodízio preventivo a cada 10.000 km e abra OS de alinhamento para prolongar a vida útil da carcaça em até 20%.",
    ].join("\n");
  }

  // 6. Manutenção / OS / Alertas Críticos
  if (
    lower.includes("crític") ||
    lower.includes("atrasad") ||
    lower.includes("manuten") ||
    lower.includes("oficina") ||
    lower.includes("preventiv") ||
    /\bOS\b/.test(prompt) ||
    lower.includes("ordem de servi") ||
    lower.includes("ordens de servi") ||
    lower.includes("alerta")
  ) {
    const openOs = snapshot.maintenanceRecords.filter((m) => m.status !== "completed");
    const overdueOs = openOs.filter((m) => m.dueAt && diffDays(m.dueAt) < 0);
    const overduePlans = snapshot.preventivePlans.filter((p) => diffDays(p.nextServiceAt) < 0);
    const inShop = snapshot.vehicles.filter((v) => v.status === "maintenance" || v.status === "waiting_part" || v.status === "waiting_service");

    return [
      `**Diagnóstico de Manutenção & Alertas Críticos (Dados Reais)**`,
      "",
      `• **Veículos em Oficina / Espera (${inShop.length}):** ${inShop.length > 0 ? inShop.map((v) => `**${v.plate}** (${v.make} ${v.model} — ${vehicleStatusNames[v.status] ?? v.status})`).join("; ") : "nenhum"}.`,
      `• **OS Abertas (${openOs.length}, sendo ${overdueOs.length} com SLA vencido):**`,
      ...(openOs.length > 0
        ? openOs.slice(0, 5).map((o) => `  - **OS-${String(o.id).padStart(4, "0")} (${o.vehiclePlate})**: ${o.problem} — Resp.: ${o.responsible}${o.dueAt && diffDays(o.dueAt) < 0 ? ` (**ATRASADA há ${Math.abs(diffDays(o.dueAt))}d**)` : ""}`)
        : ["  - Nenhuma OS pendente."]),
      `• **Revisões Preventivas Atrasadas (${overduePlans.length}):** ${overduePlans.length > 0 ? overduePlans.map((p) => `**${p.vehiclePlate}** (${serviceNames[p.serviceType] ?? p.serviceType}, vencida há ${Math.abs(diffDays(p.nextServiceAt))}d)`).join("; ") : "todas em dia!"}`,
      "",
      "**Prioridade Imediata:** Foque na liberação das OS com SLA vencido no Kanban de **Ordens de Serviço** para elevar o índice de disponibilidade da frota.",
    ].join("\n");
  }

  // 7. Resumo Executivo Geral (default inteligente com dados reais!)
  const available = snapshot.vehicles.filter((v) => v.status === "operational" || v.status === "maintenance_completed").length;
  const inOp = snapshot.vehicles.filter((v) => v.status === "in_operation").length;
  const inMaint = snapshot.vehicles.filter((v) => v.status === "maintenance" || v.status === "waiting_part" || v.status === "waiting_service").length;
  const openOs = snapshot.maintenanceRecords.filter((m) => m.status !== "completed");
  const overduePlans = snapshot.preventivePlans.filter((p) => diffDays(p.nextServiceAt) < 0);
  const expiredCnh = snapshot.drivers.filter((d) => d.status === "active" && diffDays(d.licenseExpiresAt) < 0);
  const totalFuel = snapshot.fuelRecords.reduce((s, r) => s + r.amountCents, 0);

  return [
    `**Resumo Executivo da Frota FleetMonitor (${todayIso()})**`,
    "",
    `• **Ativos (${snapshot.vehicles.length} veículos):** **${available}** disponíveis · **${inOp}** em rota · **${inMaint}** em oficina/espera.`,
    `• **Oficina & SLA:** **${openOs.length}** OS aberta(s) e **${overduePlans.length}** revisão(ões) preventiva(s) vencida(s).`,
    `• **Conformidade:** ${snapshot.drivers.length} motoristas cadastrados${expiredCnh.length > 0 ? ` (**${expiredCnh.length} CNH vencida**)` : " (todas as CNHs regulares)"}.`,
    `• **Combustível Registrado:** **${formatBrl(totalFuel)}** em ${snapshot.fuelRecords.length} abastecimento(s).`,
    "",
    "**Dica:** Você pode me perguntar por uma placa específica (ex.: *\"Analise o veículo ADM4K21\"*), por *\"alertas críticos\"*, *\"auditoria de CNH\"*, *\"veículos em rota\"* ou *\"custos e TCO\"*!",
  ].join("\n");
}
