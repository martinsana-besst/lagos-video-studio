/**
 * Serviço de conectores de dados externos da plataforma Lagos.
 * Gerencia a busca HTTP (JSON ou CSV) em APIs e bases externas configuradas no projeto,
 * resolvendo credenciais via variáveis de ambiente e persistindo indicadores e histórico.
 */
import { eq } from 'drizzle-orm';
import type { AuthUserContext, ProjectRole } from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { withProjectContext } from '../db/rls.js';
import {
  extractedIndicators,
  productions,
  projectConfigs,
  projectDataConnectors,
} from '../db/schema.js';
import { recordHistory } from './history.service.js';

/**
 * Representa um indicador normalizado retornado por um conector externo.
 */
export interface SyncedIndicatorItem {
  indicatorKey: string;
  label: string;
  valueText: string;
  numericValue?: number | null;
  deltaText?: string | null;
  category?: string;
  period?: string;
}

/**
 * Resultado bruto da coleta HTTP realizada por um conector de dados.
 */
export interface ConnectorFetchResult {
  items: SyncedIndicatorItem[];
  sourceLabel: string;
  rawStatus: string;
}

/**
 * Assinatura da função responsável por executar a requisição HTTP do conector (permite injeção em testes).
 */
export type ConnectorHttpFetcher = (params: {
  endpointUrl: string;
  headers: Record<string, string>;
  connectorType: string;
}) => Promise<ConnectorFetchResult>;

/**
 * Implementação padrão de coleta HTTP para conectores JSON e CSV_URL.
 * Faz o parse da resposta em itens de indicadores padronizados.
 */
export const defaultConnectorFetcher: ConnectorHttpFetcher = async (params) => {
  const res = await fetch(params.endpointUrl, { headers: params.headers });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ao sincronizar conector`);
  }
  const text = await res.text();
  if (params.connectorType === 'CSV_URL') {
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const items: SyncedIndicatorItem[] = [];
    for (let i = 1; i < lines.length; i++) {
      const parts = lines[i].split(',').map((c) => c.trim());
      if (parts.length >= 2 && parts[0]) {
        const numeric = Number(parts[1].replace(/[^\d.-]/g, ''));
        items.push({
          indicatorKey: parts[0].toLowerCase().replace(/[^a-z0-9]+/g, '_'),
          label: parts[0],
          valueText: parts[1],
          numericValue: Number.isFinite(numeric) ? numeric : null,
          deltaText: parts[2] || null,
          category: parts[3] || 'API_SYNC',
          period: parts[4] || undefined,
        });
      }
    }
    return { items, sourceLabel: params.endpointUrl, rawStatus: `CSV_${res.status}` };
  }

  const json = JSON.parse(text) as {
    indicators?: SyncedIndicatorItem[];
    data?: SyncedIndicatorItem[];
  };
  const items = json.indicators ?? json.data ?? [];
  return { items, sourceLabel: params.endpointUrl, rawStatus: `JSON_${res.status}` };
};

/**
 * RF-D02 & RF-D03: Executa importação automática de API ou base externa.
 * Segredos nunca ficam no banco: são lidos exclusivamente de `process.env[connector.authEnvVar]`.
 */
export async function syncProjectConnector(params: {
  db: DatabaseClient;
  projectId: string;
  connectorId: string;
  productionId?: string;
  actor: AuthUserContext;
  actorRole: ProjectRole | null;
  fetcher?: ConnectorHttpFetcher;
}) {
  const fetcher = params.fetcher ?? defaultConnectorFetcher;

  const { connector, config } = await withProjectContext(params.db, params.projectId, async (tx) => {
    const [conn] = await tx
      .select()
      .from(projectDataConnectors)
      .where(eq(projectDataConnectors.id, params.connectorId));
    if (!conn) throw new Error('Conector não encontrado');
    const [cfg] = await tx
      .select()
      .from(projectConfigs)
      .where(eq(projectConfigs.projectId, params.projectId));
    return { connector: conn, config: cfg };
  });

  // Monta cabeçalhos de autenticação lendo o segredo exclusivamente de variável de ambiente
  const headers: Record<string, string> = { ...(connector.headersJson ?? {}) };
  if (connector.authType !== 'NONE' && connector.authEnvVar) {
    const secretVal = process.env[connector.authEnvVar];
    if (!secretVal) {
      throw new Error(
        `Variável de ambiente '${connector.authEnvVar}' não configurada para o conector ${connector.name}.`,
      );
    }
    if (connector.authType === 'BEARER_ENV') {
      headers['Authorization'] = `Bearer ${secretVal}`;
    } else if (connector.authType === 'API_KEY_ENV') {
      headers['X-API-Key'] = secretVal;
    }
  }

  const fetched = await fetcher({
    endpointUrl: connector.endpointUrl,
    headers,
    connectorType: connector.connectorType,
  });

  // Persiste os indicadores importados em uma produção nova ou existente e registra auditoria
  const result = await withProjectContext(params.db, params.projectId, async (tx) => {
    let targetProductionId = params.productionId;
    if (!targetProductionId) {
      const [createdProd] = await tx
        .insert(productions)
        .values({
          projectId: params.projectId,
          title: `Importação Automática · ${connector.name}`,
          periodicity: config?.defaultPeriodicity ?? 'MONTHLY',
          outputFormat: config?.defaultFormat ?? 'VIDEO',
          referencePeriod: fetched.items[0]?.period || 'Automático Atual',
          selectedStyle: config?.defaultStyle ?? 'INSTITUCIONAL',
          selectedVoiceId: config?.voiceConfigJson.voiceId ?? 'pt-br-ricardo-exec',
          status: 'DRAFT_UPLOAD',
          createdBy: params.actor.userId,
        })
        .returning();
      targetProductionId = createdProd.id;
    }

    for (let idx = 0; idx < fetched.items.length; idx++) {
      const item = fetched.items[idx];
      await tx.insert(extractedIndicators).values({
        projectId: params.projectId,
        productionId: targetProductionId,
        sourceDocumentId: null,
        sourceKind: 'API_CONNECTOR',
        indicatorKey: item.indicatorKey || `api_ind_${idx + 1}`,
        label: item.label,
        valueText: item.valueText,
        numericValue: item.numericValue ?? null,
        deltaText: item.deltaText ?? null,
        category: item.category ?? 'API_CONNECTOR',
        sourcePage: 1,
        sourceExcerpt: `Conector ${connector.name} (${fetched.sourceLabel})`,
        isLocked: true,
      });
    }

    await tx
      .update(projectDataConnectors)
      .set({
        lastSyncedAt: new Date(),
        lastSyncStatus: `OK (${fetched.items.length} indicadores)`,
      })
      .where(eq(projectDataConnectors.id, connector.id));

    await recordHistory(tx, {
      projectId: params.projectId,
      productionId: targetProductionId,
      actionType: 'CONNECTOR_SYNC',
      summary: `Sincronização de API (${connector.name}): ${fetched.items.length} indicador(es) importado(s)`,
      details: {
        connectorId: connector.id,
        connectorType: connector.connectorType,
        authEnvVar: connector.authEnvVar,
      },
      actor: params.actor,
      actorProjectRole: params.actorRole,
    });

    return { productionId: targetProductionId, importedCount: fetched.items.length };
  });

  return result;
}
