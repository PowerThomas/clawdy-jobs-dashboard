import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = new URL('./public/', import.meta.url);

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function contentType(path) {
  switch (extname(path)) {
    case '.html':
      return 'text/html; charset=utf-8';
    case '.js':
      return 'application/javascript; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    case '.json':
      return 'application/json; charset=utf-8';
    case '.svg':
      return 'image/svg+xml';
    case '.png':
      return 'image/png';
    case '.ico':
      return 'image/x-icon';
    default:
      return 'application/octet-stream';
  }
}

async function readPublic(relPath) {
  const fileUrl = new URL(relPath.replace(/^\//, ''), PUBLIC_DIR);
  return readFile(fileUrl);
}

const OPENCLAW_BIN =
  process.env.OPENCLAW_BIN ||
  process.env.OPENCLAW_PATH ||
  '/home/powerthomas/.npm-global/bin/openclaw';

async function getCronJobs() {
  // Uses the OpenClaw CLI which talks to the local gateway.
  // Keep it simple: best-effort; return errors clearly.
  const { stdout } = await execFileAsync(OPENCLAW_BIN, ['cron', 'list', '--json'], {
    timeout: 25_000,
  });
  const data = JSON.parse(stdout);
  // Normalize to array
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.jobs)) return data.jobs;
  return [];
}

function displayName(job) {
  // Prefer explicit name; otherwise derive something human.
  if (job?.name && String(job.name).trim()) return String(job.name).trim();
  if (job?.id) return `Job ${job.id}`;
  return 'Unnamed job';
}

function scheduleLabel(schedule) {
  if (!schedule) return '—';

  if (schedule.kind === 'every') {
    const ms = Number(schedule.everyMs || 0);
    if (ms <= 0) return 'Elke (onbekend interval)';
    if (ms % 3_600_000 === 0) {
      const h = ms / 3_600_000;
      return `Elke ${h} uur`;
    }
    if (ms % 60_000 === 0) {
      const m = ms / 60_000;
      return `Elke ${m} min`;
    }
    const s = Math.round(ms / 1000);
    return `Elke ${s} sec`;
  }

  if (schedule.kind === 'cron') {
    const nl = cronToDutch(schedule.expr, schedule.tz);
    return nl || `Schema: ${schedule.expr}${schedule.tz ? ` (${schedule.tz})` : ''}`;
  }

  if (schedule.kind === 'at') return `Eenmalig om ${schedule.at}`;

  return schedule.kind || '—';
}

function sessionTargetLabel(target) {
  if (!target) return '—';
  if (target === 'isolated') return 'Achtergrond (geïsoleerd)';
  if (target === 'main') return 'Hoofdsessie (chat)';
  return String(target);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function cronToDutch(expr, tz) {
  if (!expr || typeof expr !== 'string') return null;
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;

  const [min, hour, dom, mon, dow] = parts;

  // Most common case: "m h * * *" => daily at HH:MM
  if (/^\d{1,2}$/.test(min) && /^\d{1,2}$/.test(hour) && dom === '*' && mon === '*' && dow === '*') {
    const m = Number(min);
    const h = Number(hour);
    if (m >= 0 && m <= 59 && h >= 0 && h <= 23) {
      const t = `${pad2(h)}:${pad2(m)}`;
      return `Elke dag om ${t}${tz ? ` (${tz})` : ''}`;
    }
  }

  // Weekdays: "m h * * 1-5"
  if (
    /^\d{1,2}$/.test(min) &&
    /^\d{1,2}$/.test(hour) &&
    dom === '*' &&
    mon === '*' &&
    (dow === '1-5' || dow === 'MON-FRI')
  ) {
    const t = `${pad2(Number(hour))}:${pad2(Number(min))}`;
    return `Ma–vr om ${t}${tz ? ` (${tz})` : ''}`;
  }

  // Single day-of-week: "m h * * 2" (Tue)
  if (/^\d{1,2}$/.test(min) && /^\d{1,2}$/.test(hour) && dom === '*' && mon === '*' && /^\d$/.test(dow)) {
    const t = `${pad2(Number(hour))}:${pad2(Number(min))}`;
    const map = { '0': 'zondag', '7': 'zondag', '1': 'maandag', '2': 'dinsdag', '3': 'woensdag', '4': 'donderdag', '5': 'vrijdag', '6': 'zaterdag' };
    const day = map[dow] || `dag-${dow}`;
    return `Elke ${day} om ${t}${tz ? ` (${tz})` : ''}`;
  }

  // Single day-of-week (text): MON/TUE/.. 
  if (/^\d{1,2}$/.test(min) && /^\d{1,2}$/.test(hour) && dom === '*' && mon === '*' && /^[A-Z]{3}$/.test(dow)) {
    const t = `${pad2(Number(hour))}:${pad2(Number(min))}`;
    const map = { SUN: 'zondag', MON: 'maandag', TUE: 'dinsdag', WED: 'woensdag', THU: 'donderdag', FRI: 'vrijdag', SAT: 'zaterdag' };
    const day = map[dow] || dow;
    return `Elke ${day} om ${t}${tz ? ` (${tz})` : ''}`;
  }

  // Every N minutes: "*/N * * * *"
  if (min.startsWith('*/') && hour === '*' && dom === '*' && mon === '*' && dow === '*') {
    const n = Number(min.slice(2));
    if (Number.isFinite(n) && n > 0) return `Elke ${n} min`;
  }

  // Fallback
  return null;
}

http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

      if (url.pathname === '/api/jobs') {
        try {
          const jobs = await getCronJobs();
          const out = jobs
            .map((job) => ({
              id: job.id,
              agentId: job.agentId,
              name: displayName(job),
              enabled: Boolean(job.enabled),
              schedule: job.schedule,
              scheduleLabel: scheduleLabel(job.schedule),
              sessionTarget: job.sessionTarget,
              sessionTargetLabel: sessionTargetLabel(job.sessionTarget),
              nextRunAtMs: job?.state?.nextRunAtMs ?? null,
              updatedAtMs: job.updatedAtMs ?? null,
              createdAtMs: job.createdAtMs ?? null,
            }))
            .sort((a, b) => (a.name || '').localeCompare(b.name || ''));

          return send(res, 200, JSON.stringify({ ok: true, jobs: out }, null, 2), {
            'Content-Type': 'application/json; charset=utf-8',
          });
        } catch (err) {
          return send(
            res,
            500,
            JSON.stringify({ ok: false, error: String(err?.message || err) }),
            { 'Content-Type': 'application/json; charset=utf-8' },
          );
        }
      }

      if (url.pathname === '/api/ask' && req.method === 'POST') {
        try {
          let raw = '';
          for await (const chunk of req) raw += chunk;
          const body = raw ? JSON.parse(raw) : {};

          const jobId = String(body.jobId || '').trim();
          const question = String(body.question || '').trim();
          if (!jobId)
            return send(res, 400, JSON.stringify({ ok: false, error: 'Missing jobId' }), {
              'Content-Type': 'application/json; charset=utf-8',
            });
          if (!question)
            return send(res, 400, JSON.stringify({ ok: false, error: 'Missing question' }), {
              'Content-Type': 'application/json; charset=utf-8',
            });
          if (question.length > 2000)
            return send(res, 400, JSON.stringify({ ok: false, error: 'Question too long' }), {
              'Content-Type': 'application/json; charset=utf-8',
            });

          const jobs = await getCronJobs();
          const job = jobs.find((j) => j.id === jobId);

          const title = job ? displayName(job) : `Job ${jobId}`;
          const sched = job ? scheduleLabel(job.schedule) : '—';
          const target = job ? sessionTargetLabel(job.sessionTarget) : '—';

          const text = [
            `Dashboard → Vraag Clawdy`,
            `Job: ${title}`,
            `Schedule: ${sched}`,
            `Target: ${target}`,
            `Vraag: ${question}`,
          ].join('\n');

          // Create a one-shot ISOLATED agent job that answers and sends the reply via Telegram.
          // This avoids the "I asked but nothing happened" situation.
          const askName = `Dashboard ask: ${title}`.slice(0, 120);
          const prompt = [
            `You are Clawdy. Thomas asked via the Clawdy Jobs dashboard.`,
            ``,
            `Job: ${title}`,
            `Schedule: ${sched}`,
            `Target: ${target}`,
            `Question: ${question}`,
            ``,
            `Reply ONLY via Telegram using the message tool:`,
            `- action=send`,
            `- channel=telegram`,
            `- target=6618486`,
            `Write a concise helpful answer.`,
            `After sending, output exactly: NO_REPLY`,
          ].join('\n');

          await execFileAsync(
            OPENCLAW_BIN,
            [
              'cron',
              'add',
              '--name',
              askName,
              '--session',
              'isolated',
              '--at',
              '1s',
              '--message',
              prompt,
              '--delete-after-run',
              '--no-deliver',
            ],
            { timeout: 20_000 },
          );

          return send(res, 200, JSON.stringify({ ok: true }), {
            'Content-Type': 'application/json; charset=utf-8',
          });
        } catch (err) {
          return send(
            res,
            500,
            JSON.stringify({ ok: false, error: String(err?.message || err) }),
            { 'Content-Type': 'application/json; charset=utf-8' },
          );
        }
      }

      // Static files
      let path = url.pathname;
      if (path === '/') path = '/index.html';

      // basic hardening: prevent path traversal
      if (path.includes('..')) return send(res, 400, 'Bad request');

      const buf = await readPublic(path);
      return send(res, 200, buf, {
        'Content-Type': contentType(path),
        // App shell can be cached by SW; let browser cache lightly
        'Cache-Control': path === '/index.html' ? 'no-cache' : 'public, max-age=300',
      });
    } catch (err) {
      return send(res, 404, 'Not found');
    }
  })
  .listen(PORT, HOST, () => {
    // eslint-disable-next-line no-console
    console.log(`[cron-dashboard] listening on http://${HOST}:${PORT}`);
  });
