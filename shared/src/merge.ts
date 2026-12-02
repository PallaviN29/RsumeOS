import type { ConflictRecord, Operation, WorkingState } from './types.js';
import { compareHLC } from './hlc.js';
import { getByPath } from './reducer.js';

export interface MergeEvaluation {
  kind: 'apply' | 'skip_lww' | 'conflict';
  conflict?: Omit<ConflictRecord, 'id' | 'createdAt'>;
}

function isSameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Evaluates an incoming Operation against the current authoritative state & committed op history.
 * - Different fields modified concurrently -> auto-merge ('apply' or 'skip_lww' by HLC).
 * - Same field modified by a different device after op.baseVersion -> true conflict ('conflict').
 * - Edit to a widget deleted after op.baseVersion (or delete of a widget edited after op.baseVersion) -> delete-vs-edit conflict.
 */
export function evaluateOperationMerge(
  incoming: Operation,
  authoritativeState: WorkingState,
  committedOps: Operation[],
  deviceNames: Record<string, string>
): MergeEvaluation {
  const currentFieldMeta = authoritativeState._meta.fieldClocks[incoming.path];
  const currentValue = getByPath(authoritativeState as unknown as Record<string, any>, incoming.path);

  // 1. Check delete-vs-edit on widgets.<id>
  const parts = incoming.path.split('.');
  if (parts[0] === 'widgets' && parts[1]) {
    const widgetId = parts[1];
    const widget = authoritativeState.widgets[widgetId];

    // Case A: Incoming edits a widget field, but widget was deleted by another device after baseVersion
    if (parts.length > 2 && incoming.type !== 'delete' && widget?.deleted) {
      const deleteOp = [...committedOps]
        .reverse()
        .find(
          (o) =>
            o.deviceId !== incoming.deviceId &&
            (o.serverSeq ?? 0) > incoming.baseVersion &&
            ((o.path === `widgets.${widgetId}` && o.type === 'delete') ||
              (o.path === `widgets.${widgetId}.deleted` && o.value === true))
        );
      if (deleteOp) {
        return {
          kind: 'conflict',
          conflict: {
            dashboardId: incoming.dashboardId,
            path: `widgets.${widgetId}`,
            kind: 'delete-vs-edit',
            status: 'open',
            localOp: incoming,
            remoteOp: deleteOp,
            localDeviceName: incoming.deviceName || deviceNames[incoming.deviceId] || incoming.deviceId,
            remoteDeviceName: deleteOp.deviceName || deviceNames[deleteOp.deviceId] || deleteOp.deviceId,
            localValue: { editPath: incoming.path, value: incoming.value, widgetTitle: widget.title },
            remoteValue: { deleted: true, widgetTitle: widget.title },
          },
        };
      }
    }

    // Case B: Incoming deletes a widget that another device edited after baseVersion
    const isDeleteOp =
      (parts.length === 2 && incoming.type === 'delete') ||
      (parts.length === 3 && parts[2] === 'deleted' && incoming.value === true);
    if (isDeleteOp) {
      const editOp = [...committedOps]
        .reverse()
        .find(
          (o) =>
            o.deviceId !== incoming.deviceId &&
            (o.serverSeq ?? 0) > incoming.baseVersion &&
            o.path.startsWith(`widgets.${widgetId}.`) &&
            o.path !== `widgets.${widgetId}.deleted`
        );
      if (editOp) {
        return {
          kind: 'conflict',
          conflict: {
            dashboardId: incoming.dashboardId,
            path: `widgets.${widgetId}`,
            kind: 'delete-vs-edit',
            status: 'open',
            localOp: incoming,
            remoteOp: editOp,
            localDeviceName: incoming.deviceName || deviceNames[incoming.deviceId] || incoming.deviceId,
            remoteDeviceName: editOp.deviceName || deviceNames[editOp.deviceId] || editOp.deviceId,
            localValue: { deleted: true, widgetTitle: widget?.title || widgetId },
            remoteValue: { editPath: editOp.path, value: editOp.value, widgetTitle: widget?.title || widgetId },
          },
        };
      }
    }
  }

  // 2. Check same-property concurrent modification
  // UI / navigation / selection paths auto-merge silently via HLC LWW without prompting
  const isSilentLwwPath =
    incoming.path.startsWith('ui.') ||
    incoming.path.startsWith('navigation.') ||
    incoming.path.startsWith('selection.');

  if (
    !isSilentLwwPath &&
    currentFieldMeta &&
    currentFieldMeta.deviceId !== incoming.deviceId &&
    currentFieldMeta.serverSeq > incoming.baseVersion
  ) {
    // Find the remote op that touched this path after baseVersion
    const remoteOp = [...committedOps]
      .reverse()
      .find(
        (o) =>
          o.path === incoming.path &&
          o.deviceId !== incoming.deviceId &&
          (o.serverSeq ?? 0) > incoming.baseVersion
      );

    if (remoteOp && !isSameValue(currentValue, incoming.value)) {
      return {
        kind: 'conflict',
        conflict: {
          dashboardId: incoming.dashboardId,
          path: incoming.path,
          kind: 'value',
          status: 'open',
          localOp: incoming,
          remoteOp,
          localDeviceName: incoming.deviceName || deviceNames[incoming.deviceId] || incoming.deviceId,
          remoteDeviceName: remoteOp.deviceName || deviceNames[remoteOp.deviceId] || remoteOp.deviceId,
          localValue: incoming.value,
          remoteValue: currentValue,
        },
      };
    }
  }

  // 3. Disjoint path or same-device edit -> auto-merge with HLC LWW check
  if (currentFieldMeta && compareHLC(incoming.hlcTimestamp, currentFieldMeta.hlc) < 0) {
    return { kind: 'skip_lww' };
  }

  return { kind: 'apply' };
}

export function mergeConflictValues(localValue: unknown, remoteValue: unknown): unknown {
  if (typeof localValue === 'string' && typeof remoteValue === 'string') {
    if (localValue === remoteValue) return localValue;
    return `${remoteValue} / ${localValue}`;
  }
  if (Array.isArray(localValue) && Array.isArray(remoteValue)) {
    const merged = [...remoteValue];
    for (const item of localValue) {
      if (!merged.some((m) => JSON.stringify(m) === JSON.stringify(item))) {
        merged.push(item);
      }
    }
    return merged;
  }
  if (
    localValue &&
    remoteValue &&
    typeof localValue === 'object' &&
    typeof remoteValue === 'object'
  ) {
    return { ...(remoteValue as Record<string, unknown>), ...(localValue as Record<string, unknown>) };
  }
  return localValue;
}
