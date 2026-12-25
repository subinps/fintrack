# Tax table governance

The tax estimator (`backend/src/services/tax.ts`) computes planning estimates
from versioned tables: income-tax slabs per regime, the §87A rebate and its
marginal relief, capital-gains rates and exemptions (§111A / §112A), and the
standard deduction. Indian tax law changes most years, so the tables are
governed like data with an expiry date, not like constants.

## What "last reviewed" means

Every financial year's table set carries a `lastReviewed` date, exposed in the
tax summary response and shown in the tax view. It is the date a maintainer
last checked the tables against the enacted Finance Act for that year - not
the date the code last changed. If the date is older than the most recent
Finance Act, treat the estimate as stale.

## Annual review process

1. **After each Union Budget (and again after the Finance Act is enacted):**
   compare the new year's slabs, rebate thresholds, capital-gains rates and
   standard deduction against the tables in `backend/src/services/tax.ts`.
   Budget-day proposals are not law; only enacted changes go in.
2. **Add a new FY entry; never edit a past FY in place.** A user reviewing
   FY2024-25 must keep getting FY2024-25 law. Corrections to a past year are
   made only for outright bugs, and are called out in the changelog.
3. **Update `lastReviewed`** for the reviewed year to the review date, in the
   same change as the table update.
4. **Add or update regression cases** for the changed boundaries: rebate
   cliff and marginal relief, capital-gains exemption threshold, and at
   least one old-vs-new regime comparison where the regimes differ.
5. **Check the estimator's disclaimers still match reality** - the summary is
   a planning estimate, not filing advice, and says so.

## Sources

Review against primary sources: the Finance Act text and CBDT notifications
for rates and thresholds, and the Income-tax Department's published slab
tables for presentation. Review sites and news summaries are leads, not
sources - if a number cannot be traced to the Act or a CBDT release, it does
not go into the tables.

## When the review is overdue

If a new financial year starts before its tables are reviewed, the estimator
keeps the previous year's tables and the `lastReviewed` date makes that
visible in the UI. Shipping last year's law silently is the failure mode this
process exists to prevent.
