# Changelog

## Unreleased

### Desktop

- The app recognizes the organization of an agent key again, so replacing a key with another one from the same organization no longer warns about a switch. A page that is not a runelay response no longer counts as a valid key, and the agent check reports the server as unreachable instead of passing.
- "Switch server" shows the servers you already saved. They were listed but stayed hidden.
- When a remote server goes down and comes back within about 15 seconds, the app reloads almost as soon as the server answers instead of waiting up to 8 seconds.
- With a slow remote server the window appears after 1 second instead of only when the page is ready. If the server accepts the connection and does not answer within 30 seconds, the app tries again and then shows the usual "Couldn't reach the server" message.
- Skill sync groups uploads by size as well as count. A skill larger than 25 MB is sent on its own, so servers with a higher import limit accept it. If the server refuses its size, the tray names the skill and it is only tried again after it changes, while the other skills keep syncing.
- On Linux, skill sync notices changes in nested folders, including folders created or renamed while the app is open.

### Teams

- Teams are back in the self-hosted edition: the Team menu, members, invite links, built-in and custom roles, and the `/v1/organizations/members`, `/v1/organizations/invitations`, `/v1/organizations/roles` and `/v1/invitations` endpoints.
- An invite bound to an email opens sign-up for that address when `ALLOW_SIGNUP` is off, as long as the person who created it can still invite and the server admin belongs to that organization. The panel says when an invite only works for people who already have an account.
- When the member list fails to load, the page shows the error and a "Try again" button that keeps the search and filter. The member search uses at most the first 120 characters.
- Signing in opens the newest team you joined instead of your empty personal organization, and `runelay login` shows which organization the computer will use.
- An invite opened in the wrong account shows the signed-in email and lets you use another account.
- If your active organization changes, for example because you were removed from a team, the panel reloads and refuses a save meant for the previous one.
- New built-in role Viewer: it reads the panel and connects agents, but changes nothing and its agents only run read-only connector tools.
- New permission `connections.write`: running connector tools that are not read-only. Owner, Admin and Member have it, and every existing custom role receives it on upgrade, so nobody loses access.
- API keys without an owner can only run read-only connector tools. Create a new key to run the others. On upgrade, an old key without an owner goes to the organization's only member; in a team with more people it stays without an owner.
- Deleting a custom role that someone holds, or that a pending invite uses, requires the permissions of the Member role those people fall back to.

### Connectors

- Tools of a remote or local MCP server that answer outside their own output schema, such as Google Search Console, return the data instead of failing with "Structured content does not match the tool's output schema".
- `execute` no longer fails with an internal `Aborted(...)` error when a connector returns a few MB of data. Results that fit in the memory limit are returned, and larger ones get the message about the limit.
- Searching tools waits at most 5 seconds for a connector that is still opening. It keeps opening in the background and shows up in a later search, so one stuck connector no longer holds the others for a minute or more. Opening a remote or local MCP connector now gives up after 2 minutes.
- Local command connections (`RUNELAY_ENABLE_STDIO`) can only be created or edited by the server admin, the first account on the server, and only start in organizations that account belongs to.
- Saving a connector in "Settings" keeps the query parameters of an OpenAPI connection and the exact arguments of a local command, including empty ones and those with spaces. The command field accepts quotes, and an unclosed quote shows an error instead of being saved.
- Importing a client config file no longer skips servers that only have "executor" as part of the name or address, like `task-executor`. The runelay gateway itself is still skipped, now also under its old name `runeley`.
- Installing a connector that needs sign-in opens the sign-in in the current tab when the browser blocks the new one. Before, the panel said it was installed without asking you to sign in.
- The connector catalog opens right away with the list already on the server and updates the community list in the background, so a slow or unreachable runelay.cloud no longer holds it. Searching still waits for the updated list.

### Command line

- A `runelay login` approved in the browser but not picked up by the terminal before its 5-minute code expires now has to be started again. Before, the approved login could still be picked up after that.

### Activity

- The Activity page has a "Usage" view: calls, error rate, estimated tokens and last use of each agent, with period, search and sort. People who manage members can also see it by member; everyone else sees only their own usage.
- Estimated tokens count the text runelay sent back to the agent, starting with this version. They do not include the conversation with the model.
- When none of a row's calls are visible to you and the activity is not yours, its tokens show a dash. When only some calls are visible, the estimate still covers all of them, including private ones.
- Issuing an agent key again keeps that agent's usage in one row.
- The columns of the Usage table sort it: calls, error rate, tokens and last use.
- The slug of a deleted private memory or skill no longer shows up in the activity of teammates.
- `GET /v1/activity/usage` returns the same numbers in pages.

### Panel

- Changing the theme and the language in quick succession applies and saves both, and going back to the previous language right away is respected.
- With reduced motion on, the login art stays still without redrawing every frame, and it follows a change of that setting without a reload.
- The panel opens much faster on slow connections: the first load asks for about 20 script files instead of about 150.

### Memory

- The context brief stays within 12,000 characters with many pinned rules. When they do not fit, some rules show only name and slug, then the last ones are left out, and a line says how to read them all. Pin fewer rules or shorten descriptions to keep them whole.
- A root memory folder can be restricted to some roles, from the folder dialog or with `PATCH /v1/memory-folders/:id/access`. People without one of those roles, and their agents, no longer see the folder, its subfolders, its memories or their activity. Owner and Admin always see everything.
- Creating a restricted folder from the panel, or with `POST /v1/memory-folders/restricted`, applies the roles in the same write: the folder is never visible to the whole team, and a failure creates nothing.
- Moving a team memory between folders with different access follows the access it changes: hiding it from a role requires permission to delete memories, and showing it to more roles requires managing roles, from the panel. A bulk move is applied in full or not at all.
- `POST /v1/memories/import` and `POST /v1/skills/import` keep a new private item private to the person who imports it, and memories keep their folder. An import with a private item and no identified owner, or with a new memory in a folder that does not exist or that you cannot see, is refused in full. A private item never overwrites a shared one with the same slug: it is listed in `skipped`.
- The memory graph and the memory health list open much faster on slow connections: the server now sends them compressed, about 8 to 10 times smaller.

### Skills

- Importing or syncing a `SKILL.md` no longer cuts the frontmatter at a line that only starts with `---`, such as `---note: text`.
- A skill added from a file as private is private from the first save, and no longer needs permission to delete skills. The panel uses the new `POST /v1/skills/upload/private`; on an older server it fails without saving anything.
- Adding skills from a GitHub link is up to four times faster: files of all chosen skills download together, up to 16 at a time. When GitHub answers that the limit was reached, runelay stops asking for more files.

### Policies

- Editing a tool policy keeps the quotes of a condition value that is itself quoted text, so saving without changes no longer alters which calls the policy matches.

### Search fields

- Leaving a page or switching tabs right after typing no longer runs the old search, and the field follows the active search when it changes elsewhere.

### Self-hosting

- `.env.example` starts with only `PUBLIC_URL` and `RUNELAY_SECRET` to fill in. The optional setup and updater tokens are now commented out, because leaving them blank stopped the server from starting.
- When another process, such as a backup, holds the database for a moment, runelay waits up to 100 ms for it. Before, a valid API key got a 401, saving failed with a 500 and the call was missing from the activity.

## v1.3.9

### Connectors

- When the provider sends the browser back twice, such as after a double click on Expo's account picker, a sign-in that already worked no longer shows "Sign-in failed".

## v1.3.8

### Connectors

- The connector screen lists the connector's tools, with search, a read or write filter and the parameters of each one. Linked context stays on the page; account, visibility, read cache and the OAuth client moved to "Settings".
- After signing in to a connector from the web panel, the original tab opens that connector instead of staying on the catalog. If the sign-in fails, the error stays on the screen.
- `GET /v1/sources/:name/tools` returns the tools of a connector in pages.

### Desktop

- Smaller download: the macOS (Apple Silicon) installer goes from about 154 MB to about 108 MB.
- The local server inside the app starts in about half the time.
- Downloading an update removes the old installer first.

### Speed

- Searching memories and skills is faster, and so is the activity summary with a long history.
- A connector that is down no longer slows down every use of the others: it is tried again after 30 seconds, or right away when you reconnect it.
- The panel loads with compressed files and its own copy of the font, with no request to Google Fonts, and prepares lists when you hover their links.

### Panel

- Buttons have a thin edge and are slightly smaller, and the sign-in fields match the rest of the app on desktop.

## v1.3.7

### Connectors

- Community connectors approved on runelay.com show up in the catalog without a new version. The server reads the list from runelay cloud at most every 10 minutes, keeps the last one for offline use, and sends no identifier. `RUNELAY_COMMUNITY_CATALOG=0` turns it off.
- Connectors are submitted at [runelay.com/integrations/submit](https://runelay.com/integrations/submit/), without a pull request.
- SellTape joined the catalog.

### Desktop

- The update button in the panel now updates the app itself: it downloads the new version, shows when it is downloading, and turns into "Restart to update". Before, it sent you to the website to download the installer, even when the app had already downloaded the update.
- With the panel open in a browser, the button opens the runelay app instead of the download page.

## v1.3.6

### Skills

- Adding skills from a GitHub link lists every skill of the repository with all of them selected, and installs the chosen ones together. A skill that fails shows the reason in its own row and does not stop the others.
- `POST /v1/skills/github/install-many` installs up to 50 skills of one repository in a single request.

### Panel

- Buttons keep their width while loading instead of growing and pushing the field next to them.

## v1.3.5

### API

- A connector whose sign-in expires turns yellow ("Needs sign-in") on the first call that fails for lack of auth. Before, it stayed green until someone opened it and clicked Save and test, and agents got a generic `TOOL_FAILED`; now they get `NEEDS_AUTH`.

### Context brief

- The brief for Claude Code no longer lists your skills, since Claude Code already lists the ones `runelay pull` copies to `~/.claude/skills`. A short line tells it how to find them when they are not on disk, and the space goes to the memory index. Other agents, and requests without `client`, still get the list.

## v1.3.4

### API keys

- The "Key created" dialog lists each agent with its logo and an Install button that opens that agent's command or config, instead of showing every snippet at once.

### Catalog

- Guara Cloud and Pilot Status join the community catalog.

## v1.3.3

### Community catalog

- Community servers are read from `catalog/community/` when runelay is built, so an approved submission ships in the next release with no extra step from a maintainer.
- Dependency updates (Hono, Vite, Motion and others).

## v1.3.2

### The Mac app updates itself

- On macOS, runelay now installs updates on its own: it downloads the new version, checks it against the signed `SHA256SUMS`, replaces the app and restarts. Before, the Mac app sent you to the releases page and macOS blocked the downloaded app.
- If the in-place update fails, the app opens the downloaded installer, as before.
- Coming from v1.3.1 or earlier, update by hand one last time: `curl -fsSL https://runelay.com/mac | sh`.

## v1.3.1

### Installing skills from GitHub

- Skill installs from GitHub can authenticate with a `GITHUB_TOKEN`, so large repos no longer hit the anonymous rate limit. Set it in your environment (see `.env.example`).
- Binary files in a skill repo are skipped instead of counting against the package limit, the limit went up to 5,000 files / 50 MB, and files download six at a time.

## v1.3.0

### Teams move to runelay cloud

- Teams are now part of runelay cloud only. The self-hosted edition no longer has the Team menu, the members and roles pages, invite links or the `/v1/organizations/members`, `/v1/organizations/invitations`, `/v1/organizations/roles` and `/v1/invitations` endpoints.
- Signing up with an invite link is gone. To open sign-up to more people, set `ALLOW_SIGNUP`.
- The `RUNELAY_REQUIRE_EMAIL_VERIFICATION` setting is removed, since it only applied to accepting invites.
- Existing data is kept: people who already joined an organization keep their access and role, and private items stay private.

## v1.2.6

### Tool annotations

- The memory and skill write tools now declare MCP tool annotations. `write_memory`, `import_memory`, `update_memory` and `create_folder` are marked as non-destructive writes, since every memory change keeps the previous version. `write_skill` and `write_skill_file` are marked as destructive, since they overwrite a skill without keeping a version. Without annotations, MCP clients have to treat every write tool as destructive.

## v1.2.5

### Simplified Chinese

- The web panel and the desktop app speak Simplified Chinese (zh-CN), picked automatically from the browser or system language or in Settings → Preferences.
- The desktop app's native menus, dialogs and notifications now follow the selected language (pt-BR, English or Chinese) instead of always Portuguese.

## v1.2.4

### Community catalog

- Anyone can submit a remote MCP server to the catalog, from runelay.com/integrations/submit or with a pull request that adds one JSON file to `catalog/community/`. Approved servers show up in a new "Comunidade" / "Community" section of the connectors catalog.
- Every submission is tested live in review: the server must answer and its login type must match what was declared.

### Telemetry

- Self-hosted servers send an anonymous ping (instance id, version, platform, OS and CPU) to runelay cloud shortly after starting and once a day. Turn it off in Settings → Server, with `RUNELAY_TELEMETRY=0` or with `DO_NOT_TRACK=1`. See the README for exactly what is sent.

## v1.2.3

### Read cache

- Each connection can cache read-only tool results for 1 minute up to 24 hours ("Read cache" in the connection settings). Any write or change on the connection clears it, and activity marks the calls served from cache.

### Connectors by prompt

- Agents add connections through `execute`: `runelay.search_catalog`, `detect_auth`, `install_catalog`, `add_connection` (remote MCP or OpenAPI, secrets only by reference) and `remove_connection`. Sign-in stays with the person through the connection page.

## v1.2.2

### Policies and approvals

- Tool policies per connection, tool and argument value: allow, block, or require human approval (for example, "ask before a refund above 1000"). Every connector call is checked, in `execute`, `execute_write` and the direct tool mode.
- A call that needs approval fails with `APPROVAL_REQUIRED` and opens a request. Once approved, the same call (same arguments, same person) runs once within an hour. Pending requests expire after 24 hours.
- Settings → Policies manages the rules. Approvals is a read-only history of who asked, with which API key, and who decided.
- New permissions `policies.manage`, `approvals.decide`, and `policies.agent` / `approvals.agent` to do the same through an agent (API key or MCP). Agents get `runelay.list_policies`, `create_policy`, `update_policy`, `delete_policy`, `list_approvals` and `read_approval`.

### Desktop

- Updates install in place: the app downloads the new version in the background and offers "Reiniciar para atualizar" / "Restart to update", which swaps the app and relaunches it. The download is checked against the release's signed `SHA256SUMS` before installing; if it doesn't match, the app opens the releases page instead.
- On macOS this needs a Developer ID signed app. Ad hoc signed builds keep downloading the `.dmg`.
- Releases now ship `runelay-mac-*.zip`, `latest*.yml` and `.blockmap` files for the updater.
- The app also covers runelay cloud workspaces: connector sign-in opens in the system browser and comes back through `runelay://open`. The separate "runelay cloud" app is retired.

## v1.2.1

### Desktop

- The app reports its real version. Since v1.1.12 it said 1.1.11, so "Buscar atualizações…" kept offering an update that was already installed. The release build now stamps the version from the tag.

### Docker

- `ghcr.io/runelay/runelay:latest` points to this release, so `curl -fsSL runelay.com/install | sh` installs the free self-hosted version.

## v1.2.0

### CLI

- The CLI moved out of this repository. It ships only on npm: run it with `npx -y runelay <command>`. Commands are unchanged and it works with any server, self-hosted included.
- Releases no longer ship `install-cli.sh` or `runelay-*` CLI binaries.

### Desktop

- Agent setup runs the `runelay` CLI from the PATH and falls back to `npx -y runelay@latest` when it is not installed.

### Web

- The setup guide command is now `npx -y runelay setup <server>`.

### Self-hosted

- Self-hosted runelay is free: every feature works without a license key. The gateway no longer refuses tool calls, and teams (invitations, roles), private context, visibility and bulk actions are always available.
- Removed the `/license` paywall, the License settings page, the team upsells, `GET`/`POST /v1/system/license`, the `RUNELAY_LICENSE` variable, the `LICENSE_REQUIRED`/`LICENSE_INVALID` errors and the desktop `runelay://activate` link. A key stored by an earlier version stays in the `settings` table, unused.

## v1.1.12

### Desktop

- The Servidor menu has "Conectar ao runelay cloud…" and "Adicionar servidor…": add or switch servers from a native window, without signing in to any server first.
- When the server stops answering, the app retries quietly for about 15 seconds before showing the dialog, and "Trocar servidor" opens the server chooser instead of switching to this computer.

### CLI

- `connect`, `doctor` and `pull` only count an agent as installed when its executable is on the PATH, in a known install location or, on macOS, in Applications. Leftover config folders no longer get an API key.

### API

- Sealed values pass an explicit `utf8` encoding, so sealing works on runtimes that require it (runelay cloud).
- Approving a CLI sign-in deletes the API key it created when a later step fails, instead of leaving an orphan key.

## v1.1.11

### Desktop

- Fixes the desktop app failing to start in v1.1.10 with `ERR_MODULE_NOT_FOUND` for `server-guard.js`: the module is now packaged with the app.

### CI

- Desktop tests run in CI, including a check that every file the packaged app loads is listed in the electron-builder `files`.

## v1.1.10

### Web

- The setup screen title now speaks to you: "Set up your runelay" ("Configure seu runelay" in Portuguese).
- The setup token hint moved into an info tooltip next to the field label.
- On runelay cloud (`RUNELAY_CLOUD_MODE=true`) the support button is hidden from the account menus and the setup celebration. `GET /v1/system/version` returns a new `cloud` field.
- On runelay cloud, the setup guide shows a card to open the workspace in the desktop app or download it, and the account menu gets "Open in the desktop app".

### Desktop

- `runelay://connect?url=<https address>` links connect the app to a server after a native confirmation. A server already in the list is switched to; a new one is added.
- The server chooser has a "runelay cloud" option: type the workspace name and the app connects to `https://<name>.runelay.cloud`.
- Adding, switching, renaming and removing servers now work while a remote server is active. Requests from a remote server's page always ask for a native confirmation that names the page that asked.

### CI

- Checks run as parallel jobs (lint, typecheck, api tests, cli tests) that only start when their files change, behind a single `CI ok` gate.
- CLI tests run with coverage, with a per-file floor and a total line and function floor.
- Releases publish runelay to the official MCP registry as `io.github.runelay/runelay`.

## v1.1.9

### MCP

- `GET`, `DELETE` and any other non-`POST` request to `/v1/mcp` now gets `405 Method Not Allowed` with `Allow: POST`, instead of an empty SSE stream that never answered. MCP clients that probe the stream, like Antigravity CLI, no longer hang on `initializing...`. Calls without credentials still get `401`.

## v1.1.8

### Web

- The bulk action bar for memories and sources sizes to its content and stays on one line, instead of stretching to the list width and pushing the last action onto a second row.

### Desktop

- Running the desktop app unpackaged on macOS no longer registers the bare Electron binary as a login item.

## v1.1.7

### MCP

- Agents can manage memories without the panel: `runelay.list_memories` (paginated, filter by folder name or id, type, visibility, pinned and query), `list_folders`, `list_memory_versions`, and, inside `execute_write`, `update_memory` (one slug or up to 200, no body needed), `delete_memory`, `delete_skill` and `create_folder`. With `RUNELAY_ENABLE_EXECUTE=false` the same operations are direct tools.
- `search_context` results carry `type`, `folder`, `folderId` and `updatedAt`, so an agent can choose what to open without reading each memory.
- `import_memory` keeps `folder`, `folderId` and `visibility` instead of dropping them.
- The types in `codemode.describe` match what `read_memory` returns (`folderId`, `pinned`, `visibility`, `brokenLinks` and the rest).

### Security

- Pinning is panel-only: with an API key, setting `pinned` on `POST`/`PATCH /v1/memories` returns `403`, and `runelay push` keeps the stored value. Agents can no longer pin a memory by any path.

## v1.1.6

### Secrets

- New personal secrets, under Connections → Secrets, for values an agent has to use itself, like the login of a test environment. The value is encrypted on the server, never shown back, and stays out of search, the brief and snippets.
- Each secret belongs to whoever created it and is granted to that person's own API keys. Pick the keys from a searchable list.
- Agents read one with `runelay.read_secret({ name })`, only inside `execute_write` and only with a granted key. `runelay.list_secrets()` shows the names granted to the calling key. Every read attempt shows up in that key's activity, never with the value.
- `runelay secrets` in the CLI lists the names granted to its key. Creating, rotating, renaming and deleting stay in the panel; API keys get `403` on `/v1/secrets`.

### Brief

- The memory index in the brief splits its space across folders, so the first folder no longer hides the others, and lists every folder with its count.
- `GET /v1/context/brief` takes `folder` (name or id) to index only that folder plus unfiled memories, and `scope=index` to return just the index.
- `runelay pull --folder <name>` writes that folder's index to `./CLAUDE.local.md`.

### Skills

- `push`, `migrate` and the desktop sync no longer pick up Cursor's built-in skills from `~/.cursor/skills-cursor`.
- `pull` removes the copies it made of skills that were disabled or deleted on the server. Your own skill folders are never touched.

### Memories

- Delete memories in bulk: select them in the panel and choose Remove, or call `POST /v1/memories/bulk/delete`.
- Similar-memory hints also compare the body and show up when you update a memory, not only when you create one.

## v1.1.5

### API

- Large OpenAPI specs connect again: the `$ref` limit now applies to each operation (10,000 nodes) with a ceiling for the whole spec (250,000), instead of 10,000 for the whole spec. The Dokploy spec, with 604 operations, failed with "A spec expande $ref demais."
- Agent keys created before v1.1 can write again: on startup, keys with no owner are given to the organization owner, so `write_memory` and other writes no longer fail with "Seu cargo não tem permissão para isso." after upgrading.

## v1.1.4

### Web

- Click an installed connector in the catalog to open it, no need to go through the ⋯ menu.
- The connector page is cleaner: only the login button stays up top, and Test, Rename, Add another account and Remove live in the ⋯ menu.
- The "needs login" warning no longer repeats what the status already says.

### Connections

- When a server refuses automatic app registration, like Meta's MCP, the error explains how to log in with your own OAuth client.

## v1.1.3

### Desktop

- On macOS the title bar is gone: the window buttons sit on the app itself, over a top strip you can drag the window from.
- The side panel and the page join into one surface below that strip, and only the page content scrolls.

### Web

- The sign-in art is drawn live instead of a video: sharp on any screen, and it follows the light and dark theme.

## v1.1.2

### Web

- Memory folders moved to the side panel: each folder shows its color and memory count. Click one to filter, click it again to clear. Create, edit and delete folders from there.
- Memories can change visibility in bulk: select them, or a whole folder with Select all, and share them with the team or make them only yours.
- Select sits next to the memory filters.
- The memory editor shows Pinned, Folder and Visibility in one row, and Type is a select.
- The memory graph colors its largest clusters of linked memories. Memories in a folder keep the folder's color.

## v1.1.1

### Security

- Sign-in and signup are rate limited per IP and per account, and repeated wrong passwords lock the account for a growing interval. Behind a reverse proxy, set `RUNELAY_TRUSTED_PROXY` (the number of proxies, or `cloudflare`) so each visitor is counted separately; without it every request shares the proxy's limit.
- CLI keys expire after 90 days. Run `runelay login` again when one expires. Keys created for agents inherit the remaining lifetime of the key that created them.
- An API key is shown once, when it is created. It can no longer be revealed later; create a new key if you lost it.
- `runelay login` shows a code you type on the approval page, which also shows where the request came from.
- Changing the address, credentials or name of a shared connection needs the permission to manage shared connections. Members keep editing their own private connections.
- Secrets in connection headers, environment variables and query parameters are hidden in every listing, for people and for agents.
- Removing a member also removes their private connections. Their pending invites stop working.
- Invite links work once, and only while the person who created them can still invite.
- The activity log no longer shows calls to other people's private memories, skills and connections.
- Request bodies are limited to 1 MB (25 MB for imports), and the gateway limits requests per key, per person and per organization. Tune them with `RUNELAY_BODY_LIMIT_BYTES`, `RUNELAY_IMPORT_BODY_LIMIT_BYTES` and the `RUNELAY_*_RATE_LIMIT_PER_MINUTE` variables.
- The data directory and database files are created readable only by their owner, and stored credentials are bound to the organization and connection they belong to.
- Only instance admins can check for and install server updates.

### Desktop

- The app asks for confirmation, naming the organization, before it saves an agent key.
- Updates install only when the download matches a signed checksum list.

### Web

- The sign-in page has a new look.

### Maintenance

- The OAuth broker moved out of this repository.
- Dependency updates.

## v1.1.0

### Teams

- Invite people with a link (optional label, 7-day expiry). A valid invite allows signup even when signup is closed.
- Built-in roles (owner, admin, member) plus custom roles with grouped permissions. These permissions apply to the panel and to the agent gateway.
- Sources, memories and skills can be shared with the team or kept private.
- Bulk visibility changes, and bulk linking of memories and skills to connections.
- Memory folders: colored folders, a folder filter, bulk move, and a `folder` filter for agents.
- Team features require an active license. Members can no longer delete memories or skills by default.

### Agents

- The MCP gateway follows Code Mode. Agents get a single `execute` tool that chains searches, reads, writes and connector calls inside runelay, and only the final result returns to the agent. This means fewer round trips and fewer tokens.
- Setup instructions now tell agents to call runelay through the `execute` tool.
- Set `RUNELAY_ENABLE_EXECUTE=false` to keep the previous tools. They are now marked read-only where they only read, and `read_memory` accepts up to 10 slugs.

### Desktop

- Clicking the menu bar icon opens a quick panel:
  - search or save a memory;
  - today's agent calls and a 7-day trend;
  - connected accounts and recent calls;
  - an "Explore connectors" link;
  - Copy URL.
- Right click keeps the menu.
- Server and CLI ship as one binary, and only English and Portuguese Chromium locales are bundled, which makes the app smaller.
- The window opens as soon as the local server is ready.
- Dependency updates patch the `tar`, `cross-spawn` and `glob` advisories.

### Web

- The initial JavaScript is smaller (501 KB → 230 KB): motion features load lazily, translations load per language, and route search parsing no longer pulls zod.
- Hashed assets are served with an immutable cache.
- The license page has a sign-out button.

## v1.0.2

### Connectors

- A remote MCP connection recovers on its own when the server drops the session (restart or idle expiry). On a 404, the gateway opens a new session and retries the tool call once, so you no longer have to reconnect from the panel.

## v1.0.1

### Desktop

- The menu bar icon now shows in remote mode too, not only when "open at login" is on, so closing the window keeps runelay running there.
- The Dock icon shows while a window is open, or always when "Show in Dock" is checked.

### Web

- Settings → License no longer shows the key field when the license is already active. It still shows when opened from a `runelay://license?key=…` link, so a new key can replace the current one.

## v1.0.0

### License

- runelay is now licensed under FSL-1.1-MIT (Functional Source License, converts to MIT two years after each release). v0.6.12 and earlier remain MIT.
- runelay now needs a license key: one-time, per installation, unlimited users. Without one, the MCP gateway refuses tool calls and the panel shows a full-screen paywall at `/license`. The instance admin activates by pasting the key there, setting `RUNELAY_LICENSE` (Docker), or opening a `runelay://activate?key=…` link in the desktop app.

### Connections

- Google Calendar asks for `calendar.calendarlist.readonly` instead of the full `calendar` scope, next to `calendar.events`. The tools stay the same: `calendar_list_calendars` only reads the calendar list, and the event tools run on `calendar.events`. Connections that already granted `calendar` keep working without signing in again.

## v0.6.12

### CLI

- `runelay pull` and `runelay sync` now materialize enabled skills across every detected local agent (`~/.claude/skills`, `~/.agents/skills`, `~/.codex/skills`, `~/.cursor/skills`, `~/.grok/skills`, `~/.gemini/skills`, `~/.gemini/config/skills` for Antigravity, and `~/.config/opencode/skills`), fetching each changed skill once in batches while preserving unmanaged local folders per target. Added `--agents` / `-a` and `--skills-dir` filters.

### Web

- Added manual MCP configuration snippets and agent logo matchers for Gemini, Antigravity, and OpenCode in the API Keys dialog and Setup manual agent selector.
- The Add skill dialog picks the skill from a dropdown that matches the link field instead of the browser's native select, and the Find button lines up with the field.

## v0.6.11

### Web

- The Installed list in the sidebar groups extra accounts of the same connector (`gmail` and `gmail_2`) under one row with the account count. The group opens on click, or on its own when you are on one of its accounts, and its status dot shows the worst status among them. Google accounts show their email.

## v0.6.10

### Security

- Connection URL hashes stored in the database are now keyed with `RUNELAY_SECRET` (HMAC-SHA256) instead of a plain SHA-256, so a URL that carries a token can't be guessed from the database file alone. Existing rows are rehashed on startup.

### Desktop

- The update check looks for releases in `runelay/runelay`. Since the repository moved to the organization, apps up to v0.6.9 no longer find new versions on their own: install this one from the releases page once and updates work again.

### Self-hosting

- `compose.yaml`, the install scripts and the docs point to `runelay/runelay` and the `ghcr.io/runelay/runelay` image.

## v0.6.9

### Gmail

- `gmail_reply` answers an email in the same thread, with `In-Reply-To`, `References` and "Re:". `replyAll` also copies the original To and Cc, leaving out the connected account.
- `gmail_modify_labels` marks emails read or unread, archives them and adds or removes labels by name, creating missing ones. It needs `gmail.modify`.
- `gmail_search_messages` searches individual messages (not threads) and returns each one's labels and whether it is unread.
- The read tools also accept a connection with `gmail.modify` instead of `gmail.readonly`; their descriptions and the missing-scope error now say so.

### Desktop

- On macOS, the menu bar icon's menu has **Mostrar no Dock**. Turn it off and the app leaves the Dock and the app switcher (Cmd+Tab) but keeps running in the menu bar. The choice survives updates.

### Self-hosting

- The Docker image builds on Bun 1.4.4. Dependency updates, including Hono 4.13 and fumadocs 16.19.4 for the docs.

## v0.6.8

### Connections

- Google connections can use your own Google Cloud OAuth client, set on the connection's page. runelay then signs in and refreshes tokens with Google directly instead of through the broker, and asks for any extra scopes you list, such as `https://www.googleapis.com/auth/drive` for full Drive access. Google requires the client secret. Changing the client drops the old login.

### Gmail

- New Gmail read tools: `search_threads` (Gmail search syntax, with subject, sender, date and snippet of each thread's latest message), `get_thread`, `get_message` (decoded plain-text body, HTML converted to text) and `list_labels`.
- They need `gmail.readonly`, so they work once the connection uses its own OAuth client with that scope. The default connection still only asks for `gmail.send`.

### Google Drive

- New Drive tools: `drive_get_file`, `drive_read_file` (text, base64, or a Docs/Sheets/Slides export), `drive_create_folder`, `drive_update_file` (rename, move, trash, restore), `drive_upload_session` (a resumable upload URL for files of any size) and `drive_download_link` (a signed link, valid for one hour, that downloads any file with a plain GET).
- `drive_list_files` searches by folder, sorts newest first, leaves trashed files out and returns size and parents. `drive_create_file` takes a folder and base64 content for binary files.
- With the default `drive.file` scope these tools only reach files runelay created, as before.

## v0.6.7

### Skills and memories

- Add skills from public GitHub repositories, skills.sh links, or Markdown and TXT files. Use Add skill in the dashboard or `runelay skills add` in the CLI.
- The memory search has a filter for types and pinned entries. The Context sidebar has direct links to Memories and Skills.

### Dashboard

- A connection's own page has a delete button next to Test and Reconnect, with the same confirmation as the connections list. Before, a connection could only be removed from the list.

### Catalog

- "Add another account" in an installed OAuth connector's menu creates a second connection for the same service under a name you choose (for example `calendar_work`) and opens its sign-in. You can also start from an existing connection’s details. Each connection has its own OAuth credentials and tool prefix, and Google prompts you to choose an account.

## v0.6.6

### Memory and skills

- The Memories page has a graph view, like Obsidian's: each memory is a node and every `[[slug]]` link is an edge, so clusters and orphan memories show at a glance. It is built from the new `GET /v1/memories/graph` endpoint.

## v0.6.5

### Memory and skills

- Agents without a global rules file, such as Cursor, now save a memory with `write_memory` as soon as the user asks them to remember something, instead of only acknowledging it. The MCP tool descriptions and server instructions tell every agent to do this.

## v0.6.4

### CLI

- `runelay setup` connects every agent on the machine in one command: it logs in, registers the runelay MCP, writes the global instructions and imports native memory.
- `runelay doctor` checks each agent's setup and says what to fix. `runelay home` opens an interactive menu, and `runelay sponsor` shows how to support the project.
- Every agent gets its own API key, so access can be seen and revoked per agent. Servers older than this release fall back to the shared key.
- For every agent, setup turns off native memory, installs the global instructions and approves only runelay's tools. Imported native memory files are archived.

### Memory and skills

- Agents write skills with `write_skill`, import many memories at once with `import_memory`, and `write_memory` points out similar memories so duplicates get updated instead of created.

### Connections

- OAuth goes through a relay that publishes a client ID metadata document (CIMD), so servers that only accept CIMD, such as Vercel, now connect.
- Asana, HubSpot and Box are no longer in the catalog.

### Panel

- Setup is now a per-agent onboarding: a checklist, desktop or manual setup, a success screen, and the MCP endpoint ready to copy.

### Desktop app

- The desktop app bundles the CLI and syncs skills locally, so connecting agents needs no terminal.
- On macOS the menu bar icon is the runelay mark on its own, the same size as the other icons there and readable on light and dark bars. It used to be the whole app icon shrunk to 18 points, which left the mark tiny.

### Site and docs

- The site's setup pages and CLI previews show the new onboarding, and the agent and integration guides are updated. runelay.com/cli serves the installer from the latest release.

## v0.6.3

### Catalog

- Doop (OAuth) is in the catalog: a design canvas where agents build screens as real HTML and CSS and you review and approve them.

### Desktop app

- The desktop app tells you when a new version is out, also when it is pointed at a remote server. It checks on open and every six hours, downloads the installer for your system into Downloads and opens it. "Buscar atualizações…" in the app and tray menus checks on demand, and a version can be skipped.
- "Open when the computer starts" also works when the app is pointed at a remote server. With it on, the app opens hidden in the tray and closing the window keeps it there; with it off, nothing changes for remote servers.

### Panel

- Connections that use your own OAuth client can list the scopes to ask for, one per line, instead of every scope the server advertises. For Gmail that means you can leave out full mailbox access and delete. Changing the scopes asks you to log in again.

## v0.6.2

### Desktop app

- The desktop app can open when the computer starts (hidden, straight to the tray) and keeps running in the tray when the window is closed, so agents always reach the local MCP endpoint. Toggle it in the first setup step or in Settings > Server.

## v0.6.1

### Catalog

- Conty (OAuth) is the featured connector, highlighted at the top of the catalog: agents run creator campaigns from the brief to the sales report.
- Firecrawl (API key) is in the catalog: web search, scraping and site crawling for every agent.

### Connections

- Google Calendar, Docs, Sheets and Slides now use Google's REST APIs with runelay's own tools. Google's MCP servers for those services require enrollment in the Google Workspace Developer Preview Program.
- Google Calendar: `calendar_list_calendars`, `calendar_list_events`, `calendar_create_event` and `calendar_delete_event`.
- Google Docs: `docs_read_document` and `docs_append_text`, next to `docs_create_document`.
- Google Sheets: `sheets_get_values`, `sheets_update_values` and `sheets_append_rows`, next to `sheets_create_spreadsheet`.
- Google Slides: `slides_read_presentation` and `slides_add_slide`, next to `slides_create_presentation`.
- The first sign-in of each Google connector asks only for that service's scopes.

### Fixes

- The panel no longer crashes on unknown Google services.

## v0.6.0

### Connections

- Google is one connector per service, each a one-click login through the hosted OAuth broker (`auth.runelay.com`) that asks only for its own scopes plus `openid`, `email` and `profile`.
- Google Calendar (`calendar`, `calendar.events`): list calendars and events, create, update and delete events, suggest times.
- Gmail (`gmail.send`): send an email with to, subject, body and cc. It can't read mail.
- Google Drive (`drive.file`): create a text file and list the files runelay created.
- Google Docs (`documents`, `drive.file`): create a doc, read and edit docs.
- Google Sheets (`spreadsheets`, `drive.file`): create a spreadsheet with rows, read and edit values.
- Google Slides (`presentations`, `drive.file`): create a deck with slides of text, read and edit decks.
- Google Forms (`forms.body`, `drive.file`): create a form and add text, paragraph, choice and scale questions.
- Google Meet (`meetings.space.created`): create a meeting space and return its link.
- Agents call them as `<connection>.<service>_<tool>` (for example `gmail.gmail_send_email`), plus `account_whoami` on each. Restricted scopes, such as reading Gmail or full Drive access, are not requested.
- GitHub signs in with one click through the broker (scopes `repo` and `read:user`). Its tokens expire and are refreshed automatically. Pasting a token still works.

### Panel

- Remote MCP connections can use your own OAuth client: paste a Client ID and, if the service gives one, a Client secret when adding or editing a connection. This is the way in for services without automatic client registration, such as Google. The secret is stored encrypted and never sent back to the panel.

### Broker

- The broker supports GitHub at `/github/callback` and `/github/token`.
- `auth.runelay.com/` redirects to runelay.com.
- Self-hosters running their own broker set `RUNELAY_GITHUB_CLIENT_ID` next to `RUNELAY_OAUTH_BROKER_URL` and `RUNELAY_GOOGLE_CLIENT_ID`.

### Fixes

- runelay's Google client ID is the default. v0.5.0 shipped a placeholder, so Google login failed unless `RUNELAY_GOOGLE_CLIENT_ID` was set.
- Google Calendar no longer asks for `calendar.calendarlist.readonly`.

## v0.5.0

### Connections

- Google Calendar, Google Docs and Google Sheets are in the catalog. They sign in with one click through runelay's hosted OAuth broker, with no Google Cloud project to set up. Each asks only for the scopes it needs, and the connection keeps a refresh token so it doesn't drop after an hour.
- OAuth broker (served at `auth.runelay.com`): a stateless Cloudflare Worker that holds runelay's registered OAuth apps for providers without dynamic client registration. It relays the login back to your instance and adds the client secret to token requests; it stores and logs nothing. Logins going to a remote instance show a confirmation page naming the destination, PKCE is required, only known parameters are forwarded, and requests are rate limited per IP. Run your own with `RUNELAY_OAUTH_BROKER_URL` and `RUNELAY_GOOGLE_CLIENT_ID`.

### Site

- Privacy Policy and Terms pages at `/privacy/` and `/terms/`, in English and Portuguese.

## v0.4.3

### Panel

- Settings: new Organization page to rename the organization, set its image and delete it. Deleting removes its connections, API keys, memories and skills, and is refused while it is your only organization or a member has no other one.
- Connections can be renamed from their detail page. The login, the config and the call history move to the new name; agents see the tools under the new prefix.

### Catalog

- Cloudflare (full account API, next to Cloudflare Docs) and Buffer (API key) are in the catalog.

### Docs

- Every docs page has its own share image.

## v0.4.2

### Panel

- Adding a remote MCP now detects how it signs in. OAuth servers (Figma, Linear, GitHub Copilot) say the login opens on save and hide the Headers field; servers that need a key say so.
- "☕ Support the project" in the profile menu and on the setup celebration, opening GitHub Sponsors.

### API

- `POST /v1/sources/detect-auth`: classifies a remote MCP as `oauth`, `header`, `none` or `unknown` from its `WWW-Authenticate` challenge or OAuth protected resource metadata.
- Imported OAuth accounts accept a `clientSecret` and `scope` up to 20,000 characters, so `runelay migrate` no longer fails with "Too big: expected string to have <=2000 characters".
- CLI login codes are drawn with `crypto.randomInt`.

### CLI

- `runelay open` opens the dashboard in the browser.

### Install

- When Docker has no free address pools, the installer explains how to recover (`docker network prune -f`) instead of stopping with the raw error.

### Docs

- New docs site at [docs.runelay.com](https://docs.runelay.com): quickstart, self-hosting, CLI, integrations, migrate guides, troubleshooting, FAQ and more.

## v0.4.1

- Dashboard lists (top connectors, most used tools, recent skills and memories) stop growing and scroll inside their card.
- The collapsed side panel no longer shows a sliver of its content next to the rail.

## v0.4.0

### Panel

- New Activity page: every call your agents made through runelay, live. Stats for the last 7 days, filters by agent, connector and status, search, and a timeline grouped by day with each agent's logo, the connector, the tool, duration and time.
- Sidebar sections collapse like an accordion and remember their state.
- No more elastic overscroll on the page.
- Removed the "Soon" placeholders for Tools and organization Settings.

### API

- `GET /v1/activity/calls`: paginated tool calls with filters by agent key, connector, status and search, all on the server.

## v0.3.5

- `runelay pull` fetches skills in batches of 50 through a new `POST /v1/skills/export`, instead of one request per skill and per file. Pulling many new skills no longer hits the per-key rate limit and blocks the agents that share the key.

## v0.3.4

- Running `runelay migrate` again no longer touches connections that already work. Before, a second import could replace fresh tokens with stale ones from an agent, or reset a token header added in the panel, and the connection asked for login again.

## v0.3.3

- The Docker image is about 4x smaller: a two-stage build ships one compiled server binary, the panel and a minimal Debian, with no Node or `node_modules`. Download drops from about 278 MB to about 66 MB, and idle RAM from about 86 MiB to about 52 MiB in our test.
- The image no longer includes Node, so local MCP servers launched with `npx` need the desktop app or a custom image.
- Site: `/benchmark` page comparing runelay and Executor, and a Benchmark link in the navigation.

## v0.3.2

### Desktop app

- First open asks where runelay runs: on this computer or on a server you already have. Pick a card, press Continue, and a short confirmation plays before the panel opens.
- Keep several servers and switch between them from Settings or the Server menu. Adding a server checks that the URL answers as runelay first.
- If a remote server is down, the app offers to retry or go back to this computer.

### Settings

- New Settings area with its own navigation: Server, Profile, Preferences and About.
- Server shows the address, status, version and the MCP endpoint for agents.
- Change your name inline and upload or remove a profile photo.
- Sounds, theme and language live in Preferences.
- About links to the GitHub repository and, in the browser, to the desktop download.

### Language

- The whole panel is available in Portuguese and English, with dates and numbers following the chosen language.
- Switching language or theme plays a short page transition.

### Panel

- Removing a memory, API key or connection asks for confirmation in a popover next to the button. Signing out asks too.
- An empty overview shows a blurred preview of the charts instead of a bare message.
- Charts use the runelay colors.

## v0.3.1

### Overview

- Calls to memories, skills, context search, tool search and the connection list now count as activity, so the overview no longer stays on "Nenhuma chamada ainda" for agents that mostly read context.
- New charts: daily activity split into connectors and context, usage by type, top connectors with their logos, recent skills and recent memories, and a 30-day error strip.
- One tooltip per chart that follows the hovered bar or segment.
- KPI numbers roll into place when the page opens.

## v0.3.0

### Desktop app

- runelay as a desktop app for Mac (Apple silicon and Intel), Windows and Linux (AppImage, x64 and arm64). It runs the whole server on `127.0.0.1:4312`, no Docker needed, and opens the first-account screen on its own.
- The secret lives in the system keychain (Keychain, DPAPI or the Linux keyring) when one is available. Links to other sites open in the browser.
- Local MCP servers by command are on in the app, since it runs on your own machine.
- In the app, the update button opens the download page instead of the Docker command.

### Server

- The server compiles to a single binary with the QuickJS sandbox embedded, so `execute` works outside Docker too.

### Site

- `bot.runelay.com/download` lists every platform with its download buttons and the latest version.

## v0.2.2

- A small gap between the rail and the page when the side panel is collapsed.
- New releases show up in the panel within 10 minutes instead of an hour.

## v0.2.1

- Connectors that sign in with a token (GitHub) ask for it in a dialog, on install and on the installed card, instead of opening a browser login that cannot work.
- After a browser login, the login tab tells the panel it is done and closes itself, and the panel refreshes on its own.
- A repeated OAuth callback no longer wipes the tokens of a connection that just connected, and no longer shows a stale "login failed" next to a green connection.
- A provider that only lets approved apps sign in now gets a clear message instead of a raw 403. Figma and Intercom left the catalog for that reason.
- The catalog refreshes connection status after an install.

## v0.2.0

### Panel

- Update button in the rail when a new release is out, with the release notes and a confirmation before updating. The page reloads by itself on the new version.
- Current version shown in the account menu.
- Hide the names of memories and skills with one click, with an animated mask.

### Server

- One-click update for owners and admins through an optional `updater` service (Watchtower) in `compose.yaml`. The installer generates `RUNELAY_UPDATER_TOKEN`.
- `GET /v1/system/version` reports the current and latest release, checked against GitHub at most once an hour.

## v0.1.2

- The project lives at `github.com/Andsu-dev/runelay` again, and the Docker image is back at the public `ghcr.io/andsu-dev/runelay`.
- The `execute` sandbox releases its host handles when setup fails before the code runs.
- CI with tests on every pull request, Dependabot and community health files.
- Includes everything from v0.1.1: first-access setup screen and the guided setup as the first screen after signing in.

## v0.1.1

- First access: a fresh server opens a "Configurar este runelay" screen that asks for the setup token (or the whole link) instead of a plain sign-in.
- After signing in, the guided setup is the first screen until it is complete.
- Docker image and links now live under the `runelay` GitHub organization: `ghcr.io/andsu-dev/runelay`.
- Short install URLs: `curl -fsSL bot.runelay.com/install | sh` and `curl -fsSL bot.runelay.com/cli | sh`.

## v0.1.0

First public version of runelay: one MCP endpoint for every account, skill and memory your agents use. Open source and self-hosted.

### Install

```sh
# server, on any machine with Docker
curl -fsSL https://github.com/Andsu-dev/runelay/releases/latest/download/install.sh | sh

# CLI, on your computer
curl -fsSL https://github.com/Andsu-dev/runelay/releases/latest/download/install-cli.sh | sh
runelay migrate
```

### Gateway

- MCP endpoint at `/v1/mcp` with nine tools: `list_connections`, `search_tools`, `call_tool`, `execute`, `search_context`, `read_memory`, `write_memory`, `read_skill`, `read_skill_file`.
- `execute` chains tools in JavaScript inside a QuickJS WebAssembly sandbox: fresh per run, no filesystem, network, process or timers, 32 MB of memory and CPU and wall-clock limits.
- Connections: remote MCP with OAuth (dynamic client registration and PKCE), local MCP by command, and OpenAPI specs turned into tools.
- Catalog with ~25 curated MCP servers (Linear, GitHub, Notion, Figma, Vercel, Supabase, Sentry, Stripe and more), installed in one click.

### Context

- Skills (`SKILL.md` with files) and memory (`[[linked]]` notes) per organization, with full-text search, versions, backlinks and a health report (stale, broken links, isolated).
- Context routing: a short brief (pinned rules and an index) synced into `CLAUDE.md` and `AGENTS.md`, the rest fetched on demand through MCP. Agents write new facts back with `write_memory`.

### CLI

- `runelay login` finds your server (`~/runelay/.env` or `localhost:4312`) or asks for the URL, then authorizes in the browser with a code. No keys to paste.
- `runelay migrate` brings MCP servers, memories, skills and instructions from Claude Code, Codex, Cursor, Grok, Gemini and OpenCode in one command. Accounts already logged in on the machine (Grok, Codex and Claude Code credentials) arrive connected; the rest go to a reconnect queue in the panel.
- `status`, `push`, `pull` (brief plus skills materialized into each agent's folder), `sync`, `connect` (registers runelay in every client), `import` and `logout`.
- Single binaries for macOS (arm64, x64) and Linux (x64, arm64).

### Panel

- Organizations with their own connections, skills, memory and API keys.
- Overview with call metrics, connectors catalog and installed list, skills, memory, API keys with a per-key activity timeline, guided setup with a progress timeline, and a reconnect queue that walks through every pending login.
- Monochrome interface with light and dark themes, motion and optional 8-bit sound feedback.

### Security

- First account requires a one-time setup token (printed by the installer and in the server log); signups close afterwards.
- Connection configs, OAuth tokens and recoverable API keys encrypted with AES-256-GCM.
- Agents never see credentials: API key requests and `list_connections` get headers and env values hidden.
- Agents cannot pin memories, so a prompt-injected agent cannot plant instructions for every other agent.
- Local commands are off by default (`RUNELAY_ENABLE_STDIO`) and, when on, only owners and admins can create them, with a minimal environment.
- Private, loopback, link-local and tailnet addresses blocked on every outgoing request and redirect (SSRF and DNS rebinding).
- Rate limit per API key and an audit log of every request a key makes.
- Docker image runs as an unprivileged user with read-only application code.

### Distribution

- Docker image `ghcr.io/andsu-dev/runelay` for `linux/amd64` and `linux/arm64`.
- `install.sh` for the server and `install-cli.sh` for the CLI attached to every release.
