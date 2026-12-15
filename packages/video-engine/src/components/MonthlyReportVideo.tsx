/**
 * @file Composição principal `MonthlyReportVideo` do Estúdio de Vídeos Automatizados Lagos.
 * Orquestra em Remotion a sequência de cenas do roteiro, transições frame a frame, trilha sonora,
 * áudios de locução por cena, legendas sincronizadas, presença de avatar e camada fixa de co-branding.
 */
import React from 'react';
import { Audio, interpolate, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';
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
import { WeeklyDailyCardsScene } from '../scenes/WeeklyDailyCardsScene.js';

/** Envelope de transição suave (fade-in nos primeiros 10 frames e fade-out nos últimos 8 frames). */
const SceneTransitionEnvelope: React.FC<{
  durationInFrames: number;
  children: React.ReactNode;
}> = ({ durationInFrames, children }) => {
  const frame = useCurrentFrame();
  const fadeIn = interpolate(frame, [0, 10], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const fadeOut =
    durationInFrames > 24
      ? interpolate(frame, [durationInFrames - 8, durationInFrames], [1, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 1;
  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        display: 'flex',
        opacity: Math.min(fadeIn, fadeOut),
      }}
    >
      {children}
    </div>
  );
};

/**
 * Composição mestre do vídeo de relatório: valida o co-branding em runtime (`assertDualBranding`)
 * e encadeia cada cena do roteiro dentro de um `<Sequence>` Remotion com áudio, legendas e marca dupla.
 */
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
  backgroundTrackUrl,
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
      {/* Malha tecnológica de fundo e trilha sonora opcional em volume reduzido */}
      <RadarCrossGrid
        isLightTheme={palette.isLight}
        accentColor={palette.accent}
        radialGlowColor={palette.radialGlow}
      />
      {backgroundTrackUrl ? <Audio src={backgroundTrackUrl} volume={0.12} /> : null}

      {scenes.map((scene, index) => {
        const durationInFrames = Math.max(1, Math.round(scene.durationSec * fps));
        const fromFrame = runningStartFrame;
        runningStartFrame += durationInFrames;

        const audioMeta = sceneAudios.find((a) => a.sceneNumber === scene.sceneNumber);
        // No modo INTRO_OUTRO_ONLY, o avatar virtual aparece somente na abertura e no encerramento
        const isIntroOrOutro = index === 0 || index === scenes.length - 1;
        const showVirtualAvatarOnScene =
          avatarMode !== 'NONE' && (avatarPlacement === 'FULL_VIDEO' || isIntroOrOutro);

        return (
          <Sequence
            key={`${scene.sceneNumber}-${scene.sceneType}`}
            from={fromFrame}
            durationInFrames={durationInFrames}
          >
            <SceneTransitionEnvelope durationInFrames={durationInFrames}>
              {audioMeta?.audioUrl ? <Audio src={audioMeta.audioUrl} volume={1} /> : null}

              {scene.sceneType === 'COVER' && (
                <CoverScene
                  scene={scene}
                  clientName={clientName}
                  referencePeriod={referencePeriod}
                  periodicity={periodicity}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                  sceneDurationInFrames={durationInFrames}
                />
              )}
              {scene.sceneType === 'EXECUTIVE_SUMMARY' && (
                <ExecutiveSummaryScene
                  scene={scene}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                  sceneDurationInFrames={durationInFrames}
                />
              )}
              {scene.sceneType === 'CHANNEL_COMPARISON' && (
                <ChannelComparisonScene
                  scene={scene}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                  sceneDurationInFrames={durationInFrames}
                />
              )}
              {scene.sceneType === 'WEEKLY_DAILY_CARDS' && (
                <WeeklyDailyCardsScene
                  scene={scene}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                  sceneDurationInFrames={durationInFrames}
                />
              )}
              {scene.sceneType === 'SENTIMENT' && (
                <SentimentScene
                  scene={scene}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                  sceneDurationInFrames={durationInFrames}
                />
              )}
              {(scene.sceneType === 'CRITICAL_ALERTS' ||
                scene.sceneType === 'RISKS_OPPORTUNITIES' ||
                scene.sceneType === 'NARRATIVE_RADAR') && (
                <CriticalAlertsScene
                  scene={scene}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                  sceneDurationInFrames={durationInFrames}
                />
              )}
              {(scene.sceneType === 'TRENDS_COMPARISON' || scene.sceneType === 'TEMPORAL_BARS') && (
                <TrendsComparisonScene
                  scene={scene}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                  sceneDurationInFrames={durationInFrames}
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
                  clientName={clientName}
                  referencePeriod={referencePeriod}
                  visualStyle={visualStyle}
                  brandKit={brandKit}
                  sceneDurationInFrames={durationInFrames}
                />
              )}

              {showCaptions && (
                <SyncedCaptions
                  narrationText={scene.narrationText}
                  wordTimestamps={audioMeta?.wordTimestamps ?? []}
                  isLightTheme={palette.isLight}
                  sceneDurationInFrames={durationInFrames}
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
            </SceneTransitionEnvelope>
          </Sequence>
        );
      })}
    </div>
  );
};
