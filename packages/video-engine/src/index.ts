/**
 * @file Exportações públicas do pacote `@lagos/video-engine`.
 * Disponibiliza tipos de composição, componentes visuais, cenas Remotion e o calculador de frames
 * para o servidor de renderização e pré-visualização no estúdio web.
 */
export * from './types.js';
export * from './components/AnimatedCounter.js';
export * from './components/AvatarPresenterFrame.js';
export * from './components/DualBrandOverlay.js';
export * from './components/LagosRadar.js';
export * from './components/RadarCrossGrid.js';
export * from './components/SyncedCaptions.js';
export * from './components/MonthlyReportVideo.js';
export * from './scenes/RadarMetricsScene.js';
export * from './scenes/WeeklyDailyCardsScene.js';
export { calculateTotalFrames } from './Root.js';
