import { EventEmitter } from 'node:events';

/**
 * In-process change signals (gap G-26). A signal says only "something about this report changed"; the browser
 * then reads the data through the normal, authorized routes, so no report content travels here.
 * Signals are queued on the transaction and sent only after it commits. With several API instances, a browser
 * hears changes made on its own instance at once and the rest on its slower periodic refresh.
 */
export interface LiveSignal {
  kind: 'REPORT' | 'INBOX';
  organizationId: string;
  reportId: string | null;
  /** Set for signals meant for particular people; otherwise the whole organization hears it. */
  userIds?: string[];
  /** Someone in the organization who must not learn of this change (DEC-048). */
  exceptUserId?: string | null;
}

const queued = new WeakMap<object, LiveSignal[]>();
const bus = new EventEmitter();
bus.setMaxListeners(0);

export function queueLiveSignal(tx: object, signal: LiveSignal): void {
  const list = queued.get(tx);
  if (list) list.push(signal);
  else queued.set(tx, [signal]);
}

/** Called once the transaction has committed. A rolled-back transaction never reaches this. */
export function flushLiveSignals(tx: object): void {
  const list = queued.get(tx);
  if (!list) return;
  queued.delete(tx);
  for (const signal of list) bus.emit('signal', signal);
}

export function onLiveSignal(listener: (signal: LiveSignal) => void): () => void {
  bus.on('signal', listener);
  return () => bus.off('signal', listener);
}
