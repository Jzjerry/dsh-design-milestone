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
        color: 'var(--dsw-alias-text-primary, inherit)',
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
        border: '1px solid var(--dsw-alias-border-weak, rgba(127,127,127,0.25))',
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
            ? 'var(--dsw-alias-state-success, #2f9e63)'
            : tier === 'ARTIFACT'
              ? 'var(--dsw-alias-state-info, #247bbf)'
              : 'var(--dsw-alias-state-warning, #b8860b)',
      }),
      empty: { opacity: 0.7, lineHeight: 1.6 },
      error: { color: 'var(--dsw-alias-state-error, #c0392b)', lineHeight: 1.6 },
      button: {
        alignSelf: 'flex-start',
        fontSize: 11,
        padding: '3px 10px',
        borderRadius: 6,
        border: '1px solid var(--dsw-alias-border-weak, rgba(127,127,127,0.35))',
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
      },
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
