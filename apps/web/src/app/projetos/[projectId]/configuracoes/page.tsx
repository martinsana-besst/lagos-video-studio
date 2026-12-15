'use client';
/**
 * Página de configurações do workspace de cliente.
 * Gerencia identidade visual (co-branding obrigatório), periodicidades, voz ElevenLabs,
 * regras de completude/validação, avatares, mapeamento de planilhas, Google Sheets e conectores de API.
 */

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Download, Link2, Lock, Plus, RefreshCw, Save, Table, Webhook } from 'lucide-react';
import {
  ASPECT_RATIOS,
  ELEVENLABS_PTBR_VOICES,
  OUTPUT_FORMATS,
  PERIODICITIES,
  VISUAL_STYLES,
  type AspectRatio,
  type SpreadsheetMapping,
} from '@lagos/shared';
import { apiFetch, ApiError, withAuthQuery } from '@/lib/api';
import { SecurityFooter, TopNavbar, type CurrentUser } from '@/components/TopNavbar';
import { useLanguage } from '@/components/LanguageProvider';
import { formatOutputFormat, formatPeriodicity, formatVisualStyle } from '@/lib/i18n';

/**
 * Formulários de configuração completa e integrações de dados de um cliente.
 */
export default function ProjectSettingsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = use(params);
  const router = useRouter();
  const { lang } = useLanguage();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [elevenLabsConfigured, setElevenLabsConfigured] = useState(true);
  const [projectName, setProjectName] = useState('');
  const [projectMeta, setProjectMeta] = useState<{
    status: string;
    categoryLabel: string;
    description: string;
    isInternal: boolean;
    clientDriveFolderId: string;
    pendingFieldsJson: string[];
  }>({
    status: 'ACTIVE',
    categoryLabel: '',
    description: '',
    isInternal: false,
    clientDriveFolderId: '',
    pendingFieldsJson: [],
  });
  const [syncedProdId, setSyncedProdId] = useState<string | null>(null);
  const [role, setRole] = useState('');
  const [driveFolderId, setDriveFolderId] = useState('');
  const [config, setConfig] = useState<{
    brandKitJson: {
      clientLogoText: string;
      primaryColor: string;
      secondaryColor: string;
      accentColor: string;
      backgroundColor: string;
      headingFont: string;
      bodyFont: string;
      footerText: string;
      coBrandingEnforced: true;
    };
    enabledPeriodicities: string[];
    defaultPeriodicity: string;
    allowedStyles: string[];
    defaultStyle: string;
    allowedFormats?: string[];
    defaultFormat?: string;
    defaultAspectRatio: AspectRatio;
    voiceConfigJson: {
      voiceId: string;
      voiceName: string;
      accent: string;
      gender: 'F' | 'M';
      stability: number;
      similarityBoost: number;
      glossary: string[];
      autoDucking: boolean;
    };
    validationRulesJson: Array<{
      code: string;
      label: string;
      enabled: boolean;
      severity: 'BLOCKING' | 'WARNING';
      minCount?: number;
    }>;
    avatarEnabled?: boolean;
    allowInternalCartoonAvatar: boolean;
    allowHeygenRealistic?: boolean;
    heygenAvatarId?: string | null;
    editingMode?: 'PROMPT_ONLY' | 'MANUAL_RIC';
    ricModePaused?: boolean;
    clientDirectLoginEnabled?: boolean;
    incompletePeriodPolicy: 'WARN_AND_CONFIRM' | 'STRICT_BLOCK';
  } | null>(null);

  const [mapping, setMapping] = useState<SpreadsheetMapping | null>(null);
  const [connections, setConnections] = useState<
    Array<{ id: string; spreadsheetId: string; label: string; sheetUrl: string; tabName: string }>
  >([]);
  const [newSheet, setNewSheet] = useState({ spreadsheetIdOrUrl: '', label: '', tabName: 'Indicadores' });
  const [connectors, setConnectors] = useState<
    Array<{
      id: string;
      name: string;
      connectorType: string;
      endpointUrl: string;
      authType: string;
      authEnvVar: string | null;
      lastSyncStatus: string | null;
    }>
  >([]);
  const [newConn, setNewConn] = useState({
    name: '',
    connectorType: 'REST_JSON',
    endpointUrl: '',
    authType: 'NONE',
    authEnvVar: '',
  });

  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Carrega metadados do projeto, configurações, mapeamento de planilha, links Sheets e conectores
  useEffect(() => {
    async function load() {
      try {
        const me = await apiFetch<{ user: CurrentUser }>('/api/auth/me');
        setUser(me.user);
        const [projRes, sysRes, mapRes, connRes, apiConnRes] = await Promise.all([
          apiFetch<{
            project: {
              name: string;
              status: string;
              categoryLabel: string;
              description: string;
              isInternal: boolean;
              clientDriveFolderId: string | null;
              pendingFieldsJson: string[];
            };
            role: string;
            config: NonNullable<typeof config>;
          }>(`/api/projects/${projectId}`),
          apiFetch<{
            settings: { driveExportFolderId: string };
            integrations?: { elevenLabsConfigured: boolean };
          }>('/api/system/settings'),
          apiFetch<{ mapping: SpreadsheetMapping }>(`/api/projects/${projectId}/spreadsheet-mapping`),
          apiFetch<{
            connections: Array<{
              id: string;
              spreadsheetId: string;
              label: string;
              sheetUrl: string;
              tabName: string;
            }>;
          }>(`/api/projects/${projectId}/sheet-connections`),
          apiFetch<{ connectors: typeof connectors }>(`/api/projects/${projectId}/connectors`).catch(() => ({
            connectors: [],
          })),
        ]);
        setProjectName(projRes.project.name);
        setProjectMeta({
          status: projRes.project.status,
          categoryLabel: projRes.project.categoryLabel || '',
          description: projRes.project.description || '',
          isInternal: projRes.project.isInternal,
          clientDriveFolderId: projRes.project.clientDriveFolderId ?? '',
          pendingFieldsJson: projRes.project.pendingFieldsJson ?? [],
        });
        setRole(projRes.role);
        setConfig(projRes.config);
        setDriveFolderId(sysRes.settings.driveExportFolderId);
        setElevenLabsConfigured(sysRes.integrations?.elevenLabsConfigured ?? true);
        setMapping(mapRes.mapping);
        setConnections(connRes.connections);
        setConnectors(apiConnRes.connectors);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          router.push('/login');
        } else if (err instanceof ApiError) {
          setErrMsg(err.message);
        }
      }
    }
    void load();
  }, [projectId, router]);

  /** Persiste alterações de metadados cadastrais e regras operacionais do cliente. */
  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!config) return;
    setMsg(null);
    setErrMsg(null);
    try {
      await apiFetch(`/api/projects/${projectId}/meta`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: projectMeta.status,
          categoryLabel: projectMeta.categoryLabel.trim() || undefined,
          description: projectMeta.description.trim() || undefined,
          clientDriveFolderId: projectMeta.clientDriveFolderId.trim() || null,
          pendingFields: projectMeta.status === 'ACTIVE' ? [] : projectMeta.pendingFieldsJson,
        }),
      });
      await apiFetch(`/api/projects/${projectId}/config`, {
        method: 'PUT',
        body: JSON.stringify({
          brandKit: config.brandKitJson,
          enabledPeriodicities: config.enabledPeriodicities,
          defaultPeriodicity: config.defaultPeriodicity,
          allowedStyles: config.allowedStyles,
          defaultStyle: config.defaultStyle,
          allowedFormats: config.allowedFormats ?? ['VIDEO'],
          defaultFormat: config.defaultFormat ?? 'VIDEO',
          defaultAspectRatio: config.defaultAspectRatio,
          voiceConfig: config.voiceConfigJson,
          validationRules: config.validationRulesJson,
          avatarEnabled: Boolean(config.avatarEnabled),
          allowInternalCartoonAvatar: config.allowInternalCartoonAvatar,
          allowHeygenRealistic: Boolean(config.allowHeygenRealistic),
          heygenAvatarId: config.heygenAvatarId || null,
          editingMode: config.editingMode ?? 'PROMPT_ONLY',
          ricModePaused: config.ricModePaused ?? true,
          clientDirectLoginEnabled: Boolean(config.clientDirectLoginEnabled),
          incompletePeriodPolicy: config.incompletePeriodPolicy,
        }),
      });
      setMsg(lang === 'en' ? 'Client settings saved successfully.' : 'Configurações do cliente salvas com sucesso.');
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Erro ao salvar configurações');
    }
  }

  /** Registra um novo conector de API referenciando credenciais apenas por variável de ambiente. */
  async function handleAddConnector(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setErrMsg(null);
    try {
      const res = await apiFetch<{ connector: (typeof connectors)[number] }>(
        `/api/projects/${projectId}/connectors`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: newConn.name,
            connectorType: newConn.connectorType,
            endpointUrl: newConn.endpointUrl,
            authType: newConn.authType,
            authEnvVar: newConn.authEnvVar.trim() || undefined,
          }),
        },
      );
      setConnectors((prev) => [res.connector, ...prev]);
      setNewConn({ name: '', connectorType: 'REST_JSON', endpointUrl: '', authType: 'NONE', authEnvVar: '' });
      setMsg(lang === 'en' ? 'API connector registered (secret referenced by environment variable).' : 'Conector de API cadastrado (credencial lida por variável de ambiente).');
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Erro ao cadastrar conector');
    }
  }

  /** Sincroniza manualmente o conector selecionado gerando ou atualizando uma produção. */
  async function handleSyncConnector(connectorId: string) {
    setMsg(null);
    setErrMsg(null);
    setSyncedProdId(null);
    try {
      const res = await apiFetch<{ importedCount: number; productionId: string }>(
        `/api/projects/${projectId}/connectors/${connectorId}/sync`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      setSyncedProdId(res.productionId);
      setMsg(`Base sincronizada: ${res.importedCount} indicadores importados.`);
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Falha ao sincronizar conector');
    }
  }

  /** Atualiza o mapeamento esperado de aba e colunas para importação de planilhas. */
  async function handleSaveMapping(e: React.FormEvent) {
    e.preventDefault();
    if (!mapping) return;
    setMsg(null);
    setErrMsg(null);
    try {
      await apiFetch(`/api/projects/${projectId}/spreadsheet-mapping`, {
        method: 'PUT',
        body: JSON.stringify(mapping),
      });
      setMsg(lang === 'en' ? 'Client spreadsheet mapping updated.' : 'Mapeamento de planilha atualizado com sucesso.');
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Erro ao salvar mapeamento');
    }
  }

  /** Autoriza um novo link do Google Sheets para uso exclusivo neste cliente. */
  async function handleAddSheetConnection(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setErrMsg(null);
    try {
      const res = await apiFetch<{
        connection: {
          id: string;
          spreadsheetId: string;
          label: string;
          sheetUrl: string;
          tabName: string;
        };
      }>(`/api/projects/${projectId}/sheet-connections`, {
        method: 'POST',
        body: JSON.stringify(newSheet),
      });
      setConnections((prev) => [...prev, res.connection]);
      setNewSheet({ spreadsheetIdOrUrl: '', label: '', tabName: 'Indicadores' });
      setMsg(lang === 'en' ? 'Google Sheets link authorized exclusively for this client.' : 'Link do Google Sheets autorizado exclusivamente para este cliente.');
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Erro ao autorizar planilha');
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-lagos-surface">
      <TopNavbar user={user} projectRoleLabel={role} />

      <main className="flex-1 max-w-5xl w-full mx-auto px-6 py-8 space-y-6">
        <div>
          <Link
            href={`/projetos/${projectId}`}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-lagos-navy"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Voltar para {projectName || 'projeto'}
          </Link>
          <h1 className="font-display text-2xl font-bold text-lagos-navy mt-1">
            Configurações do Projeto · {projectName}
          </h1>
          <p className="text-sm text-slate-500">
            {lang === 'en'
              ? 'Visual identity, periodicities, ElevenLabs voices, incomplete-period policy, and spreadsheet mapping.'
              : 'Identidade visual, periodicidades, voz ElevenLabs, política de período incompleto e mapeamento de planilhas.'}
          </p>
        </div>

        {msg && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-xl text-sm">
            {msg}
          </div>
        )}
        {errMsg && (
          <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-sm">
            {errMsg}
          </div>
        )}

        {config && (
          <form onSubmit={handleSave} className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-bold text-slate-900">
                  {lang === 'en' ? 'Visual Identity (Mandatory Co-branding)' : 'Identidade Visual (Co-branding Obrigatório)'}
                </h2>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-50 text-lagos-navy flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Cliente + Lagos sempre ativo
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Marca / Logo do Cliente
                  </label>
                  <input
                    value={config.brandKitJson.clientLogoText}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        brandKitJson: { ...config.brandKitJson, clientLogoText: e.target.value },
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Cor Primária (Hex)
                  </label>
                  <input
                    value={config.brandKitJson.primaryColor}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        brandKitJson: { ...config.brandKitJson, primaryColor: e.target.value },
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Cor de Destaque (Hex)
                  </label>
                  <input
                    value={config.brandKitJson.accentColor}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        brandKitJson: { ...config.brandKitJson, accentColor: e.target.value },
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
              <h2 className="font-display font-bold text-slate-900">
                Periodicidades, Estilo, Voz e Regra de Completude
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-[#94A3B8] mb-1">
                    {lang === 'en' ? 'Main Delivery' : 'Entrega Principal'}
                  </label>
                  <select
                    value={config.defaultPeriodicity}
                    onChange={(e) => setConfig({ ...config, defaultPeriodicity: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 dark:border-[#2D3748] dark:bg-[#1E293B] dark:text-[#F8FAFC] px-3 py-2 text-sm"
                  >
                    {PERIODICITIES.map((p) => (
                      <option key={p} value={p}>
                        {formatPeriodicity(p, lang)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Se faltar dia/mês (Semanal/Trimestral)
                  </label>
                  <select
                    value={config.incompletePeriodPolicy}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        incompletePeriodPolicy: e.target.value as 'WARN_AND_CONFIRM' | 'STRICT_BLOCK',
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="WARN_AND_CONFIRM">Avisar e perguntar se segue</option>
                    <option value="STRICT_BLOCK">Bloqueio absoluto</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Estilo Visual Padrão
                  </label>
                  <select
                    value={config.defaultStyle}
                    onChange={(e) => setConfig({ ...config, defaultStyle: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    {VISUAL_STYLES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Voz Padrão ElevenLabs
                  </label>
                  <select
                    value={config.voiceConfigJson.voiceId}
                    onChange={(e) => {
                      const found = ELEVENLABS_PTBR_VOICES.find((v) => v.voiceId === e.target.value);
                      if (found) {
                        setConfig({
                          ...config,
                          voiceConfigJson: {
                            ...config.voiceConfigJson,
                            voiceId: found.voiceId,
                            voiceName: found.label,
                            accent: found.accent,
                            gender: found.gender,
                          },
                        });
                      }
                    }}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    {ELEVENLABS_PTBR_VOICES.map((v) => (
                      <option key={v.voiceId} value={v.voiceId}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 w-full">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Status do Projeto (&quot;A definir&quot; / Ativo)
                    </label>
                    <select
                      value={projectMeta.status}
                      onChange={(e) => setProjectMeta({ ...projectMeta, status: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    >
                      <option value="ACTIVE">ACTIVE (Liberado)</option>
                      <option value="SETUP_PENDING">SETUP_PENDING (A definir)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      {lang === 'en' ? 'Client Folder in Drive' : 'Pasta do Cliente no Drive'}
                    </label>
                    <input
                      value={projectMeta.clientDriveFolderId}
                      onChange={(e) =>
                        setProjectMeta({ ...projectMeta, clientDriveFolderId: e.target.value })
                      }
                      placeholder="ID da pasta do cliente no Drive"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      {lang === 'en' ? 'Default Format & Aspect Ratio' : 'Formato e Proporção Padrão'}
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={config.defaultFormat ?? 'VIDEO'}
                        onChange={(e) => setConfig({ ...config, defaultFormat: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 dark:border-[#2D3748] dark:bg-[#1E293B] dark:text-[#F8FAFC] px-3 py-2 text-sm"
                      >
                        {OUTPUT_FORMATS.map((f) => (
                          <option key={f} value={f}>
                            {formatOutputFormat(f, lang)}
                          </option>
                        ))}
                      </select>
                      <select
                        value={config.defaultAspectRatio ?? '16:9'}
                        onChange={(e) =>
                          setConfig({ ...config, defaultAspectRatio: e.target.value as AspectRatio })
                        }
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                      >
                        {ASPECT_RATIOS.map((ar) => (
                          <option key={ar} value={ar}>
                            {ar}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Categoria / Segmento (&quot;A definir&quot; editável)
                    </label>
                    <input
                      value={projectMeta.categoryLabel}
                      onChange={(e) =>
                        setProjectMeta({ ...projectMeta, categoryLabel: e.target.value })
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Descrição / Escopo do Projeto
                    </label>
                    <input
                      value={projectMeta.description}
                      onChange={(e) =>
                        setProjectMeta({ ...projectMeta, description: e.target.value })
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="w-full space-y-2.5 pt-2">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="font-semibold text-slate-600">Periodicidades habilitadas:</span>
                    {PERIODICITIES.map((p) => {
                      const current = config.enabledPeriodicities ?? ['MONTHLY'];
                      return (
                        <label key={p} className="inline-flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={current.includes(p)}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...current, p]
                                : current.filter((x) => x !== p);
                              if (next.length > 0) setConfig({ ...config, enabledPeriodicities: next });
                            }}
                          />
                          {formatPeriodicity(p, lang)}
                        </label>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="font-semibold text-slate-600 dark:text-[#94A3B8]">
                      {lang === 'en' ? 'Allowed visual styles:' : 'Estilos visuais permitidos:'}
                    </span>
                    {VISUAL_STYLES.map((st) => {
                      const current = config.allowedStyles ?? ['INSTITUCIONAL'];
                      return (
                        <label key={st} className="inline-flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={current.includes(st)}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...current, st]
                                : current.filter((x) => x !== st);
                              if (next.length > 0) setConfig({ ...config, allowedStyles: next });
                            }}
                          />
                          {formatVisualStyle(st, lang)}
                        </label>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="font-semibold text-slate-600 dark:text-[#94A3B8]">
                      {lang === 'en' ? 'Allowed formats:' : 'Formatos permitidos:'}
                    </span>
                    {OUTPUT_FORMATS.map((fmt) => {
                      const current = config.allowedFormats ?? ['VIDEO'];
                      return (
                        <label key={fmt} className="inline-flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={current.includes(fmt)}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...current, fmt]
                                : current.filter((x) => x !== fmt);
                              if (next.length > 0) setConfig({ ...config, allowedFormats: next });
                            }}
                          />
                          {formatOutputFormat(fmt, lang)}
                        </label>
                      );
                    })}
                  </div>

                  {!elevenLabsConfigured && (
                    <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                      {lang === 'en'
                        ? 'ElevenLabs API key pending on the server: natural PT-BR neural fallback voices are active until ELEVENLABS_API_KEY is configured.'
                        : 'Chave ElevenLabs pendente no servidor: utilizando vozes neurais naturais em português como alternativa até a configuração da chave ElevenLabs.'}
                    </div>
                  )}

                  {/* Apresentador / Avatar — 3 cards selecionáveis */}
                  <div className="space-y-3 bg-slate-50 dark:bg-[#1E293B] p-4 rounded-xl border border-slate-200 dark:border-[#2D3748]">
                    <div className="text-xs font-bold text-lagos-navy dark:text-[#F8FAFC]">
                      {lang === 'en' ? 'Presenter / Avatar' : 'Apresentador / Avatar'}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setConfig({
                            ...config,
                            avatarEnabled: false,
                            allowHeygenRealistic: false,
                            allowInternalCartoonAvatar: false,
                          })
                        }
                        className={`text-left p-3 rounded-xl border transition ${
                          !config.avatarEnabled
                            ? 'border-lagos-navy dark:border-[#0EA5E9] bg-white dark:bg-[#111827] ring-1 ring-lagos-navy dark:ring-[#0EA5E9]'
                            : 'border-slate-200 dark:border-[#2D3748] bg-white/60 dark:bg-[#0F172A] hover:border-slate-300'
                        }`}
                      >
                        <div className="text-xs font-bold text-lagos-navy dark:text-[#F8FAFC]">
                          {lang === 'en' ? 'No Avatar' : 'Sem Avatar'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#94A3B8] mt-1">
                          {lang === 'en'
                            ? 'Motion graphics, radar, and executive data charts only.'
                            : 'Apenas motion graphics e gráficos executivos. Padrão para relatórios.'}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setConfig({
                            ...config,
                            avatarEnabled: true,
                            allowHeygenRealistic: true,
                            allowInternalCartoonAvatar: false,
                          })
                        }
                        className={`text-left p-3 rounded-xl border transition ${
                          config.avatarEnabled && config.allowHeygenRealistic && !config.allowInternalCartoonAvatar
                            ? 'border-lagos-navy dark:border-[#0EA5E9] bg-white dark:bg-[#111827] ring-1 ring-lagos-navy dark:ring-[#0EA5E9]'
                            : 'border-slate-200 dark:border-[#2D3748] bg-white/60 dark:bg-[#0F172A] hover:border-slate-300'
                        }`}
                      >
                        <div className="text-xs font-bold text-lagos-navy dark:text-[#F8FAFC]">
                          {lang === 'en' ? 'Realistic Avatar (HeyGen)' : 'Avatar Realista (HeyGen)'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#94A3B8] mt-1">
                          {lang === 'en'
                            ? 'Realistic human presenter synced with the narration for client deliverables.'
                            : 'Apresentador humano realista sincronizado com a narração para entregas de clientes.'}
                        </div>
                      </button>

                      <button
                        type="button"
                        disabled={!projectMeta.isInternal}
                        onClick={() =>
                          setConfig({
                            ...config,
                            avatarEnabled: true,
                            allowInternalCartoonAvatar: true,
                            allowHeygenRealistic: false,
                          })
                        }
                        className={`text-left p-3 rounded-xl border transition disabled:opacity-50 disabled:cursor-not-allowed ${
                          config.avatarEnabled && config.allowInternalCartoonAvatar
                            ? 'border-lagos-navy dark:border-[#0EA5E9] bg-white dark:bg-[#111827] ring-1 ring-lagos-navy dark:ring-[#0EA5E9]'
                            : 'border-slate-200 dark:border-[#2D3748] bg-white/60 dark:bg-[#0F172A] hover:border-slate-300'
                        }`}
                      >
                        <div className="text-xs font-bold text-lagos-navy dark:text-[#F8FAFC]">
                          {lang === 'en' ? 'Cartoon Avatar (Lagos Internal)' : 'Avatar Ilustrado / Cartoon (Uso Interno Lagos)'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#94A3B8] mt-1">
                          {projectMeta.isInternal
                            ? (lang === 'en'
                                ? 'Enabled exclusively for Lagos internal videos (blocked from external client folders).'
                                : 'Habilitado exclusivamente para vídeos internos da Lagos (bloqueado para pastas de clientes).')
                            : (lang === 'en'
                                ? 'Available only for Lagos internal workspaces.'
                                : 'Disponível apenas para o workspace interno da Lagos.')}
                        </div>
                      </button>
                    </div>
                    {config.avatarEnabled && config.allowHeygenRealistic && (
                      <input
                        placeholder={lang === 'en' ? 'Default HeyGen Avatar ID' : 'ID Padrão do Avatar HeyGen'}
                        value={config.heygenAvatarId ?? ''}
                        onChange={(e) => setConfig({ ...config, heygenAvatarId: e.target.value })}
                        className="w-full md:w-80 rounded-lg border border-slate-200 dark:border-[#2D3748] px-3 py-1.5 text-xs bg-white dark:bg-[#111827] dark:text-[#F8FAFC]"
                      />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs bg-indigo-50/50 dark:bg-[#1E293B] p-3 rounded-xl border border-indigo-200 dark:border-[#2D3748]">
                    <div>
                      <span className="font-bold text-lagos-navy dark:text-[#F8FAFC]">
                        {lang === 'en' ? 'Editing Mode:' : 'Modo de Edição:'}
                      </span>
                      <select
                        value={config.editingMode ?? 'PROMPT_ONLY'}
                        onChange={(e) => {
                          const mode = e.target.value as 'PROMPT_ONLY' | 'MANUAL_RIC';
                          setConfig({
                            ...config,
                            editingMode: mode,
                            ricModePaused: mode === 'PROMPT_ONLY',
                          });
                        }}
                        className="ml-2 rounded-lg border border-slate-200 dark:border-[#2D3748] px-2.5 py-1 text-xs bg-white dark:bg-[#111827] dark:text-[#F8FAFC]"
                      >
                        <option value="PROMPT_ONLY">
                          {lang === 'en' ? 'Lagos Internal (Prompt + Inline Scenes)' : 'Uso Interno Lagos (Prompt + Edição Livre)'}
                        </option>
                        <option value="MANUAL_RIC">
                          {lang === 'en' ? 'Manual Scene Editing Enabled' : 'Edição Manual de Cenas Ativada'}
                        </option>
                      </select>
                    </div>
                    <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-[#CBD5E1]">
                      <input
                        type="checkbox"
                        checked={config.ricModePaused ?? true}
                        onChange={(e) => setConfig({ ...config, ricModePaused: e.target.checked })}
                      />
                      {lang === 'en' ? 'Legacy manual-only mode paused by default' : 'Modo alternativo pausado por padrão'}
                    </label>
                    <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-[#CBD5E1]">
                      <input
                        type="checkbox"
                        checked={Boolean(config.clientDirectLoginEnabled)}
                        onChange={(e) =>
                          setConfig({ ...config, clientDirectLoginEnabled: e.target.checked })
                        }
                      />
                      {lang === 'en' ? 'Allow direct client view-only login' : 'Permitir login direto do cliente'}
                    </label>
                  </div>

                  <div className="space-y-2 bg-slate-50 dark:bg-[#1E293B] p-3 rounded-xl border border-slate-200 dark:border-[#2D3748]">
                    <div className="text-xs font-semibold text-slate-700 dark:text-[#F8FAFC]">
                      {lang === 'en' ? 'Automated Data Validation Rules' : 'Regras de Validação Automática'}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                      {config.validationRulesJson.map((rule, rIdx) => (
                        <label key={rule.code} className="inline-flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={rule.enabled}
                            onChange={(e) => {
                              const nextRules = [...config.validationRulesJson];
                              nextRules[rIdx] = { ...rule, enabled: e.target.checked };
                              setConfig({ ...config, validationRulesJson: nextRules });
                            }}
                          />
                          <span>
                            {rule.label} ({rule.severity === 'BLOCKING' ? (lang === 'en' ? 'Blocking' : 'Bloqueante') : (lang === 'en' ? 'Alert' : 'Alerta')})
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="text-xs text-slate-500 dark:text-[#94A3B8]">
                  <strong>{lang === 'en' ? 'Company Root Drive Folder:' : 'Pasta Única no Drive:'}</strong>{' '}
                  <code className="bg-slate-100 dark:bg-[#1E293B] px-2 py-0.5 rounded">{driveFolderId}</code>
                </div>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-lagos-navy hover:bg-lagos-deep text-white text-sm font-semibold flex items-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  Salvar Configurações do Projeto
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Mapeamento de Planilha por Projeto */}
        {mapping && (
          <form
            onSubmit={handleSaveMapping}
            className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-display font-bold text-slate-900">
                <Table className="w-5 h-5 text-lagos-navy" />
                {lang === 'en' ? 'Spreadsheet & Template Mapping' : 'Mapeamento de Planilha e Modelo Padrão'}
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={withAuthQuery(`/api/projects/${projectId}/spreadsheet-template?format=xlsx`)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-lagos-navy hover:bg-slate-50 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Baixar Modelo .xlsx
                </a>
                <a
                  href={withAuthQuery(`/api/projects/${projectId}/spreadsheet-template?format=csv`)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-lagos-navy hover:bg-slate-50 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Baixar Modelo .csv
                </a>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Aba Esperada</label>
                <input
                  value={mapping.sheetName}
                  onChange={(e) => setMapping({ ...mapping, sheetName: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Coluna Indicador</label>
                <input
                  value={mapping.columns.indicator}
                  onChange={(e) =>
                    setMapping({
                      ...mapping,
                      columns: { ...mapping.columns, indicator: e.target.value },
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Coluna Valor</label>
                <input
                  value={mapping.columns.value}
                  onChange={(e) =>
                    setMapping({
                      ...mapping,
                      columns: { ...mapping.columns, value: e.target.value },
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Coluna Período</label>
                <input
                  value={mapping.columns.period}
                  onChange={(e) =>
                    setMapping({
                      ...mapping,
                      columns: { ...mapping.columns, period: e.target.value },
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-lagos-navy text-white text-xs font-semibold"
              >
                Salvar Mapeamento
              </button>
            </div>
          </form>
        )}

        {/* Google Sheets Autorizados */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 font-display font-bold text-slate-900">
            <Link2 className="w-5 h-5 text-lagos-navy" />
            {lang === 'en' ? 'Authorized Google Sheets for this Client' : 'Planilhas Google Sheets Autorizadas'}
          </div>

          {connections.length > 0 && (
            <div className="space-y-2">
              {connections.map((c) => (
                <div
                  key={c.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-center justify-between"
                >
                  <div>
                    <div className="font-semibold text-slate-900">{c.label}</div>
                    <div className="text-slate-500 font-mono">
                      ID: {c.spreadsheetId} · Aba: {c.tabName}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleAddSheetConnection} className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
            <input
              required
              placeholder="URL ou ID do Google Sheets"
              value={newSheet.spreadsheetIdOrUrl}
              onChange={(e) => setNewSheet({ ...newSheet, spreadsheetIdOrUrl: e.target.value })}
              className="md:col-span-2 rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Rótulo da planilha"
              value={newSheet.label}
              onChange={(e) => setNewSheet({ ...newSheet, label: e.target.value })}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-lagos-navy text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Autorizar Link
            </button>
          </form>
        </div>

        {/* Conectores de API e Importação Automática */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 font-display font-bold text-slate-900">
            <Webhook className="w-5 h-5 text-lagos-navy" />
            {lang === 'en' ? 'API Connectors & Automatic Base Import' : 'Conectores de API e Importação Automática'}
          </div>
          {connectors.length > 0 && (
            <div className="space-y-2">
              {connectors.map((conn) => (
                <div
                  key={conn.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-semibold text-slate-900">
                      {conn.name} ({conn.connectorType})
                    </div>
                    <div className="text-slate-500 font-mono">
                      {conn.endpointUrl} · Auth: {conn.authType}
                      {conn.authEnvVar ? ` (${conn.authEnvVar})` : ''} · {conn.lastSyncStatus ?? 'Aguardando'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSyncConnector(conn.id)}
                    className="px-3 py-1 rounded-lg bg-lagos-navy text-white font-semibold inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" /> Sincronizar Agora
                  </button>
                </div>
              ))}
            </div>
          )}

          {syncedProdId && (
            <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-xs flex items-center justify-between">
              <span className="text-lagos-navy font-semibold">
                Produção gerada automaticamente pela sincronização do conector:
              </span>
              <Link
                href={`/projetos/${projectId}/producoes/${syncedProdId}`}
                className="font-bold text-lagos-navy underline"
              >
                Abrir Produção →
              </Link>
            </div>
          )}

          <form onSubmit={handleAddConnector} className="grid grid-cols-1 md:grid-cols-6 gap-2.5">
            <input
              required
              placeholder="Nome do conector"
              value={newConn.name}
              onChange={(e) => setNewConn({ ...newConn, name: e.target.value })}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="URL HTTPS da API/CSV"
              value={newConn.endpointUrl}
              onChange={(e) => setNewConn({ ...newConn, endpointUrl: e.target.value })}
              className="md:col-span-2 rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <select
              value={newConn.authType}
              onChange={(e) => setNewConn({ ...newConn, authType: e.target.value })}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="NONE">Sem Autenticação</option>
              <option value="BEARER_ENV">Bearer (Env Var)</option>
              <option value="API_KEY_ENV">API Key (Env Var)</option>
            </select>
            <input
              placeholder="Nome Env Var (ex: CLIENT_TOKEN)"
              value={newConn.authEnvVar}
              onChange={(e) => setNewConn({ ...newConn, authEnvVar: e.target.value })}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-lagos-navy text-xs font-semibold"
            >
              Adicionar Conector
            </button>
          </form>
        </div>
      </main>

      <SecurityFooter />
    </div>
  );
}
