"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import * as tus from "tus-js-client";
import { buildAuthHeaders } from "@/features/recipes/api-client";
import { upsertAuthoredRecipe } from "@/features/recipes/local-storage";
import { validateRecipeImportFile } from "@/features/recipes/recipe-import-validation";
import type { Recipe, RecipeImportDraft } from "@/features/recipes/types";
import { publicEnv } from "@/lib/env-public";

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
  const [file, setFile] = useState<File | null>(null);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [jobId, setJobId] = useState("");
  const [draft, setDraft] = useState<RecipeImportDraft | null>(null);
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<"idle" | "uploading" | "processing" | "review" | "saving">("idle");
  const [message, setMessage] = useState("");

  const estimated = useMemo(() => new Set(draft?.estimatedFields || []), [draft]);

  function updateDraft<Key extends keyof RecipeImportDraft>(key: Key, value: RecipeImportDraft[Key]) {
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  }

  async function startImport() {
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

      setPhase("processing");
      const result = await readJson<{ draft: RecipeImportDraft }>(
        await fetch(`/api/recipe-imports/${preparation.id}/process`, {
          method: "POST",
          headers: authHeaders,
        }),
      );
      setDraft(result.draft);
      setPhase("review");
    } catch (error) {
      setPhase("idle");
      setMessage(error instanceof Error ? error.message : "Falha ao importar.");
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
      setMessage(error instanceof Error ? error.message : "Falha ao salvar.");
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
        <Link href="/criar" className="text-sm font-semibold text-primary">
          ← Voltar
        </Link>
        <h1 className="font-display text-3xl text-[#2A1E17]">Importar vídeo</h1>
        <p className="text-sm text-[#6E6258]">
          Envie seu arquivo; o TemAi transforma a fala em um rascunho privado para você revisar.
        </p>
      </header>

      {!draft ? (
        <section className="space-y-4 rounded-[1.6rem] border border-[#E7DCCB] bg-white p-5">
          <label className="block space-y-2 text-sm font-semibold text-[#2A1E17]">
            Arquivo (até 25 MB)
            <input
              type="file"
              accept=".mp3,.mp4,.mpeg,.m4a,.wav,.webm,audio/*,video/mp4,video/webm,video/mpeg"
              disabled={phase !== "idle"}
              onChange={(event) => setFile(event.target.files?.[0] || null)}
              className="block w-full rounded-xl border border-[#DCCFBC] bg-[#FFFCF7] p-3 text-sm"
            />
          </label>
          <label className="flex items-start gap-3 text-sm text-[#554A42]">
            <input
              type="checkbox"
              checked={rightsConfirmed}
              disabled={phase !== "idle"}
              onChange={(event) => setRightsConfirmed(event.target.checked)}
              className="mt-1 h-4 w-4 accent-[#C66A3D]"
            />
            Confirmo que sou responsável pelo arquivo e tenho autorização para processá-lo.
          </label>
          {phase === "uploading" ? <p className="text-sm">Enviando… {progress}%</p> : null}
          {phase === "processing" ? <p className="text-sm">Ouvindo e estruturando a receita…</p> : null}
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => void startImport()}
              disabled={phase !== "idle" || !file || !rightsConfirmed}
              className="flex-1 rounded-xl bg-primary px-4 py-3 font-semibold text-white disabled:opacity-50"
            >
              Importar receita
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

      {message ? <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{message}</p> : null}
      <p className="text-xs leading-5 text-[#7A7068]">
        O arquivo e a transcrição são apagados após gerar o rascunho. Falhas podem ficar disponíveis por até
        24 horas para nova tentativa; rascunhos não salvos expiram em 7 dias.
      </p>
    </div>
  );
}
