# Community catalog

Remote MCP servers built by the community. Approved servers appear in the **Comunidade** section of the runelay panel catalog and get a page at `runelay.com/integrations/<id>/`.

## Submit a server

Open [runelay.com/integrations/submit](https://runelay.com/integrations/submit/), paste the server URL and fill in the details. The site tests the server and sends it for review. There is no pull request to open.

To be accepted, a server needs:

- A public `https` URL of a Streamable HTTP MCP server. No IP addresses, `localhost` or private hosts, and not in the catalog already.
- A name of up to 40 characters, and a description of 10 to 90 characters in English and in Portuguese, without links or emoji.
- An `.svg`, `.png` or `.webp` logo on `https`, or none.

## How the list reaches a server

Approved connectors live in runelay cloud, at `https://runelay.cloud/v1/catalog/community`. Every runelay server reads that list at most every 10 minutes and keeps the last one in its database.

The files in `community/` are the starting list, embedded when the API is built (`apps/api/src/modules/catalog/utils/community-embed.ts`). They are used only until the first successful read, or always with `RUNELAY_COMMUNITY_CATALOG=0`. `community.schema.json` describes their format, and `bun run catalog:build` regenerates it after a change to the entry schema.
