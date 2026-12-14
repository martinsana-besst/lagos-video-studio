import React from 'react';
import { interpolate, useCurrentFrame } from 'remotion';
import type { BrandKit, ScriptScene, VisualStyle } from '@lagos/shared';
import { getStylePalette } from '../types.js';

interface SceneProps {
  scene: ScriptScene;
  visualStyle: VisualStyle;
  brandKit: BrandKit;
}

export const RankingClosingScene: React.FC<SceneProps> = ({
  scene,
  visualStyle,
  brandKit,
}) => {
  const frame = useCurrentFrame();
  const palette = getStylePalette(visualStyle, brandKit);
  const progress = interpolate(frame, [0, 20], [0, 1], { extrapolateRight: 'clamp' });

  const ranking = Array.isArray(scene.visualData?.ranking)
    ? (scene.visualData.ranking as Array<{ name: string; share: number }>)
    : [
        { name: 'Instituição Líder A', share: 31 },
        { name: 'Instituição B', share: 24 },
        { name: 'Instituição C', share: 19 },
        { name: 'Instituição D', share: 14 },
      ];

  return (
    <div
      style={{
        flex: 1,
        padding: '150px 96px 140px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 32,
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
          RANKING E SÍNTESE FINAL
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
      </div>

      <div
        style={{
          backgroundColor: palette.cardBg,
          borderRadius: 24,
          padding: 36,
          display: 'flex',
          flexDirection: 'column',
          gap: 20,
        }}
      >
        {ranking.slice(0, 4).map((item, idx) => (
          <div key={item.name} style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
            <div style={{ width: 280, color: palette.textPrimary, fontSize: 24, fontWeight: 700 }}>
              {idx + 1}. {item.name}
            </div>
            <div
              style={{
                flex: 1,
                height: 22,
                borderRadius: 99,
                backgroundColor: palette.isLight ? '#E2E8F0' : 'rgba(255,255,255,0.1)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${Math.min(100, item.share * 2.5) * progress}%`,
                  height: '100%',
                  backgroundColor: idx === 0 ? '#00D2D3' : brandKit.accentColor,
                  borderRadius: 99,
                }}
              />
            </div>
            <div style={{ width: 90, textAlign: 'right', color: palette.textPrimary, fontSize: 26, fontWeight: 800 }}>
              {item.share}%
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
