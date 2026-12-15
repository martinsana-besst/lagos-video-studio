'use client';
/**
 * Modal de confirmação para exclusão permanente de uma produção e seus arquivos renderizados.
 */

import { useState } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useLanguage } from '@/components/LanguageProvider';

interface DeleteProductionModalProps {
  open: boolean;
  projectId: string;
  productionId: string;
  productionTitle: string;
  onClose: () => void;
  onDeleted: () => void | Promise<void>;
}

/**
 * Exibe diálogo acessível de confirmação antes de disparar a exclusão na API.
 */
export function DeleteProductionModal({
  open,
  projectId,
  productionId,
  productionTitle,
  onClose,
  onDeleted,
}: DeleteProductionModalProps) {
  const { lang } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  /** Confirma a remoção da produção via API e notifica o componente pai para atualizar a listagem. */
  async function handleConfirmDelete() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/projects/${projectId}/productions/${productionId}`, {
        method: 'DELETE',
      });
      await onDeleted();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao excluir produção.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-production-modal-title"
    >
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#2D3748] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="delete-production-modal-title"
                className="font-display font-bold text-base text-slate-900 dark:text-[#F8FAFC]"
              >
                {lang === 'en' ? 'Delete Video / Production' : 'Excluir Vídeo / Produção'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#94A3B8] truncate max-w-[260px]">
                {productionTitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-slate-700 dark:text-[#F8FAFC] leading-relaxed bg-slate-50 dark:bg-[#1E293B] border border-slate-200 dark:border-[#2D3748] rounded-xl p-3.5">
          {lang === 'en'
            ? 'Are you sure you want to delete this production? This action permanently removes any rendered video files and cannot be undone.'
            : 'Tem certeza que deseja apagar esta produção? Esta ação removerá o vídeo renderizado e não poderá ser desfeita.'}
        </p>

        {error && (
          <div className="bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-800 text-red-800 dark:text-rose-200 px-3 py-2 rounded-xl text-xs">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-[#2D3748] text-xs font-semibold text-slate-700 dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#1E293B]"
          >
            {lang === 'en' ? 'Cancel' : 'Cancelar'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirmDelete}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {busy
              ? (lang === 'en' ? 'Deleting...' : 'Excluindo...')
              : (lang === 'en' ? 'Confirm Deletion' : 'Confirmar Exclusão')}
          </button>
        </div>
      </div>
    </div>
  );
}
