// The outcome model (DESIGN.md §4): a contract that pays 1 USDC if the price is above (or below) K at time T is
// valued from the oracle price, never from a thin order book.

/** standard normal CDF (Abramowitz–Stegun 7.1.26 on erf, |error| < 1.5e-7) */
export function normCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp((-x * x) / 2);
  return 0.5 * (1 + Math.sign(x) * y);
}

export type OutcomeKind = "above" | "below";

/** value in [0, 1] of one contract "price above/below K at T", with tau = time left in years */
export function outcomeValue(kind: OutcomeKind, price: number, strike: number, sigma: number, tau: number): number {
  if (tau <= 0 || sigma <= 0) {
    const above = price > strike ? 1 : 0;
    return kind === "above" ? above : 1 - above;
  }
  const s = sigma * Math.sqrt(tau);
  const d = (Math.log(price / strike) - (s * s) / 2) / s;
  return kind === "above" ? normCdf(d) : normCdf(-d);
}
