import '../src/app.js';
import * as store from '../src/store.js'; import * as anki from '../src/anki.js'; import * as sched from '../src/scheduler.js'; import * as sync from '../src/sync.js'; import * as tpl from '../src/template.js'; import { parseList } from '../src/editor.js'; import * as tutor from '../src/tutor.js'; import { html } from '../src/cardview.js';
window.K = { store, anki, sched, sync, tpl, parseList, html, tutor };
