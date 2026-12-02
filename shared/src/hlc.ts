import type { HLC } from './types.js';

export function createHLC(nodeId: string, now: number = Date.now()): HLC {
  return {
    wallTime: now,
    counter: 0,
    nodeId,
  };
}

export function tickHLC(local: HLC, now: number = Date.now()): HLC {
  const wallTime = Math.max(local.wallTime, now);
  const counter = wallTime === local.wallTime ? local.counter + 1 : 0;
  return {
    wallTime,
    counter,
    nodeId: local.nodeId,
  };
}

export function receiveHLC(local: HLC, remote: HLC, now: number = Date.now()): HLC {
  const wallTime = Math.max(local.wallTime, remote.wallTime, now);
  let counter = 0;

  if (wallTime === local.wallTime && wallTime === remote.wallTime) {
    counter = Math.max(local.counter, remote.counter) + 1;
  } else if (wallTime === local.wallTime) {
    counter = local.counter + 1;
  } else if (wallTime === remote.wallTime) {
    counter = remote.counter + 1;
  }

  return {
    wallTime,
    counter,
    nodeId: local.nodeId,
  };
}

export function compareHLC(a: HLC, b: HLC): number {
  if (a.wallTime !== b.wallTime) {
    return a.wallTime < b.wallTime ? -1 : 1;
  }
  if (a.counter !== b.counter) {
    return a.counter < b.counter ? -1 : 1;
  }
  if (a.nodeId !== b.nodeId) {
    return a.nodeId < b.nodeId ? -1 : 1;
  }
  return 0;
}

export function formatHLC(hlc: HLC): string {
  const seq = String(hlc.counter).padStart(3, '0');
  const shortTime = String(hlc.wallTime).slice(-6);
  return `${shortTime}.${seq}@${hlc.nodeId}`;
}
