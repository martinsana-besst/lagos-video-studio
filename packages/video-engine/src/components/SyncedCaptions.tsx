/**
 * @file Componente de legendas sincronizadas palavra por palavra (`SyncedCaptions`) do Estúdio de Vídeos Automatizados Lagos.
 * Exibe blocos compactos de legendas na base do quadro destacando em ciano a palavra falada
 * no instante atual do frame, com fallback proporcional quando não há timestamps do TTS.
 */
import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { WordTimestamp } from '../types.js';

interface SyncedCaptionsProps {
  narrationText: string;
  wordTimestamps: WordTimestamp[];
  isLightTheme: boolean;
  sceneDurationInFrames?: number;
}

/**
 * Renderiza legendas sincronizadas com a locução da cena utilizando `wordTimestamps`
 * ou distribuição uniforme ao longo da duração falada estimada da cena.
 */
export const SyncedCaptions: React.FC<SyncedCaptionsProps> = ({
  narrationText,
  wordTimestamps,
  isLightTheme,
  sceneDurationInFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentSec = frame / fps;
  const fallbackNarrationSec = Math.max(2, (sceneDurationInFrames ?? 180) / fps - 0.4);

  // Agrupa em blocos de 9 palavras para manter as legendas compactas e sincronizadas ao longo da duração falada da cena
  const words =
    wordTimestamps.length > 0
      ? wordTimestamps
      : narrationText
          .split(/\s+/)
          .filter(Boolean)
          .map((w, i, arr) => {
            const perWord = Math.max(0.16, fallbackNarrationSec / Math.max(arr.length, 1));
            return { word: w, startSec: i * perWord, endSec: (i + 1) * perWord };
          });

  const chunkSize = 9;
  const foundIdx = words.findIndex((w) => currentSec >= w.startSec && currentSec <= w.endSec + 0.25);
  const activeWordIdx =
    foundIdx >= 0
      ? foundIdx
      : currentSec > (words[words.length - 1]?.endSec ?? 0)
        ? Math.max(0, words.length - 1)
        : 0;
  const chunkIndex = Math.floor(activeWordIdx / chunkSize);
  const visibleChunk = words.slice(chunkIndex * chunkSize, (chunkIndex + 1) * chunkSize);

  if (visibleChunk.length === 0) return null;

  return (
    <div
      style={{
        position: 'absolute',
        left: 140,
        right: 140,
        bottom: 108,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          backgroundColor: isLightTheme ? 'rgba(15, 23, 42, 0.88)' : 'rgba(6, 10, 40, 0.86)',
          border: '1px solid rgba(255,255,255,0.16)',
          borderRadius: 14,
          padding: '14px 28px',
          maxWidth: 1280,
          textAlign: 'center',
          fontSize: 28,
          lineHeight: 1.35,
          fontWeight: 600,
          color: '#FFFFFF',
          boxShadow: '0 12px 30px rgba(0,0,0,0.35)',
        }}
      >
        {visibleChunk.map((item, idx) => {
          const isCurrent = currentSec >= item.startSec && currentSec <= item.endSec + 0.12;
          return (
            <span
              key={`${item.word}-${idx}`}
              style={{
                color: isCurrent ? '#00E5FF' : '#FFFFFF',
                marginRight: 8,
              }}
            >
              {item.word}
            </span>
          );
        })}
      </div>
    </div>
  );
};
