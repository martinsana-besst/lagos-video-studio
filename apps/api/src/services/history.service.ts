import type { AuthUserContext, ProjectRole } from '@lagos/shared';
import type { DbTransaction } from '../db/rls.js';
import { changeHistory } from '../db/schema.js';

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
