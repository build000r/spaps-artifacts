import type {
  AgentTokenCreatedResponse,
  AgentTokenSummary,
  ArtifactDetailResponse,
  ArtifactGrant,
  ArtifactListResponse,
  ArtifactVisibility,
  CheckoutSessionResult,
  CompileDiagnostic,
  CompileResponse,
  MeResponse,
} from '../../shared/types.js';

export class ApiHttpError extends Error {
  readonly status: number;
  readonly payload: Record<string, unknown>;

  constructor(status: number, message: string, payload: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
    this.payload = payload;
  }
}

async function apiFetch<T>(
  url: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    token?: string | null;
    body?: unknown;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: 'no-store',
  });

  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { error: text };
    }
  }

  if (!res.ok) {
    const message =
      typeof json.error === 'string' ? json.error : `Request failed with status ${res.status}`;
    throw new ApiHttpError(res.status, message, json);
  }

  return json as unknown as T;
}

export function fetchMe(token: string): Promise<MeResponse> {
  return apiFetch<MeResponse>('/api/me', { token });
}

export function startCreatorCheckout(token: string): Promise<CheckoutSessionResult> {
  return apiFetch<CheckoutSessionResult>('/api/billing/checkout', {
    method: 'POST',
    token,
  });
}

export function fetchArtifacts(token: string): Promise<ArtifactListResponse> {
  return apiFetch<ArtifactListResponse>('/api/artifacts', { token });
}

export function fetchArtifactBySlug(
  slug: string,
  token?: string | null,
): Promise<ArtifactDetailResponse> {
  return apiFetch<ArtifactDetailResponse>(`/api/artifacts/${encodeURIComponent(slug)}`, {
    token,
  });
}

export function compilePreview(token: string, sourceTsx: string): Promise<CompileResponse> {
  return apiFetch<CompileResponse>('/api/artifacts/compile', {
    method: 'POST',
    token,
    body: { sourceTsx },
  });
}

export function createArtifact(
  token: string,
  input: { title: string; sourceTsx: string; visibility: ArtifactVisibility },
): Promise<ArtifactDetailResponse> {
  return apiFetch<ArtifactDetailResponse>('/api/artifacts', {
    method: 'POST',
    token,
    body: input,
  });
}

export function updateArtifact(
  token: string,
  id: string,
  input: { title?: string; sourceTsx?: string; visibility?: ArtifactVisibility },
): Promise<ArtifactDetailResponse> {
  return apiFetch<ArtifactDetailResponse>(`/api/artifacts/${encodeURIComponent(id)}`, {
    method: 'PUT',
    token,
    body: input,
  });
}

export function deleteArtifact(token: string, id: string): Promise<{ deleted: true; id: string }> {
  return apiFetch<{ deleted: true; id: string }>(`/api/artifacts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    token,
  });
}

export function addArtifactGrant(
  token: string,
  artifactId: string,
  email: string,
): Promise<{ grant: ArtifactGrant; grants: ArtifactGrant[] }> {
  return apiFetch<{ grant: ArtifactGrant; grants: ArtifactGrant[] }>(
    `/api/artifacts/${encodeURIComponent(artifactId)}/grants`,
    {
      method: 'POST',
      token,
      body: { email },
    },
  );
}

export function revokeArtifactGrant(
  token: string,
  artifactId: string,
  grantId: string,
): Promise<{ revoked: true; grantId: string; grants: ArtifactGrant[] }> {
  return apiFetch<{ revoked: true; grantId: string; grants: ArtifactGrant[] }>(
    `/api/artifacts/${encodeURIComponent(artifactId)}/grants/${encodeURIComponent(grantId)}`,
    {
      method: 'DELETE',
      token,
    },
  );
}

export function extractDiagnostics(err: unknown): CompileDiagnostic[] {
  if (err instanceof ApiHttpError && Array.isArray(err.payload.diagnostics)) {
    return err.payload.diagnostics as CompileDiagnostic[];
  }
  return [];
}

export function approveAgentDevice(
  token: string,
  userCode: string,
  label?: string,
): Promise<{ approved: true; label: string; tokenSummary: AgentTokenSummary }> {
  return apiFetch<{ approved: true; label: string; tokenSummary: AgentTokenSummary }>(
    '/api/agent/device/approve',
    {
      method: 'POST',
      token,
      body: { userCode, ...(label ? { label } : {}) },
    },
  );
}

export function fetchAgentTokens(token: string): Promise<{ tokens: AgentTokenSummary[] }> {
  return apiFetch<{ tokens: AgentTokenSummary[] }>('/api/agent/tokens', { token });
}

export function createAgentToken(
  token: string,
  label: string,
): Promise<AgentTokenCreatedResponse> {
  return apiFetch<AgentTokenCreatedResponse>('/api/agent/tokens', {
    method: 'POST',
    token,
    body: { label },
  });
}

export function revokeAgentToken(
  token: string,
  id: string,
): Promise<{ revoked: true; id: string }> {
  return apiFetch<{ revoked: true; id: string }>(
    `/api/agent/tokens/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      token,
    },
  );
}
