import { Hono } from "hono";
import app from "./app";

const vercelApp = new Hono();
vercelApp.route("/api", app);

export default vercelApp;
