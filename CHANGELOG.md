# Changelog

All notable changes to Tefitzco SIGNAL. The format follows Keep a Changelog
and the project uses semantic versioning.

## [Unreleased]

### Added

- Cookieless visitor statistics (tefitzco-track) and a privacy page in English
  and Romanian, linked from the footer.

### Fixed

- The header links to Plot, Lab, Calc and Filters led to pages that do not
  exist; they now open the tools.

## [0.4.0] - 2026-12-13

### Added

- Export of the time and spectrum plots as PNG, SVG and vector PDF, with
  title, axis labels, units and legend.
- Tefitzco CSV export of the data (including the filtered signal) and of the
  spectrum; measurements as CSV and Markdown.
- Five generated examples: sine, square, sine with noise, RC step and a
  distorted sine.
- English/Romanian interface, light/dark theme, strict CSP headers and CI.

## [0.3.0] - 2026-12-13

### Added

- FFT with rectangular, Hann, Hamming, Blackman and flat-top windows; linear
  or dB amplitude and linear or logarithmic frequency axis.
- Harmonic detection, THD, SNR, SINAD, ENOB and the interpolated dominant
  frequency.
- Spectrogram (STFT) with selectable FFT size and overlap.
- FIR windowed-sinc and IIR Butterworth biquad filters (low/high/band-pass,
  band-stop), with forward-backward zero-phase filtering and a before/after
  comparison.

## [0.2.0] - 2026-12-13

### Added

- Automatic measurements: frequency, period, peak-to-peak, max, min, mean,
  RMS, RMS AC, amplitude, 10-90% rise/fall time, duty cycle, pulse width,
  overshoot, and phase/delay between two channels.
- Per-period statistics (mean, standard deviation), tooltips and markers on
  the plot for every measure.

## [0.1.0] - 2026-12-13

### Added

- Project scaffold (Vite, TypeScript, Vitest, ESLint, MIT, CSP headers, CI).
- Import of Rigol, Siglent, Tektronix, Keysight and Owon oscilloscope CSV,
  generic CSV with a manual column picker, the shared Tefitzco CSV format and
  WAV (PCM 8/16/24/32, float, mono/stereo).
- Time chart with zoom, pan, multiple channels, vertical/horizontal cursors
  (Δt, ΔV, 1/Δt) and SI-prefixed axes.
- Multi-resolution min/max decimation for files with millions of samples.
