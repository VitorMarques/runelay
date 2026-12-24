import type { MessagesShape } from "@/lib/i18n/define-messages";
import type { teamsMessages as ptBR } from "./i18n.pt-BR";

export const teamsMessages: MessagesShape<typeof ptBR> = {
  visibility: {
    label: "可见性",
    description: "谁可以查看和使用。",
    shared: "团队",
    private: "仅自己",
    all: "全部",
    privateBadge: "私有",
    privateHint: "只有你能看到。",
    changedShared: "现在整个团队都能看到它。",
    changedPrivate: "现在只有你能看到它。",
    lockedHint: "你的角色无法将团队项目设为私有。",
  },
  bulk: {
    select: "选择",
    selectAll: "全选",
    selectSource: "选择 {name}",
    selected: { one: "已选择 {count} 项", other: "已选择 {count} 项" },
    share: "与团队共享",
    makePrivate: "设为私有",
    linkContext: "关联上下文…",
    shared: {
      one: "{count} 个连接已与团队共享。",
      other: "{count} 个连接已与团队共享。",
    },
    madePrivate: { one: "{count} 个连接现在仅你可见。", other: "{count} 个连接现在仅你可见。" },
    linked: { one: "已更新 {count} 个连接的上下文。", other: "已更新 {count} 个连接的上下文。" },
  },
  context: {
    title: "上下文",
    description: "智能体使用此连接时一并获得的记忆和技能。",
    link: "关联上下文",
    unlink: "取消关联 {name}",
    dialogDescription: {
      one: "为 {count} 个连接选择记忆和技能。",
      other: "为 {count} 个连接选择记忆和技能。",
    },
    mode: "模式",
    modes: { add: "添加", replace: "替换", remove: "移除" },
    source: "上下文类型",
    memories: "记忆",
    skills: "技能",
    searchMemories: "搜索记忆",
    searchSkills: "搜索技能",
    nothingFound: "未找到任何内容。",
    picked: { one: "已选择 {count} 项", other: "已选择 {count} 项" },
    submit: "应用",
  },
};
