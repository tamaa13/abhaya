/**
 * Watchdog service (PM, 2 Dec 2026), supervised like the others (scripts/svc.sh). Every 30 s it
 * reads bots/logs/<svc>.state.json for keeper, mm, vol and health and checks the rules in
 * check.ts. Each incident is announced once: `HH:MM ALERT <svc> <what> <since>` appended to the
 * PM inbox (PM_INBOX, relayed to Tama's WhatsApp) and a macOS notification (osascript, if
 * present); `RECOVERED` when it clears. Open incidents survive a watchdog restart
 * (bots/logs/watchdog.incidents.json), so a restart neither repeats nor loses them.
 */
import { execFile } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { logger } from '../lib/log.ts';
import { svcStarted, svcState } from '../lib/svcState.ts';
import { evaluate, transitions } from './check.ts';
import type { Condition, SvcStatus } from './check.ts';

const log = logger('watchdog');
svcStarted();
const dir = process.env.SVC_STATE_DIR ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'logs');
const PM_INBOX = process.env.PM_INBOX ?? join(homedir(), 'projects', 'abhaya', '.pm-inbox');
const SERVICES = (process.env.WATCH_SERVICES ?? 'keeper,mm,vol,health').split(',');
const EVERY_MS = Number(process.env.WATCHDOG_EVERY_MS ?? 30_000);
const incidentsFile = join(dir, 'watchdog.incidents.json');

const open = new Map<string, Condition>(existsSync(incidentsFile) ? (JSON.parse(readFileSync(incidentsFile, 'utf8')) as Array<[string, Condition]>) : []);
const downSince: Record<string, number> = {};
let expiredSince: number | undefined;

function alive(pid: unknown): boolean {
  if (typeof pid !== 'number') return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const hhmm = (t: number) => new Date(t * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 16) + 'Z';

function announce(kind: 'ALERT' | 'RECOVERED', c: Condition, now: number): void {
  const line = kind === 'ALERT' ? `${hhmm(now)} ALERT ${c.svc} ${c.what} ${iso(c.since)}${c.detail ? ` (${c.detail})` : ''}` : `${hhmm(now)} RECOVERED ${c.svc} ${c.what} (was since ${iso(c.since)})`;
  (kind === 'ALERT' ? log.error : log.info)(kind === 'ALERT' ? 'alert' : 'recovered', { svc: c.svc, what: c.what, since: c.since, detail: c.detail });
  if (existsSync(dirname(PM_INBOX))) appendFileSync(PM_INBOX, `${line}\n`);
  if (process.env.WATCHDOG_NOTIFY !== '0' && existsSync('/usr/bin/osascript')) {
    const msg = line.replace(/["\\]/g, '');
    execFile('/usr/bin/osascript', ['-e', `display notification "${msg}" with title "Abhaya bots"`], () => {});
  }
}

function tick(): void {
  const now = Math.floor(Date.now() / 1000);
  const st: Record<string, SvcStatus> = {};
  for (const svc of SERVICES) {
    const f = join(dir, `${svc}.state.json`);
    let state: Record<string, number | string | undefined> = {};
    try {
      state = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {};
    } catch {
      /* being rewritten */
    }
    const up = alive(state.pid);
    if (up) delete downSince[svc];
    else downSince[svc] ??= now;
    st[svc] = { alive: up, state };
  }
  const eb = Number(st.mm?.state.expiredBooks ?? 0);
  if (eb > 0) expiredSince ??= now;
  else expiredSince = undefined;
  const cur = evaluate(st, now, { downSince, lowSol: Number(process.env.KEEPER_LOW_SOL ?? 0.3), ...(expiredSince !== undefined ? { expiredSince } : {}) });
  const { alerts, recovered } = transitions(open, cur);
  for (const c of alerts) announce('ALERT', c, now);
  for (const c of recovered) announce('RECOVERED', c, now);
  if (alerts.length || recovered.length) writeFileSync(incidentsFile, JSON.stringify([...open.entries()]));
  svcState({ lastCheckAt: now, openIncidents: open.size });
}

let stop = false;
process.on('SIGINT', () => (stop = true));
process.on('SIGTERM', () => (stop = true));
log.info('watchdog up', { services: SERVICES, everySec: EVERY_MS / 1000, inbox: existsSync(dirname(PM_INBOX)) ? 'yes' : 'missing (log only)', openIncidents: open.size });
while (!stop) {
  try {
    tick();
  } catch (e) {
    log.error('watchdog tick failed', { err: e instanceof Error ? e.message : String(e) });
  }
  await new Promise((r) => setTimeout(r, EVERY_MS));
}
log.info('watchdog stopped');
