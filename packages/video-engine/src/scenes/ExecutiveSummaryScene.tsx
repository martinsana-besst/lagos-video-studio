/**
 * @file Cena de resumo executivo (`ExecutiveSummaryScene`) do Estúdio de Vídeos Automatizados Lagos.
 * Renderiza até 6 cartões de KPIs consolidados a partir dos indicadores travados na fonte (`lockedIndicators`)
 * com animação spring escalonada, contadores progressivos e citação de página/origem.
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
 * Cena 2: KPIs em Grid (3 colunas x 2 linhas) com linhas horizontais sutis no topo
 * de cada indicador e contadores numéricos animados sincronizados com a narração.
 */
export const ExecutiveSummaryScene: React.FC<SceneProps> = ({
  scene,
  visualStyle,
  brandKit,
  sceneDurationInFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const palette = getStylePalette(visualStyle, brandKit);
  const { stagger, narrationFrames } = createSceneCueCalculator(sceneDurationInFrames, fps);
  const fade = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: 'clamp' });

  const extraKpis = Array.isArray(scene.visualData?.kpis)
    ? (scene.visualData.kpis as Array<{ label: string; valueText: string; deltaText?: string; source?: string }>)
    : [];

  const baseIndicators = scene.lockedIndicators.slice(0, 6).map((item) => ({
    id: item.id,
    label: item.label,
    valueText: item.valueText,
    deltaText: item.deltaText ?? null,
    sourceLabel: item.sourceCitationLabel ?? `PDF pág. ${String(item.sourcePage).padStart(2, '0')}`,
  }));

  const normalizedExtra = extraKpis
    .slice(0, Math.max(0, 6 - baseIndicators.length))
    .map((item, idx) => ({
      id: `extra-kpi-${idx}`,
      label: item.label,
      valueText: item.valueText,
      deltaText: item.deltaText ?? null,
      sourceLabel: item.source ?? scene.sourceCitation,
    }));

  const kpiItems = [...baseIndicators, ...normalizedExtra];
  const gridCols = kpiItems.length <= 3 ? 3 : 3;

  return (
    <div
      style={{
        flex: 1,
        padding: '130px 92px 118px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 36,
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
          INDICADORES CONSOLIDADOS · DADOS TRAVADOS NA FONTE
        </div>
        <h2
          style={{
            color: palette.textPrimary,
            fontSize: 56,
            fontWeight: 800,
            margin: 0,
            fontFamily: `${brandKit.headingFont}, Space Grotesk, sans-serif`,
          }}
        >
          {scene.onScreenTitle}
        </h2>
        <p style={{ color: palette.textMuted, fontSize: 24, marginTop: 10, maxWidth: 1120 }}>
          {scene.onScreenSubtitle}
        </p>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
          gap: '32px 36px',
          maxWidth: 1520,
        }}
      >
        {kpiItems.map((item, idx) => {
          // Calcula o frame de entrada e a duração do contador proporcionalmente à narração
          const itemCueFrame = stagger(idx, kpiItems.length, 0.04, 0.58);
          const countFrames = Math.max(18, Math.min(34, Math.round(narrationFrames * 0.18)));
          const itemSpring = spring({
            frame: Math.max(0, frame - itemCueFrame),
            fps,
            config: { damping: 16, stiffness: 110 },
          });
          const isNeg = item.deltaText?.trim().startsWith('-');
          const topAccentColor = isNeg ? palette.magenta : idx % 2 === 0 ? palette.accent : '#FFFFFF';

          return (
            <div
              key={item.id}
              style={{
                opacity: interpolate(itemSpring, [0, 1], [0, 1]),
                transform: `translateY(${interpolate(itemSpring, [0, 1], [22, 0])}px)`,
                backgroundColor: palette.cardBg,
                borderTop: `3px solid ${topAccentColor}`,
                borderRadius: '4px 4px 18px 18px',
                padding: '26px 28px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                minHeight: kpiItems.length > 3 ? 195 : 235,
              }}
            >
              <div style={{ color: palette.textMuted, fontSize: 20, fontWeight: 600 }}>
                {item.label}
              </div>

              <div
                style={{
                  color: idx === 0 || !isNeg ? palette.accent : palette.magenta,
                  fontSize: kpiItems.length > 3 ? 52 : 60,
                  fontWeight: 800,
                  lineHeight: 1.08,
                  margin: '12px 0',
                  fontFamily: `${brandKit.headingFont}, Space Grotesk, sans-serif`,
                }}
              >
                <AnimatedCounter
                  valueText={item.valueText}
                  delayFrames={stagger(idx, kpiItems.length, 0.04, 0.58)}
                  durationFrames={countFrames}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                {item.deltaText ? (
                  <span
                    style={{
                      backgroundColor: isNeg ? 'rgba(255, 30, 86, 0.18)' : 'rgba(0, 229, 255, 0.16)',
                      color: isNeg ? palette.magenta : palette.accent,
                      padding: '5px 13px',
                      borderRadius: 99,
                      fontSize: 17,
                      fontWeight: 700,
                    }}
                  >
                    {item.deltaText}
                  </span>
                ) : (
                  <span />
                )}
                <span style={{ color: palette.textMuted, fontSize: 15 }}>
                  {item.sourceLabel}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Radar discreto no canto inferior direito */}
      <div style={{ position: 'absolute', right: 56, bottom: 92, pointerEvents: 'none' }}>
        <LagosRadar
          size={210}
          opacity={0.5}
          accentColor={palette.accent}
          magentaColor={palette.magenta}
          isLightTheme={palette.isLight}
        />
      </div>
    </div>
  );
};
