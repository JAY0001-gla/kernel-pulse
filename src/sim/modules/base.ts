import { registerModule } from '../kernelApi';
import { lifecycleModule } from './lifecycle';
import { plannedModules } from './planned';
// Placeholders first, then real modules replace them by id. This file MUST be imported before any module file
// (ES imports are hoisted, so registration order is controlled by import order in index.ts).
plannedModules.forEach(registerModule);
registerModule(lifecycleModule);
