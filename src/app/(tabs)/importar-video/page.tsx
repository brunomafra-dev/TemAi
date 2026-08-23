"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import * as tus from "tus-js-client";
import { StatusMessage } from "@/components/ui/status-message";
import { buildAuthHeaders } from "@/features/recipes/api-client";
import { upsertAuthoredRecipe } from "@/features/recipes/local-storage";
import { validateRecipeImportFile } from "@/features/recipes/recipe-import-validation";
import {
  extractFirstHttpUrl,
  platformLabel,
  validateSocialVideoUrl,
} from "@/features/recipes/social-video-url";
import type { Recipe, RecipeImportDraft } from "@/features/recipes/types";
import { publicEnv } from "@/lib/env-public";
import { getUserFacingMessage } from "@/lib/user-facing-error";

type UploadPreparation = {
  id: string;
  upload: {
    endpoint: string;
    bucketName: string;
    objectName: string;
    contentType: string;
    signature: string;
  };
};

type LinkPreparation = {
  id: string;
  status: "uploaded";
  sourceUrl: string;
  platform: "youtube" | "instagram" | "tiktok" | "facebook" | "x";
};

const draftLabels: Record<RecipeImportDraft["estimatedFields"][number], string> = {
  title: "título",
  description: "descrição",
  category: "categoria",
  ingredients: "ingredientes",
  steps: "etapas",
  prepMinutes: "tempo",
  servings: "porções",
};

async function readJson<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw new Error(payload.message || "Não foi possível concluir a importação.");
  return payload;
}

export default function ImportarVideoPage() {
  const router = useRouter();
  const uploadRef = useRef<tus.Upload | null>(null);
  const linkInputRef = useRef<HTMLInputElement | null>(null);
  const [link, setLink] = useState("");
  const [sharedTitle, setSharedTitle] = useState("");
  const [sharedText, setSharedText] = useState("");
  const [sharedLinkReceived, setSharedLinkReceived] = useState(false);
  const [pasteMenuOpen, setPasteMenuOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [jobId, setJobId] = useState("");
  const [draft, setDraft] = useState<RecipeImportDraft | null>(null);
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<"idle" | "uploading" | "processing" | "review" | "saving">("idle");
  const [message, setMessage] = useState("");

  const estimated = useMemo(() => new Set(draft?.estimatedFields || []), [draft]);
  const linkPlatform = useMemo(() => {
    if (!link.trim()) return "";
    try {
      return platformLabel(validateSocialVideoUrl(link).platform);
    } catch {
      return "";
    }
  }, [link]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const receivedTitle = params.get("title") || "";
    const receivedText = params.get("text") || "";
    const combinedShare = [params.get("url"), receivedText, receivedTitle]
      .filter((value): value is string => Boolean(value))
      .join(" ");
    const sharedUrl = extractFirstHttpUrl(combinedShare);
    if (!sharedUrl) return;
    setLink(sharedUrl);
    setSharedTitle(receivedTitle);
    setSharedText(receivedText);
    setSharedLinkReceived(true);
  }, []);

  function updateDraft<Key extends keyof RecipeImportDraft>(key: Key, value: RecipeImportDraft[Key]) {
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  }

  async function processJob(id: string, authHeaders: Record<string, string>) {
    setPhase("processing");
    const result = await readJson<{ draft: RecipeImportDraft }>(
      await fetch(`/api/recipe-imports/${id}/process`, {
        method: "POST",
        headers: authHeaders,
      }),
    );
    setDraft(result.draft);
    setPhase("review");
  }

  async function startLinkImport() {
    try {
      setMessage("");
      if (!publicEnv.socialImportEnabled) throw new Error("Este recurso ainda não foi ativado no ambiente.");
      const source = validateSocialVideoUrl(link);
      if (!rightsConfirmed) throw new Error("Confirme que você pode processar esse conteúdo.");
      const authHeaders = await buildAuthHeaders();
      if (!authHeaders.Authorization) throw new Error("Sua sessão expirou. Entre novamente.");

      const preparation = await readJson<LinkPreparation>(
        await fetch("/api/recipe-imports/from-url", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders },
          body: JSON.stringify({
            url: source.url,
            rightsConfirmed: true,
            sharedTitle: sharedTitle || undefined,
            sharedText: sharedText || undefined,
          }),
        }),
      );
      setJobId(preparation.id);
      await processJob(preparation.id, authHeaders);
    } catch (error) {
      setPhase("idle");
      setMessage(
        getUserFacingMessage(
          error,
          "Não foi possível importar esse link. Confira se o vídeo está público e tente novamente.",
        ),
      );
    }
  }

  async function startFileImport() {
    try {
      setMessage("");
      if (!publicEnv.socialImportEnabled) throw new Error("Este recurso ainda não foi ativado no ambiente.");
      if (!file) throw new Error("Escolha um arquivo de áudio ou vídeo.");
      if (!rightsConfirmed) throw new Error("Confirme que você pode processar este arquivo.");
      validateRecipeImportFile(file);
      const authHeaders = await buildAuthHeaders();
      if (!authHeaders.Authorization) throw new Error("Sua sessão expirou. Entre novamente.");

      const preparation = await readJson<UploadPreparation>(
        await fetch("/api/recipe-imports/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders },
          body: JSON.stringify({
            fileName: file.name,
            mimeType: file.type,
            fileSize: file.size,
            rightsConfirmed: true,
          }),
        }),
      );
      setJobId(preparation.id);
      setPhase("uploading");

      await new Promise<void>((resolve, reject) => {
        const upload = new tus.Upload(file, {
          endpoint: preparation.upload.endpoint,
          headers: { "x-signature": preparation.upload.signature },
          chunkSize: 6 * 1024 * 1024,
          uploadDataDuringCreation: true,
          removeFingerprintOnSuccess: true,
          retryDelays: [0, 1000, 3000, 5000],
          metadata: {
            bucketName: preparation.upload.bucketName,
            objectName: preparation.upload.objectName,
            contentType: preparation.upload.contentType,
            cacheControl: "3600",
          },
          onError: reject,
          onProgress: (uploaded, total) => setProgress(total ? Math.round((uploaded / total) * 100) : 0),
          onSuccess: () => resolve(),
        });
        uploadRef.current = upload;
        upload.start();
      });

      await processJob(preparation.id, authHeaders);
    } catch (error) {
      setPhase("idle");
      setMessage(
        getUserFacingMessage(error, "Não foi possível importar esse arquivo agora. Tente novamente."),
      );
    }
  }

  async function pasteLink() {
    try {
      const clipboardText = await navigator.clipboard.readText();
      const pastedUrl = extractFirstHttpUrl(clipboardText) || clipboardText;
      setLink(pastedUrl);
      setSharedTitle("");
      setSharedText(clipboardText);
      setSharedLinkReceived(false);
      setPasteMenuOpen(false);
      setMessage("");
    } catch {
      setMessage("Não consegui acessar a área de transferência. Toque no campo e use Colar.");
    }
  }

  async function saveDraft() {
    if (!draft || !jobId) return;
    try {
      setMessage("");
      setPhase("saving");
      const authHeaders = await buildAuthHeaders();
      const result = await readJson<{ recipe: Recipe }>(
        await fetch(`/api/recipe-imports/${jobId}/save`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders },
          body: JSON.stringify({ draft, reviewConfirmed: true }),
        }),
      );
      upsertAuthoredRecipe(result.recipe);
      router.push("/minhas-receitas");
    } catch (error) {
      setPhase("review");
      setMessage(getUserFacingMessage(error, "Não foi possível salvar a receita agora. Tente novamente."));
    }
  }

  async function cancelImport() {
    uploadRef.current?.abort(true);
    if (jobId) {
      const authHeaders = await buildAuthHeaders();
      await fetch(`/api/recipe-imports/${jobId}`, { method: "DELETE", headers: authHeaders }).catch(
        () => undefined,
      );
    }
    setFile(null);
    setDraft(null);
    setJobId("");
    setProgress(0);
    setPhase("idle");
  }

  return (
    <div className="space-y-5 pb-8">
      <header className="space-y-1">
        <Link href="/" className="text-sm font-semibold text-primary">
          ← Voltar ao início
        </Link>
        <h1 className="font-display text-3xl text-[#2A1E17]">Importar receita de vídeo</h1>
        <p className="text-sm text-[#6E6258]">
          Cole o link de um vídeo. O TemAi procura primeiro a receita na descrição e usa o áudio quando
          necessário.
        </p>
      </header>

      {!draft ? (
        <section className="space-y-4 rounded-[1.6rem] border border-[#E7DCCB] bg-white p-5">
          {sharedLinkReceived ? (
            <div className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
              Link recebido pelo compartilhamento. Confirme abaixo para importar.
            </div>
          ) : null}

          <label className="block space-y-2 text-sm font-semibold text-[#2A1E17]">
            Link do vídeo
            <div className="flex gap-2">
              <input
                ref={linkInputRef}
                type="url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                placeholder="https://www.instagram.com/reel/..."
                value={link}
                disabled={phase !== "idle"}
                onChange={(event) => {
                  setLink(event.target.value);
                  setSharedTitle("");
                  setSharedText("");
                  setSharedLinkReceived(false);
                }}
                className="min-w-0 flex-1 rounded-xl border border-[#DCCFBC] bg-[#FFFCF7] p-3 text-sm font-normal"
              />
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setPasteMenuOpen(true);
                    setMessage("");
                  }}
                  disabled={phase !== "idle"}
                  className="rounded-xl border border-[#DCCFBC] px-3 py-3 text-sm font-bold text-primary disabled:opacity-50"
                  aria-expanded={pasteMenuOpen}
                  aria-controls="paste-link-menu"
                >
                  Colar
                </button>
                {pasteMenuOpen ? (
                  <div
                    id="paste-link-menu"
                    role="dialog"
                    aria-label="Opções para colar link"
                    className="absolute right-0 z-10 mt-2 w-52 rounded-xl border border-[#E7DCCB] bg-white p-2 shadow-lg"
                  >
                    <button
                      type="button"
                      onClick={() => void pasteLink()}
                      className="w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-[#2A1E17] hover:bg-[#FFF6EB]"
                    >
                      Colar da área de transferência
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPasteMenuOpen(false);
                        linkInputRef.current?.focus();
                      }}
                      className="w-full rounded-lg px-3 py-2 text-left text-sm text-[#6E6258] hover:bg-[#FFF6EB]"
                    >
                      Digitar manualmente
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </label>
          <p className="text-xs leading-5 text-[#7A7068]">
            Aceita links públicos do YouTube, Instagram, TikTok, Facebook e X.
            {linkPlatform ? ` Link reconhecido como ${linkPlatform}.` : ""}
          </p>

          <label className="flex items-start gap-3 text-sm text-[#554A42]">
            <input
              type="checkbox"
              checked={rightsConfirmed}
              disabled={phase !== "idle"}
              onChange={(event) => setRightsConfirmed(event.target.checked)}
              className="mt-1 h-4 w-4 accent-[#C66A3D]"
            />
            Confirmo que posso processar esse conteúdo para criar uma receita privada e respeitarei os
            direitos do autor.
          </label>
          {phase === "uploading" ? <StatusMessage>Enviando o arquivo… {progress}%</StatusMessage> : null}
          {phase === "processing" ? (
            <StatusMessage>
              Estamos lendo a descrição e organizando a receita. Se necessário, também analisaremos o áudio.
            </StatusMessage>
          ) : null}
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => void startLinkImport()}
              disabled={phase !== "idle" || !link.trim() || !rightsConfirmed}
              className="flex-1 rounded-xl bg-primary px-4 py-3 font-semibold text-white disabled:opacity-50"
            >
              Criar rascunho
            </button>
            {phase !== "idle" ? (
              <button
                type="button"
                onClick={() => void cancelImport()}
                className="rounded-xl border px-4 py-3"
              >
                Cancelar
              </button>
            ) : null}
          </div>

          <details className="rounded-xl border border-[#E7DCCB] bg-[#FFFCF7] p-4">
            <summary className="cursor-pointer text-sm font-bold text-[#554A42]">
              Prefiro enviar um arquivo
            </summary>
            <div className="mt-4 space-y-3">
              <label className="block space-y-2 text-sm font-semibold text-[#2A1E17]">
                Áudio ou vídeo (até 25 MB)
                <input
                  type="file"
                  accept=".mp3,.mp4,.mpeg,.m4a,.wav,.webm,audio/*,video/mp4,video/webm,video/mpeg"
                  disabled={phase !== "idle"}
                  onChange={(event) => setFile(event.target.files?.[0] || null)}
                  className="block w-full rounded-xl border border-[#DCCFBC] bg-white p-3 text-sm font-normal"
                />
              </label>
              <button
                type="button"
                onClick={() => void startFileImport()}
                disabled={phase !== "idle" || !file || !rightsConfirmed}
                className="w-full rounded-xl border border-primary px-4 py-3 font-semibold text-primary disabled:opacity-50"
              >
                Importar arquivo
              </button>
            </div>
          </details>

          <details className="rounded-xl border border-[#E7DCCB] p-4">
            <summary className="cursor-pointer text-sm font-bold text-[#554A42]">
              Compartilhar direto pelo iPhone
            </summary>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-xs leading-5 text-[#6E6258]">
              <li>No app Atalhos, crie um atalho chamado “Enviar para o TemAi”.</li>
              <li>Em Detalhes, ative “Mostrar na Folha de Compartilhamento” e aceite URLs e texto.</li>
              <li>Adicione “Codificar URL” para a Entrada do Atalho.</li>
              <li>
                Adicione “Abrir URLs” com:{" "}
                <code className="break-all">
                  https://temaiapp.vercel.app/importar-video?source=ios-shortcut&amp;url=[texto codificado]
                </code>
                .
              </li>
            </ol>
            <p className="mt-3 text-xs leading-5 text-[#7A7068]">
              Depois, ao compartilhar um Reel ou Short, escolha “Enviar para o TemAi” na lista de ações.
            </p>
          </details>
        </section>
      ) : (
        <section className="space-y-4 rounded-[1.6rem] border border-[#E7DCCB] bg-white p-5">
          <div className="rounded-xl bg-[#FFF2D8] p-3 text-sm text-[#6B4B18]">
            Revise tudo antes de salvar. Campos estimados pela IA aparecem destacados.
          </div>
          {draft.estimatedFields.length ? (
            <p className="text-xs text-[#7A6242]">
              Estimado: {draft.estimatedFields.map((field) => draftLabels[field]).join(", ")}.
            </p>
          ) : null}
          <label className="block text-sm font-semibold">
            Título
            <input
              value={draft.title}
              onChange={(event) => updateDraft("title", event.target.value)}
              className={`mt-1 w-full rounded-xl border p-3 ${estimated.has("title") ? "border-amber-500 bg-amber-50" : "border-[#DCCFBC]"}`}
            />
          </label>
          <label className="block text-sm font-semibold">
            Descrição
            <textarea
              value={draft.description}
              onChange={(event) => updateDraft("description", event.target.value)}
              className={`mt-1 min-h-20 w-full rounded-xl border p-3 ${estimated.has("description") ? "border-amber-500 bg-amber-50" : "border-[#DCCFBC]"}`}
            />
          </label>
          <label className="block text-sm font-semibold">
            Ingredientes (um por linha)
            <textarea
              value={draft.ingredients.join("\n")}
              onChange={(event) => updateDraft("ingredients", event.target.value.split("\n").filter(Boolean))}
              className={`mt-1 min-h-40 w-full rounded-xl border p-3 ${estimated.has("ingredients") ? "border-amber-500 bg-amber-50" : "border-[#DCCFBC]"}`}
            />
          </label>
          <label className="block text-sm font-semibold">
            Etapas (uma por linha)
            <textarea
              value={draft.steps.join("\n")}
              onChange={(event) => updateDraft("steps", event.target.value.split("\n").filter(Boolean))}
              className={`mt-1 min-h-48 w-full rounded-xl border p-3 ${estimated.has("steps") ? "border-amber-500 bg-amber-50" : "border-[#DCCFBC]"}`}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm font-semibold">
              Minutos
              <input
                type="number"
                min={1}
                value={draft.prepMinutes}
                onChange={(event) => updateDraft("prepMinutes", Number(event.target.value))}
                className={`mt-1 w-full rounded-xl border p-3 ${estimated.has("prepMinutes") ? "border-amber-500 bg-amber-50" : "border-[#DCCFBC]"}`}
              />
            </label>
            <label className="text-sm font-semibold">
              Porções
              <input
                type="number"
                min={1}
                value={draft.servings}
                onChange={(event) => updateDraft("servings", Number(event.target.value))}
                className={`mt-1 w-full rounded-xl border p-3 ${estimated.has("servings") ? "border-amber-500 bg-amber-50" : "border-[#DCCFBC]"}`}
              />
            </label>
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => void saveDraft()}
              disabled={phase === "saving"}
              className="flex-1 rounded-xl bg-primary px-4 py-3 font-semibold text-white disabled:opacity-50"
            >
              {phase === "saving" ? "Salvando…" : "Revisei e quero salvar"}
            </button>
            <button type="button" onClick={() => void cancelImport()} className="rounded-xl border px-4 py-3">
              Excluir
            </button>
          </div>
        </section>
      )}

      {message ? <StatusMessage tone="error">{message}</StatusMessage> : null}
      <p className="text-xs leading-5 text-[#7A7068]">
        O TemAi não guarda uma cópia do vídeo compartilhado. Arquivos enviados e transcrições são apagados
        após gerar o rascunho; rascunhos não salvos expiram em 7 dias.
      </p>
    </div>
  );
}
