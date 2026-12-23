import type { MessagesShape } from "@/lib/i18n/define-messages";
import type { skillsMessages as ptBR } from "./i18n.pt-BR";

export const skillsMessages: MessagesShape<typeof ptBR> = {
  page: {
    title: "Skills",
    search: "Search skills",
    totalLoading: "Instructions agents load when they need them.",
    total: {
      one: "{count} skill. Agents load each one when they need it.",
      other: "{count} skills. Agents load each one when they need it.",
    },
  },
  add: {
    action: "Add skill",
    description: "Use a public link or upload a file.",
    method: "Import method",
    fileTab: "File",
    linkTab: "Link",
    source: "GitHub or skills.sh",
    dropNow: "Drop to select",
    upload: "Drop or choose a file",
    uploadHint: "Markdown or TXT · up to 200 KB",
    removeFile: "Remove file",
    invalidFile: "Choose a Markdown or TXT file up to 200 KB.",
    discover: "Find",
    selectAll: "Select all",
    selected: "{count} of {total}",
    empty: "No SKILL.md found.",
    submit: { one: "Add skill", other: "Add {count} skills" },
    progress: "Adding {done} of {total}",
    installedMany: { one: "{count} skill added.", other: "{count} skills added." },
    exists: "already added",
    skipped: { one: "{count} already existed.", other: "{count} already existed." },
    installing: "Adding",
    installed: "{name} added.",
  },
  list: {
    emptyQueryTitle: "No skills matching “{query}”",
    emptyTitle: "No skills yet",
    emptyQueryDescription: "Try another term. Search looks at name, description and content.",
    emptyDescription: "Add a skill from GitHub or import yours with runelay migrate.",
  },
  detail: {
    back: "Skills",
    updatedAt: "updated {date}",
    enable: "Enable {name}",
    disable: "Disable {name}",
  },
  toggle: {
    enabled: "{name} enabled.",
    disabled: "{name} disabled.",
  },
  body: {
    edit: "Edit",
    cancel: "Cancel",
    save: "Save",
    saved: "Skill saved.",
    empty: "No content.",
  },
  files: {
    title: "Files",
    dialogDescription: "Skill file",
  },
};
