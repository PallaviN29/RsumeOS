import type { DemoUser, Role, WorkingState } from './types.js';
import { getPermissionFlags } from './permissions.js';
import { generateNKeysBetween } from './fractional.js';

export const DEMO_USERS: DemoUser[] = [
  {
    id: 'alice',
    name: 'Alice Chen',
    email: 'alice@resumeos.dev',
    role: 'owner',
    avatarColor: '#6366f1',
    title: 'VP of Revenue Ops',
  },
  {
    id: 'bob',
    name: 'Bob Rivera',
    email: 'bob@resumeos.dev',
    role: 'editor',
    avatarColor: '#06b6d4',
    title: 'Analytics Lead',
  },
  {
    id: 'carol',
    name: 'Carol Patel',
    email: 'carol@resumeos.dev',
    role: 'viewer',
    avatarColor: '#f59e0b',
    title: 'Executive Sponsor',
  },
];

export const DEFAULT_DASHBOARD_ID = 'dash-q3-revenue';

export function computeCalculatorResults(calc: {
  growthRatePct: number;
  churnOffsetPct: number;
  baseMultiplier: number;
}) {
  const baseArr = 4820000;
  const effectiveGrowth = (calc.growthRatePct - Math.max(0, calc.churnOffsetPct)) / 100;
  const projectedArr = Math.round(baseArr * calc.baseMultiplier * (1 + effectiveGrowth));
  const netDelta = projectedArr - baseArr;
  const spread = Math.round(projectedArr * 0.065);
  return {
    projectedArr,
    netDelta,
    confidenceLow: projectedArr - spread,
    confidenceHigh: projectedArr + spread,
  };
}

export function createSeedWorkingState(userId = 'alice', role: Role = 'owner'): WorkingState {
  const keys = generateNKeysBetween(null, null, 5);
  const calcBase = {
    growthRatePct: 12,
    churnOffsetPct: 1.5,
    baseMultiplier: 1.0,
  };

  return {
    dashboardId: DEFAULT_DASHBOARD_ID,
    navigation: {
      route: '/designer',
      queryParams: { dashboard: DEFAULT_DASHBOARD_ID },
      backStack: ['/designer'],
    },
    ui: {
      scrollOffsets: {
        canvas: { x: 0, y: 0 },
        inspector: { x: 0, y: 0 },
      },
      openPanels: {
        inspector: true,
        calculator: false,
        stepperDrawer: true,
        activeInspectorTab: 'properties',
      },
      sidebarCollapsed: false,
      zoomLevel: 1,
    },
    workflow: {
      currentStage: 'design',
      stages: {
        design: {
          completed: false,
          progressPct: 67,
          checklist: {
            hasTitle: true,
            hasThreeWidgets: true,
            layoutReviewed: false,
          },
        },
        connect: {
          completed: false,
          progressPct: 50,
          checklist: {
            sourceSelected: true,
            refreshConfigured: false,
          },
        },
        review: {
          completed: false,
          progressPct: 0,
          checklist: {
            numbersVerified: false,
            stakeholderNotes: false,
          },
        },
        publish: {
          completed: false,
          progressPct: 0,
          checklist: {
            permissionsChecked: false,
            published: false,
          },
        },
      },
    },
    selection: {
      selectedWidgetIds: ['w-kpi-arr'],
      activeTool: 'select',
      dragGhost: null,
    },
    dashboardMeta: {
      title: 'Q3 Revenue Dashboard',
      description: 'Executive ARR, regional pipeline coverage, and Q4 forecast scenarios.',
      dataSource: 'Snowflake Prod Warehouse',
      refreshInterval: '15m',
      publishedAt: null,
      publishedVersion: 0,
    },
    widgets: {
      'w-kpi-arr': {
        id: 'w-kpi-arr',
        type: 'kpi',
        title: 'Net Annual Recurring Revenue',
        subtitle: 'Live ARR + What-If Forecast',
        layout: { x: 0, y: 0, w: 4, h: 3 },
        orderKey: keys[0],
        accentColor: '#6366f1',
        metricKey: 'arr',
        kpiValue: 4820000,
        kpiUnit: '$',
        kpiDelta: 18.4,
      },
      'w-line-rev': {
        id: 'w-line-rev',
        type: 'line',
        title: 'Monthly Revenue Trajectory',
        subtitle: 'Actuals vs What-If Projection ($k)',
        layout: { x: 4, y: 0, w: 8, h: 4 },
        orderKey: keys[1],
        accentColor: '#06b6d4',
        data: [
          { month: 'Apr', actual: 340, forecast: 340 },
          { month: 'May', actual: 368, forecast: 368 },
          { month: 'Jun', actual: 392, forecast: 392 },
          { month: 'Jul', actual: 415, forecast: 422 },
          { month: 'Aug', actual: 448, forecast: 460 },
          { month: 'Sep', actual: 482, forecast: 505 },
        ],
      },
      'w-bar-region': {
        id: 'w-bar-region',
        type: 'bar',
        title: 'Pipeline by Region',
        subtitle: 'Weighted Q3 Qualified ($k)',
        layout: { x: 0, y: 3, w: 4, h: 4 },
        orderKey: keys[2],
        accentColor: '#10b981',
        data: [
          { region: 'NA', pipeline: 2150, closed: 1420 },
          { region: 'EMEA', pipeline: 1480, closed: 960 },
          { region: 'APAC', pipeline: 940, closed: 610 },
          { region: 'LATAM', pipeline: 520, closed: 310 },
        ],
      },
      'w-table-deals': {
        id: 'w-table-deals',
        type: 'table',
        title: 'Top Enterprise Deals',
        subtitle: 'Closing in current sprint',
        layout: { x: 4, y: 4, w: 5, h: 3 },
        orderKey: keys[3],
        accentColor: '#f59e0b',
        data: [
          { account: 'Acme Cloud', stage: 'Negotiation', arr: 240000, owner: 'Alice' },
          { account: 'Globex Systems', stage: 'Security Review', arr: 185000, owner: 'Bob' },
          { account: 'Initech Bio', stage: 'Commit', arr: 142000, owner: 'Alice' },
          { account: 'Stark Logistics', stage: 'Proposal', arr: 98000, owner: 'Bob' },
        ],
      },
      'w-note-exec': {
        id: 'w-note-exec',
        type: 'note',
        title: 'Q3 Executive Summary',
        subtitle: 'Board packet talking points',
        layout: { x: 9, y: 4, w: 3, h: 3 },
        orderKey: keys[4],
        accentColor: '#ec4899',
        noteContent:
          '• Net retention reached 118.4% (+2.1 pts QoQ)\n• EMEA enterprise expansion outpaced plan by 14%\n• Review what-if upside before publishing board link.',
      },
    },
    drafts: {
      dashboardTitleDraft: 'Q3 Revenue Dashboard',
      widgetEdits: {},
      filterDraft: {
        dateRange: 'Q3 2026',
        region: 'All Regions',
        segment: 'Enterprise',
      },
      inviteFormDraft: {
        email: '',
        role: 'editor',
        message: '',
      },
      reviewNotesDraft: '',
    },
    calculator: {
      open: false,
      growthRatePct: calcBase.growthRatePct,
      churnOffsetPct: calcBase.churnOffsetPct,
      baseMultiplier: calcBase.baseMultiplier,
      scenarioName: 'Q3 Base + Upside',
      targetQuarter: 'Q4 2026',
      applyToCharts: true,
      intermediateResults: computeCalculatorResults(calcBase),
    },
    permissions: {
      userId,
      role,
      flags: getPermissionFlags(role),
      permVersion: 1,
    },
    pendingActions: {},
    _meta: {
      lastServerSeq: 0,
      fieldClocks: {},
    },
  };
}
