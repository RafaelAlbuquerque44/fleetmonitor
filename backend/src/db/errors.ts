export function getDatabaseErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  if ("code" in error && typeof error.code === "string") {
    return error.code;
  }
  if ("errors" in error && Array.isArray(error.errors)) {
    for (const inner of error.errors) {
      const code = getDatabaseErrorCode(inner);
      if (code) return code;
    }
  }
  return "cause" in error ? getDatabaseErrorCode(error.cause) : undefined;
}

const UNAVAILABLE_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE",
  "CONNECT_TIMEOUT",
  "CONNECTION_CLOSED",
  "CONNECTION_ENDED",
  "CONNECTION_DESTROYED",
  "57P01",
  "57P02",
  "57P03",
]);

export function isDatabaseUnavailableError(error: unknown): boolean {
  const code = getDatabaseErrorCode(error);
  if (code) {
    if (UNAVAILABLE_CODES.has(code) || code.startsWith("08")) {
      return true;
    }
  }
  if (error instanceof Error) {
    const msg = error.message.toUpperCase();
    if (
      msg.includes("ECONNREFUSED") ||
      msg.includes("CONNECT_TIMEOUT") ||
      msg.includes("CONNECTION_CLOSED") ||
      msg.includes("CONNECTION TERMINATED")
    ) {
      return true;
    }
  }
  return false;
}
