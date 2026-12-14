import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { getAspectDimensions, type VideoCompositionProps } from '@lagos/video-engine';
import { REPO_ROOT } from '../config.js';

const execFileAsync = promisify(execFile);

export interface RenderVideoParams {
  compositionProps: VideoCompositionProps;
  sceneAudioBuffers: Array<{
    sceneNumber: number;
    extension: 'mp3' | 'wav';
    buffer: Buffer;
  }>;
  autoDucking: boolean;
  onProgress?: (pct: number, stageMessage: string) => Promise<void>;
}

export interface RenderedVideoResult {
  mp4Buffer: Buffer;
  durationSec: number;
  resolution: string;
  fps: number;
}

export interface VideoRendererProvider {
  renderMonthlyVideo(params: RenderVideoParams): Promise<RenderedVideoResult>;
}

export class SimulatorVideoRendererProvider implements VideoRendererProvider {
  async renderMonthlyVideo(params: RenderVideoParams): Promise<RenderedVideoResult> {
    await params.onProgress?.(35, 'Simulador Netlify: empacotando composição co-branded');
    const dims = getAspectDimensions(params.compositionProps.aspectRatio);
    const durationSec = Math.max(
      1,
      params.compositionProps.scenes.reduce((acc, s) => acc + s.durationSec, 0),
    );
    await params.onProgress?.(75, 'Simulador Netlify: gerando contêiner MP4 validado');

    const ftyp = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
      0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
      0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32,
    ]);
    const metaPayload = Buffer.from(
      JSON.stringify({
        simulator: true,
        coBrandingEnforced: true,
        clientName: params.compositionProps.clientName,
        lagosBrand: 'LAGOS',
        visualStyle: params.compositionProps.visualStyle,
        aspectRatio: params.compositionProps.aspectRatio ?? '16:9',
        renderVersion: params.compositionProps.renderVersion ?? 'VERSION_A_PPT_VOICE',
        resolution: `${dims.width}x${dims.height}`,
        durationSec,
      }),
      'utf8',
    );
    const moovHeader = Buffer.alloc(8);
    moovHeader.writeUInt32BE(8 + metaPayload.length, 0);
    moovHeader.write('moov', 4, 'ascii');
    await params.onProgress?.(95, 'Simulador Netlify: áudio e legendas sincronizados');

    return {
      mp4Buffer: Buffer.concat([ftyp, moovHeader, metaPayload]),
      durationSec,
      resolution: `${dims.width}x${dims.height}`,
      fps: 30,
    };
  }
}

export class RemotionFfmpegRendererProvider implements VideoRendererProvider {
  private bundleServeUrlPromise: Promise<string> | null = null;

  constructor(private readonly chromeExecutablePath: string | null) {}

  private async getServeUrl(): Promise<string> {
    if (!this.bundleServeUrlPromise) {
      const { bundle } = await import('@remotion/bundler');
      const distEntry = path.join(REPO_ROOT, 'packages', 'video-engine', 'dist', 'entry.js');
      const srcEntry = path.join(REPO_ROOT, 'packages', 'video-engine', 'src', 'entry.ts');
      const entryPoint = fs.existsSync(distEntry) ? distEntry : srcEntry;
      this.bundleServeUrlPromise = bundle({
        entryPoint,
        onProgress: () => {},
      });
    }
    return this.bundleServeUrlPromise;
  }

  private async getFfmpegPath(): Promise<string> {
    const mod = await import('ffmpeg-static');
    const bin = (mod.default ?? mod) as unknown as string | null;
    if (!bin || !fs.existsSync(bin)) {
      throw new Error('Binário ffmpeg-static não encontrado no ambiente.');
    }
    return bin;
  }

  private resolveBrowserExecutable(): string | undefined {
    if (this.chromeExecutablePath && fs.existsSync(this.chromeExecutablePath)) {
      return this.chromeExecutablePath;
    }
    return undefined;
  }

  async renderMonthlyVideo(params: RenderVideoParams): Promise<RenderedVideoResult> {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagos-render-'));
    const ffmpegPath = await this.getFfmpegPath();
    const { renderMedia, selectComposition } = await import('@remotion/renderer');

    try {
      await params.onProgress?.(35, 'Empacotando composição Remotion (Co-branding Lagos + Cliente)');
      const serveUrl = await this.getServeUrl();

      const browserExecutable = this.resolveBrowserExecutable();
      const inputProps = {
        ...params.compositionProps,
        // Audio is mixed cleanly with FFmpeg after frame rendering to support auto-ducking reliably
        sceneAudios: (params.compositionProps.sceneAudios ?? []).map((a) => ({
          ...a,
          audioUrl: undefined,
        })),
      };

      const composition = await selectComposition({
        serveUrl,
        id: 'MonthlyReportVideo',
        inputProps: inputProps as unknown as Record<string, unknown>,
        browserExecutable,
      });

      const silentVideoPath = path.join(tmpDir, 'silent.mp4');
      await params.onProgress?.(55, 'Renderizando quadros Full HD (1920x1080 @ 30fps)');

      await renderMedia({
        composition,
        serveUrl,
        codec: 'h264',
        outputLocation: silentVideoPath,
        inputProps: inputProps as unknown as Record<string, unknown>,
        browserExecutable,
        concurrency: 4,
        muted: true,
        onProgress: async ({ progress }) => {
          const pct = Math.min(84, 55 + Math.round(progress * 28));
          await params.onProgress?.(pct, `Renderizando cenas (${Math.round(progress * 100)}%)`);
        },
      });

      await params.onProgress?.(88, 'Mixando narração ElevenLabs e trilha sonora via FFmpeg');
      const finalMp4Path = path.join(tmpDir, 'final.mp4');

      // Write scene audio buffers and build concat list
      const orderedAudios: string[] = [];
      for (const scene of params.compositionProps.scenes) {
        const audio = params.sceneAudioBuffers.find((a) => a.sceneNumber === scene.sceneNumber);
        if (audio) {
          const p = path.join(tmpDir, `scene_${scene.sceneNumber}.${audio.extension}`);
          fs.writeFileSync(p, audio.buffer);
          orderedAudios.push(p);
        }
      }

      if (orderedAudios.length > 0) {
        const concatTxt = path.join(tmpDir, 'concat.txt');
        fs.writeFileSync(
          concatTxt,
          orderedAudios.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n'),
        );

        const narrationPath = path.join(tmpDir, 'narration.wav');
        await execFileAsync(ffmpegPath, [
          '-y',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          concatTxt,
          '-ar',
          '44100',
          '-ac',
          '2',
          narrationPath,
        ]);

        const totalSec = params.compositionProps.scenes.reduce((acc, s) => acc + s.durationSec, 0);
        // Trilha corporativa harmônica suave (acorde Cmaj9 em loop com fade/lowpass) + auto-ducking
        const corporatePadExpr =
          'aevalsrc=0.14*sin(2*PI*130.81*t)+0.10*sin(2*PI*196.00*t)+0.08*sin(2*PI*246.94*t)+0.06*sin(2*PI*293.66*t):s=44100:d=' +
          String(totalSec);
        const filterComplex = params.autoDucking
          ? `[1:a]volume=1.0[voice];[2:a]lowpass=f=720,volume=0.12[bg];[voice][bg]sidechaincompress=threshold=0.02:ratio=6:attack=80:release=450[ducked];[voice][ducked]amix=inputs=2:duration=first:dropout_transition=2[aout]`
          : `[1:a]volume=1.0[aout]`;

        const ffmpegArgs = params.autoDucking
          ? [
              '-y',
              '-i',
              silentVideoPath,
              '-i',
              narrationPath,
              '-f',
              'lavfi',
              '-i',
              corporatePadExpr,
              '-filter_complex',
              filterComplex,
              '-map',
              '0:v:0',
              '-map',
              '[aout]',
              '-c:v',
              'copy',
              '-c:a',
              'aac',
              '-shortest',
              '-movflags',
              '+faststart',
              finalMp4Path,
            ]
          : [
              '-y',
              '-i',
              silentVideoPath,
              '-i',
              narrationPath,
              '-map',
              '0:v:0',
              '-map',
              '1:a:0',
              '-c:v',
              'copy',
              '-c:a',
              'aac',
              '-shortest',
              '-movflags',
              '+faststart',
              finalMp4Path,
            ];

        await execFileAsync(ffmpegPath, ffmpegArgs);
      } else {
        fs.copyFileSync(silentVideoPath, finalMp4Path);
      }

      const mp4Buffer = fs.readFileSync(finalMp4Path);
      const durationSec = Math.round(composition.durationInFrames / composition.fps);

      return {
        mp4Buffer,
        durationSec,
        resolution: `${composition.width}x${composition.height}`,
        fps: composition.fps,
      };
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}
