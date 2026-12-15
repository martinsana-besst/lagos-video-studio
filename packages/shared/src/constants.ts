export const GLOBAL_ROLES = ['ADMIN_LAGOS', 'GESTAO_PROJETOS', 'USER'] as const;
export type GlobalRole = (typeof GLOBAL_ROLES)[number];

export const PROJECT_ROLES = [
  'PROJECT_ADMIN',
  'ANALISTA',
  'APROVADOR',
  'VISUALIZADOR',
  'CLIENTE_VIEW',
] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export const EDITING_MODES = ['PROMPT_ONLY', 'MANUAL_RIC'] as const;
export type EditingMode = (typeof EDITING_MODES)[number];

export const PERIODICITIES = ['MONTHLY', 'WEEKLY', 'QUARTERLY', 'DAILY', 'ON_DEMAND'] as const;
export type Periodicity = (typeof PERIODICITIES)[number];

export const ASPECT_RATIOS = ['16:9', '9:16', '1:1'] as const;
export type AspectRatio = (typeof ASPECT_RATIOS)[number];

export const RENDER_VERSIONS = ['VERSION_A_PPT_VOICE', 'VERSION_B_PPT_AVATAR'] as const;
export type RenderVersion = (typeof RENDER_VERSIONS)[number];

export const AVATAR_PLACEMENTS = ['FULL_VIDEO', 'INTRO_OUTRO_ONLY'] as const;
export type AvatarPlacement = (typeof AVATAR_PLACEMENTS)[number];

export const LIGHT_PRESENCE_MODES = ['AUDIO_WAVE', 'PULSING_LOGO', 'NONE'] as const;
export type LightPresenceMode = (typeof LIGHT_PRESENCE_MODES)[number];

export interface SeriesSlotDefinition {
  slot: number;
  key: 'RESUMO_GERAL' | 'IMPRENSA_ONLINE_REDES' | 'IMPRENSA_OFFLINE' | 'PORTA_VOZ' | 'ALERTAS';
  label: string;
  sectionName: string;
  targetDurationMinSec: number;
  targetDurationMaxSec: number;
}

export const FEBRABAN_WEEKLY_SERIES_SLOTS: SeriesSlotDefinition[] = [
  {
    slot: 1,
    key: 'RESUMO_GERAL',
    label: 'Vídeo 1 · Resumo Geral',
    sectionName: 'Síntese Geral + Comparativo Histórico',
    targetDurationMinSec: 120,
    targetDurationMaxSec: 210,
  },
  {
    slot: 2,
    key: 'IMPRENSA_ONLINE_REDES',
    label: 'Vídeo 2 · Imprensa Online e Redes',
    sectionName: 'Reputação Febraban - Imprensa Online e Redes Sociais',
    targetDurationMinSec: 60,
    targetDurationMaxSec: 120,
  },
  {
    slot: 3,
    key: 'IMPRENSA_OFFLINE',
    label: 'Vídeo 3 · Imprensa Offline',
    sectionName: 'Reputação Febraban - Imprensa Offline',
    targetDurationMinSec: 60,
    targetDurationMaxSec: 120,
  },
  {
    slot: 4,
    key: 'PORTA_VOZ',
    label: 'Vídeo 4 · Porta-voz (Leandro Vilain)',
    sectionName: 'Reputação Leandro Vilain',
    targetDurationMinSec: 60,
    targetDurationMaxSec: 120,
  },
  {
    slot: 5,
    key: 'ALERTAS',
    label: 'Vídeo 5 · Alertas',
    sectionName: 'Reputação Alertas',
    targetDurationMinSec: 60,
    targetDurationMaxSec: 120,
  },
];

export const DAYS_OF_WEEK = [
  { day: 1, key: 'segunda', label: 'Segunda-feira', short: 'Seg' },
  { day: 2, key: 'terca', label: 'Terça-feira', short: 'Ter' },
  { day: 3, key: 'quarta', label: 'Quarta-feira', short: 'Qua' },
  { day: 4, key: 'quinta', label: 'Quinta-feira', short: 'Qui' },
  { day: 5, key: 'sexta', label: 'Sexta-feira', short: 'Sex' },
  { day: 6, key: 'sabado', label: 'Sábado', short: 'Sáb' },
  { day: 7, key: 'domingo', label: 'Domingo', short: 'Dom' },
] as const;

export const INCOMPLETE_POLICIES = ['WARN_AND_CONFIRM', 'STRICT_BLOCK'] as const;
export type IncompletePeriodPolicy = (typeof INCOMPLETE_POLICIES)[number];

export const INPUT_MODES = ['FLEXIBLE', 'PDF_ONLY', 'SHEET_ONLY', 'HYBRID_REQUIRED'] as const;
export type InputMode = (typeof INPUT_MODES)[number];

export const SPREADSHEET_SOURCE_TYPES = ['XLSX', 'CSV', 'GOOGLE_SHEETS'] as const;
export type SpreadsheetSourceType = (typeof SPREADSHEET_SOURCE_TYPES)[number];

export const VISUAL_STYLES = ['INSTITUCIONAL', 'DOCUMENTAL', 'MINIMALISTA'] as const;
export type VisualStyle = (typeof VISUAL_STYLES)[number];

export const AVATAR_MODES = ['NONE', 'CARTOON_ANIME', 'HEYGEN_REALISTIC'] as const;
export type AvatarMode = (typeof AVATAR_MODES)[number];

export const OUTPUT_FORMATS = ['VIDEO', 'MOTION', 'POST', 'CAROUSEL', 'AUDIO'] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export const PROJECT_STATUSES = ['ACTIVE', 'SETUP_PENDING', 'ARCHIVED'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const COST_PROVIDERS = ['AI_LLM', 'ELEVENLABS', 'HEYGEN', 'RENDERING'] as const;
export type CostProvider = (typeof COST_PROVIDERS)[number];

export const SCHEDULE_STATUSES = ['ACTIVE', 'PAUSED'] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];

export const BATCH_STATUSES = ['PENDING', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED'] as const;
export type BatchStatus = (typeof BATCH_STATUSES)[number];

export const PRODUCTION_STATUSES = [
  'DRAFT_UPLOAD',
  'ANALYZED',
  'VALIDATED',
  'SCRIPT_DRAFT',
  'SCRIPT_APPROVED',
  'RENDER_QUEUED',
  'RENDERING',
  'PREVIEW_READY',
  'FINAL_APPROVED',
  'EXPORTED',
] as const;
export type ProductionStatus = (typeof PRODUCTION_STATUSES)[number];

export const RENDER_JOB_STATUSES = [
  'QUEUED',
  'GENERATING_AUDIO',
  'MIXING_FFMPEG',
  'RENDERING_VIDEO',
  'COMPLETED',
  'FAILED',
] as const;
export type RenderJobStatus = (typeof RENDER_JOB_STATUSES)[number];

export const SCENE_TYPES = [
  'COVER',
  'EXECUTIVE_SUMMARY',
  'CHANNEL_COMPARISON',
  'SENTIMENT',
  'CRITICAL_ALERTS',
  'TRENDS_COMPARISON',
  'RADAR_METRICS',
  'RANKING_CLOSING',
  'TEMPORAL_BARS',
  'WEEKLY_DAILY_CARDS',
  'RISKS_OPPORTUNITIES',
  'NARRATIVE_RADAR',
] as const;
export type SceneType = (typeof SCENE_TYPES)[number];

export interface VoiceOption {
  voiceId: string;
  label: string;
  labelEn: string;
  accent: string;
  gender: 'F' | 'M';
  tone: string;
  toneEn: string;
  neuralVoiceName: string;
}

export const ELEVENLABS_PTBR_VOICES: VoiceOption[] = [
  {
    voiceId: 'onwK4e9ZLuTAKqWW03F9',
    label: 'Voz Executiva Masculina (PT-BR)',
    labelEn: 'Executive Male Voice (PT-BR)',
    accent: 'Sudeste (Neutro)',
    gender: 'M',
    tone: 'Jornalístico / Institucional',
    toneEn: 'Journalistic / Institutional',
    neuralVoiceName: 'pt-BR-AntonioNeural',
  },
  {
    voiceId: 'EXAVITQu4vr4xnSDxMaL',
    label: 'Voz Executiva Feminina (PT-BR)',
    labelEn: 'Executive Female Voice (PT-BR)',
    accent: 'Sudeste (Neutro)',
    gender: 'F',
    tone: 'Claro / Corporativo',
    toneEn: 'Clear / Corporate',
    neuralVoiceName: 'pt-BR-FranciscaNeural',
  },
  {
    voiceId: 'TX3LPaxmHKxFdv7VOQHJ',
    label: 'Voz Dinâmica / Jovem (PT-BR)',
    labelEn: 'Dynamic / Young Voice (PT-BR)',
    accent: 'Dinâmico',
    gender: 'M',
    tone: 'Conteúdos internos e redes sociais',
    toneEn: 'Internal content & social media',
    neuralVoiceName: 'pt-BR-FabioNeural',
  },
  {
    voiceId: 'XB0fDUnXU5powFXDhCwa',
    label: 'Voz Regional / Sotaque (PT-BR)',
    labelEn: 'Regional / Accented Voice (PT-BR)',
    accent: 'Regional / Nordeste',
    gender: 'F',
    tone: 'Regional configurável (ex.: Sergipe)',
    toneEn: 'Configurable regional tone',
    neuralVoiceName: 'pt-BR-BrendaNeural',
  },
];

export const DEFAULT_LAGOS_BRAND = {
  brandName: 'LAGOS',
  subtitle: 'LAGOS DATA INTELLIGENCE',
  primaryColor: '#252375',
  accentColor: '#00DCEE',
  highlightColor: '#FF005A',
  positiveColor: '#00F39A',
  mutedColor: '#AFAFAF',
  footerSignature: 'Identidade Lagos aplicada · Estúdio de Vídeos Automatizados',
};

export const DEFAULT_PTBR_PRONUNCIATION_DICTIONARY: Record<string, string> = {
  NSS: 'êne ésse ésse',
  SoV: 'share of voice',
  'p.p.': 'pontos percentuais',
  FEBRABAN: 'Febraban',
};

/**
 * Expande siglas técnicas e percentuais para pronúncia natural em PT-BR sem alterar dígitos numéricos.
 */
export function applyPtBrPronunciation(text: string, customGlossary?: string[]): string {
  let out = text;

  const dictionary: Array<[string, string]> = Object.entries(DEFAULT_PTBR_PRONUNCIATION_DICTIONARY);
  if (customGlossary && customGlossary.length > 0) {
    for (const entry of customGlossary) {
      const sepIdx = entry.includes('=') ? entry.indexOf('=') : entry.indexOf(':');
      if (sepIdx > 0) {
        const term = entry.slice(0, sepIdx).trim();
        const spoken = entry.slice(sepIdx + 1).trim();
        if (term && spoken) dictionary.push([term, spoken]);
      }
    }
  }

  // Percentuais: "12,5%" -> "12,5 por cento"
  out = out.replace(/(\d(?:[\d.,]*))\s*%/g, '$1 por cento');

  for (const [term, spoken] of dictionary) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = term.endsWith('.')
      ? new RegExp(`(?<![A-Za-zÀ-ÿ])${escaped}`, 'gi')
      : new RegExp(`\\b${escaped}\\b`, 'gi');
    out = out.replace(regex, spoken);
  }

  return out;
}

export const SPEECH_RATE_MIN = 0.75;
export const SPEECH_RATE_MAX = 1.5;
export const SPEECH_RATE_STEP = 0.05;
export const DEFAULT_SPEECH_RATE = 1.0;

export const SPEECH_RATE_PRESETS = [
  { value: 0.75, label: '0.75x', hintPt: 'Mais pausado', hintEn: 'Slower pace' },
  { value: 0.9, label: '0.9x', hintPt: 'Calmo', hintEn: 'Calm' },
  { value: 1.0, label: '1.0x', hintPt: 'Normal', hintEn: 'Normal' },
  { value: 1.1, label: '1.1x', hintPt: 'Fluido', hintEn: 'Fluid' },
  { value: 1.25, label: '1.25x', hintPt: 'Dinâmico', hintEn: 'Dynamic' },
  { value: 1.5, label: '1.5x', hintPt: 'Rápido', hintEn: 'Fast' },
] as const;

export function clampSpeechRate(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_SPEECH_RATE;
  }
  const clamped = Math.min(SPEECH_RATE_MAX, Math.max(SPEECH_RATE_MIN, value));
  return Number(clamped.toFixed(2));
}

export function computeEffectiveSceneDurationSec(
  baseDurationSec: number,
  globalRate: number,
  sceneRate?: number | null,
): number {
  const effectiveRate = clampSpeechRate(
    sceneRate !== null && sceneRate !== undefined ? sceneRate : globalRate,
  );
  const safeBase = Math.max(1.5, Number.isFinite(baseDurationSec) ? baseDurationSec : 5);
  return Number(Math.max(1.5, safeBase / effectiveRate).toFixed(1));
}
