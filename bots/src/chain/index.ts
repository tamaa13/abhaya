/**
 * Engine factory.
 *   ENGINE=sim (or --dry-run)  in-memory SimEngine: logs what would be sent; real prices
 *   ENGINE=anchor (default)    the deployed Abhaya program on devnet/localnet
 */
import type { Engine } from './engine.ts';
import { simEngine } from './sim.ts';

export function engineKind(argv = process.argv): 'sim' | 'anchor' {
  if (argv.includes('--dry-run')) return 'sim';
  return process.env.ENGINE === 'sim' ? 'sim' : 'anchor';
}

export async function makeEngine(role: 'keeper' | 'mm' | 'vol' | 'replay'): Promise<Engine> {
  if (engineKind() === 'sim') return simEngine();
  throw new Error(
    `ENGINE=anchor for ${role}: the Anchor adapter lands when ab-program publishes the IDL. ` +
      'Until then run with --dry-run (ENGINE=sim) to exercise the loops against real prices.',
  );
}
