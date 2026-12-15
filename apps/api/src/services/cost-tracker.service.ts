/**
 * Serviço de FinOps e rastreamento de custos da plataforma Lagos.
 * Registra o consumo unitário por provedor (LLM, ElevenLabs, HeyGen e Renderização)
 * no livro-razão do projeto e gera resumos financeiros consolidados.
 */
import { and, desc, eq } from 'drizzle-orm';
import type { CostProvider } from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { withProjectContext } from '../db/rls.js';
import { costLedgerEntries } from '../db/schema.js';

// Tabela de tarifas unitárias estimadas em USD por provedor e unidade de cobrança
const UNIT_RATE_USD: Record<CostProvider, { rate: number; unitType: string }> = {
  AI_LLM: { rate: 0.0025, unitType: '1k_tokens' },
  ELEVENLABS: { rate: 0.00018, unitType: 'characters' },
  HEYGEN: { rate: 0.045, unitType: 'seconds' },
  RENDERING: { rate: 0.002, unitType: 'seconds' },
};

/**
 * Registra uma entrada de custo no livro-razão (cost_ledger_entries) do projeto,
 * calculando o valor estimado em USD com base na tarifa unitária ou usando valor sobrescrito.
 */
export async function recordProjectCost(params: {
  db: DatabaseClient;
  projectId: string;
  productionId?: string | null;
  provider: CostProvider;
  operation: string;
  units: number;
  userId?: string | null;
  metadata?: Record<string, unknown>;
  overrideCostUsd?: number;
}) {
  const rateSpec = UNIT_RATE_USD[params.provider];
  const estimatedCostUsd =
    params.overrideCostUsd !== undefined
      ? params.overrideCostUsd
      : Number((Math.max(0, params.units) * rateSpec.rate).toFixed(6));

  return withProjectContext(params.db, params.projectId, async (tx) => {
    const [inserted] = await tx
      .insert(costLedgerEntries)
      .values({
        projectId: params.projectId,
        productionId: params.productionId ?? null,
        provider: params.provider,
        operation: params.operation,
        units: params.units,
        unitType: rateSpec.unitType,
        estimatedCostUsd,
        metadataJson: params.metadata ?? {},
        createdBy: params.userId ?? null,
      })
      .returning();
    return inserted;
  });
}

/**
 * Consulta e agrega os custos registrados de um projeto (ou de uma produção específica),
 * retornando o total geral em USD, os totais por provedor e o histórico de lançamentos.
 */
export async function getProjectCostSummary(params: {
  db: DatabaseClient;
  projectId: string;
  productionId?: string;
}) {
  return withProjectContext(params.db, params.projectId, async (tx) => {
    const rows = params.productionId
      ? await tx
          .select()
          .from(costLedgerEntries)
          .where(
            and(
              eq(costLedgerEntries.projectId, params.projectId),
              eq(costLedgerEntries.productionId, params.productionId),
            ),
          )
          .orderBy(desc(costLedgerEntries.createdAt))
      : await tx
          .select()
          .from(costLedgerEntries)
          .where(eq(costLedgerEntries.projectId, params.projectId))
          .orderBy(desc(costLedgerEntries.createdAt));

    const byProvider: Record<string, { totalCostUsd: number; totalUnits: number; entriesCount: number }> = {
      AI_LLM: { totalCostUsd: 0, totalUnits: 0, entriesCount: 0 },
      ELEVENLABS: { totalCostUsd: 0, totalUnits: 0, entriesCount: 0 },
      HEYGEN: { totalCostUsd: 0, totalUnits: 0, entriesCount: 0 },
      RENDERING: { totalCostUsd: 0, totalUnits: 0, entriesCount: 0 },
    };

    let grandTotalUsd = 0;
    for (const row of rows) {
      grandTotalUsd += row.estimatedCostUsd;
      if (!byProvider[row.provider]) {
        byProvider[row.provider] = { totalCostUsd: 0, totalUnits: 0, entriesCount: 0 };
      }
      byProvider[row.provider].totalCostUsd = Number(
        (byProvider[row.provider].totalCostUsd + row.estimatedCostUsd).toFixed(6),
      );
      byProvider[row.provider].totalUnits += row.units;
      byProvider[row.provider].entriesCount += 1;
    }

    return {
      projectId: params.projectId,
      productionId: params.productionId ?? null,
      grandTotalUsd: Number(grandTotalUsd.toFixed(6)),
      byProvider,
      entries: rows,
    };
  });
}
