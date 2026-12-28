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
  <strong>简体中文</strong> · <a href="./readme_EN.md">English</a>
</p>
<p align="center">
  <i>让每一次改进能被看见。 —— dsh-design-milestone</i>
</p>

## 基本理念

本插件是为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 设计的仓库级指标记录与可视化插件。

和 AI 一起做持续优化时，最常见的问题是：**改了很多轮，却说不清到底变好了多少**——对话一长，早期的结果早忘了；靠模型口头汇报数字，又难免出现算错、看错日志，甚至顺手改松测试条件的情况。

**dsh-design-milestone** 想做的事情很简单：把每一次代码提交变成一个**真实、可对比、能回溯的里程碑**：

- **让进步看得见**：每次提交跑完评测，关键指标会自动记录并画成趋势图与多目标权衡图，是稳步提升还是原地打转，打开侧边栏一眼就知道。
- **区分直接汇报与正式记录**：Agent 可以随时汇报本地测试、日志、计算结果或估算，说明来源即可，无需启动或等候 Milestone。只有正式入库的分数必须由插件从评测产物提取，不能手填。
- **让探索不迷路**：所有指标都锚定在对应的 Git Commit 上（通过 `.dsh/milestone/` 与 `refs/notes/milestone` 同步，不改变提交哈希）。一旦走入死胡同，随时可以从历史最优节点切出新分支重新出发。

### 它能用来看什么？（从简单到复杂）

- 🌱 **日常软件开发 · 代码行数随 Session 时长的演进**：追踪仓库的总代码量、最大单文件行数与测试通过率——看看随着开发时间推移，代码是越重构越整洁，还是不知不觉越写越臃肿。
- ⚡ **GPU 算子调优 · 算子性能随 Agent 对话轮数的增强**：每优化一轮 CUDA / Triton 算子就自动跑一次基准测试，看着延迟下降、吞吐（TFLOPS）随对话轮数爬升，同时用硬约束守住精度底线（如误差 $\le 10^{-3}$）。
- 🔬 **IC / FPGA 芯片设计 · 硬件指标随 Token 消耗的变化**：在长周期的 RTL 优化中，把时钟频率（$F_{\text{max}}$）、LUT 面积与功耗画在累计 Token 消耗轴和帕累托前沿上——既能直观权衡 PPA，也能清楚看到多花出去的 Token 究竟换来了多少真实硬件收益。

### 实例：TileLang 算子优化回放

![TileLang 优化回放：RTX 3080 上的反量化矩阵乘吞吐量与累计 Token 消耗](./imgs/tilelang-dequant-matmul.gif)

这段由 Milestone 导出的动画以累计 Token 消耗为横轴，按提交回放 RTX 3080 上反量化矩阵乘（4096³，FP16 × INT4）的吞吐量变化。

## 安装方法

### 安装依赖

- **dsh**（[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)）
- **git**
- **Node.js >= 20**

### 安装插件

本插件以零运行时依赖的 ESM Bundle 形式分发（仓库内已包含预构建的 `client.js`），无需额外编译步骤即可直接安装到 DSH Profile（例如 `web`）：

```bash
# 方式一：直接从 GitHub 安装到 web profile
dsh plugin --profile web add github:Jzjerry/dsh-design-milestone
```

或者先克隆到本地再安装：

```bash
# 方式二：克隆到本地后安装
git clone https://github.com/Jzjerry/dsh-design-milestone.git
dsh plugin --profile web add ./dsh-design-milestone
```

安装完成后启动 DSH 即可使用：

```bash
dsh web
```

### 插件配置项

插件默认通过 [`cordis.patch.yml`](./cordis.patch.yml) 注入配置，可在你的 DSH Profile 覆写中按需调整：

| 配置项 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `milestoneDir` | `.dsh/milestone` | 本地指标日志、schema 与运行记录存储目录（自动加入 `.gitignore`） |
| `protectFiles` | `true` | 是否启用工具层写保护，禁止 Agent 直接修改基准文件与本地存储 |
| `autoInit` | `false` | 在未初始化的 Git 仓库新建会话时是否自动初始化默认预设（默认关闭，避免给每个新仓库落下无意义的基线；项目按需显式调用 `milestone_init_project`） |
| `autoInitPreset` | `gpu_kernel` | 自动初始化时采用的预设名称（仅在 `autoInit: true` 时生效） |
| `maxOutputBytes` | `262144` | 评测子进程日志捕获字节上限 |
| `maxArtifactBytes` | `2097152` | 指标解析读取单个产物文件的字节上限 |
| `publish` | `true` | 每次评测成功后是否同步写入 `refs/notes/milestone` |

## 基本功能

### 1. 隔离托管评测与防篡改写保护

- **隔离快照执行**：调用评测时在仓库级互斥锁内同步锁定 Commit，并在隔离的 `git worktree` 或 OS 沙箱独立克隆（Sandbox Clone）中执行评测流水线；默认后台异步运行，耗时较长的构建或综合任务不会阻塞当前对话。
- **GPU 设备精确直通**：DSH 的 bwrap 沙箱用 `--dev /dev` 挂出全新的 devtmpfs，CUDA/ROCm 算子因此看不到显卡。插件**保留完整 OS 隔离**，只在 `sandbox.confine()` 返回的 argv 里为声明的设备补 `--dev-bind <node> <node>`。在 `schema.json` 的 `eval_pipeline.devices` 里声明能力即可：
  - `["nvidia"]`（`gpu_kernel` 预设默认）：运行时按白名单解析 `/dev/nvidia[0-9]*`、`/dev/nvidiactl`、`/dev/nvidia-uvm*`、`/dev/nvidia-modeset`、`/dev/nvidia-caps/*`；
  - `["rocm"]`：`/dev/kfd`、`/dev/dri/renderD*`、`/dev/dri/card*`；
  - 也可写具体路径（如 `["/dev/nvidia0"]`）限定单卡。
  实际放行的节点会写进 `run.devices` 并显示于记录归档与摘要，`sandbox_enforcement` 仍为 `full`（文件隔离未被削弱）。
  仅 `bwrap` 后端支持；设备不存在、后端不匹配或关掉隔离时都会**显式报错**，而不是静默退化成 `CUDA is not available`。
  如需完全关闭 OS 隔离（非 Linux / 特殊驱动场景），可设 `eval_pipeline.confine: false` 作为最后逃生口——此时记录会标注 `sandbox_enforcement: none`。
- **受保护目录指纹**：目录通配项（如 `common/**`）跳过 Git 忽略且未跟踪的文件，例如 `__pycache__`；已跟踪文件仍参与指纹，显式列出的文件也照常检查。若旧基线确实包含了被忽略的文件，请审阅差异后重锁，不必删除历史。
- **工具层写保护**：通过 `ctx.tools.guard` 拦截针对 `.dsh/milestone/**` 以及预设声明的受保护路径（如评测脚本、约束文件、测试集）的 `write`、`edit`、`delete_file`、`move_file` 与 `apply_patch` 写操作。
- **普通测试随代码演进**：新建 `code_stats` 项目只锁评测入口，不锁 `tests/**`。提交后的测试改动不会导致基线漂移，测试失败仍违反 `tests_green`。结果只代表该提交的测试集；如需固定验收样例，可在 `eval_pipeline.protected_files` 中单独声明 `tests/golden/**`，同时保留评测入口。
- **旧项目按需切换**：使用标准 `code_stats` 入口且仍锁住 `tests/**` 时，在改测试前，让 Agent 通过 `query_history` 获取当前基线 ID，再调用 `milestone_relock_baseline`，传入 `expected_baseline_id`、`reason` 和 `editable_tests: true`。按会话审批策略建立新基线，只移除 `tests/**` 整目录规则，不改历史或其他保护项。已有基线偏差需先单独处理。
- **可信度分级**：
  - **`VERIFIED`**：隔离工作区运行、提交洁净、受保护文件与 schema 环境哈希与基线完全一致、所有指标提取完整。
  - **`TAINTED`**：受保护文件/流水线/schema 偏离基线、存在未提交的无关脏路径、或存在指标提取缺失。`TAINTED` 记录及硬约束违例记录默认自动剔除出帕累托前沿。

### 2. 确定性提取器、安全公式引擎与三层指标治理

- **多格式确定性提取**：支持 **Regex**、**JSONPath** 与 **CSV** 提取器，严格强转数值类型并记录源产物哈希。
- **无 `eval` 衍生计算与硬约束**：内置手写 Pratt AST 数学公式求值器，按依赖拓扑顺序计算衍生指标并评估硬约束条件。
- **三层指标演进治理（`milestone_stage_metrics`）**：
  - **Bootstrap 引导期**（尚无有效 `VERIFIED` 记录）：允许 Agent 自主校准初始预设指标与约束。
  - **Additive 增量期**（已有历史记录后）：新增原始/衍生指标、指标分类或追加约束可自主生效。
  - **Review-required 审批期**：修改或删除既有指标/约束，或在受保护文件偏离基线时，自动通过 DSH 交互审批卡片向人类发起确认，拒绝即安全中止且不改动 `schema.json`。
- **Metric Epoch 隔离与衍生重算**：调整衍生指标公式会立即在读取时重算全部历史记录；修改原始提取器则会切分新基线 Epoch，旧定义下的记录标记为 `OUTDATED_DEFINITION`，在图表与帕累托前沿中与新定义清晰区隔，避免不可比数据混算。

### 3. 开箱即用的内置预设

| 预设 ID | 适用场景 | 典型追踪指标与硬约束 |
| :--- | :--- | :--- |
| `code_stats` | 通用软件工程（默认） | `total_loc`、`code_files`、`max_file_loc`、`avg_file_loc`、`test_pass_rate`；附带零依赖评测模板脚本 `scripts/milestone/eval.mjs`；硬约束 `test_pass_rate >= 1` |
| `gpu_kernel` | GPU 高性能算子调优 | `latency_us`、`p99_us`、`reg_per_thread`、`smem_kb`、`max_abs_error`、衍生吞吐 `tflops`；硬约束 `max_abs_error <= 0.001`；默认声明 `devices: ["nvidia"]`，在保留 OS 隔离的前提下放行 GPU |
| `ic_vivado` | FPGA / IC Vivado 设计 | `lut`、`ff`、`bram`、`wns`、`target_period`、`power_w`、衍生 `fmax_mhz`；保护 `constraints/**` 与 `tb/**`；硬约束 `wns >= 0`、`lut <= 50000` |

### 4. DSH 侧边栏交互式可视化面板

- **趋势视图（Trend）**：支持将横轴切换为**提交顺序**（按 Git 祖先关系排序并按分支连线着色）、**提交时间**、**累计对话轮数**、**累计 DSH 步数**、**累计 Token 消耗**或**累计 Session 用时**；支持线性/对数坐标切换、历史最优包络线、滚轮缩放与键盘步进（`←` / `→` / `Enter` / `Esc`）。
- **指标关系视图（Trade-offs）**：双目标散点图，自动圈选二维帕累托非支配解、绘制提交演进轨迹，并以空心圆与红色 `×` 直观标识非 `VERIFIED` 与硬约束失败记录。
- **记录归档（Archive）**：支持在**全库（Repo）**与**本会话（Session）**范围间一键切换，优先展示指标明细、相对上一可比版本的绝对差值（Δ）、变化百分比与倍数（如 `+11.1% · ×1.11`）及假设/复盘笔记，并将哈希、隔离环境、沙箱执行级别与会话遥测折叠归档。
- **三种阅读风格与中英双语**：内置 **原生 · 简报（Brief）**、**信号 · 仪表舱（Signal desk）**、**纸本 · 实验手记（Field notes）** 三套主题皮肤与动效档位，自动跟随 DSH 客户端语言切换中英文界面。

### 5. Git Notes 双轨同步

每次评测成功后，插件会将完整 journal 与 schema 封装并挂载到对应 Commit 的 `refs/notes/milestone`。在新克隆的仓库或清理 `.dsh/milestone/` 后，首次打开面板或调用工具时可自动从最新 Git Note 还原历史记录。

## 使用方法

### 三句话上手核心用法

装好插件后，你**不需要手写配置文件或背工具名**，直接用自然语言和 Agent 对话就能用起来：

1. **打开即用 / 定制指标**：在 Git 仓库里新建 DSH 会话，插件默认会自动开启基础代码指标追踪；如果你想测自己的指标或接入现有评测脚本，直接告诉 Agent 即可。
2. **改代码 → 自动跑分 → 上图**：每完成一轮修改，Agent 会写下本次改动假设并触发后台隔离评测，真实结果自动写入记录并实时刷新到右侧 **Milestone** 面板。
3. **卡住就回溯分叉**：在面板里随时对比不同提交的趋势与权衡关系；如果连续几轮没有提升，可以让 Agent 查看帕累托最优历史节点并切出新分支继续探索。

### 常用对话示例

你可以直接这样对 Agent 说：

> 💬 “帮我用 milestone 插件建立一个新指标。”  
> *（例如：“帮我用 milestone 插件建立一个新指标，记录构建产物的打包体积。”）*

> 💬 “帮我以这个脚本为根基建立一个性能 milestone。”  
> *（例如指定仓库里已有的 `bench/run.py` 或 `scripts/eval.sh`，让 Agent 自动配置提取规则与硬约束。）*

> 💬 “按这个方案优化一下，改完后跑一次 milestone 评测，顺便把结论记下来。”

> 💬 “最近几轮优化卡住了，帮我查一下当前的帕累托前沿，从最好的那个历史节点切个新分支换个思路试。”

### 完整工作流

1. **初始化项目**：默认不自动初始化；让 Agent 调用 `milestone_init_project` 选择 `gpu_kernel`（GPU 算子）、`code_stats` 或 `ic_vivado`，并按需传 `overrides`（例如 `{"eval_pipeline":{"devices":["nvidia"]}}`）。
2. **提交评测脚本**：如果预设生成了评测模板脚本（如 `scripts/milestone/eval.mjs`），请先将其提交至 Git，以便隔离 worktree / 沙箱克隆中能访问该文件。
3. **迭代与后台评测**：每次修改源码后，Agent 调用 `milestone_run_eval` 传入设计假设（`hypothesis`），工具锁定提交并立即返回 `run_id` 在后台执行，随后通过 `milestone_query_and_branch(action="get_run")` 获取结果（若需阻塞等待可传 `wait: true`）。
4. **实证复盘与帕累托分叉**：评测完成后，Agent 基于真实数值调用 `milestone_annotate` 追加归因分析（`observation`）；若优化停滞或触发约束违例，调用 `milestone_query_and_branch(action="query_pareto")` 与 `checkout_branch` 从最佳历史节点分叉。
5. **在侧边栏实时查看**：点击 DSH 右侧边栏的 **Milestone** 标签页，随时切换横轴（提交顺序 / 时间 / 对话轮数 / DSH 步数 / Token 消耗 / Session 时长）、查看帕累托散点与归档详情。

### Agent 工具一览

| 工具名称 | 功能说明 |
| :--- | :--- |
| `milestone_init_project` | 按指定预设初始化仓库的 `schema.json`、配置 `.gitignore`、安装模板脚本并锁定初始基线 |
| `milestone_stage_metrics` | 在三层治理策略下校准、新增、修改或移除指标与约束定义，并开启新基线 Epoch |
| `milestone_run_eval` | 锁定当前提交，在隔离环境中托管执行评测、确定性提取指标并写入不可变记录 |
| `milestone_annotate` | 为已有记录追加实验后的归因复盘笔记（`observation`），不修改既有数值与假设 |
| `milestone_query_and_branch` | 查询历史记录（`query_history`）、计算帕累托前沿（`query_pareto`）、轮询后台任务（`get_run`）或从历史里程碑切出新分支（`checkout_branch`） |
| `milestone_relock_baseline` | 在人工审阅受保护文件或 schema 改动后，经交互审批锁定新的可信基线 |

### 跨机器同步指标记录

Git 默认不会推送或拉取非分支引用，如需在多台机器或团队成员之间同步历史指标，可执行：

```bash
# 推送指标 Notes 到远端仓库
git push origin refs/notes/milestone

# 在其他机器拉取指标 Notes
git fetch origin refs/notes/milestone:refs/notes/milestone
```

### 重置本地 Milestone 项目

仅在确实需要从零开始时重置；调整指标或评测配置应优先使用规则变更或重锁基线。先等待评测结束并关闭该项目的 Milestone 会话，再归档本地存档目录（默认 `.dsh/milestone`）和 Git 的 `refs/notes/milestone`。**只挪走本地存档不算重置**：插件会从活动 Notes 引用恢复项目。

若活动 Notes 引用存在，先用 `git update-ref refs/notes/milestone-backup-YYYYMMDD refs/notes/milestone` 建立一个未使用的备份引用并核对其指向，再用 `git update-ref -d refs/notes/milestone` 移除活动引用（仅影响本地）。移走本地存档后，显式运行 `milestone_init_project`。不要在重置后立刻把旧 Notes 拉回同一个活动引用。

### 本地开发与测试

如需修改前端面板或 Host 逻辑，可在仓库目录运行：

```bash
npm install
npm run build:client   # 使用 esbuild 将 client.src.js 打包为单文件 client.js
npm test               # 运行 Node 内置测试套件
```

更多架构细节、规则演进机制与限制说明请参阅 [docs/DETAIL.md](./docs/DETAIL.md)。

## 鸣谢

- [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) —— 提供插件生命周期、工具拦截护栏、沙箱隔离与侧边栏 UI 扩展能力。
- [Chart.js](https://www.chartjs.org/) 与 [chartjs-plugin-zoom](https://www.chartjs.org/chartjs-plugin-zoom/) —— 为趋势折线图、帕累托散点图及平滑缩放交互提供底层图表引擎。
- [esbuild](https://esbuild.github.io/) —— 将客户端可视化工作台打包为零运行时依赖的单文件交付产物。

本项目基于 [Apache License 2.0](./LICENSE) 开源。
