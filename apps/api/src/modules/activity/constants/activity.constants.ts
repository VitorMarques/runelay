import type { OnboardingStepView } from "@runelay/shared";

export const RANKING_LIMIT = 10;

export const ONBOARDING_STEPS: Omit<OnboardingStepView, "done">[] = [
  { id: "source", label: "Conecte sua primeira conta", to: "/setup" },
  { id: "api_key", label: "Crie uma chave de API", to: "/setup" },
  { id: "agent", label: "Use o runelay no seu agente", to: "/setup" },
];

export const DAY_MS = 86_400_000;

export const CHARS_PER_TOKEN = 4;

export const RESERVED_SOURCES = { skills: "skills", memories: "memories", runelay: "runelay" } as const;
