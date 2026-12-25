import { type AppError, appError, type MeView, ORGANIZATION_HEADER, type Result } from "@runelay/shared";
import { ME_QUERY_KEY, queryClient } from "@/lib/query-client";

export class ApiError extends Error {
  readonly code: AppError["code"];
  readonly status: number;

  constructor(error: AppError) {
    super(error.message);
    this.code = error.code;
    this.status = error.status;
  }
}

const headersFor = (method: string, body: unknown) => {
  const organizationId = method === "GET" ? undefined : queryClient.getQueryData<MeView>(ME_QUERY_KEY)?.organization.id;
  return {
    ...(body === undefined ? {} : { "content-type": "application/json" }),
    ...(organizationId ? { [ORGANIZATION_HEADER]: organizationId } : {}),
  };
};

const request = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
  const response = await fetch(`/v1${path}`, {
    method,
    credentials: "include",
    headers: headersFor(method, body),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => null)) as Result<T> | null;
  if (!payload) throw new ApiError(appError("INTERNAL"));
  if (payload.error) {
    if (payload.error.code === "ORGANIZATION_CHANGED") void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
    throw new ApiError(payload.error);
  }
  return payload.data;
};

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  patch: <T>(path: string, body: unknown) => request<T>("PATCH", path, body),
  delete: <T>(path: string) => request<T>("DELETE", path),
};
