// The margin engine is NOT implemented in web/. Everything here is re-exported from @abhaya/shared (bots/shared/src):
// the float mirror of the program's fixed-point `asset_risk`, kept in step with it by cross-check vectors generated
// from the Rust code (bots/shared/vectors). The program is the source of truth; this mirror is what the ticket
// previews with before you sign, and what the bots' keeper pre-filters liquidations with. One engine, every number.

export { DEFAULT_MARGIN_PARAMS, equity, legsCredit, liquidationPrice, margin, scenarioMoves, scenarioPrices } from "@abhaya/shared";
export type { MarginParams, MarginResult, OutcomeHolding, Portfolio } from "@abhaya/shared";
