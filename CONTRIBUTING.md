# Contributing

Thanks for helping with runelay.

## Setup

```sh
bun install
cp .env.example .env          # PUBLIC_URL=http://localhost:5173 for dev
bun run seed                  # demo user, organization, connections and an API key
bun run dev                   # API on :4312, panel on :5173
```

## Before opening a PR

```sh
bun run check       # biome format + lint
bun run typecheck
bun test
```

CI selects checks by changed paths. Shared packages, dependency manifests, the lockfile and CI setup changes trigger both app typechecks. Catalog data runs through the API tests. Desktop changes run the desktop suite.

For a focused check in a fresh worktree, use the commands for the area you are changing.

| Area | Install from the root | Check |
| --- | --- | --- |
| Lint | `bun install --frozen-lockfile --filter '!@runelay/*'` | `bunx biome ci .` |
| API tests | `bun install --frozen-lockfile --filter @runelay/api` | `cd apps/api && bun run test` |
| Desktop tests | Bun and Node.js 24 | `cd desktop && bun test` |

After a full install, use `bun --filter @runelay/api typecheck` or `bun --filter @runelay/web typecheck` for a single app. Run `bun run typecheck` for shared changes.

## Pull requests

- One change per PR. Open an issue first for anything large.
- Branch names: `feat/...`, `fix/...`, `refactor/...`, `chore/...`, `docs/...`.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org): `feat(api): add tool approval policies`.
- Add a test when you fix a bug or add logic with branches.
- User-facing changes get a line in `CHANGELOG.md`.

## Security

Never open a public issue for a vulnerability. See [SECURITY.md](SECURITY.md).
