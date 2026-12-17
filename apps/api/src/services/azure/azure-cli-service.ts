import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface AzureAccountInfo {
  id: string;
  name: string;
  tenantId: string;
  state: string;
  userName?: string;
}

export async function inspectActiveAzureSession(): Promise<{
  authenticated: boolean;
  account: AzureAccountInfo | null;
  error?: string;
}> {
  const azBin = process.platform === "win32" ? "az.cmd" : "az";
  try {
    const res = await execFileAsync(azBin, ["account", "show", "-o", "json"], {
      timeout: 8000,
      windowsHide: true
    });
    const parsed = JSON.parse(res.stdout) as {
      id: string;
      name: string;
      tenantId: string;
      state: string;
      user?: { name?: string };
    };
    return {
      authenticated: true,
      account: {
        id: parsed.id,
        name: parsed.name,
        tenantId: parsed.tenantId,
        state: parsed.state,
        userName: parsed.user?.name
      }
    };
  } catch (err) {
    const e = err as { stderr?: string; message?: string };
    return {
      authenticated: false,
      account: null,
      error: (e.stderr || e.message || "Azure CLI is not authenticated").trim()
    };
  }
}

export async function listAzureSubscriptions(): Promise<AzureAccountInfo[]> {
  const azBin = process.platform === "win32" ? "az.cmd" : "az";
  const res = await execFileAsync(azBin, ["account", "list", "-o", "json"], {
    timeout: 8000,
    windowsHide: true
  });
  const list = JSON.parse(res.stdout) as Array<{
    id: string;
    name: string;
    tenantId: string;
    state: string;
  }>;
  return list.map((s) => ({
    id: s.id,
    name: s.name,
    tenantId: s.tenantId,
    state: s.state
  }));
}
