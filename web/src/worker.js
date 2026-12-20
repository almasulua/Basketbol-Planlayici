import { handleApi, pruneAudit } from './api.js';
import { runReminders } from './notify.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
  // Cron Trigger (her saat): maç öncesi hatırlatmalar
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runReminders(env).catch((e) => console.error('hatırlatma', e)));
    // günde bir (İstanbul 04:00 ≈ 01:00 UTC): denetim kaydını buda
    if (new Date(event.scheduledTime || Date.now()).getUTCHours() === 1) ctx.waitUntil(pruneAudit(env).catch((e) => console.error('denetim budama', e)));
  },
};
