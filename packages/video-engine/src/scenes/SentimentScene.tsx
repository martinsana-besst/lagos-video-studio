/**
 * @file Cena de análise de sentimento (`SentimentScene`) do Estúdio de Vídeos Automatizados Lagos.
 * Renderiza barra horizontal empilhada progressiva (Neutros, Positivos e Negativos) acompanhada
 * de três cartões com contadores animados sincronizados aos cue points da locução.
 */
import React from 'react';
import { Easing, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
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
 * Cena 5: Barra Horizontal Única de Distribuição (Neutros em cinza-azulado,
 * Positivos em ciano #00E5FF, Negativos em magenta #FF1E56) sincronizada com a narração.
 */
export const SentimentScene: React.FC<SceneProps> = ({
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
  // Preenchimento progressivo da barra horizontal com desaceleração cúbica entre 5% e 45% da cena
  const barProgress = interpolate(frame, [cue(0.05), cue(0.45)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  const positive = Number(scene.visualData?.positive ?? 24);
  const neutral = Number(scene.visualData?.neutral ?? 64);
  const negative = Number(scene.visualData?.negative ?? 12);

  const items = [
    { label: 'Neutros', value: neutral, color: '#64748B', desc: 'Cobertura informativa sem polaridade' },
    { label: 'Positivos', value: positive, color: palette.accent, desc: 'Menções favoráveis e entregas reconhecidas' },
    { label: 'Negativos', value: negative, color: palette.magenta, desc: 'Alertas e pontos críticos monitorados' },
  ];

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
          DISTRIBUIÇÃO DE SENTIMENTO · INTEGRIDADE 100%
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

      <div
        style={{
          backgroundColor: palette.cardBg,
          borderRadius: 24,
          padding: 44,
          border: `1px solid ${palette.isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.15)'}`,
          maxWidth: 1520,
        }}
      >
        {/* Barra horizontal progressiva única */}
        <div
          style={{
            width: '100%',
            height: 76,
            borderRadius: 16,
            overflow: 'hidden',
            display: 'flex',
            backgroundColor: palette.isLight ? '#E2E8F0' : 'rgba(255,255,255,0.08)',
            marginBottom: 40,
          }}
        >
          <div style={{ width: `${neutral * barProgress}%`, backgroundColor: '#64748B' }} />
          <div style={{ width: `${positive * barProgress}%`, backgroundColor: palette.accent }} />
          <div style={{ width: `${negative * barProgress}%`, backgroundColor: palette.magenta }} />
        </div>

        {/* Contadores animados abaixo */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 28 }}>
          {items.map((item, idx) => (
            <div
              key={item.label}
              style={{
                padding: '26px 28px',
                borderRadius: 18,
                borderTop: `4px solid ${item.color}`,
                backgroundColor: palette.isLight ? '#F1F5F9' : 'rgba(255,255,255,0.05)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: 3,
                    backgroundColor: item.color,
                    display: 'inline-block',
                  }}
                />
                <span style={{ color: palette.textPrimary, fontSize: 23, fontWeight: 700 }}>
                  {item.label}
                </span>
              </div>
              <div
                style={{
                  color: item.color,
                  fontSize: 60,
                  fontWeight: 800,
                  marginTop: 10,
                  fontFamily: `${brandKit.headingFont}, Space Grotesk, sans-serif`,
                }}
              >
                <AnimatedCounter valueText={`${item.value}%`} delayFrames={stagger(idx, items.length, 0.14, 0.55)} durationFrames={25} />
              </div>
              <div style={{ color: palette.textMuted, fontSize: 17, marginTop: 6 }}>
                {item.desc}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Radar discreto no canto inferior direito */}
      <div style={{ position: 'absolute', right: 56, bottom: 92, pointerEvents: 'none' }}>
        <LagosRadar
          size={205}
          opacity={0.5}
          accentColor={palette.accent}
          magentaColor={palette.magenta}
          isLightTheme={palette.isLight}
        />
      </div>
    </div>
  );
};
