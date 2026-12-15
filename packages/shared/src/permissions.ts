/**
 * @file Matriz de autorização RBAC (Controle de Acesso Baseado em Papéis) do Estúdio de Vídeos Automatizados Lagos.
 * Define predicados puros para validar permissões globais (`ADMIN_LAGOS`, `GESTAO_PROJETOS`) e
 * permissões por projeto (`PROJECT_ADMIN`, `ANALISTA`, `APROVADOR`, `CLIENTE_VIEW`).
 */
import type { GlobalRole, ProjectRole } from './constants.js';

/** Contexto mínimo do usuário autenticado usado nas checagens de permissão. */
export interface AuthUserContext {
  userId: string;
  email: string;
  name: string;
  globalRole: GlobalRole;
}

/** Verifica se o usuário possui perfil de administrador global da plataforma Lagos. */
export function isGlobalAdmin(user: AuthUserContext): boolean {
  return user.globalRole === 'ADMIN_LAGOS';
}

/** Verifica se o usuário pode configurar pastas raiz ou de destino no Google Drive. */
export function canConfigureDriveFolder(user: AuthUserContext): boolean {
  return user.globalRole === 'ADMIN_LAGOS' || user.globalRole === 'GESTAO_PROJETOS';
}

/** Verifica se o usuário tem permissão para criar novos projetos no estúdio. */
export function canCreateProjects(user: AuthUserContext): boolean {
  return user.globalRole === 'ADMIN_LAGOS';
}

/** Verifica se o usuário pode visualizar o projeto (administrador global ou membro atribuído). */
export function canViewProject(
  user: AuthUserContext,
  projectRole: ProjectRole | null,
): boolean {
  if (isGlobalAdmin(user)) return true;
  return projectRole !== null;
}

/** Verifica se o usuário pode alterar configurações estruturais e BrandKit do projeto. */
export function canConfigureProject(
  user: AuthUserContext,
  projectRole: ProjectRole | null,
): boolean {
  if (isGlobalAdmin(user)) return true;
  return projectRole === 'PROJECT_ADMIN';
}

/** Verifica se o usuário pode editar produções, roteiros e dados de entrada no projeto. */
export function canEditProduction(
  user: AuthUserContext,
  projectRole: ProjectRole | null,
): boolean {
  if (isGlobalAdmin(user)) return true;
  return projectRole === 'PROJECT_ADMIN' || projectRole === 'ANALISTA';
}

/** Verifica se o usuário pode aprovar roteiros para liberação de renderização. */
export function canApproveScript(
  user: AuthUserContext,
  projectRole: ProjectRole | null,
): boolean {
  if (isGlobalAdmin(user)) return true;
  return projectRole === 'PROJECT_ADMIN' || projectRole === 'APROVADOR';
}

/** Verifica se o usuário pode registrar a aprovação humana final do vídeo renderizado. */
export function canApproveFinalVideo(
  user: AuthUserContext,
  projectRole: ProjectRole | null,
): boolean {
  if (isGlobalAdmin(user)) return true;
  return projectRole === 'PROJECT_ADMIN' || projectRole === 'APROVADOR';
}

/** Indica se o usuário atua exclusivamente em modo leitura como cliente (`CLIENTE_VIEW`). */
export function isClientViewOnly(
  user: AuthUserContext,
  projectRole: ProjectRole | null,
): boolean {
  return !isGlobalAdmin(user) && projectRole === 'CLIENTE_VIEW';
}

/** Verifica se o usuário pode exportar vídeos já aprovados para o destino configurado. */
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

/** Verifica se o usuário tem autorização para excluir uma produção do projeto. */
export function canDeleteProduction(
  user: AuthUserContext,
  projectRole: ProjectRole | null,
): boolean {
  if (isGlobalAdmin(user) || user.globalRole === 'GESTAO_PROJETOS') return true;
  return projectRole === 'PROJECT_ADMIN' || projectRole === 'ANALISTA';
}
