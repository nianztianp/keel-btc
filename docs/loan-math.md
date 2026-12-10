# Loan math

All amounts are in the loan's currency; collateral is in BTC. `L` is the loan balance (including accrued interest), `C` the collateral, `P` the BTC price.

```
LTV        = L / (C · P)
P_call     = L / (C · LTV_call)
P_liq      = L / (C · LTV_liq)
fall to X  = 1 − P_X / P
repay      = L − LTV_target · C · P          (only when LTV > target)
add BTC    = L / (LTV_target · P) − C
```

- **Status** is `liquidation` at or above the liquidation LTV, `call` at or above the margin-call LTV (if disclosed), `above` over target, otherwise `ok`. Comparisons use a relative tolerance of 1e-9 so float noise never shows as a breach.
- **Top-ups are rounded up** for display (to whole satoshis and whole currency units), so a suggestion is never short.
- **Interest** is projected as simple interest: `L(d) = L · (1 + APR · d / 365)`. The table of trigger prices over time assumes unpaid interest is added to the balance; if you pay interest as you go, the balance and the trigger prices stay where they are. Lenders differ; compounding monthly at 12% APR adds about 0.7% a year on top.
- **Trigger prices are rounded up** for display (margin call, liquidation and the projection table), because the price falls toward them: a trigger shown slightly high is reached slightly sooner than the true value, never later.
- **What it ignores.** Origination fees, other fees and compounding are not modelled; interest is a simple-interest projection only. Lenders may also use their own price index (for example a CME CF reference rate or a multi-exchange average) rather than the spot price you type, so their trigger can be reached at a different moment than the number shown here. Treat the results as arithmetic on your inputs, not as the lender's calculation.
- **Cure deadline** is shown in the user's local time zone.

Property tests (`packages/loan/test/loan.test.ts`) check that applying either suggested top-up restores the target LTV to 1e-9 across 2,000 random loans.

## Presets

Presets live in `packages/loan/presets/*.json`. Each has `sources`, a `reviewed` date, translated `notes`, and an `estimates` list for any input that is not from a primary source. Presets are examples. Users should copy the numbers from their own loan agreement.
