// Tests that a pi with another config folder name gets the inner log in that folder instead of .pi.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

(globalThis as any).__piConfigDir = ".acme";
const { executor: pipelineExecutor } = await import("../index.ts");
const PIPELINER = path.resolve(import.meta.dirname, "..", "..", "pipeliner");
const { registerExecutor } = await import(path.join(PIPELINER, "executor", "registry.ts"));
const { executePipeline } = await import(path.join(PIPELINER, "executor", "executor.ts"));
const { parsePipeline, validatePipeline } = await import(path.join(PIPELINER, "pipeline", "parser.ts"));

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) { console.log(`  PASS: ${message}`); passed++;
  } else { console.error(`  FAIL: ${message}`); failed++; }
}

registerExecutor({ type: "echo", execute: async (step: any) => ({ stepId: step.id, output: "x", timestamp: Date.now() }) }, "global");
registerExecutor(pipelineExecutor, "global");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pipeline-config-folder-"));
const home = process.env.HOME;
const agentDir = process.env.PI_CODING_AGENT_DIR;
process.env.HOME = path.join(root, "home");
delete process.env.PI_CODING_AGENT_DIR;
process.chdir(root);

const logs = path.join(".acme", "logs");
const outer = path.join(root, ".acme", "pipelines", "outer.json");
fs.mkdirSync(path.dirname(outer), { recursive: true });
fs.writeFileSync(path.join(path.dirname(outer), "inner.json"), JSON.stringify([{ id: "say", type: "echo" }]));
fs.writeFileSync(outer, JSON.stringify([{ id: "run", type: "pipeline", name: "inner", prompt: "" }]));

const logged = async (folder: string) => {
  const { pipeline } = parsePipeline(fs.readFileSync(outer, "utf8"));
  validatePipeline(pipeline, outer);
  const result = await executePipeline(pipeline, "", outer, { isDebug: false, ui: { notify() {}, setStatus() {}, setWorkingMessage() {} } });
  const logPath = result.steps[0]?.logPath ?? "";
  return path.dirname(logPath) === folder && fs.existsSync(logPath) && !fs.existsSync(".pi");
};

try {
  assert(await logged(logs), "log goes to the renamed config folder");

  fs.rmSync(logs, { recursive: true, force: true });
  fs.writeFileSync(logs, "");
  assert(await logged(path.join(root, "home", ".acme", "agent")), "log goes to the renamed home folder when the log folder is a file");
} finally {
  if (home === undefined) delete process.env.HOME; else process.env.HOME = home;
  if (agentDir !== undefined) process.env.PI_CODING_AGENT_DIR = agentDir;
  process.chdir(os.tmpdir());
  fs.rmSync(root, { recursive: true, force: true });
}

console.log(`\nResults: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
