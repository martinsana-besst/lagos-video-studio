import React from 'react';
import { interpolate, useCurrentFrame } from 'remotion';
import type { BrandKit, ScriptScene, VisualStyle } from '@lagos/shared';
import { getStylePalette } from '../types.js';

interface SceneProps {
  scene: ScriptScene;
  visualStyle: VisualStyle;
  brandKit: BrandKit;
}

export const SentimentScene: React.FC<SceneProps> = ({
  scene,
  visualStyle,
  brandKit,
}) => {
  const frame = useCurrentFrame();
  const palette = getStylePalette(visualStyle, brandKit);
  const progress = interpolate(frame, [0, 20], [0, 1], { extrapolateRight: 'clamp' });

  const positive = Number(scene.visualData?.positive ?? 24);
  const neutral = Number(scene.visualData?.neutral ?? 64);
  const negative = Number(scene.visualData?.negative ?? 12);

  return (
    <div
      style={{
        flex: 1,
        padding: '150px 96px 140px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 36,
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
        <p style={{ color: palette.textMuted, fontSize: 25, marginTop: 12 }}>
          {scene.onScreenSubtitle}
        </p>
      </div>

      <div
        style={{
          backgroundColor: palette.cardBg,
          borderRadius: 24,
          padding: 44,
          border: `1px solid ${palette.isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.15)'}`,
        }}
      >
        <div
          style={{
            width: '100%',
            height: 54,
            borderRadius: 14,
            overflow: 'hidden',
            display: 'flex',
            marginBottom: 38,
          }}
        >
          <div style={{ width: `${positive * progress}%`, backgroundColor: '#15803D' }} />
          <div style={{ width: `${neutral * progress}%`, backgroundColor: '#64748B' }} />
          <div style={{ width: `${negative * progress}%`, backgroundColor: '#B91C1C' }} />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 24 }}>
          {[
            { label: 'Positivo', value: positive, color: '#22C55E' },
            { label: 'Neutro', value: neutral, color: '#94A3B8' },
            { label: 'Negativo', value: negative, color: '#EF4444' },
          ].map((item) => (
            <div
              key={item.label}
              style={{
                padding: 24,
                borderRadius: 16,
                backgroundColor: palette.isLight ? '#F1F5F9' : 'rgba(255,255,255,0.06)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: '50%',
                    backgroundColor: item.color,
                    display: 'inline-block',
                  }}
                />
                <span style={{ color: palette.textMuted, fontSize: 22, fontWeight: 600 }}>
                  {item.label}
                </span>
              </div>
              <div style={{ color: palette.textPrimary, fontSize: 52, fontWeight: 800, marginTop: 10 }}>
                {item.value}%
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
