/**
 * Serviço de histórico e trilha de auditoria da plataforma Lagos.
 * Centraliza a gravação de eventos de alteração e ações operacionais por projeto e produção.
 */
import type { AuthUserContext, ProjectRole } from '@lagos/shared';
import type { DbTransaction } from '../db/rls.js';
import { changeHistory } from '../db/schema.js';

/**
 * Registra um evento de auditoria na tabela `change_history` dentro da transação atual,
 * preservando a identificação e o papel do ator responsável pela ação.
 */
export async function recordHistory(
  tx: DbTransaction,
  params: {
    projectId: string;
    productionId?: string | null;
    actionType: string;
    summary: string;
    details?: Record<string, unknown>;
    actor: AuthUserContext;
    actorProjectRole: ProjectRole | null;
  },
): Promise<void> {
  await tx.insert(changeHistory).values({
    projectId: params.projectId,
    productionId: params.productionId ?? null,
    actionType: params.actionType,
    summary: params.summary,
    detailsJson: params.details ?? {},
    actorUserId: params.actor.userId,
    actorName: params.actor.name,
    actorRole: params.actorProjectRole ?? params.actor.globalRole,
  });
}
