/**
 * @file Cena de tendências e comparativo temporal (`TrendsComparisonScene`) do Estúdio de Vídeos Automatizados Lagos.
 * Combina gráfico de barras empilhadas por período com destaque na semana foco e painel lateral
 * contendo percentual de participação favorável, variações e direção das tendências (RF-A03 / RF-A04).
 */
import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { BrandKit, ScriptScene, VisualStyle } from '@lagos/shared';
import { AnimatedCounter } from '../components/AnimatedCounter.js';
import { LagosRadar } from '../components/LagosRadar.js';
import { createSceneCueCalculator } from '../components/sceneTiming.js';
import { getStylePalette } from '../types.js';

interface SceneProps {
  scene: ScriptScene;
  visualStyle: VisualStyle;
  brandKit: BrandKit;
  sceneDurationInFrames?: number;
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

interface BarBucket {
  label: string;
  positive: number;
  neutral: number;
  negative: number;
  isCurrent?: boolean;
}

/** Rótulos e cores de destaque para cada direção de tendência calculada na análise. */
const DIRECTION_BADGE: Record<TrendItem['direction'], { label: string; color: string }> = {
  UPWARD: { label: 'Tendência de Alta ↑', color: '#00E5FF' },
  DOWNWARD: { label: 'Tendência de Queda ↓', color: '#FF1E56' },
  STABLE: { label: 'Estabilidade →', color: '#00D1FF' },
  VOLATILE: { label: 'Oscilação ↔', color: '#F59E0B' },
};

/**
 * Cena 3B / Temporal: Gráfico de Barras Empilhadas / Comparativo Temporal
 * com barras crescendo de baixo para cima em cascata + caixa translúcida "Semana do relatório"
 * e chamada lateral com percentual gigante em ciano.
 */
export const TrendsComparisonScene: React.FC<SceneProps> = ({
  scene,
  visualStyle,
  brandKit,
  sceneDurationInFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const palette = getStylePalette(visualStyle, brandKit);
  const { cue, stagger } = createSceneCueCalculator(sceneDurationInFrames, fps);
  const fade = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: 'clamp' });

  const comparisons = Array.isArray(scene.visualData?.comparisons)
    ? (scene.visualData.comparisons as ComparisonItem[])
    : [];
  const trends = Array.isArray(scene.visualData?.trends)
    ? (scene.visualData.trends as TrendItem[])
    : [];

  const buckets: BarBucket[] = Array.isArray(scene.visualData?.stackedBars)
    ? (scene.visualData.stackedBars as BarBucket[])
    : [
        { label: 'Sem -3', positive: 42, neutral: 28, negative: 14 },
        { label: 'Sem -2', positive: 48, neutral: 24, negative: 16 },
        { label: 'Sem -1', positive: 53, neutral: 25, negative: 12 },
        { label: 'Semana atual', positive: 61, neutral: 27, negative: 12, isCurrent: true },
      ];

  const focusBucket = buckets.find((b) => b.isCurrent) ?? buckets[buckets.length - 1];
  const focusRatio = Math.round(
    (focusBucket.positive / Math.max(1, focusBucket.positive + focusBucket.neutral + focusBucket.negative)) * 100,
  );
  const maxStackTotal = Math.max(100, ...buckets.map((b) => b.positive + b.neutral + b.negative));

  return (
    <div
      style={{
        flex: 1,
        padding: '126px 92px 116px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 28,
        opacity: fade,
        position: 'relative',
        zIndex: 5,
      }}
    >
      <div>
        <div
          style={{
            color: palette.magenta,
            fontSize: 20,
            fontWeight: 800,
            letterSpacing: '0.16em',
            textTransform: 'uppercase',
            marginBottom: 10,
          }}
        >
          COMPARATIVO TEMPORAL &amp; TENDÊNCIAS (RF-A03 · RF-A04)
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
        <p style={{ color: palette.textMuted, fontSize: 23, marginTop: 8 }}>
          {scene.onScreenSubtitle}
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 1fr', gap: 28 }}>
        {/* Barras empilhadas verticais com destaque translúcido */}
        <div
          style={{
            backgroundColor: palette.cardBg,
            borderRadius: 22,
            padding: '28px 32px 24px',
            border: `1px solid ${palette.isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.14)'}`,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-around', gap: 20, height: 295 }}>
            {buckets.map((b, idx) => {
              // Crescimento vertical em mola das três fatias empilhadas (negativo, neutro, positivo)
              const barStart = stagger(idx, buckets.length, 0.05, 0.52);
              const barSpring = spring({
                frame: Math.max(0, frame - barStart),
                fps,
                config: { damping: 16, stiffness: 95 },
              });
              const total = b.positive + b.neutral + b.negative;
              const scaleHeight = (val: number) => Math.max(4, Math.round((val / maxStackTotal) * 210 * barSpring));

              return (
                <div
                  key={b.label}
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    gap: 10,
                    padding: '12px 10px',
                    borderRadius: 16,
                    backgroundColor: b.isCurrent ? 'rgba(255, 255, 255, 0.08)' : 'transparent',
                    border: b.isCurrent ? `1.5px solid rgba(0, 229, 255, 0.45)` : '1.5px solid transparent',
                  }}
                >
                  {b.isCurrent && (
                    <span
                      style={{
                        color: palette.accent,
                        fontSize: 13,
                        fontWeight: 800,
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                      }}
                    >
                      Semana do relatório
                    </span>
                  )}
                  <div style={{ color: palette.textPrimary, fontSize: 22, fontWeight: 800 }}>
                    <AnimatedCounter valueText={`${total}`} delayFrames={stagger(idx, buckets.length, 0.05, 0.52)} durationFrames={22} />
                  </div>
                  <div
                    style={{
                      width: 66,
                      display: 'flex',
                      flexDirection: 'column',
                      overflow: 'hidden',
                      borderRadius: 10,
                    }}
                  >
                    <div style={{ height: scaleHeight(b.negative), backgroundColor: palette.magenta }} />
                    <div style={{ height: scaleHeight(b.neutral), backgroundColor: '#64748B' }} />
                    <div
                      style={{
                        height: scaleHeight(b.positive),
                        backgroundColor: b.isCurrent ? palette.accent : '#0284C7',
                      }}
                    />
                  </div>
                  <div style={{ color: b.isCurrent ? '#FFFFFF' : palette.textMuted, fontSize: 17, fontWeight: 700 }}>
                    {b.label}
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{ display: 'flex', gap: 22, marginTop: 14, fontSize: 16, color: palette.textMuted }}>
            <span><strong style={{ color: palette.accent }}>■</strong> Positivo / Favorável</span>
            <span><strong style={{ color: '#64748B' }}>■</strong> Neutro</span>
            <span><strong style={{ color: palette.magenta }}>■</strong> Negativo / Atenção</span>
          </div>
        </div>

        {/* Coluna Direita: Percentual Gigante + Comparativos/Tendências */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div
            style={{
              backgroundColor: palette.cardBg,
              borderRadius: 22,
              padding: '24px 28px',
              border: `1px solid rgba(0, 229, 255, 0.25)`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 18,
            }}
          >
            <div>
              <div style={{ color: palette.magenta, fontSize: 15, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
                Destaque do Período
              </div>
              <div style={{ color: palette.textPrimary, fontSize: 22, fontWeight: 700, marginTop: 4 }}>
                Participação favorável no recorte atual
              </div>
            </div>
            <div
              style={{
                color: palette.accent,
                fontSize: 74,
                fontWeight: 800,
                lineHeight: 1,
                fontFamily: `${brandKit.headingFont}, Space Grotesk, sans-serif`,
              }}
            >
              <AnimatedCounter valueText={`${focusRatio}%`} delayFrames={cue(0.32)} durationFrames={26} />
            </div>
          </div>

          <div
            style={{
              flex: 1,
              backgroundColor: palette.cardBg,
              borderRadius: 22,
              padding: 24,
              border: `1px solid ${palette.isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.14)'}`,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            {comparisons.slice(0, 2).map((comp, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  borderBottom: '1px solid rgba(255,255,255,0.1)',
                  paddingBottom: 10,
                }}
              >
                <div>
                  <div style={{ color: palette.textPrimary, fontSize: 20, fontWeight: 700 }}>{comp.label}</div>
                  <div style={{ color: palette.textMuted, fontSize: 16 }}>
                    Anterior: {comp.previousValue} → Atual: {comp.currentValue}
                  </div>
                </div>
                <span style={{ color: palette.accent, fontSize: 22, fontWeight: 800 }}>{comp.deltaPct}</span>
              </div>
            ))}
            {trends.slice(0, 2).map((t, idx) => {
              const badge = DIRECTION_BADGE[t.direction] ?? DIRECTION_BADGE.STABLE;
              return (
                <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: palette.textPrimary, fontSize: 19, fontWeight: 700 }}>{t.metric}</span>
                    <span style={{ color: badge.color, fontSize: 16, fontWeight: 700 }}>{badge.label}</span>
                  </div>
                  <div style={{ color: palette.textMuted, fontSize: 16 }}>{t.insight}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Radar discreto no canto inferior direito */}
      <div style={{ position: 'absolute', right: 56, bottom: 92, pointerEvents: 'none' }}>
        <LagosRadar
          size={195}
          opacity={0.5}
          accentColor={palette.accent}
          magentaColor={palette.magenta}
          isLightTheme={palette.isLight}
        />
      </div>
    </div>
  );
};
