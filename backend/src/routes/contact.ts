import { Hono } from "hono";
import { db, isDbAvailable, recordDbFailure, recordDbSuccess } from "../db";
import { isDatabaseUnavailableError } from "../db/errors";
import { fallbackSaveContactRequest } from "../db/fallback-store";
import { contactRequests } from "../db/schema";
import { parseContactRequest } from "./contact.validation";
import { rateLimiter } from "../middleware/rate-limiter";

const contactRoutes = new Hono();

contactRoutes.post("/", rateLimiter({ windowMs: 300_000, max: 5, message: "Muitas mensagens enviadas. Aguarde 5 minutos antes de enviar novamente." }), async (c) => {
  let body: unknown;

  try {
    body = await c.req.json();
  } catch (error) {
    if (error instanceof SyntaxError) {
      return c.json({ error: "O corpo da requisição deve ser um JSON válido." }, 400);
    }
    throw error;
  }

  const parsed = parseContactRequest(body);
  if ("error" in parsed) {
    return c.json({ error: parsed.error }, 400);
  }

  if (isDbAvailable()) {
    try {
      const [request] = await db
        .insert(contactRequests)
        .values(parsed.value)
        .returning({ id: contactRequests.id });

      if (!request) {
        throw new Error("Contact request insert returned no row");
      }
      recordDbSuccess();
      return c.json({ ok: true }, 201);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  fallbackSaveContactRequest(parsed.value);
  return c.json({ ok: true }, 201);
});

export default contactRoutes;
