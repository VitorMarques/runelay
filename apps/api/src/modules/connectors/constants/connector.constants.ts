import type { HttpVerb } from "@/modules/connectors/types/connector.types";

export const CLIENT_INFO = { name: "runelay", version: "1.3.8" };

export const OPENAPI_VERBS: HttpVerb[] = ["get", "post", "put", "patch", "delete"];

export const ERROR_BODY_PREVIEW = 500;

export const RECONNECT_COOLDOWN_MS = 30_000;
