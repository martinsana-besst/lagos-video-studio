/**
 * @file Ponto de entrada do bundler Remotion para o Estúdio de Vídeos Automatizados Lagos.
 * Registra o componente raiz `RemotionRoot` usado pelo CLI e pelo worker de renderização.
 */
import { registerRoot } from 'remotion';
import { RemotionRoot } from './Root.js';

// Registra a árvore de composições no runtime do Remotion
registerRoot(RemotionRoot);
