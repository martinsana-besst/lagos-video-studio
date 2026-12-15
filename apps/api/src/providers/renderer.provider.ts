/**
 * Provedor de renderização de vídeo do backend da plataforma Lagos.
 * Implementa `RemotionFfmpegRendererProvider` (empacotamento Remotion, renderização de quadros,
 * codificação H.264 e mixagem de narração com trilha corporativa e auto-ducking via FFmpeg)
 * e `SimulatorVideoRendererProvider` para ambientes serverless/simulação sem Chromium/FFmpeg.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { getAspectDimensions, type VideoCompositionProps } from '@lagos/video-engine';
import { REPO_ROOT } from '../config.js';

const execFileAsync = promisify(execFile);

/**
 * Parâmetros necessários para renderizar uma produção em vídeo MP4.
 */
export interface RenderVideoParams {
  compositionProps: VideoCompositionProps;
  sceneAudioBuffers: Array<{
    sceneNumber: number;
    extension: 'mp3' | 'wav';
    buffer: Buffer;
    targetDurationSec?: number;
  }>;
  autoDucking: boolean;
  onProgress?: (pct: number, stageMessage: string) => Promise<void>;
}

/**
 * Resultado binário e metadados técnicos do vídeo MP4 renderizado.
 */
export interface RenderedVideoResult {
  mp4Buffer: Buffer;
  durationSec: number;
  resolution: string;
  fps: number;
}

/**
 * Contrato comum para motores de renderização de vídeo (real via Remotion/FFmpeg ou simulador).
 */
export interface VideoRendererProvider {
  renderMonthlyVideo(params: RenderVideoParams): Promise<RenderedVideoResult>;
}

/**
 * Renderizador simulado leve utilizado no Netlify ou quando `RENDER_MODE=simulator`,
 * gerando um contêiner MP4 mínimo válido com metadados de co-branding sem acionar Chromium.
 */
export class SimulatorVideoRendererProvider implements VideoRendererProvider {
  /**
   * Simula o progresso e retorna um buffer MP4 mínimo contendo metadados da composição.
   */
  async renderMonthlyVideo(params: RenderVideoParams): Promise<RenderedVideoResult> {
    await params.onProgress?.(35, 'Simulador Netlify: empacotando composição co-branded');
    const dims = getAspectDimensions(params.compositionProps.aspectRatio);
    const durationSec = Math.max(
      1,
      Math.round(params.compositionProps.scenes.reduce((acc, s) => acc + s.durationSec, 0)),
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

/**
 * Renderizador oficial baseado em Remotion + `ffmpeg-static`.
 * Renderiza a composição visual co-branded e realiza a mixagem final de áudio por cena
 * com suporte a trilha sonora harmônica e auto-ducking (`sidechaincompress`).
 */
export class RemotionFfmpegRendererProvider implements VideoRendererProvider {
  private bundleServeUrlPromise: Promise<string> | null = null;

  constructor(private readonly chromeExecutablePath: string | null) {}

  /**
   * Realiza e memoriza o bundle Webpack do pacote `@lagos/video-engine` para reutilização entre jobs.
   */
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

  /**
   * Resolve e valida o caminho do binário `ffmpeg-static` instalado no ambiente.
   */
  private async getFfmpegPath(): Promise<string> {
    const mod = await import('ffmpeg-static');
    const bin = (mod.default ?? mod) as unknown as string | null;
    if (!bin || !fs.existsSync(bin)) {
      throw new Error('Binário ffmpeg-static não encontrado no ambiente.');
    }
    return bin;
  }

  /**
   * Retorna o caminho do executável Chrome/Chromium configurado caso exista em disco.
   */
  private resolveBrowserExecutable(): string | undefined {
    if (this.chromeExecutablePath && fs.existsSync(this.chromeExecutablePath)) {
      return this.chromeExecutablePath;
    }
    return undefined;
  }

  /**
   * Renderiza os quadros JPEG via `renderFrames` do Remotion e codifica o vídeo silencioso
   * usando `ffmpeg-static` (evita falhas do compositor embutido no Windows).
   */
  private async renderSilentVideoWithFramesAndFfmpegStatic(args: {
    tmpDir: string;
    ffmpegPath: string;
    serveUrl: string;
    composition: Awaited<ReturnType<typeof import('@remotion/renderer')['selectComposition']>>;
    inputProps: Record<string, unknown>;
    browserExecutable?: string;
    silentVideoPath: string;
    onProgress?: (pct: number, stageMessage: string) => Promise<void>;
  }): Promise<void> {
    const { renderFrames } = await import('@remotion/renderer');
    const framesDir = path.join(args.tmpDir, 'frames');
    fs.mkdirSync(framesDir, { recursive: true });

    const totalFrames = Math.max(1, args.composition.durationInFrames);
    const workerConcurrency = Math.min(8, Math.max(4, Math.floor(os.cpus().length * 0.65)));
    let lastReportedPct = 55;

    await renderFrames({
      composition: args.composition,
      serveUrl: args.serveUrl,
      outputDir: framesDir,
      inputProps: args.inputProps,
      imageFormat: 'jpeg',
      jpegQuality: 82,
      browserExecutable: args.browserExecutable,
      concurrency: workerConcurrency,
      muted: true,
      onStart: () => {},
      onFrameUpdate: (renderedFrames) => {
        const pct = Math.min(82, 55 + Math.round((renderedFrames / totalFrames) * 26));
        if (pct > lastReportedPct) {
          lastReportedPct = pct;
          void args.onProgress?.(
            pct,
            `Renderizando quadros (${Math.round((renderedFrames / totalFrames) * 100)}%)`,
          );
        }
      },
    });

    const files = fs
      .readdirSync(framesDir)
      .filter((f) => /^element-\d+\.jpe?g$/i.test(f))
      .sort();
    if (files.length === 0) {
      throw new Error('Nenhum quadro renderizado pelo Remotion em framesDir.');
    }

    const firstMatch = files[0].match(/^element-(\d+)\.(jpe?g)$/i)!;
    const digits = firstMatch[1].length;
    const ext = firstMatch[2];
    const patternName =
      digits > 1 && firstMatch[1].startsWith('0')
        ? `element-%0${digits}d.${ext}`
        : `element-%d.${ext}`;
    const framePattern = path.join(framesDir, patternName);

    await args.onProgress?.(84, 'Codificando vídeo H.264 com ffmpeg-static');
    await execFileAsync(args.ffmpegPath, [
      '-y',
      '-framerate',
      String(args.composition.fps),
      '-start_number',
      '0',
      '-i',
      framePattern,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-preset',
      'ultrafast',
      '-crf',
      '21',
      '-movflags',
      '+faststart',
      args.silentVideoPath,
    ]);
  }

  /**
   * Executa o pipeline completo de renderização: bundle Remotion, vídeo silencioso,
   * alinhamento de áudios por cena, síntese de trilha de fundo e mixagem final com FFmpeg.
   */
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
        // O áudio é mixado separadamente com FFmpeg após a renderização dos quadros para garantir auto-ducking confiável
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

      if (process.platform === 'win32') {
        // O ffmpeg.exe embutido em @remotion/compositor-win32-x64-msvc pode encerrar com 0xC0000005 no Windows;
        // renderizamos os quadros com Remotion e codificamos diretamente com ffmpeg-static.
        await this.renderSilentVideoWithFramesAndFfmpegStatic({
          tmpDir,
          ffmpegPath,
          serveUrl,
          composition,
          inputProps: inputProps as unknown as Record<string, unknown>,
          browserExecutable,
          silentVideoPath,
          onProgress: params.onProgress,
        });
      } else {
        try {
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
        } catch (renderErr) {
          const msg = renderErr instanceof Error ? renderErr.message : String(renderErr);
          if (/EPIPE|FFmpeg quit/i.test(msg)) {
            await this.renderSilentVideoWithFramesAndFfmpegStatic({
              tmpDir,
              ffmpegPath,
              serveUrl,
              composition,
              inputProps: inputProps as unknown as Record<string, unknown>,
              browserExecutable,
              silentVideoPath,
              onProgress: params.onProgress,
            });
          } else {
            throw renderErr;
          }
        }
      }

      await params.onProgress?.(88, 'Mixando narração PT-BR e trilha sonora via FFmpeg');
      const finalMp4Path = path.join(tmpDir, 'final.mp4');

      // Alinha cada cena exatamente à sua duração (narração + 0.5s de respiro) antes de concatenar
      const alignedAudios: string[] = [];
      for (const scene of params.compositionProps.scenes) {
        const audio = params.sceneAudioBuffers.find((a) => a.sceneNumber === scene.sceneNumber);
        const sceneTargetSec = Math.max(1, Number((audio?.targetDurationSec ?? scene.durationSec).toFixed(2)));
        const alignedPath = path.join(tmpDir, `aligned_scene_${scene.sceneNumber}.wav`);

        if (audio && audio.buffer.length > 0) {
          const rawPath = path.join(tmpDir, `raw_scene_${scene.sceneNumber}.${audio.extension}`);
          fs.writeFileSync(rawPath, audio.buffer);
          await execFileAsync(ffmpegPath, [
            '-y',
            '-i',
            rawPath,
            '-af',
            `aresample=44100,apad,atrim=0:${sceneTargetSec}`,
            '-ar',
            '44100',
            '-ac',
            '2',
            '-c:a',
            'pcm_s16le',
            alignedPath,
          ]);
        } else {
          await execFileAsync(ffmpegPath, [
            '-y',
            '-f',
            'lavfi',
            '-i',
            `anullsrc=r=44100:cl=stereo:d=${sceneTargetSec}`,
            '-c:a',
            'pcm_s16le',
            alignedPath,
          ]);
        }
        alignedAudios.push(alignedPath);
      }

      if (alignedAudios.length > 0) {
        const concatTxt = path.join(tmpDir, 'concat.txt');
        fs.writeFileSync(
          concatTxt,
          alignedAudios.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n'),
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
          '-c:a',
          'pcm_s16le',
          narrationPath,
        ]);

        const totalSec = Math.max(
          4,
          Number(
            (
              composition.durationInFrames / composition.fps ||
              params.compositionProps.scenes.reduce((acc, s) => acc + s.durationSec, 0)
            ).toFixed(2),
          ),
        );
        const fadeOutStart = Math.max(0.5, Number((totalSec - 1.8).toFixed(2)));

        // Trilha corporativa/ambient harmônica suave em loop com fade-in/fade-out automático e volume 0.12
        const corporatePadExpr =
          'aevalsrc=0.18*sin(2*PI*130.81*t)+0.13*sin(2*PI*196.00*t)+0.10*sin(2*PI*246.94*t)+0.08*sin(2*PI*293.66*t)*(0.85+0.15*sin(2*PI*0.25*t)):s=44100:d=' +
          String(totalSec);

        const filterComplex = params.autoDucking
          ? `[1:a]volume=1.15,asplit=2[voice_mix][voice_sc];` +
            `[2:a]aformat=channel_layouts=stereo,lowpass=f=850,volume=0.12,afade=t=in:st=0:d=1.2,afade=t=out:st=${fadeOutStart}:d=1.8[bg];` +
            `[bg][voice_sc]sidechaincompress=threshold=0.025:ratio=4:attack=60:release=400[bg_ducked];` +
            `[voice_mix][bg_ducked]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,alimiter=limit=0.95[aout]`
          : `[1:a]volume=1.15[voice_mix];` +
            `[2:a]aformat=channel_layouts=stereo,lowpass=f=850,volume=0.12,afade=t=in:st=0:d=1.2,afade=t=out:st=${fadeOutStart}:d=1.8[bg];` +
            `[voice_mix][bg]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,alimiter=limit=0.95[aout]`;

        const ffmpegArgs = [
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
          '-b:a',
          '192k',
          '-ar',
          '44100',
          '-ac',
          '2',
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
