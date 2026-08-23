"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusMessage } from "@/components/ui/status-message";
import { buildAuthHeaders } from "@/features/recipes/api-client";
import { publicEnv } from "@/lib/env-public";
import { getUserFacingMessage } from "@/lib/user-facing-error";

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
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      if (!publicEnv.pantryEnabled) throw new Error("Este recurso ainda não foi ativado no ambiente.");
      const data = await pantryRequest<{ items: PantryItem[] }>("/api/pantry", { cache: "no-store" });
      setItems(data.items);
      setMessage("");
    } catch (error) {
      setMessage(getUserFacingMessage(error, "Não foi possível carregar sua despensa. Tente novamente."));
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
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingId ? { id: editingId } : {}),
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
      setEditingId(null);
      await load();
    } catch (error) {
      setMessage(getUserFacingMessage(error, "Não foi possível salvar esse item. Tente novamente."));
    }
  }

  async function patchItem(id: string, updates: Record<string, unknown>) {
    try {
      setMessage("");
      await pantryRequest("/api/pantry", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...updates }),
      });
      await load();
    } catch (error) {
      setMessage(getUserFacingMessage(error, "Não foi possível atualizar esse item. Tente novamente."));
    }
  }

  async function removeItem(id: string) {
    try {
      setMessage("");
      await pantryRequest("/api/pantry", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (editingId === id) cancelEdit();
      await load();
    } catch (error) {
      setMessage(getUserFacingMessage(error, "Não foi possível remover esse item. Tente novamente."));
    }
  }

  function editItem(item: PantryItem) {
    setEditingId(item.id);
    setName(item.name);
    setQuantity(item.quantity === null ? "" : String(item.quantity));
    setUnit(item.unit || "");
    setExpiresAt(item.expiresAt || "");
    setMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancelEdit() {
    setEditingId(null);
    setName("");
    setQuantity("");
    setUnit("");
    setExpiresAt("");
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
          ← Voltar ao início
        </Link>
        <h1 className="mt-1 font-display text-3xl text-[#2A1E17]">Despensa Inteligente</h1>
        <p className="mt-1 text-sm text-[#6E6258]">
          Organize ingredientes e use primeiro o que está perto de vencer.
        </p>
      </header>

      <form
        onSubmit={addItem}
        className="space-y-3 rounded-[1.5rem] border border-border bg-surface p-4 shadow-sm"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-foreground">
            {editingId ? "Editar item" : "Adicionar item"}
          </h2>
          {editingId ? (
            <button type="button" onClick={cancelEdit} className="text-sm font-semibold text-primary">
              Cancelar
            </button>
          ) : null}
        </div>
        <Input
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Ingrediente"
        />
        <div className="grid grid-cols-2 gap-3">
          <Input
            type="number"
            min="0"
            step="0.01"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            placeholder="Quantidade"
          />
          <Input value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="Unidade" />
        </div>
        <label className="block text-xs font-semibold text-[#6E6258]">
          Validade
          <Input
            type="date"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.target.value)}
            className="mt-1"
          />
        </label>
        <p className="text-xs leading-5 text-[#7A7068]">
          Itens já abertos podem ter prazo diferente da validade do rótulo original. Siga sempre a
          recomendação de conservação e de consumo após aberto indicada na embalagem.
        </p>
        <Button type="submit" className="w-full rounded-xl">
          {editingId ? "Salvar alterações" : "Adicionar à despensa"}
        </Button>
      </form>

      <Button
        type="button"
        onClick={cookWithPantry}
        disabled={!availableItems.length}
        className="w-full rounded-xl bg-foreground"
      >
        Cozinhar com minha despensa
      </Button>

      {loading ? (
        <div aria-label="Carregando itens" className="space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : null}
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
        <EmptyState
          title="Sua despensa está vazia"
          description="Adicione os ingredientes que você tem para receber sugestões mais úteis."
        />
      ) : null}
      {message ? <StatusMessage tone="error">{message}</StatusMessage> : null}
    </div>
  );
}
