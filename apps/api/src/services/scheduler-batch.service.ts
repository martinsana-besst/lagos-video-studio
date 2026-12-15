/**
 * Serviço de agendamentos recorrentes e produção em lote da plataforma Lagos.
 * Executa disparos automáticos de agendamentos ativos (com controle de janela/cooldown),
 * cria produções em lote com roteiros iniciais e mantém o worker em segundo plano.
 */
import { eq } from 'drizzle-orm';
import type { AuthUserContext, ProjectRole, ScriptScene } from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { withProjectContext } from '../db/rls.js';
import {
  productionBatches,
  productionSchedules,
  productions,
  projectConfigs,
  scriptVersions,
  users,
} from '../db/schema.js';
import { recordHistory } from './history.service.js';

/**
 * Executa um agendamento recorrente criando uma nova produção com a periodicidade,
 * formato e estilo definidos no agendamento do projeto.
 */
export async function triggerScheduleExecution(params: {
  db: DatabaseClient;
  projectId: string;
  scheduleId: string;
  actor: AuthUserContext;
  actorRole: ProjectRole | null;
}) {
  return withProjectContext(params.db, params.projectId, async (tx) => {
    const [schedule] = await tx
      .select()
      .from(productionSchedules)
      .where(eq(productionSchedules.id, params.scheduleId));
    if (!schedule) throw new Error('Agendamento não encontrado');

    const [cfg] = await tx
      .select()
      .from(projectConfigs)
      .where(eq(projectConfigs.projectId, params.projectId));

    const now = new Date();
    const refPeriod = `Agendamento ${now.toISOString().slice(0, 10)}`;

    const [prod] = await tx
      .insert(productions)
      .values({
        projectId: params.projectId,
        title: `${schedule.name} · ${now.toISOString().slice(0, 10)}`,
        periodicity: schedule.periodicity,
        outputFormat: schedule.outputFormat,
        referencePeriod: refPeriod,
        selectedStyle: schedule.visualStyle,
        selectedVoiceId: cfg?.voiceConfigJson.voiceId ?? 'pt-br-ricardo-exec',
        status: 'DRAFT_UPLOAD',
        createdBy: params.actor.userId,
      })
      .returning();

    await tx
      .update(productionSchedules)
      .set({ lastRunAt: now })
      .where(eq(productionSchedules.id, schedule.id));

    await recordHistory(tx, {
      projectId: params.projectId,
      productionId: prod.id,
      actionType: 'SCHEDULE_TRIGGERED',
      summary: `Agendamento "${schedule.name}" executado (${schedule.periodicity} / ${schedule.outputFormat})`,
      details: { scheduleId: schedule.id },
      actor: params.actor,
      actorProjectRole: params.actorRole,
    });

    return { schedule, production: prod };
  });
}

/**
 * Produção em lote: cria múltiplas produções e roteiros iniciais no mesmo projeto.
 */
export async function createAndProcessBatch(params: {
  db: DatabaseClient;
  projectId: string;
  name: string;
  items: Array<{
    title: string;
    periodicity: string;
    outputFormat: string;
    referencePeriod: string;
    visualStyle?: string;
    sourceText?: string;
  }>;
  actor: AuthUserContext;
  actorRole: ProjectRole | null;
}) {
  return withProjectContext(params.db, params.projectId, async (tx) => {
    const [cfg] = await tx
      .select()
      .from(projectConfigs)
      .where(eq(projectConfigs.projectId, params.projectId));

    const processedItems: Array<{
      title: string;
      periodicity: string;
      outputFormat: string;
      referencePeriod: string;
      productionId: string;
      status: string;
    }> = [];

    for (const item of params.items) {
      const style = item.visualStyle ?? cfg?.defaultStyle ?? 'INSTITUCIONAL';
      const [prod] = await tx
        .insert(productions)
        .values({
          projectId: params.projectId,
          title: item.title,
          periodicity: item.periodicity,
          outputFormat: item.outputFormat,
          referencePeriod: item.referencePeriod,
          selectedStyle: style,
          selectedVoiceId: cfg?.voiceConfigJson.voiceId ?? 'pt-br-ricardo-exec',
          status: 'SCRIPT_DRAFT',
          createdBy: params.actor.userId,
        })
        .returning();

      const defaultScenes: ScriptScene[] = [
        {
          sceneNumber: 1,
          sceneType: 'COVER',
          title: 'Abertura',
          narrationText: `${item.title} referente a ${item.referencePeriod}.`,
          onScreenTitle: item.title,
          onScreenSubtitle: item.referencePeriod,
          durationSec: 5,
          sourceCitation: 'Produção em lote',
          lockedIndicators: [],
          visualData: {},
        },
        {
          sceneNumber: 2,
          sceneType: 'EXECUTIVE_SUMMARY',
          title: 'Destaques',
          narrationText:
            item.sourceText?.trim() ||
            `Síntese automatizada de ${item.referencePeriod} com identidade visual aplicada.`,
          onScreenTitle: 'Principais destaques',
          onScreenSubtitle: `${item.outputFormat} · ${style}`,
          durationSec: 10,
          sourceCitation: 'Produção em lote',
          lockedIndicators: [],
          visualData: {},
        },
      ];

      const [sv] = await tx
        .insert(scriptVersions)
        .values({
          projectId: params.projectId,
          productionId: prod.id,
          versionNumber: 1,
          origin: 'AI_GENERATED',
          changeSummary: `Roteiro inicial criado em lote (${params.name})`,
          scenesJson: defaultScenes,
          totalDurationSec: 15,
          approvalStatus: 'PENDING',
          createdBy: params.actor.userId,
        })
        .returning();

      await tx
        .update(productions)
        .set({ currentScriptVersionId: sv.id })
        .where(eq(productions.id, prod.id));

      processedItems.push({
        title: item.title,
        periodicity: item.periodicity,
        outputFormat: item.outputFormat,
        referencePeriod: item.referencePeriod,
        productionId: prod.id,
        status: 'CREATED',
      });
    }

    const [batch] = await tx
      .insert(productionBatches)
      .values({
        projectId: params.projectId,
        name: params.name,
        status: 'COMPLETED',
        totalItems: processedItems.length,
        completedItems: processedItems.length,
        itemsJson: processedItems,
        createdBy: params.actor.userId,
      })
      .returning();

    await recordHistory(tx, {
      projectId: params.projectId,
      actionType: 'BATCH_PRODUCTION_CREATED',
      summary: `Lote "${params.name}" concluído com ${batch.totalItems} produção(ões)`,
      details: { batchId: batch.id, itemsCount: batch.totalItems },
      actor: params.actor,
      actorProjectRole: params.actorRole,
    });

    return batch;
  });
}

/**
 * Worker de agendamentos recorrentes (RF-D03): verifica periodicamente projetos com
 * agendamentos ATIVOS cujo `nextRunAt` já venceu, respeitando o cooldown mínimo por
 * periodicidade, e retorna uma função de encerramento para interromper o intervalo.
 */
export function startScheduleWorker(db: DatabaseClient, intervalMs = 60_000): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const [adminUser] = await db
        .select()
        .from(users)
        .where(eq(users.globalRole, 'ADMIN_LAGOS'))
        .limit(1);
      if (!adminUser) return;
      const systemActor: AuthUserContext = {
        userId: adminUser.id,
        name: adminUser.name,
        email: adminUser.email,
        globalRole: 'ADMIN_LAGOS',
      };
      const allProjects = await db.select().from(productionSchedules).catch(() => []);
      const now = Date.now();
      for (const sched of allProjects) {
        if (sched.status !== 'ACTIVE') continue;
        const lastRun = sched.lastRunAt ? new Date(sched.lastRunAt).getTime() : 0;
        const minCooldownMs =
          sched.periodicity === 'DAILY'
            ? 23 * 60 * 60 * 1000
            : sched.periodicity === 'WEEKLY'
              ? 6 * 24 * 60 * 60 * 1000
              : 27 * 24 * 60 * 60 * 1000;
        if (lastRun > 0 && now - lastRun < minCooldownMs) continue;
        // Apenas dispara automaticamente se nextRunAt já venceu
        if (sched.nextRunAt && new Date(sched.nextRunAt).getTime() <= now) {
          await triggerScheduleExecution({
            db,
            projectId: sched.projectId,
            scheduleId: sched.id,
            actor: systemActor,
            actorRole: 'PROJECT_ADMIN',
          }).catch(() => {});
        }
      }
    } finally {
      running = false;
    }
  };

  const handle = setInterval(() => {
    void tick();
  }, intervalMs);

  return () => clearInterval(handle);
}
