import { applyPtBrPronunciation } from '@lagos/shared';
import type { WordTimestamp } from '@lagos/video-engine';

export interface SynthesizedSpeechResult {
  audioBuffer: Buffer;
  contentType: string;
  extension: 'mp3' | 'wav';
  durationSec: number;
  wordTimestamps: WordTimestamp[];
  spokenText?: string;
  providerName: 'elevenlabs' | 'local-wav-fallback';
}

export interface TtsProvider {
  synthesizeScene(params: {
    text: string;
    voiceId: string;
    durationHintSec: number;
    stability?: number;
    similarityBoost?: number;
    glossary?: string[];
  }): Promise<SynthesizedSpeechResult>;
}

function buildWordTimestamps(text: string, totalDurationSec: number): WordTimestamp[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const slice = Math.max(0.18, totalDurationSec / words.length);
  return words.map((word, idx) => ({
    word,
    startSec: Number((idx * slice).toFixed(2)),
    endSec: Number(((idx + 1) * slice).toFixed(2)),
  }));
}

function createPcmWavBuffer(durationSec: number, frequencyHz = 220): Buffer {
  const sampleRate = 22050;
  const numChannels = 1;
  const bitsPerSample = 16;
  const numSamples = Math.max(sampleRate, Math.round(durationSec * sampleRate));
  const dataSize = numSamples * numChannels * (bitsPerSample / 8);
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * (bitsPerSample / 8), 28);
  buffer.writeUInt16LE(numChannels * (bitsPerSample / 8), 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  // Subtle soft voice-cadence envelope so MP4 muxing and preview audio play cleanly
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const cadence = 0.5 + 0.5 * Math.sin(2 * Math.PI * 2.2 * t);
    const sample = Math.sin(2 * Math.PI * frequencyHz * t) * 0.045 * cadence;
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }

  return buffer;
}

export class LocalWaveSynthesisTtsAdapter implements TtsProvider {
  async synthesizeScene(params: {
    text: string;
    voiceId: string;
    durationHintSec: number;
    glossary?: string[];
  }): Promise<SynthesizedSpeechResult> {
    const spokenText = applyPtBrPronunciation(params.text, params.glossary);
    const durationSec = Math.max(3, params.durationHintSec);
    const freq = params.voiceId.startsWith('EXA') ? 240 : 185;
    const audioBuffer = createPcmWavBuffer(durationSec, freq);
    return {
      audioBuffer,
      contentType: 'audio/wav',
      extension: 'wav',
      durationSec,
      wordTimestamps: buildWordTimestamps(params.text, durationSec),
      spokenText,
      providerName: 'local-wav-fallback',
    };
  }
}

export class ElevenLabsTtsAdapter implements TtsProvider {
  private readonly fallback = new LocalWaveSynthesisTtsAdapter();

  constructor(private readonly apiKey?: string) {}

  async synthesizeScene(params: {
    text: string;
    voiceId: string;
    durationHintSec: number;
    stability?: number;
    similarityBoost?: number;
    glossary?: string[];
  }): Promise<SynthesizedSpeechResult> {
    if (!this.apiKey) {
      return this.fallback.synthesizeScene(params);
    }

    const spokenText = applyPtBrPronunciation(params.text, params.glossary);

    try {
      const response = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${params.voiceId}/with-timestamps`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'xi-api-key': this.apiKey,
          },
          body: JSON.stringify({
            text: spokenText,
            model_id: 'eleven_multilingual_v2',
            voice_settings: {
              stability: params.stability ?? 0.55,
              similarity_boost: params.similarityBoost ?? 0.8,
            },
          }),
        },
      );

      if (!response.ok) {
        return this.fallback.synthesizeScene(params);
      }

      const data = (await response.json()) as {
        audio_base64?: string;
        alignment?: {
          characters?: string[];
          character_start_times_seconds?: number[];
          character_end_times_seconds?: number[];
        };
      };

      if (!data.audio_base64) {
        return this.fallback.synthesizeScene(params);
      }

      const audioBuffer = Buffer.from(data.audio_base64, 'base64');
      const endTimes = data.alignment?.character_end_times_seconds ?? [];
      const durationSec =
        endTimes.length > 0
          ? Math.max(params.durationHintSec, Math.ceil(endTimes[endTimes.length - 1]))
          : params.durationHintSec;

      return {
        audioBuffer,
        contentType: 'audio/mpeg',
        extension: 'mp3',
        durationSec,
        wordTimestamps: buildWordTimestamps(params.text, durationSec),
        spokenText,
        providerName: 'elevenlabs',
      };
    } catch {
      return this.fallback.synthesizeScene(params);
    }
  }
}
