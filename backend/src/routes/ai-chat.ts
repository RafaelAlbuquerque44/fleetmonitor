import { Hono } from "hono";
import { isDbAvailable, recordDbFailure, recordDbSuccess } from "../db";
import { isDatabaseUnavailableError } from "../db/errors";
import {
  createUserChatSession,
  deleteUserChatSession,
  getUserChatContext,
  getUserChatSession,
  listUserChatSessions,
  saveUserChatExchange,
} from "../db/ai-chat";
import {
  fallbackCreateChatSession,
  fallbackDeleteChatSession,
  fallbackGetChatSession,
  fallbackListChatSessions,
  fallbackSaveChatExchange,
} from "../db/fallback-store";
import { requireAuthentication } from "../middleware/auth";
import type { AppEnvironment } from "../middleware/auth";
import { rateLimiter } from "../middleware/rate-limiter";
import { parseChatMessage, parseChatSessionTitle } from "./ai-chat.validation";
import {
  buildLiveFleetSnapshot,
  formatSnapshotForSystemPrompt,
  generateLiveFleetAnswer,
} from "./ai-fleet-context";

const routes = new Hono<AppEnvironment>();
const assistantInstruction =
  "Você é o FleetAI, assistente executivo conectado em tempo real ao ERP FleetMonitor. " +
  "Responda em português do Brasil de forma objetiva, usando negrito (**texto**) e tópicos claros com base exclusivamente nos dados reais da frota fornecidos no contexto.";

function parseSessionId(value: string) {
  const sessionId = Number(value);
  return Number.isSafeInteger(sessionId) && sessionId > 0 && sessionId <= 2_147_483_647 ? sessionId : null;
}

async function readJsonBody(request: Request) {
  try {
    return { body: (await request.json()) as unknown };
  } catch (error) {
    if (error instanceof SyntaxError) {
      return { error: "O corpo da requisição deve ser um JSON válido." };
    }
    throw error;
  }
}

routes.use("*", requireAuthentication);

routes.get("/sessions", async (c) => {
  const user = c.get("authenticatedUser");
  if (isDbAvailable()) {
    try {
      const sessions = await listUserChatSessions(user.companyId, user.id);
      recordDbSuccess();
      return c.json(sessions);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }
  return c.json(fallbackListChatSessions(user.companyId, user.id));
});

routes.post("/sessions", async (c) => {
  const parsedBody = await readJsonBody(c.req.raw);
  if ("error" in parsedBody) return c.json({ error: parsedBody.error }, 400);
  const parsed = parseChatSessionTitle(parsedBody.body);
  if ("error" in parsed) return c.json({ error: parsed.error }, 400);

  const user = c.get("authenticatedUser");
  if (isDbAvailable()) {
    try {
      const session = await createUserChatSession(
        user.companyId,
        user.id,
        parsed.value,
      );
      recordDbSuccess();
      return c.json(session, 201);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fbSession = fallbackCreateChatSession(user.companyId, user.id, parsed.value);
  return c.json(fbSession, 201);
});

routes.get("/sessions/:id", async (c) => {
  const sessionId = parseSessionId(c.req.param("id"));
  if (sessionId === null) return c.json({ error: "Conversa inválida." }, 400);

  const user = c.get("authenticatedUser");
  if (isDbAvailable()) {
    try {
      const session = await getUserChatSession(user.companyId, user.id, sessionId);
      recordDbSuccess();
      if (!session) return c.json({ error: "Conversa não encontrada." }, 404);
      return c.json(session);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fbSession = fallbackGetChatSession(user.companyId, user.id, sessionId);
  if (!fbSession) return c.json({ error: "Conversa não encontrada." }, 404);
  return c.json(fbSession);
});

routes.delete("/sessions/:id", async (c) => {
  const sessionId = parseSessionId(c.req.param("id"));
  if (sessionId === null) return c.json({ error: "Conversa inválida." }, 400);

  const user = c.get("authenticatedUser");
  if (isDbAvailable()) {
    try {
      const deleted = await deleteUserChatSession(user.companyId, user.id, sessionId);
      recordDbSuccess();
      if (!deleted) return c.json({ error: "Conversa não encontrada." }, 404);
      return c.json({ ok: true });
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }

  const fbDeleted = fallbackDeleteChatSession(user.companyId, user.id, sessionId);
  if (!fbDeleted) return c.json({ error: "Conversa não encontrada." }, 404);
  return c.json({ ok: true });
});

routes.post(
  "/sessions/:id/messages",
  rateLimiter({ windowMs: 60_000, max: 30, message: "Muitas mensagens enviadas. Aguarde um instante." }),
  async (c) => {
    const sessionId = parseSessionId(c.req.param("id"));
    if (sessionId === null) return c.json({ error: "Conversa inválida." }, 400);

    const parsedBody = await readJsonBody(c.req.raw);
    if ("error" in parsedBody) return c.json({ error: parsedBody.error }, 400);
    const parsedMessage = parseChatMessage(parsedBody.body);
    if ("error" in parsedMessage) return c.json({ error: parsedMessage.error }, 400);

    const user = c.get("authenticatedUser");
    let history: { role: "user" | "assistant"; content: string }[] | null = null;
    let usedDb = false;

    if (isDbAvailable()) {
      try {
        history = await getUserChatContext(user.companyId, user.id, sessionId);
        recordDbSuccess();
        usedDb = true;
        if (history === null) {
          return c.json({ error: "Conversa não encontrada." }, 404);
        }
      } catch (error) {
        if (!isDatabaseUnavailableError(error)) throw error;
        recordDbFailure();
      }
    }

    if (!usedDb) {
      const fbSession = fallbackGetChatSession(user.companyId, user.id, sessionId);
      if (!fbSession) return c.json({ error: "Conversa não encontrada." }, 404);
      history = fbSession.messages.slice(-24).map(({ role, content }) => ({ role, content }));
    }

    const snapshot = await buildLiveFleetSnapshot(user.companyId);
    const liveContext = formatSnapshotForSystemPrompt(snapshot);

    const baseUrl = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434";
    const model = process.env.OLLAMA_MODEL ?? "qwen2.5:3b";
    let answer: string | null = null;

    try {
      const response = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          options: { num_predict: 512, temperature: 0.3 },
          messages: [
            { role: "system", content: `${assistantInstruction}\n\n${liveContext}` },
            ...(history ?? []),
            { role: "user", content: parsedMessage.value },
          ],
        }),
        signal: AbortSignal.timeout(8_000),
      });

      if (response.ok) {
        const payload: any = await response.json().catch(() => null);
        if (payload?.message?.content) {
          answer = payload.message.content.trim();
        }
      }
    } catch {
      // Ollama offline ou indisponível
    }

    if (!answer) {
      answer = generateLiveFleetAnswer(parsedMessage.value, snapshot);
    }

    let savedToDb = false;
    if (usedDb && isDbAvailable()) {
      try {
        savedToDb = Boolean(
          await saveUserChatExchange(
            user.companyId,
            user.id,
            sessionId,
            parsedMessage.value,
            answer,
          ),
        );
        recordDbSuccess();
      } catch (error) {
        if (!isDatabaseUnavailableError(error)) throw error;
        recordDbFailure();
      }
    }

    if (!savedToDb && !usedDb) {
      fallbackSaveChatExchange(
        user.companyId,
        user.id,
        sessionId,
        parsedMessage.value,
        answer,
      );
    }

    return c.json({ message: answer });
  },
);

export default routes;
