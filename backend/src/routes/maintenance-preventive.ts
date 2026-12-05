import { Hono } from "hono";
import { isDbAvailable, recordDbFailure, recordDbSuccess } from "../db";
import { isDatabaseUnavailableError } from "../db/errors";
import {
  createOdometerReading,
  createVehicleService,
  listPreventiveMaintenance,
  savePreventiveMaintenancePlan,
  updatePreventivePlanKanbanStatus,
  type PreventiveKanbanTargetColumn,
} from "../db/preventive-maintenance";
import {
  fallbackCreateOdometerReading,
  fallbackCreateVehicleService,
  fallbackPreventiveMaintenance,
  fallbackSavePreventivePlan,
  fallbackUpdatePreventivePlanStatus,
} from "../db/fallback-store";
import {
  canWriteToFleet,
  requireAuthentication,
  type AppEnvironment,
} from "../middleware/auth";
import {
  parseOdometerReadingInput,
  parsePreventiveMaintenancePlanInput,
  parseVehicleServiceInput,
} from "./fleet-records.validation";

const routes = new Hono<AppEnvironment>();
routes.use("*", requireAuthentication);

async function readJsonBody(request: Request) {
  try {
    return { body: await request.json() as unknown };
  } catch (error) {
    if (error instanceof SyntaxError) {
      return { error: "O corpo da requisição deve ser um JSON válido." };
    }
    throw error;
  }
}

routes.get("/", async (c) => {
  const user = c.get("authenticatedUser");
  if (isDbAvailable()) {
    try {
      const data = await listPreventiveMaintenance(user.companyId);
      recordDbSuccess();
      return c.json(data);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }
  return c.json(fallbackPreventiveMaintenance(user.companyId));
});

routes.post("/plans", async (c) => {
  const user = c.get("authenticatedUser");
  if (!canWriteToFleet(user)) {
    return c.json({ error: "Esta conta não permite alterações na frota." }, 403);
  }
  const parsedBody = await readJsonBody(c.req.raw);
  if ("error" in parsedBody) return c.json({ error: parsedBody.error }, 400);
  const parsed = parsePreventiveMaintenancePlanInput(parsedBody.body);
  if ("error" in parsed) return c.json({ error: parsed.error }, 400);

  if (isDbAvailable()) {
    try {
      const result = await savePreventiveMaintenancePlan(user.companyId, parsed.value);
      recordDbSuccess();
      if (result.kind === "vehicle-not-found") {
        return c.json({ error: "O veículo selecionado não pertence à sua empresa." }, 400);
      }
      return c.json({ id: result.id }, 200);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fbResult = fallbackSavePreventivePlan(user.companyId, parsed.value);
  if (fbResult.kind === "vehicle-not-found") {
    return c.json({ error: "O veículo selecionado não pertence à sua empresa." }, 400);
  }
  return c.json({ id: fbResult.id }, 200);
});

const validTargetColumns = new Set<PreventiveKanbanTargetColumn>([
  "overdue",
  "soon",
  "upcoming",
  "workshop",
  "completed",
]);

routes.patch("/plans/:id/status", async (c) => {
  const user = c.get("authenticatedUser");
  if (!canWriteToFleet(user)) {
    return c.json({ error: "Esta conta não permite alterações na frota." }, 403);
  }

  const planId = Number(c.req.param("id"));
  if (!Number.isSafeInteger(planId) || planId < 1 || planId > 2_147_483_647) {
    return c.json({ error: "Identificador de plano preventivo inválido." }, 400);
  }

  const parsedBody = await readJsonBody(c.req.raw);
  if ("error" in parsedBody) return c.json({ error: parsedBody.error }, 400);
  const rawColumn =
    typeof parsedBody.body === "object" &&
    parsedBody.body !== null &&
    "targetColumn" in parsedBody.body
      ? (parsedBody.body as { targetColumn?: unknown }).targetColumn
      : undefined;
  if (typeof rawColumn !== "string" || !validTargetColumns.has(rawColumn as PreventiveKanbanTargetColumn)) {
    return c.json({ error: "Coluna de destino inválida." }, 400);
  }
  const targetColumn = rawColumn as PreventiveKanbanTargetColumn;

  if (isDbAvailable()) {
    try {
      const result = await updatePreventivePlanKanbanStatus(user.companyId, planId, targetColumn);
      recordDbSuccess();
      if (result.kind === "plan-not-found") {
        return c.json({ error: "Manutenção preventiva não encontrada." }, 404);
      }
      return c.json({
        id: result.id,
        status: result.status,
        nextServiceAt: result.nextServiceAt,
        completedAt: result.completedAt,
        alreadyCompleted: result.alreadyCompleted,
      });
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fbResult = fallbackUpdatePreventivePlanStatus(user.companyId, planId, targetColumn);
  if (fbResult.kind === "plan-not-found") {
    return c.json({ error: "Manutenção preventiva não encontrada." }, 404);
  }
  return c.json({
    id: fbResult.id,
    status: fbResult.status,
    nextServiceAt: fbResult.nextServiceAt,
    completedAt: fbResult.completedAt,
    alreadyCompleted: fbResult.alreadyCompleted,
  });
});

routes.post("/readings", async (c) => {
  const user = c.get("authenticatedUser");
  if (!canWriteToFleet(user)) {
    return c.json({ error: "Esta conta não permite alterações na frota." }, 403);
  }
  const parsedBody = await readJsonBody(c.req.raw);
  if ("error" in parsedBody) return c.json({ error: parsedBody.error }, 400);
  const parsed = parseOdometerReadingInput(parsedBody.body);
  if ("error" in parsed) return c.json({ error: parsed.error }, 400);

  if (isDbAvailable()) {
    try {
      const result = await createOdometerReading(user.companyId, parsed.value, user.email);
      recordDbSuccess();
      if (result.kind === "vehicle-not-found") {
        return c.json({ error: "O veículo selecionado não pertence à sua empresa." }, 400);
      }
      if (result.kind === "driver-not-found") {
        return c.json({ error: "Selecione um motorista ativo da sua empresa." }, 400);
      }
      if (result.kind === "odometer-not-increasing") {
        return c.json(
          { error: `A quilometragem deve ser maior que a última registrada (${result.currentOdometerKm.toLocaleString("pt-BR")} km).` },
          409,
        );
      }
      return c.json({ id: result.id, distanceKm: result.distanceKm, odometerKm: result.odometerKm }, 201);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fbResult = fallbackCreateOdometerReading(user.companyId, parsed.value, user.email);
  if (fbResult.kind === "vehicle-not-found") {
    return c.json({ error: "O veículo selecionado não pertence à sua empresa." }, 400);
  }
  if (fbResult.kind === "driver-not-found") {
    return c.json({ error: "Selecione um motorista ativo da sua empresa." }, 400);
  }
  if (fbResult.kind === "odometer-not-increasing") {
    return c.json(
      { error: `A quilometragem deve ser maior que a última registrada (${fbResult.currentOdometerKm.toLocaleString("pt-BR")} km).` },
      409,
    );
  }
  return c.json({ id: fbResult.id, distanceKm: fbResult.distanceKm, odometerKm: fbResult.odometerKm }, 201);
});

routes.post("/services", async (c) => {
  const user = c.get("authenticatedUser");
  if (!canWriteToFleet(user)) {
    return c.json({ error: "Esta conta não permite alterações na frota." }, 403);
  }
  const parsedBody = await readJsonBody(c.req.raw);
  if ("error" in parsedBody) return c.json({ error: parsedBody.error }, 400);
  const parsed = parseVehicleServiceInput(parsedBody.body);
  if ("error" in parsed) return c.json({ error: parsed.error }, 400);

  if (isDbAvailable()) {
    try {
      const result = await createVehicleService(user.companyId, parsed.value, user.email);
      recordDbSuccess();
      if (result.kind === "vehicle-not-found") {
        return c.json({ error: "O veículo selecionado não pertence à sua empresa." }, 400);
      }
      if (result.kind === "driver-not-found") {
        return c.json({ error: "Selecione um motorista ativo da sua empresa." }, 400);
      }
      return c.json({ id: result.id }, 201);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fbResult = fallbackCreateVehicleService(user.companyId, parsed.value, user.email);
  if (fbResult.kind === "vehicle-not-found") {
    return c.json({ error: "O veículo selecionado não pertence à sua empresa." }, 400);
  }
  if (fbResult.kind === "driver-not-found") {
    return c.json({ error: "Selecione um motorista ativo da sua empresa." }, 400);
  }
  return c.json({ id: fbResult.id }, 201);
});

export default routes;
