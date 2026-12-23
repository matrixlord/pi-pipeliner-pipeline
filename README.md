# pipeliner-pipeline

Executor plugin for the [pipeliner](https://github.com/matrixlord/pi-pipeliner) extension. Adds the `pipeline` step type, which runs another pipeline file as one step. The step reference (fields, validation, execution, logging, report) is documented in the pipeliner README, section "Pipeline Step (plugin)"; the plugin mechanism itself in its section "Executor Plugins".

## Install

```bash
pi install npm:pi-pipeliner
pi install npm:pi-pipeliner-pipeline
```

Or put it in `~/.pi/extensions/pipeliner-pipeline/`. Pipeliner autoloads every `pi-pipeliner-*` package installed with `pi install` and every `pipeliner-*` directory from `~/.pi/extensions` and `{project-root}/.pi/extensions` on each `/pipe` run; no registration needed.

Requirements: pipeliner with the `findPipelineFile`, `parsePipeline` and `validatePipeline` resolve helpers and the `executePipeline` and `withDebugLogFile` execute helpers.

## Tests

```bash
bash ~/.pi/extensions/pipeliner-pipeline/run-tests.sh
```
