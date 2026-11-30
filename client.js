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

    const INDEX_KEY = '__index__';

    /**
     * Axis choices: the record order plus every configured metric. The order
     * axis is a position, never a value, so it is offered only on X.
     */
    function axisOptions(data) {
      const metrics = (data?.metrics || []).map((metric) => ({
        key: metric.name,
        label: metric.label || metric.name,
        unit: metric.unit || '',
      }));
      return { x: [{ key: INDEX_KEY, label: '记录顺序', unit: '' }, ...metrics], y: metrics };
    }

    function numeric(value) {
      return typeof value === 'number' && Number.isFinite(value) ? value : null;
    }

    /**
     * Points actually usable on the chart. A record missing either axis is
     * skipped rather than guessed, which keeps the line honest.
     */
    function buildSeries(records, xKey, yKey) {
      const points = [];
      (records || []).forEach((record, index) => {
        const y = numeric(record?.values?.[yKey]);
        if (y === null) return;
        const x = xKey === INDEX_KEY ? index + 1 : numeric(record?.values?.[xKey]);
        if (x === null) return;
        points.push({ x, y, record });
      });
      if (xKey !== INDEX_KEY) {
        points.sort((a, b) => a.x - b.x || String(a.record.commit).localeCompare(String(b.record.commit)));
      }
      return points;
    }

    /** Round tick bounds so a line chart reads 0/20/40 rather than 3.7/18.2. */
    function niceScale(min, max, divisions = 4) {
      if (!Number.isFinite(min) || !Number.isFinite(max)) {
        return { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] };
      }
      let low = min;
      let high = max;
      if (low === high) {
        const pad = Math.abs(low) * 0.1 || 1;
        low -= pad;
        high += pad;
      }
      const rawStep = (high - low) / Math.max(1, divisions);
      const magnitude = 10 ** Math.floor(Math.log10(rawStep));
      const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((size) => size >= rawStep) ?? rawStep;
      const start = Math.floor(low / step) * step;
      const end = Math.ceil(high / step) * step;
      const ticks = [];
      for (let value = start; value <= end + step / 2; value += step) {
        ticks.push(Number(value.toFixed(10)));
      }
      return { min: start, max: end, ticks };
    }

    function formatTick(value) {
      if (!Number.isFinite(value)) return '';
      const abs = Math.abs(value);
      if (abs >= 10000) return `${Math.round(value / 1000)}k`;
      if (abs >= 1000) return `${(value / 1000).toFixed(1)}k`;
      if (abs >= 10) return String(Math.round(value));
      if (abs >= 1) return value.toFixed(1);
      return value.toFixed(2);
    }

    const PLOT = { width: 340, height: 190, left: 40, right: 10, top: 10, bottom: 28 };

    function Chart(props) {
      const data = props.data;
      const options = axisOptions(data);
      const [xKey, setXKey] = React.useState(INDEX_KEY);
      const [yKey, setYKey] = React.useState(options.y[0]?.key ?? '');

      const xOptions = options.x;
      const yOptions = options.y;
      const activeX = xOptions.some((option) => option.key === xKey) ? xKey : INDEX_KEY;
      const activeY = yOptions.some((option) => option.key === yKey) ? yKey : (yOptions[0]?.key ?? '');
      const xMeta = xOptions.find((option) => option.key === activeX);
      const yMeta = yOptions.find((option) => option.key === activeY);

      if (yOptions.length === 0) {
        return h('div', { style: styles.chart }, h('div', { style: styles.chartNote }, '这张 schema 没有可绘制的指标。'));
      }

      const records = data.records || [];
      const series = activeY ? buildSeries(records, activeX, activeY) : [];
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

      const xs = series.map((point) => point.x);
      const ys = series.map((point) => point.y);
      const xScale = niceScale(Math.min(...xs), Math.max(...xs), 3);
      const yScale = niceScale(Math.min(...ys), Math.max(...ys), 4);
      const plotW = PLOT.width - PLOT.left - PLOT.right;
      const plotH = PLOT.height - PLOT.top - PLOT.bottom;
      const xSpan = xScale.max - xScale.min || 1;
      const ySpan = yScale.max - yScale.min || 1;
      const px = (value) => PLOT.left + ((value - xScale.min) / xSpan) * plotW;
      const py = (value) => PLOT.top + plotH - ((value - yScale.min) / ySpan) * plotH;

      const grid = yScale.ticks.flatMap((tick) => [
        h('line', {
          key: `gy${tick}`,
          x1: PLOT.left,
          x2: PLOT.left + plotW,
          y1: py(tick),
          y2: py(tick),
          stroke: 'currentColor',
          'stroke-opacity': 0.12,
          'stroke-width': 1,
        }),
        h(
          'text',
          {
            key: `ty${tick}`,
            x: PLOT.left - 6,
            y: py(tick) + 3,
            'text-anchor': 'end',
            'font-size': 9,
            fill: 'currentColor',
            'fill-opacity': 0.6,
          },
          formatTick(tick),
        ),
      ]);

      const xTicks = xScale.ticks.map((tick) =>
        h(
          'text',
          {
            key: `tx${tick}`,
            x: px(tick),
            y: PLOT.top + plotH + 13,
            'text-anchor': 'middle',
            'font-size': 9,
            fill: 'currentColor',
            'fill-opacity': 0.6,
          },
          formatTick(tick),
        ),
      );

      const line = series.map((point) => `${px(point.x)},${py(point.y)}`).join(' ');
      const dots = series.map((point, index) => {
        const verified = point.record.trust_level === 'VERIFIED';
        return h(
          'circle',
          {
            key: `p${point.record.record_id ?? index}`,
            cx: px(point.x),
            cy: py(point.y),
            r: 2.8,
            fill: verified ? 'var(--dsw-alias-brand-primary, #247bbf)' : 'var(--dsw-alias-bg-base, #fff)',
            stroke: verified ? 'none' : 'var(--dsw-alias-state-warn-primary, #b8860b)',
            'stroke-width': verified ? 0 : 1.4,
          },
          h(
            'title',
            null,
            `${String(point.record.commit || '').slice(0, 7)} · ${formatTick(point.x)} → ${formatValue(point.y)}` +
              ` · ${point.record.trust_level || 'unknown'}`,
          ),
        );
      });

      const svg = h(
        'svg',
        {
          viewBox: `0 0 ${PLOT.width} ${PLOT.height}`,
          width: '100%',
          height: PLOT.height,
          role: 'img',
          'aria-label': `${yMeta?.label} 随 ${xMeta?.label} 的变化折线图`,
          style: { display: 'block', overflow: 'visible' },
        },
        ...grid,
        ...xTicks,
        h('line', {
          x1: PLOT.left,
          x2: PLOT.left + plotW,
          y1: PLOT.top + plotH,
          y2: PLOT.top + plotH,
          stroke: 'currentColor',
          'stroke-opacity': 0.25,
        }),
        series.length > 1
          ? h('polyline', {
              points: line,
              fill: 'none',
              stroke: 'var(--dsw-alias-brand-primary, #247bbf)',
              'stroke-width': 1.6,
              'stroke-linejoin': 'round',
            })
          : null,
        ...dots,
        h(
          'text',
          {
            x: PLOT.left + plotW / 2,
            y: PLOT.height - 4,
            'text-anchor': 'middle',
            'font-size': 9,
            fill: 'currentColor',
            'fill-opacity': 0.7,
          },
          xMeta ? `${xMeta.label}${xMeta.unit ? ` (${xMeta.unit})` : ''}` : '',
        ),
        h(
          'text',
          {
            transform: `translate(11 ${PLOT.top + plotH / 2}) rotate(-90)`,
            'text-anchor': 'middle',
            'font-size': 9,
            fill: 'currentColor',
            'fill-opacity': 0.7,
          },
          yMeta ? `${yMeta.label}${yMeta.unit ? ` (${yMeta.unit})` : ''}` : '',
        ),
      );

      return h(
        'div',
        { style: styles.chart },
        axisBar,
        svg,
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
      /** Chart math is pure; the panel test drives it without a DOM. */
      chartInternals: { buildSeries, niceScale, formatTick, axisOptions },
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
