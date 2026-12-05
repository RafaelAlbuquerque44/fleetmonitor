import { Hono } from "hono";
import { isDbAvailable, recordDbFailure, recordDbSuccess } from "../db";
import { getDatabaseErrorCode, isDatabaseUnavailableError } from "../db/errors";
import { fallbackCreateTire, fallbackCreateTireEvent, fallbackListTires } from "../db/fallback-store";
import { createCompanyTire, createCompanyTireEvent, listCompanyTires } from "../db/tires";
import { canWriteToFleet, requireAuthentication, type AppEnvironment } from "../middleware/auth";
import { parseTireEventInput, parseTireInput } from "./fleet-records.validation";

const routes = new Hono<AppEnvironment>();
routes.use("*", requireAuthentication);

routes.get("/", async (c) => {
  const user = c.get("authenticatedUser");
  if (isDbAvailable()) {
    try {
      const tires = await listCompanyTires(user.companyId);
      recordDbSuccess();
      return c.json(tires);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }
  return c.json(fallbackListTires(user.companyId));
});

routes.post("/", async (c) => {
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
  const parsed = parseTireInput(body);
  if ("error" in parsed) return c.json({ error: parsed.error }, 400);

  if (isDbAvailable()) {
    try {
      const result = await createCompanyTire(user.companyId, parsed.value, user.email);
      recordDbSuccess();
      if (result.kind === "vehicle-not-found") {
        return c.json({ error: "O veículo selecionado não pertence à sua empresa." }, 400);
      }
      if (result.kind === "serial-in-use") {
        return c.json({ error: "Este código/número de fogo já está instalado em outra posição ativa." }, 409);
      }
      if (result.kind === "odometer-outdated") {
        return c.json({ error: "A quilometragem de instalação não pode ser anterior ao último registro." }, 409);
      }
      return c.json({ id: result.id }, 201);
    } catch (error) {
      if (getDatabaseErrorCode(error) === "23505") {
        return c.json({ error: "Já existe um pneu ativo nesta posição ou com o mesmo código." }, 409);
      }
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fbResult = fallbackCreateTire(user.companyId, parsed.value, user.email);
  if (fbResult.kind === "vehicle-not-found") {
    return c.json({ error: "O veículo selecionado não pertence à sua empresa." }, 400);
  }
  if (fbResult.kind === "serial-in-use") {
    return c.json({ error: "Este código/número de fogo já está instalado em outra posição ativa." }, 409);
  }
  if (fbResult.kind === "odometer-outdated") {
    return c.json({ error: "A quilometragem de instalação não pode ser anterior ao último registro." }, 409);
  }
  return c.json({ id: fbResult.id }, 201);
});

routes.post("/:id/events", async (c) => {
  const user = c.get("authenticatedUser");
  if (!canWriteToFleet(user)) {
    return c.json({ error: "Esta conta não permite alterações na frota." }, 403);
  }
  const tireId = Number(c.req.param("id"));
  if (!Number.isSafeInteger(tireId) || tireId < 1 || tireId > 2_147_483_647) {
    return c.json({ error: "Identificador de pneu inválido." }, 400);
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
  const parsed = parseTireEventInput(body);
  if ("error" in parsed) return c.json({ error: parsed.error }, 400);

  if (isDbAvailable()) {
    try {
      const result = await createCompanyTireEvent(user.companyId, tireId, parsed.value, user.email);
      recordDbSuccess();
      if (result.kind === "tire-not-found") return c.json({ error: "Pneu não encontrado." }, 404);
      if (result.kind === "tire-removed") return c.json({ error: "Não é possível adicionar eventos a um pneu substituído." }, 409);
      if (result.kind === "event-before-installation") {
        return c.json({ error: "A data e a quilometragem do evento não podem anteceder a instalação." }, 400);
      }
      return c.json({ id: result.id }, 201);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fbResult = fallbackCreateTireEvent(user.companyId, tireId, parsed.value, user.email);
  if (fbResult.kind === "tire-not-found") return c.json({ error: "Pneu não encontrado." }, 404);
  if (fbResult.kind === "tire-removed") return c.json({ error: "Não é possível adicionar eventos a um pneu substituído." }, 409);
  if (fbResult.kind === "event-before-installation") {
    return c.json({ error: "A data e a quilometragem do evento não podem anteceder a instalação." }, 400);
  }
  return c.json({ id: fbResult.id }, 201);
});

export default routes;
