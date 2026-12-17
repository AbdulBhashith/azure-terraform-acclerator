import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import type { AppDb } from "./database.js";
import { environments, users } from "./schema.js";

export async function seedBaselineData(db: AppDb): Promise<void> {
  const now = new Date().toISOString();

  const defaultEnvs = [
    {
      id: "env-dev",
      code: "dev",
      displayName: "Development (DEV)",
      requiresApproval: false,
      isLockedApproval: false,
      protectedBranchOnly: false,
      sortOrder: 10,
      createdAt: now
    },
    {
      id: "env-uat",
      code: "uat",
      displayName: "User Acceptance Testing (UAT)",
      requiresApproval: true,
      isLockedApproval: false,
      protectedBranchOnly: true,
      sortOrder: 20,
      createdAt: now
    },
    {
      id: "env-prd",
      code: "prd",
      displayName: "Production (PRD)",
      requiresApproval: true,
      isLockedApproval: true,
      protectedBranchOnly: true,
      sortOrder: 30,
      createdAt: now
    }
  ];

  for (const env of defaultEnvs) {
    const existing = await db
      .select({ id: environments.id })
      .from(environments)
      .where(eq(environments.code, env.code))
      .get();
    if (!existing) {
      await db.insert(environments).values(env);
    }
  }

  const defaultAdminEmail = "platform-admin@enterprise.local";
  const existingAdmin = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, defaultAdminEmail))
    .get();
  if (!existingAdmin) {
    await db.insert(users).values({
      id: crypto.randomUUID(),
      email: defaultAdminEmail,
      displayName: "Enterprise Platform Admin",
      role: "admin",
      createdAt: now
    });
  }
}
