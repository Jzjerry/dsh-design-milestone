# 实施状态

> 对应计划：[implementation-plan.md](./implementation-plan.md)  
> 当前阶段：Host 评测闭环、三层指标治理（Bootstrap / Additive / Review-required）、Metric Epoch 隔离与三皮肤右栏工作台均已落地并通过回归验证  
> 最近验证：`node --test 'tests/*.test.js'` 102/102 通过；`npm run build:client` 打包无警告。

## 1. 已完成

| 模块 | 文件 | 说明 |
| --- | --- | --- |
| 工程与清单 | `package.json`、`cordis.patch.yml` | 零运行时依赖的 ESM Bundle；`install_bundle` 已安装到 `web` Profile |
| 共享错误码 | `src/shared/errors.js` | 稳定 `code`，供工具与后续面板共用 |
| Pareto | `src/shared/pareto.js` | 纯函数，覆盖全部非 `none` 目标、混合方向、缺失值剔除、跨 Metric Epoch (`OUTDATED_DEFINITION`) 剔除与确定性排序 |
| 公式引擎 | `src/host/formula.js` | 手写分词器 + Pratt 解析器，白名单函数，拓扑排序求值，无 `eval`/属性访问 |
| 提取器 | `src/host/extract.js` | Regex / JSONPath 子集 / CSV，严格数值强转与来源定位，二进制原始字节哈希 |
| Schema | `src/host/schema.js` | 预设加载、完整校验、配方哈希、自定义分类、派生指标传递依赖 `raw_deps` |
| Journal | `src/host/journal.js` | 单仓库共享实例缓存（跟踪 `ino` 感知外部重建）、append-only、损坏尾行隔离、索引重建 |
| Git | `src/host/git.js` | 注入式 `exec`，提交、worktree、独立沙箱克隆、notes、分支 worktree |
| 执行服务 | `src/host/service.js` | 两阶段后台评测（锁内同步固定 Commit 与基线指纹）、锁内一站式规则变更与三层指标演进治理、按仓库隔离的活跃评测、派生回填与约束重算、历史/Pareto/分叉 |
| 文件保护 | `src/host/protection.js` | 拦截 `write`/`edit`/`delete_file`/`move_file`/`apply_patch`（含 Codex Patch 与 Unified Diff 路径解析），`.dsh/milestone/**` 恒保护 |
| 工具 | `src/host/tools.js` | 六个工具：`init_project` / `relock_baseline` / `stage_metrics` / `run_eval` / `annotate` / `query_and_branch` |
| 插件入口 | `src/host/index.js` | 工具注册、遵循 `string \| undefined` 契约的 `guard`、非 Git 会话免注入提示词、`userQuestions` + `approval` 治理审批桥接 |
| 预设 | `presets/*.json` | `code_stats`（含模板脚本）、`gpu_kernel`、`ic_vivado`（修正 `target_mhz` 为 `goal: "none"` 避免伪优化） |
| 元数据 | `locale/{en,zh}.json`、`icon.svg`、`docs/DETAIL.md` | 双语标题/描述、详情文档、原始图标 |
| 测试 | `tests/*.test.js` | 102 个用例，覆盖三层治理、Epoch 隔离、后台并发防篡改、规则变更临界区与 schema 哈希稳定性、按仓库的活跃评测隔离、`apply_patch` 拦截、面板路由、图表交互与多会话隔离 |
| 面板（Host） | [panel.js](../src/host/panel.js)、`MilestoneService.panelSnapshot()` | `/api/milestone/snapshot` (`GET`) 与 `/api/milestone/relock` (`POST`, `actor: 'human'`) 走 DSH Connection |
| 面板（Client） | [client.js](../client.js) | 右栏正文与标题按 tab type 的 `id` 注册；含可切换 X/Y 轴的折线图与记录列表 |
| 可视化曲线 | [client.src.js](../client.src.js) `Chart`、[client.js](../client.js) | Chart.js v4；折线图与散点图可切换，X 轴默认是提交短 hash 的分类轴，缺失值的记录不落点；交付物是 esbuild 打包的单文件 |
| 双目标散点图 | [client.src.js](../client.src.js) `trajectoryPlugin` | 默认取 schema 的两个目标，目标不变化时退回首个变化最多的指标对；按提交顺序画箭头，多分支时按分支着色并给出图例 |
| 本地化 | [src/shared/i18n.js](../src/shared/i18n.js)、[locale/](../locale) | 面板文案、指标名与单位 zh/en 双语，未收录的指标回落到 schema 原文；跟随 Client locale 并在切换时重绘 |
| 存储模型 | [git.js](../src/host/git.js)、[service.js](../src/host/service.js) | 本地 journal 在 `<repo>/.dsh/milestone/`（gitignore），每次评测成功再以 note 形式提交到 `refs/notes/milestone`；检出目录缺失时从最新 note 还原 |
| 会话用量横轴 | [src/host/telemetry.js](../src/host/telemetry.js)、[service.js](../src/host/service.js) | 折线 X 轴可选对话轮数、累计 Token、Session 用时；记录时快照 `telemetry`，历史记录按提交时间从 Session 日志回填 |
| 多 Session 视图 | [service.js](../src/host/service.js)、[client.src.js](../client.src.js) | 默认「本仓库全部」（同仓库任意 Session 都能看到历史），可按「本 Session」筛选；每条记录按自己的 `session_id` 回填，多条会话时按会话分色并支持「提交时间」横轴 |
| Client 构建 | [scripts/build-client.mjs](../scripts/build-client.mjs)、[src/shared/chart-math.js](../src/shared/chart-math.js) | `npm run build:client` 把 chart.js 内联进 `client.js`（约 214 KB）；`chart-math.js` 无依赖，含 `shortCommit` 与分类轴序列，供测试直接导入 |

## 2. 与计划的关键偏离

1. **TypeScript → 零依赖 ESM JavaScript**：目标机器没有 `tsc`，且安装 Profile 不应依赖 registry 可用。类型以 JSDoc 表达；换来的是 `install_bundle` 无需构建步骤。
2. **不注册 `Config`**：避免依赖 `@deepseek-ai/schemastery` 的解析路径。配置项由 patch 的 `config` 提供并在入口合并默认值；代价是缺少 schema 校验。
3. **同步与异步统一走同一状态机**：`async_worktree` 只是不等待；未接入 `ctx.jobs`，后台任务在进程内登记，重启后由 Journal `interrupted` 收敛（尚未实现收敛逻辑）。
4. **`git notes` 已具备读写方法但未接入工具/流程**：Notes envelope 与导入校验留待第二阶段。
5. **Token 统计未接入**：记录中 `telemetry.token_source = "unavailable"`，未读 Session usage。
6. **面板先交付只读摘要**：使用 DSH Connection 的所有者专用 Fetch 通道，不向共享访问者开放；折线图已可用，交互式 Pareto 选择、分叉跳转和导航仍待实现。

## 3. 已验证

- 四个工具已在真实 DSH Host 中完成“初始化 → 提交 → 托管评测 → 提取 → 入库 → 复盘 → 历史/Pareto”闭环，不只是离线调用 Service。
- 真实 Host 的沙箱评测产出 `VERIFIED` 记录：`isolation=clone`、`sandbox_enforcement=full`，并确认历史与 Pareto 查询返回同一记录。
- 受保护脚本改动并提交后，后续记录降级为 `TAINTED` 且被 Pareto 排除。
- 存在未提交改动时同样降级为 `TAINTED`。
- 评测进程非零退出时不产生记录，只留下失败的 `run.finished`。
- `code_stats` 默认保护 `scripts/milestone/eval.mjs` 和 `.dsh/milestone/**`，普通测试可编辑；旧项目显式迁移前仍遵循原有保护配置。
- 公式引擎拒绝 `constructor.constructor(...)`、`process.exit`、`__proto__` 等内容。

## 4. 已修复的集成问题与剩余风险

- **Guard 放行契约**：DSH 的 `ctx.tools.guard()` 放行必须返回 `undefined`，不能返回 `null`；已修复并添加 `apply()` 注册路径回归测试。
- **读取不能被当作写入**：Guard 现在只检查明确的写入工具，`read`/`glob`/`grep` 可以读取证据和基线文件。
- **Worktree 与沙箱的 Git common dir 冲突**：有沙箱时改用完整独立克隆，使 `.git` 元数据位于沙箱内；无沙箱时仍使用 detached worktree。
- 插件已通过 `set_bundle` 在线启用，Host 代码修改可通过禁用/启用在线重载；首次安装仍需要重启一次。
- 沙箱不可用时 `sandbox_enforcement` 记录为 `none`，UI 与文档必须显示这一差异。
- **面板集成修复**：在线重新启用 Bundle 后，旧路由返回 `404`，新路由对匿名请求返回 `401`；已认证浏览器能从活动的演示会话取得快照。实时 Slot 检查确认新的 tab 注册键。尚未验收在当前页面点开右栏后直接看到记录。
- **自建仓库 LOC 自测**：在临时仓库中以 `code_stats` 预设跑通 baseline → 改动 → 评测：`total_loc` 77 → 83（新增 `src/extra.js`），改动受保护测试文件时记录为 `TAINTED`，恢复基线内容后回到 `VERIFIED`；同一 Session 的面板快照返回该项目与 3 条记录，未知 Session 返回 `SESSION_UNAVAILABLE`。
- **本仓库已绑定 Milestone**：`code_stats` 预设，基线 `bl_a7233c84` 锚在 `7eeb069`；`total_loc=3831`、`code_files=23`、`max_file_loc=938`、`test_pass_rate=1`，隔离为 `clone` + 沙箱 `full`。此仓库只把 `scripts/milestone/eval.mjs` 列为受保护文件，`tests/**` 保持可编辑；`.dsh/milestone/` 本地存储已被 `.gitignore` 排除。
- **可视化曲线（Chart.js）**：面板改用打包进 `client.js` 的 Chart.js v4 折线图，X 轴可在「记录顺序」与任意指标间切换，Y 轴在任意指标间切换；实测 X 轴切到 `Total lines of code`、Y 轴切到 `Average file size` 后刻度与轴标题同步更新，悬停提示显示 commit、数值与可信等级，空值记录被跳过并在脚注写明 `N / M 条记录有这两个指标`。`chart.js` 与 `esbuild` 仅为开发依赖，安装后的 Bundle 仍无运行时依赖、无需构建。
- **指标文案本地化**：`metric.*` 与 `unit.*` 词条补齐中英两份，轴标题与下拉框使用同一套翻译；面板里原来的目标摘要行（`max_file_loc minimize vs test_pass_rate maximize`）已移除，因为它在单目标或方向未变时不传达任何进展信息。
- **散点图与本地化**：散点视图实测画出 4 个点并按提交顺序连出箭头（`3.8k→4.1k→(上跳)→4.2k`），折线/散点切换正常；面板文案实测在英文界面渲染为英文，中文词典由测试校验键一致与占位符替换，未在真实界面切换语言验证。
- **会话用量横轴**：X 轴三档实测可用——对话轮数 13→18、累计 Token 40M→100M、Session 用时 100→140 分钟，6 条历史记录全部由 Session 日志回填；新记录 `0c2cea8` 自带 `token_source: "session"` 快照（19 轮、115,378,756 tokens、141.6 分钟）。回填只在 Session 仍驻留内存且记录属于该 Session 时生效。
- **多 Session 视图**：作用域切换实测可切到「本仓库全部」（当前仓库只有本 Session 的记录，因此仍是 7 条一条线）；「提交时间」横轴实测刻度为 `11-30 19:43 → 20:50`。两条 Session 写同一仓库的隔离行为由集成测试覆盖（`session-a` 只看到自己的记录，仓库作用域看到两条并各自标注归属）。跨 Session 的多条折线与冷会话回填尚未在真实界面验证。
- **journal 侧车存储**：真实仓库跑一次评测后 `refs/notes/milestone` 上出现 note（`git log refs/notes/milestone` 可见历史），note 内是 45 KB 的 envelope（records.jsonl + schema.json）。把 `.dsh/milestone` 整个移走后重新打开面板，本地存储被从 note 还原且与备份逐字节一致。
- Windows 路径、CRLF 报告、Vivado 真实报告均未测试。

## 4.1 存储与共享

- 本地工作副本：`<repo>/.dsh/milestone/`（`records.jsonl`、`schema.json`、`runs/`），不入 Git，append-only、崩溃安全。
- 共享副本：每次评测成功后把 journal + schema 作为 note 挂在被评测的 commit 上，历史在 `refs/notes/milestone` 里。
- 换机器/新克隆：本地面板或工具首次打开时若没有 `records.jsonl`，会挑最新 note 还原，再照常追加。
- 手动共享：`git push origin refs/notes/milestone`，拉取用 `git fetch origin refs/notes/milestone:refs/notes/milestone`（默认 clone/fetch 不带非分支 ref）。
- 关闭：配置 `publish: false`。写失败只记警告，不影响评测本身。

## 5. 下一步建议顺序

1. 在标准会话视图从右栏的新建标签入口打开 Milestone，确认正文能渲染真实记录；本轮无需重启。
2. 接入 `ctx.jobs`，补齐重启后的 `interrupted` 收敛。
3. Notes 导入导出与冲突隔离。
4. Session usage 投影，按已确认的 Session 树口径归集 Token（包含子 Agent Session）。
