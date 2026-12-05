import { describe, expect, test } from "bun:test";
import {
  parseTripDepartureInput,
  parseTripReturnInput,
  parseTripListQuery,
} from "./trips.validation";

describe("parseTripDepartureInput", () => {
  const validDeparture = {
    vehicleId: 1,
    driverId: 2,
    departureAt: "2026-11-28T08:00",
    departureKm: 50000,
    destination: "Filial Campinas",
    reason: "Entrega de suprimentos",
    checklistStatus: "ok",
    departureNotes: "Veículo revisado",
  };

  test("accepts valid departure payload and trims fields", () => {
    const result = parseTripDepartureInput(validDeparture);
    expect(result).toEqual({
      value: {
        vehicleId: 1,
        driverId: 2,
        departureAt: "2026-11-28T08:00",
        departureKm: 50000,
        destination: "Filial Campinas",
        reason: "Entrega de suprimentos",
        checklistStatus: "ok",
        departureNotes: "Veículo revisado",
      },
    });
  });

  test.each([
    ["null payload", null],
    ["missing vehicleId", { ...validDeparture, vehicleId: 0 }],
    ["missing driverId", { ...validDeparture, driverId: -1 }],
    ["negative departureKm", { ...validDeparture, departureKm: -50 }],
    ["invalid departureAt date", { ...validDeparture, departureAt: "invalid-date" }],
    ["empty destination", { ...validDeparture, destination: "   " }],
    ["empty reason", { ...validDeparture, reason: "" }],
    ["invalid checklist status", { ...validDeparture, checklistStatus: "broken" }],
  ])("rejects %s", (_name, payload) => {
    const result = parseTripDepartureInput(payload);
    expect(result).toHaveProperty("error");
  });
});

describe("parseTripReturnInput", () => {
  const validReturn = {
    returnAt: "2026-11-28T18:00",
    returnKm: 50150,
    returnNotes: "Rota concluída sem desvios",
    issuesIdentified: "Nenhuma avaria",
  };

  test("accepts valid return payload with departure constraints", () => {
    const result = parseTripReturnInput(validReturn, 50000, "2026-11-28T08:00");
    expect(result).toEqual({
      value: {
        returnAt: "2026-11-28T18:00",
        returnKm: 50150,
        returnNotes: "Rota concluída sem desvios",
        issuesIdentified: "Nenhuma avaria",
      },
    });
  });

  test("rejects returnKm lower than departureKm", () => {
    const result = parseTripReturnInput(
      { ...validReturn, returnKm: 49999 },
      50000,
      "2026-11-28T08:00",
    );
    expect(result).toHaveProperty("error");
    if ("error" in result) {
      expect(result.error).toContain("não pode ser inferior");
    }
  });

  test("rejects returnAt prior to departureAt", () => {
    const result = parseTripReturnInput(
      { ...validReturn, returnAt: "2026-11-28T07:00" },
      50000,
      "2026-11-28T08:00",
    );
    expect(result).toHaveProperty("error");
    if ("error" in result) {
      expect(result.error).toContain("não pode ser anterior");
    }
  });
});

describe("parseTripListQuery", () => {
  test("applies pagination and filter parsing", () => {
    const query = new URLSearchParams("page=2&pageSize=10&status=in_progress&vehicleId=5&driverId=3");
    expect(parseTripListQuery(query)).toEqual({
      value: {
        page: 2,
        pageSize: 10,
        offset: 10,
        status: "in_progress",
        vehicleId: 5,
        driverId: 3,
      },
    });
  });
});
