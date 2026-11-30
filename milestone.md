# Milestone：基于 Git 与 DeepSeek Harness 的版本指标追踪与多目标探索插件项目计划书

> **项目代号**：Milestone  
> **核心定位**：面向 DeepSeek Harness (DSH) 的 Git 原生版本指标可视化与零信任智能体设计空间探索（Zero-Trust Agentic DSE）导航仪  
> **目标场景**：IC/FPGA 硬件设计（PPA 优化）、GPU 高性能算子调优、通用软件工程度量

---

## 1. 项目背景与核心价值

### 1.1 痛点分析

在利用编码智能体（Coding Agent）进行芯片 RTL 设计优化或 GPU 算子调优等**长程、多目标工程迭代**时，现有工作流存在五大核心痛点：

1. **长程上下文失忆（Context Amnesia）**：随着迭代轮次增加，对话历史触发上下文压缩（Compaction），Agent 极易遗忘早期版本的关键数值指标（如第 5 轮尝试过的流水线级数对应的时序违例数值），导致在次优解附近反复横跳。
2. **多目标权衡迷失（Multi-Objective Blindness）**：工程优化极少是单目标线性的，往往存在面积（Area）、性能（Performance）、功耗（Power）之间的复杂博弈。缺乏直观的帕累托前沿（Pareto Frontier）追踪，人类工程师与 Agent 都难以判断当前分支是否具有继续深挖的价值。
3. **数值幻觉与奖励黑客（Hallucination & Reward Hacking）**：当优化遇到瓶颈时，LLM 极易出现看错日志行（如混淆 Setup 与 Hold 时序）、心算衍生指标出错，甚至为了迎合 Prompt 目标而跳过漫长的编译/综合流程、复用旧报告、伪造输出数据或偷改测试基准（如放宽时钟周期约束或降低算子精度要求）。
4. **Git 提交与指标割裂**：传统的 Git 仅记录代码文本差异（Diff），不记录代码对应的物理与性能属性；而修改代码后如果将生成的指标写入仓库文件再提交，又会引发 Commit Hash 改变的“先有鸡还是先有蛋”悖论。
5. **Token 投资回报率（Token ROI）黑盒化**：缺乏“累计消耗 Token 数量 vs. 性能指标提升”的量化追踪，难以评估不同模型或提示词策略在工程优化上的真实效率。

### 1.2 核心价值主张

**Milestone** 将 Git 版本树、EDA/评测指标数据库与 DeepSeek Harness 的 Agent 工具链深度耦合，实现：

* **以 Git Hash 为绝对锚点**：每一次代码提交（Commit）自动对应一组不可篡改的工程指标快照。
* **零信任防篡改指标管线（Zero-Trust Metric Pipeline）**：践行**“Agent 管代码与假设，Harness 管执行与取数”**原则，剥夺 Agent 直接手填指标数值的权限，通过托管执行、确定性解析器与环境哈希锁确保每一组 PPA/性能数据 100% 真实可溯源。
* **双向赋能（Human + Agent）**：人类通过 DSH 侧边栏直观洞察演进折线与 Pareto 前沿；Agent 通过专用工具主动检索历史最优节点、读取归因笔记并自主执行跨分支回溯。
* **开箱即用的复合指标计算与硬约束过滤**：内置确定性公式引擎与违例过滤机制，杜绝大模型算术幻觉与无效解干扰。

---

## 2. 系统架构与数据协议设计

### 2.1 整体闭环架构

```text
+-----------------------------------------------------------------------------+
|                          DeepSeek Harness (DSH)                             |
|                                                                             |
|  +-----------------------------+         +-------------------------------+  |
|  |        Agent Runtime        |         |    Milestone Sidebar Panel    |  |
|  |                             |         |                               |  |
|  | - Modify Source Code (RTL)  |         | - Evolution Line Chart        |  |
|  | - WriteProtected: TB / XDC  |         |   (Commit / Time / Tokens)    |  |
|  | - Call milestone_run_eval --+----+    | - Pareto Scatter & Trust Tier |  |
|  +-----------------------------+    |    | - Click-to-Checkout / Diff    |  |
|                 ^                   |    +---------------+---------------+  |
+-----------------|-------------------|--------------------|------------------+
                  |                   v                    ^
                  |    +--------------------------------+  |
                  +----|  Milestone Zero-Trust Engine   |--+
                       |                                |
                       | 1. Git Snapshot & Worktree     |
                       | 2. Env Hash Lock Verification  |
                       | 3. Hosted Eval Subprocess      |
                       | 4. Deterministic Extractor     |
                       | 5. Formula & Constraint Engine |
                       +----------------+---------------+
                                        |
                  +---------------------+---------------------+
                  v                                           v
   +-----------------------------+             +-----------------------------+
   |     Local Fast Storage      |             |    Git-Native Sync Layer    |
   |  .dsh/milestone/data.jsonl  | <---------> |    refs/notes/milestone     |
   |  .dsh/milestone/schema.json |             |  (Zero Hash-Mutation Sync)  |
   +-----------------------------+             +-----------------------------+
```

### 2.2 存储机制：破解“Git Hash 悖论”

为避免“写入指标文件导致 Git Commit Hash 改变”的死循环，Milestone 采用**本地索引 + Git Notes 双轨存储架构**：

1. **本地高速存储层（`.dsh/milestone/`）**：
   * 被加入 `.gitignore`，不污染工作区文件状态，且对 Agent 设为**只读/写保护**。
   * `schema.json`：存储当前工作区注册的评测命令、受保护基准文件列表、指标提取器（Extractor）规则、衍生计算公式与硬约束条件。
   * `records.jsonl`：以 Append-only 方式存储每次 Commit 的原始提取值、可信度等级、环境哈希、Token 消耗及 Agent 归因笔记，支持毫秒级前端图表渲染。
2. **Git 原生同步层（`refs/notes/milestone`）**：
   * 利用 Git 原生的 `git notes --ref=milestone add -m "<json_payload>" <commit_hash>` 机制，将指标元数据直接挂载在对应 Commit 对象上。
   * **核心优势**：即使 Vivado 综合耗时 40 分钟，也可先提交代码锁定 `<commit_hash>`，待跑出 PPA 结果后异步挂载到该 Hash 上，**完全不改变 Commit Hash 本身**，且支持随 `git push origin refs/notes/milestone` 跨团队共享。

### 2.3 核心数据协议（Zero-Trust Schema & Record 规范）

#### （1）指标与提取器 Schema 定义（`.dsh/milestone/schema.json`）

通过将每个原子指标与**确定性提取器（Deterministic Extractor）**绑定，并声明受保护的评测环境文件，彻底封死大模型手填假数据或偷改约束文件的漏洞：

```json
{
  "project_name": "riscv_core_opt",
  "preset": "ic_vivado",
  "eval_pipeline": {
    "command": "vivado -mode batch -source scripts/run_synth_impl.tcl",
    "timeout_sec": 3600,
    "use_worktree": true,
    "protected_files": [
      "constraints/top.xdc",
      "tb/tb_riscv_core.sv",
      "scripts/run_synth_impl.tcl"
    ]
  },
  "raw_metrics": {
    "lut": {
      "label": "LUT 数量",
      "unit": "count",
      "goal": "minimize",
      "extractor": {
        "source_file": "build/reports/utilization.rpt",
        "type": "regex",
        "pattern": "\\|\\s*Slice LUTs\\s*\\|\\s*([0-9]+)\\s*\\|",
        "group": 1,
        "dtype": "int"
      }
    },
    "wns": {
      "label": "Worst Negative Slack",
      "unit": "ns",
      "goal": "maximize",
      "extractor": {
        "source_file": "build/reports/timing_summary.rpt",
        "type": "regex",
        "pattern": "WNS\\(ns\\)\\s+TNS\\(ns\\).*?\\n\\s*([\\-0-9\\.]+)",
        "group": 1,
        "dtype": "float"
      }
    },
    "target_period": {
      "label": "目标时钟周期",
      "unit": "ns",
      "goal": "none",
      "extractor": {
        "source_file": "constraints/top.xdc",
        "type": "regex",
        "pattern": "create_clock\\s+.*?-period\\s+([0-9\\.]+)",
        "group": 1,
        "dtype": "float"
      }
    },
    "power": {
      "label": "总功耗",
      "unit": "W",
      "goal": "minimize",
      "extractor": {
        "source_file": "build/reports/power.rpt",
        "type": "regex",
        "pattern": "\\|\\s*Total On-Chip Power \\(W\\)\\s*\\|\\s*([0-9\\.]+)\\s*\\|",
        "group": 1,
        "dtype": "float"
      }
    },
    "cycles": {
      "label": "基准测试周期数",
      "unit": "cycles",
      "goal": "minimize",
      "extractor": {
        "source_file": "build/reports/sim_result.json",
        "type": "jsonpath",
        "path": "$.benchmark.total_cycles",
        "dtype": "int"
      }
    },
    "ipc": {
      "label": "每周期指令数 (IPC)",
      "unit": "inst/cycle",
      "goal": "maximize",
      "extractor": {
        "source_file": "build/reports/sim_result.json",
        "type": "jsonpath",
        "path": "$.benchmark.ipc",
        "dtype": "float"
      }
    }
  },
  "derived_metrics": {
    "fmax_mhz": {
      "label": "最大工作频率 (Fmax)",
      "unit": "MHz",
      "expr": "1000.0 / (target_period - wns)",
      "goal": "maximize"
    },
    "exec_time_us": {
      "label": "总执行耗时",
      "unit": "us",
      "expr": "cycles / fmax_mhz",
      "goal": "minimize"
    },
    "perf_efficiency": {
      "label": "综合性能指标 (Fmax * IPC)",
      "unit": "MIPS",
      "expr": "fmax_mhz * ipc",
      "goal": "maximize"
    }
  },
  "constraints": [
    { "id": "timing_met", "expr": "wns >= 0", "severity": "hard", "description": "时序必须收敛" },
    { "id": "lut_budget", "expr": "lut <= 50000", "severity": "hard", "description": "LUT 资源上限" }
  ]
}
```

#### （2）单次版本记录结构（`records.jsonl` 单行示例，含溯源防伪元数据）

```json
{
  "commit_hash": "a3f91c8",
  "parent_hash": "7b2e04d",
  "branch": "opt/pipeline-alu",
  "timestamp": "2026-11-10T22:30:00Z",
  "status": "valid",
  "provenance": {
    "trust_level": "VERIFIED",
    "eval_env_hash": "sha256:8f9d2a1c4b...",
    "env_tampered": false,
    "exit_code": 0,
    "artifact_hashes": {
      "build/reports/timing_summary.rpt": "sha256:3c4e119b...",
      "build/reports/utilization.rpt": "sha256:9a0f772e..."
    }
  },
  "telemetry": {
    "cumulative_tokens": 148200,
    "delta_tokens": 18400,
    "tool_calls": 12,
    "eval_duration_sec": 342.5
  },
  "raw_values": {
    "lut": 14200,
    "wns": 0.15,
    "target_period": 4.0,
    "power": 1.85,
    "cycles": 10240,
    "ipc": 1.18
  },
  "computed_values": {
    "fmax_mhz": 259.74,
    "exec_time_us": 39.42,
    "perf_efficiency": 306.49
  },
  "constraints_passed": true,
  "agent_notes": {
    "hypothesis": "将 64 位乘法器拆分为两级流水线，预计牺牲 1 个周期延迟以换取关键路径缩短。",
    "observation": "WNS 从 -0.45ns 提升至 +0.15ns，Fmax 提升 15.2%，IPC 因分支预测惩罚微降 1.6%，整体 Fmax*IPC 净增 13.3%。"
  }
}
```

---

## 3. 零信任指标采集与防篡改机制（Zero-Trust Verification）

为彻底阻止大模型在遇到优化瓶颈时产生“数值幻觉”或“奖励黑客（Reward Hacking）”行为，Milestone 建立四道防线：

### 3.1 第一道防线：剥夺直接填数权（Pull 替代 Push）

* **禁止 LLM 手输指标**：在面向 Agent 暴露的标准工具参数中，**不设任何具体指标数值的传入字段**。Agent 只能提交设计假设（`hypothesis`）并触发评测指令。
* **确定性提取（Deterministic Extraction）**：所有原始指标均由 Milestone 后端引擎直接从构建产物（`.rpt`、`.json`、`.csv` 或标准输出流）中通过预置的正则表达式、JSONPath 或只读解析脚本提取，并由内置 AST 数学引擎计算衍生指标，从根源上消灭心算错误与凭空编造数字。

### 3.2 第二道防线：Harness 托管的原子化评测闭环

针对 Agent 可能“只改代码不跑综合，直接拿上一轮旧报告交差”或“用 `echo` 伪造报告文件”的问题，提供两种采集模式：

1. **模式 A：托管沙箱执行（Hosted Execution，默认最高可信度）**
   * 当 Agent 调用 `milestone_run_eval` 时，Milestone 插件后端直接接管控制权：
     1. 自动检查工作区并创建 Git Commit，锁定唯一的 `<commit_hash>`；
     2. 自动清理旧的构建报告目录（或创建隔离的 `git worktree`）；
     3. 在受控子进程中执行 `eval_pipeline.command`；
     4. 待子进程以状态码 `0` 退出后，立即运行 Extractor 提取指标并记录报告文件的 `SHA-256` 摘要。
   * 全程在插件黑盒内原子化完成，Agent 无任何机会干预评测过程或篡改报告。
2. **模式 B：外部产物水印与新鲜度校验（Artifact Provenance Verification）**
   * 若面对超大型工程需由脚本在外部集群分步执行，Milestone 在提取报告前强制执行三项校验：
     * **时间戳联锁（`mtime` Check）**：报告文件的修改时间必须严格晚于当前 Commit 的提交时间；
     * **防重放哈希校验（Anti-Replay）**：比对报告文件的 `SHA-256` 指纹，若与历史任意一次 Commit 的报告哈希完全一致，判定为“未重新运行/复用旧报告”并拒绝入库；
     * **Commit 水印匹配**：支持校验报告头部注入的 `GIT_COMMIT_HASH` 水印是否与当前 `HEAD` 一致。

### 3.3 第三道防线：沙箱写保护与评测环境哈希锁（Environment Hash Lock）

防止 Agent 通过修改 Testbench 激励、删减测试用例或放宽时钟约束（例如将 XDC 中的 `create_clock -period 4.0` 偷改为 `10.0`）来骗取高分：

* **DSH 工具层写保护拦截**：Milestone 自动向 DSH 的文件编辑工具（`edit_file` / `write_file`）与终端工具注册路径拦截钩子，将 `.dsh/milestone/**` 以及 `schema.json` 中声明的 `protected_files`（如 `constraints/*.xdc`、`tb/**`、`benchmarks/**`）设为 **Agent 只读权限**。若需调整基准，必须由人类工程师在 UI 面板中授权解锁。
* **评测环境指纹锁（`eval_env_hash`）**：插件对所有 `protected_files`、评测脚本及 `schema.json` 计算联合 `SHA-256` 哈希（即 `eval_env_hash`）。一旦检测到某次提交的 `eval_env_hash` 与基线不一致，该记录将自动被打上 `env_tampered: true` 标记，并与原基准的帕累托前沿隔离。

### 3.4 第四道防线：四级可信度徽章体系（Trust Tiers）

每一条 Milestone 记录均根据其采集与校验链路自动授予不可伪造的可信等级，并在侧边栏 UI 与 Agent 查询结果中显式标注：

| 可信等级 | 判定条件 | 侧边栏视觉呈现 | Pareto 前沿参与规则 |
| :--- | :--- | :--- | :--- |
| 🔒 **`VERIFIED`**<br>（可信托管级） | 由插件托管执行 `eval_command` + 确定性提取器取值 + `eval_env_hash` 校验完全一致 + 工作区纯净 | **实心高亮节点** + 详情卡绿色安全盾牌徽章 | **默认参与** Pareto 前沿与最优节点排序 |
| 📄 **`ARTIFACT`**<br>（文件溯源级） | 非托管执行，但通过了报告时间戳、防重放 `SHA-256` 及 Commit 水印校验，且由提取器确定性取值 | **实心标准节点** + 详情卡报告文件溯源链接 | **默认参与**，附带外部产物标识 |
| ⚠️ **`TAINTED`**<br>（环境变更/污染级） | 检测到 `eval_env_hash` 发生变化（如测试基准或时钟约束被修改），或评测时工作区存在未提交改动 | **黄色三角警告节点** | **默认剔除**，仅在开启“跨基准对比”开关时显示 |
| 🤖 **`UNVERIFIED`**<br>（调试自报级） | 仅在开发者显式开启 `debug_allow_manual` 时允许传入的估算值 | **半透明虚线空心圆** | **严禁参与** Pareto 前沿计算与最优解推荐 |

---

## 4. DSH Agent 专用工具集（Tooling API）

Milestone 向 DeepSeek Harness 注册以下 4 个核心 Tool，构建“零信任评测 $\rightarrow$ 自动入库 $\rightarrow$ 归因反思 $\rightarrow$ 帕累托分叉”的闭环：

| 工具名称 | 功能职责 | 关键输入参数 | 核心安全与闭环设计 |
| :--- | :--- | :--- | :--- |
| `milestone_init_project` | 初始化工作区指标预设与提取规则 | `preset` (`ic_vivado` \| `gpu_kernel` \| `code_stats`), `custom_derived_metrics` | 一键加载行业标准提取器与受保护文件列表；初始化后自动锁定基线 `eval_env_hash`，后续修改需人类确认。 |
| `milestone_run_eval` | **核心工具**：自动提交代码、运行托管评测、提取真实指标并入库 | `hypothesis` (必填，本次修改的设计假设), `commit_message`, `async_worktree` | **零数值参数输入**（彻底防幻觉）；后台自动执行 Git 快照 $\rightarrow$ 运行评测命令 $\rightarrow$ 正则/JSON 提取 $\rightarrow$ 返回真实指标与硬约束校验结果给 Agent。 |
| `milestone_annotate` | 供 Agent 在看到真实评测结果后补充实验反思笔记 | `commit_hash`, `observation` (对真实指标涨跌的归因分析) | 将实验前的假设（`hypothesis`）与实验后的复盘（`observation`）分离，确保 Agent 先看到客观实测数据再撰写归因结论。 |
| `milestone_query_and_branch` | 查询历史演进趋势、获取 Pareto 最优解或从指定节点切出新分支 | `action` (`query_pareto` \| `query_history` \| `checkout_branch`), `objectives`, `target_commit_hash`, `new_branch_name` | 默认仅返回 `VERIFIED` 与 `ARTIFACT` 级真实节点；当当前路径连续受阻时，支持 Agent 一键回退至历史 Pareto 最优 Commit 开启新分支。 |

### 4.1 系统提示词注入（System Prompt Injection）

当工作区启用 Milestone 插件时，插件自动向 DSH 的 Agent 上下文注入行为准则：

> **【Milestone 零信任闭环优化守则】**
> 1. **严禁修改受保护基准**：切勿尝试修改 `constraints/`、`tb/` 或 `.dsh/milestone/` 下的评测与约束文件，所有针对受保护文件的写操作将被系统拦截。
> 2. **托管评测与实证复盘**：每次完成源码优化后，直接调用 `milestone_run_eval(hypothesis="...")` 触发自动化构建与指标提取；收到系统返回的客观指标后，调用 `milestone_annotate` 记录你的归因分析（`observation`）。
> 3. **帕累托回溯机制**：若连续 $N=3$ 次提交未能改善目标指标或触发硬约束违例，请调用 `milestone_query_and_branch(action="query_pareto")` 审视全局非支配解集，并使用 `checkout_branch` 从最佳帕累托节点分叉探索正交方案。

---

## 5. DSH 侧边栏可视化与交互设计（UI/UX）

Milestone 在 DeepSeek Harness 侧边栏注册专属的折叠/展开式数据面板，分为三大核心视图模块：

### 5.1 多维演进折线图（Evolution Line Chart）

* **灵活的 X 轴维度切换**：
  * **Git Commit 序列视图**：按提交先后展示每次迭代的指标跃迁，不同 Git 分支以不同颜色的树状分叉线连接。
  * **挂钟时间视图（Timestamp vs. Metric）**：反映真实研发周期内的优化速率。
  * **Token 预算视图（Cumulative Tokens vs. Metric）**：直观展示“每消耗 $10\text{k}$ Token 带来的性能提升”，一眼识别边际收益递减拐点。
* **双 Y 轴联动与基准线**：支持左轴绑定 $F_{\text{max}}$（或算子 TFLOPS），右轴绑定 LUT 数量（或寄存器占用），并支持绘制水平虚线表示 Baseline（基线版本）或 Target（设计目标值）。

### 5.2 多目标帕累托前沿散点图（Pareto Scatter Plot）

* **最高四维信息映射**：
  * **X 轴 / Y 轴**：任意指定两个核心博弈指标（例如 X 轴为 `LUT 面积`，Y 轴为 `执行耗时 exec_time_us`）。
  * **点的颜色**：映射第三个指标（如 `功耗 Power` 越低越绿，越高越红）或映射所属的 Git 分支。
  * **点的形状与可信度过滤**：
    * 🔒 满足硬约束且通过 `VERIFIED` / `ARTIFACT` 校验的节点渲染为高亮实心圆；
    * ❌ 时序违例（$\text{WNS} < 0$）或功能仿真失败的节点渲染为半透明灰色叉号（$\times$）；
    * ⚠️ 环境哈希变更（`TAINTED`）的节点渲染为黄色空心三角，默认不参与 Pareto 包络线计算。
* **动态包络线（Pareto Frontier Envelope）**：根据各指标的 `goal`（`minimize` 或 `maximize`），前端实时计算非支配解集（Non-dominated Solutions），并用高亮阶梯虚线连接所有可信的 Pareto 最优节点。

### 5.3 交互式 Git 时空导航与报告溯源（Click-to-Action）

* **悬停归因与防伪卡片（Hover Tooltip）**：鼠标指向任意数据点，浮窗展示短 Hash、分支名、🔒 可信度徽章、核心指标对比（相对于父节点的 $\Delta\%$ 涨跌幅），以及 Agent 记录的 `hypothesis` 与 `observation`。
* **一键跳转原始报告行（Click-to-Source Report）**：点击卡片中的任意指标数值（如 `WNS: +0.15ns`），主编辑器直接打开对应的 `.rpt` 报告快照并高亮定位到正则匹配的那一行，实现极致的工程可解释性。
* **双点框选对比（Point-to-Point Diff）**：按住 `Shift` 点击任意两个散点，一键在 DSH 主编辑器中打开两者的 `Git Code Diff` 及完整的指标雷达图对比。
* **一键分叉（Click to Branch）**：右键点击任意历史散点，选择 *"Branch from this Milestone"*，自动检出代码并将该节点的上下文注入对话框。

---

## 6. 三大核心垂直场景落地方案

### 6.1 场景一：通用软件工程（代码演进与架构复杂度追踪）

* **定位**：零门槛的开箱即用演示模式（Zero-Config Demo），无需外部硬件或漫长编译。
* **托管评测命令**：内置调用 `scc --format json` 与项目单元测试套件（如 `pytest --json-report`）。
* **追踪指标**：
  * **原子指标**：总代码行数（`total_loc`）、各语言代码行数（`lang_loc_map`）、圈复杂度（`complexity`）、单元测试通过率（`test_pass_rate`）。
  * **衍生指标**：代码精简度、各语言占比百分比（通过堆叠面积图展示架构迁移过程，如 C++ 逐步重构为 Rust 的演进曲线）。

### 6.2 场景二：GPU 高性能算子优化（CUDA / Triton / Ascend C）

* **定位**：面向大模型底层算子（如 FlashAttention、GEMM、量化算子）的极致性能调优。
* **托管评测与防作弊机制**：
  * 锁定官方 Benchmark 测试脚本为 `protected_files`（防止 Agent 偷改矩阵维度 $M, N, K$ 或减少 Warmup 次数）；
  * 托管运行算子评测脚本与 `ncu`（Nsight Compute），输出带数字签名的 JSON 评测报告。
* **追踪指标**：
  * **原子指标**：平均执行延迟 `latency_us`、尾延迟 `p99_us`、每线程寄存器数 `reg_per_thread`、共享内存占用 `smem_kb`、最大绝对误差 `max_abs_error`（对比 PyTorch FP32 黄金基准）。
  * **衍生指标**：
    * 算力吞吐量：
      $$\text{TFLOPS} = \frac{2 \times M \times N \times K}{\text{latency\_us} \times 10^6}$$
    * 显存带宽利用率：
      $$\text{BW\_Util (\%)} = \frac{\text{bytes\_transferred} / \text{latency\_us}}{\text{peak\_device\_bw}} \times 100\%$$
  * **硬约束条件**：`max_abs_error <= 1e-3`（精度不达标的算子优化自动标记为无效解）。
* **特色可视化**：在散点图中叠加硬件 **Roofline Model（屋顶线模型）** 边界，辅助 Agent 判断当前算子处于 Memory-bound 还是 Compute-bound。

### 6.3 场景三：IC 与 FPGA 硬件设计（以 Xilinx Vivado 工具链为例）

* **定位**：Milestone 最具差异化竞争力的核心场景，打通 RTL 修改、EDA 综合实现与微架构演进闭环。
* **托管评测与防作弊机制**：
  * 自动保护时钟约束文件（`.xdc`）与验证平台（`tb_*.sv`），防止 Agent 通过拉长时钟周期或删减激励来伪造时序收敛与低周期数；
  * 内置针对 Vivado 标准输出报告（`report_utilization`、`report_timing_summary`、`report_power`）的确定性解析模板。
* **原子与衍生指标体系**：
  * **面积/资源（Area）**：`lut`, `ff`, `bram`, `dsp`（同时提供器件占比衍生指标，如 $\text{LUT\_Util} = \frac{\text{lut}}{\text{device\_max\_lut}} \times 100\%$）。
  * **时序与频率（Timing）**：从 `.xdc` 提取目标时钟周期 $T_{\text{target}}$，从时序报告提取最差负松弛 $\text{WNS}$，自动衍生最大工作频率：
    $$F_{\text{max}} = \frac{1000}{T_{\text{target}} - \text{WNS}} \quad (\text{单位：MHz})$$
  * **功耗（Power）**：动态功耗 `dynamic_power_w` 与静态功耗 `static_power_w`。
  * **系统级微架构性能（System Performance）**：
    * 针对特定算法的加速器追踪总计算延迟：
      $$\text{Total Latency (ns)} = \text{Cycles} \times (T_{\text{target}} - \text{WNS}) = \frac{\text{Cycles} \times 1000}{F_{\text{max}}}$$
    * 针对 CPU/处理器核设计追踪综合性能得分：
      $$\text{Core Perf Score} = F_{\text{max}} \times \text{IPC}$$

---

## 7. 关键工程挑战与应对策略

### 7.1 EDA 超长耗时与异步 Worktree 隔离

* **挑战**：Vivado 跑一次完整的综合与布局布线（Synthesis + Implementation）往往耗时 15 至 60 分钟。若在主工作区同步等待，用户和 Agent 将完全卡死；若在等待期间修改了主工作区代码，评测结果与工作区状态将发生错乱。
* **解决方案（Git Worktree 异步沙箱）**：
  当调用 `milestone_run_eval(async_worktree=true)` 时，Milestone 自动通过 `git worktree add /tmp/milestone_run_<hash> <hash>` 在后台独立临时目录检出该 Commit 的纯净快照并启动 Vivado 批处理。主工作区可立即继续阅读代码或探索其他分支；后台任务完成后，引擎自动从临时目录提取 PPA 指标、打上 🔒 `VERIFIED` 印章写入对应 `<hash>` 的 `git notes` 并推送通知刷新侧边栏图表。

### 7.2 复杂公式的安全求值

* **挑战**：衍生指标包含数学公式（如 `1000.0 / (target_period - wns)`），直接使用 `eval()` 存在代码注入风险，且可能遇到除零异常。
* **解决方案**：采用轻量级 AST 数学表达式解析器（仅允许四则运算、`min/max/abs/sqrt/log` 等纯数学算子），并在求值层统一捕获 `DivisionByZero` 或 `NaN`，安全降级为 `null` 并在 UI 上给出公式诊断提示。

---

## 8. 研发路线图（Roadmap）

### 第一阶段：零信任内核与 MVP 闭环（第 1 - 2 周）

* [ ] 完成 `.dsh/milestone/` 本地存储引擎与 `refs/notes/milestone` 无损同步机制开发。
* [ ] 实现确定性提取器引擎（Regex / JSONPath / CSV Extractor）与 AST 数学公式安全求值器。
* [ ] 实现评测环境哈希锁（`eval_env_hash`）、DSH 受保护文件写拦截钩子与四级可信度判定逻辑。
* [ ] 面向 DSH 注册 4 个核心 Agent Tools，跑通场景一（代码统计与单测追踪）的托管评测闭环。

### 第二阶段：侧边栏 UI 与 Pareto 导航仪（第 3 - 4 周）

* [ ] 构建 DSH 侧边栏 Webview 面板，完成多 X 轴演进折线图（Commit / 时间 / Token 数）。
* [ ] 实现 2D/3D 多目标散点图、实时 Pareto 前沿阶梯包络线渲染算法及可信度徽章（🔒/📄/⚠️/🤖）过滤视图。
* [ ] 实现节点悬停归因卡片、点击指标溯源原始报告行以及一键检出分支/对比 Diff 的交互功能。

### 第三阶段：HPC 与 IC 垂直领域套件（第 5 - 6 周）

* [ ] 发布 **GPU 算子优化预设包**（含受保护 Benchmark 模板、误差硬约束校验与 Roofline 参考线）。
* [ ] 发布 **IC 设计（Vivado）预设包**（内置 Tcl 非工程模式脚本模板、XDC/Testbench 写保护及 `utilization/timing/power` 报告正则解析器）。
* [ ] 引入基于 `git worktree` 的后台异步 EDA 托管执行队列，彻底解决长耗时综合阻塞问题。