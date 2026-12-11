// The only way the Command Center starts Google's Antigravity CLI (ADR 0005).
//
// Safety rules:
// - The official, unmodified `agy` program keeps its own sign-in. This file never reads, copies or
//   stores its tokens and never asks for them.
// - Fixed arguments only. The prompt is one argument; nothing goes through a shell.
// - Paid-key variables are removed from the environment, so it can only use the Founder's plan sign-in.
// - It runs in an empty throwaway folder, with a time limit and an output cap, and can be stopped.
// - Injectable (LiveCli), so tests use a fake and never reach Google.
import { spawn } from 'node:child_process';
import type { UsageReading } from '@acc/shared';
import { LIVE_LIMITS } from '@acc/shared';

export interface RunResult { exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; stopped: boolean; overflow: boolean; missing: boolean }

export interface RunHandle { done: Promise<RunResult>; stop: () => void; onOutput?: (fn: () => void) => void }

/** What a live adapter must offer. Tests pass a fake. */
export interface LiveCli {
  readonly name: string;
  /** Reads provider-reported quota. Never sends a prompt. */
  usage(): Promise<UsageReading>;
  run(prompt: string, opts: { cwd: string; timeoutMs: number; maxBytes: number }): RunHandle;
}

/** Variables that could switch the CLI (or anything it calls) onto paid API billing. */
export const SCRUBBED_ENV = ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENAI_API_KEY', 'GOOGLE_APPLICATION_CREDENTIALS', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GH_TOKEN', 'GITHUB_TOKEN'] as const;

export function scrubbedEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base, NO_COLOR: '1', CI: '1' };
  for (const k of SCRUBBED_ENV) delete env[k];
  return env;
}

/**
 * Arguments for one headless run. `-p` (print mode) and `--output-format text` are from Google's
 * headless docs. Which flag turns file-editing and shell tools off is TO VERIFY at install (step 5),
 * so the throwaway folder is the guard until then.
 */
export const runArgs = (prompt: string) => Object.freeze(['-p', prompt, '--output-format', 'text']);
export const USAGE_ARGS = Object.freeze(['usage', '--json']);

type Spawner = typeof spawn;

interface UsageBucket { name?: string; remaining_fraction?: number; reset_time?: string }
interface UsageGroup { name?: string; buckets?: UsageBucket[] }

/**
 * Turns `agy usage --json` into a reading. Shape seen with agy 1.5.29 (2026-12-11):
 * command.data.groups[] → { name: "Gemini Models", buckets[] → { name, remaining_fraction 0..1, reset_time } }.
 * Only the Gemini group counts. Any other shape falls back to a defensive read.
 */
export function parseUsage(raw: string): UsageReading {
  let j: unknown;
  try { j = JSON.parse(raw); } catch { return { status: 'unknown', summary: 'Usage could not be read' }; }
  const groups = (j as { command?: { data?: { groups?: UsageGroup[] } } })?.command?.data?.groups;
  const gemini = Array.isArray(groups) ? groups.find((g) => /gemini/i.test(g?.name ?? '')) : undefined;
  const buckets = (gemini?.buckets ?? []).filter((b) => typeof b?.remaining_fraction === 'number' && Number.isFinite(b.remaining_fraction));
  if (buckets.length) {
    const low = buckets.reduce((a, b) => (b.remaining_fraction! < a.remaining_fraction! ? b : a));
    const pct = Math.round(low.remaining_fraction! * 100);
    const reset = low.reset_time && !Number.isNaN(Date.parse(low.reset_time)) ? `, ${low.name ?? 'limit'} resets ${new Date(low.reset_time).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : '';
    return low.remaining_fraction! <= 0
      ? { status: 'exhausted', summary: `Gemini quota used up${reset} (provider-reported)` }
      : { status: 'reported', summary: `Gemini ${pct}% left${reset} (provider-reported)` };
  }
  const nums: { key: string; value: number }[] = [];
  const walk = (v: unknown, key: string) => {
    if (typeof v === 'number' && Number.isFinite(v)) nums.push({ key: key.toLowerCase(), value: v });
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${key}.${i}`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, key ? `${key}.${k}` : k);
  };
  walk(j, '');
  const remaining = nums.filter((n) => /remaining|left/.test(n.key) && !/credit/.test(n.key));
  const credits = nums.filter((n) => /credit/.test(n.key) && /used|spent|consumed/.test(n.key));
  const creditsUsed = credits.length ? credits.reduce((s, n) => s + n.value, 0) : undefined;
  if (!remaining.length) return { status: 'unknown', summary: 'Usage read, but no remaining-quota field was found', creditsUsed };
  const low = Math.min(...remaining.map((n) => n.value));
  return { status: low <= 0 ? 'exhausted' : 'reported', summary: low <= 0 ? 'Quota used up (provider-reported)' : `Lowest remaining: ${low} (provider-reported)`, creditsUsed };
}

export class AntigravityCli implements LiveCli {
  readonly name = 'Antigravity CLI (agy)';
  private readonly bin: string;
  private readonly spawner: Spawner;
  constructor(bin = 'agy', spawner: Spawner = spawn) { this.bin = bin; this.spawner = spawner; }

  usage(): Promise<UsageReading> {
    return new Promise((resolve) => {
      const child = this.spawner(this.bin, USAGE_ARGS as string[], { env: scrubbedEnv(), stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000 });
      let out = '';
      child.stdout?.on('data', (c) => { if (out.length < 64_000) out += c; });
      child.on('error', () => resolve({ status: 'unknown', summary: 'The Antigravity CLI is not installed or could not start' }));
      child.on('close', (code) => resolve(code === 0 ? parseUsage(out) : { status: 'unknown', summary: `agy usage exited ${code}` }));
    });
  }

  run(prompt: string, opts: { cwd: string; timeoutMs: number; maxBytes: number }): RunHandle {
    const child = this.spawner(this.bin, runArgs(prompt) as string[], { cwd: opts.cwd, env: scrubbedEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', timedOut = false, stopped = false, overflow = false, missing = false;
    const listeners: (() => void)[] = [];
    let killTimer: NodeJS.Timeout | undefined;
    const stop = () => {
      if (child.exitCode !== null || child.signalCode) return;
      child.kill('SIGTERM');
      killTimer ??= setTimeout(() => child.kill('SIGKILL'), LIVE_LIMITS.killGraceMs);
    };
    const timer = setTimeout(() => { timedOut = true; stop(); }, opts.timeoutMs);
    const take = (which: 'out' | 'err') => (c: Buffer) => {
      for (const l of listeners) l();
      if (stdout.length + stderr.length + c.length > opts.maxBytes) { overflow = true; stop(); return; }
      if (which === 'out') stdout += c; else stderr += c;
    };
    child.stdout?.on('data', take('out'));
    child.stderr?.on('data', take('err'));
    const done = new Promise<RunResult>((resolve) => {
      child.on('error', (err) => { if ((err as NodeJS.ErrnoException).code === 'ENOENT') missing = true; });
      child.on('close', (code) => {
        clearTimeout(timer); if (killTimer) clearTimeout(killTimer);
        resolve({ exitCode: code, stdout, stderr, timedOut, stopped, overflow, missing });
      });
    });
    return { done, stop: () => { stopped = true; stop(); }, onOutput: (fn) => listeners.push(fn) };
  }
}
