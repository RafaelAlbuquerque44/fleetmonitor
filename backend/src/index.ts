import app from "./app";

const port = Number(process.env.PORT ?? 3000);

export default {
  port,
  idleTimeout: 30,
  fetch: app.fetch,
};
