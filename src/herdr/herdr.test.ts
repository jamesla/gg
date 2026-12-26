import { expect, test } from "bun:test";
import { join } from "node:path";

import { fakeHerdr, tempDir } from "../../tests/unit/helpers";
import { herdr, reportArgs, state, type Status, working } from "./herdr";

test("gg reports working as working and done as idle, which herdr shows as done", () => {
  expect(state("working")).toBe("working");
  expect(state("done")).toBe("idle");
  expect(reportArgs("w1:p1", "done", 7)).toEqual(["pane", "report-agent", "w1:p1", "--source", "gg", "--agent", "gg", "--state", "idle", "--seq", "7"]);
});

test("in herdr, each status is reported to the pane gg runs in with herdr's cli, numbered higher each time", () => {
  const fake = fakeHerdr();
  const notify = herdr(fake.env, () => 5);
  notify("working");
  notify("done");
  expect(fake.calls()).toEqual([
    "pane report-agent w1:p1 --source gg --agent gg --state working --seq 5",
    "pane report-agent w1:p1 --source gg --agent gg --state idle --seq 6",
  ]);
});

test("outside herdr, nothing is reported", () => {
  const fake = fakeHerdr();
  herdr({})("working");
  herdr({ ...fake.env, HERDR_ENV: "" })("working");
  herdr({ ...fake.env, HERDR_ENV: "0" })("working");
  herdr({ ...fake.env, HERDR_PANE_ID: "" })("working");
  expect(fake.calls()).toEqual([]);
  herdr({ HERDR_ENV: "1", HERDR_PANE_ID: "w1:p1" })("working");
});

test("a herdr that cannot be run is left alone", () => {
  const env = { HERDR_ENV: "1", HERDR_PANE_ID: "w1:p1", HERDR_BIN_PATH: join(tempDir(), "missing") };
  expect(() => herdr(env)("working")).not.toThrow();
});

test("working reports working while the work runs and done once it has, even when it fails", async () => {
  const told: Status[] = [];
  const notify = (status: Status) => void told.push(status);
  expect(await working(notify, async () => (told.push("working"), 7))).toBe(7);
  expect(told).toEqual(["working", "working", "done"]);
  told.length = 0;
  await expect(working(notify, async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
  expect(told).toEqual(["working", "done"]);
});
