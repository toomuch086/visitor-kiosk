import type { Config } from '../config.js';
import type { Db } from '../db.js';
import type { EventBus } from '../events.js';

export interface Ctx {
  db: Db;
  bus: EventBus;
  config: Config;
  /** True when browsers reach this app over HTTPS, so cookies are marked Secure. */
  secure: boolean;
}
