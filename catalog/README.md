# Community catalog

Remote MCP servers built by the community. Every file in `community/` becomes an entry in the **Comunidade** section of the runelay panel catalog and a page at `runelay.com/integrations/<id>/`.

## Submit a server

There are two ways, and both end in a pull request that a maintainer reviews and merges.

1. **The form**: open [runelay.com/integrations/submit](https://runelay.com/integrations/submit/), paste the server URL and fill in the details. The site probes the server and opens the pull request for you.
2. **A pull request by hand**: add one file, `catalog/community/<id>.json`, and nothing else.

```json
{
  "$schema": "../community.schema.json",
  "id": "acme-crm",
  "name": "Acme CRM",
  "description": { "en": "Contacts, deals and notes from Acme.", "pt-BR": "Contatos, negócios e notas do Acme." },
  "url": "https://mcp.acme.com/mcp",
  "auth": "oauth",
  "tokenUrl": null,
  "icon": "https://acme.com/logo.svg",
  "category": "productivity",
  "homepage": "https://acme.com",
  "repository": null,
  "tools": ["list_contacts", "create_deal"],
  "submittedBy": { "name": "Jane", "github": "jane" },
  "addedAt": "2026-12-11"
}
```

## Rules

`community.schema.json` describes the format. The review also checks what a JSON Schema cannot:

- `id`: lowercase letters, digits and dashes, 2 to 41 characters, equal to the file name, and not used by a built-in connector or another community file.
- `name`: 1 to 40 characters. `description.en` and `description.pt-BR`: 10 to 90 characters each, no links, no emoji.
- `url`: a public `https` URL of a Streamable HTTP MCP server, up to 300 characters. No IP addresses, `localhost` or private hosts. It must not be in the catalog already.
- `auth`: `none`, `api_key` or `oauth`. `tokenUrl` (where the user creates a key) only for `api_key`, otherwise `null`.
- `icon`: an `https` URL ending in `.svg`, `.png` or `.webp`, or `null`. `homepage` and `repository`: an `https` URL or `null`.
- `category`: `productivity`, `dev`, `data`, `design`, `marketing`, `sales`, `finance`, `support`, `ai` or `other`.
- `tools`: up to 200 tool names the server lists today. Required when `auth` is `none`.
- `submittedBy`: your `name` (1 to 60 characters) and, optionally, your `github` handle. Never an e-mail address.
- `addedAt`: the submission date, `YYYY-MM-DD`.

## What the review does

The **Catalog** workflow reads only the JSON files of the pull request and runs the scripts of the base branch. It validates every file, then calls the server: `initialize` and `tools/list` over Streamable HTTP. The detected login has to match `auth`: a server that answers without a login is `none` and must list tools, a `401`/`403` that points to OAuth metadata is `oauth`, any other `401`/`403` is `api_key`. The result is posted as one comment on the pull request.

## Maintainers

There is no generated file to commit: merge the pull request and the entry ships. The API embeds every file of `community/` when it is built (a Bun macro, `apps/api/src/modules/catalog/utils/community-embed.ts`), so the Docker image and the desktop app need no files at run time. `bun run catalog:build` only regenerates `community.schema.json` after a change to the entry schema.
