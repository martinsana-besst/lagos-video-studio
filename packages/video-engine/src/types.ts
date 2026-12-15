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
  backgroundTrackUrl?: string;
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
      radialGlow: 'rgba(109, 29, 92, 0.08)',
      cardBg: '#FFFFFF',
      textPrimary: '#0F172A',
      textMuted: '#475569',
      accent: brandKit.primaryColor || '#181A6B',
      cyan: '#00D1FF',
      highlight: '#00E5FF',
      magenta: '#FF1E56',
      magentaCard: '#E11D48',
      positive: '#00C4DF',
      muted: '#64748B',
      isLight: true,
    };
  }
  if (style === 'DOCUMENTAL') {
    return {
      bgPrimary: '#0B1120',
      bgSecondary: '#161A4A',
      radialGlow: '#6D1D5C',
      cardBg: 'rgba(15, 23, 42, 0.78)',
      textPrimary: '#FFFFFF',
      textMuted: '#94A3B8',
      accent: '#00E5FF',
      cyan: '#00D1FF',
      highlight: '#FF1E56',
      magenta: '#FF1E56',
      magentaCard: '#E11D48',
      positive: '#00E5FF',
      muted: '#94A3B8',
      isLight: false,
    };
  }
  // INSTITUCIONAL (Padrão Oficial Lagos Data Intelligence – Relatório de Entregas)
  return {
    bgPrimary: '#181A6B',
    bgSecondary: '#201B7A',
    radialGlow: '#6D1D5C',
    cardBg: 'rgba(255, 255, 255, 0.07)',
    textPrimary: '#FFFFFF',
    textMuted: '#94A3B8',
    accent: '#00E5FF',
    cyan: '#00D1FF',
    highlight: '#FF1E56',
    magenta: '#FF1E56',
    magentaCard: '#E11D48',
    positive: '#00E5FF',
    muted: '#94A3B8',
    isLight: false,
  };
}
