import { Hono } from "hono";
import { isDbAvailable, recordDbFailure, recordDbSuccess } from "../db";
import { isDatabaseUnavailableError } from "../db/errors";
import { exportCompanyData, isExportType } from "../db/exports";
import { fallbackExportData } from "../db/fallback-store";
import { requireAuthentication, type AppEnvironment } from "../middleware/auth";

const routes = new Hono<AppEnvironment>();
routes.use("*", requireAuthentication);
routes.get("/:type", async (c) => {
  const type = c.req.param("type");
  if (!isExportType(type)) return c.json({ error: "Tipo de dados inválido." }, 400);
  c.header("Cache-Control", "no-store");
  const companyId = c.get("authenticatedUser").companyId;

  if (isDbAvailable()) {
    try {
      const data = await exportCompanyData(companyId, type);
      recordDbSuccess();
      return c.json(data);
    } catch (error) {
      if (!isDatabaseUnavailableError(error)) throw error;
      recordDbFailure();
    }
  }
  return c.json(fallbackExportData(companyId, type));
});

export default routes;
