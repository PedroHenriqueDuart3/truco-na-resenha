/**
 * Token bucket simples por conexão e por categoria de evento.
 * Ex.: ações de jogo toleram rajadas curtas; sinais/falas são bem mais restritos (anti-spam).
 */
export interface BucketSpec {
  capacity: number;
  refillPerSec: number;
}

export const RATE_LIMITS = {
  session: { capacity: 6, refillPerSec: 1 },
  queue: { capacity: 6, refillPerSec: 1 },
  action: { capacity: 12, refillPerSec: 6 },
  comms: { capacity: 3, refillPerSec: 0.6 },
  state: { capacity: 5, refillPerSec: 1 },
} satisfies Record<string, BucketSpec>;

export type RateCategory = keyof typeof RATE_LIMITS;

export class RateLimiter {
  private buckets = new Map<RateCategory, { tokens: number; at: number }>();
  violations = 0;

  constructor(
    private readonly multiplier = 1,
    private readonly now: () => number = Date.now,
  ) {}

  take(category: RateCategory): boolean {
    const base = RATE_LIMITS[category];
    const spec = { capacity: base.capacity * this.multiplier, refillPerSec: base.refillPerSec * this.multiplier };
    const t = this.now();
    const b = this.buckets.get(category) ?? { tokens: spec.capacity, at: t };
    b.tokens = Math.min(spec.capacity, b.tokens + ((t - b.at) / 1000) * spec.refillPerSec);
    b.at = t;
    this.buckets.set(category, b);
    if (b.tokens < 1) {
      this.violations++;
      return false;
    }
    b.tokens -= 1;
    return true;
  }
}
