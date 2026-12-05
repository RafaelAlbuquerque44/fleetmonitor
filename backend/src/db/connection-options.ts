export function databaseConnectionOptions(
  env: NodeJS.ProcessEnv = process.env,
) {
  const prepare = env.DATABASE_PREPARE;
  if (prepare !== undefined && prepare !== "true" && prepare !== "false") {
    throw new Error("DATABASE_PREPARE must be true or false");
  }

  const ca = env.DATABASE_SSL_CA;
  if (ca !== undefined && ca.trim().length === 0) {
    throw new Error("DATABASE_SSL_CA must contain a PEM certificate");
  }

  return {
    ...(prepare === undefined ? {} : { prepare: prepare === "true" }),
    ...(ca === undefined ? {} : { ssl: { ca, rejectUnauthorized: true } }),
  };
}
