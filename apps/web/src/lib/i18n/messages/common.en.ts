import type { MessagesShape } from "@/lib/i18n/define-messages";
import type { commonMessages as ptBR } from "./common.pt-BR";

export const commonMessages: MessagesShape<typeof ptBR> = {
  languages: {
    "pt-BR": "PT-BR",
    en: "EN-US",
    "zh-CN": "ZH-CN",
  },
  actions: {
    cancel: "Cancel",
    close: "Close",
    copy: "Copy",
    copied: "Copied",
    copyCommand: "Copy command",
    settings: "Settings",
    tryAgain: "Try again.",
  },
  states: {
    loading: "Loading",
  },
};
