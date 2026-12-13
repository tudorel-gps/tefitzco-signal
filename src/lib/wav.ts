import { ChannelData, Waveform } from './types';

export interface WavParseResult {
  waveform: Waveform;
  warnings: string[];
  bitsPerSample: number;
  encoding: string;
}

function fourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

const FORMAT_PCM = 1;
const FORMAT_FLOAT = 3;
const FORMAT_EXTENSIBLE = 0xfffe;

/**
 * Parse a RIFF/WAVE file: PCM 8/16/24/32 bit, IEEE float 32/64 bit,
 * WAVE_FORMAT_EXTENSIBLE, any channel count (mono/stereo named L/R).
 */
export function parseWav(buffer: ArrayBuffer, fileName = 'audio.wav'): WavParseResult {
  const view = new DataView(buffer);
  if (buffer.byteLength < 12 || fourCC(view, 0) !== 'RIFF' || fourCC(view, 8) !== 'WAVE') {
    throw new Error('not-a-wav');
  }
  let offset = 12;
  let fmt: {
    format: number;
    channels: number;
    sampleRate: number;
    bits: number;
    blockAlign: number;
  } | null = null;
  let dataOffset = -1;
  let dataSize = 0;
  const warnings: string[] = [];

  while (offset + 8 <= buffer.byteLength) {
    const id = fourCC(view, offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === 'fmt ' && body + 16 <= buffer.byteLength) {
      let format = view.getUint16(body, true);
      const channels = view.getUint16(body + 2, true);
      const sampleRate = view.getUint32(body + 4, true);
      const blockAlign = view.getUint16(body + 12, true);
      const bits = view.getUint16(body + 14, true);
      if (format === FORMAT_EXTENSIBLE && size >= 40) {
        format = view.getUint16(body + 24, true); // sub-format GUID starts with the tag
      }
      fmt = { format, channels, sampleRate, bits, blockAlign };
    } else if (id === 'data') {
      dataOffset = body;
      dataSize = Math.min(size, buffer.byteLength - body);
    }
    offset = body + size + (size % 2);
  }

  if (!fmt) throw new Error('wav-no-fmt');
  if (dataOffset < 0) throw new Error('wav-no-data');
  const { format, channels, sampleRate, bits, blockAlign } = fmt;
  if (![FORMAT_PCM, FORMAT_FLOAT].includes(format)) throw new Error('wav-unsupported-format');
  if (![8, 16, 24, 32, 64].includes(bits)) throw new Error('wav-unsupported-depth');
  if (format === FORMAT_FLOAT && ![32, 64].includes(bits)) throw new Error('wav-unsupported-depth');
  if (channels < 1) throw new Error('wav-no-channels');
  if (!blockAlign) throw new Error('wav-bad-block-align');

  const frames = Math.floor(dataSize / blockAlign);
  const samplesPerChannel = frames;
  const names = channels === 1 ? ['M'] : channels === 2 ? ['L', 'R'] : Array.from({ length: channels }, (_, i) => `CH${i + 1}`);
  const channelData: ChannelData[] = names.map((n) => ({
    id: n,
    label: channels === 2 ? (n === 'L' ? 'Left' : 'Right') : n,
    unit: '',
    samples: new Float32Array(samplesPerChannel),
  }));

  const bytes = new Uint8Array(buffer);
  const readSample = (pos: number): number => {
    if (format === FORMAT_FLOAT) {
      return bits === 32 ? view.getFloat32(pos, true) : view.getFloat64(pos, true);
    }
    switch (bits) {
      case 8:
        return (bytes[pos] - 128) / 128;
      case 16:
        return view.getInt16(pos, true) / 32768;
      case 24: {
        let v = bytes[pos] | (bytes[pos + 1] << 8) | (bytes[pos + 2] << 16);
        if (v & 0x800000) v |= ~0xffffff;
        return v / 8388608;
      }
      case 32:
        return view.getInt32(pos, true) / 2147483648;
      default:
        return 0;
    }
  };

  const bytesPerSample = bits / 8;
  for (let f = 0; f < frames; f++) {
    const base = dataOffset + f * blockAlign;
    for (let c = 0; c < channels; c++) {
      channelData[c].samples[f] = readSample(base + c * bytesPerSample);
    }
  }

  if (format === FORMAT_PCM && bits === 8) warnings.push('wav-8bit-unsigned');
  if (format === FORMAT_FLOAT) warnings.push('wav-float');

  const waveform: Waveform = {
    time: { kind: 'uniform', t0: 0, dt: 1 / sampleRate, n: frames },
    channels: channelData,
    sampleRate,
    sourceName: fileName,
    format: 'wav',
    meta: {
      sampleRate: String(sampleRate),
      channels: String(channels),
      bits: String(bits),
      encoding: format === FORMAT_FLOAT ? 'float' : 'pcm',
    },
  };

  return {
    waveform,
    warnings,
    bitsPerSample: bits,
    encoding: format === FORMAT_FLOAT ? 'float' : 'pcm',
  };
}
