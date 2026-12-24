import type { z } from "zod";
import type { CatalogAuth } from "../catalog/catalog.types";
import type { Page } from "../pagination/pagination.types";
import type { Visibility } from "../visibility/visibility.types";
import type {
  addConnectionToolSchema,
  bulkSourceContextSchema,
  bulkSourceVisibilitySchema,
  CACHE_TTL_SECONDS,
  connectionSecretRefSchema,
  createSourceSchema,
  detectSourceAuthSchema,
  googleConfigSchema,
  googleServiceSchema,
  importedOAuthSchema,
  importSourceSchema,
  importSourcesSchema,
  listSourcesSchema,
  listSourceToolsSchema,
  mcpRemoteConfigSchema,
  oauthClientSchema,
  openApiConfigSchema,
  sourceAuthKindSchema,
  sourceConfigSchema,
  sourceStatusSchema,
  stdioConfigSchema,
  toolAccessSchema,
  updateSourceSchema,
} from "./source.schema";

export type CacheTtlSeconds = (typeof CACHE_TTL_SECONDS)[number];
export type SourceConfig = z.infer<typeof sourceConfigSchema>;
export type McpRemoteConfig = z.infer<typeof mcpRemoteConfigSchema>;
export type StdioConfig = z.infer<typeof stdioConfigSchema>;
export type OpenApiConfig = z.infer<typeof openApiConfigSchema>;
export type GoogleConfig = z.infer<typeof googleConfigSchema>;
export type GoogleService = z.infer<typeof googleServiceSchema>;
export type SourceKind = SourceConfig["kind"];
export type SourceStatus = z.infer<typeof sourceStatusSchema>;
export type CreateSourceInput = z.infer<typeof createSourceSchema>;
export type UpdateSourceInput = z.infer<typeof updateSourceSchema>;
export type ImportSourcesInput = z.infer<typeof importSourcesSchema>;
export type ImportSourceInput = z.infer<typeof importSourceSchema>;
export type OAuthClientInput = z.infer<typeof oauthClientSchema>;
export type ImportedOAuthInput = z.infer<typeof importedOAuthSchema>;
export type ListSourcesInput = z.infer<typeof listSourcesSchema>;
export type ListSourceToolsInput = z.infer<typeof listSourceToolsSchema>;
export type ToolAccess = z.infer<typeof toolAccessSchema>;
export type SourceAuthKind = z.infer<typeof sourceAuthKindSchema>;
export type DetectSourceAuthInput = z.infer<typeof detectSourceAuthSchema>;
export type BulkSourceVisibilityInput = z.infer<typeof bulkSourceVisibilitySchema>;
export type BulkSourceContextInput = z.infer<typeof bulkSourceContextSchema>;
export type AddConnectionToolInput = z.infer<typeof addConnectionToolSchema>;
export type ConnectionSecretRef = z.infer<typeof connectionSecretRefSchema>;

export type AgentConnectionView =
  | { status: "connected"; name: string; tools: string[] }
  | { status: "needs_auth"; name: string; authorizeUrl: string }
  | { status: "error"; name: string; error: string | null };

export interface CatalogMatchView {
  id: string;
  name: string;
  description: string;
  auth: CatalogAuth;
  url: string;
  installed: boolean;
  sourceName: string | null;
}

export interface SourceContextView {
  memories: string[];
  skills: string[];
}

export interface BulkUpdateView {
  updated: number;
}

export interface SourceView {
  name: string;
  config: SourceConfig;
  status: SourceStatus;
  error: string | null;
  toolCount: number;
  enabled: boolean;
  connectedAt: string | null;
  updatedAt: string;
  icon: string | null;
  auth: CatalogAuth | null;
  tokenUrl: string | null;
  oauthClientId: string | null;
  oauthClientScopes: string[];
  visibility: Visibility;
  ownerId: string | null;
  context: SourceContextView;
  cacheTtlSeconds: CacheTtlSeconds;
  google?: GoogleAccountView;
}

export interface GoogleAccountView {
  email: string | null;
  grantedServices: GoogleService[];
}

export interface OAuthStartView {
  authorizationUrl: string | null;
}

export interface SkippedSourceView {
  name: string;
  reason: string;
}

export interface ImportView {
  imported: string[];
  connected: string[];
  skipped: SkippedSourceView[];
}

export interface SourcesSummaryView {
  total: number;
  tools: number;
  attention: number;
}

export interface SourceAuthDetectionView {
  auth: SourceAuthKind;
}

export interface ToolParamView {
  name: string;
  type: string | null;
  description: string | null;
  required: boolean;
}

export interface SourceToolView {
  name: string;
  description: string;
  readOnly: boolean;
  params: ToolParamView[];
}

export interface SourceToolsView extends Page<SourceToolView> {
  counts: { all: number; read: number; write: number };
}
