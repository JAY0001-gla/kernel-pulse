import { registerModule } from '../kernelApi.js';
import { lifecycleModule } from './lifecycle.js';
import { plannedModules } from './planned.js';
// Placeholders first, then real modules replace them by id. This file MUST be imported before any module file
// (ES imports are hoisted, so registration order is controlled by import order in index.ts).
plannedModules.forEach(registerModule);
registerModule(lifecycleModule);
