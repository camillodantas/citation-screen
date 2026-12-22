# Contributing to Citation Screen

Thanks for helping make AI visibility measurable instead of anecdotal.

## Ground rules
- Evidence over claims: every check must show what was measured, where, and when. No ranking, citation or revenue promises.
- Label hypotheses as hypotheses and simulated data as simulated. Never blend them with real measurements.
- Small, focused pull requests. One change, one reason, tests included.
- AI-assisted contributions are welcome, but you own the result: read it, run it, and be able to explain every line.

## Run it locally
```bash
npm install
npm run build
npm run start
```
Checks: `npm run typecheck`, `npm run lint`, `npm run verify:openui`, `npm run build`.

## Before opening a pull request
1. Run the checks listed above; all must pass.
2. Add or update tests for behavior you changed.
3. Update the README/CHANGELOG when behavior or scope changes.
4. Describe the problem, the change and how you verified it.

## Reporting bugs
Open an issue with: URL or input used, expected result, actual result, and environment. Remove anything private before posting.
