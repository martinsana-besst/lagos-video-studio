'use client';
/**
 * Painel administrativo global do Estúdio Lagos.
 * Gerencia pasta raiz oficial do Google Drive, permissões por cliente, criação de workspaces
 * configuráveis, bibliotecas de identidade visual/templates, usuários e custos consolidados.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DollarSign, FolderGit2, Layers, Palette, Plus, Save, UserPlus, Users } from 'lucide-react';
import { GLOBAL_ROLES, OUTPUT_FORMATS } from '@lagos/shared';
import { apiFetch, ApiError } from '@/lib/api';
import { SecurityFooter, TopNavbar, type CurrentUser } from '@/components/TopNavbar';
import { useLanguage } from '@/components/LanguageProvider';
import { formatOutputFormat, formatRole, formatStatus, formatVisualStyle } from '@/lib/i18n';

/**
 * Tela de administração restrita aos perfis administrativos e gestão de projetos.
 */
export default function AdminPage() {
  const router = useRouter();
  const { lang } = useLanguage();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [driveFolderId, setDriveFolderId] = useState('');
  const [driveFolderName, setDriveFolderName] = useState('');
  const [projects, setProjects] = useState<
    Array<{
      id: string;
      name: string;
      slug: string;
      status: string;
      categoryLabel: string;
      driveSubfolderName?: string | null;
    }>
  >([]);
  const [usersList, setUsersList] = useState<
    Array<{ id: string; name: string; email: string; globalRole: string; displayRole?: string }>
  >([]);
  const [projectMembers, setProjectMembers] = useState<
    Array<{ membershipId: string; userId: string; name: string; email: string; role: string }>
  >([]);
  const [brandKits, setBrandKits] = useState<
    Array<{
      id: string;
      name: string;
      description: string;
      brandKitJson?: { primaryColor: string; accentColor: string };
    }>
  >([]);
  const [templates, setTemplates] = useState<
    Array<{
      id: string;
      name: string;
      visualStyle: string;
      defaultScenesCount: number;
      supportedFormatsJson?: string[];
    }>
  >([]);
  const [costOverview, setCostOverview] = useState<{
    grandTotalUsd: number;
    projects: Array<{ projectId: string; projectName: string; grandTotalUsd: number }>;
  } | null>(null);
  const [newProject, setNewProject] = useState({
    slug: '',
    name: '',
    clientName: '',
    description: '',
    clientDriveFolderId: '',
    brandKitId: '',
    templateId: '',
    status: 'ACTIVE' as 'ACTIVE' | 'SETUP_PENDING',
    allowedFormats: ['VIDEO', 'MOTION', 'POST', 'CAROUSEL', 'AUDIO'] as string[],
  });
  const [newBrand, setNewBrand] = useState({ name: '', primaryColor: '#191F6C', accentColor: '#00D2D3' });
  const [newTpl, setNewTpl] = useState({ name: '', visualStyle: 'INSTITUCIONAL', defaultScenesCount: 6 });
  const [newUserForm, setNewUserForm] = useState({
    name: '',
    email: '',
    password: '',
    globalRole: 'USER',
  });
  const [memberForm, setMemberForm] = useState({
    projectId: '',
    userId: '',
    role: 'ANALISTA',
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  /** Busca os membros atribuídos ao projeto selecionado no formulário de permissões. */
  async function loadProjectMembers(targetProjectId: string) {
    if (!targetProjectId) return;
    try {
      const res = await apiFetch<{ members: typeof projectMembers }>(
        `/api/projects/${targetProjectId}/members`,
      );
      setProjectMembers(res.members);
    } catch {
      setProjectMembers([]);
    }
  }

  /** Carrega configurações globais do Drive, clientes, usuários, bibliotecas e visão de custos. */
  async function loadAll() {
    try {
      const me = await apiFetch<{ user: CurrentUser }>('/api/auth/me');
      setUser(me.user);
      const [settingsRes, projRes, usersRes, brandsRes, tplsRes, costsRes] = await Promise.all([
        apiFetch<{ settings: { driveExportFolderId: string; driveExportFolderName: string } }>(
          '/api/system/settings',
        ),
        apiFetch<{ projects: typeof projects }>('/api/projects'),
        apiFetch<{ users: typeof usersList }>('/api/admin/users'),
        apiFetch<{ brandKits: typeof brandKits }>('/api/libraries/brand-kits').catch(() => ({ brandKits: [] })),
        apiFetch<{ templates: typeof templates }>('/api/libraries/templates').catch(() => ({ templates: [] })),
        apiFetch<NonNullable<typeof costOverview>>('/api/costs/overview').catch(() => null),
      ]);
      setDriveFolderId(settingsRes.settings.driveExportFolderId);
      setDriveFolderName(settingsRes.settings.driveExportFolderName);
      setProjects(projRes.projects);
      setUsersList(usersRes.users);
      setBrandKits(brandsRes.brandKits);
      setTemplates(tplsRes.templates);
      setCostOverview(costsRes);
      const activeProjId = memberForm.projectId || projRes.projects[0]?.id || '';
      if (activeProjId) {
        if (!memberForm.projectId) {
          setMemberForm((prev) => ({ ...prev, projectId: activeProjId }));
        }
        await loadProjectMembers(activeProjId);
      }
      if (usersRes.users[0] && !memberForm.userId) {
        setMemberForm((prev) => ({ ...prev, userId: usersRes.users[0].id }));
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.push('/login');
      } else if (err instanceof ApiError) {
        setErrMsg(err.message);
      }
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Atualiza o ID e o nome descritivo da pasta raiz oficial de exportação no Google Drive. */
  async function handleSaveDrive(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setErrMsg(null);
    try {
      await apiFetch('/api/system/settings', {
        method: 'PUT',
        body: JSON.stringify({
          driveExportFolderId: driveFolderId,
          driveExportFolderName: driveFolderName,
        }),
      });
      setMsg(lang === 'en' ? 'Company Drive root folder updated successfully.' : 'Pasta única do Google Drive atualizada com sucesso.');
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Erro ao atualizar pasta');
    }
  }

  /** Cadastra um novo workspace de cliente por configuração sem alterar código-fonte. */
  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setErrMsg(null);
    try {
      await apiFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          slug: newProject.slug,
          name: newProject.name,
          clientName: newProject.clientName,
          description: newProject.description || 'Projeto configurado pela plataforma',
          categoryLabel: 'RELATÓRIOS EXECUTIVOS',
          isInternal: false,
          status: newProject.status,
          clientDriveFolderId: newProject.clientDriveFolderId.trim() || null,
          brandKitId: newProject.brandKitId || undefined,
          templateId: newProject.templateId || undefined,
          allowedFormats: newProject.allowedFormats,
        }),
      });
      setNewProject({
        slug: '',
        name: '',
        clientName: '',
        description: '',
        clientDriveFolderId: '',
        brandKitId: '',
        templateId: '',
        status: 'ACTIVE',
        allowedFormats: ['VIDEO', 'MOTION', 'POST', 'CAROUSEL', 'AUDIO'],
      });
      setMsg('Novo cliente/projeto cadastrado por configuração (sem alteração de código)!');
      await loadAll();
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Erro ao criar projeto');
    }
  }

  /** Salva uma nova identidade visual reutilizável na biblioteca da plataforma. */
  async function handleCreateBrandKit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setErrMsg(null);
    try {
      await apiFetch('/api/libraries/brand-kits', {
        method: 'POST',
        body: JSON.stringify({
          name: newBrand.name,
          description: 'Criado pela biblioteca admin',
          brandKit: {
            clientLogoText: 'CLIENTE',
            primaryColor: newBrand.primaryColor,
            secondaryColor: '#0F172A',
            accentColor: newBrand.accentColor,
            backgroundColor: '#121652',
            headingFont: 'Space Grotesk',
            bodyFont: 'Inter',
            footerText: `${newBrand.name} × Lagos Data Intelligence`,
            coBrandingEnforced: true,
          },
        }),
      });
      setNewBrand({ name: '', primaryColor: '#191F6C', accentColor: '#00D2D3' });
      setMsg(lang === 'en' ? 'Visual identity added to the library.' : 'Identidade visual adicionada à biblioteca.');
      await loadAll();
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Erro ao salvar identidade visual');
    }
  }

  /** Salva um novo template reutilizável de cenas e estilo na biblioteca. */
  async function handleCreateTemplate(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setErrMsg(null);
    try {
      await apiFetch('/api/libraries/templates', {
        method: 'POST',
        body: JSON.stringify({
          name: newTpl.name,
          description: 'Template reutilizável',
          visualStyle: newTpl.visualStyle,
          supportedFormats: ['VIDEO', 'MOTION', 'POST', 'CAROUSEL', 'AUDIO'],
          defaultScenesCount: Number(newTpl.defaultScenesCount),
        }),
      });
      setNewTpl({ name: '', visualStyle: 'INSTITUCIONAL', defaultScenesCount: 6 });
      setMsg(lang === 'en' ? 'Template added to the library.' : 'Template adicionado à biblioteca.');
      await loadAll();
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Erro ao salvar template');
    }
  }

  /** Atribui ou atualiza o papel de um usuário dentro de um cliente específico. */
  async function handleAssignMember(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setErrMsg(null);
    try {
      await apiFetch(`/api/projects/${memberForm.projectId}/members`, {
        method: 'POST',
        body: JSON.stringify({
          userId: memberForm.userId,
          role: memberForm.role,
        }),
      });
      await loadProjectMembers(memberForm.projectId);
      setMsg(lang === 'en' ? 'Client permission updated successfully.' : 'Permissão por cliente atualizada com sucesso.');
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Erro ao atribuir permissão');
    }
  }

  /** Cria um novo usuário na plataforma com papel global inicial. */
  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setErrMsg(null);
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify(newUserForm),
      });
      setNewUserForm({ name: '', email: '', password: '', globalRole: 'USER' });
      setMsg('Novo usuário cadastrado na plataforma!');
      await loadAll();
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Erro ao criar usuário');
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-lagos-surface">
      <TopNavbar user={user} activeTab="admin" />

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-lagos-navy">
            Administração, Clientes &amp; Pasta Única do Drive
          </h1>
          <p className="text-sm text-slate-500">
            {lang === 'en'
              ? 'Configure the global Drive export folder, onboard clients without code changes, and manage permissions.'
              : 'Configure a pasta global de exportação no Drive, cadastre clientes sem alterar código e gerencie permissões.'}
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

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Pasta Única do Drive */}
          <form
            onSubmit={handleSaveDrive}
            className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4"
          >
            <div className="flex items-center gap-2 font-display font-bold text-lagos-navy">
              <FolderGit2 className="w-5 h-5 text-lagos-cyan" />
              {lang === 'en' ? 'Root Export Folder in Google Drive' : 'Pasta Única de Exportação no Google Drive'}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Nome descritivo
              </label>
              <input
                value={driveFolderName}
                onChange={(e) => setDriveFolderName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                ID da Pasta Raiz Oficial no Google Drive (`GOOGLE_DRIVE_ROOT_FOLDER_ID`)
              </label>
              <input
                value={driveFolderId}
                onChange={(e) => setDriveFolderId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono"
              />
              {driveFolderId && (
                <a
                  href={`https://drive.google.com/drive/folders/${driveFolderId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block mt-1.5 text-xs font-semibold text-lagos-cyan hover:underline"
                >
                  Abrir pasta raiz oficial no Google Drive →
                </a>
              )}
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 space-y-1">
              <div className="font-semibold text-lagos-navy">
                {lang === 'en' ? 'Automatic routing by client subfolder after final approval:' : 'Roteamento automático por subpasta de cliente após aprovação:'}
              </div>
              <div>
                {lang === 'en' ? (
                  <>
                    Clicking <strong>Export to Drive</strong> routes each approved video directly into its client subfolder inside the root folder:{' '}
                    <span className="font-mono">FEBRABAN</span>, <span className="font-mono">CNSEG</span>,{' '}
                    <span className="font-mono">GOV SERGIPE</span>, <span className="font-mono">ROADIS</span>,{' '}
                    <span className="font-mono">ÚNICO</span>, and <span className="font-mono">Institucional Lagos</span> (auto-created for new clients).
                  </>
                ) : (
                  <>
                    Ao clicar em <strong>Exportação</strong>, cada vídeo aprovado vai diretamente para a respectiva subpasta dentro da raiz:{' '}
                    <span className="font-mono">FEBRABAN</span>, <span className="font-mono">CNSEG</span>,{' '}
                    <span className="font-mono">GOV SERGIPE</span>, <span className="font-mono">ROADIS</span>,{' '}
                    <span className="font-mono">ÚNICO</span> e <span className="font-mono">Institucional Lagos</span> (com criação automática para novos clientes).
                  </>
                )}
              </div>
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-lagos-navy text-white text-sm font-semibold flex items-center gap-2"
            >
              <Save className="w-4 h-4" /> Salvar Pasta de Destino
            </button>
          </form>

          {/* Permissões por usuário e projeto */}
          <form
            onSubmit={handleAssignMember}
            className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4"
          >
            <div className="flex items-center gap-2 font-display font-bold text-lagos-navy">
              <Users className="w-5 h-5 text-lagos-cyan" />
              {lang === 'en' ? 'Permissions by User and Client' : 'Permissões por Usuário e Cliente'}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Projeto</label>
              <select
                value={memberForm.projectId}
                onChange={(e) => {
                  const pid = e.target.value;
                  setMemberForm({ ...memberForm, projectId: pid });
                  void loadProjectMembers(pid);
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Usuário</label>
                <select
                  value={memberForm.userId}
                  onChange={(e) => setMemberForm({ ...memberForm, userId: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  {usersList.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Papel</label>
                <select
                  value={memberForm.role}
                  onChange={(e) => setMemberForm({ ...memberForm, role: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="PROJECT_ADMIN">{formatRole('PROJECT_ADMIN', lang)}</option>
                  <option value="ANALISTA">{formatRole('ANALISTA', lang)}</option>
                  <option value="APROVADOR">{formatRole('APROVADOR', lang)}</option>
                  <option value="VISUALIZADOR">{formatRole('VISUALIZADOR', lang)}</option>
                  <option value="CLIENTE_VIEW">{formatRole('CLIENTE_VIEW', lang)}</option>
                </select>
              </div>
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-lagos-navy text-white text-sm font-semibold"
            >
              Atribuir / Atualizar Permissão
            </button>

            <div className="border-t border-slate-100 pt-3 space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Membros com acesso ao projeto selecionado ({projectMembers.length})
              </div>
              {projectMembers.length === 0 ? (
                <div className="text-xs text-slate-400">
                  Nenhum membro específico (Admin Lagos possui acesso global).
                </div>
              ) : (
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {projectMembers.map((m) => (
                    <div
                      key={m.membershipId}
                      className="flex items-center justify-between text-xs bg-slate-50 px-2.5 py-1.5 rounded-lg"
                    >
                      <span className="text-slate-700">
                        {m.name} ({m.email})
                      </span>
                      <span className="font-bold text-lagos-navy dark:text-[#38BDF8]">{formatRole(m.role, lang)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </form>
        </div>

        {/* Visão Rápida de Clientes */}
        <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-6 shadow-sm space-y-3">
          <h2 className="font-display font-bold text-sm text-lagos-navy dark:text-[#F8FAFC]">
            {lang === 'en' ? `Registered Clients (${projects.length})` : `Clientes Cadastrados (${projects.length})`}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {projects.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-slate-200 p-3.5 bg-slate-50 flex items-center justify-between gap-2 text-xs"
              >
                <div>
                  <div className="font-bold text-slate-900">{p.name}</div>
                  <div className="text-slate-500">
                    /{p.slug} ·{' '}
                    <span className={p.status === 'SETUP_PENDING' ? 'text-amber-700 dark:text-amber-300 font-semibold' : 'text-emerald-700 dark:text-emerald-400 font-semibold'}>
                      {formatStatus(p.status, lang)}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                    Drive: {p.driveSubfolderName || p.name}
                  </div>
                </div>
                <Link
                  href={`/projetos/${p.id}/configuracoes`}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-lagos-navy font-semibold hover:bg-indigo-50"
                >
                  Configurar
                </Link>
              </div>
            ))}
          </div>
        </div>

        {/* Novo cliente por configuração */}
        {user?.globalRole === 'ADMIN_LAGOS' && (
          <form
            onSubmit={handleCreateProject}
            className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4"
          >
            <div className="flex items-center gap-2 font-display font-bold text-lagos-navy">
              <Plus className="w-5 h-5 text-lagos-cyan" />
              {lang === 'en' ? 'Onboard New Client / Workspace by Configuration' : 'Cadastrar Novo Cliente / Workspace por Configuração'}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                required
                placeholder="slug (ex: cliente-novo)"
                value={newProject.slug}
                onChange={(e) => setNewProject({ ...newProject, slug: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Nome do Projeto"
                value={newProject.name}
                onChange={(e) => setNewProject({ ...newProject, name: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Nome do Cliente"
                value={newProject.clientName}
                onChange={(e) => setNewProject({ ...newProject, clientName: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                placeholder={lang === 'en' ? 'Client Folder ID in Google Drive' : 'ID da Pasta do Cliente no Drive'}
                value={newProject.clientDriveFolderId}
                onChange={(e) => setNewProject({ ...newProject, clientDriveFolderId: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono"
              />
              <select
                value={newProject.brandKitId}
                onChange={(e) => setNewProject({ ...newProject, brandKitId: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Identidade Visual Padrão</option>
                {brandKits.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <select
                value={newProject.templateId}
                onChange={(e) => setNewProject({ ...newProject, templateId: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Template Padrão</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <select
                value={newProject.status}
                onChange={(e) =>
                  setNewProject({ ...newProject, status: e.target.value as 'ACTIVE' | 'SETUP_PENDING' })
                }
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="ACTIVE">Ativo</option>
                <option value="SETUP_PENDING">A definir (Em levantamento)</option>
              </select>
              <input
                placeholder="Descrição"
                value={newProject.description}
                onChange={(e) => setNewProject({ ...newProject, description: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-semibold text-slate-600 dark:text-[#94A3B8]">
                {lang === 'en' ? 'Allowed formats:' : 'Formatos permitidos:'}
              </span>
              {OUTPUT_FORMATS.map((fmt) => (
                <label key={fmt} className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={newProject.allowedFormats.includes(fmt)}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...newProject.allowedFormats, fmt]
                        : newProject.allowedFormats.filter((x) => x !== fmt);
                      if (next.length > 0) setNewProject({ ...newProject, allowedFormats: next });
                    }}
                  />
                  {formatOutputFormat(fmt, lang)}
                </label>
              ))}
            </div>

            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-lagos-navy text-white text-sm font-semibold"
            >
              Criar Projeto Configurável
            </button>
          </form>
        )}

        {/* Bibliotecas de Identidades e Templates */}
        {user?.globalRole === 'ADMIN_LAGOS' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={handleCreateBrandKit}
              className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-6 shadow-sm space-y-3"
            >
              <div className="flex items-center gap-2 font-display font-bold text-lagos-navy dark:text-[#F8FAFC] text-sm">
                <Palette className="w-4 h-4 text-lagos-cyan" />
                {lang === 'en' ? `Visual Identity Library (${brandKits.length})` : `Biblioteca de Identidades Visuais (${brandKits.length})`}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  placeholder="Nome do Kit"
                  value={newBrand.name}
                  onChange={(e) => setNewBrand({ ...newBrand, name: e.target.value })}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
                <input
                  value={newBrand.primaryColor}
                  onChange={(e) => setNewBrand({ ...newBrand, primaryColor: e.target.value })}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono"
                />
                <input
                  value={newBrand.accentColor}
                  onChange={(e) => setNewBrand({ ...newBrand, accentColor: e.target.value })}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-indigo-50 text-lagos-navy text-xs font-semibold"
              >
                Salvar Identidade na Biblioteca
              </button>
              <div className="border-t border-slate-100 pt-2.5 space-y-1.5 max-h-36 overflow-y-auto">
                {brandKits.map((bk) => (
                  <div key={bk.id} className="flex items-center justify-between text-xs bg-slate-50 px-2.5 py-1.5 rounded-lg">
                    <span className="font-semibold text-slate-800">{bk.name}</span>
                    {bk.brandKitJson && (
                      <div className="flex items-center gap-1">
                        <span className="w-3.5 h-3.5 rounded-full border border-slate-200" style={{ backgroundColor: bk.brandKitJson.primaryColor }} />
                        <span className="w-3.5 h-3.5 rounded-full border border-slate-200" style={{ backgroundColor: bk.brandKitJson.accentColor }} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </form>

            <form
              onSubmit={handleCreateTemplate}
              className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-3"
            >
              <div className="flex items-center gap-2 font-display font-bold text-lagos-navy dark:text-[#F8FAFC] text-sm">
                <Layers className="w-4 h-4 text-lagos-cyan" />
                {lang === 'en' ? `Reusable Template Library (${templates.length})` : `Biblioteca de Templates Reutilizáveis (${templates.length})`}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  placeholder={lang === 'en' ? 'Template Name' : 'Nome do Template'}
                  value={newTpl.name}
                  onChange={(e) => setNewTpl({ ...newTpl, name: e.target.value })}
                  className="rounded-lg border border-slate-200 dark:border-[#2D3748] dark:bg-[#1E293B] dark:text-[#F8FAFC] px-2.5 py-1.5 text-xs"
                />
                <select
                  value={newTpl.visualStyle}
                  onChange={(e) => setNewTpl({ ...newTpl, visualStyle: e.target.value })}
                  className="rounded-lg border border-slate-200 dark:border-[#2D3748] dark:bg-[#1E293B] dark:text-[#F8FAFC] px-2.5 py-1.5 text-xs"
                >
                  <option value="INSTITUCIONAL">{formatVisualStyle('INSTITUCIONAL', lang)}</option>
                  <option value="DOCUMENTAL">{formatVisualStyle('DOCUMENTAL', lang)}</option>
                  <option value="MINIMALISTA">{formatVisualStyle('MINIMALISTA', lang)}</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={newTpl.defaultScenesCount}
                  onChange={(e) =>
                    setNewTpl({ ...newTpl, defaultScenesCount: Number(e.target.value) })
                  }
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-indigo-50 text-lagos-navy text-xs font-semibold"
              >
                Salvar Template na Biblioteca
              </button>
              <div className="border-t border-slate-100 pt-2.5 space-y-1.5 max-h-36 overflow-y-auto">
                {templates.map((tp) => (
                  <div key={tp.id} className="flex items-center justify-between text-xs bg-slate-50 px-2.5 py-1.5 rounded-lg">
                    <span className="font-semibold text-slate-800">{tp.name}</span>
                    <span className="text-slate-500 dark:text-[#94A3B8]">
                      {formatVisualStyle(tp.visualStyle, lang)} · {tp.defaultScenesCount} {lang === 'en' ? 'scenes' : 'cenas'}
                    </span>
                  </div>
                ))}
              </div>
            </form>
          </div>
        )}

        {/* Gestão de Usuários da Plataforma */}
        {user?.globalRole === 'ADMIN_LAGOS' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
            <div className="flex items-center gap-2 font-display font-bold text-lagos-navy text-sm">
              <UserPlus className="w-4 h-4 text-lagos-cyan" />
              Gestão de Usuários ({usersList.length})
            </div>
            <form onSubmit={handleCreateUser} className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
              <input
                required
                placeholder="Nome completo"
                value={newUserForm.name}
                onChange={(e) => setNewUserForm({ ...newUserForm, name: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <input
                required
                type="email"
                placeholder="E-mail"
                value={newUserForm.email}
                onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <input
                required
                type="password"
                minLength={6}
                placeholder="Senha (mín. 6)"
                value={newUserForm.password}
                onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <select
                value={newUserForm.globalRole}
                onChange={(e) => setNewUserForm({ ...newUserForm, globalRole: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              >
                {GLOBAL_ROLES.map((gr) => (
                  <option key={gr} value={gr}>
                    {formatRole(gr, lang)}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-lagos-navy text-white text-xs font-semibold"
              >
                Cadastrar Usuário
              </button>
            </form>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {usersList.map((u) => {
                const roleTag = u.displayRole ?? (u.globalRole === 'USER' ? 'ANALISTA' : u.globalRole);
                const badgeClass =
                  roleTag === 'ADMIN_LAGOS'
                    ? 'bg-lagos-navy text-white'
                    : roleTag === 'GESTAO_PROJETOS'
                      ? 'bg-sky-100 text-sky-900'
                      : 'bg-slate-200 text-slate-800';
                return (
                  <div key={u.id} className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-slate-900">{u.name}</div>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${badgeClass}`}>
                        {formatRole(roleTag, lang)}
                      </span>
                    </div>
                    <div className="text-slate-500">{u.email}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Consolidado de Custos Global */}
        {costOverview && (
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-6 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-display font-bold text-lagos-navy dark:text-[#F8FAFC] text-sm">
                <DollarSign className="w-4 h-4 text-lagos-cyan" />
                {lang === 'en' ? 'Consolidated Cost Dashboard by Client' : 'Painel Consolidado de Custos por Cliente'}
              </div>
              <span className="text-xs font-bold text-lagos-navy">
                Total Global: USD ${costOverview.grandTotalUsd.toFixed(4)}
              </span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {costOverview.projects.map((p) => (
                <div key={p.projectId} className="rounded-xl bg-slate-50 border border-slate-100 p-3 text-xs">
                  <div className="font-bold text-slate-800">{p.projectName}</div>
                  <div className="font-mono text-lagos-navy mt-1">USD ${p.grandTotalUsd.toFixed(4)}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      <SecurityFooter />
    </div>
  );
}
