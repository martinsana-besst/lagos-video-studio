import React from 'react';
import { Composition } from 'remotion';
import { MonthlyReportVideo } from './components/MonthlyReportVideo.js';
import {
  getAspectDimensions,
  VIDEO_FPS,
  VIDEO_HEIGHT,
  VIDEO_WIDTH,
  type VideoCompositionProps,
} from './types.js';

const defaultProps: VideoCompositionProps = {
  projectName: 'FEBRABAN',
  clientName: 'FEBRABAN',
  productionTitle: 'Relatório Mensal de Mídia',
  referencePeriod: 'Setembro 2026',
  visualStyle: 'INSTITUCIONAL',
  brandKit: {
    clientLogoText: 'FEBRABAN',
    primaryColor: '#191F6C',
    secondaryColor: '#0F172A',
    accentColor: '#00D2D3',
    backgroundColor: '#121652',
    headingFont: 'Space Grotesk',
    bodyFont: 'Inter',
    footerText: 'Lagos Data Intelligence · Relatório Validado',
    coBrandingEnforced: true,
  },
  scenes: [
    {
      sceneNumber: 1,
      sceneType: 'COVER',
      title: 'Capa',
      narrationText: 'Confira os destaques do relatório mensal FEBRABAN.',
      onScreenTitle: 'Inteligência em perspectiva.',
      onScreenSubtitle: 'Síntese mensal com rastreabilidade na fonte.',
      durationSec: 4,
      sourceCitation: 'PDF pág. 01',
      lockedIndicators: [],
      visualData: {},
    },
  ],
  showCaptions: true,
};

export function calculateTotalFrames(scenes: VideoCompositionProps['scenes'], fps = VIDEO_FPS): number {
  const totalSec = scenes.reduce((acc, s) => acc + Math.max(1, s.durationSec), 0);
  return Math.max(fps, Math.round(totalSec * fps));
}

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="MonthlyReportVideo"
      component={MonthlyReportVideo as unknown as React.FC<Record<string, unknown>>}
      durationInFrames={calculateTotalFrames(defaultProps.scenes)}
      fps={VIDEO_FPS}
      width={VIDEO_WIDTH}
      height={VIDEO_HEIGHT}
      defaultProps={defaultProps as unknown as Record<string, unknown>}
      calculateMetadata={({ props }) => {
        const typed = props as unknown as VideoCompositionProps;
        const dims = getAspectDimensions(typed.aspectRatio);
        return {
          durationInFrames: calculateTotalFrames(typed.scenes ?? defaultProps.scenes),
          fps: VIDEO_FPS,
          width: dims.width,
          height: dims.height,
        };
      }}
    />
  );
};
