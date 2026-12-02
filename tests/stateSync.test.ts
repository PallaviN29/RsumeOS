import { describe, expect, it } from 'vitest';
import {
  applyOperationInPlace,
  cloneWorkingState,
  compareHLC,
  createHLC,
  createSeedWorkingState,
  evaluateOperationMerge,
  generateKeyBetween,
  generateNKeysBetween,
  isOperationPermitted,
  mergeConflictValues,
  receiveHLC,
  reduceOps,
  tickHLC,
  type Operation,
} from '@resumeos/shared';

describe('HLC (Hybrid Logical Clock)', () => {
  it('ticks monotonically and advances on remote receive', () => {
    const a = createHLC('dev-a', 1000);
    const a1 = tickHLC(a, 1000);
    const a2 = tickHLC(a1, 1000);
    expect(a1.counter).toBe(1);
    expect(a2.counter).toBe(2);
    expect(compareHLC(a, a1)).toBe(-1);
    expect(compareHLC(a1, a2)).toBe(-1);

    const b = { wallTime: 1000, counter: 5, nodeId: 'dev-b' };
    const merged = receiveHLC(a2, b, 1000);
    expect(merged.wallTime).toBe(1000);
    expect(merged.counter).toBe(6);
    expect(merged.nodeId).toBe('dev-a');
  });
});

describe('Fractional Indexing', () => {
  it('generates strictly ordered keys between arbitrary bounds', () => {
    const keys = generateNKeysBetween(null, null, 5);
    for (let i = 1; i < keys.length; i++) {
      expect(keys[i - 1] < keys[i]).toBe(true);
    }
    const mid = generateKeyBetween(keys[1], keys[2]);
    expect(keys[1] < mid && mid < keys[2]).toBe(true);
  });
});

describe('Reducer & Deterministic Replay', () => {
  it('guarantees replay(ops) === incremental currentState', () => {
    const seed = createSeedWorkingState('alice', 'owner');
    const incremental = cloneWorkingState(seed);

    let hlcA = createHLC('laptop-a', 2000);
    const ops: Operation[] = [
      {
        id: 'op-1',
        dashboardId: seed.dashboardId,
        deviceId: 'laptop-a',
        userId: 'alice',
        hlcTimestamp: (hlcA = tickHLC(hlcA, 2000)),
        path: 'workflow.currentStage',
        type: 'set',
        value: 'review',
        baseVersion: 0,
        serverSeq: 1,
        createdAt: 2001,
      },
      {
        id: 'op-2',
        dashboardId: seed.dashboardId,
        deviceId: 'laptop-a',
        userId: 'alice',
        hlcTimestamp: (hlcA = tickHLC(hlcA, 2002)),
        path: 'calculator.growthRatePct',
        type: 'set',
        value: 28,
        baseVersion: 1,
        serverSeq: 2,
        createdAt: 2002,
      },
      {
        id: 'op-3',
        dashboardId: seed.dashboardId,
        deviceId: 'laptop-a',
        userId: 'alice',
        hlcTimestamp: (hlcA = tickHLC(hlcA, 2003)),
        path: 'widgets.w-kpi-arr.title',
        type: 'set',
        value: 'Updated ARR Metric',
        baseVersion: 2,
        serverSeq: 3,
        createdAt: 2003,
      },
    ];

    for (const op of ops) {
      applyOperationInPlace(incremental, op);
    }

    const replayed = reduceOps(seed, ops);
    expect(replayed).toEqual(incremental);
    expect(replayed.workflow.currentStage).toBe('review');
    expect(replayed.calculator.growthRatePct).toBe(28);
    expect(replayed.calculator.intermediateResults.projectedArr).toBeGreaterThan(4820000);
  });
});

describe('Conflict Detection & Auto-Merge', () => {
  it('auto-merges disjoint field edits from two devices without conflict', () => {
    const seed = createSeedWorkingState('alice', 'owner');
    const opB: Operation = {
      id: 'op-b1',
      dashboardId: seed.dashboardId,
      deviceId: 'tablet-b',
      deviceName: 'Tablet B',
      userId: 'alice',
      hlcTimestamp: { wallTime: 3000, counter: 1, nodeId: 'tablet-b' },
      path: 'widgets.w-line-rev.title',
      type: 'set',
      value: 'Tablet B Line Title',
      baseVersion: 0,
      serverSeq: 1,
      createdAt: 3000,
    };

    const stateAfterB = reduceOps(seed, [opB]);

    // Device A offline (baseVersion 0) edited a DIFFERENT widget's title
    const opAOffline: Operation = {
      id: 'op-a1',
      dashboardId: seed.dashboardId,
      deviceId: 'laptop-a',
      deviceName: 'Laptop A',
      userId: 'alice',
      hlcTimestamp: { wallTime: 3005, counter: 1, nodeId: 'laptop-a' },
      path: 'widgets.w-kpi-arr.title',
      type: 'set',
      value: 'Laptop A KPI Title',
      baseVersion: 0,
      createdAt: 3005,
    };

    const res = evaluateOperationMerge(opAOffline, stateAfterB, [opB], {
      'laptop-a': 'Laptop A',
      'tablet-b': 'Tablet B',
    });
    expect(res.kind).toBe('apply');
  });

  it('detects true conflict when same property is edited by two devices offline', () => {
    const seed = createSeedWorkingState('alice', 'owner');
    const opB: Operation = {
      id: 'op-b1',
      dashboardId: seed.dashboardId,
      deviceId: 'tablet-b',
      deviceName: 'Tablet B',
      userId: 'alice',
      hlcTimestamp: { wallTime: 3000, counter: 1, nodeId: 'tablet-b' },
      path: 'widgets.w-kpi-arr.title',
      type: 'set',
      value: 'ARR (Tablet B)',
      baseVersion: 0,
      serverSeq: 1,
      createdAt: 3000,
    };

    const stateAfterB = reduceOps(seed, [opB]);

    const opAOffline: Operation = {
      id: 'op-a1',
      dashboardId: seed.dashboardId,
      deviceId: 'laptop-a',
      deviceName: 'Laptop A',
      userId: 'alice',
      hlcTimestamp: { wallTime: 3005, counter: 1, nodeId: 'laptop-a' },
      path: 'widgets.w-kpi-arr.title',
      type: 'set',
      value: 'ARR (Laptop A)',
      baseVersion: 0,
      createdAt: 3005,
    };

    const res = evaluateOperationMerge(opAOffline, stateAfterB, [opB], {
      'laptop-a': 'Laptop A',
      'tablet-b': 'Tablet B',
    });
    expect(res.kind).toBe('conflict');
    expect(res.conflict?.kind).toBe('value');
    expect(res.conflict?.localValue).toBe('ARR (Laptop A)');
    expect(res.conflict?.remoteValue).toBe('ARR (Tablet B)');
    expect(mergeConflictValues('ARR (Laptop A)', 'ARR (Tablet B)')).toBe('ARR (Tablet B) / ARR (Laptop A)');
  });

  it('detects delete-vs-edit conflict explicitly', () => {
    const seed = createSeedWorkingState('alice', 'owner');
    const deleteOp: Operation = {
      id: 'op-del',
      dashboardId: seed.dashboardId,
      deviceId: 'tablet-b',
      deviceName: 'Tablet B',
      userId: 'alice',
      hlcTimestamp: { wallTime: 4000, counter: 1, nodeId: 'tablet-b' },
      path: 'widgets.w-note-exec',
      type: 'delete',
      value: true,
      baseVersion: 0,
      serverSeq: 1,
      createdAt: 4000,
    };
    const stateAfterDel = reduceOps(seed, [deleteOp]);

    const editOffline: Operation = {
      id: 'op-edit',
      dashboardId: seed.dashboardId,
      deviceId: 'laptop-a',
      deviceName: 'Laptop A',
      userId: 'alice',
      hlcTimestamp: { wallTime: 4005, counter: 1, nodeId: 'laptop-a' },
      path: 'widgets.w-note-exec.title',
      type: 'set',
      value: 'Board Talking Points (Updated)',
      baseVersion: 0,
      createdAt: 4005,
    };

    const res = evaluateOperationMerge(editOffline, stateAfterDel, [deleteOp], {
      'laptop-a': 'Laptop A',
      'tablet-b': 'Tablet B',
    });
    expect(res.kind).toBe('conflict');
    expect(res.conflict?.kind).toBe('delete-vs-edit');
  });
});

describe('Permissions & Quarantine Validation', () => {
  it('blocks layout/publish ops for downgraded viewer role while allowing calculator exploration', () => {
    expect(isOperationPermitted('editor', 'pendingActions.pub-1', 'set').permitted).toBe(true);
    expect(isOperationPermitted('viewer', 'pendingActions.pub-1', 'set').permitted).toBe(false);
    expect(isOperationPermitted('viewer', 'widgets.w-kpi-arr.title', 'set').permitted).toBe(false);
    expect(isOperationPermitted('viewer', 'calculator.growthRatePct', 'set').permitted).toBe(true);
  });
});
