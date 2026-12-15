/**
 * @file Cena Remotion de comparativo de canais (`ChannelComparisonScene`) do Estúdio de Vídeos Automatizados Lagos.
 * Apresenta barras verticais animadas em cascata comparando mídia online, offline e períodos anteriores,
 * acompanhadas por destaque numérico em ciano da predominância digital.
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

/**
 * Cena 3: Gráfico de Barras Verticais Comparativo (Online vs Offline / Períodos)
 * crescendo de baixo para cima em cascata sincronizada com os cue points da fala.
 */
export const ChannelComparisonScene: React.FC<SceneProps> = ({
  scene,
  visualStyle,
  brandKit,
  sceneDurationInFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const palette = getStylePalette(visualStyle, brandKit);
  const { cue, stagger } = createSceneCueCalculator(sceneDurationInFrames, fps);
  // Fade de entrada nos 12 primeiros frames e cálculo dos cue points da cena
  const fade = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: 'clamp' });

  const onlinePct = Number(scene.visualData?.onlinePct ?? 68);
  const offlinePct = Number(scene.visualData?.offlinePct ?? 32);

  const customSeries = Array.isArray(scene.visualData?.temporalSeries)
    ? (scene.visualData.temporalSeries as Array<{ label: string; value: number; isFocus?: boolean }>)
    : [
        { label: 'S-3', value: Math.max(18, Math.round(onlinePct * 0.72)), isFocus: false },
        { label: 'S-2', value: Math.max(22, Math.round(onlinePct * 0.84)), isFocus: false },
        { label: 'S-1', value: Math.max(20, Math.round(onlinePct * 0.78)), isFocus: false },
        { label: 'Atual (Online)', value: onlinePct, isFocus: true },
        { label: 'Offline', value: offlinePct, isFocus: false },
      ];

  const maxVal = Math.max(100, ...customSeries.map((b) => b.value));

  return (
    <div
      style={{
        flex: 1,
        padding: '130px 92px 118px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 32,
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
          COMPARATIVO DE CANAIS &amp; PARTICIPAÇÃO
        </div>
        <h2
          style={{
            color: palette.textPrimary,
            fontSize: 54,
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

      <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 36, alignItems: 'stretch' }}>
        {/* Gráfico de barras verticais em cascata */}
        <div
          style={{
            backgroundColor: palette.cardBg,
            borderRadius: 24,
            padding: '34px 36px 26px',
            border: `1px solid ${palette.isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.14)'}`,
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-around',
            gap: 20,
            minHeight: 370,
          }}
        >
          {customSeries.map((bar, idx) => {
            // Cada barra inicia sua animação spring em cascata conforme o stagger dos cue points
            const barStart = stagger(idx, customSeries.length, 0.05, 0.52);
            const barSpring = spring({
              frame: Math.max(0, frame - barStart),
              fps,
              config: { damping: 15, stiffness: 95 },
            });
            const barHeightPx = Math.round((bar.value / maxVal) * 240 * barSpring);
            const barColor = bar.isFocus
              ? palette.magenta
              : bar.label.toLowerCase().includes('offline')
                ? '#64748B'
                : palette.accent;

            return (
              <div
                key={bar.label}
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  gap: 12,
                  padding: bar.isFocus ? '14px 12px' : '14px 6px',
                  borderRadius: 16,
                  backgroundColor: bar.isFocus ? 'rgba(255, 30, 86, 0.14)' : 'transparent',
                  border: bar.isFocus ? `1px solid rgba(255, 30, 86, 0.45)` : '1px solid transparent',
                }}
              >
                {bar.isFocus && (
                  <span
                    style={{
                      fontSize: 13,
                      fontWeight: 800,
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      color: palette.magenta,
                    }}
                  >
                    Período foco
                  </span>
                )}
                <div
                  style={{
                    color: bar.isFocus ? '#FFFFFF' : barColor,
                    fontSize: 28,
                    fontWeight: 800,
                    fontFamily: `${brandKit.headingFont}, Space Grotesk, sans-serif`,
                  }}
                >
                  <AnimatedCounter valueText={`${bar.value}%`} delayFrames={stagger(idx, customSeries.length, 0.05, 0.52)} durationFrames={22} />
                </div>
                <div
                  style={{
                    width: '74%',
                    maxWidth: 84,
                    height: Math.max(8, barHeightPx),
                    background: bar.isFocus
                      ? `linear-gradient(180deg, ${palette.magenta} 0%, ${palette.magentaCard} 100%)`
                      : `linear-gradient(180deg, ${barColor} 0%, rgba(0,229,255,0.45) 100%)`,
                    borderRadius: '10px 10px 4px 4px',
                  }}
                />
                <div style={{ color: palette.textMuted, fontSize: 18, fontWeight: 600, textAlign: 'center' }}>
                  {bar.label}
                </div>
              </div>
            );
          })}
        </div>

        {/* Chamada Lateral Gigante em Ciano */}
        <div
          style={{
            backgroundColor: palette.cardBg,
            borderRadius: 24,
            padding: 36,
            border: `1px solid rgba(0, 229, 255, 0.28)`,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 16,
          }}
        >
          <div style={{ color: palette.accent, fontSize: 18, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.12em' }}>
            Predominância Digital
          </div>
          <div
            style={{
              color: palette.accent,
              fontSize: 96,
              lineHeight: 1,
              fontWeight: 800,
              fontFamily: `${brandKit.headingFont}, Space Grotesk, sans-serif`,
            }}
          >
            <AnimatedCounter valueText={`${onlinePct}%`} delayFrames={cue(0.28)} durationFrames={28} />
          </div>
          <div style={{ color: palette.textPrimary, fontSize: 24, fontWeight: 700 }}>
            das menções concentradas em mídia online &amp; portais
          </div>
          <div style={{ color: palette.textMuted, fontSize: 20 }}>
            Mídia offline respondeu por <strong style={{ color: palette.magenta }}>{offlinePct}%</strong> no mesmo recorte validado.
          </div>
        </div>
      </div>

      {/* Radar discreto no canto inferior direito */}
      <div style={{ position: 'absolute', right: 56, bottom: 92, pointerEvents: 'none' }}>
        <LagosRadar
          size={200}
          opacity={0.5}
          accentColor={palette.accent}
          magentaColor={palette.magenta}
          isLightTheme={palette.isLight}
        />
      </div>
    </div>
  );
};
