import type { MessagesShape } from "@/lib/i18n/define-messages";
import type { commonMessages as ptBR } from "./common.pt-BR";

export const commonMessages: MessagesShape<typeof ptBR> = {
  languages: {
    "pt-BR": "PT-BR",
    en: "EN-US",
    "zh-CN": "ZH-CN",
  },
  actions: {
    cancel: "取消",
    close: "关闭",
    copy: "复制",
    copied: "已复制",
    copyCommand: "复制命令",
    settings: "设置",
    tryAgain: "请重试。",
  },
  states: {
    loading: "加载中",
  },
};
