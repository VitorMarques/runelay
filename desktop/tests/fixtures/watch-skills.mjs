import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { watchDirectory } from "../../skills-sync.js";

const SETTLE_MS = 300;
const base = realpathSync(mkdtempSync(join(tmpdir(), "runelay-watch-")));
const root = join(base, "skills");
const outside = join(base, "outside");
const at = (...parts) => join(root, ...parts);
const countWatches = () =>
  readdirSync("/proc/self/fdinfo")
    .map((fd) => {
      try {
        return readFileSync(`/proc/self/fdinfo/${fd}`, "utf8").match(/^inotify /gm)?.length ?? 0;
      } catch {
        return 0;
      }
    })
    .reduce((total, count) => total + count, 0);

for (const path of ["foo/docs/deep", "foo/node_modules/lib", "foo/.git/objects", "bar"])
  mkdirSync(at(path), { recursive: true });
mkdirSync(outside);
for (let index = 0; index < 50; index += 1) writeFileSync(at("foo", "docs", `${index}.md`), "x");
symlinkSync(outside, at("foo", "link"));
await sleep(SETTLE_MS);

const seen = new Set();
const logs = [];
const observe = (directory) =>
  watchDirectory(
    directory,
    (name) => seen.add(name),
    (message) => logs.push(message),
  );
const watcher = observe(root);
await sleep(SETTLE_MS);

const results = {};
const step = async (name, action) => {
  seen.clear();
  action();
  await sleep(SETTLE_MS);
  results[name] = [...seen].sort();
};

const initialWatches = countWatches();
await step("nestedEdit", () => writeFileSync(at("foo/docs/deep/a.md"), "1"));
await step("createTree", () => mkdirSync(at("bar/new/inner"), { recursive: true }));
await step("editInNewTree", () => writeFileSync(at("bar/new/inner/a.md"), "1"));
await step("renameFolder", () => renameSync(at("bar/new"), at("bar/renamed")));
await step("editAfterRename", () => writeFileSync(at("bar/renamed/inner/a.md"), "2"));
await step("moveAcrossSkills", () => renameSync(at("bar/renamed"), at("foo/moved")));
await step("editAfterMove", () => writeFileSync(at("foo/moved/inner/a.md"), "3"));
await step("newSkill", () => mkdirSync(at("baz/docs"), { recursive: true }));
await step("editInNewSkill", () => writeFileSync(at("baz/docs/a.md"), "1"));
await step("renameSkill", () => renameSync(at("baz"), at("qux")));
await step("editInRenamedSkill", () => writeFileSync(at("qux/docs/a.md"), "2"));
await step("ignored", () => {
  writeFileSync(at("foo/node_modules/lib/a.js"), "1");
  writeFileSync(at("foo/.git/objects/a"), "1");
  writeFileSync(join(outside, "a.md"), "1");
});
await step("linkCreated", () => symlinkSync(outside, at("qux/link")));
await step("editBehindNewLink", () => writeFileSync(join(outside, "b.md"), "1"));
await step("removeTree", () => rmSync(at("foo/moved"), { recursive: true }));
const finalWatches = countWatches();
watcher.close();
await step("closed", () => writeFileSync(at("foo/docs/deep/a.md"), "9"));
const closedWatches = countWatches();

const crowded = join(base, "crowded");
for (let index = 0; index < 1_010; index += 1) mkdirSync(join(crowded, "big", `${index}`), { recursive: true });
const crowdedWatcher = observe(crowded);
const crowdedWatches = countWatches();
await step("newSkillPastLimit", () => mkdirSync(join(crowded, "late")));
await step("editPastLimit", () => writeFileSync(join(crowded, "late", "SKILL.md"), "1"));
crowdedWatcher.close();
rmSync(base, { recursive: true, force: true });
console.log(
  JSON.stringify({ results, initialWatches, finalWatches, closedWatches, crowdedWatches, logs: logs.length }),
);
