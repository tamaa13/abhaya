// The outcome model (fair value of a contract that pays 1 USDC if the price is above / below K at T) and the credit
// rule. Re-exported from @abhaya/shared, like the margin engine (see ./margin.ts): nothing is implemented here.

export { SECONDS_PER_YEAR, bestNoBid, intrinsicValue, noFairValue, normCdf, outcomeCredit, yesDelta, yesFairValue } from "@abhaya/shared";
export type { BookTop, CreditInput, FairValueInput, OutcomeSide } from "@abhaya/shared";
