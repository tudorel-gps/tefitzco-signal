# Tefitzco SIGNAL

**You analyse measured waveforms: load an oscilloscope capture or an audio file and get measurements, a spectrum and report-ready plots.**

Free, open source and private: it runs entirely in your browser. No cookies, your files never leave your machine, and visits are counted without profiling (see [privacy](public/privacy.html)).

Live version: **<https://tefitzco-signal.pages.dev>**

Part of the [Tefitzco tools](https://tefitzco.com).

## What it does not do

SIGNAL is one tool in the Tefitzco family, and it deliberately stays in its lane:

- **No simulations** - that is [Plot](https://plot.tefitzco.com).
- **No regressions on measurement tables** - that is [Lab](https://lab.tefitzco.com).
- **No formula calculations with units** - that is [Calc](https://calc.tefitzco.com).
- **No analogue filter design** - that is [Filters](https://filters.tefitzco.com).

## Features

### Import and view

- Oscilloscope CSV from **Rigol, Siglent, Tektronix, Keysight and Owon**, plus generic CSVs (time + one or more channels) and the shared **Tefitzco CSV** format.
- Automatic detection of the delimiter, decimal separator, header row, units row and SI units. If a file is not recognised, a preview lets you pick the time column and the channels.
- **WAV** audio: PCM 8/16/24/32 bit and IEEE float, mono and stereo.
- Time plot with zoom, pan, several channels, vertical and horizontal cursors (Δt, ΔV, 1/Δt), SI-prefixed axes.
- Large files: min/max decimation at display resolution; the analysis always runs on all samples.

### Automatic measurements

Frequency, period, peak-to-peak, max, min, mean, RMS, RMS AC, amplitude, rise and fall time (10-90%, configurable), duty cycle, pulse width, overshoot, and phase/delay between two channels. Every measure keeps per-period values and reports mean and standard deviation. Each row has a short explanation and a marker on the plot.

### Frequency domain

- FFT with rectangular, Hann, Hamming, Blackman and flat-top windows; linear or dB amplitude; linear or logarithmic frequency axis.
- Harmonic detection, THD, SNR, SINAD, ENOB and the dominant frequency interpolated between bins.
- Spectrogram (STFT) with selectable FFT size and overlap.
- Digital filtering: FIR windowed-sinc and IIR Butterworth biquads, low/high/band-pass and band-stop, forward-backward zero-phase, before/after comparison.

### Export and report

- PNG, SVG and vector PDF of the time and spectrum plots, with title, axis labels, units and legend.
- CSV of the data (including the filtered signal) and of the spectrum, in the shared Tefitzco CSV format.
- Measurements as CSV and Markdown.
- Built-in examples (sine, square, sine with noise, RC step, distorted sine) generated locally - no user data is stored in the repository.

## Accepted input

| Format | Detection | Notes |
| --- | --- | --- |
| Rigol CSV | `Rigol` / model in the preamble | DS/MSO/DHO exports |
| Siglent CSV | `Siglent` or `#` preamble + Time column | SDS exports |
| Tektronix CSV | `Tektronix`, `Record Length`, `Sample Rate` | TDS/DPO/MSO exports |
| Keysight CSV | `Keysight`, `InfiniiVision`, `Sample Interval` | InfiniiVision exports |
| Owon CSV | `OWON` or `TIME` + `second` unit row | XDS exports |
| Generic CSV | any table with a time column and numeric columns | header/units optional |
| Tefitzco CSV | `# Tefitzco CSV v1` | see [docs/CSV-FORMAT.md](docs/CSV-FORMAT.md) |
| WAV | RIFF/WAVE | PCM 8/16/24/32, float 32/64, mono/stereo |

## Getting started

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # Vitest
npm run lint     # ESLint
npm run build    # typecheck + production build in dist/
npm run preview  # serve the production build
```

Requires Node 20+.

## Using it

1. Drop a CSV or WAV file (or load an example).
2. In **Time** drag the A/B cursors and the horizontal cursors; click a measurement row to see where it was measured.
3. In **Spectrum** pick the window and scales; the metrics update immediately.
4. In **Spectrogram** choose the FFT size and overlap.
5. In **Filter** design a FIR or Butterworth filter and apply it; the plot shows before and after.
6. Export the chart (PNG/SVG/PDF) or the data (Tefitzco CSV, measurements).

## Privacy

Everything is computed in the browser, including the FFT, filtering and parsing of large files, which run in Web Workers. There is no backend, no cookies and no external asset: the strict Content-Security-Policy in `public/_headers` allows only same-origin resources, plus Tefitzco's cookieless tefitzco-track analytics from track.tefitzco.com.

## Role in the ecosystem

The Tefitzco tools chain together:

**Filters** (analogue filter design) → **Plot** (LTspice simulation plots) → **SIGNAL** (measured waveforms) → **Lab** (measurement tables and fits) → **Calc** (engineering calculations)

- [Plot](https://plot.tefitzco.com) - LTspice `.raw` files to report-ready plots.
- [Lab](https://lab.tefitzco.com) - measurement tables, regressions and graph paper.
- [Calc](https://calc.tefitzco.com) - engineering calculation notebook with units.
- [Filters](https://filters.tefitzco.com) - RC/RL/RLC and Sallen-Key filter design.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md).

## License

MIT - see [LICENSE](LICENSE).
