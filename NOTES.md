# NOTES - project status

Last session: 2026-12-13. Written for the next session, which starts with no
memory of this one.

## Stages

| Stage | Status | Notes |
| --- | --- | --- |
| 1 - import and time view | done | Vendor CSV, WAV, Tefitzco CSV, generic fallback with column picker; zoom/pan/cursors; min/max pyramid. |
| 2 - automatic measurements | done | Per-channel measures with per-period mean/std, tooltips and plot markers; phase/delay between two channels. |
| 3 - frequency domain | done | FFT + 5 windows, dB/linear, log/linear axis, harmonics/THD/SNR/SINAD/ENOB, STFT, FIR + IIR filtering with zero phase. |
| 4 - export and report | done | PNG/SVG/PDF plots, Tefitzco CSV data/filtered/spectrum, measurements CSV/Markdown, five example signals. |

## Numerically verified (Vitest, every number computed)

- Sine A = 1: RMS = 0.70710678 (A/√2), detected frequency 1 kHz (relative error
  far below 0.1%).
- Square ±1, 50% duty: RMS = 1, duty = 50%; 25% duty reports 25% and pulse
  width = 250 µs.
- THD of an ideal square: 48.3% within 0.5 percentage points of
  √(π²/8 − 1) (coherent record, Hann).
- RC step: rise time 10-90% = RC·ln 9 = 2.1972·RC (within 1e-4 s).
- Sine + white noise, SNR 40 dB: measured within 1 dB.
- Two sines 90° apart: phase 90° ± 0.5°.
- FFT: bin-centred sine with a rectangular window gives a single peak with the
  exact amplitude; Hann and flat-top recover the amplitude after gain
  correction.
- Butterworth low-pass: -3.01 dB exactly at the chosen cutoff; passband ~0 dB;
  stopband < -70 dB (order 4, one decade above).
- FIR low-pass: 0 dB at DC, < -40 dB in the stopband, ~ -6 dB at the cutoff.
- Zero-phase filtering: phase error < 0.5° and the magnitude response is
  squared as expected.
- Parsers: one fixture per oscilloscope format (Rigol, Siglent, Tektronix,
  Keysight, Owon), generic CSV with `;` and decimal comma, WAV 8/16/24/32-bit
  PCM and 32-bit float stereo, Tefitzco CSV round trip.
- Min/max decimation preserves the global and local extremes.

## Never verified with a real file

The **Keysight and Owon** importers are covered by hand-written fixtures only;
no real capture from those vendors has been tried yet.

Siglent and Tektronix **were** checked against one real capture each, both from
MIT-licensed repositories. Excerpts are in `tests/fixtures/oscilloscopes/`:

- `siglent-sds1104x-e.csv`: `tek0003CH1.csv` (10000 samples, 1 MHz) from
  `hightechlog/fy2300-feeltech-waveform-tools` (© 2026 Luis Alberto Castellanos
  Rivera), with the serial number removed.
- `tektronix-mdo34.csv`: `samplefiles/out2_CH1.csv` from
  `dnsbob/oscilloscope-csv-processing` (© 2023 Robert E Harold).

Neither file contains the vendor's name, only the model.

Rigol **was** checked against real captures from the public
`scottprahl/RigolWFM` repository (DS2072A-1.csv, DS1042C-A.csv):
`DS2072A-1` (1400 samples, `X,CH1,CH2,Start,Increment`) parsed as 2 channels at
200 kHz with the time axis rebuilt from Start/Increment; `DS1042C-A`
(524288 samples, 10 MB) parsed in ~0.5 s at 20 MHz, with the uniform time base
recovered from timestamps printed with only three significant digits. Vendor
detection stays "generic" for these files because they contain no vendor name.

The WAV importer was also checked in the browser with a real stereo file
(`rafaelreis-hotmart/Audio-Sample-files/sample.wav`, 16 kHz, 234801 samples).

If a real capture fails, add it (or an anonymised excerpt) under
`tests/fixtures/oscilloscopes/` with a test.

## Not tested at all

- Real oscilloscope hardware, and real vendor exports for Keysight and Owon.
- Real phones and tablets: the layout was checked with a Playwright mobile
  viewport (390x844, touch), not on a device.
- Very large WAV files (> 100 MB).
- The file actually landing on disk from the download buttons. The generated
  payloads were captured and validated in the browser (PNG signature, SVG
  markup, `%PDF-1.4`, Tefitzco CSV, Markdown), but downloads did not appear in
  the user's Downloads folder during the automated check.

## Browser support

Checked with Playwright against the deployed build: Chrome (desktop),
Chrome mobile emulation 390x844, Firefox and WebKit (the Safari engine). All
four load the app, fill the measurement table, compute the spectrum and draw
the canvas with **no console errors** and no horizontal overflow.


## Performance

- Display uses the `MinMaxPyramid`, so drawing is O(plot pixels) at any zoom.
- Parsing streams the file line by line and parses numbers from character
  ranges (no per-cell string allocation).
- CSV parse, FFT, filtering, STFT and measurements run in a Web Worker; a
  synchronous fallback exists for environments without workers.
- Benchmarks (Node 24, this machine): 10M-sample pyramid build **53 ms**,
  full-range query **1 ms**, zoomed query **< 1 ms**; 2M-row / 58 MB CSV parsed
  in **3.0 s** (about 15 s for 10M rows, inside the worker); 1M-point spectrum
  **1.1 s**; 1M-point Butterworth-4 zero-phase filter **80 ms**.

## Known limitations

- `tool-template` and `tefitzco-calc/docs/CSV-FORMAT.md` were **not present**
  in the workspace of this session. The project was therefore built from
  scratch following the family conventions described in the brief
  (Vite/TS/Vitest, EN/RO, light/dark, MIT, strict CSP, no tracking). The CSV
  format implemented here is documented in `docs/CSV-FORMAT.md`; align it with
  the canonical Calc document when it is available.
- Zero-phase filtering halves the effective bandwidth (the -3 dB point of a
  single pass becomes -6 dB). The UI labels it as forward-backward.
- THD/SNR for records that are not an integer number of periods are limited by
  window scalloping. Use a flat-top window or a coherent record for best
  accuracy.
- Spectrogram export is PNG only (SVG/PDF are implemented for the time and
  spectrum plots).
- The PDF writer is a small custom vector writer (Helvetica, one page), not a
  full PDF library.
- Frequency, duty cycle and similar period-based measures need a periodic
  signal; a single step reports no frequency.
- Examples are synthetic and generated locally; no user data is in the repo.
- This folder is its own git repository nested inside the parent workspace
  (`lab-data-plotter`). That is intentional: keep SIGNAL's history separate so
  it can be published as `tudorel-gps/tefitzco-signal`.

## Possible next steps

- Verify the Keysight and Owon importers against real scope files and add fixtures.
- Spectrogram SVG/PDF export.
- Streaming CSV export through the File System Access API.
- A pass on a real phone/tablet and with real oscilloscope hardware.
