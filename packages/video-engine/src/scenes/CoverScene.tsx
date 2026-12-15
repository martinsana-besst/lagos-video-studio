/**
 * @file Cena de abertura (`CoverScene`) do Estúdio de Vídeos Automatizados Lagos.
 * Exibe a identificação do cliente, periodicidade do relatório, título principal animado por mola (spring),
 * barra gradiente e o componente `LagosRadar` à direita.
 */
import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { BrandKit, Periodicity, ScriptScene, VisualStyle } from '@lagos/shared';
import { LagosRadar } from '../components/LagosRadar.js';
import { createSceneCueCalculator } from '../components/sceneTiming.js';
import { getStylePalette } from '../types.js';

interface SceneProps {
  scene: ScriptScene;
  clientName: string;
  referencePeriod: string;
  periodicity?: Periodicity;
  visualStyle: VisualStyle;
  brandKit: BrandKit;
  sceneDurationInFrames?: number;
}

/** Mapeamento da periodicidade da produção para o subtítulo institucional de capa. */
const PERIODICITY_TITLE: Record<Periodicity, string> = {
  MONTHLY: 'RELATÓRIO DE ENTREGAS · MENSAL',
  WEEKLY: 'RELATÓRIO DE ENTREGAS · SEMANAL',
  QUARTERLY: 'RELATÓRIO DE ENTREGAS · TRIMESTRAL',
  DAILY: 'RELATÓRIO DE ENTREGAS · DIÁRIO',
  ON_DEMAND: 'RELATÓRIO DE ENTREGAS · SOB DEMANDA',
};

/**
 * Cena 1 (Capa): anima entrada sequencial do kicker, título, linha divisória gradiente,
 * subtítulo do período e radar institucional sincronizados com os cue points da cena.
 */
export const CoverScene: React.FC<SceneProps> = ({
  scene,
  clientName,
  referencePeriod,
  periodicity = 'MONTHLY',
  visualStyle,
  brandKit,
  sceneDurationInFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const palette = getStylePalette(visualStyle, brandKit);
  const { cue } = createSceneCueCalculator(sceneDurationInFrames, fps);

  // Animações escalonadas em spring para entrada progressiva dos elementos de capa
  const kickerSpring = spring({ frame, fps, config: { damping: 18, stiffness: 100 } });
  const titleSpring = spring({ frame: Math.max(0, frame - cue(0.06)), fps, config: { damping: 17, stiffness: 90 } });
  const subSpring = spring({ frame: Math.max(0, frame - cue(0.18)), fps, config: { damping: 18, stiffness: 95 } });
  const radarSpring = spring({ frame: Math.max(0, frame - cue(0.05)), fps, config: { damping: 20, stiffness: 80 } });

  const lineWidth = interpolate(frame, [cue(0.1), cue(0.32)], [0, 128], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '130px 92px 120px',
        gap: 56,
        zIndex: 5,
      }}
    >
      {/* Bloco Tipográfico Esquerdo */}
      <div style={{ flex: 1.25, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div
          style={{
            color: palette.magenta,
            fontSize: 22,
            fontWeight: 800,
            letterSpacing: '0.18em',
            textTransform: 'uppercase',
            opacity: interpolate(kickerSpring, [0, 1], [0, 1]),
            transform: `translateY(${interpolate(kickerSpring, [0, 1], [28, 0])}px)`,
          }}
        >
          {clientName.toUpperCase()} · {PERIODICITY_TITLE[periodicity]}
        </div>

        <h1
          style={{
            color: palette.textPrimary,
            fontSize: 74,
            lineHeight: 1.06,
            fontWeight: 800,
            margin: 0,
            fontFamily: `${brandKit.headingFont}, Space Grotesk, sans-serif`,
            opacity: interpolate(titleSpring, [0, 1], [0, 1]),
            transform: `translateY(${interpolate(titleSpring, [0, 1], [36, 0])}px)`,
          }}
        >
          {scene.onScreenTitle || clientName}
        </h1>

        <div
          style={{
            width: lineWidth,
            height: 5,
            borderRadius: 99,
            background: `linear-gradient(90deg, ${palette.magenta} 0%, ${palette.accent} 100%)`,
            marginTop: 6,
            marginBottom: 6,
          }}
        />

        <div
          style={{
            opacity: interpolate(subSpring, [0, 1], [0, 1]),
            transform: `translateY(${interpolate(subSpring, [0, 1], [24, 0])}px)`,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div
            style={{
              color: palette.accent,
              fontSize: 28,
              fontWeight: 700,
              letterSpacing: '0.04em',
            }}
          >
            Período: {referencePeriod}
          </div>
          <p
            style={{
              color: palette.textMuted,
              fontSize: 25,
              lineHeight: 1.45,
              maxWidth: 780,
              margin: 0,
            }}
          >
            {scene.onScreenSubtitle || scene.narrationText}
          </p>
        </div>
      </div>

      {/* Radar Institucional Lagos à Direita */}
      <div
        style={{
          flex: 0.9,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          opacity: interpolate(radarSpring, [0, 1], [0, 1]),
          transform: `scale(${interpolate(radarSpring, [0, 1], [0.88, 1])})`,
        }}
      >
        <LagosRadar
          size={520}
          opacity={0.95}
          accentColor={palette.accent}
          magentaColor={palette.magenta}
          isLightTheme={palette.isLight}
        />
      </div>
    </div>
  );
};
