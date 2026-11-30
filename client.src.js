import { Chart as ChartJS, registerables } from 'chart.js';
import { COMMIT_KEY, TIME_KEY, axisOptions, buildScatter, buildSeries, formatTick, groupBySession, pickScatterAxes } from './src/shared/chart-math.js';
import { hasMessage, translate } from './src/shared/i18n.js';

ChartJS.register(...registerables);

window.__ModuleLoader__.load({
  id: '@local/dsh-milestone',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const KIND = 'milestone';
    const ID = '@local/dsh-milestone';

    /** Branch colours stay stable: first seen wins the first slot. */
    const BRANCH_PALETTE = ['#4c8bf5', '#e08c3b', '#3fa66a', '#b45fd0', '#c94f4f', '#3aa6b8'];
    const SESSION_PALETTE = BRANCH_PALETTE;

    let localeService;

    function activeLocale() {
      try {
        return localeService?.getLocale?.().active ?? 'en';
      } catch {
        return 'en';
      }
    }

    /** Translate through the live locale, re-rendering when it changes. */
    function useTranslator() {
      const [localeId, setLocaleId] = React.useState(activeLocale);
      React.useEffect(() => {
        if (!localeService?.subscribe) return undefined;
        const sync = () => setLocaleId(activeLocale());
        const stop = localeService.subscribe(sync);
        sync();
        return stop;
      }, []);
      const t = React.useCallback((key, params) => translate(localeId, key, params), [localeId]);
      t.language = localeId;
      return t;
    }

    /**
     * Draw the commit-order arrows over a scatter plot. Chart.js hands the
     * plugin pixel coordinates, so the arrows follow hover, resize and
     * axis-scale changes for free.
     */
    /** Schema text is the fallback; a known metric uses the shipped label. */
    function metricText(t, kind, option) {
      if (!option) return '';
      if (kind === 'metric' && option.labelKey) return t(option.labelKey);
      const key = `${kind}.${option.key}`;
      if (hasMessage(t.language, key)) return t(key);
      return kind === 'metric' ? (option.label || option.key) : option.unit || '';
    }

    const trajectoryPlugin = {
      id: 'milestoneTrajectory',
      afterDatasetsDraw(chart) {
        const links = chart.options.plugins?.milestoneTrajectory?.links;
        if (!links || links.length === 0) return;
        const points = chart.getDatasetMeta(0)?.data ?? [];
        const { ctx } = chart;
        ctx.save();
        ctx.lineWidth = 1.1;
        ctx.lineCap = 'round';
        for (const link of links) {
          const from = points[link.from];
          const to = points[link.to];
          if (!from || !to) continue;
          const dx = to.x - from.x;
          const dy = to.y - from.y;
          const length = Math.hypot(dx, dy);
          if (length < 12) continue;
          const ux = dx / length;
          const uy = dy / length;
          const startX = from.x + ux * 4;
          const startY = from.y + uy * 4;
          const endX = to.x - ux * 6;
          const endY = to.y - uy * 6;
          ctx.strokeStyle = link.color;
          ctx.beginPath();
          ctx.moveTo(startX, startY);
          ctx.lineTo(endX, endY);
          ctx.stroke();
          const angle = Math.atan2(dy, dx);
          ctx.fillStyle = link.color;
          ctx.beginPath();
          ctx.moveTo(endX, endY);
          ctx.lineTo(endX - 5 * Math.cos(angle - 0.42), endY - 5 * Math.sin(angle - 0.42));
          ctx.lineTo(endX - 5 * Math.cos(angle + 0.42), endY - 5 * Math.sin(angle + 0.42));
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      },
    };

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
      toggleRow: { display: 'flex', gap: 4, alignItems: 'center' },
      toggle: (isActive) => ({
        fontSize: 10,
        padding: '2px 8px',
        borderRadius: 999,
        border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.35))',
        background: isActive ? 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,0.18))' : 'transparent',
        color: 'inherit',
        cursor: 'pointer',
        opacity: isActive ? 1 : 0.65,
      }),
      legendRow: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 10, opacity: 0.75 },
      legendChip: (color) => ({
        display: 'inline-flex',
        gap: 4,
        alignItems: 'center',
      }),
      legendDot: (color) => ({
        width: 8,
        height: 2,
        borderRadius: 1,
        background: color,
        display: 'inline-block',
      }),
      canvasWrap: { position: 'relative', height: 190, width: '100%' },
      canvas: { display: 'block', width: '100%', height: '100%' },
    };

    async function fetchSnapshot(sessionId, scope, signal) {
      const query = `sessionId=${encodeURIComponent(sessionId)}${scope === 'repo' ? '&scope=repo' : ''}`;
      const response = await fetch(`api/milestone/snapshot?${query}`, {
        headers: { accept: 'application/json' },
        credentials: 'same-origin',
        signal,
      });
      const fail = (key, params) => Object.assign(new Error(key), { i18nKey: key, i18nParams: params });
      if (response.status === 401 || response.status === 403) throw fail('error.ownerOnly');
      if (!response.headers.get('content-type')?.includes('application/json')) {
        throw fail('error.http', { status: response.status });
      }
      const data = await response.json();
      if (!response.ok && !data?.error) throw fail('error.request', { status: response.status });
      return data;
    }

    function useSnapshot(sessionId, scope) {
      const [state, setState] = React.useState(null);
      const cacheKey = `${sessionId}#${scope}`;
      React.useEffect(() => {
        if (!sessionId) return undefined;
        const controller = new AbortController();
        let timer;
        async function refresh() {
          try {
            const data = await fetchSnapshot(sessionId, scope, controller.signal);
            if (!controller.signal.aborted) setState({ key: cacheKey, data });
          } catch (error) {
            if (!controller.signal.aborted) setState({ key: cacheKey, error: error.message });
          } finally {
            if (!controller.signal.aborted) timer = setTimeout(refresh, 15000);
          }
        }
        void refresh();
        return () => {
          controller.abort();
          clearTimeout(timer);
        };
      }, [sessionId, scope]);
      if (!sessionId) return { error: 'Open a Session to view Milestone.' };
      return state?.key === cacheKey ? state : { loading: true };
    }

    function formatValue(value) {
      if (value === null || value === undefined) return '—';
      if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(3);
      return String(value);
    }


    function Chart(props) {
      const data = props.data;
      const t = props.t;
      const options = axisOptions(data);
      const xOptions = options.x;
      const yOptions = options.y;
      const objectives = data.objectives || [];

      const [mode, setMode] = React.useState('line');
      const [lineX, setLineX] = React.useState(COMMIT_KEY);
      const [lineY, setLineY] = React.useState(yOptions[0]?.key ?? '');
      const scatterDefaults = pickScatterAxes(data.records || [], objectives, yOptions);
      const [scatterX, setScatterX] = React.useState(scatterDefaults.x);
      const [scatterY, setScatterY] = React.useState(scatterDefaults.y);
      const canvasRef = React.useRef(null);

      const isScatter = mode === 'scatter';
      const activeX = isScatter
        ? (yOptions.some((option) => option.key === scatterX) ? scatterX : (yOptions[0]?.key ?? ''))
        : (xOptions.some((option) => option.key === lineX) ? lineX : COMMIT_KEY);
      const activeY = isScatter
        ? (yOptions.some((option) => option.key === scatterY) ? scatterY : (yOptions[1]?.key ?? yOptions[0]?.key ?? ''))
        : (yOptions.some((option) => option.key === lineY) ? lineY : (yOptions[0]?.key ?? ''));
      const records = data.records || [];
      const sessionIds = [...new Set(records.map((record) => record.session_id || ''))];
      const multiSession = !isScatter && sessionIds.length > 1;
      const commitFallback = !isScatter && multiSession && activeX === COMMIT_KEY;
      const effectiveX = commitFallback ? TIME_KEY : activeX;
      const xMeta = (isScatter ? yOptions : xOptions).find((option) => option.key === effectiveX);
      const yMeta = yOptions.find((option) => option.key === activeY);
      const byCommit = !isScatter && effectiveX === COMMIT_KEY;
      const points = yMeta
        ? (isScatter ? buildScatter(records, xMeta, yMeta) : buildSeries(records, xMeta, yMeta))
        : [];
      const sessionGroups = multiSession ? groupBySession(points) : [];
      const sessionColor = (id) =>
        SESSION_PALETTE[Math.max(0, sessionIds.indexOf(id)) % SESSION_PALETTE.length];

      const branches = [];
      for (const point of points) {
        const branch = point.record?.branch || '';
        if (!branches.includes(branch)) branches.push(branch);
      }
      const branchColor = (branch) => BRANCH_PALETTE[Math.max(0, branches.indexOf(branch)) % BRANCH_PALETTE.length];
      const links = isScatter
        ? points.slice(1).map((point, index) => ({
            from: index,
            to: index + 1,
            color: branchColor(point.record?.branch || ''),
          }))
        : [];

      const signature = [
        mode,
        effectiveX,
        activeY,
        multiSession ? 'multi' : 'single',
        points.map((point) => `${point.x}:${point.y}:${point.record.record_id}`).join('|'),
      ].join('#');

      const axisTitle = (meta) => {
        if (!meta) return '';
        const label = metricText(t, 'metric', meta);
        const unit = metricText(t, 'unit', meta);
        return unit ? `${label} (${unit})` : label;
      };

      React.useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || points.length === 0) return undefined;
        const computed = window.getComputedStyle(canvas);
        const token = (name, fallback) => computed.getPropertyValue(name).trim() || fallback;
        const labelColor = token('--dsw-alias-label-primary', '#8a8f98');
        const gridColor = token('--dsw-alias-border-l1', 'rgba(127,127,127,0.25)');
        const brandColor = token('--dsw-alias-brand-primary', '#247bbf');
        const warnColor = token('--dsw-alias-state-warn-primary', '#b8860b');

        const makeDataset = (groupPoints, color) => {
          const verified = groupPoints.map((point) => point.record.trust_level === 'VERIFIED');
          return {
            data: groupPoints.map((point) => ({ x: point.x, y: point.y, record: point.record })),
            borderColor: color,
            borderWidth: isScatter ? 0 : 1.6,
            showLine: !isScatter,
            tension: 0.2,
            pointRadius: isScatter ? 3.6 : 3,
            pointHoverRadius: 5,
            pointBackgroundColor: verified.map((ok) => (ok ? color : 'rgba(0,0,0,0)')),
            pointBorderColor: verified.map((ok) => (ok ? color : warnColor)),
            pointBorderWidth: verified.map((ok) => (ok ? 0 : 1.4)),
            labels: groupPoints.map((point) => point.x),
          };
        };
        const datasets = multiSession
          ? sessionGroups.map((group) => makeDataset(group.points, sessionColor(group.sessionId)))
          : [makeDataset(points, brandColor)];

        const clock = (ms) => {
          const at = new Date(Number(ms));
          const pad = (value) => String(value).padStart(2, '0');
          return `${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
        };
        const linearAxis = (meta, extra = {}) => ({
          type: 'linear',
          ...extra,
          title: { display: true, text: axisTitle(meta), color: labelColor, font: { size: 10 } },
          ticks: {
            color: labelColor,
            font: { size: 9 },
            maxTicksLimit: 6,
            callback: (value) => (meta?.source === 'time' ? clock(value) : formatTick(Number(value))),
          },
          grid: { color: gridColor, tickColor: 'rgba(0,0,0,0)' },
          border: { color: gridColor },
        });

        const chart = new ChartJS(canvas.getContext('2d'), {
          type: isScatter ? 'scatter' : 'line',
          data: { datasets },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { mode: 'nearest', intersect: false },
            plugins: {
              legend: { display: false },
              milestoneTrajectory: { links },
              tooltip: {
                callbacks: {
                  title: (items) => {
                    const record = items[0]?.raw?.record;
                    return `${String(record?.commit || '').slice(0, 12)}${record?.branch ? ` · ${record.branch}` : ''}`;
                  },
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
                    title: { display: true, text: t('chart.axis.commitTitle'), color: labelColor, font: { size: 10 } },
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
                : linearAxis(xMeta, isScatter ? { grace: '10%' } : {}),
              y: linearAxis(yMeta, { grace: '8%' }),
            },
          },
          plugins: [trajectoryPlugin],
        });
        return () => chart.destroy();
        // The signature covers every value the chart draws; helpers rebuilt on
        // each render must not become dependencies by identity.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [signature]);

      if (yOptions.length === 0) {
        return h('div', { style: styles.chart }, h('div', { style: styles.chartNote }, t('empty.metrics')));
      }

      const select = (which, value, list, onChange) =>
        h(
          'select',
          {
            'aria-label': which === 'x' ? t('chart.x') : t('chart.y'),
            style: styles.select,
            value,
            onChange: (event) => onChange(event.target.value),
          },
          list.map((option) =>
            h(
              'option',
              { key: option.key, value: option.key },
              option.labelKey ? t(option.labelKey) : metricText(t, 'metric', option),
            ),
          ),
        );

      const toggle = (id, label) =>
        h(
          'button',
          {
            key: id,
            type: 'button',
            style: styles.toggle(mode === id),
            'aria-pressed': mode === id ? 'true' : 'false',
            onClick: () => setMode(id),
          },
          label,
        );

      const axisBar = h(
        'div',
        { style: styles.axisBar },
        h(
          'span',
          { style: styles.toggleRow },
          toggle('line', t('chart.line')),
          toggle('scatter', t('chart.scatter')),
        ),
        h(
          'span',
          { style: styles.axisField },
          h('span', { style: styles.axisLabel }, t('chart.x')),
          select('x', activeX, isScatter ? yOptions : xOptions, isScatter ? setScatterX : setLineX),
        ),
        h(
          'span',
          { style: styles.axisField },
          h('span', { style: styles.axisLabel }, t('chart.y')),
          select('y', activeY, yOptions, isScatter ? setScatterY : setLineY),
        ),
      );

      if (points.length === 0) {
        return h('div', { style: styles.chart }, axisBar, h('div', { style: styles.chartNote }, t('empty.points')));
      }

      const notes = [t('chart.points', { used: points.length, total: records.length }), t('chart.hollow')];
      if (isScatter) notes.push(t('chart.trajectory'));
      if (commitFallback) notes.push(t('chart.noCommitAxis'));
      if (multiSession) notes.push(t('scope.sessions', { count: sessionIds.length }));
      const sessionLegend = multiSession
        ? h(
            'div',
            { style: styles.legendRow },
            ...sessionGroups.map((group) =>
              h(
                'span',
                { key: group.sessionId || 'none', style: styles.legendChip(sessionColor(group.sessionId)) },
                h('span', { style: styles.legendDot(sessionColor(group.sessionId)) }),
                `${String(group.sessionId || '—').slice(-8)} · ${group.points.length}`,
              ),
            ),
          )
        : null;
      const legend =
        isScatter && branches.length > 1
          ? h(
              'div',
              { style: styles.legendRow },
              h('span', null, t('chart.branchLegend')),
              ...branches.map((branch) =>
                h(
                  'span',
                  { key: branch || 'none', style: styles.legendChip(branchColor(branch)) },
                  h('span', { style: styles.legendDot(branchColor(branch)) }),
                  branch || '—',
                ),
              ),
            )
          : null;

      return h(
        'div',
        { style: styles.chart },
        axisBar,
        h('div', { style: styles.canvasWrap }, h('canvas', { ref: canvasRef, style: styles.canvas })),
        sessionLegend,
        legend,
        h('div', { style: styles.chartNote }, notes.join(' · ')),
      );
    }

    function RecordRow({ record, frontier, t }) {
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
            ? h('span', { style: { fontSize: 10, color: 'var(--dsw-alias-state-error-primary, #c0392b)' } }, t('constraint.failed'))
            : null,
        ),
      );
    }

    const errorKeyFor = (code) =>
      ({
        NOT_GIT_REPO: 'error.notGitRepo',
        SESSION_UNAVAILABLE: 'error.sessionGone',
      })[code] || null;

    function Panel(props) {
      const sessionId = props.sessionId;
      const t = useTranslator();
      const [scope, setScope] = React.useState('session');
      const state = useSnapshot(sessionId, scope);
      if (state.loading) return h('div', { style: styles.root }, h('div', { style: styles.empty }, t('loading')));
      if (state.error) {
        const message = state.error.i18nKey
          ? t(state.error.i18nKey, state.error.i18nParams)
          : state.error.message || String(state.error);
        return h('div', { style: styles.root }, h('div', { style: styles.error }, message));
      }
      const data = state.data || {};
      if (data.error) {
        const key = errorKeyFor(data.error.code);
        const message = key
          ? t(key)
          : t('error.code', { code: data.error.code, message: data.error.message || '' });
        return h('div', { style: styles.root }, h('div', { style: styles.error }, message));
      }
      if (!data.initialized) {
        return h(
          'div',
          { style: styles.root },
          h('div', { style: styles.name }, 'Milestone'),
          h('div', { style: styles.empty }, t('empty.schema')),
        );
      }
      const frontier = new Set(data.frontier || []);
      const activeRuns = (data.active_runs || []).length;
      return h(
        'div',
        { style: styles.root },
        h(
          'div',
          { style: styles.header },
          h('span', { style: styles.name }, data.project),
          h('span', { style: styles.meta }, data.preset),
          h('span', { style: { ...styles.mono, opacity: 0.6 } }, (data.head || '').slice(0, 7) || t('meta.commit')),
        ),
        h(
          'div',
          { style: styles.meta },
          `${t('meta.baseline', { id: data.baseline_id || '—' })} · ` +
            t('meta.records', { count: (data.records || []).length }) +
            (activeRuns ? ` · ${t('meta.running', { count: activeRuns })}` : ''),
        ),
        h(
          'div',
          { style: styles.toggleRow },
          h(
            'button',
            {
              type: 'button',
              style: styles.toggle(scope === 'session'),
              'aria-pressed': scope === 'session' ? 'true' : 'false',
              onClick: () => setScope('session'),
            },
            t('scope.session'),
          ),
          h(
            'button',
            {
              type: 'button',
              style: styles.toggle(scope === 'repo'),
              'aria-pressed': scope === 'repo' ? 'true' : 'false',
              onClick: () => setScope('repo'),
            },
            t('scope.repo'),
          ),
        ),
        h(Chart, { key: 'chart', data, t }),
        ...(data.records || [])
          .slice()
          .reverse()
          .map((record) => h(RecordRow, { key: record.record_id, record, t, frontier: frontier.has(record.record_id) })),
        (data.records || []).length === 0
          ? h('div', { style: styles.empty }, t('empty.records'))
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
        localeService = ctx.locale ?? null;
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
