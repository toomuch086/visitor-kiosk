import { EventEmitter } from 'node:events';

/**
 * In-process event bus. Dashboards and door phones get a "change" ping and refetch.
 * One server instance only: to run several, swap this for Postgres LISTEN/NOTIFY.
 */
export interface ChangeEvent {
  kind: 'visit' | 'host' | 'device' | 'user' | 'settings';
  id?: string;
}

export class EventBus {
  private emitter = new EventEmitter();
  constructor() {
    this.emitter.setMaxListeners(0);
  }
  change(e: ChangeEvent) {
    this.emitter.emit('change', e);
  }
  onChange(fn: (e: ChangeEvent) => void) {
    this.emitter.on('change', fn);
    return () => this.emitter.off('change', fn);
  }
}
