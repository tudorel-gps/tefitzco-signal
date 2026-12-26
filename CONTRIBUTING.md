# Contributing

Thanks for helping. Short version:

1. Fork / branch, then `npm install`.
2. Keep the analysis code in `src/lib/` free of the DOM and cover changes with a
   Vitest test in `tests/`.
3. Run `npm test`, `npm run lint` and `npm run build` before opening a PR.
4. No external resources at runtime (fonts, CDNs, analytics) - the app must stay
   fully offline and same-origin. The one exception is the cookieless
   tefitzco-track script from track.tefitzco.com (see `public/privacy.html`). Keep the CSP in `public/_headers` strict.
5. UI strings go to both dictionaries in `src/ui/i18n.ts` (English and
   Romanian).
6. One logical change per commit, with a clear message.

For the architecture and the gotchas, read [AGENTS.md](AGENTS.md) and
[NOTES.md](NOTES.md).
