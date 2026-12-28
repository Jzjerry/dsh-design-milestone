# Milestone

Milestone records what a commit actually achieved: every hosted evaluation pins
a Git commit, runs the declared pipeline in an isolated checkout, extracts the
metrics with deterministic parsers, and appends one immutable record to
`.dsh/milestone/records.jsonl`.

The Agent can report local results and estimates directly, with their sources,
without waiting for Milestone. Only recorded scores must come from evaluation artifacts.

## What this version does

- `milestone_init_project` writes the evaluation schema for a preset
  (`code_stats`, `gpu_kernel` or `ic_vivado`), excludes the local store from
  Git, and locks the baseline environment hash. Its `overrides` accept
  `raw_metrics` and `categories`, so a new metric can select a declared
  category or create one by naming it.
- `milestone_relock_baseline` adopts changes to the current schema or protected
  evaluation files as a new baseline after explicit human approval (prompted via
  DSH's session approval card when invoked by an Agent, or triggered directly via
  `POST /api/milestone/relock`). A Session whose approval policy is `never` is
  never prompted, because nobody can answer a card there: the gate records an
  autonomous approval (`approval: policy-never`) in the baseline event and
  proceeds, which is what full-access Sessions have already opted into. It preserves the full journal, publishes it to
  Git notes immediately, and never changes an existing record's trust level.
- `milestone_stage_metrics` calibrates, adds, or updates metric and constraint
  definitions (`raw_metrics`, `derived_metrics`, `categories`, `add_constraints`,
  `constraints`, `remove_metrics`) under a **three-tier governance policy**:
  - **Bootstrap (`0` eligible `VERIFIED` runs):** initial preset defaults are often
    incomplete; the Agent can autonomously calibrate, add, or refine metrics and
    constraints before optimization history begins (provided protected files on
    disk still match the locked baseline).
  - **Additive (after `VERIFIED` history exists):** adding new raw/derived metrics,
    categories, or stricter constraints (`add_constraints`) runs autonomously.
  - **Review-required:** modifying or removing existing metrics/constraints once
    `VERIFIED` records exist—or staging while protected files differ from the
    baseline—prompts the human for explicit approval and fails closed on
    rejection without altering `schema.json`.
  Each staged change opens a new baseline epoch (`metric_hashes`); superseded
  definitions are excluded from the active Pareto frontier (`OUTDATED_DEFINITION`)
  and separated on charts so incomparable measurements are never mixed. The
  schema write and the baseline lock happen in one per-repository critical
  section, and a request whose on-disk schema or governance tier changed while
  it was pending is refused before anything is written.
- `milestone_run_eval` synchronously pins the working tree to a commit under a
  per-repository lock before returning `run_id`, then runs the pipeline in an
  isolated `git worktree` (or self-contained sandbox clone), extracts raw metrics
  with regex, JSONPath or CSV extractors, evaluates derived formulas in
  topological order and hard constraints, and stores a record with a trust tier.
- `milestone_annotate` appends the post-hoc attribution; recorded values and
  the hypothesis stay immutable.
- `milestone_query_and_branch` reads history, computes the Pareto frontier, and
  can create a branch plus worktree from a historical record.

A write guard (`ctx.tools.guard`) rejects direct tool edits—including `write`,
`edit`, `delete_file`, `move_file`, and multi-file `apply_patch` diffs—targeting
`.dsh/milestone/**` and the paths declared in `eval_pipeline.protected_files`.
New `code_stats` projects protect the evaluator, not ordinary tests. Each run
measures its own commit's suite; failed tests still violate `tests_green`.

## Trust tiers

| Tier | Meaning |
| --- | --- |
| `VERIFIED` | Hosted worktree run, clean pinned commit, environment identical to the baseline, all metrics extracted |
| `TAINTED` | Protected file, pipeline or schema changed since the baseline; unrelated dirty paths; or a missing metric |

Tainted and hard-constraint-failing records stay out of the default frontier.

## Usage

1. Ask the Agent to initialise the project with a preset. A new Session in an
   uninitialised Git repository installs the default `code_stats` preset
   automatically (`autoInit`, `autoInitPreset`); an existing evaluation script is
   never overwritten.
2. Commit the generated evaluation script (a worktree contains only tracked
   files).
3. After each change, the Agent calls `milestone_run_eval` with its hypothesis and
   gets a `run_id` back immediately: the pipeline keeps running in the background,
   so a slow build never blocks the conversation. `milestone_query_and_branch`
   with `action="get_run"` returns the run's state and, once it succeeds, its
   record. Pass `wait: true` only when a caller genuinely needs the value inline.
4. When progress stalls, query the Pareto frontier and branch from the best
   record.

### Correcting an evaluation rule

If a report format changes or an extractor pattern was wrong, a human first
reviews and edits the schema or protected files. The Agent then calls
`milestone_relock_baseline` with the active `baseline_id` and the review reason.
Commit any protected paths listed in the result, then run a new evaluation.
There is no need to delete `.dsh/milestone` or `refs/notes/milestone`, and the
old TAINTED record remains evidence of the old, broken extractor.

### Adding or redefining a metric

`milestone_stage_metrics` takes `raw_metrics`, `derived_metrics` or `categories`
and a review reason.

A **derived** metric is pure arithmetic over stored raw values, so adding or
changing its formula applies to history immediately: every record is recomputed
in dependency topological order under the current formula (and any constraints
referencing it are re-evaluated) when the panel or a query reads it, with no new
evaluation. The stored record stays immutable and the reading strip marks such
records as *derived recomputed*. So long as the underlying raw extractors (`raw_deps`)
remain unchanged, both sides of a derived formula change stay one comparable
series; if an underlying raw extractor changes, dependent derived metrics split
at that epoch boundary as well.

A **raw** metric comes from the evaluation artefacts themselves, so changing its
extractor can only take effect for later runs; the previous baseline is closed,
a new one is locked, and every earlier record keeps the definition it was
measured under. The trend chart
splits at that point: the boundary is labelled *definition change*, the older
segment is tinted down, and selecting an older point reports *earlier
definition* so its value is never read as a delta against the current rule.

## Reading the side panel

The header stays on one line: switch between **Repo** and **Session** inline, open **ⓘ** for preset, `HEAD`, baseline and status notices, or open **⚙** (**Appearance**) to pick a reading style and motion level.

- **Brief** uses quiet host tokens with neutral measured points, an accent best-so-far step line (or a red ring on each non-dominated point in **Trade-offs**), hollow rings for non-`VERIFIED` runs, and red `×` marks for hard-constraint failures. On the commit axis each parent link is drawn as its own segment in that branch's colour, and commits are ordered by ancestry rather than by commit time.
- **Signal desk** renders the panel as a digital storage oscilloscope with a phosphor CRT graticule, glowing `CH1` / `CH2` channel readouts, persistence fading, and full-screen measurement cursors.
- **Field notes** renders the panel as a ruled fountain-pen lab notebook with taped graph paper, hand-inked curves and circles, a red circle around each Pareto point, and sticky-note selection callouts.
- **Trading desk** renders the panel as a dark financial candlestick terminal with DAG-aware OHLC candles (solid for `VERIFIED`, hollow for non-`VERIFIED`, Doji dashes for flat steps, `×` on hard-constraint failures), a live `%` change quote bar, a horizontal last-price line, an in-skin bull/bear convention switch (**▲ Green** / **▲ Red** or **绿涨红跌** / **红涨绿跌**), optional **Volume bars** and **MA5 average** overlays in `⋯`, a Trade Tape archive, and growing-candle Replay / HTML / GIF animations.

Every reading style exposes the same three-tier hierarchy:
1. **Glance (reading strip):** primary metric value, goal-colored Δ against the previous comparable run, best-so-far (or 2D frontier count), and status chips only when attention is needed.
2. **Hover / select:** commit summary, hypothesis, axis readings, and Pareto status. Focus the chart and press `←` / `→` to step through commits, `Enter` to open the full record, or `Esc` to return to the latest reading. Scroll over the plot to zoom both axes around the pointer; double-click or use **Reset zoom** to return to the full range.
3. **Expand (`▶`, `⋯`, `?`, and Archive):**
   - **Replay & Export (`▶` / `PLAY`):** plays an animated inline preview of the current curve or scatter trade-offs (matching the active style, branch filter, scales, and overlays) with Play/Pause, speed (`0.5×`–`2×`), timeline scrubbing, breakthrough commit captions, and one-click **Export GIF** (client-side GIF89a) and **Export HTML** (offline interactive HiDPI player) at `480×300`, `640×400`, or `960×540`.
   - **Options (`⋯`) & Guide (`?`):** axis `Lin` / `Log` switches, best-so-far envelope or Pareto-ring toggle, full commit-path toggle, opt-in **Color by Session** swatches, point picker, zoom reset, and symbol guide.
   - **Archive:** each record puts its metrics table and deltas first and folds hashes, isolation, sandbox and Session telemetry under **Provenance & environment**.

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
- `milestone_init_project` refuses to run twice. Relocking normally adopts the
  on-disk state. For an intact legacy `code_stats` baseline with the standard
  evaluator, `milestone_relock_baseline` also accepts `editable_tests: true`
  to remove only the blanket `tests/**` rule under the session approval policy.
  Explicit narrower protections and previous records remain intact.
