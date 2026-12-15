import type { GlobalRole, ProjectRole } from './constants.js';

export interface AuthUserContext {
  userId: string;
  email: string;
  name: string;
  globalRole: GlobalRole;
}

export function isGlobalAdmin(user: AuthUserContext): boolean {
  return user.globalRole === 'ADMIN_LAGOS';
}

export function canConfigureDriveFolder(user: AuthUserContext): boolean {
  return user.globalRole === 'ADMIN_LAGOS' || user.globalRole === 'GESTAO_PROJETOS';
}

export function canCreateProjects(user: AuthUserContext): boolean {
  return user.globalRole === 'ADMIN_LAGOS';
}

export function canViewProject(
  user: AuthUserContext,
  projectRole: ProjectRole | null,
): boolean {
  if (isGlobalAdmin(user)) return true;
  return projectRole !== null;
}

export function canConfigureProject(
  user: AuthUserContext,
  projectRole: ProjectRole | null,
): boolean {
  if (isGlobalAdmin(user)) return true;
  return projectRole === 'PROJECT_ADMIN';
}

export function canEditProduction(
  user: AuthUserContext,
  projectRole: ProjectRole | null,
): boolean {
  if (isGlobalAdmin(user)) return true;
  return projectRole === 'PROJECT_ADMIN' || projectRole === 'ANALISTA';
}

export function canApproveScript(
  user: AuthUserContext,
  projectRole: ProjectRole | null,
): boolean {
  if (isGlobalAdmin(user)) return true;
  return projectRole === 'PROJECT_ADMIN' || projectRole === 'APROVADOR';
}

export function canApproveFinalVideo(
  user: AuthUserContext,
  projectRole: ProjectRole | null,
): boolean {
  if (isGlobalAdmin(user)) return true;
  return projectRole === 'PROJECT_ADMIN' || projectRole === 'APROVADOR';
}

export function isClientViewOnly(
  user: AuthUserContext,
  projectRole: ProjectRole | null,
): boolean {
  return !isGlobalAdmin(user) && projectRole === 'CLIENTE_VIEW';
}

export function canExportProduction(
  user: AuthUserContext,
  projectRole: ProjectRole | null,
): boolean {
  if (isGlobalAdmin(user)) return true;
  return (
    projectRole === 'PROJECT_ADMIN' ||
    projectRole === 'ANALISTA' ||
    projectRole === 'APROVADOR'
  );
}

export function canDeleteProduction(
  user: AuthUserContext,
  projectRole: ProjectRole | null,
): boolean {
  if (isGlobalAdmin(user) || user.globalRole === 'GESTAO_PROJETOS') return true;
  return projectRole === 'PROJECT_ADMIN' || projectRole === 'ANALISTA';
}
