import {
  CategoryScale,
  Chart as ChartJS,
  LinearScale,
  LineController,
  LineElement,
  LogarithmicScale,
  PointElement,
  ScatterController,
  Tooltip,
} from 'chart.js';
import zoomPlugin from 'chartjs-plugin-zoom';
import icon from './icon.svg';
import { createPlot } from './src/shared/plot-view.js';
import { createWorkspace } from './src/shared/workspace.js';
import { emptyScope, fetchSnapshot, snapshotFailure } from './src/shared/snapshot-transport.js';
import { translate } from './src/shared/i18n.js';

ChartJS.register(
  LineController,
  ScatterController,
  PointElement,
  LineElement,
  LinearScale,
  LogarithmicScale,
  CategoryScale,
  Tooltip,
  zoomPlugin,
);

window.__ModuleLoader__.load({
  id: '@local/dsh-milestone',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const KIND = 'milestone';
    const ID = '@local/dsh-milestone';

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

    const styles = {
      root: {
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: '12px',
        fontSize: 12,
        color: 'var(--dsw-alias-label-primary, inherit)',
        background: 'var(--dsw-alias-bg-base, transparent)',
        overflow: 'auto',
        height: '100%',
        boxSizing: 'border-box',
      },
      name: { fontWeight: 650, fontSize: 14 },
      empty: { opacity: 0.7, lineHeight: 1.6 },
      error: { color: 'var(--dsw-alias-state-error-primary, #c0392b)', lineHeight: 1.6 },
    };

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
            if (!controller.signal.aborted) setState({ key: cacheKey, sessionId, data });
          } catch (error) {
            if (!controller.signal.aborted) setState(prev => snapshotFailure(prev, cacheKey, sessionId, scope, error));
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
      if (!sessionId) return { error: { i18nKey: 'error.session' } };
      if (state?.key === cacheKey) return state;
      return state?.sessionId === sessionId && state.data?.initialized
        ? { loading: true, data: emptyScope(state.data, scope) } : { loading: true };
    }

    const Chart = createPlot(React, ChartJS);
    const Workspace = createWorkspace(React, Chart);

    const errorKeyFor = (code) =>
      ({
        NOT_GIT_REPO: 'error.notGitRepo',
        SESSION_UNAVAILABLE: 'error.sessionGone',
      })[code] || null;

    function Panel(props) {
      const sessionId = props.sessionId;
      const t = useTranslator();
      const [scope, setScope] = React.useState('repo');
      const state = useSnapshot(sessionId, scope);
      if (state.loading && !state.data) return h('div', { style: styles.root }, h('div', { style: styles.empty }, t('loading')));
      const error = state.error || state.failure;
      const failure = error && (error.i18nKey ? t(error.i18nKey, error.i18nParams) : error.message || String(error));
      if (state.error) {
        return h('div', { style: styles.root }, h('div', { style: styles.error }, failure));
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
      return h(Workspace, { key: sessionId, data, t, scope, setScope, failure, loading: state.loading, stale: state.stale });
    }

    function MilestoneIcon({ size = 14, className } = {}) {
      return h('img', { src: icon, width: size, height: size, className, alt: '', 'aria-hidden': true });
    }

    function Title() {
      return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5 } },
        h(MilestoneIcon), 'Milestone');
    }

    return {
      inject: ['slots', 'sidebarRightTabs', 'locale'],
      apply(ctx) {
        localeService = ctx.locale ?? null;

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
                icon: MilestoneIcon,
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
      },
    };
  },
});
