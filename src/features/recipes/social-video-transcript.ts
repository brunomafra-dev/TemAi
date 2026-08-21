import "server-only";
import { extractRecipeContextFromShare } from "@/features/recipes/shared-recipe-context";
import { serverEnv } from "@/lib/env-server";

type TranscriptChunk = { text?: unknown };
type TranscriptPayload = {
  content?: unknown;
  jobId?: unknown;
  status?: unknown;
  error?: { message?: unknown; details?: unknown } | null;
};

type SocialVideoMetadataPayload = {
  title?: unknown;
  description?: unknown;
};

export class SocialVideoTranscriptError extends Error {
  status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "SocialVideoTranscriptError";
    this.status = status;
  }
}

function transcriptText(payload: TranscriptPayload): string {
  if (typeof payload.content === "string") return payload.content.trim();
  if (!Array.isArray(payload.content)) return "";
  return payload.content
    .map((chunk) => (chunk && typeof chunk === "object" ? (chunk as TranscriptChunk).text : ""))
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function providerMessage(status: number): SocialVideoTranscriptError {
  if (status === 401) {
    return new SocialVideoTranscriptError("Importação por link ainda não foi configurada no servidor.", 503);
  }
  if (status === 402) {
    return new SocialVideoTranscriptError("Os créditos do serviço de transcrição acabaram.", 503);
  }
  if (status === 403 || status === 404) {
    return new SocialVideoTranscriptError(
      "Não foi possível acessar esse vídeo. Confirme que ele é público e não possui restrição de idade ou região.",
      422,
    );
  }
  if (status === 429) {
    return new SocialVideoTranscriptError(
      "Serviço de transcrição ocupado. Tente novamente em instantes.",
      429,
    );
  }
  return new SocialVideoTranscriptError("Não foi possível ouvir esse link agora. Tente novamente.", 502);
}

async function providerFetch(url: string, apiKey: string): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    return await fetch(url, {
      headers: {
        Accept: "application/json",
        "x-api-key": apiKey,
      },
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new SocialVideoTranscriptError("O serviço demorou para responder. Tente novamente.", 504);
    }
    throw new SocialVideoTranscriptError("Falha temporária ao acessar o serviço de transcrição.", 502);
  } finally {
    clearTimeout(timeout);
  }
}

async function readProviderResponse(response: Response): Promise<TranscriptPayload> {
  const payload = (await response.json().catch(() => ({}))) as TranscriptPayload;
  if (!response.ok) throw providerMessage(response.status);
  return payload;
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function requireSupadataApiKey(): string {
  const apiKey = serverEnv.supadataApiKey();
  if (!apiKey) {
    throw new SocialVideoTranscriptError(
      "Importação por link ainda não foi configurada. Adicione SUPADATA_API_KEY no servidor.",
      503,
    );
  }
  return apiKey;
}

export async function extractRecipeContextFromSocialVideoMetadata(sourceUrl: string): Promise<string | null> {
  const apiKey = requireSupadataApiKey();
  try {
    const query = new URLSearchParams({ url: sourceUrl });
    const response = await providerFetch(`https://api.supadata.ai/v1/metadata?${query}`, apiKey);
    if (!response.ok) {
      if (response.status === 401 || response.status === 402) throw providerMessage(response.status);
      return null;
    }
    const payload = (await response.json().catch(() => ({}))) as SocialVideoMetadataPayload;
    return extractRecipeContextFromShare({
      title: typeof payload.title === "string" ? payload.title : null,
      text: typeof payload.description === "string" ? payload.description : null,
    });
  } catch (error) {
    if (error instanceof SocialVideoTranscriptError && error.status === 503) throw error;
    return null;
  }
}

export async function transcribeSocialVideoUrl(sourceUrl: string): Promise<string> {
  const apiKey = requireSupadataApiKey();

  const query = new URLSearchParams({
    url: sourceUrl,
    lang: "pt",
    text: "true",
    mode: "auto",
  });
  const initial = await providerFetch(`https://api.supadata.ai/v1/transcript?${query}`, apiKey);
  const initialPayload = await readProviderResponse(initial);
  const immediateTranscript = transcriptText(initialPayload);
  if (immediateTranscript) return immediateTranscript.slice(0, 100_000);

  const jobId = typeof initialPayload.jobId === "string" ? initialPayload.jobId.trim() : "";
  if (!jobId) {
    throw new SocialVideoTranscriptError("O vídeo não possui fala suficiente para formar uma receita.", 422);
  }

  const deadline = Date.now() + serverEnv.supadataTimeoutMs();
  while (Date.now() < deadline) {
    await wait(1_000);
    const response = await providerFetch(
      `https://api.supadata.ai/v1/transcript/${encodeURIComponent(jobId)}`,
      apiKey,
    );
    const payload = await readProviderResponse(response);
    const status = typeof payload.status === "string" ? payload.status : "";
    const transcript = transcriptText(payload);
    if (status === "completed" && transcript) return transcript.slice(0, 100_000);
    if (status === "failed") {
      throw new SocialVideoTranscriptError("A transcrição desse vídeo falhou. Tente outro link.", 422);
    }
  }

  throw new SocialVideoTranscriptError(
    "A transcrição continua sendo preparada. Aguarde um pouco e tente importar novamente.",
    504,
  );
}

export function isSocialVideoTranscriptError(error: unknown): error is SocialVideoTranscriptError {
  return error instanceof SocialVideoTranscriptError;
}
