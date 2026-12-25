<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.svg" />
  <img src=".github/assets/banner-light.svg" alt="runelay: all your agents, one brain" width="100%" />
</picture>

<p align="center">
  <img alt="FSL-1.1-MIT" src="https://img.shields.io/badge/license-FSL--1.1--MIT-f0a050?style=flat-square" />
  <img alt="self-hosted" src="https://img.shields.io/badge/self--hosted-docker-2496ED?style=flat-square&logo=docker&logoColor=white" />
  <img alt="MCP" src="https://img.shields.io/badge/protocol-MCP-7c5cff?style=flat-square" />
  <img alt="Bun" src="https://img.shields.io/badge/runtime-bun-fbf0df?style=flat-square&logo=bun&logoColor=black" />
  <img alt="SQLite" src="https://img.shields.io/badge/db-sqlite-0f80cc?style=flat-square&logo=sqlite&logoColor=white" />
</p>

<p align="center">
  <a href="https://glama.ai/mcp/servers/Andsu-dev/runelay"><img alt="Andsu-dev/runelay MCP server" src="https://glama.ai/mcp/servers/Andsu-dev/runelay/badges/score.svg" /></a>
</p>

<p align="center"><a href="https://runelay.com">runelay.com</a></p>

<p align="center">
  Connect Linear, GitHub and Notion <b>once</b>. Bring the skills and memories you already have.<br />
  Claude Code, Codex, Cursor, Antigravity and Grokbot all see the same tools and the same context, from <b>your</b> server.
</p>

<p align="center">
  <a href="#-download"><b>Download</b></a> ·
  <a href="https://docs.runelay.com"><b>Docs</b></a> ·
  <a href="https://x.com/andersonbrdev"><b>Follow the build</b></a> ·
  <a href="https://github.com/sponsors/Andsu-dev"><b>☕ Sponsor</b></a>
</p>

<br />

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/dark-overview.webp" />
    <img src=".github/assets/light-overview.webp" alt="runelay dashboard: connected accounts, tool calls per agent and recent activity" width="960" />
  </picture>
</p>

## ✨ Why

Every agent lives on its own island. You log into Linear four times, copy the same skill to four folders, and teach Claude a rule that Codex never hears about.

runelay is the bridge: **one MCP endpoint, on your server**, in front of every account, skill and memory. It runs no model. Your agent thinks; runelay is where it finds tools and context.

## 🎬 Features

<table>
<tr>
<td width="45%">
<h3>Connect once, every agent gets it</h3>
<p>Search the catalog and install a connector with one click. Public ones are ready right away, the rest ask for an OAuth sign-in once. Every agent in the organization sees its tools.</p>
<p><a href="https://docs.runelay.com/connections/">Docs →</a></p>
</td>
<td><img src=".github/assets/features/catalog.webp" alt="Searching the catalog for Hugging Face and installing it with one click" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>Memory your agents share</h3>
<p>Notes linked with <code>[[slug]]</code>, versioned and checked for broken links or isolated notes. Switch to the graph to see how they connect.</p>
<p><a href="https://docs.runelay.com/memories-and-skills/">Docs →</a></p>
</td>
<td><img src=".github/assets/features/memory.webp" alt="The memory list switching to the graph view of linked notes" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>Skills that travel</h3>
<p>Your <code>SKILL.md</code> folders in one place. Turn a skill off without deleting it, open it to read or edit the instructions.</p>
<p><a href="https://docs.runelay.com/memories-and-skills/#skills">Docs →</a></p>
</td>
<td><img src=".github/assets/features/skills.webp" alt="Turning a skill off and on, then opening its SKILL.md" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>One key per agent</h3>
<p>Create a key for each agent and get its config ready to paste for Claude Code, Codex, Grok and Cursor. Revoke one without touching the others.</p>
<p><a href="https://docs.runelay.com/connect-agents/">Docs →</a></p>
</td>
<td><img src=".github/assets/features/keys.webp" alt="Creating an API key for Grok and showing the config for each agent" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>See what your agents use</h3>
<p>Calls, error rate and daily activity on the overview. The activity log shows every tool call, live, filtered by agent or connector.</p>
<p><a href="https://docs.runelay.com/security/#abuse-and-visibility">Docs →</a></p>
</td>
<td><img src=".github/assets/features/usage.webp" alt="The overview charts, then the activity log filtered by the Codex agent" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>Hook up every agent in one command</h3>
<p>The setup guide gives you one command that installs the CLI, signs in through the browser and wires every agent on the computer. Each one gets a check when it is using runelay.</p>
<p><a href="https://docs.runelay.com/cli/#setup">Docs →</a></p>
</td>
<td><img src=".github/assets/features/setup.webp" alt="The setup guide with the one-line command and a check for each connected agent" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>Built for teams</h3>
<p>Invite people with a link and give each one a role, built in or your own, that applies to the panel and to the agents. Choose what the team shares, what stays private and which roles see each memory folder.</p>
</td>
<td><img src=".github/assets/features/teams.webp" alt="Creating an invite link for an Engineer, then editing the permissions of the Engineer role" width="100%" /></td>
</tr>
</table>

## 📦 Download

Self-hosted is free, with every feature unlocked and no license key. With Docker:

```sh
curl -fsSL runelay.com/install | sh
```

Or the desktop app, no Docker needed: [Mac (Apple silicon)](https://runelay.com/download/mac), [Mac (Intel)](https://runelay.com/download/mac-intel), [Windows](https://runelay.com/download/windows) or [Linux](https://runelay.com/download/linux) ([arm64](https://runelay.com/download/linux-arm)).

### CLI

The `runelay` CLI connects the agents on your computer (Claude Code, Codex, Cursor and others) to any runelay server, self-hosted or [runelay cloud](https://runelay.cloud). It ships on npm as [`runelay`](https://www.npmjs.com/package/runelay) and needs Node.js 18 or newer. The right binary for macOS (Apple silicon and Intel), Linux (x64 and arm64) or Windows (x64) comes with it.

Run it without installing:

```sh
npx -y runelay setup https://your-runelay-server
```

Or install it once and use `runelay` from anywhere:

```sh
npm install -g runelay
runelay setup https://your-runelay-server
```

Update with `npm install -g runelay@latest`.

## 📊 Telemetry

Each self-hosted runelay sends one anonymous ping to `https://runelay.cloud/v1/telemetry/ping` about a minute after it starts and then every 24 hours. The body is exactly:

```json
{ "instanceId": "random UUID made once on this server", "version": "1.2.3", "platform": "docker", "os": "linux", "arch": "x64" }
```

`platform` is `docker`, `desktop` or `bun`. runelay cloud derives an approximate country and city from the request. Nothing else is sent in the ping: no emails, names, hostnames, URLs, or counts of users, memories or connections. runelay cloud itself never sends it.

Turn it off in any of three ways:

- Settings → Server → "Send anonymous usage statistics" (only the person who runs the server can change it)
- `RUNELAY_TELEMETRY=0`
- `DO_NOT_TRACK=1`

`RUNELAY_TELEMETRY_URL` points the ping somewhere else.

Separately, the server reads the list of community connectors from `https://runelay.cloud/v1/catalog/community` when it starts and when someone opens the catalog, at most every 10 minutes. It is a plain `GET` with no identifier. The last list is kept for offline use. `RUNELAY_COMMUNITY_CATALOG=0` turns it off and leaves the connectors that shipped with the version.

## 📖 Docs

Setup, agents, CLI, security and everything else: **[docs.runelay.com](https://docs.runelay.com)**.

## ☕ Sponsor

runelay is source-available under FSL-1.1-MIT and built by one person. If it saves you time, sponsoring it on GitHub keeps it alive: [github.com/sponsors/Andsu-dev](https://github.com/sponsors/Andsu-dev).

<br />

<p align="center">
  FSL-1.1-MIT · made by <a href="https://x.com/andersonbrdev"><b>@andersonbrdev</b></a> · <a href="https://runelay.com">runelay.com</a>. Follow the build on X.
</p>
