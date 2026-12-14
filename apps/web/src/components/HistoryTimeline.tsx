'use client';

import { Clock, User } from 'lucide-react';

export interface HistoryEntry {
  id: string;
  actionType: string;
  summary: string;
  detailsJson: Record<string, unknown>;
  actorName: string;
  actorRole: string;
  createdAt: string;
}

export function HistoryTimeline({ entries }: { entries: HistoryEntry[] }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-display font-bold text-slate-900 text-base">
          Histórico de Alterações (RF-V05)
        </h3>
        <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
          {entries.length} registros
        </span>
      </div>

      {entries.length === 0 ? (
        <p className="text-sm text-slate-500">Nenhuma alteração registrada ainda.</p>
      ) : (
        <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="border border-slate-100 rounded-xl p-3 bg-slate-50/70 text-xs"
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-semibold text-lagos-navy">{entry.actionType}</span>
                <span className="flex items-center gap-1 text-slate-500">
                  <Clock className="w-3 h-3" />
                  {new Date(entry.createdAt).toLocaleString('pt-BR')}
                </span>
              </div>
              <p className="text-slate-800 text-sm mb-1.5">{entry.summary}</p>
              {typeof entry.detailsJson?.prompt === 'string' && (
                <div className="bg-indigo-50 border border-indigo-100 rounded-lg px-2.5 py-1.5 text-indigo-950 mb-1.5">
                  <strong>Prompt:</strong> &ldquo;{entry.detailsJson.prompt}&rdquo;
                </div>
              )}
              <div className="flex items-center gap-1.5 text-slate-500">
                <User className="w-3 h-3" />
                <span className="font-medium text-slate-700">{entry.actorName}</span>
                <span>·</span>
                <span>{entry.actorRole}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
