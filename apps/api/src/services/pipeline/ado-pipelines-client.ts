import type { GitAuthMethod } from "@tfai/shared";

export interface AdoPipelineRunInfo {
  runId: string;
  pipelineId: string;
  name: string;
  state: string;
  result: string | null;
  url: string;
}

export interface AdoTimelineRecord {
  id: string;
  name: string;
  type: string;
  state: string;
  result: string | null;
  logId?: number;
}

export class AdoPipelinesClient {
  private readonly baseUrl: string;
  private readonly organization: string;
  private readonly project: string;
  private readonly authHeader: string;

  constructor(options: {
    baseUrl?: string;
    organization: string;
    project: string;
    token: string;
    authMethod: GitAuthMethod;
  }) {
    this.baseUrl = (options.baseUrl || "https://dev.azure.com").replace(/\/+$/, "");
    this.organization = options.organization;
    this.project = options.project;
    this.authHeader =
      options.authMethod === "ado_oauth" || options.authMethod === "oauth"
        ? `Bearer ${options.token}`
        : `Basic ${Buffer.from(`:${options.token}`, "utf8").toString("base64")}`;
  }

  private async request<T>(pathSuffix: string, init?: RequestInit): Promise<T> {
    const org = encodeURIComponent(this.organization);
    const proj = encodeURIComponent(this.project);
    const url = `${this.baseUrl}/${org}/${proj}/_apis${pathSuffix}`;
    const res = await fetch(url, {
      ...init,
      headers: {
        Authorization: this.authHeader,
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(init?.headers ?? {})
      }
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => res.statusText);
      throw new Error(`Azure DevOps Pipelines API ${res.status}: ${txt.slice(0, 300)}`);
    }
    return (await res.json()) as T;
  }

  async listVariableGroups(): Promise<Array<{ id: number; name: string }>> {
    const res = await this.request<{ value: Array<{ id: number; name: string }> }>(
      "/distributedtask/variablegroups?api-version=7.1-preview.2"
    );
    return res.value ?? [];
  }

  async listPipelines(): Promise<Array<{ id: number; name: string; folder: string }>> {
    const res = await this.request<{ value: Array<{ id: number; name: string; folder: string }> }>(
      "/pipelines?api-version=7.1"
    );
    return res.value ?? [];
  }

  async ensurePipeline(params: {
    pipelineName: string;
    repoId: string;
    repoName: string;
    yamlPath: string;
  }): Promise<{ id: number; name: string }> {
    const existing = await this.listPipelines();
    const match = existing.find((p) => p.name === params.pipelineName);
    if (match) return match;

    const created = await this.request<{ id: number; name: string }>("/pipelines?api-version=7.1", {
      method: "POST",
      body: JSON.stringify({
        name: params.pipelineName,
        folder: "\\Enterprise-Landing-Zones",
        configuration: {
          type: "yaml",
          path: params.yamlPath,
          repository: {
            id: params.repoId,
            name: params.repoName,
            type: "azureReposGit"
          }
        }
      })
    });
    return created;
  }

  async triggerRun(params: {
    pipelineId: number;
    branch: string;
    env: string;
  }): Promise<AdoPipelineRunInfo> {
    const res = await this.request<{
      id: number;
      name: string;
      state: string;
      result?: string;
      _links?: { web?: { href?: string } };
      url?: string;
    }>(`/pipelines/${params.pipelineId}/runs?api-version=7.1`, {
      method: "POST",
      body: JSON.stringify({
        resources: {
          repositories: {
            self: {
              refName: `refs/heads/${params.branch}`
            }
          }
        },
        templateParameters: {
          env: params.env
        }
      })
    });

    return {
      runId: String(res.id),
      pipelineId: String(params.pipelineId),
      name: res.name,
      state: res.state,
      result: res.result ?? null,
      url: res._links?.web?.href ?? res.url ?? ""
    };
  }

  async getRunStatus(pipelineId: string, runId: string): Promise<AdoPipelineRunInfo> {
    const res = await this.request<{
      id: number;
      name: string;
      state: string;
      result?: string;
      _links?: { web?: { href?: string } };
      url?: string;
    }>(`/pipelines/${encodeURIComponent(pipelineId)}/runs/${encodeURIComponent(runId)}?api-version=7.1`);

    return {
      runId: String(res.id),
      pipelineId,
      name: res.name,
      state: res.state,
      result: res.result ?? null,
      url: res._links?.web?.href ?? res.url ?? ""
    };
  }

  async getBuildTimeline(runId: string): Promise<AdoTimelineRecord[]> {
    const res = await this.request<{
      records?: Array<{
        id: string;
        name: string;
        type: string;
        state: string;
        result?: string;
        log?: { id: number };
      }>;
    }>(`/build/builds/${encodeURIComponent(runId)}/timeline?api-version=7.1`);

    return (res.records ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      state: r.state,
      result: r.result ?? null,
      logId: r.log?.id
    }));
  }

  async getBuildLog(runId: string, logId: number): Promise<string> {
    const org = encodeURIComponent(this.organization);
    const proj = encodeURIComponent(this.project);
    const url = `${this.baseUrl}/${org}/${proj}/_apis/build/builds/${encodeURIComponent(
      runId
    )}/logs/${logId}?api-version=7.1`;
    const res = await fetch(url, {
      headers: { Authorization: this.authHeader }
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch ADO log ${logId}: ${res.status}`);
    }
    return await res.text();
  }
}
