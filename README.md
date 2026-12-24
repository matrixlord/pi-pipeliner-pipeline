# Pipeliner Pipeline

Adds the `pipeline` step to [Pipeliner](https://github.com/matrixlord/pi-pipeliner), the pi extension that runs multi-step LLM workflows. It runs another pipeline as one step, so you can reuse pipelines and split long ones.

## Install

Install [Pipeliner](https://github.com/matrixlord/pi-pipeliner) first, then this extension:

```bash
pi install npm:pi-pipeliner-pipeline
```

Or from GitHub:

```bash
git clone https://github.com/matrixlord/pi-pipeliner-pipeline ~/.pi/agent/extensions/pipeliner-pipeline
```

To install it for one project only, run `pi install -l npm:pi-pipeliner-pipeline` in the project, or clone it to `.pi/extensions/pipeliner-pipeline` there.

## Quick start

This pipeline writes the code, then runs another pipeline, `review`, on it. Save it as `.pi/pipelines/feature.json`, write `.pi/prompts/build.md` and the pipeline `.pi/pipelines/review.json`, and run `/pipe feature <your task>`:

```json
[
    { "id": "build", "type": "prompt", "path": "build.md", "append": ["{user:prompt}"] },
    { "id": "review", "type": "pipeline", "name": "review", "prompt": "Review this change: {build:output}" }
]
```

In `review.json`, the steps read the text with `{user:prompt}`.

## Reference

| Field | Required | Description |
|-------|----------|-------------|
| `name` | yes | Pipeline to run, as in `/pipe <name>` |
| `prompt` | yes | Text the pipeline gets as `{user:prompt}`. It can contain [variables](https://github.com/matrixlord/pi-pipeliner#variables) and be empty |

Every step also accepts the [fields for every step](https://github.com/matrixlord/pi-pipeliner#fields-for-every-step): `async`, `persistOnFailure`, `input` and `inputEscapeCondition`.

- The two pipelines do not share variables. The inner one gets only `prompt`, and both can use the same step ids
- `{stepId:output}` is the text `Log: ` and the path of the inner pipeline's log, not its result. To pass a result on, let an inner step write a file and read it in a later step
- When the inner pipeline fails, the outer one stops too
- The inner pipeline is checked before the run, together with the outer one
- A pipeline cannot run itself, directly or through another pipeline
- The inner pipeline writes its own log in `.pi/logs/` of the project folder, also without `--debug`. When that folder cannot be written, the log goes to pi's agent folder, normally `~/.pi/agent/`
- The tokens it uses are included in the totals of the outer pipeline

## Run the tests

The tests run in a git clone, not from the npm install, and need Pipeliner cloned next to it in a folder named `pipeliner`:

```bash
git clone https://github.com/matrixlord/pi-pipeliner pipeliner
git clone https://github.com/matrixlord/pi-pipeliner-pipeline pipeliner-pipeline
bash pipeliner-pipeline/run-tests.sh
```
