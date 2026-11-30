# Milestone

Milestone records what a commit actually achieved: every hosted evaluation pins
a Git commit, runs the declared pipeline in an isolated checkout, extracts the
metrics with deterministic parsers, and appends one immutable record to
`.dsh/milestone/records.jsonl`.

The Agent never supplies a metric value. Tools accept a hypothesis, not numbers.

## What this version does

- `milestone_init_project` writes the evaluation schema for a preset
  (`code_stats`, `gpu_kernel` or `ic_vivado`), excludes the local store from
  Git, and locks the baseline environment hash. Its `overrides` accept
  `raw_metrics` and `categories`, so a new metric can select a declared
  category or create one by naming it.
- `milestone_run_eval` pins the working tree to a commit, runs the pipeline in a
  detached `git worktree`, extracts raw metrics with regex, JSONPath or CSV
  extractors, evaluates derived formulas and hard constraints, and stores a
  record with a trust tier.
- `milestone_annotate` appends the post-hoc attribution; recorded values and
  the hypothesis stay immutable.
- `milestone_query_and_branch` reads history, computes the Pareto frontier, and
  can create a branch plus worktree from a historical record.

A write guard rejects tool edits to the pipeline entry point, `tests/**` and
`.dsh/milestone/**` for the presets that declare them.

## Trust tiers

| Tier | Meaning |
| --- | --- |
| `VERIFIED` | Hosted worktree run, clean pinned commit, environment identical to the baseline, all metrics extracted |
| `TAINTED` | Protected file, pipeline or schema changed since the baseline; unrelated dirty paths; or a missing metric |

Tainted and hard-constraint-failing records stay out of the default frontier.

## Usage

1. Ask the Agent to initialise the project with a preset.
2. Commit the generated evaluation script (a worktree contains only tracked
   files).
3. After each change, the Agent calls `milestone_run_eval` with its hypothesis
   and receives the measured values.
4. When progress stalls, query the Pareto frontier and branch from the best
   record.

## Reading the side panel

Axis menus group metrics by category: **Git** (commit order and time), **DSH**
(turns, tokens and Session time), plus the schema's own categories such as
**Code size** and **Tests**. A metric with no declared category is inferred or
falls back to **Other**. Each numeric axis switches between a linear and a log
scale; log is offered only when every plotted value is strictly positive.
**Trade-offs** shows both the X and the Y reading, and hovering a point reports
its distance from the previous point in commit order.

Open **Milestone → Appearance** to choose a reading style. **Brief** emphasizes the selected metric, **Signal desk** adds a crosshair and the difference from a comparable verified evaluation when available, and **Field notes** puts the hypothesis first. Selecting a point opens its summary; **View full record** locates its evaluation in the folded commit archive. Use **Show in chart** to return.

**Whole repository** combines Sessions; **This Session** filters before the panel takes the latest 60 records. **Commit order** spaces distinct evaluated commits evenly, regardless of the elapsed time between them; choose **Commit time** for a clock-based axis. Arrows connect visible points in commit order, changing color when they pass from one Session to another. Turns, tokens and Session time accumulate within the selected scope: when a Session reappears, only its increase is added. Session time sums the observed Session durations, not the wall-clock span of overlapping Sessions. Missing measurements are not plotted as zero.

Motion is saved separately from style. Choose **Off** for instant navigation, **Light** for selection feedback, or **Vivid** for animated navigation and record reveals. **System default** uses vivid motion unless the system requests reduced motion. Reduced motion takes precedence over all settings.

## Limitations

- Isolation is a detached worktree, or an independent full clone when the Host
  provides an OS sandbox. A clone keeps its Git metadata inside the sandbox. It
  is not by itself an OS security boundary. When the Host provides the sandbox
  service the pipeline argv is confined and the run records the enforcement;
  otherwise the record says `enforcement: none` and the evidence is weaker.
  Path guards protect tool writes, not arbitrary shell commands.
- The GPU/Vivado
  sample projects are not implemented yet.
- A run that is interrupted by a Host restart stays `running` in the log until a
  later reconciliation marks it.
- `milestone_init_project` refuses to run twice; changing a baseline is a human
  operation that this version does not expose.
