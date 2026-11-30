# Milestone 插件实现计划

> 状态：待评审  
> 依据：[Milestone 项目计划书](../milestone.md)  
> 目标平台：DeepSeek Harness（已按当前安装的 `0.2.2-rc.5` 核对接口）  
> 规划周期：6 周  
> 首个落地场景：通用软件工程（`code_stats`），随后扩展 GPU 与 Vivado

## 1. 文档目的

本文将项目策划转换为可实施的工程方案，回答以下问题：

1. 哪些能力属于 Milestone 内核，哪些属于 DSH Host、Client 或垂直场景预设。
2. 如何让 Agent 工具、侧边栏和后台任务复用同一套业务逻辑。
3. 如何组织 Git、指标、报告、Token 与归因数据，并支持崩溃恢复和团队同步。
4. “零信任”在当前权限模型下能够保证什么，哪些保证必须依赖 OS 沙箱。
5. 每周交付什么、如何测试、达到什么条件才能进入下一阶段。

本文只规划实现，不修改 DSH Profile，也不安装或启用插件。

## 2. 设计理解与实施原则

### 2.1 核心闭环

Milestone 的本质不是图表插件，而是一个以 Git 对象为锚点的实验记录系统：

```text
设计假设
  -> 固定 Commit 与评测配方
  -> 在隔离快照中托管执行
  -> 确定性提取、公式计算、约束判断
  -> 生成带溯源信息的实验记录
  -> Agent 复盘 / 人类查看图表
  -> 查询同一套 Pareto 结果并选择下一分叉
```

### 2.2 痛点到模块的映射

| 策划中的痛点 | 对应实现 | 验收依据 |
| --- | --- | --- |
| 长程上下文失忆 | Git 锚定的持久记录、历史查询、假设与复盘分离 | Compaction 后仍能查询完整历史 |
| 多目标权衡迷失 | Host 统一计算非支配解，UI 与 Agent 共用结果 | 同一输入在两个入口返回相同前沿 |
| 数值幻觉与奖励黑客 | 工具无数值入参、托管执行、确定性提取、环境哈希 | Agent 无法通过工具直接写入指标 |
| Git 与指标割裂 | 本地记录 + `refs/notes/milestone` | 写入指标前后 Commit Hash 不变 |
| Token ROI 不透明 | Session usage 投影、实测/估算口径分离 | 可解释累计值与增量值，不重复计数 |
| 长耗时任务阻塞 | Job 抽象、后台执行、独立 Worktree、完成通知 | 主工作区可继续操作，任务可取消和恢复状态 |

### 2.3 实施原则

1. **共享内核先行**：提取、公式、约束、Pareto、记录校验均不依赖 UI 或 LLM。
2. **一次实现，两类调用者**：UI 和 Agent 调用同一个 Host Service；人类授权操作不暴露给 Agent。
3. **记录与展示分离**：执行状态、可信等级、约束结果、视图筛选是不同维度，不能混为一个 `status`。
4. **证据优于承诺**：保存原始报告哈希、提取位置和运行清单；UI 显示证据及其局限。
5. **默认安全**：拒绝脏工作区歧义、路径逃逸、任意公式求值、自动推送和未授权修改基线。
6. **有界输出**：Agent 工具返回摘要、游标和 ID，不回灌完整日志或大报告。
7. **先纵向跑通再扩展**：先用 `code_stats` 完成闭环，再实现图表和垂直预设。

## 3. 范围与关键取舍

### 3.1 六周内交付

- 一个包含 Host、Client、共享内核和预设的可安装 DSH Bundle。
- 四个 Agent Tools，以及必要的人类专用 UI 操作。
- Regex、JSONPath、CSV 提取器，AST 公式与硬约束引擎。
- 本地 append-only 记录、Git Notes 导入导出、完整报告留存。
- 同步短任务与异步 Worktree 长任务、取消、超时和崩溃 reconciliation。
- 演进折线图、2D Pareto 散点图、记录详情、双点对比、报告定位和分叉。
- `code_stats`、`gpu_kernel`、`ic_vivado` 三套预设及样例。

### 3.2 明确后置

- 3D 散点图、Roofline 叠加、多人实时协同编辑。
- 自动向远端 push Notes；首版只提供显式导入导出命令和 UI 操作。
- 分布式签名、密钥管理和跨团队身份体系；首版只保留可扩展的 `record_hash` 与签名槽位。
- 任意 shell 命令的“可靠静态路径分析”。Bash 写保护由沙箱执行，而不是靠正则猜命令意图。
- 默认开启的手工指标模式。`UNVERIFIED` 仅保留协议与调试能力，不参与推荐。

### 3.3 对原策划的必要修正

#### Git Notes 不是不可篡改存储

Notes 不改变 Commit Hash，但本身可以被覆盖、删除或推送伪造内容。因此：

- 本地 append-only Journal 是运行时的主索引，Notes 是同步载体。
- Notes 只存有界摘要、记录哈希和报告哈希，不存大型报告正文。
- 导入 Notes 时重新执行 Schema 校验、Commit 绑定和证据校验，不直接信任 `trust_level`。
- 同一 Commit 的更新使用带 `revision` 的 envelope；冲突不得静默覆盖。

#### Worktree 是隔离副本，不是安全沙箱

Worktree 能避免工作区串改，却不能阻止同一 OS 用户下的 Agent 或评测脚本修改受保护文件。首版采用两层口径：

- `VERIFIED` 表示“固定快照、托管执行、基线匹配、证据完整且校验通过”。
- 记录另存 `isolation: "process" | "sandbox" | "external"` 与 `sandbox_enforcement`。
- 只有 `sandbox.confine()` 返回有效约束且运行后受保护文件哈希不变时，UI 才显示“OS 强制隔离”。普通 Worktree 运行不得宣传为绝对防篡改。

#### 外部产物的三项检查不是密码学证明

`mtime`、Commit 水印都可伪造，相同报告哈希也可能来自合法的无变化结果。因此：

- 外部产物最多授予 `ARTIFACT`，不与强隔离运行混同。
- 重复哈希作为重放警告，不能单独作为拒绝依据。
- 必须结合新运行目录、Commit 水印、产物清单和基线哈希；未来可用签名 runner 提升保证。

## 4. 总体架构

```text
DSH Agent Tools ───────────────┐
                               │
DSH Right Sidebar ── Remote ───┤
                               v
                    Milestone Host Service
                    ├── Project & Baseline Registry
                    ├── Evaluation Orchestrator
                    │   ├── Git Snapshot / Detached Worktree
                    │   ├── Subprocess + Sandbox + Jobs
                    │   └── Run Manifest / Cancellation
                    ├── Extractor / Formula / Constraints
                    ├── Pareto & History Query
                    ├── Journal Store / Notes Sync
                    ├── Telemetry Projection
                    └── Protection Policy
                               │
                 .dsh/milestone/ + refs/notes/milestone
```

### 4.1 DSH 扩展点映射

以下接口已在当前安装中通过运行时 Inspect 核对；升级 DSH 时应重新核对。

| 能力 | 当前 DSH 扩展点 | 使用方式 |
| --- | --- | --- |
| Agent 工具 | `ctx.tools.register()` | 注册四个工具，按工作区是否初始化条件激活 |
| 文件工具保护 | `ctx.tools.guard()`、`fs/write-intent`、`fs/edit-intent`、`fs/delete-intent` | 拦截已声明路径；同步拒绝，不改写其他插件决策 |
| 提示词 | `ctx.systemPrompt.section()` | 注入简短闭环守则，不监听 `system-prompt/assemble` 添加文本 |
| Agent 生命周期 | `agent/created` / `agent/disposed` | 注册 Agent 范围的保护和完成通知，并双向保存 disposer |
| 后台任务 | `ctx.jobs` | 关联 `run_id`、Session owner、日志 ring、取消与终态 |
| 进程执行 | `ctx.subprocess.spawn()` | 使用 argv、cwd、stdio 上限和 AbortSignal，不默认经过 shell |
| 强制隔离 | `ctx.sandbox.confine()` | 包装 argv；不可用时降级并显式记录，不伪装为强制隔离 |
| 用户分叉 Worktree | `ctx.worktrees.create()` | 从历史 Commit 创建用户可见分支并进入；与临时评测 Worktree 分开 |
| Session Token | `ctx.sessionProjections`、`ctx.tokenMeter` | 从现有事件派生；usage 优先，估算显式标记 |
| 插件元数据/基线索引 | `ctx.storageDomain` | 保存插件级基线索引和游标，不替代项目 Journal |
| 右侧栏内容 | `sidebar.right.pane.tab`、`sidebar.right.pane.tab.title` | 以 `milestone` key 注册 React 页面和标题 |
| 客户端服务 | `ctx.remote`、`ctx.locale`、`ctx.slots`、`ctx.layout` | 数据调用、本地化、注册和全屏交互 |

注意：`rightbar` 与 `rightbar.session` 是已有单例所有者，不得替换。Sprint 0 需验证“新增并打开自定义 Tab 类型”的公开入口；只注册 body renderer 而没有打开入口不算完成。

## 5. 建议工程结构与技术选型

```text
dsh-milestone/
├── package.json
├── cordis.patch.yml
├── tsconfig.json
├── src/
│   ├── shared/
│   │   ├── schema.ts           # Schema/Record/Remote DTO 与版本
│   │   ├── errors.ts           # 稳定错误码
│   │   └── pareto.ts           # 纯函数，可在 Host 单测
│   ├── host/
│   │   ├── index.ts            # apply/inject/Config/effect 生命周期
│   │   ├── service.ts          # UI 与 Tool 共用业务入口
│   │   ├── tools.ts            # 四个 Agent Tool 的薄适配层
│   │   ├── project.ts          # 初始化、基线与仓库身份
│   │   ├── runner.ts           # 编排、状态机、取消与恢复
│   │   ├── git.ts              # Commit、Worktree、Notes、Diff
│   │   ├── extractors.ts       # Regex/JSONPath/CSV
│   │   ├── formula.ts          # AST、依赖拓扑与安全求值
│   │   ├── store.ts            # Journal、锁、快照与索引重建
│   │   ├── telemetry.ts        # Session Projection 与 Token 口径
│   │   └── protection.ts       # 文件意图保护与路径规范化
│   ├── client/
│   │   ├── index.ts            # Client 工厂与 Slot 注册
│   │   ├── MilestonePanel.tsx
│   │   ├── EvolutionChart.tsx
│   │   ├── ParetoChart.tsx
│   │   ├── RecordDetails.tsx
│   │   ├── CompareView.tsx
│   │   └── api.ts              # Remote DTO、订阅和错误处理
│   └── presets/
│       ├── code_stats.json
│       ├── gpu_kernel.json
│       └── ic_vivado.json
├── tests/
│   ├── fixtures/               # 小型报告、公式、Pareto、Git 仓库
│   ├── unit/
│   ├── integration/
│   └── e2e/
├── locale/{en,zh}.json
├── docs/DETAIL.md
└── icon.svg
```

技术选择：

- Host 与共享内核使用 TypeScript；核心算法尽量保持无 DSH 依赖，便于快速单测。
- Client 使用 React 和 DSH 动态模块格式，React 来自 Host 模块表，不重复打包。
- 图表建议采用可按需引入的 ECharts；不引入完整 3D 包，直到对应需求排期。
- JSON Schema/Zod 同时用于配置、Journal 和 Remote 边界校验。
- JSONPath 仅允许只读定位表达式；Regex 使用具备线性时间保证的实现或显式超时与输入上限。
- 公式使用带 AST 的表达式库，遍历并只放行白名单节点；禁止 `eval`、`Function`、属性访问和任意函数调用。
- 所有第三方依赖锁定版本，Client 产物使用 DSH 当前部署的构建方式生成。

## 6. 数据协议与存储设计

### 6.1 三类配置必须分开

| 配置 | 位置 | 修改者 | 用途 |
| --- | --- | --- | --- |
| 插件运行配置 | DSH Bundle `Config` / Profile patch | 人类 | 并发数、输出上限、默认信任策略、是否允许调试模式 |
| 项目评测配方 | `.dsh/milestone/schema.json` | 初始化工具或人类；变更需重新定基线 | argv、提取器、公式、约束、保护文件 |
| 已锁定基线 | Host `storageDomain` + Journal 中的基线记录 | 仅人类 UI/配置操作 | `baseline_id`、配方哈希、保护环境哈希、创建时间 |

`.dsh/milestone/` 默认加入 `.git/info/exclude`，避免自动修改用户已跟踪的 `.gitignore`。每次运行将配方复制到 Run Manifest；即使本地配方随后改变，也能解释历史记录。

### 6.2 项目目录

```text
.dsh/milestone/
├── schema.json
├── records.jsonl
├── runs/
│   └── <run_id>/
│       ├── manifest.json
│       ├── stdout.log
│       ├── stderr.log
│       └── artifacts/
└── locks/
```

- 大报告保存在 `runs/<run_id>/artifacts/`，记录相对路径、大小和 SHA-256。
- 清理临时 Worktree 之前先复制声明的证据文件；链接目标必须经过 realpath 与 containment 检查。
- 对 stdout/stderr、单文件和总产物设置上限，超限为明确错误或有界截断状态。

### 6.3 Schema v1 调整

原策划的指标定义保留，但执行配置优先使用结构化形式：

```json
{
  "schema_version": 1,
  "project_name": "demo",
  "preset": "code_stats",
  "eval_pipeline": {
    "executable": "node",
    "args": ["scripts/eval.mjs"],
    "cwd": ".",
    "timeout_sec": 300,
    "use_worktree": true,
    "protected_files": ["scripts/eval.mjs", "tests/**"]
  },
  "raw_metrics": {},
  "derived_metrics": {},
  "constraints": []
}
```

如保留 `command` 字符串兼容形式，必须显式声明 `shell: true`；预设与文档默认使用 `executable + args`，避免 shell 注入和跨平台分词歧义。

### 6.4 Journal 采用事件信封

`records.jsonl` 不覆盖旧行。每行包含：

```json
{
  "journal_version": 1,
  "seq": 42,
  "event_id": "evt_...",
  "type": "record.committed",
  "occurred_at": "2026-11-30T10:00:00Z",
  "repo_id": "repo_...",
  "payload": {}
}
```

首版事件类型：

- `project.initialized`
- `baseline.locked`
- `run.started`
- `run.finished`
- `record.committed`
- `annotation.added`
- `notes.exported`
- `notes.imported`

查询层将事件归约为 Run、Record 和 Annotation 视图。这样异步状态、事后复盘和 Notes 同步都不需要修改历史行。

### 6.5 Metric Record 必备字段

在策划示例基础上统一为以下分组：

- `record_id`、`schema_version`、`repo_id`、`revision`。
- `commit`：完整 object id、`parents[]`、`branch_at_start`、`committed_at`。合并提交不能只保存单个 parent。
- `run`：`run_id`、触发者、Session/Tool Call ID、开始结束时间、执行器、隔离级别、插件版本。
- `provenance`：可信等级、`baseline_id`、配方哈希、环境哈希、污染原因、退出码、产物清单。
- `telemetry`：实测/估算口径、Token 增量与累计值、Tool Call 数、评测耗时。
- `raw_values`、`computed_values`：只允许有限 JSON number 或 `null`，禁止写入 NaN/Infinity。
- `constraint_results[]`：逐项保存表达式、结果、严重级别和诊断。
- `agent_notes`：假设与观察分开；观察通过后续事件追加。
- `record_hash`：对规范化、排除签名字段后的内容计算，供 Notes 校验。

执行状态独立为 `queued | running | succeeded | failed | cancelled | interrupted`。只有执行成功、提取完整且公式/约束均已计算的记录才进入指标查询；硬约束失败是有效实验结果，不等同于执行失败。

### 6.6 一致性与恢复

- 单仓库写入经异步互斥串行化；跨进程使用锁文件或明确的单写者约束。
- Journal 追加后 flush；Manifest 采用临时文件 + atomic rename。
- 启动时校验最后一条完整行，损坏尾部隔离并报告，不能静默丢弃整份历史。
- 重启后将本进程遗留的 `queued/running` 标记为 `interrupted`；除非外部 runner 能提供持久句柄，不声称自动续跑。
- 内存索引和图表缓存可从 Journal 重建，不能成为唯一数据源。

### 6.7 Git Notes envelope

- 使用完整 Commit object id，短 Hash 仅用于显示。
- envelope 包含有界 Record 摘要、`revision`、`record_hash`、产物哈希和格式版本。
- 导出前检查已有 Note，保留旧 revision；禁止无条件 `add -f` 覆盖未知内容。
- 导入按 `record_id + revision` 去重，非法或冲突记录进入隔离列表。
- push/pull 是用户显式操作，并展示远端、冲突和结果；首版不做后台自动推送。

## 7. 核心执行管线

### 7.1 初始化

1. 从当前 Session 解析工作目录和 Git common root，生成稳定 `repo_id`。
2. 校验项目未初始化，选择预设并实例化 Schema。
3. 校验提取器、公式 DAG、约束、保护路径和输出限制。
4. 写入本地 Schema、排除规则和第一条 Journal。
5. 生成 `baseline_id` 与初始环境哈希；后续改基线只能走人类专用操作。

`milestone_init_project` 不得覆盖已有配置，也不得静默重置历史。

### 7.2 `milestone_run_eval`

1. 校验假设长度、工具参数和项目状态；参数中不存在任何指标值字段。
2. 收集 Git 状态，检查受保护文件变更。
3. 固定代码快照：
   - 干净工作区直接使用 HEAD；
   - 需要自动提交时，调用者必须给出 `commit_paths` 和 `commit_message`；只 stage 明确路径；
   - 存在未包含的其他改动则返回 `DIRTY_WORKTREE`，不得提交用户无关修改。
4. 记录完整 Commit、parents、当前分支和 Session 游标，创建 `run_id` 与 `run.started`。
5. 新建唯一运行目录；异步模式使用 `git worktree add --detach <run_dir> <commit>`，而不是切换主工作区。
6. 复制并冻结配方，计算受保护文件、提取器、公式、执行命令及工具版本的联合哈希。
7. 使用新构建目录，清理策略只作用于该 Run 拥有的路径，避免复用旧报告。
8. 经 `sandbox.confine()` 包装 argv，再由 `subprocess.spawn()` 启动；接入 Jobs、日志上限、超时和取消。
9. 进程退出后再次核对受保护文件哈希，并收集声明产物及其哈希。
10. 运行 Extractor，保存每个值的来源文件、行号/JSONPath、匹配文本摘要。
11. 拓扑求值衍生指标，逐项计算硬约束，判定可信等级。
12. 原子追加 Record，更新 Job 与 UI revision，向 Agent 返回有界摘要。

主工作区继续变化不影响已固定的 Commit 和运行目录。临时 Worktree 只有在证据复制完成后才清理；清理失败保留路径并告警。

### 7.3 可信等级判定

| 等级 | 必要条件 | 默认进入 Pareto |
| --- | --- | --- |
| `VERIFIED` | 托管运行、固定干净快照、基线匹配、受保护文件复核通过、产物新鲜且提取完整 | 是 |
| `ARTIFACT` | 外部运行证据链通过，Commit 绑定、配方基线和产物清单完整 | 是，但显示外部来源 |
| `TAINTED` | 基线/保护环境变化、运行后保护文件变化、脏快照或其他污染 | 否 |
| `UNVERIFIED` | 人类显式开启的调试自报或证据不足 | 否 |

任何等级都附带 `isolation` 和原因列表。可信等级由 Host 根据证据计算，导入数据不能自报升级。

### 7.4 外部产物导入

作为独立的 Host Service 方法实现，首版通过 UI/命令调用，不扩展 Agent 填数入口：

1. 用户选择 Commit 与产物目录。
2. 校验水印、mtime、路径、格式和大小；mtime 只作为辅助证据。
3. 计算哈希并检查重放警告；相同哈希不自动判定作弊。
4. 使用当前锁定配方提取与计算，生成 `ARTIFACT` 或 `TAINTED`。
5. 保存导入者、时间、原始路径和警告，不复用 `VERIFIED` 标记。

### 7.5 Token 统计口径

- 通过 Session Projection 折叠现有 `assistant/message`、`tool/call`、`tool/result` 和结束事件，不新增自定义 Session Event 类型。
- Provider `usage` 存在时记为 `reported`；缺失时用 `tokenMeter` 估算并记为 `estimated`，二者分别累计。
- Record 同时保存 `session_id`、事件游标、模型/Provider（若可用）和 `delta_tokens`。
- 项目累计值按 Session 去重；Fork 继承事件不能重复收费。
- **决策（已确认）**：项目累计 Token 包含子 Agent Session；按 Session 树归集，并记录每个 Session 的来源与是否计入。
- `tokenMeter.measure()` 的压力/估值不直接称为账单 Token；UI 对估算值显示不同标识。

## 8. Agent Tools 与共享 Service API

### 8.1 工具定义

| 工具 | 输入要点 | 返回要点 | 关键限制 |
| --- | --- | --- | --- |
| `milestone_init_project` | `preset`、项目名、必要的预设参数、自定义衍生指标 | `repo_id`、`baseline_id`、Schema 摘要 | 不覆盖已有项目；改基线不在此工具中 |
| `milestone_run_eval` | `hypothesis`、`commit_message?`、`commit_paths?`、`async_worktree`、`wait?` | `run_id`、Commit、状态；完成时附指标摘要和约束结果 | 无数值入参；脏树 fail closed；长任务有界返回 |
| `milestone_annotate` | `record_id` 或完整 `commit_hash`、`observation` | 新 annotation revision | 只能追加观察，不能改原始值、假设或可信等级 |
| `milestone_query_and_branch` | `action`、目标指标、过滤条件、`target_commit_hash?`、`new_branch_name?`、分页游标 | 历史摘要、Pareto IDs 或新 Worktree 信息 | 默认排除污染/无效解；分叉前检查工作区 |

工具输出限制：默认历史 50 条、文本字段有长度上限、错误包含稳定 `code` 与可执行建议。完整报告通过 Record/Artifact ID 获取，不直接倾泻到模型上下文。

### 8.2 Host Service 方法

建议至少拆分为：

- 项目：`initialize()`、`getProject()`、`lockBaseline()`（人类专用）。
- 运行：`startEval()`、`getRun()`、`listRuns()`、`cancelRun()`、`importArtifacts()`。
- 记录：`getRecord()`、`queryHistory()`、`annotate()`、`queryPareto()`。
- 导航：`compare()`、`openEvidence()`、`branchFrom()`。
- 同步：`exportNotes()`、`importNotes()`、`getSyncStatus()`。

UI 和 Tool 必须调用同一方法并获得相同错误语义。`lockBaseline`、解除保护、手工指标开关、远端 push 等授权操作只出现在人类入口。

### 8.3 提示词注入

使用 `ctx.systemPrompt.section()` 注册短守则，内容只保留：

1. 不修改受保护基准。
2. 优化后先运行评测，再基于真实结果写观察。
3. 连续三次无改善或硬约束失败时查询 Pareto。
4. 工具返回的可信等级、污染和估算标记必须保留，不能改述为更强保证。

具体参数规则放在 Tool Schema，不在系统提示词、工具描述和参数描述中重复。

## 9. UI 实现计划

### 9.1 页面结构

```text
Milestone
├── 项目/基线状态、运行中队列、同步与设置入口
├── Evolution / Pareto / Runs 三个视图
├── 指标轴、分支、可信等级、硬约束和 Token 口径筛选
├── 图表主区域
└── Record 详情 / 双点对比抽屉
```

- 通过 `sidebar.right.pane.tab` 与对应 title Slot 注册，不替换 Host 右栏。
- **决策（已确认）**：面板形态采用右侧栏 Tab；需要同时注册 page type、body/title Slot，并通过 `ctx.sidebarRight.openTab(kind)` 打开，而不是只注册渲染器。
- 使用 `--dsw-alias-*` 主题 token、`ctx.locale` 和 Host 的间距/控件模式。
- 窄栏显示摘要和单图，利用现有全屏能力展开复杂图表；适配键盘、Tooltip 和空/加载/错误状态。
- 不操作宿主 DOM，不从 Host 页面 iframe 嵌入，不直接加载 Harness UI 私有组件包。

### 9.2 数据更新

- Host 维护项目级 `revision`，Record/Run 变化时发布轻量通知；Client 按当前筛选游标增量拉取，不轮询整个 Journal。
- Session 内 Token 视图使用 `sessionProjections` 的 `wire.view`；跨 Session 项目记录由 Host 聚合。
- Pareto 结果在 Host 计算并随查询返回，Client 只负责渲染阶梯连线和交互，避免两套算法漂移。
- 大历史采用服务端分页与按 Commit/时间抽稀；详情按需加载。

### 9.3 图表与交互

**EvolutionChart**

- X 轴：拓扑一致的 Commit 顺序、时间、累计 Token。
- 左/右 Y 轴各选一个指标；支持 Baseline/Target 线。
- 分支连线依据 `parents[]`，不能按分支名猜测父子关系。
- 对缺失、null、失败和估算点使用明确断线或标记。

**ParetoChart**

- X/Y 可选目标，颜色映射第三指标或分支。
- 形状同时表达约束与可信等级，不只依赖颜色。
- 默认过滤 `VERIFIED + ARTIFACT`、硬约束通过、环境未污染且目标值有限的点。
- 支持显示被排除点，但不得将其加入默认前沿。

**详情与导航**

- Tooltip/详情卡显示相对父节点的变化、假设、观察、隔离级别和证据警告。
- 点击指标通过已有 Document/文件打开入口定位到保存的报告及行号。
- Shift 选择两点后由 Host 生成 Git Diff 和指标对比，复用现有 Diff/Document 视图。
- 分叉和取消任务等操作显示结果与失败原因；人类授权操作不能由 Agent 间接调用。

## 10. Pareto 与指标算法

### 10.1 统一过滤顺序

1. 仅选择已完成且协议有效的 Record。
2. 应用可信等级、`env_tampered`、分支和时间过滤。
3. 默认剔除任一硬约束失败的记录。
4. 要求所选目标均为有限数值。
5. 将 minimize 原值、maximize 取负后统一为“越小越好”。

### 10.2 非支配计算

- 首版实现通用 O(n²) 算法并加提前退出，满足中小历史；2D 再实现排序扫描优化。
- 相同向量使用确定性规则去重，保留最早或最新记录的策略必须固定并写入返回元数据。
- 最终按目标值、`record_id` 稳定排序，保证 UI 与 Agent 输出可复现。
- 返回 `frontier_ids`、`dominated_ids`、`excluded[]`（含排除原因）和算法输入摘要。
- 前端阶梯线由同一前沿点集生成，不重新决定支配关系。

### 10.3 公式与提取诊断

- 公式编译阶段构建依赖 DAG，检测未知变量、循环依赖和非法节点。
- 求值阶段捕获除零、溢出、非有限数，输出 `null + diagnostic`，不允许一个公式异常抹掉原始指标。
- 每个原子指标保存来源位置和解析后的原始 token，便于复核整数/浮点解析。
- Vivado 等报告使用固定 golden fixtures 覆盖空值、负数、科学计数法、表头变体和重复匹配。

## 11. 安全与威胁模型

| 威胁 | 首版控制 | 剩余边界 |
| --- | --- | --- |
| Agent 手填指标 | Tool Schema 无数值字段，Store 只接受引擎产物 | 调试模式明确标为 `UNVERIFIED` |
| 复用旧报告 | 新 Run 目录、固定 Commit、产物哈希与清单 | 外部导入仍低于托管运行 |
| 修改 TB/XDC/Benchmark | 文件意图 Guard、基线哈希、运行后复核、沙箱 | 普通 Worktree 不能防御同用户恶意进程 |
| Bash 绕过路径 Guard | 不尝试静态猜 shell；评测经 `sandbox.confine()` | `danger-full-access` 下不能宣称 OS 防护 |
| 报告路径逃逸/软链接 | `fs.resolve`、`fs.contains`、lstat 与大小限制 | 外部工具自身行为仍需隔离 |
| 公式代码注入 | AST 白名单、纯数学函数、无属性访问 | 第三方解析器需安全审查和固定版本 |
| Regex/文件导致 DoS | 线性时间 Regex 或超时、输入与产物上限 | EDA 大文件需流式读取 |
| Notes 被伪造或覆盖 | 重新校验、revision、record hash、冲突隔离 | 无签名时不提供作者身份保证 |
| Token 重复或虚报 | Session 游标、usage 优先、估算分账 | 不同 Provider 的 usage 口径可能不同 |

安全文案必须与实现一致：路径 Guard 是 DSH 工作流保护，不等于恶意代码边界；`VERIFIED` 是证据等级，不是对宿主管理员或同权限进程的绝对防御。

## 12. 测试与验收策略

### 12.1 单元测试

- 三类 Extractor：正常、缺失、重复、非法数值、大文件、来源定位。
- 公式：DAG、循环、未知变量、白名单绕过、除零、NaN/Infinity。
- 约束：硬/软约束、null、边界值。
- Pareto：minimize/maximize 混合、重复点、被支配点、排除原因、稳定排序。
- 哈希：规范化序列化、字段变更敏感性、Notes envelope 校验。
- Journal：追加、归约、revision、损坏尾行、索引重建。
- Token：usage/estimated、Fork、跨 Session 去重和游标推进。

### 12.2 Git 与运行集成测试

使用临时 Git 仓库覆盖：

1. 干净 HEAD、指定路径自动提交、包含其他改动时拒绝。
2. Notes 写入前后 Commit object id 不变，导入导出去重，冲突不覆盖。
3. Detached Worktree 与主工作区互不影响，证据复制后才清理。
4. 非零退出、超时、取消、输出超限、提取失败和重启 reconciliation。
5. 受保护文件在运行前或运行后改变时正确降级为 `TAINTED`。
6. 软链接、绝对路径、`..` 和产物逃逸被拒绝。
7. 四个 Tool 的 Schema 均不存在直接写入原始/衍生指标的通道。

### 12.3 DSH 端到端测试

- 安装 Bundle 后在新 Session 验证四个 Tool、提示词、保护规则和卸载清理。
- 仅通过 Agent Tool 完成初始化、三次提交评测、复盘、历史/Pareto 查询和分叉。
- 通过 UI 重复关键操作，对比状态、返回值和失败原因与 Tool 路径一致。
- 验证右侧栏 Tab 可实际打开，而非只有 Slot 注册；检查刷新、Session 切换和后台完成刷新。
- 检查中英文、亮暗主题、窄栏/全屏、键盘操作、空态、错误态和浏览器控制台。
- 验证用户专用基线/解锁操作不能被 Agent 调用。
- 测试后恢复测试期间改变的 Profile、工作区分支和用户状态。

### 12.4 垂直场景验收

| 场景 | 最小验收 |
| --- | --- |
| `code_stats` | 无外部硬件完成三次迭代；LOC/单测指标准确，能画出历史与前沿 |
| `gpu_kernel` | 样例 Benchmark 受保护；误差超标被硬约束剔除；TFLOPS 与 golden 结果一致 |
| `ic_vivado` | golden 报告全部解析正确；样例工程异步运行；WNS/Fmax/资源/功耗可追溯到报告行 |

Vivado 无法在安装环境运行时，必须区分“报告解析 fixture 已通过”和“真实 EDA 端到端未验证”，不能以后者已完成的口径交付。

## 13. 六周实施路线

### 第一阶段：零信任内核与 MVP 闭环（第 1–2 周）

#### 第 1 周：工程骨架、协议与确定性内核

- 完成 Sprint 0 技术验证：Bundle 构建、Host Service Remote、自定义 Right Tab 打开入口、Client 热更新链路。
- 建立 TypeScript 工程、Bundle metadata、共享 DTO、稳定错误码和测试框架。
- 实现 Schema v1、项目初始化、基线锁定、路径规范化。
- 实现 Journal、Run Manifest、内存索引重建、Git 基础适配和 Notes envelope。
- 实现 Regex/JSONPath/CSV、公式 DAG、约束与 Pareto 纯函数。

**出口门禁**：核心单测通过；临时仓库 Notes round-trip 不改 Commit；无 UI 的初始化/记录/查询库可用。

#### 第 2 周：托管执行与四个 Agent Tools

- 实现同步执行、固定 Commit、受控自动提交、产物复制和可信等级。
- 接入 `subprocess`、`sandbox`、基础 Jobs 抽象和取消/超时。
- 实现四个 Tools、系统提示词、DSH 文件意图保护。
- 完成 `code_stats` 预设和 Session Token Projection。
- 打通“初始化 -> 改代码 -> 评测 -> 复盘 -> 查询/分叉”无 UI 闭环。

**出口门禁**：Agent 在新 Session 独立完成三次真实迭代；安全与 Git 集成测试通过；所有指标均有证据位置。

### 第二阶段：侧边栏 UI 与 Pareto 导航（第 3–4 周）

#### 第 3 周：Remote API 与演进视图

- 完成 Host Service Remote、revision 通知、分页和详情懒加载。
- 注册 Milestone Right Tab，完成项目状态、运行队列和空/错/加载态。
- 实现 Commit/时间/Token 三种 X 轴、双 Y 轴、Baseline/Target 和筛选器。
- 完成记录详情、可信徽章、假设/观察和估算 Token 标识。

**出口门禁**：Agent 评测后 UI 无手动刷新即可更新；三种 X 轴数据一致；主题、locale、窄栏可用。

#### 第 4 周：Pareto、溯源与导航

- 实现 2D 散点、第三维颜色、硬约束/信任过滤和前沿阶梯线。
- 实现双点选择、Git Diff、指标对比、报告行定位和一键分叉。
- 完成 Notes 显式导入导出 UI、冲突提示和 Run 取消。
- 完成 UI/Tool 共享操作的一致性测试及第一轮 UX 评审。

**出口门禁**：已知数据集的 UI 与 Tool 前沿完全一致；从任一可信节点可查看证据并安全分叉。

### 第三阶段：垂直套件与长任务产品化（第 5–6 周）

#### 第 5 周：GPU 与 Vivado 预设

- 发布 GPU Benchmark 模板、精度约束、寄存器/显存/延迟提取和 TFLOPS 公式。
- 发布 Vivado Tcl 模板、XDC/TB 保护列表、资源/时序/功耗 golden 提取器。
- 完成各场景示例项目、初始化说明、故障诊断和协议版本测试。
- 对真实硬件/EDA 可用环境执行端到端验证，不可用环境明确标注验证缺口。

**出口门禁**：三套预设均有可重复样例；错误报告和约束失败不会进入默认推荐。

#### 第 6 周：异步长任务、恢复与发布

- 完善 Detached Worktree 队列、并发上限、进度、取消、日志截断和完成通知。
- 完成 Host 重启后的 interrupted 标记、索引重建、孤儿目录和清理策略。
- 执行安全回归、性能压测、长任务 soak test、升级/卸载和新 Session 验证。
- 完成图标、双语插件详情、安装文档、已知限制和发布包内容检查。

**出口门禁**：长任务运行期间主工作区可继续操作；取消/重启不产生伪造成功记录；安装包与文档可交付。

## 14. 总体验收清单

- [ ] 四个 Agent Tool 均无数值写入入口，UI 与 Tool 共用 Host Service。
- [ ] 每条默认推荐记录都绑定完整 Commit、基线、运行清单和产物哈希。
- [ ] Commit Hash 不因指标写入或 Notes 同步改变。
- [ ] 受保护环境改变会降级并默认退出 Pareto，不仅显示警告。
- [ ] Worktree、路径 Guard 和 OS Sandbox 的能力边界在 UI/文档中准确呈现。
- [ ] Pareto 过滤、方向、去重和排序在 UI 与 Agent 间完全一致。
- [ ] 公式无 `eval`/任意函数执行，异常可诊断且不污染 JSON。
- [ ] Token 实测与估算分账，Fork/子 Session 不重复累计。
- [ ] 长任务支持进度、取消、超时、证据落盘和重启状态恢复。
- [ ] 报告可定位，双点 Diff 与历史分叉可用，脏工作区不会被意外提交或覆盖。
- [ ] Notes 导入会重新校验，冲突不静默覆盖，远端同步不自动发生。
- [ ] `code_stats` 完整闭环通过；GPU/Vivado 的真实验证范围如实标注。
- [ ] 插件的中英文 metadata、图标、主题、卸载清理和发布文件均验证。

## 15. 主要风险与应对

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| DSH 自定义 Right Tab 打开入口不完整 | UI 无法交付 | 第 1 周先做最小 Spike；不得替换宿主单例 Slot |
| 强隔离在不同 OS 能力不同 | `VERIFIED` 口径被质疑 | 记录 enforcement，按平台能力矩阵测试并降级显示 |
| 自动提交误包含用户修改 | 数据丢失或历史污染 | 显式 `commit_paths`，其他改动 fail closed |
| 长任务跨重启无法续跑 | 状态悬挂 | Journal reconciliation；首版标 interrupted，不伪造恢复执行 |
| Vivado 报告格式差异 | 指标缺失或误读 | golden fixtures、严格重复匹配、预设版本化 |
| JSONL 大历史性能下降 | UI 和查询变慢 | 分页、增量索引、快照；后续可迁移 SQLite 而保留 Journal |
| Token usage 口径不同 | ROI 误导 | reported/estimated 分开，保存 Provider/Model 与计算规则版本 |
| Notes 冲突与伪造 | 团队同步不可信 | revision、record hash、冲突隔离；后续增加签名 |

## 16. 实施起点

评审通过后，第一批次只创建工程骨架和 Sprint 0 验证，不同时展开所有图表与垂直预设。优先证明以下四件事：

1. Bundle 能安装，Host Service 能被 Client 与 Tool 共同调用。
2. 自定义 Right Tab 能实际打开并遵守 Host 主题和生命周期。
3. 一个临时 Git 仓库能完成“固定 Commit -> 执行 -> 提取 -> Journal -> Notes”。
4. 在可用沙箱与 `danger-full-access` 两种环境下，可信性和 UI 文案均准确降级。

这四项通过后，再按第 1 周出口门禁扩大实现，能够最大限度避免在错误扩展点或不可靠安全假设上返工。
