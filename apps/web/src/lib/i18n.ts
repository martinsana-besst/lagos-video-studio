/**
 * Dicionários de internacionalização (PT-BR e EN) e formatadores legíveis
 * para códigos de status, ações de auditoria, papéis, formatos, estilos e cenas.
 */

export type Language = 'pt' | 'en';

/** Mapeamento de códigos internos de status do fluxo para rótulos amigáveis. */
export const STATUS_LABELS: Record<string, { pt: string; en: string }> = {
  DRAFT_UPLOAD: { pt: 'Aguardando dados', en: 'Awaiting data' },
  ANALYZED: { pt: 'Dados analisados', en: 'Data analyzed' },
  VALIDATED: { pt: 'Validado', en: 'Validated' },
  VALID: { pt: 'Validado', en: 'Validated' },
  VALID_WITH_WARNINGS: { pt: 'Validado com ressalvas', en: 'Validated with warnings' },
  INVALID_BLOCKED: { pt: 'Com pendências bloqueantes', en: 'Blocked by validation' },
  PENDING: { pt: 'Pendente', en: 'Pending' },
  SCRIPT_DRAFT: { pt: 'Rascunho do roteiro', en: 'Script draft' },
  SCRIPT_APPROVED: { pt: 'Roteiro aprovado', en: 'Script approved' },
  APPROVED: { pt: 'Aprovado', en: 'Approved' },
  SUPERSEDED: { pt: 'Substituído', en: 'Superseded' },
  RENDER_QUEUED: { pt: 'Na fila de produção', en: 'Queued for render' },
  RENDERING: { pt: 'Renderizando vídeo', en: 'Rendering video' },
  PREVIEW_READY: { pt: 'Prévia pronta', en: 'Preview ready' },
  FINAL_APPROVED: { pt: 'Aprovado para entrega', en: 'Final approved' },
  EXPORTED: { pt: 'Exportado no Drive', en: 'Exported to Drive' },
  ACTIVE: { pt: 'Ativo', en: 'Active' },
  SETUP_PENDING: { pt: 'A definir', en: 'Pending setup' },
  ARCHIVED: { pt: 'Arquivado', en: 'Archived' },
  PAUSED: { pt: 'Pausado', en: 'Paused' },
  COMPLETED: { pt: 'Concluído', en: 'Completed' },
  RUNNING: { pt: 'Em execução', en: 'Running' },
  PARTIAL: { pt: 'Parcial', en: 'Partial' },
  FAILED: { pt: 'Falhou', en: 'Failed' },
  PASSED: { pt: 'Aprovado', en: 'Passed' },
  WARNING: { pt: 'Ressalva', en: 'Warning' },
  QUEUED: { pt: 'Na fila', en: 'Queued' },
  GENERATING_AUDIO: { pt: 'Gerando narração', en: 'Generating voiceover' },
  MIXING_FFMPEG: { pt: 'Mixando áudio e trilha', en: 'Mixing audio track' },
  RENDERING_VIDEO: { pt: 'Renderizando cenas', en: 'Rendering scenes' },
  IN_COMPANY_FOLDER: { pt: 'Na pasta do Drive', en: 'In company Drive folder' },
  DELIVERED_TO_CLIENT: { pt: 'Entregue ao cliente', en: 'Delivered to client' },
};

/** Mapeamento de ações registradas na trilha de auditoria e histórico. */
export const ACTION_TYPE_LABELS: Record<string, { pt: string; en: string }> = {
  PRODUCTION_CREATED: { pt: 'Produção criada', en: 'Production created' },
  PRODUCTION_DELETED: { pt: 'Produção excluída', en: 'Production deleted' },
  PDF_UPLOADED_AND_SEGMENTED: { pt: 'PDF enviado e analisado', en: 'PDF uploaded and analyzed' },
  DATA_VALIDATED: { pt: 'Dados validados', en: 'Data validated' },
  SPREADSHEET_IMPORTED: { pt: 'Planilha importada', en: 'Spreadsheet imported' },
  GOOGLE_SHEET_IMPORTED: { pt: 'Planilha Google importada', en: 'Google Sheet imported' },
  QUARTERLY_SOURCES_CONSOLIDATED: { pt: 'Trimestre consolidado', en: 'Quarterly sources consolidated' },
  INCOMPLETE_PERIOD_CONFIRMED: { pt: 'Período incompleto confirmado', en: 'Incomplete period confirmed' },
  SCRIPT_GENERATED: { pt: 'Roteiro gerado', en: 'Script generated' },
  SCRIPT_PROMPT_EDITED: { pt: 'Roteiro ajustado com IA', en: 'Script edited via AI prompt' },
  SCRIPT_MANUAL_EDITED: { pt: 'Roteiro editado manualmente', en: 'Script edited manually' },
  SPEECH_RATE_UPDATED: { pt: 'Velocidade da narração ajustada', en: 'Narration speed adjusted' },
  SCRIPT_CLEARED: { pt: 'Roteiro limpo para nova geração', en: 'Script cleared for regeneration' },
  SCRIPT_APPROVED: { pt: 'Roteiro aprovado', en: 'Script approved' },
  RENDER_QUEUED: { pt: 'Renderização enfileirada', en: 'Render queued' },
  RENDER_COMPLETED: { pt: 'Vídeo renderizado', en: 'Render completed' },
  RENDER_DISCARDED: { pt: 'Vídeo descartado', en: 'Rendered video discarded' },
  FINAL_VIDEO_APPROVED: { pt: 'Aprovação final registrada', en: 'Final approval recorded' },
  VIDEO_EXPORTED_TO_DRIVE: { pt: 'Exportado para o Google Drive', en: 'Exported to Google Drive' },
  EXPORT_BLOCKED: { pt: 'Exportação bloqueada por regra', en: 'Export blocked by rule' },
  CLIENT_DELIVERY_DISPATCHED: { pt: 'Entregue na pasta do cliente', en: 'Delivered to client folder' },
  CLIENT_DELIVERY_BLOCKED: { pt: 'Entrega ao cliente bloqueada', en: 'Client delivery blocked' },
};

/** Mapeamento dos papéis de acesso globais e por workspace de cliente. */
export const ROLE_LABELS: Record<string, { pt: string; en: string }> = {
  ADMIN_LAGOS: { pt: 'Administrador Lagos', en: 'Lagos Admin' },
  GESTAO_PROJETOS: { pt: 'Gestão de Projetos', en: 'Project Management' },
  PROJECT_ADMIN: { pt: 'Administrador do Projeto', en: 'Project Admin' },
  ANALISTA: { pt: 'Analista', en: 'Analyst' },
  APROVADOR: { pt: 'Aprovador', en: 'Approver' },
  VISUALIZADOR: { pt: 'Visualizador', en: 'Viewer' },
  CLIENTE_VIEW: { pt: 'Cliente (Somente Leitura)', en: 'Client (View Only)' },
  USER: { pt: 'Analista', en: 'Analyst' },
};

/** Rótulos traduzidos para periodicidades, formatos, estilos visuais, avatares e tipos de cena. */
export const PERIODICITY_LABELS: Record<string, { pt: string; en: string }> = {
  MONTHLY: { pt: 'Mensal', en: 'Monthly' },
  WEEKLY: { pt: 'Semanal', en: 'Weekly' },
  QUARTERLY: { pt: 'Trimestral', en: 'Quarterly' },
  DAILY: { pt: 'Diário', en: 'Daily' },
  ON_DEMAND: { pt: 'Sob demanda', en: 'On demand' },
};

export const OUTPUT_FORMAT_LABELS: Record<string, { pt: string; en: string }> = {
  VIDEO: { pt: 'VÍDEO', en: 'Video' },
  MOTION: { pt: 'MOTION', en: 'Motion' },
  POST: { pt: 'POST', en: 'Post' },
  CAROUSEL: { pt: 'CARROSSEL', en: 'Carousel' },
  AUDIO: { pt: 'ÁUDIO', en: 'Audio' },
};

export const VISUAL_STYLE_LABELS: Record<string, { pt: string; en: string }> = {
  INSTITUCIONAL: { pt: 'Institucional', en: 'Institutional' },
  DOCUMENTAL: { pt: 'Documental', en: 'Documentary' },
  MINIMALISTA: { pt: 'Minimalista', en: 'Minimalist' },
};

export const AVATAR_MODE_LABELS: Record<string, { pt: string; en: string }> = {
  NONE: { pt: 'Sem Avatar', en: 'No Avatar' },
  HEYGEN_REALISTIC: { pt: 'Avatar Realista (HeyGen)', en: 'Realistic Avatar (HeyGen)' },
  CARTOON_ANIME: { pt: 'Avatar Ilustrado (Uso Interno)', en: 'Cartoon Avatar (Internal Only)' },
};

export const SCENE_TYPE_LABELS: Record<string, { pt: string; en: string }> = {
  COVER: { pt: 'Capa / Abertura', en: 'Cover / Intro' },
  EXECUTIVE_SUMMARY: { pt: 'Indicadores em Grid', en: 'Executive KPI Grid' },
  CHANNEL_COMPARISON: { pt: 'Comparativo de Canais', en: 'Channel Comparison' },
  SENTIMENT: { pt: 'Distribuição de Sentimento', en: 'Sentiment Distribution' },
  CRITICAL_ALERTS: { pt: 'Riscos e Alertas', en: 'Risks & Alerts' },
  TRENDS_COMPARISON: { pt: 'Comparativo Temporal', en: 'Trends Comparison' },
  RADAR_METRICS: { pt: 'Radar de Métricas', en: 'Metrics Radar' },
  RANKING_CLOSING: { pt: 'Encerramento Institucional', en: 'Institutional Closing' },
  TEMPORAL_BARS: { pt: 'Barras Temporais', en: 'Temporal Bars' },
  WEEKLY_DAILY_CARDS: { pt: 'Cards Diários (Seg–Dom)', en: 'Daily Cards (Mon–Sun)' },
  RISKS_OPPORTUNITIES: { pt: 'Riscos vs. Oportunidades', en: 'Risks vs. Opportunities' },
  NARRATIVE_RADAR: { pt: 'Narrativas no Radar', en: 'Radar Narratives' },
};

export const CATEGORY_LABELS: Record<string, { pt: string; en: string }> = {
  'RELATÓRIOS EXECUTIVOS': { pt: 'RELATÓRIOS EXECUTIVOS', en: 'EXECUTIVE REPORTS' },
  'COMUNICAÇÃO INTERNA': { pt: 'COMUNICAÇÃO INTERNA', en: 'INTERNAL COMMUNICATIONS' },
  'MONITORAMENTO INSTITUCIONAL': { pt: 'MONITORAMENTO INSTITUCIONAL', en: 'INSTITUTIONAL MONITORING' },
  'CONTEÚDO INSTITUCIONAL': { pt: 'CONTEÚDO INSTITUCIONAL', en: 'INSTITUTIONAL CONTENT' },
  'A DEFINIR': { pt: 'A DEFINIR', en: 'PENDING SETUP' },
};

/** Traduz um código de status para o idioma ativo, com fallback legível. */
export function formatStatus(code: string | null | undefined, lang: Language): string {
  if (!code) return '—';
  return STATUS_LABELS[code]?.[lang] ?? code.replace(/_/g, ' ').toLowerCase();
}

/** Traduz um tipo de ação da linha do tempo de auditoria para o idioma ativo. */
export function formatActionType(code: string | null | undefined, lang: Language): string {
  if (!code) return '—';
  return ACTION_TYPE_LABELS[code]?.[lang] ?? code.replace(/_/g, ' ');
}

/** Traduz um papel de usuário (global ou por projeto) para o idioma ativo. */
export function formatRole(code: string | null | undefined, lang: Language): string {
  if (!code) return '';
  return ROLE_LABELS[code]?.[lang] ?? code;
}

/** Traduz a periodicidade da produção para o idioma ativo. */
export function formatPeriodicity(code: string | null | undefined, lang: Language): string {
  if (!code) return '—';
  return PERIODICITY_LABELS[code]?.[lang] ?? code;
}

/** Traduz o formato de saída (Vídeo, Motion, Post, Carrossel, Áudio). */
export function formatOutputFormat(code: string | null | undefined, lang: Language): string {
  if (!code) return 'VÍDEO';
  return OUTPUT_FORMAT_LABELS[code]?.[lang] ?? code;
}

/** Traduz o estilo visual configurado para o vídeo. */
export function formatVisualStyle(code: string | null | undefined, lang: Language): string {
  if (!code) return 'Institucional';
  return VISUAL_STYLE_LABELS[code]?.[lang] ?? code;
}

/** Traduz o modo de apresentador/avatar selecionado. */
export function formatAvatarMode(code: string | null | undefined, lang: Language): string {
  if (!code) return AVATAR_MODE_LABELS.NONE[lang];
  return AVATAR_MODE_LABELS[code]?.[lang] ?? code;
}

/** Traduz o tipo estrutural da cena do roteiro. */
export function formatSceneType(code: string | null | undefined, lang: Language): string {
  if (!code) return '—';
  return SCENE_TYPE_LABELS[code]?.[lang] ?? code;
}

/** Traduz o rótulo de categoria do workspace normalizando para maiúsculas. */
export function formatCategoryLabel(code: string | null | undefined, lang: Language): string {
  if (!code) return '';
  return CATEGORY_LABELS[code.toUpperCase()]?.[lang] ?? code;
}

/** Textos fixos compartilhados entre barra superior, rodapé e telas principais. */
export const UI_TEXT = {
  pt: {
    brandSubtitle: 'LAGOS DATA INTELLIGENCE',
    studioTitle: 'Estúdio de Vídeos Automatizados',
    navClients: 'Clientes',
    navProductions: 'Produções',
    navQueue: 'Fila de Produção',
    navAdmin: 'Admin & Drive',
    lightMode: 'Claro',
    darkMode: 'Escuro',
    switchProfile: 'Trocar Perfil',
    logout: 'Sair',
    footerSecurity: 'Ambiente seguro · Dados isolados por cliente',
    footerBrand: 'Lagos Data Intelligence / Estúdio de Vídeos',
    homeTitle: 'Selecione o Cliente / Empresa',
    homeSubtitle: 'Escolha o workspace autorizado para iniciar, editar ou aprovar produções.',
    availableClientsSuffix: 'clientes disponíveis',
    newClientAdmin: 'Novo Cliente / Admin',
    openWorkspace: 'Abrir workspace',
    recentProductions: 'Últimas produções',
    viewAllProductions: 'Ver todas as produções →',
    loadingClients: 'Carregando clientes...',
    step1Label: '1. Dados (PDF / Planilha)',
    step2Label: '2. Roteiro & Voz',
    step3Label: '3. Pré-visualização & Aprovação',
    step4Label: '4. Exportação Drive',
    noProductionsYet: 'Nenhuma produção criada ainda.',
    colProduction: 'Produção',
    colClient: 'Cliente',
    colPeriod: 'Período',
    colUpdatedAt: 'Atualizado em',
    colStatus: 'Status',
    colAction: 'Ação',
    open: 'Abrir',
    openStudio: 'Abrir Estúdio →',
    deleteVideo: 'Excluir Vídeo',
    deleteShort: 'Excluir',
    pendingSetupBadge: 'A definir',
    internalBadge: 'Uso interno',
    projectSettingsTitle: 'Configurações do Cliente',
    historyTitle: 'Histórico de Alterações',
    historyRecordsSuffix: 'registros',
    historyEmpty: 'Nenhuma alteração registrada ainda.',
    costsTitle: 'Painel de Custos',
    costsSubtitle: 'Consumo isolado deste cliente em IA, voz, avatar e renderização',
    costsTotal: 'Total estimado',
    costsRecent: 'Últimos lançamentos',
    compareTitle: 'Comparar Versões do Roteiro',
    compareSubtitle: 'Visualize diferenças cena a cena entre versões editadas.',
    compareBtn: 'Comparar',
    comparingBtn: 'Comparando...',
    before: 'Antes',
    after: 'Depois',
  },
  en: {
    brandSubtitle: 'LAGOS DATA INTELLIGENCE',
    studioTitle: 'Automated Video Studio',
    navClients: 'Clients',
    navProductions: 'Productions',
    navQueue: 'Production Queue',
    navAdmin: 'Admin & Drive',
    lightMode: 'Light',
    darkMode: 'Dark',
    switchProfile: 'Switch Profile',
    logout: 'Sign out',
    footerSecurity: 'Secure workspace · Data isolated per client',
    footerBrand: 'Lagos Data Intelligence / Video Studio',
    homeTitle: 'Select Client / Company',
    homeSubtitle: 'Choose an authorized workspace to start, edit, or approve productions.',
    availableClientsSuffix: 'available clients',
    newClientAdmin: 'New Client / Admin',
    openWorkspace: 'Open workspace',
    recentProductions: 'Recent productions',
    viewAllProductions: 'View all productions →',
    loadingClients: 'Loading clients...',
    step1Label: '1. Data (PDF / Sheet)',
    step2Label: '2. Script & Voice',
    step3Label: '3. Preview & Approval',
    step4Label: '4. Drive Export',
    noProductionsYet: 'No productions created yet.',
    colProduction: 'Production',
    colClient: 'Client',
    colPeriod: 'Period',
    colUpdatedAt: 'Updated at',
    colStatus: 'Status',
    colAction: 'Action',
    open: 'Open',
    openStudio: 'Open Studio →',
    deleteVideo: 'Delete Video',
    deleteShort: 'Delete',
    pendingSetupBadge: 'Pending setup',
    internalBadge: 'Internal use',
    projectSettingsTitle: 'Client Settings',
    historyTitle: 'Activity History',
    historyRecordsSuffix: 'entries',
    historyEmpty: 'No activity recorded yet.',
    costsTitle: 'Cost Dashboard',
    costsSubtitle: 'Isolated usage for this client across AI, voice, avatar, and rendering',
    costsTotal: 'Estimated total',
    costsRecent: 'Recent entries',
    compareTitle: 'Compare Script Versions',
    compareSubtitle: 'Inspect scene-by-scene changes across edited versions.',
    compareBtn: 'Compare',
    comparingBtn: 'Comparing...',
    before: 'Before',
    after: 'After',
  },
} as const;
