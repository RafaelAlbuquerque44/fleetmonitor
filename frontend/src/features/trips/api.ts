import { readApiError, redirectOnUnauthorized } from "../../lib/api";

export type TripRecord = {
  id: number | string;
  vehicleId: number;
  vehiclePlate: string;
  vehicleModel: string;
  driverId: number;
  driverName: string;
  departureAt: string;
  departureKm: number;
  destination: string;
  reason: string;
  checklistStatus: "ok" | "with_issues";
  departureNotes?: string | null;
  returnAt: string | null;
  returnKm: number | null;
  distanceKm: number | null;
  fuelConsumedMl?: number | null;
  fuelDeducted?: boolean;
  returnNotes?: string | null;
  issuesIdentified?: string | null;
  status: "in_progress" | "completed" | "cancelled";
};

export async function listTrips(): Promise<TripRecord[]> {
  const response = await fetch("/api/trips");
  if (!response.ok) {
    redirectOnUnauthorized(response);
    throw new Error(await readApiError(response, "Não foi possível carregar as viagens."));
  }
  return response.json();
}

export async function createTripDeparture(draft: {
  vehicleId: number;
  driverId: number;
  departureAt: string;
  departureKm: number;
  destination: string;
  reason: string;
  checklistStatus: "ok" | "with_issues";
  departureNotes?: string;
}): Promise<{ ok: boolean; id: number }> {
  const response = await fetch("/api/trips/departure", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(draft),
  });

  if (!response.ok) {
    redirectOnUnauthorized(response);
    throw new Error(await readApiError(response, "Não foi possível registrar a saída."));
  }
  return response.json();
}

export async function completeTripReturn(
  tripId: number | string,
  draft: {
    returnAt: string;
    returnKm: number;
    returnNotes?: string;
    issuesIdentified?: string;
  },
): Promise<{
  ok: boolean;
  distanceKm?: number;
  fuelConsumedMl?: number;
  remainingFuelBalanceMl?: number;
}> {
  const response = await fetch(`/api/trips/${tripId}/return`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(draft),
  });

  if (!response.ok) {
    redirectOnUnauthorized(response);
    throw new Error(await readApiError(response, "Não foi possível registrar o retorno."));
  }
  return response.json();
}

export async function cancelTrip(tripId: number | string): Promise<{ ok: boolean }> {
  const response = await fetch(`/api/trips/${tripId}/cancel`, {
    method: "POST",
  });
  if (!response.ok) {
    redirectOnUnauthorized(response);
    throw new Error(await readApiError(response, "Não foi possível cancelar a saída."));
  }
  return response.json();
}
