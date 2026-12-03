// Import order = registration order. base.ts registers the planned placeholders + lifecycle first; later files replace placeholders by id.
import './base.js';
import './process.js'; // Claude 2: process manager (replaces the planned 'process' placeholder)
import './scheduler.js'; // Claude 2: CPU scheduler (replaces the planned 'scheduler' placeholder)
// Claude 3/4: add `import './yourModule.js'` below; that file calls registerModule(...) with status 'implemented'.
import './system.js';
