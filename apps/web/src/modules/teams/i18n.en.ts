import type { MessagesShape } from "@/lib/i18n/define-messages";
import type { teamsMessages as ptBR } from "./i18n.pt-BR";

export const teamsMessages: MessagesShape<typeof ptBR> = {
  visibility: {
    label: "Visibility",
    description: "Who can see and use this.",
    shared: "Team",
    private: "Only me",
    all: "All",
    privateBadge: "Private",
    privateHint: "Only you can see it.",
    changedShared: "The whole team can see it now.",
    changedPrivate: "Only you can see it now.",
    lockedHint: "Your role can't make a team item private.",
  },
  bulk: {
    select: "Select",
    selectAll: "Select all",
    selectSource: "Select {name}",
    selected: { one: "{count} selected", other: "{count} selected" },
    share: "Share with team",
    makePrivate: "Make private",
    linkContext: "Link context…",
    shared: {
      one: "{count} connection is now shared with the team.",
      other: "{count} connections are now shared with the team.",
    },
    madePrivate: { one: "{count} connection is now only yours.", other: "{count} connections are now only yours." },
    linked: { one: "Context updated on {count} connection.", other: "Context updated on {count} connections." },
  },
  context: {
    title: "Context",
    description: "Memories and skills agents get along with this connection.",
    link: "Link context",
    unlink: "Unlink {name}",
    dialogDescription: {
      one: "Pick memories and skills for {count} connection.",
      other: "Pick memories and skills for {count} connections.",
    },
    mode: "Mode",
    modes: { add: "Add", replace: "Replace", remove: "Remove" },
    source: "Context type",
    memories: "Memories",
    skills: "Skills",
    searchMemories: "Search memories",
    searchSkills: "Search skills",
    nothingFound: "Nothing found.",
    picked: { one: "{count} item picked", other: "{count} items picked" },
    submit: "Apply",
  },
};
