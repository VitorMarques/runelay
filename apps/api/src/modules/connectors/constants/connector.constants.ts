import type { HttpVerb } from "@/modules/connectors/types/connector.types";

export const CLIENT_INFO = { name: "runelay", version: "1.3.9" };

export const OPENAPI_VERBS: HttpVerb[] = ["get", "post", "put", "patch", "delete"];

export const ERROR_BODY_PREVIEW = 500;

export const RECONNECT_COOLDOWN_MS = 30_000;

export const SEARCH_CONNECT_WAIT_MS = 5_000;

export const CONNECT_TIMEOUT_MS = 120_000;
