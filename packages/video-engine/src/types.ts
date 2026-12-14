import type {
  AspectRatio,
  AvatarMode,
  AvatarPlacement,
  BrandKit,
  LightPresenceMode,
  OutputFormat,
  Periodicity,
  RenderVersion,
  ScriptScene,
  VisualStyle,
} from '@lagos/shared';

export interface WordTimestamp {
  word: string;
  startSec: number;
  endSec: number;
}

export interface SceneAudioPayload {
  sceneNumber: number;
  audioUrl?: string;
  wordTimestamps: WordTimestamp[];
}

export interface VideoCompositionProps {
  projectName: string;
  clientName: string;
  productionTitle: string;
  referencePeriod: string;
  periodicity?: Periodicity;
  outputFormat?: OutputFormat;
  aspectRatio?: AspectRatio;
  renderVersion?: RenderVersion;
  visualStyle: VisualStyle;
  avatarMode?: AvatarMode;
  avatarPlacement?: AvatarPlacement;
  lightPresenceMode?: LightPresenceMode;
  heygenAvatarId?: string | null;
  heygenVideoUrl?: string | null;
  brandKit: BrandKit;
  scenes: ScriptScene[];
  sceneAudios?: SceneAudioPayload[];
  showCaptions?: boolean;
}

export const VIDEO_FPS = 30;
export const VIDEO_WIDTH = 1920;
export const VIDEO_HEIGHT = 1080;

export function getAspectDimensions(aspectRatio: AspectRatio = '16:9'): {
  width: number;
  height: number;
} {
  if (aspectRatio === '9:16') {
    return { width: 1080, height: 1920 };
  }
  if (aspectRatio === '1:1') {
    return { width: 1080, height: 1080 };
  }
  return { width: 1920, height: 1080 };
}

export function getStylePalette(style: VisualStyle, brandKit: BrandKit) {
  if (style === 'MINIMALISTA') {
    return {
      bgPrimary: '#F8FAFC',
      bgSecondary: '#EEF2FF',
      cardBg: '#FFFFFF',
      textPrimary: '#0F172A',
      textMuted: '#475569',
      accent: brandKit.primaryColor || '#252375',
      highlight: brandKit.accentColor || '#00DCEE',
      magenta: '#FF005A',
      positive: '#00F39A',
      muted: '#AFAFAF',
      isLight: true,
    };
  }
  if (style === 'DOCUMENTAL') {
    return {
      bgPrimary: '#0B1120',
      bgSecondary: '#1E293B',
      cardBg: 'rgba(15, 23, 42, 0.85)',
      textPrimary: '#F8FAFC',
      textMuted: '#CBD5E1',
      accent: brandKit.accentColor || '#00DCEE',
      highlight: '#FF005A',
      magenta: '#FF005A',
      positive: '#00F39A',
      muted: '#AFAFAF',
      isLight: false,
    };
  }
  // INSTITUCIONAL (Padrão Oficial RNF-01 Lagos Data Intelligence)
  return {
    bgPrimary: brandKit.primaryColor || '#252375',
    bgSecondary: '#16144D',
    cardBg: 'rgba(255, 255, 255, 0.08)',
    textPrimary: '#FFFFFF',
    textMuted: '#AFAFAF',
    accent: brandKit.accentColor || '#00DCEE',
    highlight: '#FF005A',
    magenta: '#FF005A',
    positive: '#00F39A',
    muted: '#AFAFAF',
    isLight: false,
  };
}
