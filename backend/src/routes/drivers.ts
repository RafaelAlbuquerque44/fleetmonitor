import { Hono } from "hono";
import {
  createCompanyDriver,
  deleteCompanyDriver,
  getCompanyDriver,
  listCompanyLicenseAlerts,
  listCompanyDrivers,
  updateCompanyDriver,
} from "../db/drivers";
import {
  fallbackCreateDriver,
  fallbackDeleteDriver,
  fallbackDriverLicenseAlerts,
  fallbackGetDriver,
  fallbackListDrivers,
  fallbackUpdateDriver,
} from "../db/fallback-store";
import { isDbAvailable, recordDbFailure, recordDbSuccess } from "../db";
import { getDatabaseErrorCode, isDatabaseUnavailableError } from "../db/errors";
import { canWriteToFleet, requireAuthentication } from "../middleware/auth";
import type { AppEnvironment } from "../middleware/auth";
import { parseDriverInput, parseDriverListQuery } from "./drivers.validation";

function isUniqueViolation(error: unknown): boolean {
  return getDatabaseErrorCode(error) === "23505";
}

const driverRoutes = new Hono<AppEnvironment>();

driverRoutes.use("*", requireAuthentication);

driverRoutes.get("/", async (c) => {
  const user = c.get("authenticatedUser");
  const parsedQuery = parseDriverListQuery(new URL(c.req.url).searchParams);
  if ("error" in parsedQuery) {
    return c.json({ error: parsedQuery.error }, 400);
  }
  const { page, pageSize } = parsedQuery.value;
  if (isDbAvailable()) {
    try {
      const result = await listCompanyDrivers(user.companyId, parsedQuery.value);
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
  const fallback = fallbackListDrivers(user.companyId, parsedQuery.value);
  return c.json({
    items: fallback.rows,
    page,
    pageSize,
    totalItems: fallback.total,
    totalPages: Math.max(1, Math.ceil(fallback.total / pageSize)),
    statusCounts: fallback.statusCounts,
  });
});

driverRoutes.get("/alerts", async (c) => {
  const user = c.get("authenticatedUser");
  if (isDbAvailable()) {
    try {
      const alerts = await listCompanyLicenseAlerts(user.companyId);
      recordDbSuccess();
      return c.json(alerts);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }
  return c.json(fallbackDriverLicenseAlerts(user.companyId));
});

driverRoutes.get("/:id", async (c) => {
  const user = c.get("authenticatedUser");
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
    return c.json({ error: "Identificador de motorista inválido." }, 400);
  }

  if (isDbAvailable()) {
    try {
      const driver = await getCompanyDriver(user.companyId, id);
      recordDbSuccess();
      if (!driver) {
        return c.json({ error: "Motorista não encontrado." }, 404);
      }
      return c.json(driver);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fallback = fallbackGetDriver(user.companyId, id);
  if (!fallback) {
    return c.json({ error: "Motorista não encontrado." }, 404);
  }
  return c.json(fallback);
});

driverRoutes.post("/", async (c) => {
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

  const parsed = parseDriverInput(body);
  if ("error" in parsed) {
    return c.json({ error: parsed.error }, 400);
  }

  if (isDbAvailable()) {
    try {
      const driver = await createCompanyDriver(user.companyId, parsed.value);
      recordDbSuccess();
      return c.json(driver, 201);
    } catch (error) {
      if (isUniqueViolation(error)) {
        return c.json({ error: "Já existe um motorista cadastrado com esse CPF." }, 409);
      }
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  try {
    const fallback = fallbackCreateDriver(user.companyId, parsed.value);
    return c.json(fallback, 201);
  } catch (fbErr: unknown) {
    if ((fbErr as { code?: string })?.code === "23505") {
      return c.json({ error: "Já existe um motorista cadastrado com esse CPF." }, 409);
    }
    throw fbErr;
  }
});

driverRoutes.put("/:id", async (c) => {
  const user = c.get("authenticatedUser");
  if (!canWriteToFleet(user)) {
    return c.json({ error: "Esta conta não permite alterações na frota." }, 403);
  }
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
    return c.json({ error: "Identificador de motorista inválido." }, 400);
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

  const parsed = parseDriverInput(body);
  if ("error" in parsed) {
    return c.json({ error: parsed.error }, 400);
  }

  if (isDbAvailable()) {
    try {
      const driver = await updateCompanyDriver(user.companyId, id, parsed.value);
      recordDbSuccess();
      if (!driver) {
        return c.json({ error: "Motorista não encontrado." }, 404);
      }
      return c.json(driver);
    } catch (error) {
      if (isUniqueViolation(error)) {
        return c.json({ error: "Já existe um motorista cadastrado com esse CPF." }, 409);
      }
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  try {
    const fallback = fallbackUpdateDriver(user.companyId, id, parsed.value);
    if (!fallback) {
      return c.json({ error: "Motorista não encontrado." }, 404);
    }
    return c.json(fallback);
  } catch (fbErr: unknown) {
    if ((fbErr as { code?: string })?.code === "23505") {
      return c.json({ error: "Já existe um motorista cadastrado com esse CPF." }, 409);
    }
    throw fbErr;
  }
});

driverRoutes.delete("/:id", async (c) => {
  const user = c.get("authenticatedUser");
  if (!canWriteToFleet(user)) {
    return c.json({ error: "Esta conta não permite alterações na frota." }, 403);
  }
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
    return c.json({ error: "Identificador de motorista inválido." }, 400);
  }

  if (isDbAvailable()) {
    try {
      const driver = await deleteCompanyDriver(user.companyId, id);
      recordDbSuccess();
      if (!driver) {
        return c.json({ error: "Motorista não encontrado." }, 404);
      }
      return c.json({ ok: true });
    } catch (error) {
      if (getDatabaseErrorCode(error) === "23503") {
        return c.json({ error: "Não é possível remover um motorista com dados vinculados." }, 409);
      }
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const deleted = fallbackDeleteDriver(user.companyId, id);
  if (!deleted) {
    return c.json({ error: "Motorista não encontrado." }, 404);
  }
  return c.json({ ok: true });
});

export default driverRoutes;
