import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { BrandKit, Periodicity, ScriptScene, VisualStyle } from '@lagos/shared';
import { getStylePalette } from '../types.js';

interface SceneProps {
  scene: ScriptScene;
  clientName: string;
  referencePeriod: string;
  periodicity?: Periodicity;
  visualStyle: VisualStyle;
  brandKit: BrandKit;
}

const PERIODICITY_TITLE: Record<Periodicity, string> = {
  MONTHLY: 'RELATÓRIO MENSAL DE MÍDIA',
  WEEKLY: 'COMPILAÇÃO SEMANAL DE MÍDIA',
  QUARTERLY: 'CONSOLIDAÇÃO TRIMESTRAL',
  DAILY: 'RELATÓRIO DIÁRIO DE MÍDIA',
  ON_DEMAND: 'PRODUÇÃO SOB DEMANDA',
};

export const CoverScene: React.FC<SceneProps> = ({
  scene,
  clientName,
  referencePeriod,
  periodicity = 'MONTHLY',
  visualStyle,
  brandKit,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const palette = getStylePalette(visualStyle, brandKit);

  const slideUp = spring({ frame, fps, config: { damping: 16, stiffness: 90 } });
  const opacity = interpolate(frame, [0, 15], [0, 1], { extrapolateRight: 'clamp' });
  const translateY = interpolate(slideUp, [0, 1], [40, 0]);

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '150px 96px 140px',
        gap: 64,
        opacity,
        transform: `translateY(${translateY}px)`,
      }}
    >
      <div style={{ flex: 1.2 }}>
        <div
          style={{
            color: palette.accent,
            fontSize: 22,
            fontWeight: 700,
            letterSpacing: '0.16em',
            textTransform: 'uppercase',
            marginBottom: 18,
          }}
        >
          {PERIODICITY_TITLE[periodicity]} · {referencePeriod}
        </div>
        <h1
          style={{
            color: palette.textPrimary,
            fontSize: 84,
            lineHeight: 1.04,
            fontWeight: 800,
            margin: 0,
            fontFamily: `${brandKit.headingFont}, Space Grotesk, sans-serif`,
          }}
        >
          {clientName}
        </h1>
        <h2
          style={{
            color: palette.textPrimary,
            fontSize: 44,
            lineHeight: 1.2,
            fontWeight: 500,
            marginTop: 22,
            marginBottom: 28,
            opacity: 0.92,
          }}
        >
          {scene.onScreenTitle}
        </h2>
        <div
          style={{
            width: 110,
            height: 6,
            borderRadius: 99,
            backgroundColor: brandKit.accentColor,
            marginBottom: 28,
          }}
        />
        <p
          style={{
            color: palette.textMuted,
            fontSize: 26,
            lineHeight: 1.45,
            maxWidth: 820,
            margin: 0,
          }}
        >
          {scene.onScreenSubtitle || scene.narrationText}
        </p>
      </div>

      {/* Decorative Executive Radar Card */}
      <div
        style={{
          width: 460,
          height: 460,
          borderRadius: 28,
          backgroundColor: palette.cardBg,
          border: `1px solid ${palette.isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.15)'}`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 36,
          boxShadow: palette.isLight ? '0 20px 50px rgba(15,23,42,0.08)' : 'none',
        }}
      >
        <svg width="300" height="300" viewBox="0 0 240 240">
          {[95, 70, 45, 20].map((r) => (
            <polygon
              key={r}
              points={`120,${120 - r} ${120 + r * 0.95},${120 - r * 0.31} ${120 + r * 0.59},${120 + r * 0.81} ${120 - r * 0.59},${120 + r * 0.81} ${120 - r * 0.95},${120 - r * 0.31}`}
              fill="none"
              stroke={palette.isLight ? 'rgba(25,31,108,0.18)' : 'rgba(255,255,255,0.18)'}
              strokeWidth="1.5"
            />
          ))}
          <polygon
            points="120,34 196,95 168,186 72,172 52,96"
            fill="rgba(0, 210, 211, 0.18)"
            stroke="#00D2D3"
            strokeWidth="3"
          />
          <circle cx="120" cy="34" r="6" fill="#00D2D3" />
          <circle cx="196" cy="95" r="6" fill="#E11D48" />
          <circle cx="168" cy="186" r="6" fill="#00D2D3" />
          <circle cx="72" cy="172" r="6" fill="#10B981" />
          <circle cx="52" cy="96" r="6" fill="#00D2D3" />
        </svg>
        <div style={{ color: palette.textMuted, fontSize: 18, fontWeight: 600, marginTop: 12 }}>
          Análise validada na fonte · {visualStyle}
        </div>
      </div>
    </div>
  );
};
