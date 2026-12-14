import React from 'react';
import { interpolate, useCurrentFrame } from 'remotion';
import type { BrandKit, ScriptScene, VisualStyle } from '@lagos/shared';
import { getStylePalette } from '../types.js';

interface SceneProps {
  scene: ScriptScene;
  visualStyle: VisualStyle;
  brandKit: BrandKit;
}

export const ChannelComparisonScene: React.FC<SceneProps> = ({
  scene,
  visualStyle,
  brandKit,
}) => {
  const frame = useCurrentFrame();
  const palette = getStylePalette(visualStyle, brandKit);
  const progress = interpolate(frame, [0, 22], [0, 1], { extrapolateRight: 'clamp' });

  const onlinePct = Number(scene.visualData?.onlinePct ?? 68);
  const offlinePct = Number(scene.visualData?.offlinePct ?? 32);

  const channels = [
    { label: 'Mídia Online & Portais', pct: onlinePct, color: '#00D2D3' },
    { label: 'Mídia Offline (TV, Rádio e Impresso)', pct: offlinePct, color: '#E11D48' },
  ];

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
          COMPARAÇÃO ENTRE CANAIS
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
          display: 'flex',
          flexDirection: 'column',
          gap: 34,
        }}
      >
        {channels.map((ch) => (
          <div key={ch.label} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <span style={{ color: palette.textPrimary, fontSize: 28, fontWeight: 700 }}>
                {ch.label}
              </span>
              <span style={{ color: ch.color, fontSize: 40, fontWeight: 800 }}>
                {Math.round(ch.pct * progress)}%
              </span>
            </div>
            <div
              style={{
                width: '100%',
                height: 28,
                borderRadius: 99,
                backgroundColor: palette.isLight ? '#E2E8F0' : 'rgba(255,255,255,0.12)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${ch.pct * progress}%`,
                  height: '100%',
                  backgroundColor: ch.color,
                  borderRadius: 99,
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
