# Clawdy Jobs Dashboard

Mobile‑friendly PWA to monitor **OpenClaw cron jobs** on your local network.

## Features
- Live list of cron jobs (name, schedule, next run, target)
- Pull‑to‑refresh + skeleton loading
- PWA (Add to Home Screen)
- “Vraag Clawdy” per job: send a question and get the reply on Telegram

## Requirements
- Node.js (18+ recommended)
- OpenClaw CLI available (`openclaw cron list --json` must work)

## Quick start (dev/local)
```bash
git clone <this repo>
cd clawdy-jobs-dashboard
node dashboard/server.mjs
```
Then open:
- `http://127.0.0.1:8787/` (local)
- `http://<LAN-IP>:8787/` (same Wi‑Fi)

### Optional env vars
```bash
PORT=8787 HOST=0.0.0.0 OPENCLAW_BIN=/path/to/openclaw node dashboard/server.mjs
```

## Systemd (optional)
Copy `systemd/openclaw-cron-dashboard.service.template` to:
```
~/.config/systemd/user/openclaw-cron-dashboard.service
```
Edit `WorkingDirectory` + `ExecStart` for your paths, then:
```bash
systemctl --user daemon-reload
systemctl --user enable --now openclaw-cron-dashboard.service
```

## PWA
Open the dashboard in Safari/Chrome and use **Add to Home Screen**.

## Security notes (belangrijk)
This dashboard is intended for **local LAN** use.

If you expose it publicly on the internet **without auth**, attackers could:
- View your cron jobs
- Trigger `/api/ask` to make your bot send messages

**Recommendations:**
- Keep it LAN‑only (no port forwarding)
- If you must expose it, put it behind auth (Cloudflare Access / basic auth / VPN)

---
Made for OpenClaw operators who want a clean status view of cron automation.
