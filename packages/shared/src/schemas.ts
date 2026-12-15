/**
 * @file Schemas de validação Zod e tipos inferidos para contratos de API do Estúdio de Vídeos Automatizados Lagos.
 * Valida payloads de autenticação, BrandKit (com trava de co-branding), projetos, produções,
 * planilhas, roteiros de cenas, controle de `speechRate`, renderização, aprovação final e séries semanais.
 */
import { z } from 'zod';
import {
  ASPECT_RATIOS,
  AVATAR_MODES,
  AVATAR_PLACEMENTS,
  EDITING_MODES,
  GLOBAL_ROLES,
  INCOMPLETE_POLICIES,
  INPUT_MODES,
  LIGHT_PRESENCE_MODES,
  OUTPUT_FORMATS,
  PERIODICITIES,
  PROJECT_ROLES,
  PROJECT_STATUSES,
  RENDER_VERSIONS,
  SCENE_TYPES,
  SCHEDULE_STATUSES,
  VISUAL_STYLES,
} from './constants.js';

/** Schema de credenciais para autenticação na API. */
export const LoginSchema = z.object({
  email: z.string().email('E-mail inválido'),
  password: z.string().min(4, 'Senha obrigatória'),
});

/** Schema de atualização das configurações globais da pasta de exportação no Google Drive. */
export const SystemSettingsUpdateSchema = z.object({
  driveExportFolderId: z.string().min(3, 'ID da pasta no Drive obrigatório'),
  driveExportFolderName: z.string().min(2).max(120).default('Pasta Única Lagos - Vídeos Gerados'),
});

/**
 * Schema do kit de identidade visual do cliente.
 * Mantém `coBrandingEnforced: z.literal(true)` para impedir desativação da marca dupla (RF-P08).
 */
export const BrandKitSchema = z.object({
  clientLogoText: z.string().min(2).max(60),
  primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  secondaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  backgroundColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  headingFont: z.string().min(2).max(60),
  bodyFont: z.string().min(2).max(60),
  footerText: z.string().min(2).max(140),
  coBrandingEnforced: z.literal(true).default(true),
});
/** Tipo TypeScript inferido a partir de `BrandKitSchema`. */
export type BrandKit = z.infer<typeof BrandKitSchema>;

/** Schema de configuração de voz, glossário de pronúncia e ducking automático de trilha. */
export const VoiceConfigSchema = z.object({
  voiceId: z.string().min(3),
  voiceName: z.string().min(2),
  accent: z.string().min(2),
  gender: z.enum(['F', 'M']),
  stability: z.number().min(0).max(1).default(0.55),
  similarityBoost: z.number().min(0).max(1).default(0.8),
  glossary: z.array(z.string().min(1)).default([]),
  autoDucking: z.boolean().default(true),
});
/** Tipo TypeScript inferido a partir de `VoiceConfigSchema`. */
export type VoiceConfig = z.infer<typeof VoiceConfigSchema>;

/** Schema de regra de validação de integridade dos dados de entrada antes do roteiro. */
export const ValidationRuleConfigSchema = z.object({
  code: z.enum([
    'REQUIRED_PERIOD',
    'SENTIMENT_SUM_100',
    'MIN_INDICATORS_COUNT',
    'SOURCE_TRACEABILITY',
    'WEEKLY_7_DAYS_COMPLETE',
    'QUARTERLY_3_MONTHS_COMPLETE',
    'ALERTS_VILAIN_LTE_FEBRABAN',
    'ALERTS_FEBRABAN_LTE_TOTAL',
    'OFFLINE_MEDIA_SUM_MATCH',
    'SEPARATE_SENTIMENT_BASES',
  ]),
  label: z.string().min(2),
  enabled: z.boolean().default(true),
  severity: z.enum(['BLOCKING', 'WARNING']).default('BLOCKING'),
  minCount: z.number().int().positive().optional(),
});
/** Tipo TypeScript inferido a partir de `ValidationRuleConfigSchema`. */
export type ValidationRuleConfig = z.infer<typeof ValidationRuleConfigSchema>;

/** Schema de criação de projeto no estúdio. */
export const CreateProjectSchema = z.object({
  slug: z
    .string()
    .min(2)
    .max(50)
    .regex(/^[a-z0-9-]+$/, 'Use apenas letras minúsculas, números e hífen'),
  name: z.string().min(2).max(100),
  clientName: z.string().min(2).max(100),
  categoryLabel: z.string().min(2).max(80).default('RELATÓRIOS EXECUTIVOS'),
  description: z.string().min(2).max(240).default('Relatório automatizado'),
  isInternal: z.boolean().default(false),
  status: z.enum(PROJECT_STATUSES).default('ACTIVE'),
  clientDriveFolderId: z.string().max(120).nullable().optional(),
  brandKitId: z.string().uuid().optional(),
  templateId: z.string().uuid().optional(),
  brandKit: BrandKitSchema.optional(),
  allowedFormats: z.array(z.enum(OUTPUT_FORMATS)).min(1).default(['VIDEO']),
  defaultFormat: z.enum(OUTPUT_FORMATS).default('VIDEO'),
  allowedStyles: z.array(z.enum(VISUAL_STYLES)).min(1).default(['INSTITUCIONAL']),
  defaultStyle: z.enum(VISUAL_STYLES).default('INSTITUCIONAL'),
  enabledPeriodicities: z.array(z.enum(PERIODICITIES)).min(1).default(['MONTHLY']),
  defaultPeriodicity: z.enum(PERIODICITIES).default('MONTHLY'),
  pendingFields: z.array(z.string().min(1)).default([]),
});

/** Schema de atualização parcial dos metadados cadastrais de um projeto. */
export const UpdateProjectMetaSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  clientName: z.string().min(2).max(100).optional(),
  categoryLabel: z.string().min(2).max(80).optional(),
  description: z.string().min(2).max(240).optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  clientDriveFolderId: z.string().max(120).nullable().optional(),
  pendingFields: z.array(z.string().min(1)).optional(),
});

/** Schema de atualização completa da configuração operacional, voz, avatar e regras de um projeto. */
export const ProjectConfigUpdateSchema = z.object({
  brandKit: BrandKitSchema,
  enabledPeriodicities: z.array(z.enum(PERIODICITIES)).min(1),
  defaultPeriodicity: z.enum(PERIODICITIES),
  allowedStyles: z.array(z.enum(VISUAL_STYLES)).min(1),
  defaultStyle: z.enum(VISUAL_STYLES),
  allowedFormats: z.array(z.enum(OUTPUT_FORMATS)).min(1).default(['VIDEO']),
  defaultFormat: z.enum(OUTPUT_FORMATS).default('VIDEO'),
  defaultAspectRatio: z.enum(ASPECT_RATIOS).default('16:9'),
  voiceConfig: VoiceConfigSchema,
  validationRules: z.array(ValidationRuleConfigSchema).min(1),
  avatarEnabled: z.boolean().default(false),
  allowInternalCartoonAvatar: z.boolean().default(false),
  allowHeygenRealistic: z.boolean().default(false),
  heygenAvatarId: z.string().max(120).nullable().optional(),
  editingMode: z.enum(EDITING_MODES).default('PROMPT_ONLY'),
  ricModePaused: z.boolean().default(true),
  clientDirectLoginEnabled: z.boolean().default(false),
  incompletePeriodPolicy: z.enum(INCOMPLETE_POLICIES).default('WARN_AND_CONFIRM'),
  brandKitId: z.string().uuid().nullable().optional(),
  templateId: z.string().uuid().nullable().optional(),
});

/** Schema para atribuição de papel a um membro dentro de um projeto. */
export const AssignMemberSchema = z.object({
  userId: z.string().uuid(),
  role: z.enum(PROJECT_ROLES),
});

/** Schema de abertura de uma nova produção (vídeo ou peça) vinculada a um período. */
export const CreateProductionSchema = z.object({
  title: z.string().min(3).max(140),
  periodicity: z.enum(PERIODICITIES).default('MONTHLY'),
  outputFormat: z.enum(OUTPUT_FORMATS).optional(),
  referencePeriod: z.string().min(3).max(60),
  periodStart: z.string().optional(),
  periodEnd: z.string().optional(),
  selectedStyle: z.enum(VISUAL_STYLES).optional(),
});

/** Schema do corpo de requisição para geração de roteiro, incluindo confirmações de alerta. */
export const GenerateScriptBodySchema = z.object({
  confirmIncomplete: z.boolean().optional(),
  justification: z.string().max(500).optional(),
  acknowledgeSpreadsheetWarnings: z.boolean().optional(),
});

/** Schema para vincular 1 a 3 produções mensais como fontes de um consolidado trimestral. */
export const LinkQuarterlySourcesSchema = z.object({
  sources: z
    .array(
      z.object({
        monthSlot: z.number().int().min(1).max(3),
        sourceProductionId: z.string().uuid(),
        monthLabel: z.string().min(2).max(60),
      }),
    )
    .min(1)
    .max(3),
});

/** Schema de mapeamento de colunas e política de fórmulas para ingestão de planilhas. */
export const SpreadsheetMappingSchema = z.object({
  inputMode: z.enum(INPUT_MODES).default('FLEXIBLE'),
  sheetName: z.string().min(1).default('Indicadores'),
  columns: z.object({
    indicator: z.string().min(1).default('Indicador'),
    value: z.string().min(1).default('Valor'),
    delta: z.string().min(1).default('Variacao'),
    category: z.string().min(1).default('Categoria'),
    period: z.string().min(1).default('Periodo'),
    date: z.string().min(1).default('Data'),
  }),
  requiredIndicators: z.array(z.string().min(1)).default(['Volume de menções']),
  formulaPolicy: z
    .enum(['USE_CALCULATED_WITH_WARNING', 'REJECT_FORMULAS'])
    .default('USE_CALCULATED_WITH_WARNING'),
});
/** Tipo TypeScript inferido a partir de `SpreadsheetMappingSchema`. */
export type SpreadsheetMapping = z.infer<typeof SpreadsheetMappingSchema>;

/** Schema de criação de conexão persistente com uma planilha do Google Sheets. */
export const SheetConnectionCreateSchema = z.object({
  spreadsheetIdOrUrl: z.string().min(5),
  label: z.string().min(2).max(120),
  tabName: z.string().min(1).max(80).default('Indicadores'),
});

/** Schema de importação sob demanda a partir de uma conexão salva ou URL do Google Sheets. */
export const ImportGoogleSheetSchema = z.object({
  connectionId: z.string().uuid().optional(),
  spreadsheetUrl: z.string().min(3).optional(),
  dayOfWeek: z.number().int().min(1).max(7).optional(),
});

/** Schema para solicitar ajustes no roteiro via instrução em linguagem natural (prompt). */
export const PromptEditSchema = z.object({
  prompt: z.string().min(4, 'Descreva a alteração desejada no prompt').max(1200),
  targetSceneNumber: z.number().int().min(1).max(20).optional(),
});

/** Schema de enfileiramento de renderização (voz, estilo, avatar e velocidade `speechRate`). */
export const EnqueueRenderSchema = z.object({
  voiceId: z.string().min(3),
  visualStyle: z.enum(VISUAL_STYLES),
  outputFormat: z.enum(OUTPUT_FORMATS).default('VIDEO'),
  aspectRatio: z.enum(ASPECT_RATIOS).default('16:9'),
  renderVersion: z.enum(RENDER_VERSIONS).default('VERSION_A_PPT_VOICE'),
  autoDucking: z.boolean().default(true),
  avatarMode: z.enum(AVATAR_MODES).default('NONE'),
  avatarPlacement: z.enum(AVATAR_PLACEMENTS).default('INTRO_OUTRO_ONLY'),
  lightPresenceMode: z.enum(LIGHT_PRESENCE_MODES).default('AUDIO_WAVE'),
  heygenAvatarId: z.string().max(120).optional(),
  speechRate: z.number().min(0.75).max(1.5).optional(),
});

/** Schema de entrega de um ativo exportado para a pasta do cliente no Google Drive. */
export const DeliverToClientSchema = z.object({
  exportRecordId: z.string().uuid().optional(),
  targetClientFolderId: z.string().min(3).max(120).optional(),
  recipientEmail: z.string().email().optional(),
  notes: z.string().max(500).optional(),
});

/** Schema para cadastro de um BrandKit reutilizável na biblioteca da plataforma. */
export const BrandKitLibraryCreateSchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().max(240).default(''),
  scopeProjectId: z.string().uuid().nullable().optional(),
  brandKit: BrandKitSchema,
});

/** Schema para cadastro de template visual de cenas na biblioteca do estúdio. */
export const TemplateLibraryCreateSchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().max(240).default(''),
  scopeProjectId: z.string().uuid().nullable().optional(),
  visualStyle: z.enum(VISUAL_STYLES).default('INSTITUCIONAL'),
  supportedFormats: z.array(z.enum(OUTPUT_FORMATS)).min(1).default(['VIDEO']),
  defaultScenesCount: z.number().int().min(1).max(20).default(6),
  sceneStructure: z.array(z.record(z.unknown())).default([]),
});

/** Schema de criação de conector externo de dados (REST JSON ou URL CSV). */
export const DataConnectorCreateSchema = z.object({
  name: z.string().min(2).max(100),
  connectorType: z.enum(['REST_JSON', 'CSV_URL']).default('REST_JSON'),
  endpointUrl: z.string().url('URL inválida para conector'),
  authType: z.enum(['NONE', 'BEARER_ENV', 'API_KEY_ENV']).default('NONE'),
  authEnvVar: z
    .string()
    .regex(/^[A-Z0-9_]+$/, 'Informe apenas o nome da variável de ambiente (ex.: CLIENT_API_TOKEN)')
    .optional(),
  headersConfig: z.record(z.string()).default({}),
  autoImportEnabled: z.boolean().default(false),
  cronExpression: z.string().max(60).optional(),
});

/** Schema de criação de agendamento recorrente de produções via expressão cron. */
export const ScheduleCreateSchema = z.object({
  name: z.string().min(2).max(120),
  periodicity: z.enum(PERIODICITIES),
  outputFormat: z.enum(OUTPUT_FORMATS).default('VIDEO'),
  visualStyle: z.enum(VISUAL_STYLES).default('INSTITUCIONAL'),
  cronExpression: z.string().min(3).max(60),
  connectorId: z.string().uuid().nullable().optional(),
  status: z.enum(SCHEDULE_STATUSES).default('ACTIVE'),
});

/** Schema de criação de lote (batch) com até 20 itens de produção simultâneos. */
export const BatchCreateSchema = z.object({
  name: z.string().min(2).max(120),
  items: z
    .array(
      z.object({
        title: z.string().min(3).max(140),
        periodicity: z.enum(PERIODICITIES).default('MONTHLY'),
        outputFormat: z.enum(OUTPUT_FORMATS).default('VIDEO'),
        referencePeriod: z.string().min(2).max(60),
        visualStyle: z.enum(VISUAL_STYLES).optional(),
        sourceText: z.string().optional(),
      }),
    )
    .min(1)
    .max(20),
});

/** Schema de aprovação humana final (RF-V04), exigindo checklist completo de áudio, dados e marca. */
export const ApproveFinalVideoSchema = z.object({
  renderJobId: z.string().uuid(),
  checklist: z.object({
    audioReviewed: z.literal(true, {
      errorMap: () => ({ message: 'Confirme a revisão de áudio antes de aprovar' }),
    }),
    dataVerified: z.literal(true, {
      errorMap: () => ({ message: 'Confirme a revisão de dados antes de aprovar' }),
    }),
    brandVerified: z.literal(true, {
      errorMap: () => ({ message: 'Confirme a identidade visual antes de aprovar' }),
    }),
  }),
  notes: z.string().max(500).optional(),
});

/** Referência a indicador numérica travada na fonte (PDF/planilha) para rastreabilidade em cena. */
export const LockedIndicatorRefSchema = z.object({
  id: z.string(),
  label: z.string(),
  valueText: z.string(),
  deltaText: z.string().nullable().optional(),
  sourcePage: z.number().int().positive(),
  sourceCitationLabel: z.string().optional(),
});
/** Tipo TypeScript inferido a partir de `LockedIndicatorRefSchema`. */
export type LockedIndicatorRef = z.infer<typeof LockedIndicatorRefSchema>;

/** Schema completo de uma cena de roteiro renderizável pelo motor Remotion. */
export const ScriptSceneSchema = z.object({
  sceneNumber: z.number().int().positive(),
  sceneType: z.enum(SCENE_TYPES),
  title: z.string().min(2),
  narrationText: z.string().min(5),
  onScreenTitle: z.string().min(2),
  onScreenSubtitle: z.string().default(''),
  durationSec: z.number().min(2).max(120),
  speechRate: z.number().min(0.75).max(1.5).nullable().optional(),
  sourceCitation: z.string().min(2),
  lockedIndicators: z.array(LockedIndicatorRefSchema).default([]),
  visualData: z.record(z.unknown()).default({}),
});
/** Tipo TypeScript inferido a partir de `ScriptSceneSchema`. */
export type ScriptScene = z.infer<typeof ScriptSceneSchema>;

/** Schema de criação administrativa de usuário na plataforma. */
export const CreateUserSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(6),
  globalRole: z.enum(GLOBAL_ROLES).default('USER'),
});

/** Schema de salvamento de edição manual de cenas do roteiro (Versão RIC). */
export const ManualScriptEditSchema = z.object({
  scenes: z.array(ScriptSceneSchema).min(1).max(20),
  changeSummary: z.string().min(3).max(240).optional(),
  speechRate: z.number().min(0.75).max(1.5).optional(),
});

/** Schema de atualização da velocidade de locução global e por cena (`speechRate`). */
export const UpdateSpeechRateSchema = z.object({
  speechRate: z.number().min(0.75).max(1.5),
  sceneRates: z.record(z.string(), z.number().min(0.75).max(1.5).nullable()).optional(),
});

/** Schema de disparo da geração do pacote de roteiros de uma série semanal (5 vídeos). */
export const GenerateSeriesPackageSchema = z.object({
  seriesTitle: z.string().min(3).max(140).optional(),
  confirmIncomplete: z.boolean().optional(),
  justification: z.string().max(500).optional(),
});

/** Schema de renderização em lote dos vídeos de um pacote de série semanal. */
export const RenderSeriesPackageSchema = z.object({
  voiceId: z.string().min(3),
  visualStyle: z.enum(VISUAL_STYLES),
  outputFormat: z.enum(OUTPUT_FORMATS).default('VIDEO'),
  aspectRatio: z.enum(ASPECT_RATIOS).default('16:9'),
  renderVersion: z.enum(RENDER_VERSIONS).default('VERSION_A_PPT_VOICE'),
  avatarMode: z.enum(AVATAR_MODES).default('NONE'),
  avatarPlacement: z.enum(AVATAR_PLACEMENTS).default('INTRO_OUTRO_ONLY'),
  lightPresenceMode: z.enum(LIGHT_PRESENCE_MODES).default('AUDIO_WAVE'),
  autoDucking: z.boolean().default(true),
  heygenAvatarId: z.string().max(120).optional(),
  speechRate: z.number().min(0.75).max(1.5).optional(),
});

/** Schema de aprovação humana em lote para todos os vídeos de uma série semanal. */
export const BatchApproveSeriesSchema = z.object({
  checklist: ApproveFinalVideoSchema.shape.checklist,
  notes: z.string().max(500).optional(),
});
