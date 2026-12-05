import { describe, expect, test } from "bun:test";
import {
  fallbackCreateVehicle,
  fallbackCreateVehicleService,
  fallbackGetVehicle,
  fallbackPreventiveMaintenance,
  fallbackSavePreventivePlan,
  fallbackUpdatePreventivePlanStatus,
} from "./fallback-store";

function daysUntil(date: string): number {
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate(),
  ).padStart(2, "0")}`;
  const today = Date.parse(`${todayStr}T00:00:00Z`);
  const dueDate = Date.parse(`${date}T00:00:00Z`);
  return Math.round((dueDate - today) / (24 * 60 * 60 * 1000));
}

function classifyPlanColumn(plan: { status: string; nextServiceAt: string }): string {
  if (plan.status === "in_workshop") return "workshop";
  if (plan.status === "completed") return "completed";
  const diff = daysUntil(plan.nextServiceAt);
  if (diff < 0) return "overdue";
  if (diff <= 7) return "soon";
  return "upcoming";
}

function localDateOffset(daysFromNow: number): string {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

describe("Kanban de Manutenção Preventiva — integridade de registro único (UPDATE sem duplicação)", () => {
  const COMPANY_ID = 1;

  test("move Próximas -> A Fazer -> Em Oficina -> Concluídas preservando o mesmo ID e sem duplicar cartões", () => {
    const vehicle = fallbackCreateVehicle(COMPANY_ID, {
      plate: "KBN1A23",
      chassisNumber: "9BWKBN1A23TEST001",
      make: "Volvo",
      model: "FH 540",
      year: 2024,
      status: "operational",
    });

    // Cria um único plano na coluna "Próximas (7 dias)" (+3 dias)
    const created = fallbackSavePreventivePlan(COMPANY_ID, {
      vehicleId: vehicle.id,
      serviceType: "oil_change",
      nextServiceAt: localDateOffset(3),
    });
    expect("error" in created).toBe(false);
    if ("error" in created) return;

    const initialSnapshot = fallbackPreventiveMaintenance(COMPANY_ID);
    const initialPlan = initialSnapshot.plans.find(
      (p) => p.vehicleId === vehicle.id && p.serviceType === "oil_change",
    );
    expect(initialPlan).toBeDefined();
    if (!initialPlan) return;

    const originalId = initialPlan.id;
    const initialTotalPlans = initialSnapshot.plans.length;
    const initialTotalServices = initialSnapshot.services.length;

    expect(classifyPlanColumn(initialPlan)).toBe("soon");

    // 1. Mover de Próximas -> A Fazer (upcoming)
    const toUpcoming = fallbackUpdatePreventivePlanStatus(COMPANY_ID, originalId, "upcoming");
    expect(toUpcoming.kind).toBe("updated");
    if (toUpcoming.kind !== "updated") return;
    expect(toUpcoming.id).toBe(originalId);
    expect(toUpcoming.status).toBe("scheduled");
    expect(classifyPlanColumn(toUpcoming)).toBe("upcoming");

    const afterUpcoming = fallbackPreventiveMaintenance(COMPANY_ID);
    expect(afterUpcoming.plans.length).toBe(initialTotalPlans);
    expect(afterUpcoming.plans.filter((p) => p.id === originalId).length).toBe(1);

    // 2. Mover de A Fazer -> Em Oficina (workshop)
    const toWorkshop = fallbackUpdatePreventivePlanStatus(COMPANY_ID, originalId, "workshop");
    expect(toWorkshop.kind).toBe("updated");
    if (toWorkshop.kind !== "updated") return;
    expect(toWorkshop.id).toBe(originalId);
    expect(toWorkshop.status).toBe("in_workshop");
    expect(classifyPlanColumn(toWorkshop)).toBe("workshop");

    const vehicleInWorkshop = fallbackGetVehicle(COMPANY_ID, vehicle.id);
    expect(vehicleInWorkshop?.status).toBe("maintenance");

    const afterWorkshop = fallbackPreventiveMaintenance(COMPANY_ID);
    expect(afterWorkshop.plans.length).toBe(initialTotalPlans);
    expect(afterWorkshop.plans.filter((p) => p.id === originalId).length).toBe(1);

    // 3. Mover de Em Oficina -> Concluídas (completed)
    const toCompleted = fallbackUpdatePreventivePlanStatus(COMPANY_ID, originalId, "completed");
    expect(toCompleted.kind).toBe("updated");
    if (toCompleted.kind !== "updated") return;
    expect(toCompleted.id).toBe(originalId);
    expect(toCompleted.status).toBe("completed");
    expect(toCompleted.completedAt).not.toBeNull();
    expect(toCompleted.alreadyCompleted).toBe(false);
    expect(classifyPlanColumn(toCompleted)).toBe("completed");

    // Veículo deve ser liberado de manutenção ao concluir
    const vehicleReleased = fallbackGetVehicle(COMPANY_ID, vehicle.id);
    expect(vehicleReleased?.status).toBe("operational");

    // 4. Recarregar dados (simula F5 / refresh da página) e validar apenas 1 cartão
    const reloaded = fallbackPreventiveMaintenance(COMPANY_ID);
    expect(reloaded.plans.length).toBe(initialTotalPlans);
    expect(reloaded.services.length).toBe(initialTotalServices); // Nenhum INSERT duplicado em serviços
    const matchingPlans = reloaded.plans.filter(
      (p) => p.vehicleId === vehicle.id && p.serviceType === "oil_change",
    );
    expect(matchingPlans.length).toBe(1);
    expect(matchingPlans[0]?.id).toBe(originalId);
    expect(matchingPlans[0]?.status).toBe("completed");

    // 5. Concluir novamente a mesma manutenção — operação idempotente, sem segunda inserção
    const secondComplete = fallbackUpdatePreventivePlanStatus(COMPANY_ID, originalId, "completed");
    expect(secondComplete.kind).toBe("updated");
    if (secondComplete.kind !== "updated") return;
    expect(secondComplete.id).toBe(originalId);
    expect(secondComplete.status).toBe("completed");
    expect(secondComplete.alreadyCompleted).toBe(true);

    const afterDuplicateAttempt = fallbackPreventiveMaintenance(COMPANY_ID);
    expect(afterDuplicateAttempt.plans.length).toBe(initialTotalPlans);
    expect(afterDuplicateAttempt.services.length).toBe(initialTotalServices);
    expect(
      afterDuplicateAttempt.plans.filter((p) => p.id === originalId).length,
    ).toBe(1);
  });

  test("registrar serviço manual conclui o plano correspondente sem duplicá-lo em A Fazer", () => {
    const vehicle = fallbackCreateVehicle(COMPANY_ID, {
      plate: "KBN2B34",
      chassisNumber: "9BWKBN2B34TEST002",
      make: "Scania",
      model: "R 450",
      year: 2023,
      status: "operational",
    });

    fallbackSavePreventivePlan(COMPANY_ID, {
      vehicleId: vehicle.id,
      serviceType: "brake_pads",
      nextServiceAt: localDateOffset(2),
    });

    const before = fallbackPreventiveMaintenance(COMPANY_ID);
    const planBefore = before.plans.find(
      (p) => p.vehicleId === vehicle.id && p.serviceType === "brake_pads",
    );
    expect(planBefore).toBeDefined();
    if (!planBefore) return;

    const serviceResult = fallbackCreateVehicleService(COMPANY_ID, {
      vehicleId: vehicle.id,
      driverId: null,
      serviceType: "brake_pads",
      description: "Troca completa de pastilhas dianteiras",
      occurredAt: localDateOffset(0),
      odometerKm: 52000,
    });
    expect("error" in serviceResult).toBe(false);

    const after = fallbackPreventiveMaintenance(COMPANY_ID);
    const matchingPlans = after.plans.filter(
      (p) => p.vehicleId === vehicle.id && p.serviceType === "brake_pads",
    );
    expect(matchingPlans.length).toBe(1);
    expect(matchingPlans[0]?.id).toBe(planBefore.id);
    expect(matchingPlans[0]?.status).toBe("completed");
    expect(classifyPlanColumn(matchingPlans[0]!)).toBe("completed");
  });
});
