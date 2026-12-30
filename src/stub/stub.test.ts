import { expect, test } from "bun:test";

import { piAgent, type Task } from "../agent/agent";
import { TESTS_TO_RUN } from "../generate/generate";
import { tempDir } from "../../tests/unit/helpers";
import { EVAL_ENV, inEval, promptOf, stubbed, stubReply } from "./stub";

// spec: cli-test-test-1.17.1
test("gg runs in an eval when GG_EVAL is set to something", () => {
  expect(EVAL_ENV).toBe("GG_EVAL");
  expect(inEval({ GG_EVAL: "1" })).toBe(true);
  expect(inEval({ GG_EVAL: "" })).toBe(false);
  expect(inEval({})).toBe(false);
});

// spec: cli-test-test-1.17.1
test("the stubbed model answers each of gg's skills as simply as it can", () => {
  expect(stubReply("Grade an eval of the project")).toBe("passed");
  expect(stubReply(`# generate\n\n${TESTS_TO_RUN}\n\nall`)).toStartWith("Generate: success. ");
  expect(stubReply("# plan\n\ncheck the specs")).toBe("[]");
  expect(stubReply("say hi")).toBe("done");
});

// spec: cli-test-test-1.17.1, cli-apply-apply-1.10.12
test("a stubbed agent thinks with the stubbed model, never the one it is given", async () => {
  const task: Task = { cwd: tempDir(), prompt: "Grade an eval of the project", model: "nope/nope", agentDir: tempDir(), protects: [] };
  const seen: string[] = [];
  const done = await stubbed(piAgent)(task, { thinking: () => {}, tool: () => {}, says: (text) => seen.push(text) });
  expect(done.failure).toBeUndefined();
  expect(done.output).toBe("passed");
  expect(seen).toEqual(["passed"]);
  const blocks = await stubbed(piAgent)({ ...task, prompt: "# plan\n" }, { thinking: () => {}, tool: () => {}, says: () => {} });
  expect(blocks.output).toBe("[]");
});

test("the prompt of a request is the text of its first message", () => {
  expect(promptOf(JSON.stringify({ messages: [{ content: "hi" }] }))).toBe("hi");
  expect(promptOf(JSON.stringify({ messages: [{ content: [{ text: "a" }, { type: "image" }, { text: "b" }] }] }))).toBe("ab");
  expect(promptOf(JSON.stringify({ messages: [{ content: 1 }] }))).toBe("");
  expect(promptOf("{}")).toBe("");
});
