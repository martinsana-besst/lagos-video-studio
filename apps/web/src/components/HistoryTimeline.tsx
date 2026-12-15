'use client';
/**
 * Linha do tempo cronológica de alterações, aprovações e exportações de uma produção.
 */

import { Clock, User } from 'lucide-react';
import { formatActionType, formatRole } from '@/lib/i18n';
import { useLanguage } from './LanguageProvider';

/** Registro individual de evento na trilha de auditoria da produção. */
export interface HistoryEntry {
  id: string;
  actionType: string;
  summary: string;
  detailsJson: Record<string, unknown>;
  actorName: string;
  actorRole: string;
  createdAt: string;
}

/**
 * Lista os eventos auditados da produção com autor, papel, prompt utilizado (se houver) e horário.
 */
export function HistoryTimeline({ entries }: { entries: HistoryEntry[] }) {
  const { lang, t } = useLanguage();

  return (
    <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-5 shadow-sm">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-display font-bold text-slate-900 dark:text-[#F8FAFC] text-base">
          {t.historyTitle}
        </h3>
        <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-[#1E293B] text-slate-600 dark:text-[#94A3B8] border border-transparent dark:border-[#2D3748]">
          {entries.length} {t.historyRecordsSuffix}
        </span>
      </div>

      {entries.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-[#94A3B8]">{t.historyEmpty}</p>
      ) : (
        <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="border border-slate-200 dark:border-[#2D3748] rounded-xl p-3.5 bg-slate-50 dark:bg-[#1E293B] text-xs"
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-semibold text-lagos-navy dark:text-lagos-cyan">
                  {formatActionType(entry.actionType, lang)}
                </span>
                <span className="flex items-center gap-1 text-slate-500 dark:text-[#94A3B8]">
                  <Clock className="w-3 h-3" />
                  {new Date(entry.createdAt).toLocaleString(lang === 'en' ? 'en-US' : 'pt-BR')}
                </span>
              </div>
              <p className="text-slate-800 dark:text-[#F8FAFC] text-sm mb-1.5">{entry.summary}</p>
              {typeof entry.detailsJson?.prompt === 'string' && (
                <div className="bg-indigo-50 dark:bg-sky-950/50 border border-indigo-100 dark:border-sky-800/60 rounded-lg px-2.5 py-1.5 text-indigo-950 dark:text-sky-200 mb-1.5">
                  <strong>Prompt:</strong> &ldquo;{entry.detailsJson.prompt}&rdquo;
                </div>
              )}
              <div className="flex items-center gap-1.5 text-slate-500 dark:text-[#94A3B8]">
                <User className="w-3 h-3" />
                <span className="font-medium text-slate-700 dark:text-slate-200">{entry.actorName}</span>
                <span>·</span>
                <span>{formatRole(entry.actorRole, lang)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
