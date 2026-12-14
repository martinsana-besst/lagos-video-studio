import React from 'react';
import { Audio, Sequence, useVideoConfig } from 'remotion';
import { assertDualBranding } from '@lagos/shared';
import { AvatarPresenterFrame } from './AvatarPresenterFrame.js';
import { DualBrandOverlay } from './DualBrandOverlay.js';
import { RadarCrossGrid } from './RadarCrossGrid.js';
import { SyncedCaptions } from './SyncedCaptions.js';
import { getStylePalette, type VideoCompositionProps } from '../types.js';
import { CoverScene } from '../scenes/CoverScene.js';
import { ExecutiveSummaryScene } from '../scenes/ExecutiveSummaryScene.js';
import { ChannelComparisonScene } from '../scenes/ChannelComparisonScene.js';
import { SentimentScene } from '../scenes/SentimentScene.js';
import { CriticalAlertsScene } from '../scenes/CriticalAlertsScene.js';
import { TrendsComparisonScene } from '../scenes/TrendsComparisonScene.js';
import { RadarMetricsScene } from '../scenes/RadarMetricsScene.js';
import { RankingClosingScene } from '../scenes/RankingClosingScene.js';

export const MonthlyReportVideo: React.FC<VideoCompositionProps> = ({
  clientName,
  productionTitle,
  referencePeriod,
  periodicity = 'MONTHLY',
  visualStyle,
  avatarMode = 'NONE',
  avatarPlacement = 'INTRO_OUTRO_ONLY',
  lightPresenceMode = 'AUDIO_WAVE',
  heygenAvatarId,
  heygenVideoUrl = null,
  brandKit,
  scenes,
  sceneAudios = [],
  showCaptions = true,
}) => {
  const { fps } = useVideoConfig();

  // RF-P08: Garantia em runtime na composição de vídeo de que o co-branding está ativo
  assertDualBranding(brandKit);

  const palette = getStylePalette(visualStyle, brandKit);

  let runningStartFrame = 0;

  return (
    <div
      style={{
        flex: 1,
        width: '100%',
        height: '100%',
        background: `linear-gradient(135deg, ${palette.bgPrimary} 0%, ${palette.bgSecondary} 100%)`,
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      <RadarCrossGrid isLightTheme={palette.isLight} accentColor={palette.accent} />
      {scenes.map((scene, index) => {
        const durationInFrames = Math.max(1, Math.round(scene.durationSec * fps));
        const fromFrame = runningStartFrame;
        runningStartFrame += durationInFrames;

        const audioMeta = sceneAudios.find((a) => a.sceneNumber === scene.sceneNumber);
        const isIntroOrOutro = index === 0 || index === scenes.length - 1;
        const showVirtualAvatarOnScene =
          avatarMode !== 'NONE' && (avatarPlacement === 'FULL_VIDEO' || isIntroOrOutro);

        return (
          <Sequence
            key={`${scene.sceneNumber}-${scene.sceneType}`}
            from={fromFrame}
            durationInFrames={durationInFrames}
          >
            <div style={{ position: 'relative', width: '100%', height: '100%', display: 'flex' }}>
              {audioMeta?.audioUrl ? <Audio src={audioMeta.audioUrl} /> : null}

              {scene.sceneType === 'COVER' && (
                <CoverScene
                  scene={scene}
                  clientName={clientName}
                  referencePeriod={referencePeriod}
                  periodicity={periodicity}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                />
              )}
              {scene.sceneType === 'EXECUTIVE_SUMMARY' && (
                <ExecutiveSummaryScene
                  scene={scene}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                />
              )}
              {scene.sceneType === 'CHANNEL_COMPARISON' && (
                <ChannelComparisonScene
                  scene={scene}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                />
              )}
              {scene.sceneType === 'SENTIMENT' && (
                <SentimentScene
                  scene={scene}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                />
              )}
              {scene.sceneType === 'CRITICAL_ALERTS' && (
                <CriticalAlertsScene
                  scene={scene}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                />
              )}
              {scene.sceneType === 'TRENDS_COMPARISON' && (
                <TrendsComparisonScene
                  scene={scene}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                />
              )}
              {scene.sceneType === 'RADAR_METRICS' && (
                <RadarMetricsScene
                  scene={scene}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                />
              )}
              {scene.sceneType === 'RANKING_CLOSING' && (
                <RankingClosingScene
                  scene={scene}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                />
              )}

              {showCaptions && (
                <SyncedCaptions
                  narrationText={scene.narrationText}
                  wordTimestamps={audioMeta?.wordTimestamps ?? []}
                  isLightTheme={palette.isLight}
                />
              )}

              <AvatarPresenterFrame
                avatarMode={showVirtualAvatarOnScene ? avatarMode : 'NONE'}
                lightPresenceMode={lightPresenceMode}
                heygenAvatarId={heygenAvatarId}
                heygenVideoUrl={heygenVideoUrl}
                clientName={clientName}
                accentColor={palette.accent}
                isLightTheme={palette.isLight}
              />

              {/* RF-P08: Identidade do Cliente + Lagos obrigatória em todas as cenas */}
              <DualBrandOverlay
                clientName={clientName}
                productionTitle={productionTitle}
                referencePeriod={referencePeriod}
                sceneIndex={index}
                totalScenes={scenes.length}
                visualStyle={visualStyle}
                brandKit={brandKit}
                sourceCitation={scene.sourceCitation}
              />
            </div>
          </Sequence>
        );
      })}
    </div>
  );
};
