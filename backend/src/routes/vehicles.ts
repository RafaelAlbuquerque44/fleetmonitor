import { Hono } from "hono";
import {
  createCompanyVehicle,
  deleteCompanyVehicle,
  getCompanyFleetStatusRows,
  getCompanyVehicle,
  listCompanyVehicles,
  updateCompanyVehicle,
} from "../db/vehicles";
import {
  correctCompanyVehicleOdometer,
  listCompanyVehicleOdometerHistory,
} from "../db/odometer";
import {
  fallbackCorrectVehicleOdometer,
  fallbackCreateVehicle,
  fallbackDeleteVehicle,
  fallbackGetVehicle,
  fallbackListVehicleOdometerHistory,
  fallbackListVehicles,
  fallbackSummary,
  fallbackUpdateVehicle,
} from "../db/fallback-store";
import { isDbAvailable, recordDbFailure, recordDbSuccess } from "../db";
import { getDatabaseErrorCode, isDatabaseUnavailableError } from "../db/errors";
import { canWriteToFleet, requireAuthentication } from "../middleware/auth";
import type { AppEnvironment } from "../middleware/auth";
import {
  parseOdometerCorrectionInput,
  parseVehicleInput,
  parseVehicleListQuery,
} from "./vehicles.validation";
import { makeDriverSummary, makeFleetSummary } from "./vehicles.summary";

function isUniqueViolation(error: unknown): boolean {
  return getDatabaseErrorCode(error) === "23505";
}

function isForeignKeyViolation(error: unknown): boolean {
  return getDatabaseErrorCode(error) === "23503";
}

const vehicleRoutes = new Hono<AppEnvironment>();

vehicleRoutes.use("*", requireAuthentication);

vehicleRoutes.get("/summary", async (c) => {
  const user = c.get("authenticatedUser");
  if (isDbAvailable()) {
    try {
      const { vehicleStatusRows, driverStatusRows, averageDowntimeHours } =
        await getCompanyFleetStatusRows(user.companyId);
      recordDbSuccess();

      return c.json({
        ...makeFleetSummary(vehicleStatusRows, new Date(), averageDowntimeHours),
        ...makeDriverSummary(driverStatusRows),
      });
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }
  return c.json(fallbackSummary(user.companyId));
});

vehicleRoutes.get("/", async (c) => {
  const user = c.get("authenticatedUser");
  const parsedQuery = parseVehicleListQuery(new URL(c.req.url).searchParams);
  if ("error" in parsedQuery) {
    return c.json({ error: parsedQuery.error }, 400);
  }
  const { page, pageSize } = parsedQuery.value;
  if (isDbAvailable()) {
    try {
      const result = await listCompanyVehicles(user.companyId, parsedQuery.value);
      recordDbSuccess();
      return c.json({
        items: result.items,
        page,
        pageSize,
        totalItems: result.totalItems,
        totalPages: Math.max(1, Math.ceil(result.totalItems / pageSize)),
        statusCounts: result.statusCounts,
      });
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }
  const result = fallbackListVehicles(user.companyId, {
    page,
    pageSize,
    offset: parsedQuery.value.offset,
    query: parsedQuery.value.query,
    status: parsedQuery.value.status,
  });
  return c.json({
    items: result.rows,
    page,
    pageSize,
    totalItems: result.total,
    totalPages: Math.max(1, Math.ceil(result.total / pageSize)),
    statusCounts: result.statusCounts,
  });
});

vehicleRoutes.get("/:id", async (c) => {
  const user = c.get("authenticatedUser");
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
    return c.json({ error: "Identificador de veículo inválido." }, 400);
  }

  if (isDbAvailable()) {
    try {
      const vehicle = await getCompanyVehicle(user.companyId, id);
      recordDbSuccess();
      if (!vehicle) {
        return c.json({ error: "Veículo não encontrado." }, 404);
      }
      return c.json(vehicle);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const vehicle = fallbackGetVehicle(user.companyId, id);
  if (!vehicle) {
    return c.json({ error: "Veículo não encontrado." }, 404);
  }
  return c.json(vehicle);
});

vehicleRoutes.post("/", async (c) => {
  const user = c.get("authenticatedUser");
  if (!canWriteToFleet(user)) {
    return c.json({ error: "Esta conta não permite alterações na frota." }, 403);
  }
  let body: unknown;

  try {
    body = await c.req.json();
  } catch (error) {
    if (error instanceof SyntaxError) {
      return c.json({ error: "O corpo da requisição deve ser um JSON válido." }, 400);
    }
    throw error;
  }

  const parsed = parseVehicleInput(body);
  if ("error" in parsed) {
    return c.json({ error: parsed.error }, 400);
  }

  if (isDbAvailable()) {
    try {
      const vehicle = await createCompanyVehicle(user.companyId, parsed.value, user.email);
      recordDbSuccess();
      return c.json(vehicle, 201);
    } catch (error) {
      if (isUniqueViolation(error)) {
        return c.json({ error: "Já existe um veículo cadastrado com essa placa ou chassi." }, 409);
      }
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  try {
    const created = fallbackCreateVehicle(user.companyId, parsed.value, user.email);
    return c.json(created, 201);
  } catch (fallbackErr) {
    if (isUniqueViolation(fallbackErr)) {
      return c.json({ error: "Já existe um veículo cadastrado com essa placa ou chassi." }, 409);
    }
    throw fallbackErr;
  }
});

vehicleRoutes.put("/:id", async (c) => {
  const user = c.get("authenticatedUser");
  if (!canWriteToFleet(user)) {
    return c.json({ error: "Esta conta não permite alterações na frota." }, 403);
  }
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
    return c.json({ error: "Identificador de veículo inválido." }, 400);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch (error) {
    if (error instanceof SyntaxError) {
      return c.json({ error: "O corpo da requisição deve ser um JSON válido." }, 400);
    }
    throw error;
  }

  const parsed = parseVehicleInput(body);
  if ("error" in parsed) {
    return c.json({ error: parsed.error }, 400);
  }

  if (isDbAvailable()) {
    try {
      const vehicle = await updateCompanyVehicle(user.companyId, id, parsed.value);
      recordDbSuccess();
      if (!vehicle) {
        return c.json({ error: "Veículo não encontrado." }, 404);
      }
      return c.json(vehicle);
    } catch (error) {
      if (isUniqueViolation(error)) {
        return c.json({ error: "Já existe um veículo cadastrado com essa placa ou chassi." }, 409);
      }
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  try {
    const updated = fallbackUpdateVehicle(user.companyId, id, parsed.value);
    if (!updated) {
      return c.json({ error: "Veículo não encontrado." }, 404);
    }
    return c.json(updated);
  } catch (fallbackErr) {
    if (isUniqueViolation(fallbackErr)) {
      return c.json({ error: "Já existe um veículo cadastrado com essa placa ou chassi." }, 409);
    }
    throw fallbackErr;
  }
});

vehicleRoutes.delete("/:id", async (c) => {
  const user = c.get("authenticatedUser");
  if (!canWriteToFleet(user)) {
    return c.json({ error: "Esta conta não permite alterações na frota." }, 403);
  }
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
    return c.json({ error: "Identificador de veículo inválido." }, 400);
  }

  if (isDbAvailable()) {
    try {
      const vehicle = await deleteCompanyVehicle(user.companyId, id);
      recordDbSuccess();
      if (!vehicle) {
        return c.json({ error: "Veículo não encontrado." }, 404);
      }
      return c.json({ ok: true });
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        return c.json(
          { error: "Não é possível remover um veículo com dados vinculados." },
          409,
        );
      }
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const ok = fallbackDeleteVehicle(user.companyId, id);
  if (!ok) {
    return c.json({ error: "Veículo não encontrado." }, 404);
  }
  return c.json({ ok: true });
});

vehicleRoutes.get("/:id/odometer-history", async (c) => {
  const user = c.get("authenticatedUser");
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
    return c.json({ error: "Identificador de veículo inválido." }, 400);
  }

  if (isDbAvailable()) {
    try {
      const history = await listCompanyVehicleOdometerHistory(user.companyId, id);
      recordDbSuccess();
      if (!history) {
        return c.json({ error: "Veículo não encontrado." }, 404);
      }
      return c.json(history);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fbHistory = fallbackListVehicleOdometerHistory(user.companyId, id);
  if (!fbHistory) {
    return c.json({ error: "Veículo não encontrado." }, 404);
  }
  return c.json(fbHistory);
});

vehicleRoutes.post("/:id/odometer-correction", async (c) => {
  const user = c.get("authenticatedUser");
  if (!canWriteToFleet(user)) {
    return c.json({ error: "Esta conta não permite alterações na frota." }, 403);
  }
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
    return c.json({ error: "Identificador de veículo inválido." }, 400);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch (error) {
    if (error instanceof SyntaxError) {
      return c.json({ error: "O corpo da requisição deve ser um JSON válido." }, 400);
    }
    throw error;
  }

  const parsed = parseOdometerCorrectionInput(body);
  if ("error" in parsed) {
    return c.json({ error: parsed.error }, 400);
  }

  if (isDbAvailable()) {
    try {
      const result = await correctCompanyVehicleOdometer(
        user.companyId,
        id,
        parsed.value,
        user.email,
      );
      recordDbSuccess();
      if (result.kind === "vehicle-not-found") {
        return c.json({ error: "Veículo não encontrado." }, 404);
      }
      return c.json({
        ok: true,
        previousOdometerKm: result.previousOdometerKm,
        newOdometerKm: result.newOdometerKm,
      });
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fbResult = fallbackCorrectVehicleOdometer(user.companyId, id, parsed.value, user.email);
  if (fbResult.kind === "vehicle-not-found") {
    return c.json({ error: "Veículo não encontrado." }, 404);
  }
  return c.json({
    ok: true,
    previousOdometerKm: fbResult.previousOdometerKm,
    newOdometerKm: fbResult.newOdometerKm,
  });
});

export default vehicleRoutes;
