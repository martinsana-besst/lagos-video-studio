import {
  DEFAULT_LAGOS_BRAND,
  type AvatarMode,
  type EditingMode,
  type OutputFormat,
  type Periodicity,
  type ProductionStatus,
} from './constants.js';
import type { BrandKit } from './schemas.js';

export class DomainRuleError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 403) {
    super(message);
    this.name = 'DomainRuleError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function assertDualBranding(brandKit: BrandKit): void {
  if (
    !brandKit.coBrandingEnforced ||
    !brandKit.clientLogoText.trim() ||
    !DEFAULT_LAGOS_BRAND.brandName
  ) {
    throw new DomainRuleError(
      'DUAL_BRANDING_REQUIRED',
      'Toda saída exige identidade visual do cliente e da Lagos (RF-P08), sem opção de desativar.',
      400,
    );
  }
}

export function assertAvatarAllowedForProject(params: {
  isInternalProject: boolean;
  avatarMode: AvatarMode;
  avatarEnabled?: boolean;
  allowInternalCartoonAvatar?: boolean;
  allowHeygenRealistic?: boolean;
}): void {
  if (params.avatarMode === 'NONE') return;

  if (params.avatarEnabled === false) {
    throw new DomainRuleError(
      'AVATAR_DISABLED_FOR_PROJECT',
      'Avatar está desativado nas configurações deste projeto (RF-P06).',
      403,
    );
  }

  if (params.avatarMode === 'CARTOON_ANIME') {
    if (!params.isInternalProject || params.allowInternalCartoonAvatar === false) {
      throw new DomainRuleError(
        'INTERNAL_AVATAR_FORBIDDEN_FOR_CLIENT',
        'Avatar cartoon/anime é restrito a uso interno e nunca pode ser utilizado ou exportado para cliente (RF-P06a).',
        403,
      );
    }
  }

  if (params.avatarMode === 'HEYGEN_REALISTIC' && params.allowHeygenRealistic === false) {
    throw new DomainRuleError(
      'HEYGEN_AVATAR_NOT_ALLOWED',
      'Avatar realista (HeyGen) não está habilitado para o perfil deste projeto (RF-P06b).',
      403,
    );
  }
}

export function assertManualEditingAllowed(params: {
  editingMode?: EditingMode;
  ricModePaused?: boolean;
}): void {
  if (params.editingMode !== 'MANUAL_RIC' || params.ricModePaused !== false) {
    throw new DomainRuleError(
      'MANUAL_RIC_MODE_PAUSED',
      'Edição manual (Versão RIC) está pausada para este projeto (RF-N06). Utilize a edição via prompt ou ative o modo RIC em Configurações.',
      403,
    );
  }
}

export function assertClientFolderDeliveryAllowed(params: {
  isInternalProject: boolean;
  avatarMode: AvatarMode;
  clientDriveFolderId: string | null | undefined;
}): void {
  if (params.avatarMode === 'CARTOON_ANIME') {
    throw new DomainRuleError(
      'INTERNAL_AVATAR_FORBIDDEN_FOR_CLIENT',
      'Bloqueio RF-P06a: saída com avatar cartoon/anime é estritamente interna e não pode ser movida ou entregue para pasta de cliente.',
      403,
    );
  }
  if (!params.clientDriveFolderId || !params.clientDriveFolderId.trim()) {
    throw new DomainRuleError(
      'CLIENT_DRIVE_FOLDER_MISSING',
      'Este projeto ainda não possui pasta do cliente no Google Drive configurada para entrega (RF-E06).',
      422,
    );
  }
}

export function assertExportAllowed(params: {
  productionStatus: ProductionStatus;
  currentScriptVersionId: string | null;
  activeRenderJob: {
    id: string;
    scriptVersionId: string;
    status: string;
    outputVideoStorageKey: string | null;
  } | null;
  finalApproval: {
    id: string;
    decision: string;
    scriptVersionId: string;
    renderJobId: string | null;
  } | null;
}): void {
  const { productionStatus, currentScriptVersionId, activeRenderJob, finalApproval } = params;

  if (!activeRenderJob || activeRenderJob.status !== 'COMPLETED' || !activeRenderJob.outputVideoStorageKey) {
    throw new DomainRuleError(
      'EXPORT_REQUIRES_COMPLETED_RENDER',
      'É necessário concluir a renderização do vídeo antes de exportar.',
      422,
    );
  }

  if (
    !finalApproval ||
    finalApproval.decision !== 'APPROVED' ||
    finalApproval.renderJobId !== activeRenderJob.id ||
    finalApproval.scriptVersionId !== currentScriptVersionId ||
    (productionStatus !== 'FINAL_APPROVED' && productionStatus !== 'EXPORTED')
  ) {
    throw new DomainRuleError(
      'EXPORT_REQUIRES_FINAL_APPROVAL',
      'Exportação bloqueada: nenhum vídeo pode ser exportado sem aprovação humana final da versão atual (RF-V04).',
      403,
    );
  }
}

const PERIODICITY_FILENAME_LABEL: Record<Periodicity, string> = {
  MONTHLY: 'MENSAL',
  WEEKLY: 'SEMANAL',
  QUARTERLY: 'TRIMESTRAL',
  DAILY: 'DIARIO',
  ON_DEMAND: 'SOB_DEMANDA',
};

const FORMAT_EXTENSION_MAP: Record<OutputFormat, string> = {
  VIDEO: 'mp4',
  MOTION: 'mp4',
  POST: 'svg',
  CAROUSEL: 'json',
  AUDIO: 'wav',
};

export function buildStandardExportFilename(params: {
  projectSlug: string;
  referencePeriod: string;
  versionNumber: number;
  periodicity?: Periodicity;
  outputFormat?: OutputFormat;
  productionTitle?: string;
  clientName?: string;
}): string {
  const sanitize = (input: string) =>
    input
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toUpperCase();

  const clientSegment = sanitize(params.clientName?.trim() || params.projectSlug);
  const periodLabel = PERIODICITY_FILENAME_LABEL[params.periodicity ?? 'MONTHLY'];
  const period = sanitize(params.referencePeriod);
  const ver = String(params.versionNumber).padStart(2, '0');
  const format = params.outputFormat ?? 'VIDEO';
  const ext = FORMAT_EXTENSION_MAP[format];
  const formatSuffix = format === 'VIDEO' ? '' : `_${format}`;

  if (params.productionTitle && params.productionTitle.trim()) {
    const rawTitle = sanitize(params.productionTitle);
    const shortTitle = rawTitle
      .split('_')
      .filter((w) => w && w !== clientSegment)
      .slice(0, 4)
      .join('_')
      .slice(0, 36);
    const titlePart = shortTitle ? `_${shortTitle}` : `_${periodLabel}`;
    return `${clientSegment}_${period}${titlePart}${formatSuffix}_v${ver}.${ext}`;
  }

  return `${clientSegment}_${periodLabel}_${period}${formatSuffix}_v${ver}.${ext}`;
}

export const OFFICIAL_DRIVE_ROOT_FOLDER_ID = '1uOLoQ0__JO6i2RPfOChOneIePMkVWvm5';

export const OFFICIAL_CLIENT_DRIVE_SUBFOLDERS: Record<string, string> = {
  febraban: 'FEBRABAN',
  cnseg: 'CNSEG',
  'gov-sergipe': 'GOV SERGIPE',
  roadis: 'ROADIS',
  unico: 'ÚNICO',
  'lagos-institucional': 'Institucional Lagos',
};

export function resolveClientDriveSubfolderName(project: {
  slug: string;
  clientName: string;
  name?: string;
  isInternal: boolean;
  driveSubfolderName?: string | null;
}): string {
  if (project.driveSubfolderName && project.driveSubfolderName.trim()) {
    return project.driveSubfolderName.trim();
  }

  const slugLower = project.slug.trim().toLowerCase();
  const clientLower = project.clientName.trim().toLowerCase();

  if (project.isInternal || slugLower.includes('lagos')) return 'Institucional Lagos';
  if (slugLower.includes('febraban') || clientLower.includes('febraban')) return 'FEBRABAN';
  if (slugLower.includes('cnseg') || clientLower.includes('cnseg')) return 'CNSEG';
  if (slugLower.includes('sergipe') || clientLower.includes('sergipe')) return 'GOV SERGIPE';
  if (slugLower.includes('roadis') || clientLower.includes('roadis')) return 'ROADIS';
  if (slugLower.includes('unico') || slugLower.includes('único') || clientLower.includes('único')) {
    return 'ÚNICO';
  }
  const clean = (project.clientName || project.name || '').trim();
  return clean || project.slug.trim();
}

export function assertExportSubfolderAllowedForAvatar(params: {
  isInternalProject: boolean;
  avatarMode: AvatarMode;
  targetSubfolderName: string;
}): void {
  if (params.avatarMode !== 'CARTOON_ANIME') return;

  const normalizedSub = params.targetSubfolderName.trim().toLowerCase();
  if (!params.isInternalProject || normalizedSub !== 'institucional lagos') {
    throw new DomainRuleError(
      'INTERNAL_AVATAR_FORBIDDEN_FOR_CLIENT',
      'Bloqueio de segurança: vídeos com Avatar Ilustrado / Cartoon são de uso interno e só podem ser enviados para a subpasta "Institucional Lagos", nunca para pastas de clientes externos.',
      403,
    );
  }
}

export function extractGoogleSpreadsheetId(urlOrId: string): string | null {
  const trimmed = urlOrId.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match) return match[1];
  if (/^[a-zA-Z0-9-_]{6,}$/.test(trimmed)) return trimmed;
  return null;
}
