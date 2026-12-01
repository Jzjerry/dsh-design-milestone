/**
 * Panel copy for both shipped languages.
 *
 * The panel reads the active language from the Client locale service, but the
 * dictionaries live here so `node --test` can check that every key exists in
 * both languages without a running page.
 */

import { archiveLabels } from './record-archive.js';
import { chartLabels } from './chart-labels.js';

export const LANGUAGES = ['en', 'zh'];

/** @type {{ en: Record<string, string>, zh: Record<string, string> }} */
export const MESSAGES = {
  en: {
    ...archiveLabels.en, ...chartLabels.en,
    'ui.looks': 'Appearance', 'ui.info': 'Project metadata', 'ui.scope': 'Record scope', 'ui.views': 'Views',
    'ui.line': 'Trend', 'ui.scatter': 'Trade-offs', 'ui.archive': 'Archive',
    'ui.stale': 'Refresh failed. Showing the last snapshot; retrying automatically.',
    'ui.native': 'Brief', 'ui.lab': 'Signal desk', 'ui.paper': 'Field notes', 'ui.market': 'Trading desk',
    'ui.styles': 'Reading style', 'ui.motion': 'Motion',
    'motion.system': 'System default', 'motion.off': 'Off', 'motion.light': 'Light', 'motion.vivid': 'Vivid',
    'motion.reduced': 'Motion is off because your system requests reduced motion.',
    'motion.hint.off': 'Instant navigation; the selected record stays marked.',
    'motion.hint.light': 'A brief highlight identifies the selected point or record.',
    'motion.hint.vivid': 'The view indicator slides and the destination record lights up.',
    loading: 'Loading Milestone…',
    'error.ownerOnly': 'Milestone is available only to the signed-in Host owner.',
    'error.http': 'Could not load the Milestone panel (HTTP {status}).',
    'error.request': 'Milestone request failed (HTTP {status}).',
    'error.session': 'Open a Session to view Milestone.',
    'error.notGitRepo': 'This Session is not inside a Git repository.',
    'error.sessionGone': 'This Session is no longer active.',
    'error.server': 'Milestone could not load this Session’s project.',
    'error.code': '{code}: {message}',
    'empty.schema': 'No schema in this repository yet. Ask the agent to run milestone_init_project with a preset.',
    'empty.records': 'No records yet. Run milestone_run_eval after a change.',
    'empty.metrics': 'This schema has no metric to plot.',
    'empty.points': 'No record carries both of these metrics.',
    'meta.preset': 'Preset', 'meta.head': 'HEAD', 'meta.baseline': 'baseline {id}',
    'meta.records': '{count} records',
    'meta.running': '{count} running',
    'meta.commit': 'no commit',
    'chart.line': 'Line',
    'chart.scatter': 'Scatter',
    'chart.x': 'X',
    'chart.y': 'Y',
    'chart.axis.commit': 'Commit order',
    'chart.axis.commitTitle': 'Commit order (equal spacing)',
    'axis.time': 'Commit time',
    'axis.turns': 'Cumulative turns',
    'axis.steps': 'Cumulative DSH steps',
    'axis.tokens': 'Cumulative tokens',
    'axis.duration': 'Cumulative Session time',
    'chart.points': '{used} / {total} records carry both metrics',
    'chart.hollow': 'hollow points are not VERIFIED',
    'chart.branchLegend': 'branches',
    'chart.trajectory': 'Arrows follow commit order; gradients run from the source Session’s color to the destination’s.',
    'scope.session': 'This Session',
    'scope.repo': 'Whole repository',
    'scope.sessionShort': 'Session',
    'scope.repoShort': 'Repo',
    'scope.sessions': '{count} sessions',
    'scope.partialRepo': 'Older Host: cumulative values use only the loaded history and may omit earlier Sessions.',
    'scope.partial': 'Older Host: Session results are filtered from the available repository window.',
    'empty.sessionRecords': 'No records for this Session in the available history. Select Whole repository to see other Sessions.',
    'constraint.failed': 'constraint failed',
    'metric.total_loc': 'Total lines of code',
    'metric.code_files': 'Tracked source files',
    'metric.max_file_loc': 'Largest file',
    'metric.test_pass_rate': 'Test pass rate',
    'metric.avg_file_loc': 'Average file size',
    'unit.lines': 'lines',
    'unit.files': 'files',
    'unit.ratio': 'ratio',
    'unit.lines/file': 'lines/file',
    'unit.turns': 'turns',
    'unit.tokens': 'tokens',
    'unit.min': 'min',
  },
  zh: {
    ...archiveLabels['zh-CN'], ...chartLabels['zh-CN'],
    'ui.looks': '外观', 'ui.info': '项目详情', 'ui.scope': '记录范围', 'ui.views': '视图',
    'ui.line': '趋势', 'ui.scatter': '指标关系', 'ui.archive': '记录',
    'ui.stale': '刷新失败，暂时显示上次的数据，稍后将自动重试。',
    'ui.native': '原生 · 简报', 'ui.lab': '信号 · 仪表舱', 'ui.paper': '纸本 · 实验手记', 'ui.market': '行情 · K线终端',
    'ui.styles': '阅读风格', 'ui.motion': '动效',
    'motion.system': '跟随系统', 'motion.off': '关闭', 'motion.light': '轻量', 'motion.vivid': '鲜明',
    'motion.reduced': '系统已开启减少动态效果，当前不播放动画。',
    'motion.hint.off': '切换立即完成，选中的记录保留静态标记。',
    'motion.hint.light': '短暂高亮选中的点或记录。',
    'motion.hint.vivid': '导航标记随视图滑动，目标记录展开并亮起。',
    loading: '正在加载 Milestone…',
    'error.ownerOnly': 'Milestone 仅对已登录的 Host 所有者开放。',
    'error.http': '无法加载 Milestone 面板（HTTP {status}）。',
    'error.request': 'Milestone 请求失败（HTTP {status}）。',
    'error.session': '打开一个 Session 后即可查看 Milestone。',
    'error.notGitRepo': '这个 Session 不在 Git 仓库内。',
    'error.sessionGone': '这个 Session 已不再活跃。',
    'error.server': 'Milestone 无法加载这个 Session 的项目。',
    'error.code': '{code}：{message}',
    'empty.schema': '这个仓库还没有 schema。请让 Agent 用某个预设运行 milestone_init_project。',
    'empty.records': '还没有记录。改动后运行 milestone_run_eval。',
    'empty.metrics': '这张 schema 没有可绘制的指标。',
    'empty.points': '没有同时具备这两个指标的记录。',
    'meta.preset': '预设', 'meta.head': 'HEAD', 'meta.baseline': '基线 {id}',
    'meta.records': '{count} 条记录',
    'meta.running': '{count} 个运行中',
    'meta.commit': '无提交',
    'chart.line': '折线',
    'chart.scatter': '散点',
    'chart.x': 'X',
    'chart.y': 'Y',
    'chart.axis.commit': '提交顺序',
    'chart.axis.commitTitle': '提交顺序（等距）',
    'axis.time': '提交时间',
    'axis.turns': '累计对话轮数',
    'axis.steps': '累计 DSH 步数',
    'axis.tokens': '累计 Token 消耗',
    'axis.duration': '累计 Session 用时',
    'chart.points': '{used} / {total} 条记录有这两个指标',
    'chart.hollow': '空心点为非 VERIFIED',
    'chart.branchLegend': '分支',
    'chart.trajectory': '箭头按提交顺序连接；跨 Session 时，颜色从起点过渡到终点。',
    'scope.session': '本 Session',
    'scope.repo': '本仓库全部',
    'scope.sessionShort': '会话',
    'scope.repoShort': '全库',
    'scope.sessions': '{count} 个 Session',
    'scope.partialRepo': '旧版 Host：累计值仅基于已加载的记录，可能未包含更早的 Session。',
    'scope.partial': '旧版 Host：仅从已加载的仓库记录中筛选本 Session。',
    'empty.sessionRecords': '当前可用历史中没有本 Session 的记录。切换到「本仓库全部」可查看其他 Session。',
    'constraint.failed': '约束未通过',
    'metric.total_loc': '总代码行数',
    'metric.code_files': '纳入统计的源文件数',
    'metric.max_file_loc': '最大文件行数',
    'metric.test_pass_rate': '测试通过率',
    'metric.avg_file_loc': '平均文件行数',
    'unit.lines': '行',
    'unit.files': '个文件',
    'unit.ratio': '比例',
    'unit.lines/file': '行/文件',
    'unit.turns': '轮',
    'unit.tokens': 'tokens',
    'unit.min': '分钟',
  },
};

/**
 * Collapse any BCP 47 tag to one of the shipped languages.
 *
 * @param {string | undefined | null} localeId
 * @returns {'en' | 'zh'}
 */
export function normalizeLocale(localeId) {
  return String(localeId || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

/**
 * Whether the active language defines this key itself, without falling back.
 *
 * @param {string | undefined | null} localeId
 * @param {string} key
 */
export function hasMessage(localeId, key) {
  return Object.prototype.hasOwnProperty.call(MESSAGES[normalizeLocale(localeId)], key);
}

/**
 * Translate one key, substituting `{name}` placeholders.
 *
 * @param {string | undefined | null} localeId
 * @param {string} key
 * @param {Record<string, string | number>} [params]
 */
export function translate(localeId, key, params) {
  const language = normalizeLocale(localeId);
  const text = MESSAGES[language][key] ?? MESSAGES.en[key] ?? key;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match));
}
