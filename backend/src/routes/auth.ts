import { createHash, randomBytes } from "node:crypto";
import { eq, or } from "drizzle-orm";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { db, isDbAvailable, recordDbFailure, recordDbSuccess } from "../db";
import { isDatabaseUnavailableError } from "../db/errors";
import { fallbackAuthenticate, fallbackLogout } from "../db/fallback-store";
import { authSessions, authUsers } from "../db/schema";
import {
  findSessionUser,
  sessionCookieName,
  sessionDurationMs,
} from "../middleware/auth";
import type { AppEnvironment } from "../middleware/auth";
import { rateLimiter } from "../middleware/rate-limiter";

const authRoutes = new Hono<AppEnvironment>();

authRoutes.post("/login", rateLimiter({ windowMs: 60_000, max: 30, message: "Muitas tentativas de login. Aguarde um minuto." }), async (c) => {
  let body: unknown;

  try {
    body = await c.req.json();
  } catch (error) {
    if (error instanceof SyntaxError) {
      return c.json({ error: "O corpo da requisição deve ser um JSON válido." }, 400);
    }
    throw error;
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return c.json({ error: "Informe e-mail e senha." }, 400);
  }

  const payload = body as Record<string, unknown>;
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const password = typeof payload.password === "string" ? payload.password : "";

  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  const isValidIdentifier = isEmail || email === "admin";

  if (
    !isValidIdentifier ||
    password.length === 0 ||
    password.length > 1024
  ) {
    return c.json({ error: "Informe um e-mail válido e uma senha." }, 400);
  }

  // Tenta autenticar no banco PostgreSQL apenas se disponível
  if (isDbAvailable()) {
    try {
      const [user] = await db
        .select()
        .from(authUsers)
        .where(
          email === "admin"
            ? or(eq(authUsers.email, "admin"), eq(authUsers.email, "admin@admin.com"))
            : eq(authUsers.email, email),
        )
        .limit(1);

      recordDbSuccess();
      if (!user || !(await Bun.password.verify(password, user.passwordHash))) {
        return c.json({ error: "E-mail ou senha incorretos." }, 401);
      }

      const token = randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + sessionDurationMs);
      await db.insert(authSessions).values({
        userId: user.id,
        tokenHash: createHash("sha256").update(token).digest("hex"),
        expiresAt,
      });

      setCookie(c, sessionCookieName, token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "Lax",
        path: "/",
        expires: expiresAt,
      });

      return c.json({
        user: {
          id: user.id,
          email: user.email,
          companyName: user.companyName,
          readOnly: user.readOnly,
        },
      });
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
      // Banco PostgreSQL indisponível ou offline: prossegue para o fallback seguro
    }
  }

  // Fallback seguro caso o PostgreSQL não esteja rodando
  const fallbackAuth = fallbackAuthenticate(email, password);
  if (fallbackAuth) {
    setCookie(c, sessionCookieName, fallbackAuth.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "Lax",
      path: "/",
      expires: fallbackAuth.expiresAt,
    });

    return c.json({
      user: {
        id: fallbackAuth.user.id,
        email: fallbackAuth.user.email,
        companyName: fallbackAuth.user.companyName,
        readOnly: fallbackAuth.user.readOnly,
      },
    });
  }

  return c.json({ error: "E-mail ou senha incorretos." }, 401);
});

authRoutes.get("/me", async (c) => {
  const user = await findSessionUser(getCookie(c, sessionCookieName));
  if (!user) {
    return c.json({ error: "Autenticação necessária." }, 401);
  }
  return c.json({ user });
});

authRoutes.post("/logout", async (c) => {
  const token = getCookie(c, sessionCookieName);
  if (token) {
    fallbackLogout(token);
    if (!token.startsWith("fb_") && isDbAvailable()) {
      try {
        await db
          .delete(authSessions)
          .where(eq(authSessions.tokenHash, createHash("sha256").update(token).digest("hex")));
        recordDbSuccess();
      } catch (error) {
        if (!isDatabaseUnavailableError(error)) throw error;
        recordDbFailure();
      }
    }
  }
  deleteCookie(c, sessionCookieName, { path: "/" });
  return c.json({ ok: true });
});

export default authRoutes;
