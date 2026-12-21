import type { MessagesShape } from "@/lib/i18n/define-messages";
import type { apiKeysMessages as ptBR } from "./i18n.pt-BR";

export const apiKeysMessages: MessagesShape<typeof ptBR> = {
  title: "API 密钥",
  description: "每个智能体使用自己的密钥登录 runelay。",
  newKey: "新建密钥",
  empty: "还没有密钥。请为每个要使用 runelay 的智能体创建一个。",
  unnamed: "未命名",
  meta: "创建于 {created} · 最近使用 {lastUsed}",
  activity: "活动",
  revoke: "撤销",
  revokeTitle: "撤销 {name}？",
  revokeDescription: "使用此密钥的智能体将立即失去对所有连接的访问权限。",
  revoked: "已撤销 {name}。",
  create: {
    title: "新建 API 密钥",
    description: "每个智能体一个密钥，方便单独撤销。",
    createdTitle: "密钥已创建",
    createdDescription: "请立即复制：它不会再次显示。",
    copy: "复制密钥",
    name: "名称",
    nameHint: "方便你了解每次调用来自哪里。",
    namePlaceholder: "claude-code on mac",
    submit: "创建密钥",
    created: "密钥已创建。",
  },
  activityDialog: {
    title: "{name} 的活动",
    description: {
      one: "{count} 个事件：工具调用和 API 请求。",
      other: "{count} 个事件：工具调用和 API 请求。",
    },
    loading: "加载中...",
    empty: "此密钥还没有发起任何调用。",
  },
  snippets: {
    install: "安装",
    copy: "复制 {client} 配置",
    allClients: "一次性全部配置",
    allClientsFile: "在你的电脑上",
  },
};
