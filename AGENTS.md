# AGENTS.md

Notes for future agent sessions working on this repository, written so the
project can be picked up without any memory of the previous session.

## What this is

Tefitzco SIGNAL: a Vite + TypeScript + Vitest browser app for analysing
measured waveforms (oscilloscope CSV, WAV). No framework, no runtime
dependencies. UI text is EN/RO.

## Commands

```bash
npm install
npm run dev        # Vite dev server
npm test           # Vitest (tests/ only)
npm run lint       # ESLint
npm run typecheck  # tsc --noEmit
npm run build      # typecheck + vite build -> dist/
```

Run `npm test`, `npm run lint` and `npm run build` before any commit that
touches code. The CI workflow in `.github/workflows/ci.yml` runs exactly these.

## Where things are

```
src/lib/            pure analysis code (no DOM), each module unit-tested
  csv.ts            delimited text engine: delimiter/decimal/units/header scan
  parsers/          oscilloscope + generic + Tefitzco CSV import
  wav.ts            RIFF/WAVE decoder
  types.ts          Waveform / TimeBase / ChannelData model
  decimate.ts       multi-resolution min/max pyramid for the plot
  measurements.ts   oscilloscope measurements (Schmitt crossings, fitSinusoid)
  fft.ts            radix-2 FFT
  windows.ts        spectral windows, coherent gain, ENBW
  spectrum.ts       amplitude spectrum, harmonics, THD/SNR/SINAD/ENOB
  spectrogram.ts    STFT
  filters.ts        FIR windowed-sinc, Butterworth biquads, zero-phase
  export/           shared Tefitzco CSV, PlotSpec, SVG and vector PDF writers
src/workers/        Web Worker protocol + analysis worker
src/ui/             app.ts (state + DOM), charts, i18n, plot canvas exporter
tests/              Vitest tests and fixtures/oscilloscopes/*.csv
docs/CSV-FORMAT.md  the shared CSV format as implemented here
public/_headers     strict CSP (Netlify/Cloudflare Pages style)
```

## Conventions

- No external resources at runtime: no CDN fonts, scripts, images or analytics.
  The one exception is Tefitzco's own cookieless tefitzco-track script
  (`https://track.tefitzco.com/t.js`); keep `public/privacy.html` accurate.
  Everything else is bundled. Keep `public/_headers` in sync if anything changes.
- All heavy work (CSV parse, FFT, filtering, STFT, measurements) goes through
  the worker protocol in `src/workers/protocol.ts`; every call has a main-thread
  fallback in `src/ui/app.ts` so tests and unsupported browsers still work.
- The shared CSV format is documented in `docs/CSV-FORMAT.md`.
- Charts are drawn from a `PlotSpec` (`src/lib/export/plot.ts`): the canvas
  renderer for PNG, the SVG and the PDF writers all consume the same spec, so a
  change to the spec must be reflected in all three renderers.
- Import from `../lib/...` with relative paths; there are no path aliases.
- Comments and documentation in English; UI strings in `src/ui/i18n.ts` (EN/RO,
  keep both dictionaries complete).

## Gotchas

- `TimeBase` is either uniform (`t0`, `dt`, `n`) or explicit timestamps. Large
  oscilloscope files are uniform, so never materialise the time array unless you
  have to (`timeArray`).
- `MinMaxPyramid` drops nothing: the last bucket is clamped to the array end.
- Zero-phase filtering (`filtfilt*`) squares the magnitude response: a
  Butterworth cutoff of -3 dB becomes -6 dB after forward-backward filtering.
  This is expected; the -3 dB test checks the single-pass response.
- Spectrum amplitude is normalised by the window coherent gain; metrics use the
  equivalent noise bandwidth. Zero padding changes the bin grid but not the
  amplitude normalisation.
- The dev server needs no special headers; the CSP in `public/_headers` is only
  served by the static host.
- `node_modules/` and `dist/` are ignored; never commit them.
