import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { executor as pipelineExecutor, logFileName } from "../index.ts";

const PIPELINER = path.resolve(import.meta.dirname, "..", "..", "pipeliner");
const { registerExecutor } = await import(path.join(PIPELINER, "executor", "registry.ts"));
const { registerBuiltinExecutors } = await import(path.join(PIPELINER, "executor", "builtin", "index.ts"));
const { executePipeline } = await import(path.join(PIPELINER, "executor", "executor.ts"));
const { parsePipeline, validatePipeline } = await import(path.join(PIPELINER, "pipeline", "parser.ts"));
const { generateReport } = await import(path.join(PIPELINER, "reporter", "report.ts"));
const { initDebugLogger, resetDebugLogger, getLogPath, debugLog } = await import(path.join(PIPELINER, "debug-logger.ts"));

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) { console.log(`  PASS: ${message}`); passed++;
  } else { console.error(`  FAIL: ${message}`); failed++; }
}

const finished: string[] = [];
const echo = {
  type: "echo",
  async execute(step: any, ctx: any) {
    const text = ctx.helpers.resolveVariables(step.text, ctx.variables);
    if (step.delay) await new Promise((r) => setTimeout(r, step.delay));
    finished.push(text);
    if (step.fail) return { stepId: step.id, output: text, failed: true, failReason: `echo ${step.id} failed`, timestamp: Date.now() };
    return { stepId: step.id, output: text, timestamp: Date.now() };
  },
};

registerBuiltinExecutors();
registerExecutor(echo, "global");
registerExecutor(pipelineExecutor, "global");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pipeliner-pipeline-"));
fs.mkdirSync(path.join(root, ".pi", "pipelines"), { recursive: true });
fs.writeFileSync(path.join(root, ".git"), "");
process.chdir(root);

const write = (name: string, steps: any[]) => {
  const file = path.join(root, ".pi", "pipelines", `${name}.json`);
  fs.writeFileSync(file, JSON.stringify(steps));
  return file;
};
const debugCtx = () => ({ isDebug: false, ui: { notify() {}, setStatus() {}, setWorkingMessage() {} } });
const load = (file: string) => {
  const parsed = parsePipeline(fs.readFileSync(file, "utf8"));
  if (!parsed.success) return { parseError: parsed.error };
  return { pipeline: parsed.pipeline, validation: validatePipeline(parsed.pipeline, file) };
};
const run = async (file: string, prompt = "") => {
  const { pipeline } = load(file);
  return executePipeline(pipeline, prompt, file, debugCtx());
};

write("inner", [{ id: "say", type: "echo", text: "inner got {user:prompt}" }]);

console.log("validate");
{
  const noName = parsePipeline(JSON.stringify([{ id: "p", type: "pipeline", prompt: "x" }]));
  assert(!noName.success && noName.error === 'Pipeline step "p": name must be a non-empty string', "missing name rejected");
  const noPrompt = parsePipeline(JSON.stringify([{ id: "p", type: "pipeline", name: "inner" }]));
  assert(!noPrompt.success && noPrompt.error === 'Pipeline step "p": prompt must be a string', "missing prompt rejected");
  const inLoop = parsePipeline(JSON.stringify([{ id: "l", type: "loop", max: 1, outputEscapeCondition: { p: "x" }, children: [{ id: "p", type: "pipeline", name: "" , prompt: "" }] }]));
  assert(!inLoop.success && inLoop.error === 'Pipeline step "p" in loop "l": name must be a non-empty string', "loop child error names the loop");
}

console.log("\nresolve");
{
  const missing = load(write("missing", [{ id: "p", type: "pipeline", name: "nope", prompt: "" }]));
  assert(!missing.validation.success && missing.validation.errors[0].startsWith('Pipeline step "p": Pipeline file not found: nope.json'), "unknown pipeline reported");

  const self = load(write("self", [{ id: "p", type: "pipeline", name: "self", prompt: "" }]));
  assert(!self.validation.success && self.validation.errors[0] === 'Pipeline step "p": pipeline "self" runs itself', "pipeline running itself rejected");

  write("cycle_b", [{ id: "back", type: "pipeline", name: "cycle_a", prompt: "" }]);
  const cycle = load(write("cycle_a", [{ id: "to_b", type: "pipeline", name: "cycle_b", prompt: "" }]));
  assert(!cycle.validation.success && cycle.validation.errors[0] === 'Pipeline step "to_b": pipeline "cycle_b": Pipeline step "back": pipeline "cycle_a" runs itself', "indirect cycle rejected");

  write("broken", [{ id: "say", type: "pipeline", name: "inner", prompt: "{ghost:output}" }]);
  const broken = load(write("uses_broken", [{ id: "p", type: "pipeline", name: "broken", prompt: "" }]));
  assert(!broken.validation.success && broken.validation.errors[0] === 'Pipeline step "p": pipeline "broken": Unknown variable reference {ghost:output} in step "say"', "inner validation errors surfaced");

  write("unparsable", [{ id: "x", type: "nope" }]);
  const unparsable = load(write("uses_unparsable", [{ id: "p", type: "pipeline", name: "unparsable", prompt: "" }]));
  assert(!unparsable.validation.success && unparsable.validation.errors[0].startsWith('Pipeline step "p": pipeline "unparsable" parse failed: Invalid type in step "x": nope'), "inner parse error surfaced");

  const badVar = load(write("bad_var", [{ id: "p", type: "pipeline", name: "inner", prompt: "{ghost:output}" }]));
  assert(!badVar.validation.success && badVar.validation.errors.includes('Unknown variable reference {ghost:output} in step "p"'), "unknown variable in prompt reported");

  const twice = load(write("twice", [{ id: "a", type: "pipeline", name: "inner", prompt: "" }, { id: "b", type: "pipeline", name: "inner", prompt: "" }]));
  assert(twice.validation.success, "the same pipeline may run twice in sequence");
}

console.log("\nexecute");
{
  const outer = write("outer", [
    { id: "say", type: "echo", text: "outer" },
    { id: "run", type: "pipeline", name: "inner", prompt: "item {say:output}" },
    { id: "after", type: "echo", text: "after {run:output}" },
  ]);
  const result = await run(outer);
  const runResult = result.steps.find((s: any) => s.stepId === "run");
  assert(!result.failed, "outer pipeline completes");
  assert(/^Log: \.pi\/logs\/pipeliner-debug-.+-inner\.log$/.test(runResult.output), "output names the inner log file");
  const log = fs.readFileSync(path.join(root, runResult.logPath), "utf8");
  assert(log.includes("Pipeline: inner.json") && log.includes("Steps: 1 (say:echo)") && log.includes("User prompt: item outer\n"), "log starts with pipeline, steps and the resolved prompt");
  assert(log.includes("Variable set: say:output") && log.includes("inner got # Original user prompt\nitem outer\n"), "inner run gets the prompt as {user:prompt} and logs it");
  assert(/PIPELINE EXECUTION END\n/.test(log), "inner log ends with PIPELINE EXECUTION END");
  const after = result.steps.find((s: any) => s.stepId === "after");
  assert(after.output === `after ${runResult.output}`, "later steps read the pipeline step output");
  assert(result.steps.find((s: any) => s.stepId === "say").output === "outer", "inner step with the same id leaves the outer variable alone");
  assert(pipelineExecutor.report(runResult).join("\n").includes(`Log: ${runResult.logPath}`), "report shows the log");
}

console.log("\ninner failure fails the step");
{
  write("failing", [{ id: "boom", type: "echo", text: "x", fail: true }, { id: "never", type: "echo", text: "y" }]);
  const outer = write("outer_fail", [{ id: "run", type: "pipeline", name: "failing", prompt: "" }, { id: "after", type: "echo", text: "z" }]);
  const result = await run(outer);
  assert(result.failed === true && result.failReason === 'Pipeline "failing": echo boom failed', "outer pipeline fails with the inner reason");
  assert(!result.steps.some((s: any) => s.stepId === "after"), "outer pipeline stops");
  const runResult = result.steps.find((s: any) => s.stepId === "run");
  assert(runResult.steps.length === 1, "inner pipeline stopped after its failed step");
  assert(fs.readFileSync(path.join(root, runResult.logPath), "utf8").includes("PIPELINE EXECUTION END (FAILED)"), "inner log records the failure");
}

console.log("\ninput escape condition skips the step");
{
  const outer = write("outer_skip", [
    { id: "pick", type: "echo", text: "{{NOTHING TO DO}}" },
    { id: "run", type: "pipeline", name: "inner", prompt: "", input: "{pick:output}", inputEscapeCondition: "{{NOTHING TO DO}}" },
  ]);
  const result = await run(outer);
  const runResult = result.steps.find((s: any) => s.stepId === "run");
  assert(!result.failed && runResult.escaped === true && runResult.logPath === undefined, "skipped without running the inner pipeline");

  fs.writeFileSync("AGENTS.md", "RULES");
  const agents = await run(write("outer_agents", [{ id: "run", type: "pipeline", name: "inner", prompt: "", input: "{agents_md:prompt}", inputEscapeCondition: "RULES" }]));
  fs.rmSync("AGENTS.md");
  assert(agents.steps[0].escaped === true, "skipped on AGENTS.md content");
}

console.log("\nouter debug log stays separate");
{
  resetDebugLogger();
  initDebugLogger(path.join(root, ".pi", "pipelines", "outer.json"));
  const outerLog = getLogPath();
  debugLog("outer line");
  const result = await run(path.join(root, ".pi", "pipelines", "outer.json"));
  debugLog("outer line after");
  const runResult = result.steps.find((s: any) => s.stepId === "run");
  const outerText = fs.readFileSync(outerLog, "utf8");
  const innerText = fs.readFileSync(path.join(root, runResult.logPath), "utf8");
  assert(outerText.includes("outer line") && outerText.includes("outer line after"), "outer log keeps its own lines");
  assert(!outerText.includes("Pipeline: inner.json") && !innerText.includes("outer line"), "inner and outer lines do not mix");
  resetDebugLogger();
}

console.log("\nasync: inner pipeline writes its own log");
{
  const step = (overrides: any = {}) => ({ id: "run", type: "pipeline", name: "inner", prompt: "async item", ...overrides });
  const loop = (child: any, overrides: any = {}) => ({ id: "l", type: "loop", max: 1, outputEscapeCondition: { run: "Log" }, children: [child], ...overrides });
  const innerLog = (logPath: string) => (fs.existsSync(path.join(root, logPath)) ? fs.readFileSync(path.join(root, logPath), "utf8") : "");
  const complete = (logPath: string) => innerLog(logPath).includes("inner got # Original user prompt\nasync item") && /PIPELINE EXECUTION END\n/.test(innerLog(logPath));

  const direct = await run(write("async_step", [step({ async: true })]));
  assert(complete(direct.steps[0].logPath), "async step");

  const child = await run(write("async_child", [loop(step({ async: true }))]));
  assert(complete(child.steps[0].childrenResults[0].logPath), "async step in a loop");

  const inAsyncLoop = await run(write("async_loop", [loop(step(), { async: true })]));
  assert(complete(inAsyncLoop.steps[0].childrenResults[0].logPath), "step in an async loop");

  let ownLogs = true;
  for (let i = 0; i < 20; i++) {
    const ids = ["a", "b", "c", "d", "e"];
    const together = await run(write("async_together", [loop(undefined, {
      outputEscapeCondition: { a: "Log" },
      children: ids.map((id) => step({ id, prompt: `item-${id}`, async: true })),
    })]));
    const logs = together.steps[0].childrenResults.map((r: any) => innerLog(r.logPath));
    ownLogs &&= logs.length === ids.length && logs.every((log: string, n: number) => ids.every((id) => log.includes(`item-${id}`) === (id === ids[n])));
  }
  assert(ownLogs, "async steps started together with the same pipeline have separate logs");

  resetDebugLogger();
  initDebugLogger(path.join(root, ".pi", "pipelines", "async_step.json"));
  const outerLog = getLogPath();
  const debug = await run(path.join(root, ".pi", "pipelines", "async_step.json"));
  debugLog("outer end");
  assert(complete(debug.steps[0].logPath) && !fs.readFileSync(outerLog, "utf8").includes("Pipeline: inner.json"), "inner lines stay out of the outer debug log");
  resetDebugLogger();
}

console.log("\nasync: only a reference in the step itself waits");
{
  write("same_ids", [{ id: "build", type: "echo", text: "inner build" }, { id: "use", type: "echo", text: "inner reads {build:output}" }]);
  write("same_ids_loop", [{ id: "l", type: "loop", max: 1, outputEscapeCondition: { use: "inner" }, children: [
    { id: "build", type: "echo", text: "inner build" },
    { id: "use", type: "echo", text: "inner reads {l:build:output}" },
  ] }]);
  write("same_ids_nested", [{ id: "p", type: "pipeline", name: "same_ids", prompt: "" }]);
  const build = { id: "build", type: "echo", text: "outer build", delay: 1000, async: true };
  const step = (overrides: any = {}) => ({ id: "p", type: "pipeline", name: "same_ids", prompt: "unrelated", ...overrides });
  const loop = (children: any[]) => ({ id: "l", type: "loop", max: 1, outputEscapeCondition: { p: "Log" }, children });
  const order = async (steps: any[]) => {
    finished.length = 0;
    const result = await run(write("async_ids", steps));
    return result.failed ? result.failReason : finished.join(", ");
  };
  const atOnce = "inner build, inner reads inner build, outer build";
  const waited = "outer build, inner build, inner reads inner build";

  assert(await order([build, step()]) === atOnce, "same step id in the inner pipeline does not wait");
  assert(await order([build, step({ async: true })]) === atOnce, "async pipeline step does not wait");
  assert(await order([loop([build, step({ name: "same_ids_loop" })])]) === atOnce, "same loop and step ids do not wait");
  assert(await order([build, loop([step()])]) === atOnce, "loop with a pipeline step does not wait");
  assert(await order([build, step({ name: "same_ids_nested" })]) === atOnce, "same step id two pipelines deep does not wait");
  assert(await order([build, step({ prompt: "{build:output}" })]) === waited, "reference in prompt waits");
  assert(await order([build, step({ input: "{build:output}", inputEscapeCondition: "SKIP" })]) === waited, "reference in input waits");
  assert(await order([loop([build, step({ prompt: "{l:build:output}" })])]) === waited, "reference to a loop child waits");
}

console.log("\nlog file location");
{
  fs.mkdirSync(path.join(root, ".pi", "pipelines", "sub"), { recursive: true });
  write("sub/deep", [{ id: "say", type: "echo", text: "deep" }]);
  const outcome = async (name: string) => {
    try { return await run(write("location", [{ id: "run", type: "pipeline", name, prompt: "" }])); } catch (error) { return { error, steps: [] }; }
  };
  const deep: any = await outcome("sub/deep");
  assert(!deep.error && fs.existsSync(path.join(root, deep.steps[0]?.logPath ?? "missing")), "pipeline in a subfolder writes its log");

  const home = process.env.HOME;
  const agentDir = process.env.PI_CODING_AGENT_DIR;
  const homeFolder = path.join(root, "home", ".pi", "agent");
  const logs = path.join(root, ".pi", "logs");
  const logged = async (folder: string) => {
    const result: any = await outcome("inner");
    const logPath = result.steps[0]?.logPath ?? "missing";
    return !result.error && !result.failed && path.dirname(logPath) === folder && fs.existsSync(logPath) && fs.readFileSync(logPath, "utf8").includes("PIPELINE EXECUTION END");
  };
  process.env.HOME = path.join(root, "home");
  delete process.env.PI_CODING_AGENT_DIR;
  try {
    fs.chmodSync(logs, 0o555);
    assert(await logged(homeFolder), "log goes to the home folder when the log folder is not writable");
    fs.chmodSync(logs, 0o755);
    assert(await logged(path.join(".pi", "logs")), "log goes to the log folder when it is writable");

    fs.rmSync(logs, { recursive: true });
    fs.writeFileSync(logs, "");
    assert(await logged(homeFolder), "log goes to the home folder when the log folder is a file");

    process.env.PI_CODING_AGENT_DIR = path.join(root, "agent2");
    assert(await logged(path.join(root, "agent2")), "log goes to the agent folder set with PI_CODING_AGENT_DIR");
    delete process.env.PI_CODING_AGENT_DIR;
    fs.rmSync(logs);

    fs.chmodSync(path.dirname(logs), 0o555);
    assert(await logged(homeFolder), "log goes to the home folder when the log folder cannot be created");

    fs.chmodSync(homeFolder, 0o555);
    const nowhere: any = await outcome("inner");
    assert(!nowhere.error && !nowhere.failed && nowhere.steps[0].logPath === os.devNull, "pipeline runs without a log when the home folder is not usable either");
  } finally {
    fs.chmodSync(path.dirname(logs), 0o755);
    if (fs.existsSync(homeFolder)) fs.chmodSync(homeFolder, 0o755);
    if (home === undefined) delete process.env.HOME; else process.env.HOME = home;
    if (agentDir !== undefined) process.env.PI_CODING_AGENT_DIR = agentDir;
  }
}

console.log("\nlog file name");
{
  assert(logFileName("my_pipeline", new Date("2026-12-05T10:11:12.345Z")) === "pipeliner-debug-2026-12-05T10-11-12-345Z-my_pipeline.log", "timestamp and name");
}

console.log("\npipeline is stopped");
{
  const stop = new AbortController();
  registerExecutor({
    type: "hang",
    async execute(step: any, ctx: any) {
      setTimeout(() => stop.abort(), 50);
      await new Promise((resolve) => ctx.signal.addEventListener("abort", resolve));
      return { stepId: step.id, output: "", timestamp: Date.now() };
    },
  } as any, "global");
  finished.length = 0;
  write("hanging", [{ id: "h", type: "hang" }, { id: "after", type: "echo", text: "after" }]);
  const file = write("stopped", [{ id: "inner", type: "pipeline", name: "hanging", prompt: "" }, { id: "last", type: "echo", text: "last" }]);
  const result: any = await executePipeline(load(file).pipeline, "", file, { ...debugCtx(), signal: stop.signal });
  assert(result.stopped === true && result.steps.length === 1 && result.steps[0].stopped === true, "inner and outer pipeline stop");
  assert(finished.length === 0, "no next step runs in either of them");
  assert(generateReport(result).includes("Pipeline Step: inner (STOPPED)"), "report says stopped");
}

fs.rmSync(root, { recursive: true, force: true });
console.log(`\nResults: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
