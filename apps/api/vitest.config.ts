/**
 * Configuração do Vitest para a suíte de testes da API da plataforma Lagos.
 * Define o ambiente Node.js, timeouts estendidos para operações de renderização e banco,
 * e execução isolada em processo único para evitar conflitos de estado.
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Executa os testes diretamente no runtime Node.js
    environment: 'node',
    // Timeouts ampliados para suportar testes de integração com PGlite e FFmpeg/Remotion
    testTimeout: 240000,
    hookTimeout: 60000,
    // Usa pool de forks em processo único para manter consistência entre testes sequenciais
    pool: 'forks',
    singleFork: true,
  },
});
