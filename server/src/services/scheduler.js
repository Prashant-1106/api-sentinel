// One in-process polling loop. No scheduler is started by app.js or tests.
const Endpoint = require('../models/Endpoint');
const { performCheck, MAX_CONCURRENT_CHECKS } = require('./checkCoordinator');
const POLL_MS = 15000;
let running = false;
let timer = null;
let enabled = false;

async function tick() {
  if (running) return;
  running = true;
  try {
    const now = new Date();
    const due = await Endpoint.find({ isActive: true, $or: [{ nextCheckAt: null }, { nextCheckAt: { $lte: now } }] })
      .sort({ nextCheckAt: 1, _id: 1 }).limit(MAX_CONCURRENT_CHECKS).select('_id');
    await Promise.all(due.map(async ({ _id }) => {
      try { await performCheck(_id, { source: 'scheduled' }); }
      catch (err) {
        if (![404, 409, 429].includes(err.status)) console.error('Scheduled check failed; will retry on a later tick');
      }
    }));
  } catch { console.error('Scheduler query failed; will retry on a later tick'); }
  finally { running = false; }
}

function startScheduler() {
  if (enabled || process.env.MONITOR_SCHEDULER === 'false' || process.env.NODE_ENV === 'test') return;
  enabled = true;
  timer = setInterval(() => { void tick(); }, POLL_MS);
  timer.unref?.();
  console.log('Monitoring scheduler started (15-second polling)');
  void tick();
}
function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
  enabled = false;
}
module.exports = { startScheduler, stopScheduler, tick };
