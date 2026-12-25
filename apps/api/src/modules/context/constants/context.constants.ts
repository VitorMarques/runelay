import type { MemoryType } from "@runelay/shared";

export const BRIEF_MAX_CHARS = 12_000;

export const BRIEF_MEMORY_SHARE = 0.6;

export const BRIEF_FOLDER_LIST_BUDGET = 3_000;

export const BRIEF_NAME_MAX_CHARS = 120;

export const BRIEF_DESCRIPTION_MAX_CHARS = 300;

export const BRIEF_FIELD_CONTROL = /[\p{Cc}\u2028\u2029]/gu;

export const BRIEF_COMMENT_MARK = /<!--|-->/g;

export const SNIPPET_TOKENS = 16;

export const SEARCH_BODY_HITS = 3;

export const BRIEF_TITLE = "# runelay: contexto";

export const BRIEF_PINNED_TITLE = "## Regras de ouro";

export const BRIEF_MEMORY_TITLE = "## Índice de memórias";

export const BRIEF_SKILL_TITLE = "## Habilidades";

export const BRIEF_TRUNCATED = "- ... (mais itens: `runelay.search_context` no `execute`)";

export const BRIEF_PINNED_TRUNCATED =
  "- ... (regras resumidas ou omitidas por espaço: liste com `runelay.list_memories({ pinned: true })` e abra com `runelay.read_memory` no `execute`)";

export const PINNED_TRUNCATED = "- ... more rules: run runelay.search_context or runelay.read_memory inside execute.";

export const BRIEF_FOOTER = [
  "## Como usar",
  "- Tudo passa pela tool `execute` do MCP runelay: escreva JS que chama `runelay.*`, `codemode.*` e as contas conectadas (`gmail.*`, `github.*`...) e devolva só o resultado.",
  "- Antes de agir num assunto, rode `runelay.search_context` e abra o que importa com `runelay.read_memory` ou `runelay.read_skill` no mesmo `execute`.",
  "- Siga a habilidade inteira (`runelay.read_skill` e `runelay.read_skill_file`) quando a tarefa bater com uma delas.",
  "- Fato, decisão ou regra nova vira memória com `runelay.write_memory`, nunca em arquivo local: o runelay é a fonte da verdade e todos os agentes leem dele.",
].join("\n");

export const BRIEF_UNFILED_TITLE = "Sem pasta";

export const BRIEF_FOLDER_HINT =
  '- Para carregar só um assunto, passe `folder` (nome da pasta) no `runelay.search_context`; com `query: "*"` ele lista a pasta inteira.';

export const BRIEF_CLAUDE_SKILL_HINT =
  '- As habilidades ficam em `~/.claude/skills` depois do `runelay pull`. Se não aparecerem na sua lista, busque com `runelay.search_context` e `kind: "skill"`.';

export const FOLDER_INSTRUCTIONS =
  'Memory folders (pass `folder` to runelay.search_context inside execute to load one; query "*" lists the whole folder)';

export const MEMORY_TYPE_TITLES: Record<MemoryType, string> = {
  user: "Sobre a pessoa",
  feedback: "Como trabalhar",
  project: "Projetos",
  reference: "Referências",
};
