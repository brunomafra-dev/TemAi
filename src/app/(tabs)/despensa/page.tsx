"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { buildAuthHeaders } from "@/features/recipes/api-client";
import { publicEnv } from "@/lib/env-public";

type PantryItem = {
  id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  expiresAt: string | null;
  inStock: boolean;
};

async function pantryRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const authHeaders = await buildAuthHeaders();
  const response = await fetch(path, { ...init, headers: { ...authHeaders, ...(init?.headers || {}) } });
  const payload = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw new Error(payload.message || "Não foi possível atualizar a despensa.");
  return payload;
}

function daysUntil(date: string | null): number | null {
  if (!date) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.ceil((new Date(`${date}T00:00:00`).getTime() - today.getTime()) / 86_400_000);
}

export default function DespensaPage() {
  const router = useRouter();
  const [items, setItems] = useState<PantryItem[]>([]);
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      if (!publicEnv.pantryEnabled) throw new Error("Este recurso ainda não foi ativado no ambiente.");
      const data = await pantryRequest<{ items: PantryItem[] }>("/api/pantry", { cache: "no-store" });
      setItems(data.items);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Falha ao carregar.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const availableItems = useMemo(
    () =>
      items
        .filter((item) => item.inStock)
        .sort((left, right) => (left.expiresAt || "9999").localeCompare(right.expiresAt || "9999")),
    [items],
  );

  async function addItem(event: React.FormEvent) {
    event.preventDefault();
    try {
      setMessage("");
      await pantryRequest("/api/pantry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          quantity: quantity ? Number(quantity) : null,
          unit: unit || null,
          expiresAt: expiresAt || null,
          inStock: true,
        }),
      });
      setName("");
      setQuantity("");
      setUnit("");
      setExpiresAt("");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Falha ao adicionar.");
    }
  }

  async function patchItem(id: string, updates: Record<string, unknown>) {
    await pantryRequest("/api/pantry", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...updates }),
    });
    await load();
  }

  async function removeItem(id: string) {
    await pantryRequest("/api/pantry", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    await load();
  }

  function editItem(item: PantryItem) {
    const nextName = window.prompt("Nome do ingrediente", item.name);
    if (!nextName?.trim()) return;
    const nextQuantity = window.prompt(
      "Quantidade (deixe vazio para remover)",
      item.quantity === null ? "" : String(item.quantity),
    );
    if (nextQuantity === null) return;
    const nextUnit = window.prompt("Unidade", item.unit || "");
    if (nextUnit === null) return;
    const nextExpiresAt = window.prompt("Validade no formato AAAA-MM-DD", item.expiresAt || "");
    if (nextExpiresAt === null) return;
    void patchItem(item.id, {
      name: nextName.trim(),
      quantity: nextQuantity.trim() ? Number(nextQuantity) : null,
      unit: nextUnit.trim() || null,
      expiresAt: nextExpiresAt.trim() || null,
    }).catch((error) => setMessage(error instanceof Error ? error.message : "Falha ao editar."));
  }

  function cookWithPantry() {
    const ingredients = availableItems
      .slice(0, 50)
      .map((item) => `${item.quantity ?? ""} ${item.unit ?? ""} ${item.name}`.replace(/\s+/g, " ").trim())
      .join(", ")
      .slice(0, 3500);
    router.push(`/gerar-receita-ia?mode=text&ingredients=${encodeURIComponent(ingredients)}`);
  }

  return (
    <div className="space-y-5 pb-8">
      <header>
        <Link href="/" className="text-sm font-semibold text-primary">
          ← Home
        </Link>
        <h1 className="mt-1 font-display text-3xl text-[#2A1E17]">Despensa Inteligente</h1>
        <p className="mt-1 text-sm text-[#6E6258]">
          Organize ingredientes e use primeiro o que está perto de vencer.
        </p>
      </header>

      <form onSubmit={addItem} className="space-y-3 rounded-[1.5rem] border border-[#E7DCCB] bg-white p-4">
        <input
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Ingrediente"
          className="w-full rounded-xl border border-[#DCCFBC] p-3"
        />
        <div className="grid grid-cols-2 gap-3">
          <input
            type="number"
            min="0"
            step="0.01"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            placeholder="Quantidade"
            className="rounded-xl border border-[#DCCFBC] p-3"
          />
          <input
            value={unit}
            onChange={(event) => setUnit(event.target.value)}
            placeholder="Unidade"
            className="rounded-xl border border-[#DCCFBC] p-3"
          />
        </div>
        <label className="block text-xs font-semibold text-[#6E6258]">
          Validade
          <input
            type="date"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.target.value)}
            className="mt-1 w-full rounded-xl border border-[#DCCFBC] p-3 text-sm"
          />
        </label>
        <p className="text-xs leading-5 text-[#7A7068]">
          Itens já abertos podem ter prazo diferente da validade do rótulo original. Siga sempre a
          recomendação de conservação e de consumo após aberto indicada na embalagem.
        </p>
        <button type="submit" className="w-full rounded-xl bg-primary px-4 py-3 font-semibold text-white">
          Adicionar
        </button>
      </form>

      <button
        type="button"
        onClick={cookWithPantry}
        disabled={!availableItems.length}
        className="w-full rounded-xl bg-[#2A1E17] px-4 py-3 font-semibold text-white disabled:opacity-45"
      >
        Cozinhar com minha despensa
      </button>

      {loading ? <p className="text-sm">Carregando…</p> : null}
      <div className="space-y-3">
        {items.map((item) => {
          const days = daysUntil(item.expiresAt);
          const urgent = days !== null && days <= 3;
          return (
            <article
              key={item.id}
              className={`rounded-[1.3rem] border p-4 ${urgent ? "border-amber-400 bg-amber-50" : "border-[#E7DCCB] bg-white"}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p
                    className={`font-semibold ${item.inStock ? "text-[#2A1E17]" : "text-[#8E8680] line-through"}`}
                  >
                    {item.name}
                  </p>
                  <p className="text-xs text-[#6E6258]">
                    {item.quantity ?? "—"} {item.unit || ""}
                    {item.expiresAt
                      ? ` · validade ${new Date(`${item.expiresAt}T00:00:00`).toLocaleDateString("pt-BR")}`
                      : ""}
                  </p>
                  {urgent ? (
                    <p className="mt-1 text-xs font-semibold text-amber-800">
                      {days! < 0 ? "Vencido" : days === 0 ? "Vence hoje" : `Vence em ${days} dia(s)`}
                    </p>
                  ) : null}
                </div>
                <input
                  type="checkbox"
                  checked={item.inStock}
                  onChange={(event) => void patchItem(item.id, { inStock: event.target.checked })}
                  aria-label={`Marcar ${item.name} como disponível`}
                  className="h-5 w-5 accent-[#C66A3D]"
                />
              </div>
              <div className="mt-3 flex gap-3 text-xs font-semibold">
                <button type="button" onClick={() => editItem(item)} className="text-primary">
                  Editar
                </button>
                <button type="button" onClick={() => void removeItem(item.id)} className="text-red-700">
                  Remover
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {!loading && !items.length ? (
        <p className="rounded-xl bg-[#FFF9EF] p-4 text-sm text-[#6E6258]">Sua despensa ainda está vazia.</p>
      ) : null}
      {message ? <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{message}</p> : null}
    </div>
  );
}
