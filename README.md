# pipeliner-pipeline

Executor plugin for the pipeliner extension. Adds the `pipeline` step type, which runs another pipeline file as one step. The step reference (fields, validation, execution, logging, report) is documented in the pipeliner README, section "Pipeline Step (plugin)"; the plugin mechanism itself in its section "Executor Plugins".

## Install

Lives in `~/.pi/extensions/pipeliner-pipeline/`. Pipeliner autoloads every `pipeliner-*` directory from `~/.pi/extensions` and `{project-root}/.pi/extensions` on each `/pipe` run; no registration needed.

Requirements: pipeliner with the `findPipelineFile`, `parsePipeline` and `validatePipeline` resolve helpers and the `executePipeline` and `withDebugLogFile` execute helpers.

## Files

```
index.ts          the executor: validate / resolve / execute / report (+ no-op default export for pi)
tests/            pipeline.test.ts, runs real pipelines through the pipeliner core
run-tests.sh      runs all tests through pipeliner's tests/mocks/hooks.mjs loader
```

## Tests

```bash
bash ~/.pi/extensions/pipeliner-pipeline/run-tests.sh
```
