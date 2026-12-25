export interface TrackedItem {
  folderId: string | null;
  privateOwnerId: string | null;
}

export interface ToolCallRecord {
  organizationId: string;
  apiKeyId: string | null;
  callerUserId: string | null;
  source: string;
  tool: string;
  itemBefore?: TrackedItem | null;
  ok: boolean;
  cached?: boolean;
  durationMs: number;
}

export interface AgentOutputRecord {
  organizationId: string;
  apiKeyId: string | null;
  userId: string | null;
  chars: number;
}

export interface UsageScope {
  organizationId: string;
  viewerId: string | null;
  apiKeyId: string | null;
  seesEveryone: boolean;
}

export interface UsageGroupSql {
  callId: string;
  outputId: string;
  name: string;
  image: string;
  join: string;
}

export interface UsageRow {
  id: string;
  name: string | null;
  image: string | null;
  calls: number;
  errors: number;
  previous: number;
  estimatedTokens: number | null;
  lastUsedAt: string | null;
  total: number;
}

export interface ActivityBucketRow {
  day: string;
  source: string;
  tool: string;
  calls: number;
  errors: number;
  durationMs: number;
  lastUsedAt: string;
}

export interface OnboardingRow {
  source: 0 | 1;
  api_key: 0 | 1;
  agent: 0 | 1;
  completed: number;
}
