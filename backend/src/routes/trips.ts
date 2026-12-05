import { Hono } from "hono";
import { isDbAvailable, recordDbFailure, recordDbSuccess } from "../db";
import { isDatabaseUnavailableError } from "../db/errors";
import {
  cancelCompanyTrip,
  completeCompanyTrip,
  createCompanyTrip,
  listCompanyTrips,
} from "../db/trips";
import {
  fallbackCancelTrip,
  fallbackCompleteTrip,
  fallbackCreateTrip,
  fallbackListTrips,
} from "../db/fallback-store";
import { canWriteToFleet, requireAuthentication, type AppEnvironment } from "../middleware/auth";
import {
  parseTripDepartureInput,
  parseTripReturnInput,
} from "./trips.validation";

const routes = new Hono<AppEnvironment>();
routes.use("*", requireAuthentication);

routes.get("/", async (c) => {
  const user = c.get("authenticatedUser");
  if (isDbAvailable()) {
    try {
      const list = await listCompanyTrips(user.companyId);
      recordDbSuccess();
      return c.json(list);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }
  return c.json(fallbackListTrips(user.companyId));
});

routes.post("/departure", async (c) => {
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

  const parsed = parseTripDepartureInput(body);
  if ("error" in parsed) {
    return c.json({ error: parsed.error }, 400);
  }

  if (isDbAvailable()) {
    try {
      const result = await createCompanyTrip(user.companyId, parsed.value, user.email);
      recordDbSuccess();
      if (result.kind === "vehicle-not-found") {
        return c.json({ error: "Veículo não encontrado ou não pertence à empresa." }, 404);
      }
      if (result.kind === "vehicle-busy") {
        return c.json({ error: "Este veículo já está em rota ou em manutenção." }, 409);
      }
      if (result.kind === "driver-not-found") {
        return c.json({ error: "Motorista não encontrado ou inativo." }, 404);
      }
      if (result.kind === "odometer-below-current") {
        return c.json(
          { error: `O odômetro de saída não pode ser inferior ao hodômetro atual do veículo (${result.currentOdometerKm.toLocaleString("pt-BR")} km).` },
          409,
        );
      }
      return c.json({ ok: true, id: result.id }, 201);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fallbackResult = fallbackCreateTrip(user.companyId, parsed.value, user.email);
  if (fallbackResult.kind === "vehicle-not-found") {
    return c.json({ error: "Veículo não encontrado ou não pertence à empresa." }, 404);
  }
  if (fallbackResult.kind === "vehicle-busy") {
    return c.json({ error: "Este veículo já está em rota ou em manutenção." }, 409);
  }
  if (fallbackResult.kind === "driver-not-found") {
    return c.json({ error: "Motorista não encontrado ou inativo." }, 404);
  }
  if (fallbackResult.kind === "odometer-below-current") {
    return c.json(
      { error: `O odômetro de saída não pode ser inferior ao hodômetro atual do veículo (${fallbackResult.currentOdometerKm.toLocaleString("pt-BR")} km).` },
      409,
    );
  }
  return c.json({ ok: true, id: fallbackResult.id }, 201);
});

routes.post("/:id/return", async (c) => {
  const user = c.get("authenticatedUser");
  if (!canWriteToFleet(user)) {
    return c.json({ error: "Esta conta não permite alterações na frota." }, 403);
  }

  const tripId = Number(c.req.param("id"));
  if (!Number.isSafeInteger(tripId) || tripId <= 0 || tripId > 2_147_483_647) {
    return c.json({ error: "Identificador de viagem inválido." }, 400);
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

  const parsed = parseTripReturnInput(body);
  if ("error" in parsed) {
    return c.json({ error: parsed.error }, 400);
  }

  if (isDbAvailable()) {
    try {
      const result = await completeCompanyTrip(user.companyId, tripId, parsed.value, user.email);
      recordDbSuccess();
      if (result.kind === "trip-not-found") {
        return c.json({ error: "Viagem não encontrada." }, 404);
      }
      if (result.kind === "already-completed") {
        return c.json({ error: "Esta viagem já foi concluída anteriormente." }, 409);
      }
      if (result.kind === "not-in-progress") {
        return c.json({ error: "Apenas viagens em trânsito podem ser concluídas." }, 409);
      }
      if (result.kind === "invalid-km") {
        return c.json({ error: "O odômetro de retorno não pode ser inferior ao odômetro de saída." }, 400);
      }
      if (result.kind === "invalid-return-date") {
        return c.json({ error: "A data de retorno não pode ser anterior à data de saída." }, 400);
      }
      return c.json({
        ok: true,
        distanceKm: result.distanceKm,
        fuelConsumedMl: result.fuelConsumedMl,
        remainingFuelBalanceMl: result.remainingFuelBalanceMl,
      });
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fallbackResult = fallbackCompleteTrip(user.companyId, tripId, parsed.value, user.email);
  if (fallbackResult.kind === "trip-not-found") {
    return c.json({ error: "Viagem não encontrada." }, 404);
  }
  if (fallbackResult.kind === "already-completed") {
    return c.json({ error: "Esta viagem já foi concluída anteriormente." }, 409);
  }
  if (fallbackResult.kind === "not-in-progress") {
    return c.json({ error: "Apenas viagens em trânsito podem ser concluídas." }, 409);
  }
  if (fallbackResult.kind === "invalid-km") {
    return c.json({ error: "O odômetro de retorno não pode ser inferior ao odômetro de saída." }, 400);
  }
  if (fallbackResult.kind === "invalid-return-date") {
    return c.json({ error: "A data de retorno não pode ser anterior à data de saída." }, 400);
  }
  return c.json({
    ok: true,
    distanceKm: fallbackResult.distanceKm,
    fuelConsumedMl: fallbackResult.fuelConsumedMl,
    remainingFuelBalanceMl: fallbackResult.remainingFuelBalanceMl,
  });
});

routes.post("/:id/cancel", async (c) => {
  const user = c.get("authenticatedUser");
  if (!canWriteToFleet(user)) {
    return c.json({ error: "Esta conta não permite alterações na frota." }, 403);
  }

  const tripId = Number(c.req.param("id"));
  if (!Number.isSafeInteger(tripId) || tripId <= 0 || tripId > 2_147_483_647) {
    return c.json({ error: "Identificador de viagem inválido." }, 400);
  }

  if (isDbAvailable()) {
    try {
      const result = await cancelCompanyTrip(user.companyId, tripId);
      recordDbSuccess();
      if (result.kind === "trip-not-found") {
        return c.json({ error: "Viagem não encontrada." }, 404);
      }
      if (result.kind === "not-in-progress") {
        return c.json({ error: "Apenas viagens em trânsito podem ser canceladas." }, 409);
      }
      return c.json({ ok: true });
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fbResult = fallbackCancelTrip(user.companyId, tripId);
  if (fbResult.kind === "trip-not-found") {
    return c.json({ error: "Viagem não encontrada." }, 404);
  }
  if (fbResult.kind === "not-in-progress") {
    return c.json({ error: "Apenas viagens em trânsito podem ser canceladas." }, 409);
  }
  return c.json({ ok: true });
});

export default routes;
