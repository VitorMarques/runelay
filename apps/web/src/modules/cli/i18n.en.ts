import type { MessagesShape } from "@/lib/i18n/define-messages";
import type { cliMessages as ptBR } from "./i18n.pt-BR";

export const cliMessages: MessagesShape<typeof ptBR> = {
  authorize: {
    title: "Allow this computer",
    requestFrom: "Request from",
    typeCode: "Type the code that runelay login shows in your terminal.",
    codeLabel: "Code from the terminal",
    continue: "Continue",
    organization: "Organization",
    code: "Code",
    ip: "Requested from IP",
    app: "App",
    requestedAt: "Requested at",
    unknown: "Unknown",
    warning: "Only authorize if you just ran runelay login yourself on this computer.",
    scope: "This computer will be able to use your accounts, memories and skills.",
    approve: "Authorize",
    cancel: "Cancel",
    cancelled: "CLI sign-in canceled.",
  },
  authorized: {
    title: "Done. You can close this tab and go back to Terminal.",
  },
  error: {
    title: "Couldn't authorize",
    fallback: "Run runelay login again in the terminal.",
  },
};
