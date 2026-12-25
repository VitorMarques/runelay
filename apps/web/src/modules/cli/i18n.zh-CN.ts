import type { MessagesShape } from "@/lib/i18n/define-messages";
import type { cliMessages as ptBR } from "./i18n.pt-BR";

export const cliMessages: MessagesShape<typeof ptBR> = {
  authorize: {
    title: "授权这台电脑",
    requestFrom: "请求来源",
    typeCode: "输入 runelay login 在终端中显示的代码。",
    codeLabel: "终端中的代码",
    continue: "继续",
    organization: "组织",
    code: "代码",
    ip: "请求 IP",
    app: "应用",
    requestedAt: "请求时间",
    unknown: "未知",
    warning: "仅当你刚刚亲自在这台电脑上运行了 runelay login 时才进行授权。",
    scope: "这台电脑将能够使用你的账号、记忆和技能。",
    approve: "授权",
    cancel: "取消",
    cancelled: "已取消 CLI 登录。",
  },
  authorized: {
    title: "完成。你可以关闭此标签页并返回终端。",
  },
  error: {
    title: "无法授权",
    fallback: "请在终端中重新运行 runelay login。",
  },
};
