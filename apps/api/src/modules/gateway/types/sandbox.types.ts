import type { Result } from "@runelay/shared";
import type { ExecuteOutput } from "@/modules/gateway/types/gateway.types";

export interface SandboxLimits {
  memoryBytes: number;
  maxStackBytes: number;
  maxLogChars: number;
  cpuMs: number;
  wallMs: number;
}

export type SandboxStop = "cpu" | "wall";

export type SandboxManifest = Record<string, string[] | null>;

export interface SandboxOutcome {
  result: Result<ExecuteOutput>;
  healthy: boolean;
}

export type SandboxToWorker =
  | { type: "run"; code: string; manifest: SandboxManifest; limits: SandboxLimits }
  | { type: "reply"; id: number; text: string };

export type SandboxToHost =
  { type: "call"; id: number; source: string; name: string; args: string } | ({ type: "done" } & SandboxOutcome);
