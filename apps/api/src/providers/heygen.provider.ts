/**
 * Adapter de integração com a API HeyGen para geração de trilha de apresentador/avatar realista.
 * Quando a variável `HEYGEN_API_KEY` não está configurada ou em modo cartoon interno,
 * retorna uma trilha determinística para o Safe Zone da composição sem bloquear a renderização.
 */
import type { AvatarMode } from '@lagos/shared';

/**
 * Parâmetros de entrada para preparação da faixa de apresentador/avatar.
 */
export interface HeyGenGenerateParams {
  avatarMode: AvatarMode;
  heygenAvatarId?: string | null;
  narrationSummary: string;
  durationSec: number;
}

/**
 * Resultado da preparação ou geração da trilha de avatar para a composição de vídeo.
 */
export interface HeyGenGenerateResult {
  provider: 'heygen_api' | 'heygen_fallback' | 'none';
  avatarIdUsed: string | null;
  status: string;
  estimatedUnitsSec: number;
  videoUrl?: string | null;
}

/**
 * Contrato de provedor responsável por preparar a camada de apresentador (HeyGen ou interna).
 */
export interface HeyGenProvider {
  preparePresenterTrack(params: HeyGenGenerateParams): Promise<HeyGenGenerateResult>;
}

/**
 * RF-P06b: Integração modular com HeyGen via HEYGEN_API_KEY (apenas em env var).
 * Quando HEYGEN_API_KEY não está configurada localmente, retorna trilha determinística
 * para o Safe Zone da composição sem bloquear o fluxo.
 */
/**
 * Cria o provedor HeyGen utilizando a chave de API informada ou fallback local seguro.
 */
export function createHeyGenProvider(apiKey: string): HeyGenProvider {
  return {
    async preparePresenterTrack(params: HeyGenGenerateParams): Promise<HeyGenGenerateResult> {
      // Sem avatar habilitado: ignora geração mantendo o fluxo limpo
      if (params.avatarMode === 'NONE') {
        return {
          provider: 'none',
          avatarIdUsed: null,
          status: 'SKIPPED',
          estimatedUnitsSec: 0,
        };
      }

      // Modo cartoon interno: utiliza a camada nativa do próprio motor de vídeo
      if (params.avatarMode === 'CARTOON_ANIME') {
        return {
          provider: 'heygen_fallback',
          avatarIdUsed: 'lagos-cartoon-internal-v1',
          status: 'INTERNAL_CARTOON_LAYER_READY',
          estimatedUnitsSec: Math.max(1, params.durationSec),
        };
      }

      const avatarId = params.heygenAvatarId?.trim() || 'Cassio_PTBR_Studio';

      // Quando há chave configurada, dispara geração na API v2 da HeyGen e faz polling curto
      if (apiKey && apiKey.trim().length > 0) {
        try {
          const response = await fetch('https://api.heygen.com/v2/video/generate', {
            method: 'POST',
            headers: {
              'X-Api-Key': apiKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              video_inputs: [
                {
                  character: { type: 'avatar', avatar_id: avatarId },
                  voice: { type: 'text', input_text: params.narrationSummary.slice(0, 600) },
                },
              ],
            }),
          });
          if (response.ok) {
            const payload = (await response.json().catch(() => ({}))) as {
              data?: { video_id?: string };
            };
            const videoId = payload.data?.video_id;
            let videoUrl: string | null = null;
            if (videoId) {
              for (let attempt = 0; attempt < 2; attempt++) {
                await new Promise((r) => setTimeout(r, 1200));
                const statusRes = await fetch(
                  `https://api.heygen.com/v1/video_status.get?video_id=${encodeURIComponent(videoId)}`,
                  { headers: { 'X-Api-Key': apiKey } },
                ).catch(() => null);
                if (statusRes?.ok) {
                  const statusJson = (await statusRes.json().catch(() => ({}))) as {
                    data?: { status?: string; video_url?: string };
                  };
                  if (statusJson.data?.status === 'completed' && statusJson.data?.video_url) {
                    videoUrl = statusJson.data.video_url;
                    break;
                  }
                }
              }
            }
            return {
              provider: 'heygen_api',
              avatarIdUsed: avatarId,
              status: videoUrl ? 'HEYGEN_VIDEO_READY' : 'HEYGEN_API_QUEUED',
              estimatedUnitsSec: Math.max(1, params.durationSec),
              videoUrl,
            };
          }
        } catch {
          // fallback abaixo em ambiente offline
        }
      }

      return {
        provider: 'heygen_fallback',
        avatarIdUsed: avatarId,
        status: 'HEYGEN_LOCAL_SAFEZONE_SYNTHESIS',
        estimatedUnitsSec: Math.max(1, params.durationSec),
      };
    },
  };
}
