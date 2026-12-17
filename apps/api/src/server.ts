import { loadConfig } from "./config/env.js";
import { buildApp } from "./app.js";

async function start() {
  const config = loadConfig();
  if (config.usingEphemeralDevSecrets) {
    console.warn(
      "[tfai-api] Using ephemeral development encryption/session keys. Configure TFAI_TOKEN_ENCRYPTION_KEY and TFAI_SESSION_SECRET in .env."
    );
  }
  const { app } = await buildApp(config);
  await app.listen({ port: config.PORT, host: config.HOST });
}

start().catch((err) => {
  console.error("[tfai-api] Fatal startup error:", err);
  process.exit(1);
});
