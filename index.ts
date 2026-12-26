import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";

const label = (step: any, loopId?: string) =>
  loopId ? `Pipeline step "${step.id}" in loop "${loopId}"` : `Pipeline step "${step.id}"`;

const resolving: string[] = [];

const inner = Symbol("inner pipeline");

export function logFileName(name: string, date: Date = new Date()): string {
  return `pipeliner-debug-${date.toISOString().replace(/[:.]/g, "-")}-${name}.log`;
}

function createLogFile(name: string): string {
  for (const folder of [path.join(CONFIG_DIR_NAME, "logs"), getAgentDir()]) {
    for (let time = Date.now(); ; time++) {
      const logPath = path.join(folder, logFileName(name, new Date(time)));
      try {
        fs.mkdirSync(path.dirname(logPath), { recursive: true });
        fs.closeSync(fs.openSync(logPath, "wx"));
        return logPath;
      } catch {
        if (!fs.existsSync(logPath)) break;
      }
    }
  }
  return os.devNull;
}

export const executor = {
  type: "pipeline",

  validate(step: any, ctx: any) {
    const p = label(step, ctx.loopId);
    if (typeof step.name !== "string" || !step.name.trim()) return `${p}: name must be a non-empty string`;
    if (typeof step.prompt !== "string") return `${p}: prompt must be a string`;
    return null;
  },

  resolve(step: any, ctx: any) {
    const p = label(step, ctx.loopId);
    ctx.helpers.validateVariableRefs(step.prompt, step.id, ctx.errors, ctx.allScopedPaths);
    if (step.input) ctx.helpers.validateVariableRefs(step.input, step.id, ctx.errors, ctx.allScopedPaths);

    let found: { path: string; fullPath: string };
    try {
      found = ctx.helpers.findPipelineFile(step.name, process.cwd());
    } catch (err) {
      ctx.errors.push(`${p}: ${(err as Error).message}`);
      return;
    }
    const target = fs.realpathSync(found.fullPath);
    if ([ctx.basePath, ...resolving].some((file) => fs.existsSync(file) && fs.realpathSync(file) === target)) {
      ctx.errors.push(`${p}: pipeline "${step.name}" runs itself`);
      return;
    }

    const parsed = ctx.helpers.parsePipeline(fs.readFileSync(found.fullPath, "utf8"));
    if (!parsed.success) {
      ctx.errors.push(`${p}: pipeline "${step.name}" parse failed: ${parsed.error}`);
      return;
    }
    resolving.push(ctx.basePath);
    try {
      const validated = ctx.helpers.validatePipeline(parsed.pipeline, found.fullPath);
      for (const error of validated.errors ?? []) ctx.errors.push(`${p}: pipeline "${step.name}": ${error}`);
    } finally {
      resolving.pop();
    }
    step[inner] = { pipeline: parsed.pipeline, file: found };
  },

  async execute(step: any, ctx: any) {
    const { helpers, variables, debugCtx, isDebug } = ctx;
    const skipped = helpers.checkInputEscape(step, variables);
    if (skipped) return skipped;

    const prompt = helpers.resolveVariables(step.prompt, variables);
    const { pipeline, file }: { pipeline: any[]; file: { path: string; fullPath: string } } = step[inner];
    const logPath = createLogFile(step.name);
    if (isDebug) helpers.debugLog(`Pipeline step "${step.id}": running ${file.fullPath}, log ${logPath}`);

    const result = await helpers.withDebugLogFile(path.resolve(logPath), async () => {
      helpers.debugLogSection("PIPELINE SETUP");
      helpers.debugLog(`Pipeline: ${file.path}`);
      helpers.debugLog(`Full path: ${file.fullPath}`);
      helpers.debugLog(`Steps: ${pipeline.length} (${pipeline.map((s) => `${s.id}:${s.type}`).join(", ")})`);
      helpers.debugLog(`User prompt: ${prompt || "(none)"}`);
      return helpers.executePipeline(pipeline, prompt, file.fullPath, { ...debugCtx, isDebug: true, pipelinePath: file.fullPath });
    });

    return {
      stepId: step.id,
      output: `Log: ${logPath}`,
      pipeline: step.name,
      logPath,
      steps: result.steps,
      ...(result.failed ? { failed: true, failReason: `Pipeline "${step.name}": ${result.failReason}` } : {}),
      timestamp: Date.now(),
    };
  },

  report(result: any) {
    const lines = [`Pipeline Step: ${result.stepId}${result.stopped ? " (STOPPED)" : result.failed ? " (FAILED)" : result.escaped ? " (SKIPPED)" : ""}`];
    if (result.pipeline) lines.push(`  Pipeline: ${result.pipeline} (${result.steps.length} steps)`);
    if (result.logPath) lines.push(`  Log: ${result.logPath}`);
    if (result.failReason) lines.push(`  Reason: ${result.failReason}`);
    return lines;
  },
};

export default function () {}
