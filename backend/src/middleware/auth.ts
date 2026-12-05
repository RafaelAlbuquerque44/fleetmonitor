import { createHash } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import { db, isDbAvailable, recordDbFailure, recordDbSuccess } from "../db";
import { fallbackFindSessionUser } from "../db/fallback-store";
import { authSessions, authUsers } from "../db/schema";

export type AuthenticatedUser = {
  id: number;
  email: string;
  companyId: number;
  companyName: string;
  readOnly: boolean;
};

export function canWriteToFleet(user: Pick<AuthenticatedUser, "readOnly">): boolean {
  return !user.readOnly;
}

export type AppEnvironment = {
  Variables: {
    authenticatedUser: AuthenticatedUser;
    requestId: string;
  };
};

export const sessionCookieName = "fleetmonitor_session";
export const sessionDurationMs = 7 * 24 * 60 * 60 * 1000;

export async function findSessionUser(token: string | undefined): Promise<AuthenticatedUser | null> {
  if (!token) {
    return null;
  }

  const fallbackUser = fallbackFindSessionUser(token);
  if (fallbackUser) {
    return fallbackUser;
  }

  // Tokens com prefixo fb_ são exclusivos do modo fallback e não existem no Postgres
  if (token.startsWith("fb_") || !isDbAvailable()) {
    return null;
  }

  try {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const [result] = await db
      .select({
        id: authUsers.id,
        email: authUsers.email,
        companyId: authUsers.companyId,
        companyName: authUsers.companyName,
        readOnly: authUsers.readOnly,
      })
      .from(authSessions)
      .innerJoin(authUsers, eq(authSessions.userId, authUsers.id))
      .where(
        and(
          eq(authSessions.tokenHash, tokenHash),
          gt(authSessions.expiresAt, new Date()),
        ),
      )
      .limit(1);

    if (result) {
      recordDbSuccess();
    }
    return result ?? null;
  } catch {
    recordDbFailure();
    return null;
  }
}

export const requireAuthentication: MiddlewareHandler<AppEnvironment> = async (
  c,
  next,
) => {
  const user = await findSessionUser(getCookie(c, sessionCookieName));
  if (!user) {
    return c.json({ error: "Autenticação necessária." }, 401);
  }
  c.set("authenticatedUser", user);
  await next();
};
