/**
 * Script idempotente de carga inicial (seed) do banco de dados da plataforma Lagos.
 * Garante os usuários oficiais da equipe, configurações globais, projetos iniciais
 * (FEBRABAN, Institucional Lagos, Governo de Sergipe e projetos em levantamento),
 * bibliotecas padrão, arquivos de exemplo em `docs/exemplos` e série demo opcional.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { eq, ilike, or } from 'drizzle-orm';
import {
  DEFAULT_LAGOS_BRAND,
  ELEVENLABS_PTBR_VOICES,
  FEBRABAN_WEEKLY_SERIES_SLOTS,
  type SpreadsheetMapping,
} from '@lagos/shared';
import { loadConfig, REPO_ROOT } from '../config.js';
import { createDatabase, type DatabaseClient } from './client.js';
import { withProjectContext } from './rls.js';
import {
  brandKitLibrary,
  extractedIndicators,
  productions,
  projectConfigs,
  projectMemberships,
  projects,
  projectSheetConnections,
  projectSpreadsheetMappings,
  scriptVersions,
  systemSettings,
  templateLibrary,
  users,
  validationRuns,
} from './schema.js';
import { DeterministicStructuredAiAdapter } from '../providers/ai.provider.js';
import { hashPassword } from '../lib/crypto.js';
import { generateSampleFebrabanMonthlyPdf } from '../providers/pdf.provider.js';
import { generateSpreadsheetTemplate } from '../providers/spreadsheet.provider.js';

/**
 * Identificadores dos usuários e projetos criados ou garantidos durante o seed.
 */
export interface SeededContext {
  adminUserId: string;
  gestaoUserId: string;
  febrabanAnalistaId: string;
  febrabanAprovadorId: string;
  febrabanClienteId: string;
  lagosInternoAnalistaId: string;
  sergipeAnalistaId: string;
  sergipeAprovadorId: string;
  febrabanProjectId: string;
  lagosInternalProjectId: string;
  sergipeProjectId: string;
  cnsegProjectId: string;
  roadisProjectId: string;
  unicoProjectId: string;
}

/**
 * Mapeamento padrão de colunas utilizado na importação flexível de planilhas dos projetos.
 */
export const DEFAULT_SPREADSHEET_MAPPING: SpreadsheetMapping = {
  inputMode: 'FLEXIBLE',
  sheetName: 'Indicadores',
  columns: {
    indicator: 'Indicador',
    value: 'Valor',
    delta: 'Variacao',
    category: 'Categoria',
    period: 'Periodo',
    date: 'Data',
  },
  requiredIndicators: ['Volume de menções'],
  formulaPolicy: 'USE_CALCULATED_WITH_WARNING',
};

/**
 * Definição tipada de um integrante oficial da equipe Lagos para provisionamento automático.
 */
export interface OfficialTeamMember {
  name: string;
  area: string;
  email: string;
  globalRole: 'ADMIN_LAGOS' | 'GESTAO_PROJETOS' | 'USER';
  projectRole: 'PROJECT_ADMIN' | 'ANALISTA';
  tag: 'ADMIN_LAGOS' | 'GESTAO_PROJETOS' | 'ANALISTA';
  isDefaultOpeningUser?: boolean;
}

/**
 * Lista oficial dos 13 integrantes da equipe Lagos com seus respectivos papéis globais e de projeto.
 */
export const OFFICIAL_LAGOS_TEAM: OfficialTeamMember[] = [
  // 1. Administradores (ADMIN_LAGOS)
  {
    name: 'Wanessa · Análise de Dados',
    area: 'Análise de Dados',
    email: 'wanessa@lagos.studio',
    globalRole: 'ADMIN_LAGOS',
    projectRole: 'PROJECT_ADMIN',
    tag: 'ADMIN_LAGOS',
    isDefaultOpeningUser: true,
  },
  {
    name: 'Irma · Liderança',
    area: 'Liderança',
    email: 'irma@lagos.studio',
    globalRole: 'ADMIN_LAGOS',
    projectRole: 'PROJECT_ADMIN',
    tag: 'ADMIN_LAGOS',
  },
  {
    name: 'Bárbara · Liderança',
    area: 'Liderança',
    email: 'barbara@lagos.studio',
    globalRole: 'ADMIN_LAGOS',
    projectRole: 'PROJECT_ADMIN',
    tag: 'ADMIN_LAGOS',
  },
  {
    name: 'Larissa · Gestão de Projetos',
    area: 'Gestão de Projetos',
    email: 'larissa@lagos.studio',
    globalRole: 'ADMIN_LAGOS',
    projectRole: 'PROJECT_ADMIN',
    tag: 'ADMIN_LAGOS',
  },
  {
    name: 'Ananda · Gestão de Projetos',
    area: 'Gestão de Projetos',
    email: 'ananda@lagos.studio',
    globalRole: 'ADMIN_LAGOS',
    projectRole: 'PROJECT_ADMIN',
    tag: 'ADMIN_LAGOS',
  },
  // 2. Gestão de Projetos (GESTAO_PROJETOS)
  {
    name: 'Ítalo · Gestão de Projetos',
    area: 'Gestão de Projetos',
    email: 'italo@lagos.studio',
    globalRole: 'GESTAO_PROJETOS',
    projectRole: 'PROJECT_ADMIN',
    tag: 'GESTAO_PROJETOS',
  },
  // 3. Analistas (ANALISTA)
  {
    name: 'Ana · Ciência de Dados',
    area: 'Ciência de Dados',
    email: 'ana@lagos.studio',
    globalRole: 'USER',
    projectRole: 'ANALISTA',
    tag: 'ANALISTA',
  },
  {
    name: 'Gustavo · Ciência de Dados',
    area: 'Ciência de Dados',
    email: 'gustavo@lagos.studio',
    globalRole: 'USER',
    projectRole: 'ANALISTA',
    tag: 'ANALISTA',
  },
  {
    name: 'Daniel Crespo · Ciência de Dados',
    area: 'Ciência de Dados',
    email: 'daniel.crespo@lagos.studio',
    globalRole: 'USER',
    projectRole: 'ANALISTA',
    tag: 'ANALISTA',
  },
  {
    name: 'Hellen · Análise de Dados',
    area: 'Análise de Dados',
    email: 'hellen@lagos.studio',
    globalRole: 'USER',
    projectRole: 'ANALISTA',
    tag: 'ANALISTA',
  },
  {
    name: 'Jéssica · Análise de Dados',
    area: 'Análise de Dados',
    email: 'jessica@lagos.studio',
    globalRole: 'USER',
    projectRole: 'ANALISTA',
    tag: 'ANALISTA',
  },
  {
    name: 'James · Análise de Dados',
    area: 'Análise de Dados',
    email: 'james@lagos.studio',
    globalRole: 'USER',
    projectRole: 'ANALISTA',
    tag: 'ANALISTA',
  },
  {
    name: 'Ellen Alfredo · Análise de Dados',
    area: 'Análise de Dados',
    email: 'ellen.alfredo@lagos.studio',
    globalRole: 'USER',
    projectRole: 'ANALISTA',
    tag: 'ANALISTA',
  },
];

/**
 * Executa o provisionamento idempotente de usuários, projetos, configurações e bibliotecas padrão.
 */
export async function runSeed(db: DatabaseClient, defaultDriveFolderId: string): Promise<SeededContext> {
  const passwordHash = hashPassword('Senha@123');
  const isVitest = process.env.VITEST === 'true';

  // Remove qualquer registro da usuária Dandara
  await db
    .delete(users)
    .where(or(ilike(users.name, '%dandara%'), ilike(users.email, '%dandara%')));

  const ensureUser = async (name: string, email: string, globalRole: string, isActive = true) => {
    const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existing.length > 0) {
      const [updated] = await db
        .update(users)
        .set({ name, globalRole, isActive })
        .where(eq(users.id, existing[0].id))
        .returning();
      return updated;
    }
    const [created] = await db
      .insert(users)
      .values({ name, email, passwordHash, globalRole, isActive })
      .returning();
    return created;
  };

  // 13 integrantes oficiais da Lagos (sempre ativos)
  const officialUsers: Array<{
    member: OfficialTeamMember;
    record: typeof users.$inferSelect;
  }> = [];
  for (const member of OFFICIAL_LAGOS_TEAM) {
    const record = await ensureUser(member.name, member.email, member.globalRole, true);
    officialUsers.push({ member, record });
  }

  const wanessaUser = officialUsers.find((u) => u.member.email === 'wanessa@lagos.studio')!.record;
  const italoUser = officialUsers.find((u) => u.member.email === 'italo@lagos.studio')!.record;

  // Contas de fixture legadas: mantidas ativas apenas dentro da suíte Vitest para compatibilidade
  const legacyAdmin = await ensureUser('Ana · Admin Lagos', 'admin@lagos.studio', 'ADMIN_LAGOS', isVitest);
  const legacyGestao = await ensureUser('Wanessa · Gestão de Projetos', 'gestao@lagos.studio', 'GESTAO_PROJETOS', isVitest);
  const febrabanAnalista = await ensureUser('Mariana Costa', 'mariana.analista@lagos.studio', 'USER', isVitest);
  const febrabanAprovador = await ensureUser('Roberto Almeida', 'roberto.aprovador@lagos.studio', 'USER', isVitest);
  const febrabanCliente = await ensureUser('Cliente FEBRABAN · Visualização', 'cliente.febraban@lagos.studio', 'USER', isVitest);
  const lagosInternoAnalista = await ensureUser('Lucas Mendes', 'lucas.interno@lagos.studio', 'USER', isVitest);
  const sergipeAnalista = await ensureUser('Carla Santana · Analista Sergipe', 'sergipe.analista@lagos.studio', 'USER', isVitest);
  const sergipeAprovador = await ensureUser('João Vieira · Aprovador Sergipe', 'sergipe.aprovador@lagos.studio', 'USER', isVitest);

  const adminUser = isVitest ? legacyAdmin : wanessaUser;
  const gestaoUser = isVitest ? legacyGestao : italoUser;

  const existingSettings = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.id, 'default'))
    .limit(1);
  if (existingSettings.length === 0) {
    await db.insert(systemSettings).values({
      id: 'default',
      driveExportFolderId: defaultDriveFolderId,
      driveExportFolderName: 'Lagos · Pasta Raiz Oficial no Drive',
      lagosBrandJson: DEFAULT_LAGOS_BRAND,
      updatedBy: wanessaUser.id,
    });
  } else if (existingSettings[0].driveExportFolderId === '1rYFSFPt4XuXilEwFgnQ_Rj764SGfy0fe') {
    await db
      .update(systemSettings)
      .set({
        driveExportFolderId: defaultDriveFolderId,
        driveExportFolderName: 'Lagos · Pasta Raiz Oficial no Drive',
        updatedBy: wanessaUser.id,
      })
      .where(eq(systemSettings.id, 'default'));
  }

  const ensureProject = async (spec: {
    slug: string;
    name: string;
    clientName: string;
    categoryLabel: string;
    description: string;
    isInternal: boolean;
    status?: string;
    clientDriveFolderId?: string | null;
    driveSubfolderName: string;
    pendingFieldsJson?: string[];
  }) => {
    const existing = await db.select().from(projects).where(eq(projects.slug, spec.slug)).limit(1);
    if (existing.length > 0) {
      const current = existing[0];
      const patch: Partial<typeof projects.$inferInsert> = {};
      if (
        (!current.clientDriveFolderId ||
          current.clientDriveFolderId === '1rYFSFPt4XuXilEwFgnQ_Rj764SGfy0fe') &&
        spec.clientDriveFolderId
      ) {
        patch.clientDriveFolderId = spec.clientDriveFolderId;
      }
      if (!current.driveSubfolderName || current.driveSubfolderName === 'LAGOS') {
        patch.driveSubfolderName = spec.driveSubfolderName;
      }
      if (Object.keys(patch).length > 0) {
        const [updated] = await db
          .update(projects)
          .set(patch)
          .where(eq(projects.id, current.id))
          .returning();
        return { project: updated, created: false };
      }
      return { project: current, created: false };
    }
    const [created] = await db
      .insert(projects)
      .values({
        slug: spec.slug,
        name: spec.name,
        clientName: spec.clientName,
        categoryLabel: spec.categoryLabel,
        description: spec.description,
        isInternal: spec.isInternal,
        status: spec.status ?? 'ACTIVE',
        clientDriveFolderId: spec.clientDriveFolderId ?? null,
        driveSubfolderName: spec.driveSubfolderName,
        pendingFieldsJson: spec.pendingFieldsJson ?? [],
      })
      .returning();
    return { project: created, created: true };
  };

  const febrabanRes = await ensureProject({
    slug: 'febraban',
    name: 'FEBRABAN',
    clientName: 'FEBRABAN',
    categoryLabel: 'RELATÓRIOS EXECUTIVOS',
    description: 'Mensal (principal), semanal compilado (seg–dom) e consolidação trimestral',
    isInternal: false,
    clientDriveFolderId: '1uOLoQ0__JO6i2RPfOChOneIePMkVWvm5',
    driveSubfolderName: 'FEBRABAN',
  });
  const febrabanProject = febrabanRes.project;

  const lagosRes = await ensureProject({
    slug: 'lagos-institucional',
    name: 'Institucional Lagos',
    clientName: 'Lagos',
    categoryLabel: 'COMUNICAÇÃO INTERNA',
    description: 'Conteúdos institucionais internos da Lagos',
    isInternal: true,
    clientDriveFolderId: null,
    driveSubfolderName: 'Institucional Lagos',
  });
  const lagosInternalProject = lagosRes.project;

  const sergipeRes = await ensureProject({
    slug: 'gov-sergipe',
    name: 'Governo de Sergipe',
    clientName: 'Governo de Sergipe',
    categoryLabel: 'MONITORAMENTO INSTITUCIONAL',
    description: 'Compilação semanal de monitoramento estadual e comunicados',
    isInternal: false,
    clientDriveFolderId: '173gTZtdHHqBOFy3WuCt9utcUpM8xPF3g',
    driveSubfolderName: 'GOV SERGIPE',
  });
  const sergipeProject = sergipeRes.project;

  const pendingFieldsList = [
    'Tipo de conteúdo',
    'Fontes de dados',
    'Periodicidade',
    'Estilo visual',
    'Narração',
    'Template e regras de validação',
  ];

  const cnsegRes = await ensureProject({
    slug: 'cnseg',
    name: 'CNSEG',
    clientName: 'CNSEG',
    categoryLabel: 'A DEFINIR',
    description: 'A definir — pasta criada no Drive; requisitos em levantamento pela equipe',
    isInternal: false,
    status: 'SETUP_PENDING',
    clientDriveFolderId: '1GBeQhbulnaOuzpqmYSdYo9rPety-YZzF',
    driveSubfolderName: 'CNSEG',
    pendingFieldsJson: pendingFieldsList,
  });
  const cnsegProject = cnsegRes.project;

  const roadisRes = await ensureProject({
    slug: 'roadis',
    name: 'ROADIS',
    clientName: 'ROADIS',
    categoryLabel: 'A DEFINIR',
    description: 'A definir — pasta criada no Drive; requisitos em levantamento pela equipe',
    isInternal: false,
    status: 'SETUP_PENDING',
    clientDriveFolderId: '1MagQMJiY17ZoUZGwAIzqY5uAOrFfw1yO',
    driveSubfolderName: 'ROADIS',
    pendingFieldsJson: pendingFieldsList,
  });
  const roadisProject = roadisRes.project;

  const unicoRes = await ensureProject({
    slug: 'unico',
    name: 'ÚNICO',
    clientName: 'ÚNICO',
    categoryLabel: 'A DEFINIR',
    description: 'A definir — pasta criada no Drive; requisitos em levantamento pela equipe',
    isInternal: false,
    status: 'SETUP_PENDING',
    clientDriveFolderId: '1W6Bc7EttGUwOB9bb5ZUYTteVeqo_tNR7',
    driveSubfolderName: 'ÚNICO',
    pendingFieldsJson: pendingFieldsList,
  });
  const unicoProject = unicoRes.project;

  const ensureMembership = async (projectId: string, userId: string, role: string) => {
    const allM = await db.select().from(projectMemberships).where(eq(projectMemberships.projectId, projectId));
    if (allM.some((m) => m.userId === userId)) return;
    await db.insert(projectMemberships).values({ projectId, userId, role });
  };

  const allProjects = [
    febrabanProject,
    lagosInternalProject,
    sergipeProject,
    cnsegProject,
    roadisProject,
    unicoProject,
  ];

  // Garante acesso de todos os 13 integrantes oficiais nos 6 contextos
  for (const { member, record } of officialUsers) {
    for (const proj of allProjects) {
      await ensureMembership(proj.id, record.id, member.projectRole);
    }
  }

  if (isVitest) {
    await ensureMembership(febrabanProject.id, febrabanAnalista.id, 'ANALISTA');
    await ensureMembership(febrabanProject.id, febrabanAprovador.id, 'APROVADOR');
    await ensureMembership(febrabanProject.id, febrabanCliente.id, 'CLIENTE_VIEW');
    await ensureMembership(febrabanProject.id, gestaoUser.id, 'PROJECT_ADMIN');
    await ensureMembership(lagosInternalProject.id, lagosInternoAnalista.id, 'ANALISTA');
    await ensureMembership(sergipeProject.id, sergipeAnalista.id, 'ANALISTA');
    await ensureMembership(sergipeProject.id, sergipeAprovador.id, 'APROVADOR');
    await ensureMembership(sergipeProject.id, gestaoUser.id, 'PROJECT_ADMIN');
  }

  const defaultVoice = ELEVENLABS_PTBR_VOICES[1]; // Voz Executiva Feminina (PT-BR)
  const sergipeVoice = ELEVENLABS_PTBR_VOICES[3]; // Voz Regional / Sotaque (PT-BR)

  // Configuração, mapeamento de planilhas e conexão Google Sheets da FEBRABAN
  await withProjectContext(db, febrabanProject.id, async (tx) => {
    const existingCfg = await tx
      .select()
      .from(projectConfigs)
      .where(eq(projectConfigs.projectId, febrabanProject.id))
      .limit(1);

    const febrabanRules = [
      { code: 'REQUIRED_PERIOD' as const, label: 'Período analisado identificado', enabled: true, severity: 'BLOCKING' as const },
      { code: 'SENTIMENT_SUM_100' as const, label: 'Sentimento consistente (99%–101%)', enabled: true, severity: 'BLOCKING' as const },
      { code: 'ALERTS_VILAIN_LTE_FEBRABAN' as const, label: 'Alertas Leandro Vilain <= Total Alertas FEBRABAN', enabled: true, severity: 'BLOCKING' as const },
      { code: 'ALERTS_FEBRABAN_LTE_TOTAL' as const, label: 'Alertas FEBRABAN <= Total Geral de Alertas', enabled: true, severity: 'BLOCKING' as const },
      { code: 'OFFLINE_MEDIA_SUM_MATCH' as const, label: 'Rádio + TV + Impresso = Total Offline', enabled: true, severity: 'BLOCKING' as const },
      { code: 'SEPARATE_SENTIMENT_BASES' as const, label: 'Separação estrita: Alertas Enviados vs. Total de Menções', enabled: true, severity: 'BLOCKING' as const },
      { code: 'MIN_INDICATORS_COUNT' as const, label: 'Indicadores mínimos extraídos', enabled: true, severity: 'BLOCKING' as const, minCount: 3 },
      { code: 'SOURCE_TRACEABILITY' as const, label: 'Rastreabilidade por página do PDF ou planilha', enabled: true, severity: 'BLOCKING' as const },
      { code: 'WEEKLY_7_DAYS_COMPLETE' as const, label: 'Presença dos 7 dias (seg–dom) no semanal', enabled: true, severity: 'WARNING' as const },
      { code: 'QUARTERLY_3_MONTHS_COMPLETE' as const, label: 'Presença dos 3 meses no trimestral', enabled: true, severity: 'WARNING' as const },
    ];

    if (existingCfg.length === 0) {
      await tx.insert(projectConfigs).values({
        projectId: febrabanProject.id,
        brandKitJson: {
          clientLogoText: 'FEBRABAN',
          primaryColor: '#252375',
          secondaryColor: '#0F172A',
          accentColor: '#00DCEE',
          backgroundColor: '#16144D',
          headingFont: 'Space Grotesk',
          bodyFont: 'Inter',
          footerText: 'FEBRABAN × Lagos Data Intelligence',
          coBrandingEnforced: true,
        },
        enabledPeriodicities: ['MONTHLY', 'WEEKLY', 'QUARTERLY', 'ON_DEMAND'],
        defaultPeriodicity: 'MONTHLY',
        allowedStyles: ['INSTITUCIONAL', 'DOCUMENTAL', 'MINIMALISTA'],
        defaultStyle: 'INSTITUCIONAL',
        allowedFormats: ['VIDEO', 'MOTION', 'POST', 'CAROUSEL', 'AUDIO'],
        defaultFormat: 'VIDEO',
        defaultAspectRatio: '16:9',
        voiceConfigJson: {
          voiceId: defaultVoice.voiceId,
          voiceName: defaultVoice.label,
          accent: defaultVoice.accent,
          gender: defaultVoice.gender,
          stability: 0.55,
          similarityBoost: 0.8,
          glossary: ['FEBRABAN', 'PIX', 'SELIC', 'Bacen', 'Lagos'],
          autoDucking: true,
        },
        validationRulesJson: febrabanRules,
        avatarEnabled: false,
        allowInternalCartoonAvatar: false,
        allowHeygenRealistic: false,
        editingMode: 'MANUAL_RIC',
        ricModePaused: false,
        clientDirectLoginEnabled: true,
        incompletePeriodPolicy: 'WARN_AND_CONFIRM',
        updatedBy: adminUser.id,
      });
    } else {
      await tx
        .update(projectConfigs)
        .set({
          enabledPeriodicities: ['MONTHLY', 'WEEKLY', 'QUARTERLY', 'ON_DEMAND'],
          defaultPeriodicity: 'MONTHLY',
          allowedFormats: ['VIDEO', 'MOTION', 'POST', 'CAROUSEL', 'AUDIO'],
          validationRulesJson: febrabanRules,
          clientDirectLoginEnabled: true,
        })
        .where(eq(projectConfigs.projectId, febrabanProject.id));
    }

    const existingMap = await tx
      .select()
      .from(projectSpreadsheetMappings)
      .where(eq(projectSpreadsheetMappings.projectId, febrabanProject.id))
      .limit(1);
    if (existingMap.length === 0) {
      await tx.insert(projectSpreadsheetMappings).values({
        projectId: febrabanProject.id,
        mappingJson: DEFAULT_SPREADSHEET_MAPPING,
        updatedBy: adminUser.id,
      });
    }

    const existingConn = await tx
      .select()
      .from(projectSheetConnections)
      .where(eq(projectSheetConnections.projectId, febrabanProject.id))
      .limit(1);
    if (existingConn.length === 0) {
      await tx.insert(projectSheetConnections).values({
        projectId: febrabanProject.id,
        spreadsheetId: 'febraban-sheet-set-2026',
        label: 'FEBRABAN · Indicadores Oficiais (Google Sheets)',
        sheetUrl: 'https://docs.google.com/spreadsheets/d/febraban-sheet-set-2026/edit',
        tabName: 'Indicadores',
        createdBy: adminUser.id,
      });
    }
  });

  // Configuração do projeto interno Institucional Lagos
  await withProjectContext(db, lagosInternalProject.id, async (tx) => {
    const existingCfg = await tx
      .select()
      .from(projectConfigs)
      .where(eq(projectConfigs.projectId, lagosInternalProject.id))
      .limit(1);
    if (existingCfg.length === 0) {
      await tx.insert(projectConfigs).values({
        projectId: lagosInternalProject.id,
        brandKitJson: {
          clientLogoText: 'LAGOS INTERNO',
          primaryColor: '#191F6C',
          secondaryColor: '#1E293B',
          accentColor: '#E11D48',
          backgroundColor: '#0F172A',
          headingFont: 'Space Grotesk',
          bodyFont: 'Inter',
          footerText: 'Lagos Estúdio Interno',
          coBrandingEnforced: true,
        },
        enabledPeriodicities: ['MONTHLY', 'WEEKLY', 'ON_DEMAND'],
        defaultPeriodicity: 'MONTHLY',
        allowedStyles: ['INSTITUCIONAL', 'DOCUMENTAL', 'MINIMALISTA'],
        defaultStyle: 'MINIMALISTA',
        allowedFormats: ['VIDEO', 'MOTION', 'POST', 'CAROUSEL', 'AUDIO'],
        defaultFormat: 'VIDEO',
        defaultAspectRatio: '16:9',
        voiceConfigJson: {
          voiceId: ELEVENLABS_PTBR_VOICES[3].voiceId,
          voiceName: ELEVENLABS_PTBR_VOICES[3].label,
          accent: ELEVENLABS_PTBR_VOICES[3].accent,
          gender: ELEVENLABS_PTBR_VOICES[3].gender,
          stability: 0.5,
          similarityBoost: 0.78,
          glossary: ['Lagos', 'IA'],
          autoDucking: true,
        },
        validationRulesJson: [
          { code: 'REQUIRED_PERIOD', label: 'Período analisado identificado', enabled: true, severity: 'BLOCKING' },
          { code: 'MIN_INDICATORS_COUNT', label: 'Indicadores mínimos extraídos', enabled: true, severity: 'WARNING', minCount: 1 },
        ],
        avatarEnabled: true,
        allowInternalCartoonAvatar: true,
        allowHeygenRealistic: false,
        incompletePeriodPolicy: 'WARN_AND_CONFIRM',
        updatedBy: adminUser.id,
      });
    } else {
      await tx
        .update(projectConfigs)
        .set({
          avatarEnabled: true,
          allowInternalCartoonAvatar: true,
          enabledPeriodicities: ['MONTHLY', 'WEEKLY', 'ON_DEMAND'],
          allowedFormats: ['VIDEO', 'MOTION', 'POST', 'CAROUSEL', 'AUDIO'],
        })
        .where(eq(projectConfigs.projectId, lagosInternalProject.id));
    }

    const existingMap = await tx
      .select()
      .from(projectSpreadsheetMappings)
      .where(eq(projectSpreadsheetMappings.projectId, lagosInternalProject.id))
      .limit(1);
    if (existingMap.length === 0) {
      await tx.insert(projectSpreadsheetMappings).values({
        projectId: lagosInternalProject.id,
        mappingJson: DEFAULT_SPREADSHEET_MAPPING,
        updatedBy: adminUser.id,
      });
    }
  });

  // Configuração do projeto Governo de Sergipe (100% via configuração, sem duplicar código)
  await withProjectContext(db, sergipeProject.id, async (tx) => {
    const existingCfg = await tx
      .select()
      .from(projectConfigs)
      .where(eq(projectConfigs.projectId, sergipeProject.id))
      .limit(1);
    if (existingCfg.length === 0) {
      await tx.insert(projectConfigs).values({
        projectId: sergipeProject.id,
        brandKitJson: {
          clientLogoText: 'GOVERNO DE SERGIPE',
          primaryColor: '#0F4C81',
          secondaryColor: '#0B355B',
          accentColor: '#F59E0B',
          backgroundColor: '#0A2E4D',
          headingFont: 'Space Grotesk',
          bodyFont: 'Inter',
          footerText: 'Governo de Sergipe × Lagos Data Intelligence',
          coBrandingEnforced: true,
        },
        enabledPeriodicities: ['WEEKLY', 'MONTHLY', 'QUARTERLY'],
        defaultPeriodicity: 'WEEKLY',
        allowedStyles: ['INSTITUCIONAL', 'DOCUMENTAL'],
        defaultStyle: 'INSTITUCIONAL',
        allowedFormats: ['VIDEO', 'MOTION', 'POST', 'CAROUSEL', 'AUDIO'],
        defaultFormat: 'VIDEO',
        defaultAspectRatio: '16:9',
        voiceConfigJson: {
          voiceId: sergipeVoice.voiceId,
          voiceName: sergipeVoice.label,
          accent: sergipeVoice.accent,
          gender: sergipeVoice.gender,
          stability: 0.58,
          similarityBoost: 0.82,
          glossary: ['Sergipe', 'Aracaju', 'SECOM', 'Lagos'],
          autoDucking: true,
        },
        validationRulesJson: [
          { code: 'REQUIRED_PERIOD', label: 'Período analisado identificado', enabled: true, severity: 'BLOCKING' },
          { code: 'SENTIMENT_SUM_100', label: 'Sentimento 100% consistente', enabled: true, severity: 'BLOCKING' },
          { code: 'MIN_INDICATORS_COUNT', label: 'Indicadores mínimos extraídos', enabled: true, severity: 'BLOCKING', minCount: 3 },
          { code: 'SOURCE_TRACEABILITY', label: 'Rastreabilidade na fonte', enabled: true, severity: 'BLOCKING' },
          { code: 'WEEKLY_7_DAYS_COMPLETE', label: 'Presença dos 7 dias (seg–dom) no semanal', enabled: true, severity: 'WARNING' },
        ],
        avatarEnabled: false,
        allowInternalCartoonAvatar: false,
        allowHeygenRealistic: false,
        incompletePeriodPolicy: 'WARN_AND_CONFIRM',
        updatedBy: adminUser.id,
      });
    } else {
      await tx
        .update(projectConfigs)
        .set({
          allowedFormats: ['VIDEO', 'MOTION', 'POST', 'CAROUSEL', 'AUDIO'],
        })
        .where(eq(projectConfigs.projectId, sergipeProject.id));
    }

    const existingMap = await tx
      .select()
      .from(projectSpreadsheetMappings)
      .where(eq(projectSpreadsheetMappings.projectId, sergipeProject.id))
      .limit(1);
    if (existingMap.length === 0) {
      await tx.insert(projectSpreadsheetMappings).values({
        projectId: sergipeProject.id,
        mappingJson: DEFAULT_SPREADSHEET_MAPPING,
        updatedBy: adminUser.id,
      });
    }
  });

  // CNSEG, ROADIS e ÚNICO — pré-cadastrados como "A definir" (sem inventar regras de negócio)
  for (const pendingProj of [cnsegProject, roadisProject, unicoProject]) {
    await withProjectContext(db, pendingProj.id, async (tx) => {
      const existingCfg = await tx
        .select()
        .from(projectConfigs)
        .where(eq(projectConfigs.projectId, pendingProj.id))
        .limit(1);
      if (existingCfg.length === 0) {
        await tx.insert(projectConfigs).values({
          projectId: pendingProj.id,
          brandKitJson: {
            clientLogoText: pendingProj.clientName.toUpperCase(),
            primaryColor: '#191F6C',
            secondaryColor: '#0F172A',
            accentColor: '#00D2D3',
            backgroundColor: '#121652',
            headingFont: 'Space Grotesk',
            bodyFont: 'Inter',
            footerText: `${pendingProj.clientName} × Lagos · A definir`,
            coBrandingEnforced: true,
          },
          enabledPeriodicities: ['MONTHLY'],
          defaultPeriodicity: 'MONTHLY',
          allowedStyles: ['INSTITUCIONAL'],
          defaultStyle: 'INSTITUCIONAL',
          allowedFormats: ['VIDEO'],
          defaultFormat: 'VIDEO',
          defaultAspectRatio: '16:9',
          voiceConfigJson: {
            voiceId: defaultVoice.voiceId,
            voiceName: defaultVoice.label,
            accent: defaultVoice.accent,
            gender: defaultVoice.gender,
            stability: 0.55,
            similarityBoost: 0.8,
            glossary: [pendingProj.clientName, 'Lagos'],
            autoDucking: true,
          },
          validationRulesJson: [
            { code: 'REQUIRED_PERIOD', label: 'A definir: validação de período', enabled: true, severity: 'WARNING' },
          ],
          avatarEnabled: false,
          allowInternalCartoonAvatar: false,
          allowHeygenRealistic: false,
          incompletePeriodPolicy: 'WARN_AND_CONFIRM',
          updatedBy: adminUser.id,
        });
      }

      const existingMap = await tx
        .select()
        .from(projectSpreadsheetMappings)
        .where(eq(projectSpreadsheetMappings.projectId, pendingProj.id))
        .limit(1);
      if (existingMap.length === 0) {
        await tx.insert(projectSpreadsheetMappings).values({
          projectId: pendingProj.id,
          mappingJson: DEFAULT_SPREADSHEET_MAPPING,
          updatedBy: adminUser.id,
        });
      }
    });
  }

  // Bibliotecas reutilizáveis (RF-O01 e RF-O02)
  const existingBrands = await db.select().from(brandKitLibrary).limit(1);
  if (existingBrands.length === 0) {
    await db.insert(brandKitLibrary).values([
      {
        name: 'Lagos Institucional Clássico',
        description: 'Identidade padrão Lagos Data Intelligence (Azul + Turquesa)',
        scopeProjectId: null,
        brandKitJson: {
          clientLogoText: 'CLIENTE',
          primaryColor: '#191F6C',
          secondaryColor: '#0F172A',
          accentColor: '#00D2D3',
          backgroundColor: '#121652',
          headingFont: 'Space Grotesk',
          bodyFont: 'Inter',
          footerText: 'Co-branding Cliente × Lagos Data Intelligence',
          coBrandingEnforced: true,
        },
        isSystemDefault: true,
        createdBy: adminUser.id,
      },
      {
        name: 'Editorial Documental Escuro',
        description: 'Paleta sóbria para relatórios de monitoramento e cobertura crítica',
        scopeProjectId: null,
        brandKitJson: {
          clientLogoText: 'CLIENTE',
          primaryColor: '#0B1120',
          secondaryColor: '#1E293B',
          accentColor: '#F59E0B',
          backgroundColor: '#090D16',
          headingFont: 'Space Grotesk',
          bodyFont: 'Inter',
          footerText: 'Lagos Editorial × Cliente',
          coBrandingEnforced: true,
        },
        isSystemDefault: true,
        createdBy: adminUser.id,
      },
    ]);
  }

  const existingTemplates = await db.select().from(templateLibrary).limit(1);
  if (existingTemplates.length === 0) {
    await db.insert(templateLibrary).values([
      {
        name: 'Relatório Executivo (6 Cenas)',
        description: 'Estrutura padrão Lagos: Capa, Sumário, Canais, Sentimento, Alertas e Ranking',
        scopeProjectId: null,
        visualStyle: 'INSTITUCIONAL',
        supportedFormatsJson: ['VIDEO', 'MOTION', 'POST', 'CAROUSEL', 'AUDIO'],
        defaultScenesCount: 6,
        sceneStructureJson: [
          { sceneType: 'COVER', label: 'Capa' },
          { sceneType: 'EXECUTIVE_SUMMARY', label: 'Sumário Executivo' },
          { sceneType: 'CHANNEL_COMPARISON', label: 'Online × Offline' },
          { sceneType: 'SENTIMENT', label: 'Distribuição de Sentimento' },
          { sceneType: 'CRITICAL_ALERTS', label: 'Alertas Críticos' },
          { sceneType: 'RANKING_CLOSING', label: 'Ranking e Fechamento' },
        ],
        isSystemDefault: true,
        createdBy: adminUser.id,
      },
      {
        name: 'Boletim Rápido & Redes (4 Cenas)',
        description: 'Versão enxuta otimizada para Motion, Post e Carrossel',
        scopeProjectId: null,
        visualStyle: 'MINIMALISTA',
        supportedFormatsJson: ['MOTION', 'POST', 'CAROUSEL', 'AUDIO', 'VIDEO'],
        defaultScenesCount: 4,
        sceneStructureJson: [
          { sceneType: 'COVER', label: 'Abertura' },
          { sceneType: 'EXECUTIVE_SUMMARY', label: 'Destaques' },
          { sceneType: 'TRENDS_COMPARISON', label: 'Tendência' },
          { sceneType: 'RANKING_CLOSING', label: 'Fechamento' },
        ],
        isSystemDefault: true,
        createdBy: adminUser.id,
      },
    ]);
  }

  // Gerar arquivos de exemplo em docs/exemplos
  const samplePdfPath = path.join(REPO_ROOT, 'docs', 'exemplos', 'FEBRABAN_Relatorio_Mensal_Setembro_2026.pdf');
  fs.mkdirSync(path.dirname(samplePdfPath), { recursive: true });
  const pdfBuf = await generateSampleFebrabanMonthlyPdf();
  fs.writeFileSync(samplePdfPath, pdfBuf);

  const sampleXlsxPath = path.join(REPO_ROOT, 'docs', 'exemplos', 'FEBRABAN_Modelo_Padrao_Indicadores.xlsx');
  const xlsxBuf = await generateSpreadsheetTemplate({
    mapping: DEFAULT_SPREADSHEET_MAPPING,
    format: 'xlsx',
    clientName: 'FEBRABAN',
  });
  fs.writeFileSync(sampleXlsxPath, xlsxBuf);

  return {
    adminUserId: adminUser.id,
    gestaoUserId: gestaoUser.id,
    febrabanAnalistaId: febrabanAnalista.id,
    febrabanAprovadorId: febrabanAprovador.id,
    febrabanClienteId: febrabanCliente.id,
    lagosInternoAnalistaId: lagosInternoAnalista.id,
    sergipeAnalistaId: sergipeAnalista.id,
    sergipeAprovadorId: sergipeAprovador.id,
    febrabanProjectId: febrabanProject.id,
    lagosInternalProjectId: lagosInternalProject.id,
    sergipeProjectId: sergipeProject.id,
    cnsegProjectId: cnsegProject.id,
    roadisProjectId: roadisProject.id,
    unicoProjectId: unicoProject.id,
  };
}

/**
 * Popula a série semanal modular de demonstração da FEBRABAN caso ainda não existam produções no projeto.
 */
export async function seedDemoSeriesIfEmpty(db: DatabaseClient, seeded: SeededContext) {
  await withProjectContext(db, seeded.febrabanProjectId, async (tx) => {
    const existing = await tx.select().from(productions).limit(1);
    if (existing.length > 0) return;

    const ai = new DeterministicStructuredAiAdapter();
    const demoIndicators = [
      {
        id: randomUUID(),
        indicatorKey: 'mentions_volume',
        label: 'Volume de menções',
        valueText: '1.480',
        numericValue: 1480,
        unit: 'publicações',
        deltaText: '+19%',
        category: 'KPI' as const,
        sourcePage: 1,
        sourceExcerpt: 'Volume semanal consolidado: 1.480 menções (+19%)',
        sentimentBase: null,
      },
      {
        id: randomUUID(),
        indicatorKey: 'estimated_reach',
        label: 'Alcance estimado',
        valueText: '9,2 milhões',
        numericValue: 9.2,
        unit: 'impactos',
        deltaText: '+10%',
        category: 'KPI' as const,
        sourcePage: 2,
        sourceExcerpt: 'Alcance estimado: 9,2 milhões (+10%)',
        sentimentBase: null,
      },
      {
        id: randomUUID(),
        indicatorKey: 'channel_online',
        label: 'Participação Online',
        valueText: '68%',
        numericValue: 68,
        unit: '%',
        deltaText: null,
        category: 'CHANNEL' as const,
        sourcePage: 3,
        sourceExcerpt: 'Online 68%',
        sentimentBase: null,
      },
      {
        id: randomUUID(),
        indicatorKey: 'channel_offline',
        label: 'Participação Offline',
        valueText: '32%',
        numericValue: 32,
        unit: '%',
        deltaText: null,
        category: 'CHANNEL' as const,
        sourcePage: 3,
        sourceExcerpt: 'Offline 32%',
        sentimentBase: null,
      },
      {
        id: randomUUID(),
        indicatorKey: 'sentiment_positive',
        label: 'Sentimento Positivo',
        valueText: '28%',
        numericValue: 28,
        unit: '%',
        deltaText: null,
        category: 'SENTIMENT' as const,
        sourcePage: 4,
        sourceExcerpt: 'Positivo 28%',
        sentimentBase: 'TOTAL_MENTIONS' as const,
      },
      {
        id: randomUUID(),
        indicatorKey: 'sentiment_neutral',
        label: 'Sentimento Neutro',
        valueText: '60%',
        numericValue: 60,
        unit: '%',
        deltaText: null,
        category: 'SENTIMENT' as const,
        sourcePage: 4,
        sourceExcerpt: 'Neutro 60%',
        sentimentBase: 'TOTAL_MENTIONS' as const,
      },
      {
        id: randomUUID(),
        indicatorKey: 'sentiment_negative',
        label: 'Sentimento Negativo',
        valueText: '12%',
        numericValue: 12,
        unit: '%',
        deltaText: null,
        category: 'SENTIMENT' as const,
        sourcePage: 4,
        sourceExcerpt: 'Negativo 12%',
        sentimentBase: 'TOTAL_MENTIONS' as const,
      },
      {
        id: randomUUID(),
        indicatorKey: 'alerts_leandro_vilain',
        label: 'Alertas Leandro Vilain',
        valueText: '3',
        numericValue: 3,
        unit: 'alertas',
        deltaText: null,
        category: 'ALERT' as const,
        sourcePage: 5,
        sourceExcerpt: 'Alertas Leandro Vilain: 3',
        sentimentBase: 'ALERTS_SENT' as const,
      },
      {
        id: randomUUID(),
        indicatorKey: 'alerts_febraban',
        label: 'Alertas FEBRABAN',
        valueText: '8',
        numericValue: 8,
        unit: 'alertas',
        deltaText: null,
        category: 'ALERT' as const,
        sourcePage: 5,
        sourceExcerpt: 'Alertas FEBRABAN: 8',
        sentimentBase: 'ALERTS_SENT' as const,
      },
      {
        id: randomUUID(),
        indicatorKey: 'alerts_total',
        label: 'Total Geral de Alertas',
        valueText: '14',
        numericValue: 14,
        unit: 'alertas',
        deltaText: null,
        category: 'ALERT' as const,
        sourcePage: 5,
        sourceExcerpt: 'Total Geral de Alertas: 14',
        sentimentBase: 'ALERTS_SENT' as const,
      },
    ];

    const seriesSlots = await ai.generateSeriesScripts({
      projectName: 'FEBRABAN',
      clientName: 'FEBRABAN',
      referencePeriod: 'Semana 42 · Outubro 2026',
      periodicity: 'WEEKLY',
      segments: [],
      indicators: demoIndicators,
    });

    const seriesGroupId = randomUUID();

    for (const item of seriesSlots) {
      const [prod] = await tx
        .insert(productions)
        .values({
          projectId: seeded.febrabanProjectId,
          title: `A Semana da FEBRABAN · ${item.slot.label}`,
          periodicity: 'WEEKLY',
          outputFormat: 'VIDEO',
          referencePeriod: 'Semana 42 · Outubro 2026',
          selectedStyle: 'INSTITUCIONAL',
          selectedVoiceId: ELEVENLABS_PTBR_VOICES[0].voiceId,
          avatarMode: 'NONE',
          status: 'SCRIPT_DRAFT',
          seriesGroupId,
          seriesSlot: item.slot.slot,
          seriesSectionKey: item.slot.key,
          createdBy: seeded.adminUserId,
        })
        .returning();

      await tx.insert(extractedIndicators).values(
        demoIndicators.map((ind) => ({
          projectId: seeded.febrabanProjectId,
          productionId: prod.id,
          sourceKind: 'PDF',
          indicatorKey: ind.indicatorKey,
          label: ind.label,
          valueText: ind.valueText,
          numericValue: ind.numericValue,
          unit: ind.unit,
          deltaText: ind.deltaText,
          category: ind.category,
          sourcePage: ind.sourcePage,
          sourceExcerpt: ind.sourceExcerpt,
          sentimentBase: ind.sentimentBase,
          isLocked: true,
        })),
      );

      await tx.insert(validationRuns).values({
        projectId: seeded.febrabanProjectId,
        productionId: prod.id,
        overallPassed: true,
        checksJson: [
          { ruleCode: 'SENTIMENT_SUM_100', label: 'Sentimento consistente (99%–101%)', status: 'PASSED', detail: '28% + 60% + 12% = 100%' },
          { ruleCode: 'ALERTS_VILAIN_LTE_FEBRABAN', label: 'Alertas Leandro Vilain <= FEBRABAN', status: 'PASSED', detail: '3 <= 8' },
          { ruleCode: 'ALERTS_FEBRABAN_LTE_TOTAL', label: 'Alertas FEBRABAN <= Total', status: 'PASSED', detail: '8 <= 14' },
        ],
        validatedBy: seeded.adminUserId,
      });

      const [sv] = await tx
        .insert(scriptVersions)
        .values({
          projectId: seeded.febrabanProjectId,
          productionId: prod.id,
          versionNumber: 1,
          origin: 'AI_INITIAL',
          changeSummary: `Pacote inicial ${item.slot.label} pronto para revisão`,
          scenesJson: item.scenes,
          totalDurationSec: item.scenes.reduce((acc, s) => acc + s.durationSec, 0),
          approvalStatus: 'PENDING',
          createdBy: seeded.adminUserId,
        })
        .returning();

      await tx
        .update(productions)
        .set({ currentScriptVersionId: sv.id })
        .where(eq(productions.id, prod.id));
    }
  });
}

// Execução direta via linha de comando ao rodar `npm run seed`
const isDirectCli =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].endsWith('seed.ts');

if (isDirectCli) {
  const cfg = loadConfig();
  const handle = await createDatabase({
    databaseUrl: cfg.databaseUrl || undefined,
    pgliteDataDir: cfg.pgliteDataDir,
  });
  try {
    const result = await runSeed(handle.db, cfg.defaultDriveExportFolderId);
    await seedDemoSeriesIfEmpty(handle.db, result);
    console.log('Seed concluído com sucesso:', result);
  } finally {
    await handle.close();
  }
}
