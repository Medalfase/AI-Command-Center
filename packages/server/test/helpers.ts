import { Journal } from '../src/journal.ts';
import { Store } from '../src/store.ts';
import { seedIfEmpty } from '../src/seed.ts';
import { SimulationEngine, mulberry32 } from '../src/engine.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function tempDb(): string {
  return join(mkdtempSync(join(tmpdir(), 'acc-test-')), 'journal.db');
}

export function setup(path = ':memory:', seed = 42) {
  const journal = new Journal(path);
  const store = new Store(journal);
  seedIfEmpty(store);
  const engine = new SimulationEngine(store, { rng: mulberry32(seed), tickMs: 5 });
  return { journal, store, engine };
}

/** Step until predicate holds (or give up). */
export function runUntil(engine: SimulationEngine, pred: () => boolean, max = 2000): boolean {
  for (let i = 0; i < max; i++) { if (pred()) return true; engine.step(); }
  return pred();
}
