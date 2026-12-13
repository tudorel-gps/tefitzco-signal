import { describe, expect, it } from 'vitest';
import { parseWav } from '../src/lib/wav';

interface WavSpec {
  channels: number;
  sampleRate: number;
  bits: number;
  format: 'pcm' | 'float';
  frames: number[];
}

function buildWav(spec: WavSpec): ArrayBuffer {
  const { channels, sampleRate, bits, format, frames } = spec;
  const bytesPerSample = bits / 8;
  const blockAlign = channels * bytesPerSample;
  const dataSize = frames.length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < 4; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, format === 'float' ? 3 : 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bits, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let f = 0; f < frames.length / channels; f++) {
    for (let c = 0; c < channels; c++) {
      const v = frames[f * channels + c];
      if (format === 'float') {
        view.setFloat32(offset, v, true);
      } else if (bits === 8) {
        view.setUint8(offset, Math.max(0, Math.min(255, Math.round(v * 128 + 128))));
      } else if (bits === 16) {
        view.setInt16(offset, Math.max(-32768, Math.min(32767, Math.round(v * 32767))), true);
      } else if (bits === 24) {
        const i = Math.max(-8388608, Math.min(8388607, Math.round(v * 8388607))) & 0xffffff;
        view.setUint8(offset, i & 0xff);
        view.setUint8(offset + 1, (i >> 8) & 0xff);
        view.setUint8(offset + 2, (i >> 16) & 0xff);
      } else if (bits === 32) {
        view.setInt32(offset, Math.max(-2147483648, Math.min(2147483647, Math.round(v * 2147483647))), true);
      }
      offset += bytesPerSample;
    }
  }
  return buffer;
}

describe('WAV import', () => {
  const values = [0, 0.5, -0.5, 1, -1, 0.25, -0.25, 0];

  it('parses 16-bit PCM mono', () => {
    const r = parseWav(buildWav({ channels: 1, sampleRate: 8000, bits: 16, format: 'pcm', frames: values }));
    expect(r.waveform.sampleRate).toBe(8000);
    expect(r.waveform.channels).toHaveLength(1);
    expect(r.waveform.time.kind).toBe('uniform');
    for (let i = 0; i < values.length; i++) expect(r.waveform.channels[0].samples[i]).toBeCloseTo(values[i], 3);
  });

  it('parses 8-bit PCM (unsigned)', () => {
    const r = parseWav(buildWav({ channels: 1, sampleRate: 8000, bits: 8, format: 'pcm', frames: values }));
    for (let i = 0; i < values.length; i++) expect(r.waveform.channels[0].samples[i]).toBeCloseTo(values[i], 1);
  });

  it('parses 24-bit PCM', () => {
    const r = parseWav(buildWav({ channels: 1, sampleRate: 8000, bits: 24, format: 'pcm', frames: values }));
    for (let i = 0; i < values.length; i++) expect(r.waveform.channels[0].samples[i]).toBeCloseTo(values[i], 4);
  });

  it('parses 32-bit PCM', () => {
    const r = parseWav(buildWav({ channels: 1, sampleRate: 8000, bits: 32, format: 'pcm', frames: values }));
    for (let i = 0; i < values.length; i++) expect(r.waveform.channels[0].samples[i]).toBeCloseTo(values[i], 5);
  });

  it('parses 32-bit float stereo', () => {
    const stereo = [0.1, -0.1, 0.2, -0.2, 0.3, -0.3, 0.4, -0.4];
    const r = parseWav(buildWav({ channels: 2, sampleRate: 44100, bits: 32, format: 'float', frames: stereo }));
    expect(r.waveform.channels).toHaveLength(2);
    expect(r.waveform.channels[0].id).toBe('L');
    expect(r.waveform.channels[1].id).toBe('R');
    for (let i = 0; i < 4; i++) {
      expect(r.waveform.channels[0].samples[i]).toBeCloseTo(stereo[i * 2], 6);
      expect(r.waveform.channels[1].samples[i]).toBeCloseTo(stereo[i * 2 + 1], 6);
    }
  });
});
