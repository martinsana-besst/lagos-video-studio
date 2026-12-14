import React from 'react';
import { interpolate, useCurrentFrame } from 'remotion';
import type { BrandKit, ScriptScene, VisualStyle } from '@lagos/shared';
import { getStylePalette } from '../types.js';

interface SceneProps {
  scene: ScriptScene;
  visualStyle: VisualStyle;
  brandKit: BrandKit;
}

interface ComparisonItem {
  label: string;
  currentValue: string;
  previousValue: string;
  deltaPct: string;
}

interface TrendItem {
  metric: string;
  direction: 'UPWARD' | 'DOWNWARD' | 'STABLE' | 'VOLATILE';
  insight: string;
}

const DIRECTION_BADGE: Record<TrendItem['direction'], { label: string; color: string }> = {
  UPWARD: { label: 'Tendência de Alta ↑', color: '#10B981' },
  DOWNWARD: { label: 'Tendência de Queda ↓', color: '#EF4444' },
  STABLE: { label: 'Estabilidade →', color: '#00D2D3' },
  VOLATILE: { label: 'Oscilação ↔', color: '#F59E0B' },
};

export const TrendsComparisonScene: React.FC<SceneProps> = ({
  scene,
  visualStyle,
  brandKit,
}) => {
  const frame = useCurrentFrame();
  const palette = getStylePalette(visualStyle, brandKit);
  const fade = interpolate(frame, [0, 14], [0, 1], { extrapolateRight: 'clamp' });

  const comparisons = Array.isArray(scene.visualData?.comparisons)
    ? (scene.visualData.comparisons as ComparisonItem[])
    : [];
  const trends = Array.isArray(scene.visualData?.trends)
    ? (scene.visualData.trends as TrendItem[])
    : [];

  return (
    <div
      style={{
        flex: 1,
        padding: '150px 96px 140px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 32,
        opacity: fade,
      }}
    >
      <div>
        <div
          style={{
            color: palette.accent,
            fontSize: 20,
            fontWeight: 700,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            marginBottom: 12,
          }}
        >
          COMPARATIVO HISTÓRICO &amp; TENDÊNCIAS (RF-A03 · RF-A04)
        </div>
        <h2
          style={{
            color: palette.textPrimary,
            fontSize: 52,
            fontWeight: 800,
            margin: 0,
            fontFamily: `${brandKit.headingFont}, Space Grotesk, sans-serif`,
          }}
        >
          {scene.onScreenTitle}
        </h2>
        <p style={{ color: palette.textMuted, fontSize: 24, marginTop: 10 }}>
          {scene.onScreenSubtitle}
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 28 }}>
        <div
          style={{
            backgroundColor: palette.cardBg,
            borderRadius: 22,
            padding: 30,
            border: `1px solid ${palette.isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.15)'}`,
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          <div style={{ color: palette.accent, fontSize: 18, fontWeight: 700 }}>
            Comparação com Períodos Anteriores
          </div>
          {comparisons.length === 0 ? (
            <div style={{ color: palette.textMuted, fontSize: 22 }}>
              Base histórica inicial estabelecida para os próximos ciclos.
            </div>
          ) : (
            comparisons.slice(0, 3).map((comp, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  borderBottom: `1px solid ${palette.isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.1)'}`,
                  paddingBottom: 12,
                }}
              >
                <div>
                  <div style={{ color: palette.textPrimary, fontSize: 22, fontWeight: 700 }}>
                    {comp.label}
                  </div>
                  <div style={{ color: palette.textMuted, fontSize: 18 }}>
                    Anterior: {comp.previousValue} → Atual: {comp.currentValue}
                  </div>
                </div>
                <span
                  style={{
                    backgroundColor: 'rgba(0, 210, 211, 0.16)',
                    color: palette.isLight ? brandKit.primaryColor : '#00D2D3',
                    padding: '6px 14px',
                    borderRadius: 99,
                    fontSize: 20,
                    fontWeight: 800,
                  }}
                >
                  {comp.deltaPct}
                </span>
              </div>
            ))
          )}
        </div>

        <div
          style={{
            backgroundColor: palette.cardBg,
            borderRadius: 22,
            padding: 30,
            border: `1px solid ${palette.isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.15)'}`,
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          <div style={{ color: palette.accent, fontSize: 18, fontWeight: 700 }}>
            Tendências Identificadas
          </div>
          {trends.slice(0, 3).map((t, idx) => {
            const badge = DIRECTION_BADGE[t.direction] ?? DIRECTION_BADGE.STABLE;
            return (
              <div
                key={idx}
                style={{
                  padding: '14px 16px',
                  borderRadius: 14,
                  backgroundColor: palette.isLight ? '#F1F5F9' : 'rgba(255,255,255,0.05)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                  <span style={{ color: palette.textPrimary, fontSize: 20, fontWeight: 700 }}>
                    {t.metric}
                  </span>
                  <span style={{ color: badge.color, fontSize: 18, fontWeight: 700 }}>
                    {badge.label}
                  </span>
                </div>
                <div style={{ color: palette.textMuted, fontSize: 18 }}>{t.insight}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
