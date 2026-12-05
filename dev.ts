import { spawn } from "bun";

console.clear();
console.log("========================================================================");
console.log("                 FLEETMONITOR — INICIALIZADOR COMPLETO                  ");
console.log("========================================================================");
console.log("  Painel Web (Frontend):  http://localhost:5173");
console.log("  API Backend (Hono):     http://localhost:3000");
console.log("  Health Check API:       http://localhost:3000/health");
console.log("------------------------------------------------------------------------");
console.log("  CREDENCIAS DE ACESSO DEMO / ADMINISTRADOR:");
console.log("    Usuario: admin  (ou admin@admin.com)");
console.log("    Senha:   admin");
console.log("========================================================================");
console.log("\n[i] Iniciando Backend (Hono) e Frontend (Vite)...");
console.log("[i] Pressione Ctrl+C a qualquer momento para encerrar ambos.\n");

// Inicia a API Hono (Back-End)
const api = spawn(["bun", "run", "dev"], {
  cwd: "./backend",
  stdout: "inherit",
  stderr: "inherit",
  env: {
    ...process.env,
    PORT: process.env.PORT || "3000",
  },
});

// Inicia o Frontend Vite (Front-End)
const web = spawn(["bun", "run", "dev"], {
  cwd: "./frontend",
  stdout: "inherit",
  stderr: "inherit",
  env: {
    ...process.env,
  },
});

// Abre o navegador automaticamente apos 2 segundos
setTimeout(() => {
  try {
    spawn(["cmd", "/c", "start", "", "http://localhost:5173"], {
      stdout: "ignore",
      stderr: "ignore",
    });
  } catch {
    // Silencia se nao for possivel abrir navegador automaticamente
  }
}, 2200);

const shutdown = () => {
  console.log("\n[!] Encerrando FleetMonitor...");
  try {
    api.kill();
  } catch {}
  try {
    web.kill();
  } catch {}
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await Promise.race([api.exited, web.exited]);
