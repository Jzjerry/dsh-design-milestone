# dsh-design-milestone

<p align="center">
  <img src="./docs/banner.png" alt="dsh-design-milestone banner" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/Jzjerry/dsh-design-milestone/blob/main/LICENSE"><img src="https://img.shields.io/github/license/Jzjerry/dsh-design-milestone?style=flat-square&color=3ecf8e" alt="License" /></a>
  <a href="https://github.com/Jzjerry/dsh-design-milestone/stargazers"><img src="https://img.shields.io/github/stars/Jzjerry/dsh-design-milestone?style=flat-square&color=ffd166" alt="GitHub Stars" /></a>
  <a href="https://github.com/Jzjerry/dsh-design-milestone/commits/main"><img src="https://img.shields.io/github/last-commit/Jzjerry/dsh-design-milestone?style=flat-square&color=8ad9b6" alt="Last Commit" /></a>
  <a href="https://github.com/Jzjerry/dsh-design-milestone/issues"><img src="https://img.shields.io/github/issues/Jzjerry/dsh-design-milestone?style=flat-square" alt="Issues" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js >= 20" />
  <a href="https://github.com/deepseek-ai/deepseek-harness"><img src="https://img.shields.io/badge/DeepSeek%20Harness-Plugin-12252e?style=flat-square" alt="DeepSeek Harness Plugin" /></a>
</p>

<p align="center">
  <a href="./readme.md">简体中文</a> · <strong>English</strong>
</p>
<p align="center">
<i>Make every improvement visible. — dsh-design-milestone</i>
</p>

## Philosophy

**dsh-design-milestone** is a repository-level metric tracking and visualization plugin built for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).

When iterating with a Coding Agent over dozens of rounds, a common frustration quickly sets in: **lots of edits have happened, yet it is hard to tell whether things actually got better.** Early numbers vanish from context, and asking an LLM to report scores by hand invites misread logs, arithmetic mistakes, or quietly loosened test conditions.

**dsh-design-milestone** solves this with a straightforward idea—turn every Git commit into a **real, comparable, and traceable milestone**:

- **Make progress visible**: After each evaluated commit, key metrics are plotted automatically as trend lines and multi-objective trade-off charts in the DSH sidebar—so you can tell at a glance whether you are moving forward or spinning in circles.
- **Separate reporting from recording**: The Agent can report local tests, logs, calculations or estimates directly, with their source, without starting or waiting for Milestone. Only recorded scores must come from evaluation artifacts, never manual entry.
- **Never lose your footing**: Every measurement is anchored to a Git commit (stored in `.dsh/milestone/` and synced via `refs/notes/milestone` without altering commit hashes). If an idea hits a dead end, you can branch straight off the best historical milestone and try a new direction.

### What Can You Track? (From Simple to Complex)

- 🌱 **Everyday Software Development — Lines of code over Session duration**: Watch total LOC, largest file size, and test pass rate evolve across your Session to see whether a refactor is genuinely simplifying the codebase or quietly adding bloat.
- ⚡ **GPU Kernel Tuning — Kernel performance across Agent turns**: Benchmark a CUDA or Triton kernel after each optimization turn, watching latency drop and throughput (TFLOPS) climb while a hard constraint protects numerical accuracy (e.g. `max_abs_error <= 1e-3`).
- 🔬 **IC / FPGA Hardware Design — Chip metrics vs. cumulative Token spend**: Track maximum clock frequency ($F_{\text{max}}$), LUT area, and power along the cumulative token axis and Pareto frontier—making PPA trade-offs and the real engineering ROI of your token budget immediately visible.

### Example: TileLang kernel optimization replay

![TileLang replay: dequantized matrix multiplication throughput versus cumulative token use on an RTX 3080](./imgs/tilelang-dequant-matmul.gif)

Exported from Milestone, the animation shows throughput for a 4096³ FP16 × INT4 dequantized matrix multiplication on an RTX 3080 across commits, with cumulative token use on the horizontal axis.

## Installation

### Prerequisites

- **dsh** ([DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness))
- **git**
- **Node.js >= 20**

### Install the Plugin

The plugin ships as a zero-runtime-dependency ESM bundle (with `client.js` prebuilt in the repository), so no build step is required to install it into a DSH profile (such as `web`):

```bash
# Option 1: Install directly from GitHub into the web profile
dsh plugin --profile web add github:Jzjerry/dsh-design-milestone
```

Or clone the repository locally first:

```bash
# Option 2: Clone locally and install
git clone https://github.com/Jzjerry/dsh-design-milestone.git
dsh plugin --profile web add ./dsh-design-milestone
```

Then launch DSH:

```bash
dsh web
```

### Configuration

Default settings are declared in [`cordis.patch.yml`](./cordis.patch.yml) and can be overridden in your DSH profile:

| Option | Default | Description |
| :--- | :--- | :--- |
| `milestoneDir` | `.dsh/milestone` | Local store for journal records, schema, and run logs (automatically gitignored) |
| `protectFiles` | `true` | Enables the tool write guard blocking Agent edits to baseline files and local store |
| `autoInit` | `false` | Automatically initializes an uninitialized Git repository when a Session starts (off by default so a fresh repo never gets a meaningless baseline; initialize explicitly with `milestone_init_project`) |
| `autoInitPreset` | `gpu_kernel` | Preset used during automatic initialization (only applies when `autoInit: true`) |
| `maxOutputBytes` | `262144` | Maximum bytes captured from evaluation subprocess output |
| `maxArtifactBytes` | `2097152` | Maximum bytes read from a single artifact file during extraction |
| `publish` | `true` | Mirrors the full journal and schema to `refs/notes/milestone` after successful runs |

## Key Features

### 1. Isolated Hosted Evaluation & Write Protection

- **Isolated Checkouts & Non-Blocking Runs**: Synchronously pins the working tree to a commit under a per-repository lock, then runs the pipeline inside a detached `git worktree` or an independent OS-sandboxed clone. Runs execute asynchronously in the background by default so long builds or synthesis jobs never stall the conversation.
- **Narrow GPU Device Passthrough**: DSH's bwrap sandbox mounts a fresh devtmpfs with `--dev /dev`, which hides every host device node from a CUDA/ROCm kernel. The plugin keeps the **full OS confinement** and only adds `--dev-bind <node> <node>` for explicitly declared devices to the argv returned by `sandbox.confine()`. Declare them in `eval_pipeline.devices`:
  - `["nvidia"]` (the `gpu_kernel` preset default): resolves an allowlist of `/dev/nvidia[0-9]*`, `/dev/nvidiactl`, `/dev/nvidia-uvm*`, `/dev/nvidia-modeset`, `/dev/nvidia-caps/*` at run time;
  - `["rocm"]`: `/dev/kfd`, `/dev/dri/renderD*`, `/dev/dri/card*`;
  - or explicit paths such as `["/dev/nvidia0"]` to pin a single GPU.
  The granted nodes are stored in `run.devices` and shown in the record archive and summary; `sandbox_enforcement` stays `full` because file isolation is not weakened.
  Only the `bwrap` backend is supported: missing devices, a non-bwrap runner, or disabled confinement **fails loudly** instead of silently degrading into `CUDA is not available`.
  Set `eval_pipeline.confine: false` as a last-resort escape hatch (non-Linux or unusual drivers); the record then reports `sandbox_enforcement: none`.
- **Protected Directory Fingerprints**: A directory glob such as `common/**` skips files that are both untracked and Git-ignored, such as `__pycache__`. Tracked and explicitly listed files are still checked. If an old baseline included ignored files, review the difference and relock it without deleting history.
- **Tool-Level Write Guard**: Uses `ctx.tools.guard` to reject `write`, `edit`, `delete_file`, `move_file`, and multi-file `apply_patch` edits targeting `.dsh/milestone/**` and protected baseline files (evaluation scripts, constraints, testbenches, benchmarks).
- **Editable tests**: New `code_stats` projects protect the evaluator, not `tests/**`. Committed test edits do not cause baseline drift. Failures still violate `tests_green`. Results cover that commit's suite; to freeze fixtures, explicitly include `tests/golden/**` alongside the evaluator in `eval_pipeline.protected_files`.
- **Existing projects**: Before editing a locked suite with the standard `code_stats` evaluator, get the active baseline ID from `query_history`. Call `milestone_relock_baseline` with `expected_baseline_id`, `reason` and `editable_tests: true`. This requires an intact baseline and follows session approval policy. It removes only the blanket `tests/**` rule under a new baseline, preserving other protections and history.
- **Trust Tiers**:
  - **`VERIFIED`**: Hosted isolated run, clean pinned commit, environment and schema hashes identical to the locked baseline, and all declared metrics extracted.
  - **`TAINTED`**: Protected files, pipeline, or schema drifted from the baseline, unrelated dirty paths existed at pin time, or a metric failed to extract. Tainted and hard-constraint-failing records are excluded from the default Pareto frontier.

### 2. Deterministic Extraction, Safe Formulas & Three-Tier Governance

- **Deterministic Parsers**: Built-in **Regex**, **JSONPath**, and **CSV** extractors with strict numeric coercion and raw artifact byte hashing.
- **Safe Derived Formulas & Hard Constraints**: Hand-written Pratt AST evaluator (no `eval` or arbitrary property access) computes derived metrics in topological order and checks hard constraints.
- **Three-Tier Metric Governance (`milestone_stage_metrics`)**:
  - **Bootstrap** (`0` eligible `VERIFIED` runs): The Agent can autonomously calibrate incomplete preset defaults and constraints before optimization history starts.
  - **Additive** (after `VERIFIED` history exists): Adding new raw/derived metrics, categories, or constraints runs autonomously.
  - **Review-required**: Modifying or removing existing metrics/constraints—or staging while protected files differ from the baseline—prompts the human via DSH's interactive approval card and fails closed on rejection without modifying `schema.json`.
- **Metric Epoch Isolation & Live Derived Recompute**: Updating a derived formula recomputes historical records immediately on read; changing a raw extractor opens a new baseline epoch and marks earlier measurements as `OUTDATED_DEFINITION`, visually splitting the chart so incomparable runs are never mixed.

### 3. Built-in Presets

| Preset ID | Domain | Tracked Metrics & Hard Constraints |
| :--- | :--- | :--- |
| `code_stats` | General software engineering (default) | `total_loc`, `code_files`, `max_file_loc`, `avg_file_loc`, `test_pass_rate`; includes starter script `scripts/milestone/eval.mjs`; hard constraint `test_pass_rate >= 1` |
| `gpu_kernel` | GPU kernel tuning (CUDA / Triton) | `latency_us`, `p99_us`, `reg_per_thread`, `smem_kb`, `max_abs_error`, derived `tflops`; hard constraint `max_abs_error <= 0.001`; declares `devices: ["nvidia"]` so the GPU is reachable without dropping OS isolation |
| `ic_vivado` | FPGA / IC design with Vivado | `lut`, `ff`, `bram`, `wns`, `target_period`, `power_w`, derived `fmax_mhz`; protects `constraints/**` and `tb/**`; hard constraints `wns >= 0`, `lut <= 50000` |

### 4. Interactive DSH Sidebar Panel

- **Trend View**: Switch the X-axis between **Commit order** (ordered by Git ancestry with branch-colored edges), **Commit time**, **Cumulative turns**, **Cumulative DSH steps**, **Cumulative tokens**, and **Cumulative Session time**; includes `Lin` / `Log` scales, best-so-far envelope, scroll zoom/pan, and keyboard stepping (`←` / `→` / `Enter` / `Esc`).
- **Trade-offs View**: 2D multi-objective scatter plot that highlights non-dominated Pareto frontier points, draws commit progression trajectories, and visually distinguishes non-`VERIFIED` hollow rings and red `×` constraint failures.
- **Archive View**: Switch inline between **Repo** (all sessions in the repository) and **Session** scopes; leads with metric values, goal-colored deltas (Δ) together with their percentage and multiple (for example `+11.1% · ×1.11`), hypotheses, and post-hoc observations while folding hashes, isolation mode, sandbox enforcement, and Session telemetry under provenance details.
- **Three Reading Styles & Bilingual UI**: Ships with **Brief**, **Signal desk** (CRT oscilloscope aesthetic), and **Field notes** (fountain-pen lab notebook aesthetic), configurable motion levels, and automatic English / Chinese localization following the DSH client locale.

### 5. Git Notes Dual-Track Sync

After each successful evaluation, Milestone mirrors the journal and schema to `refs/notes/milestone` on the evaluated commit. On a fresh clone—or if `.dsh/milestone/` is removed—the plugin automatically restores the local store from the latest Git Note.

## Usage

### Core Workflow in Three Sentences

Once installed, **you don't need to hand-edit config files or memorize tool names**—just talk to the Agent in plain language:

1. **Works out of the box, easy to customize**: Opening a DSH Session in a Git repo automatically initializes basic code tracking; whenever you want a custom metric or want to hook up an existing benchmark script, just ask the Agent.
2. **Edit → Auto-evaluate → Plot**: After each change, the Agent states its hypothesis and triggers a background isolated evaluation, updating the **Milestone** sidebar with verified numbers.
3. **Compare & branch when stuck**: Inspect trends and trade-offs anytime in the sidebar; if several rounds fail to improve, ask the Agent to query the Pareto frontier and fork a new branch from the best historical checkpoint.

### Example Prompts

You can drive Milestone directly through natural conversation:

> 💬 *"Help me create a new metric with the milestone plugin."*  
> *(e.g. "Help me create a new metric with the milestone plugin to track the production bundle size.")*

> 💬 *"Build a performance milestone based on this script."*  
> *(e.g. pointing to an existing `bench/run.py` or `scripts/eval.sh` so the Agent configures extractors and constraints around it.)*

> 💬 *"Try this optimization, run a milestone evaluation afterward, and annotate what changed."*

> 💬 *"Progress has stalled over the last few rounds—check the current Pareto frontier and branch off the best milestone to try a different approach."*

### Step-by-Step Workflow

1. **Initialize the repository**: Auto-initialization is off by default. Ask the Agent to run `milestone_init_project` with `gpu_kernel` (GPU kernels), `code_stats`, or `ic_vivado`, plus `overrides` when needed (for example `{"eval_pipeline":{"devices":["nvidia"]}}`).
2. **Commit the evaluation script**: Commit any generated starter script (such as `scripts/milestone/eval.mjs`) so isolated worktrees and sandbox clones include it.
3. **Iterate & run background evaluations**: After editing source code, the Agent calls `milestone_run_eval` with its `hypothesis`. It pins the commit, returns a `run_id` immediately, and runs the pipeline in the background; poll status with `milestone_query_and_branch(action="get_run")` (or pass `wait: true` when inline completion is needed).
4. **Annotate & branch from the frontier**: Once real metrics return, the Agent calls `milestone_annotate` with its post-hoc `observation`. When optimization stalls or constraints fail repeatedly, query the frontier via `milestone_query_and_branch(action="query_pareto")` and fork a new branch from the best node using `action="checkout_branch"`.
5. **Explore in the sidebar**: Open the **Milestone** tab in the DSH right sidebar to switch X-axes (commit order / time / turns / tokens / Session duration), explore Pareto trade-offs, and browse the archive.

### Agent Tools

| Tool | Purpose |
| :--- | :--- |
| `milestone_init_project` | Initializes `schema.json` from a preset, configures `.gitignore`, installs starter templates, and locks the baseline |
| `milestone_stage_metrics` | Calibrates, adds, updates, or removes metrics and constraints under the three-tier governance policy |
| `milestone_run_eval` | Pins a commit, runs the evaluation in an isolated checkout, extracts metrics deterministically, and appends an immutable record |
| `milestone_annotate` | Attaches a post-hoc `observation` to an existing record without mutating recorded metrics or hypotheses |
| `milestone_query_and_branch` | Queries history (`query_history`), computes the Pareto frontier (`query_pareto`), checks background runs (`get_run`), or branches from a record (`checkout_branch`) |
| `milestone_relock_baseline` | Adopts human-reviewed edits to protected files or schema as a new auditable baseline after interactive approval |

### Syncing Metrics via Git Notes

Git does not push or fetch custom note refs by default. To share Milestone history across machines or teammates:

```bash
# Push metric notes to remote
git push origin refs/notes/milestone

# Fetch metric notes on another machine
git fetch origin refs/notes/milestone:refs/notes/milestone
```

### Resetting a local Milestone project

Reset only to start a new history. To adopt changed rules or evaluation inputs, prefer staging the rules or relocking the baseline. Wait for any evaluation to finish and close the project's Milestone sessions before archiving both the local store (default `.dsh/milestone`) and `refs/notes/milestone`. **Moving the local store alone does not reset the project**: the active Notes ref restores it.

If the active ref exists, use `git update-ref refs/notes/milestone-backup-YYYYMMDD refs/notes/milestone` with an unused backup name and verify it points at the same object. Then remove the active local ref with `git update-ref -d refs/notes/milestone`. After moving the local store aside, run `milestone_init_project` explicitly. Do not fetch the old Notes back into the active ref after resetting.

### Development & Testing

```bash
npm install
npm run build:client   # Bundle client.src.js into standalone client.js via esbuild
npm test               # Run the built-in Node test suite
```

For full architectural details, rule governance semantics, and current limitations, see [docs/DETAIL.md](./docs/DETAIL.md).

## Acknowledgments

- [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) — for the plugin architecture, tool write guards, OS sandboxing, and sidebar UI extension points.
- [Chart.js](https://www.chartjs.org/) & [chartjs-plugin-zoom](https://www.chartjs.org/chartjs-plugin-zoom/) — for powering the interactive trend lines, Pareto scatter plots, and smooth pan/zoom controls.
- [esbuild](https://esbuild.github.io/) — for bundling the client sidebar into a fast, zero-runtime-dependency file.

Licensed under the [Apache License 2.0](./LICENSE).
