# Tefitzco CSV format (as used by SIGNAL)

SIGNAL reads and writes the shared Tefitzco CSV format used across the family
(Calc, Lab, Plot). The canonical specification lives in `tefitzco-calc`'s
`docs/CSV-FORMAT.md`; this file documents exactly what SIGNAL implements.

## Shape

```
# Tefitzco CSV v1
# generator: tefitzco-signal
# tool: signal
# created: 2026-12-13T20:00:00.000Z
# x: time
# x_unit: s
# rows: 3
# columns: 1
# column: CH1 [V]
time_s,CH1_V
0,0
0.001,1.5
0.002,0
```

- Comment lines start with `#` and may appear before the header. They are
  `key: value` metadata (`generator`, `tool`, `created`, `x`, `x_unit`, `rows`,
  `columns`, `column`, plus any tool-specific keys such as `source` or `window`).
- The header is a comma-separated row of `name_unit` cells. The unit is part of
  the name (`time_s`, `CH1_V`, `frequency_Hz`, `CH1_dB`), so readers that do not
  understand the metadata still see meaningful column names.
- Data rows follow, one record per line, with `.` as the decimal separator.
- Columns share one x axis (time in seconds, or frequency in Hz for spectra).
  Additional columns are different signals or derived quantities (filtered
  signal, amplitude in dB, ...).

## Reading rules

- `#` lines are metadata and are skipped as data.
- The x column is the first column; its unit comes from the `x_unit` metadata or
  from the header suffix.
- Empty or non-numeric cells are skipped; a row with no valid channel value is
  ignored.
- The importer also accepts files without metadata (plain `time,ch1,ch2`) and
  files with a units row (`s,V,V`), which is how most oscilloscope exports look.

## Writing

SIGNAL writes this format for:

- **Data CSV** - time + every channel (filtered channel when a filter is applied).
- **Filtered CSV** - time + the filtered channels.
- **Spectrum CSV** - frequency + amplitude and amplitude in dB.

Huge exports are produced in chunks and downloaded as a Blob, never as one
giant string in memory.
