import { expect, test } from "bun:test";
import { join } from "node:path";

const fixture = join(import.meta.dir, "fixtures", "watch-skills.mjs");

test.skipIf(process.platform !== "linux")(
  "linux watches nested folders under Node with one watch per folder",
  () => {
    const { stdout, stderr, exitCode } = Bun.spawnSync(["node", fixture]);
    expect(stderr.toString()).toBe("");
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout.toString())).toEqual({
      results: {
        nestedEdit: ["foo"],
        createTree: ["bar"],
        editInNewTree: ["bar"],
        renameFolder: ["bar"],
        editAfterRename: ["bar"],
        moveAcrossSkills: ["bar", "foo"],
        editAfterMove: ["foo"],
        newSkill: ["baz"],
        editInNewSkill: ["baz"],
        renameSkill: ["baz", "qux"],
        editInRenamedSkill: ["qux"],
        ignored: [],
        linkCreated: ["qux"],
        editBehindNewLink: [],
        removeTree: ["foo"],
        closed: [],
        newSkillPastLimit: ["late"],
        editPastLimit: ["late"],
      },
      initialWatches: 5,
      finalWatches: 7,
      closedWatches: 0,
      crowdedWatches: 1_000,
      logs: 1,
    });
  },
  30_000,
);
