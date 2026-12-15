/**
 * Provedor de síntese de voz (Text-to-Speech) em Português do Brasil da plataforma Lagos.
 * Implementa cadeia resiliente de adapters:
 * 1. `ElevenLabsTtsAdapter` (API oficial ElevenLabs com ajuste fino via FFmpeg `atempo`);
 * 2. `EdgeNeuralPtBrTtsAdapter` (Microsoft Edge Neural TTS com vozes PT-BR);
 * 3. `SystemSpeechPtBrTtsAdapter` (WinRT/SAPI no Windows ou espeak-ng/espeak no Linux);
 * 4. `LocalWaveSynthesisTtsAdapter` (síntese PCM WAV local como último recurso offline/testes).
 */
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { applyPtBrPronunciation, clampSpeechRate, ELEVENLABS_PTBR_VOICES } from '@lagos/shared';
import type { WordTimestamp } from '@lagos/video-engine';

const execFileAsync = promisify(execFile);

/**
 * Resultado da síntese de fala de uma cena, incluindo buffer de áudio, duração e timestamps por palavra.
 */
export interface SynthesizedSpeechResult {
  audioBuffer: Buffer;
  contentType: string;
  extension: 'mp3' | 'wav';
  durationSec: number;
  wordTimestamps: WordTimestamp[];
  spokenText?: string;
  providerName: 'elevenlabs' | 'edge-neural-ptbr' | 'system-speech-ptbr' | 'espeak-ptbr' | 'local-wav-fallback';
}

/**
 * Contrato comum de provedor de síntese de voz (TTS) por cena de roteiro.
 */
export interface TtsProvider {
  synthesizeScene(params: {
    text: string;
    voiceId: string;
    durationHintSec: number;
    speed?: number;
    stability?: number;
    similarityBoost?: number;
    glossary?: string[];
  }): Promise<SynthesizedSpeechResult>;
}

/**
 * Aplica ajuste de andamento via filtro FFmpeg `atempo` mantendo o tom natural (sem distorção de pitch).
 */
export async function applyFfmpegAtempo(
  audioBuffer: Buffer,
  extension: 'mp3' | 'wav',
  speed: number,
): Promise<Buffer> {
  // Limita o fator do filtro atempo ao intervalo seguro [0.5, 2.0] e ignora variações desprezíveis
  const factor = Math.max(0.5, Math.min(2.0, Number(speed) || 1.0));
  if (Math.abs(factor - 1.0) < 0.01) {
    return audioBuffer;
  }
  // Em testes Vitest sem FORCE_REAL_TTS, evita invocar FFmpeg externo
  if (process.env.VITEST === 'true' && process.env.FORCE_REAL_TTS !== 'true') {
    return audioBuffer;
  }

  const tmpId = crypto.randomUUID();
  const inPath = path.join(os.tmpdir(), `lagos-atempo-in-${tmpId}.${extension}`);
  const outPath = path.join(os.tmpdir(), `lagos-atempo-out-${tmpId}.${extension}`);
  try {
    const mod = await import('ffmpeg-static');
    const ffmpegBin = (mod.default ?? mod) as unknown as string | null;
    if (!ffmpegBin || !fs.existsSync(ffmpegBin)) {
      return audioBuffer;
    }
    fs.writeFileSync(inPath, audioBuffer);
    await execFileAsync(ffmpegBin, ['-y', '-i', inPath, '-filter:a', `atempo=${factor.toFixed(3)}`, outPath], {
      timeout: 25_000,
      windowsHide: true,
    });
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 128) {
      return fs.readFileSync(outPath);
    }
    return audioBuffer;
  } catch {
    return audioBuffer;
  } finally {
    fs.rmSync(inPath, { force: true });
    fs.rmSync(outPath, { force: true });
  }
}

/**
 * Estima timestamps proporcionais por palavra ao longo da duração total do áudio sintetizado.
 */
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

/**
 * Lê a duração real de um buffer RIFF/WAVE inspecionando os chunks 'fmt ' e 'data'.
 */
export function readWavDurationSec(wavBuffer: Buffer, fallbackSec = 4): number {
  if (wavBuffer.length < 44 || wavBuffer.toString('ascii', 0, 4) !== 'RIFF') {
    return fallbackSec;
  }

  let byteRate = 0;
  let dataSize = 0;
  let offset = 12;

  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.toString('ascii', offset, offset + 4);
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;

    if (chunkId === 'fmt ' && bodyStart + 12 <= wavBuffer.length) {
      byteRate = wavBuffer.readUInt32LE(bodyStart + 8);
    } else if (chunkId === 'data') {
      dataSize = chunkSize;
      break;
    }

    const paddedSize = chunkSize + (chunkSize % 2);
    offset = bodyStart + paddedSize;
  }

  if (byteRate > 0 && dataSize > 0) {
    return Math.max(2.5, Number((dataSize / byteRate).toFixed(2)));
  }

  return fallbackSec;
}

/**
 * Mede a duração exata em segundos de um buffer de áudio (WAV via header RIFF, MP3 via FFmpeg).
 */
export async function getAudioDurationInSeconds(
  audioBuffer: Buffer,
  extension: 'wav' | 'mp3',
  fallbackSec = 4,
): Promise<number> {
  if (extension === 'wav') {
    return readWavDurationSec(audioBuffer, fallbackSec);
  }

  const tmpAudioPath = path.join(os.tmpdir(), `lagos-probe-${crypto.randomUUID()}.${extension}`);
  try {
    fs.writeFileSync(tmpAudioPath, audioBuffer);
    const mod = await import('ffmpeg-static');
    const ffmpegBin = (mod.default ?? mod) as unknown as string | null;
    if (!ffmpegBin || !fs.existsSync(ffmpegBin)) {
      return fallbackSec;
    }

    const res = await execFileAsync(ffmpegBin, ['-i', tmpAudioPath]).catch((err) => err as { stderr?: string });
    const stderr = String((res as { stderr?: string }).stderr ?? '');
    const m = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
    if (m) {
      const hours = Number.parseInt(m[1], 10);
      const mins = Number.parseInt(m[2], 10);
      const secs = Number.parseFloat(m[3]);
      const total = hours * 3600 + mins * 60 + secs;
      if (Number.isFinite(total) && total > 0) {
        return Math.max(2.5, Number(total.toFixed(2)));
      }
    }
    return fallbackSec;
  } catch {
    return fallbackSec;
  } finally {
    fs.rmSync(tmpAudioPath, { force: true });
  }
}

/**
 * Gera um buffer WAV PCM mono sintético com modulação de cadência para fallback offline/testes.
 */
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

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const cadence = 0.5 + 0.5 * Math.sin(2 * Math.PI * 2.2 * t);
    const sample = Math.sin(2 * Math.PI * frequencyHz * t) * 0.08 * cadence;
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }

  return buffer;
}

/**
 * Determina o gênero preferencial da voz ('Female' ou 'Male') a partir do `voiceId` configurado.
 */
function resolvePreferredGender(voiceId: string): 'Female' | 'Male' {
  const match = ELEVENLABS_PTBR_VOICES.find((v) => v.voiceId === voiceId);
  if (match) {
    return match.gender === 'M' ? 'Male' : 'Female';
  }
  return voiceId.startsWith('onw') || voiceId.startsWith('TX3') ? 'Male' : 'Female';
}

/**
 * Adapter de último recurso que sintetiza um sinal WAV senoidal local sem depender de rede ou SO.
 */
export class LocalWaveSynthesisTtsAdapter implements TtsProvider {
  /**
   * Gera áudio WAV sintético proporcional à duração estimada e à velocidade solicitada.
   */
  async synthesizeScene(params: {
    text: string;
    voiceId: string;
    durationHintSec: number;
    speed?: number;
    glossary?: string[];
  }): Promise<SynthesizedSpeechResult> {
    const spokenText = applyPtBrPronunciation(params.text, params.glossary);
    const speed = clampSpeechRate(params.speed);
    const durationSec = Math.max(2, Number((Math.max(3, params.durationHintSec) / speed).toFixed(2)));
    const freq = resolvePreferredGender(params.voiceId) === 'Female' ? 240 : 185;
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

/**
 * Fallback real de narração em português do Brasil (PT-BR):
 * - Windows: WinRT Windows.Media.SpeechSynthesis (vozes OneCore Microsoft Maria / Daniel pt-BR),
 *   com fallback para SAPI System.Speech caso necessário.
 * - Linux / Cloud Run: espeak-ng -v pt-br (ou espeak).
 */
export class SystemSpeechPtBrTtsAdapter implements TtsProvider {
  private readonly lastResortWave = new LocalWaveSynthesisTtsAdapter();

  /**
   * Invoca o sintetizador nativo WinRT do Windows (vozes OneCore PT-BR) via PowerShell.
   */
  private async synthesizeWindowsWinRt(spokenText: string, gender: 'Female' | 'Male', outWavPath: string): Promise<void> {
    const script = [
      "$ErrorActionPreference = 'Stop'",
      'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
      "$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]",
      '$null = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType=WindowsRuntime]',
      '$synth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer',
      'try {',
      '  $voices = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices',
      '  $preferredGender = $env:LAGOS_TTS_GENDER',
      "  $voice = $voices | Where-Object { $_.Language -like 'pt-BR*' -and $_.Gender.ToString() -eq $preferredGender } | Select-Object -First 1",
      "  if (-not $voice) { $voice = $voices | Where-Object { $_.Language -like 'pt*' } | Select-Object -First 1 }",
      '  if ($voice) { $synth.Voice = $voice }',
      '  $synth.Options.SpeakingRate = 1.0',
      '  $asyncOp = $synth.SynthesizeTextToStreamAsync($env:LAGOS_TTS_TEXT)',
      '  $task = $asTaskGeneric.MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream]).Invoke($null, @($asyncOp))',
      '  $stream = $task.GetAwaiter().GetResult()',
      '  $netStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)',
      '  $ms = New-Object System.IO.MemoryStream',
      '  $netStream.CopyTo($ms)',
      '  [System.IO.File]::WriteAllBytes($env:LAGOS_TTS_OUT, $ms.ToArray())',
      '} finally {',
      '  $synth.Dispose()',
      '}',
    ].join('; ');

    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {
        timeout: 25_000,
        windowsHide: true,
        env: {
          ...process.env,
          LAGOS_TTS_TEXT: spokenText,
          LAGOS_TTS_OUT: outWavPath,
          LAGOS_TTS_GENDER: gender,
        },
      },
    );
  }

  /**
   * Invoca o sintetizador legado SAPI (`System.Speech`) no Windows caso o WinRT falhe.
   */
  private async synthesizeWindowsSapi(spokenText: string, outWavPath: string): Promise<void> {
    const script = [
      "$ErrorActionPreference = 'Stop'",
      'Add-Type -AssemblyName System.Speech',
      '$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer',
      'try {',
      "  $ptVoice = $synth.GetInstalledVoices() | Where-Object { $_.Enabled -and ($_.VoiceInfo.Culture.Name -like 'pt*' -or $_.VoiceInfo.Name -match 'Maria|Daniel|Luciana') } | Select-Object -First 1",
      '  if ($ptVoice) { $synth.SelectVoice($ptVoice.VoiceInfo.Name) }',
      '  $synth.Rate = 0',
      '  $synth.Volume = 100',
      '  $synth.SetOutputToWaveFile($env:LAGOS_TTS_OUT)',
      '  $synth.Speak($env:LAGOS_TTS_TEXT)',
      '} finally {',
      '  $synth.SetOutputToNull()',
      '  $synth.Dispose()',
      '}',
    ].join('; ');

    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {
        timeout: 25_000,
        windowsHide: true,
        env: {
          ...process.env,
          LAGOS_TTS_TEXT: spokenText,
          LAGOS_TTS_OUT: outWavPath,
        },
      },
    );
  }

  /**
   * Sintetiza a narração usando o motor nativo do sistema operacional com ajuste de velocidade via `atempo`.
   */
  async synthesizeScene(params: {
    text: string;
    voiceId: string;
    durationHintSec: number;
    speed?: number;
    glossary?: string[];
  }): Promise<SynthesizedSpeechResult> {
    const shouldSkipOsTts =
      process.env.VITEST === 'true' && process.env.FORCE_REAL_TTS !== 'true';
    if (shouldSkipOsTts) {
      return this.lastResortWave.synthesizeScene(params);
    }

    const speed = clampSpeechRate(params.speed);
    const spokenText = applyPtBrPronunciation(params.text, params.glossary);
    const tmpWavPath = path.join(os.tmpdir(), `lagos-tts-${crypto.randomUUID()}.wav`);
    const gender = resolvePreferredGender(params.voiceId);

    try {
      if (process.platform === 'win32') {
        try {
          await this.synthesizeWindowsWinRt(spokenText, gender, tmpWavPath);
        } catch {
          await this.synthesizeWindowsSapi(spokenText, tmpWavPath);
        }
        const rawBuffer = fs.readFileSync(tmpWavPath);
        if (rawBuffer.length < 100) {
          throw new Error('WAV gerado pelo Windows TTS está vazio.');
        }
        const audioBuffer = await applyFfmpegAtempo(rawBuffer, 'wav', speed);
        const durationSec = readWavDurationSec(
          audioBuffer,
          Math.max(2, Number((Math.max(3, params.durationHintSec) / speed).toFixed(2))),
        );
        return {
          audioBuffer,
          contentType: 'audio/wav',
          extension: 'wav',
          durationSec,
          wordTimestamps: buildWordTimestamps(params.text, durationSec),
          spokenText,
          providerName: 'system-speech-ptbr',
        };
      }

      // Linux / macOS / Cloud Run
      const binCandidates = ['espeak-ng', 'espeak'];
      let synthesized = false;
      for (const bin of binCandidates) {
        try {
          await execFileAsync(bin, ['-v', 'pt-br', '-s', '150', '-p', '48', '-w', tmpWavPath, spokenText], {
            timeout: 25_000,
          });
          synthesized = fs.existsSync(tmpWavPath) && fs.statSync(tmpWavPath).size > 100;
          if (synthesized) break;
        } catch {
          // tenta próximo binário
        }
      }

      if (!synthesized) {
        throw new Error('Nenhum binário espeak-ng/espeak disponível no ambiente.');
      }

      const rawBuffer = fs.readFileSync(tmpWavPath);
      const audioBuffer = await applyFfmpegAtempo(rawBuffer, 'wav', speed);
      const durationSec = readWavDurationSec(
        audioBuffer,
        Math.max(2, Number((Math.max(3, params.durationHintSec) / speed).toFixed(2))),
      );
      return {
        audioBuffer,
        contentType: 'audio/wav',
        extension: 'wav',
        durationSec,
        wordTimestamps: buildWordTimestamps(params.text, durationSec),
        spokenText,
        providerName: 'espeak-ptbr',
      };
    } catch {
      return this.lastResortWave.synthesizeScene(params);
    } finally {
      fs.rmSync(tmpWavPath, { force: true });
    }
  }
}

/**
 * Fallback neural natural em PT-BR (Microsoft Edge Neural TTS: FranciscaNeural, AntonioNeural, FabioNeural, BrendaNeural).
 * Caso esteja sem rede ou falhe, recua para o sintetizador nativo do SO (SystemSpeechPtBrTtsAdapter).
 */
export class EdgeNeuralPtBrTtsAdapter implements TtsProvider {
  private readonly osFallback = new SystemSpeechPtBrTtsAdapter();

  /**
   * Sintetiza áudio MP3 via Microsoft Edge Neural TTS aplicando prosódia de velocidade e pronúncia PT-BR.
   */
  async synthesizeScene(params: {
    text: string;
    voiceId: string;
    durationHintSec: number;
    speed?: number;
    glossary?: string[];
  }): Promise<SynthesizedSpeechResult> {
    const shouldSkipNetworkTts =
      process.env.VITEST === 'true' && process.env.FORCE_REAL_TTS !== 'true';
    if (shouldSkipNetworkTts) {
      return this.osFallback.synthesizeScene(params);
    }

    const speed = clampSpeechRate(params.speed);
    const pct = Math.round((speed - 1.0) * 100);
    const prosodyRate = `${pct >= 0 ? '+' : ''}${pct}%`;
    const spokenText = applyPtBrPronunciation(params.text, params.glossary);
    const voiceMeta = ELEVENLABS_PTBR_VOICES.find((v) => v.voiceId === params.voiceId);
    const neuralVoiceName =
      voiceMeta?.neuralVoiceName ||
      (resolvePreferredGender(params.voiceId) === 'Male'
        ? 'pt-BR-AntonioNeural'
        : 'pt-BR-FranciscaNeural');

    let tts: import('msedge-tts').MsEdgeTTS | null = null;
    try {
      const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts');
      tts = new MsEdgeTTS({ connectionTimeoutMs: 8000, synthesisTimeoutMs: 20_000 });
      await tts.setMetadata(neuralVoiceName, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);

      const { audioStream } = tts.toStream(spokenText, { rate: prosodyRate });
      const chunks: Buffer[] = [];
      await new Promise<void>((resolve, reject) => {
        audioStream.on('data', (chunk: Buffer | Uint8Array) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        audioStream.on('end', () => resolve());
        audioStream.on('error', (err: Error) => reject(err));
      });

      const audioBuffer = Buffer.concat(chunks);
      if (audioBuffer.length < 256) {
        throw new Error('Áudio neural Edge TTS vazio.');
      }

      const durationSec = await getAudioDurationInSeconds(
        audioBuffer,
        'mp3',
        Math.max(2, Number((Math.max(3, params.durationHintSec) / speed).toFixed(2))),
      );

      return {
        audioBuffer,
        contentType: 'audio/mpeg',
        extension: 'mp3',
        durationSec,
        wordTimestamps: buildWordTimestamps(params.text, durationSec),
        spokenText,
        providerName: 'edge-neural-ptbr',
      };
    } catch {
      return this.osFallback.synthesizeScene(params);
    } finally {
      try {
        tts?.close();
      } catch {
        // ignora erro no fechamento
      }
    }
  }
}

/**
 * Adapter principal de narração utilizando a API ElevenLabs (`/with-timestamps`),
 * com fallback automático para `EdgeNeuralPtBrTtsAdapter` e ajuste adicional via FFmpeg `atempo`
 * quando a velocidade solicitada excede o limite nativo da API (1.2x).
 */
export class ElevenLabsTtsAdapter implements TtsProvider {
  private readonly fallback = new EdgeNeuralPtBrTtsAdapter();

  constructor(private readonly apiKey?: string) {}

  /**
   * Sintetiza a narração da cena pela API ElevenLabs ou delega ao fallback neural/SO quando indisponível.
   */
  async synthesizeScene(params: {
    text: string;
    voiceId: string;
    durationHintSec: number;
    speed?: number;
    stability?: number;
    similarityBoost?: number;
    glossary?: string[];
  }): Promise<SynthesizedSpeechResult> {
    if (!this.apiKey) {
      return this.fallback.synthesizeScene(params);
    }

    // ElevenLabs aceita velocidade entre 0.7x e 1.2x; velocidades maiores são compensadas pós-síntese com FFmpeg
    const speed = clampSpeechRate(params.speed);
    const elevenSpeed = Number(Math.min(1.2, Math.max(0.7, speed)).toFixed(2));
    const spokenText = applyPtBrPronunciation(params.text, params.glossary);
    const modelId = process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2';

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
            model_id: modelId,
            voice_settings: {
              stability: params.stability ?? 0.5,
              similarity_boost: params.similarityBoost ?? 0.75,
              style: 0.35,
              use_speaker_boost: true,
              speed: elevenSpeed,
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

      let audioBuffer: Buffer = Buffer.from(data.audio_base64, 'base64');
      const endTimes = data.alignment?.character_end_times_seconds ?? [];
      let durationSec =
        endTimes.length > 0
          ? Math.max(2.5, Number(endTimes[endTimes.length - 1].toFixed(2)))
          : await getAudioDurationInSeconds(audioBuffer, 'mp3', params.durationHintSec);

      if (speed > 1.2) {
        const extraFactor = speed / 1.2;
        audioBuffer = await applyFfmpegAtempo(audioBuffer, 'mp3', extraFactor);
        durationSec = await getAudioDurationInSeconds(
          audioBuffer,
          'mp3',
          Math.max(2, Number((durationSec / extraFactor).toFixed(2))),
        );
      }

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
