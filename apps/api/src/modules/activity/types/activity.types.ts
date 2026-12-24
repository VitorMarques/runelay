export interface ToolCallRecord {
  organizationId: string;
  apiKeyId: string | null;
  source: string;
  tool: string;
  ok: boolean;
  cached?: boolean;
  durationMs: number;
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
