/**
 * @file Cena de encerramento institucional e ranking (`RankingClosingScene`) do Estúdio de Vídeos Automatizados Lagos.
 * Centraliza o radar Lagos ao fundo, exibe o logotipo tipográfico com co-branding do cliente e,
 * quando fornecidas pelo roteiro, apresenta pílulas comparativas de ranking.
 */
import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { DEFAULT_LAGOS_BRAND, type BrandKit, type ScriptScene, type VisualStyle } from '@lagos/shared';
import { LagosRadar } from '../components/LagosRadar.js';
import { createSceneCueCalculator } from '../components/sceneTiming.js';
import { getStylePalette } from '../types.js';

interface SceneProps {
  scene: ScriptScene;
  clientName?: string;
  referencePeriod?: string;
  visualStyle: VisualStyle;
  brandKit: BrandKit;
  sceneDurationInFrames?: number;
}

/**
 * Cena 7: Encerramento Institucional com Co-branding Obrigatório:
 * Radar centralizado ao fundo, traço horizontal magenta (#FF1E56),
 * logotipo tipográfico Lagos Data Intelligence em destaque e subtítulo do relatório.
 */
export const RankingClosingScene: React.FC<SceneProps> = ({
  scene,
  clientName,
  referencePeriod,
  visualStyle,
  brandKit,
  sceneDurationInFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const palette = getStylePalette(visualStyle, brandKit);
  const { cue } = createSceneCueCalculator(sceneDurationInFrames, fps);

  // Animação de entrada do bloco central e crescimento horizontal da barra magenta
  const logoSpring = spring({ frame: Math.max(0, frame - cue(0.05)), fps, config: { damping: 16, stiffness: 90 } });
  const barWidth = interpolate(frame, [cue(0.03), cue(0.28)], [0, 110], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const ranking = Array.isArray(scene.visualData?.ranking)
    ? (scene.visualData.ranking as Array<{ name: string; share: number }>)
    : [];

  return (
    <div
      style={{
        flex: 1,
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '120px 96px',
        zIndex: 5,
      }}
    >
      {/* Radar centralizado ao fundo */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: 'none',
        }}
      >
        <LagosRadar
          size={680}
          opacity={0.42}
          accentColor={palette.accent}
          magentaColor={palette.magenta}
          isLightTheme={palette.isLight}
        />
      </div>

      {/* Centro tipográfico oficial */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: 20,
          opacity: interpolate(logoSpring, [0, 1], [0, 1]),
          transform: `translateY(${interpolate(logoSpring, [0, 1], [28, 0])}px)`,
        }}
      >
        {/* Traço horizontal magenta */}
        <div
          style={{
            width: barWidth,
            height: 5,
            borderRadius: 99,
            backgroundColor: palette.magenta,
          }}
        />

        {/* Logotipo tipográfico Lagos Data Intelligence */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: 88,
              fontWeight: 800,
              letterSpacing: '0.12em',
              color: palette.textPrimary,
              fontFamily: `${brandKit.headingFont}, Space Grotesk, sans-serif`,
              lineHeight: 1,
            }}
          >
            <span>LAG</span>
            <span
              style={{
                width: 62,
                height: 62,
                borderRadius: '50%',
                border: `11px solid ${palette.accent}`,
                display: 'inline-block',
                boxShadow: '0 0 28px rgba(0, 229, 255, 0.35)',
              }}
            />
            <span>S</span>
          </div>
          <div
            style={{
              color: palette.accent,
              fontSize: 25,
              fontWeight: 800,
              letterSpacing: '0.32em',
              textTransform: 'uppercase',
            }}
          >
            {DEFAULT_LAGOS_BRAND.subtitle}
          </div>
        </div>

        {/* Subtítulo do relatório + Co-branding Cliente */}
        <h2
          style={{
            color: palette.textPrimary,
            fontSize: 38,
            fontWeight: 700,
            margin: '10px 0 0',
            maxWidth: 960,
          }}
        >
          {scene.onScreenTitle}
        </h2>

        <div
          style={{
            color: palette.textMuted,
            fontSize: 23,
            maxWidth: 860,
          }}
        >
          {(clientName || brandKit.clientLogoText) && (
            <strong style={{ color: palette.textPrimary }}>
              {brandKit.clientLogoText || clientName}
            </strong>
          )}
          {referencePeriod ? ` · ${referencePeriod}` : ''} · {scene.onScreenSubtitle}
        </div>

        {/* Pílulas opcionais caso o roteiro traga ranking comparativo */}
        {ranking.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 14, marginTop: 12 }}>
            {ranking.slice(0, 4).map((r, idx) => (
              <span
                key={r.name}
                style={{
                  padding: '8px 18px',
                  borderRadius: 99,
                  backgroundColor: 'rgba(255,255,255,0.08)',
                  border: `1px solid ${idx === 0 ? palette.accent : 'rgba(255,255,255,0.18)'}`,
                  color: idx === 0 ? palette.accent : palette.textPrimary,
                  fontSize: 18,
                  fontWeight: 700,
                }}
              >
                {idx + 1}. {r.name} ({r.share}%)
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
