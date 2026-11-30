import { Chart as ChartJS, registerables } from 'chart.js';
import { COMMIT_KEY, axisOptions, buildSeries, formatTick } from './src/shared/chart-math.js';

ChartJS.register(...registerables);

window.__ModuleLoader__.load({
  id: '@local/dsh-milestone',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const KIND = 'milestone';
    const ID = '@local/dsh-milestone';

    const styles = {
      root: {
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: '10px 12px',
        fontSize: 12,
        color: 'var(--dsw-alias-label-primary, inherit)',
        overflow: 'auto',
        height: '100%',
        boxSizing: 'border-box',
      },
      header: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' },
      name: { fontWeight: 600, fontSize: 13 },
      meta: { opacity: 0.65, fontSize: 11 },
      row: {
        display: 'grid',
        gridTemplateColumns: '1fr auto',
        gap: 6,
        padding: '6px 8px',
        border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.25))',
        borderRadius: 6,
      },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11, opacity: 0.8 },
      badge: (tier) => ({
        fontSize: 10,
        padding: '1px 6px',
        borderRadius: 999,
        border: '1px solid currentColor',
        color:
          tier === 'VERIFIED'
            ? 'var(--dsw-alias-state-success-primary, #2f9e63)'
            : tier === 'ARTIFACT'
              ? 'var(--dsw-alias-brand-primary, #247bbf)'
              : 'var(--dsw-alias-state-warn-primary, #b8860b)',
      }),
      empty: { opacity: 0.7, lineHeight: 1.6 },
      error: { color: 'var(--dsw-alias-state-error-primary, #c0392b)', lineHeight: 1.6 },
      button: {
        alignSelf: 'flex-start',
        fontSize: 11,
        padding: '3px 10px',
        borderRadius: 6,
        border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.35))',
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
      },
      chart: {
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        padding: '8px 8px 4px',
        border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.25))',
        borderRadius: 6,
      },
      axisBar: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' },
      axisField: { display: 'flex', gap: 4, alignItems: 'center', minWidth: 0 },
      axisLabel: { opacity: 0.7, fontSize: 10 },
      select: {
        fontSize: 11,
        maxWidth: 132,
        padding: '2px 4px',
        borderRadius: 4,
        border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.35))',
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
        color: 'inherit',
      },
      chartNote: { opacity: 0.65, fontSize: 10 },
      canvasWrap: { position: 'relative', height: 190, width: '100%' },
      canvas: { display: 'block', width: '100%', height: '100%' },
    };

    async function fetchSnapshot(sessionId, signal) {
      const response = await fetch(`api/milestone/snapshot?sessionId=${encodeURIComponent(sessionId)}`, {
        headers: { accept: 'application/json' },
        credentials: 'same-origin',
        signal,
      });
      if (response.status === 401 || response.status === 403) {
        throw new Error('Milestone is available only to the signed-in Host owner.');
      }
      if (!response.headers.get('content-type')?.includes('application/json')) {
        throw new Error(`Could not load the Milestone panel (HTTP ${response.status}).`);
      }
      const data = await response.json();
      if (!response.ok && !data?.error) throw new Error(`Milestone request failed (HTTP ${response.status}).`);
      return data;
    }

    function useSnapshot(sessionId) {
      const [state, setState] = React.useState(null);
      React.useEffect(() => {
        if (!sessionId) return undefined;
        const controller = new AbortController();
        let timer;
        async function refresh() {
          try {
            const data = await fetchSnapshot(sessionId, controller.signal);
            if (!controller.signal.aborted) setState({ sessionId, data });
          } catch (error) {
            if (!controller.signal.aborted) setState({ sessionId, error: error.message });
          } finally {
            if (!controller.signal.aborted) timer = setTimeout(refresh, 15000);
          }
        }
        void refresh();
        return () => {
          controller.abort();
          clearTimeout(timer);
        };
      }, [sessionId]);
      if (!sessionId) return { error: 'Open a Session to view Milestone.' };
      return state?.sessionId === sessionId ? state : { loading: true };
    }

    function formatValue(value) {
      if (value === null || value === undefined) return '—';
      if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(3);
      return String(value);
    }


    function Chart(props) {
      const data = props.data;
      const options = axisOptions(data);
      const [xKey, setXKey] = React.useState(COMMIT_KEY);
      const [yKey, setYKey] = React.useState(options.y[0]?.key ?? '');
      const canvasRef = React.useRef(null);

      const xOptions = options.x;
      const yOptions = options.y;
      const activeX = xOptions.some((option) => option.key === xKey) ? xKey : COMMIT_KEY;
      const activeY = yOptions.some((option) => option.key === yKey) ? yKey : (yOptions[0]?.key ?? '');
      const xMeta = xOptions.find((option) => option.key === activeX);
      const yMeta = yOptions.find((option) => option.key === activeY);

      const records = data.records || [];
      const series = activeY ? buildSeries(records, activeX, activeY) : [];
      const byCommit = activeX === COMMIT_KEY;
      const signature = [
        activeX,
        activeY,
        series.map((point) => `${point.x}:${point.y}:${point.record.record_id}`).join('|'),
      ].join('#');

      React.useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || series.length === 0) return undefined;
        const computed = window.getComputedStyle(canvas);
        const token = (name, fallback) => computed.getPropertyValue(name).trim() || fallback;
        const labelColor = token('--dsw-alias-label-primary', '#8a8f98');
        const gridColor = token('--dsw-alias-border-l1', 'rgba(127,127,127,0.25)');
        const brandColor = token('--dsw-alias-brand-primary', '#247bbf');
        const warnColor = token('--dsw-alias-state-warn-primary', '#b8860b');

        const verified = series.map((point) => point.record.trust_level === 'VERIFIED');
        const chart = new ChartJS(canvas.getContext('2d'), {
          type: 'line',
          data: {
            datasets: [
              {
                labels: series.map((point) => point.x),
                data: series.map((point) => ({ x: point.x, y: point.y, record: point.record })),
                borderColor: brandColor,
                borderWidth: 1.6,
                tension: 0.2,
                pointRadius: 3,
                pointHoverRadius: 4.5,
                pointBackgroundColor: verified.map((ok) => (ok ? brandColor : 'rgba(0,0,0,0)')),
                pointBorderColor: verified.map((ok) => (ok ? brandColor : warnColor)),
                pointBorderWidth: verified.map((ok) => (ok ? 0 : 1.4)),
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { mode: 'nearest', intersect: false },
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  title: (items) => String(items[0]?.raw?.record?.commit || '').slice(0, 12),
                  label: (item) => {
                    const record = item.raw?.record;
                    return `${formatValue(item.raw?.y)} · ${record?.trust_level || 'unknown'}`;
                  },
                },
              },
            },
            scales: {
              x: byCommit
                ? {
                    type: 'category',
                    title: { display: true, text: '提交（短 hash）', color: labelColor, font: { size: 10 } },
                    ticks: {
                      color: labelColor,
                      font: { size: 9, family: 'ui-monospace, Menlo, monospace' },
                      maxTicksLimit: 8,
                      maxRotation: 0,
                      autoSkip: true,
                    },
                    grid: { color: gridColor, tickColor: 'rgba(0,0,0,0)' },
                    border: { color: gridColor },
                  }
                : {
                    type: 'linear',
                    title: {
                      display: true,
                      text: xMeta ? `${xMeta.label}${xMeta.unit ? ` (${xMeta.unit})` : ''}` : '',
                      color: labelColor,
                      font: { size: 10 },
                    },
                    ticks: {
                      color: labelColor,
                      font: { size: 9 },
                      maxTicksLimit: 6,
                      callback: (value) => formatTick(Number(value)),
                    },
                    grid: { color: gridColor, tickColor: 'rgba(0,0,0,0)' },
                    border: { color: gridColor },
                  },
              y: {
                type: 'linear',
                grace: '8%',
                title: {
                  display: true,
                  text: yMeta ? `${yMeta.label}${yMeta.unit ? ` (${yMeta.unit})` : ''}` : '',
                  color: labelColor,
                  font: { size: 10 },
                },
                ticks: {
                  color: labelColor,
                  font: { size: 9 },
                  maxTicksLimit: 5,
                  callback: (value) => formatTick(Number(value)),
                },
                grid: { color: gridColor, tickColor: 'rgba(0,0,0,0)' },
                border: { color: gridColor },
              },
            },
          },
        });
        return () => chart.destroy();
        // The signature covers every value the chart draws; the series array
        // is rebuilt on each render and must not be a dependency by identity.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [signature]);

      if (yOptions.length === 0) {
        return h('div', { style: styles.chart }, h('div', { style: styles.chartNote }, '这张 schema 没有可绘制的指标。'));
      }

      const select = (which, value, list, onChange) =>
        h(
          'select',
          {
            'aria-label': which === 'x' ? '横轴指标' : '纵轴指标',
            style: styles.select,
            value,
            onChange: (event) => onChange(event.target.value),
          },
          list.map((option) => h('option', { key: option.key, value: option.key }, option.label)),
        );

      const axisBar = h(
        'div',
        { style: styles.axisBar },
        h('span', { style: styles.axisField }, h('span', { style: styles.axisLabel }, 'X'), select('x', activeX, xOptions, setXKey)),
        h('span', { style: styles.axisField }, h('span', { style: styles.axisLabel }, 'Y'), select('y', activeY, yOptions, setYKey)),
      );

      if (series.length === 0) {
        return h(
          'div',
          { style: styles.chart },
          axisBar,
          h('div', { style: styles.chartNote }, '没有同时具备这两个指标的记录。'),
        );
      }

      return h(
        'div',
        { style: styles.chart },
        axisBar,
        h('div', { style: styles.canvasWrap }, h('canvas', { ref: canvasRef, style: styles.canvas })),
        h(
          'div',
          { style: styles.chartNote },
          `${series.length} / ${records.length} 条记录有这两个指标 · 空心点为非 VERIFIED`,
        ),
      );
    }

    function RecordRow({ record, frontier }) {
      const values = Object.entries(record.values || {})
        .slice(0, 4)
        .map(([name, value]) => `${name} ${formatValue(value)}`)
        .join('  ');
      return h(
        'div',
        { style: styles.row },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 } },
          h(
            'div',
            { style: { display: 'flex', gap: 6, alignItems: 'baseline' } },
            h('span', { style: styles.mono }, record.commit),
            frontier ? h('span', { style: { fontSize: 10, opacity: 0.8 } }, 'Pareto') : null,
            h('span', { style: { fontSize: 10, opacity: 0.6 } }, record.isolation || ''),
          ),
          h('div', { style: { ...styles.mono, overflowWrap: 'anywhere' } }, values),
          record.hypothesis
            ? h('div', { style: { opacity: 0.7, lineHeight: 1.4 } }, record.hypothesis.slice(0, 160))
            : null,
        ),
        h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 } },
          h('span', { style: styles.badge(record.trust_level) }, record.trust_level),
          record.constraints_passed === false
            ? h('span', { style: { fontSize: 10, color: 'var(--dsw-alias-state-error, #c0392b)' } }, 'constraint failed')
            : null,
        ),
      );
    }

    function Panel(props) {
      const sessionId = props.sessionId;
      const state = useSnapshot(sessionId);
      if (state.loading) return h('div', { style: styles.root }, h('div', { style: styles.empty }, 'Loading Milestone…'));
      if (state.error) return h('div', { style: styles.root }, h('div', { style: styles.error }, state.error));
      const data = state.data || {};
      if (data.error) {
        return h(
          'div',
          { style: styles.root },
          h('div', { style: styles.error }, `${data.error.code}: ${data.error.message}`),
        );
      }
      if (!data.initialized) {
        return h(
          'div',
          { style: styles.root },
          h('div', { style: styles.name }, 'Milestone'),
          h(
            'div',
            { style: styles.empty },
            'No schema in this repository yet. Ask the agent to run milestone_init_project with a preset.',
          ),
        );
      }
      const frontier = new Set(data.frontier || []);
      return h(
        'div',
        { style: styles.root },
        h(
          'div',
          { style: styles.header },
          h('span', { style: styles.name }, data.project),
          h('span', { style: styles.meta }, data.preset),
          h('span', { style: { ...styles.mono, opacity: 0.6 } }, (data.head || '').slice(0, 7) || 'no commit'),
        ),
        h(
          'div',
          { style: styles.meta },
          `baseline ${data.baseline_id || '—'} · ${(data.records || []).length} records` +
            ((data.active_runs || []).length ? ` · ${data.active_runs.length} running` : ''),
        ),
        h(
          'div',
          { style: styles.meta },
          (data.objectives || []).map((objective) => `${objective.metric} ${objective.goal}`).join(' vs '),
        ),
        h(Chart, { key: 'chart', data }),
        ...(data.records || [])
          .slice()
          .reverse()
          .map((record) => h(RecordRow, { key: record.record_id, record, frontier: frontier.has(record.record_id) })),
        (data.records || []).length === 0
          ? h('div', { style: styles.empty }, 'No records yet. Run milestone_run_eval after a change.')
          : null,
      );
    }

    function Title() {
      return h('span', null, 'Milestone');
    }

    function OpenButton() {
      const [available, setAvailable] = React.useState(false);
      React.useEffect(() => setAvailable(true), []);
      return h(
        'button',
        {
          type: 'button',
          style: styles.button,
          disabled: !available,
          onClick: () => openPanel(),
        },
        'Milestone',
      );
    }

    let openPanel = () => {};

    return {
      inject: ['slots', 'sidebarRightTabs', 'sidebarRight', 'locale'],
      apply(ctx) {
        openPanel = () => {
          try {
            ctx.sidebarRight.openTab(KIND);
          } catch (error) {
            console.error('milestone: could not open panel', error);
          }
        };

        ctx.effect(() =>
          ctx.sidebarRightTabs.register({
            id: ID,
            kind: KIND,
            multiple: false,
            priority: 'extension',
            title: () => 'Milestone',
            guide: [
              {
                id: 'milestone-panel',
                order: 20,
                title: () => 'Milestone',
                description: () => 'Version metrics, trust tiers and the Pareto frontier',
              },
            ],
          }),
        );

        ctx.effect(() =>
          ctx.slots.register({ name: 'sidebar.right.pane.tab', key: ID }, Panel),
        );
        ctx.effect(() =>
          ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: ID }, Title),
        );
        ctx.effect(() =>
          ctx.slots.inject('conversation.composer.dock', () =>
            ctx.slots.register({ name: 'conversation.composer.dock', id: 'milestone-open', order: 30 }, OpenButton),
          ),
        );
      },
    };
  },
});
