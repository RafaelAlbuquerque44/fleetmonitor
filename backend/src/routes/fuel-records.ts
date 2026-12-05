import { Hono } from "hono";
import { isDbAvailable, recordDbFailure, recordDbSuccess } from "../db";
import { isDatabaseUnavailableError } from "../db/errors";
import { fallbackCreateFuelRecord, fallbackFuelSummary, fallbackListFuelRecords } from "../db/fallback-store";
import { createCompanyFuelRecord, getCompanyFuelSummary, listCompanyFuelRecords } from "../db/fuel";
import { canWriteToFleet, requireAuthentication, type AppEnvironment } from "../middleware/auth";
import { parseFuelRecordInput } from "./fleet-records.validation";

const routes = new Hono<AppEnvironment>();
routes.use("*", requireAuthentication);

routes.get("/summary", async (c) => {
  const user = c.get("authenticatedUser");
  if (isDbAvailable()) {
    try {
      const summary = await getCompanyFuelSummary(user.companyId);
      recordDbSuccess();
      return c.json(summary);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }
  return c.json(fallbackFuelSummary(user.companyId));
});

routes.get("/", async (c) => {
  const user = c.get("authenticatedUser");
  if (isDbAvailable()) {
    try {
      const records = await listCompanyFuelRecords(user.companyId);
      recordDbSuccess();
      return c.json(records);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }
  return c.json(fallbackListFuelRecords(user.companyId));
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
  const parsed = parseFuelRecordInput(body);
  if ("error" in parsed) return c.json({ error: parsed.error }, 400);

  if (isDbAvailable()) {
    try {
      const result = await createCompanyFuelRecord(user.companyId, parsed.value, user.email);
      recordDbSuccess();
      if (result.kind === "reference-not-found") {
        return c.json({ error: "Selecione um veículo e um motorista ativo da sua empresa." }, 400);
      }
      if (result.kind === "odometer-below-current") {
        return c.json(
          { error: `A quilometragem informada não pode ser inferior ao hodômetro atual do veículo (${result.currentOdometerKm.toLocaleString("pt-BR")} km).` },
          409,
        );
      }
      if (result.kind === "odometer-not-increasing") {
        return c.json({ error: "A quilometragem deve ser maior que o último abastecimento registrado." }, 409);
      }
      if (result.kind === "date-out-of-order") {
        return c.json({ error: "A data não pode ser anterior ao último abastecimento do veículo." }, 409);
      }
      return c.json({ id: result.id }, 201);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fbResult = fallbackCreateFuelRecord(user.companyId, parsed.value, user.email);
  if (fbResult.kind === "reference-not-found") {
    return c.json({ error: "Selecione um veículo e um motorista ativo da sua empresa." }, 400);
  }
  if (fbResult.kind === "odometer-below-current") {
    return c.json(
      { error: `A quilometragem informada não pode ser inferior ao hodômetro atual do veículo (${fbResult.currentOdometerKm.toLocaleString("pt-BR")} km).` },
      409,
    );
  }
  if (fbResult.kind === "odometer-not-increasing") {
    return c.json({ error: "A quilometragem deve ser maior que o último abastecimento registrado." }, 409);
  }
  if (fbResult.kind === "date-out-of-order") {
    return c.json({ error: "A data não pode ser anterior ao último abastecimento do veículo." }, 409);
  }
  return c.json({ id: fbResult.id }, 201);
});

export default routes;
