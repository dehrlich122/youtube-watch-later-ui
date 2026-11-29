# M<n> · <title>: spec

Copy to `docs/M<n>/M<n>.md` at the start of a milestone (sub-milestones: `M<n>.1.md`…). Status line, kept current:
**drafting | approved <date> | building | QA1 | QA2 | merged `<sha>`**.

## What it is

<Two or three sentences: what a user gains, and what is out of scope.>

## What is already there

<What the code and earlier specs already give this milestone, read before drafting, with file pointers. So nothing
is designed twice.>

## Decisions

Every open question, as options with a recommendation. The owner approves at gate 1; mark the heading
*(Owner, YYYY-MM-DD: as recommended | option b | …)*.

### 1. <the question>

- **a.** <option>: <what it costs, what it gives>
- **b.** <option>
- **Recommended: a**, because <one reason in plain words>.

### Decided without the owner

<Choices made while building, where the recommended default was safe. Each is listed for QA1.>

## Hand-test list *(draft, for QA1; it grows as the build goes)*

1. <what to do, and what should be seen>

## How it is built

<The contract (what is committed before any worker starts), the order of the packages, anything risky.>

## Work breakdown

| WP | Level | Owns | Builds on | Depends on | Status |
|---|---|---|---|---|---|
| `M<n>-1` <title> | `implementer` | <files> | <contract> | none | not sent |

Acceptance criteria and validation for each package are in its brief (`docs/WORKFLOW.md`, "Brief template").

## As built

<Written after each merge: what was built, departures from the spec and why, anything a later milestone should
know.>

## Ledger

| WP | Agent | Tokens | Outcome |
|---|---|---|---|
| `M<n>-1` <what it was> | <model and effort> | <from the completion notice> | <done / partial / blocked; merge commit> |
