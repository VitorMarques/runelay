import type { MessagesShape } from "@/lib/i18n/define-messages";
import type { skillsMessages as ptBR } from "./i18n.pt-BR";

export const skillsMessages: MessagesShape<typeof ptBR> = {
  page: {
    title: "技能",
    search: "搜索技能",
    totalLoading: "智能体在需要时加载的指令。",
    total: {
      one: "{count} 个技能。智能体会在需要时加载。",
      other: "{count} 个技能。智能体会在需要时加载。",
    },
  },
  add: {
    action: "添加技能",
    description: "使用公开链接或上传文件。",
    method: "导入方式",
    fileTab: "文件",
    linkTab: "链接",
    source: "GitHub 或 skills.sh",
    dropNow: "松开以选择",
    upload: "拖放或选择文件",
    uploadHint: "Markdown 或 TXT · 最大 200 KB",
    removeFile: "移除文件",
    invalidFile: "请选择不超过 200 KB 的 Markdown 或 TXT 文件。",
    discover: "查找",
    selectAll: "全选",
    selected: "{count} / {total}",
    empty: "未找到 SKILL.md。",
    submit: { one: "添加技能", other: "添加 {count} 个技能" },
    progress: "正在添加 {done} / {total}",
    installedMany: { one: "已添加 {count} 个技能。", other: "已添加 {count} 个技能。" },
    exists: "已存在",
    skipped: { one: "{count} 个已存在。", other: "{count} 个已存在。" },
    installing: "正在添加",
    installed: "已添加 {name}。",
  },
  list: {
    emptyQueryTitle: "没有与“{query}”匹配的技能",
    emptyTitle: "还没有技能",
    emptyQueryDescription: "换个关键词试试。搜索范围包括名称、描述和内容。",
    emptyDescription: "从 GitHub 添加技能，或使用 runelay migrate 导入你的技能。",
  },
  detail: {
    back: "技能",
    updatedAt: "更新于 {date}",
    enable: "启用 {name}",
    disable: "停用 {name}",
  },
  toggle: {
    enabled: "已启用 {name}。",
    disabled: "已停用 {name}。",
  },
  body: {
    edit: "编辑",
    cancel: "取消",
    save: "保存",
    saved: "技能已保存。",
    empty: "暂无内容。",
  },
  files: {
    title: "文件",
    dialogDescription: "技能文件",
  },
};
