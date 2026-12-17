import type { FastifyInstance } from "fastify";
import type { AppConfig } from "../config/env.js";
import { inspectToolchain } from "../services/system/toolchain.js";

export function registerSystemRoutes(app: FastifyInstance, config: AppConfig): void {
  app.get("/api/system/health", async () => {
    const toolchain = await inspectToolchain({
      terraformBin: config.TERRAFORM_BIN,
      hclEngineBin: config.HCL_ENGINE_BIN
    });
    return {
      status: "ok",
      dialect: config.DB_DIALECT,
      usingEphemeralDevSecrets: config.usingEphemeralDevSecrets,
      ...toolchain
    };
  });
}
