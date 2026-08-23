"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { RecipeCard } from "@/components/recipes/recipe-card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { Recipe } from "@/features/recipes/types";

const libraryFilters = [
  { id: "todas", label: "Todas" },
  { id: "principais", label: "Principais" },
  { id: "veggie", label: "Veggie" },
  { id: "massas", label: "Massas" },
  { id: "kids", label: "Kids" },
  { id: "sobremesas", label: "Sobremesas" },
  { id: "bebidas", label: "Bebidas" },
  { id: "lanches", label: "Lanches" },
];

const CATALOG_REVISION = "curated-live-20260823";
const LIBRARY_CACHE_TTL_MS = 60_000;

type LibraryCacheEntry = {
  recipes: Recipe[];
  totalPages: number;
  totalItems: number;
  page: number;
  expiresAt: number;
};

const libraryCache = new Map<string, LibraryCacheEntry>();

function sanitizePage(value: string | null): number {
  const parsed = Number(value || "1");
  if (!Number.isFinite(parsed)) return 1;
  return Math.max(1, Math.floor(parsed));
}

function createSeed(): string {
  return `temai-library-${CATALOG_REVISION}`;
}

export default function LibraryPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4 pt-5" aria-label="Carregando biblioteca">
          <Skeleton className="h-10 w-48 rounded-xl" />
          <Skeleton className="h-12 w-full rounded-2xl" />
          <div className="grid grid-cols-2 gap-3">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-60 rounded-[1.4rem]" />
            ))}
          </div>
        </div>
      }
    >
      <LibraryPageContent />
    </Suspense>
  );
}

function LibraryPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const allowedFilters = useMemo(() => new Set(libraryFilters.map((item) => item.id)), []);

  const [search, setSearch] = useState(() => searchParams.get("q")?.trim() || "");
  const [selectedFilter, setSelectedFilter] = useState(() => {
    const fromUrl = searchParams.get("category")?.trim() || "todas";
    return allowedFilters.has(fromUrl) ? fromUrl : "todas";
  });
  const [page, setPage] = useState(() => sanitizePage(searchParams.get("page")));
  const [seed, setSeed] = useState(() => searchParams.get("seed")?.trim() || createSeed());

  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const nav = window.performance.getEntriesByType("navigation")[0] as
      PerformanceNavigationTiming | undefined;
    if (nav?.type === "reload") {
      setSeed(createSeed());
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());

    if (search.trim()) params.set("q", search.trim());
    else params.delete("q");

    params.set("category", selectedFilter);
    params.set("page", String(page));
    params.set("seed", seed);

    const nextQuery = params.toString();
    const currentQuery = searchParams.toString();
    if (nextQuery !== currentQuery) {
      router.replace(`/biblioteca?${nextQuery}`, { scroll: false });
    }
  }, [router, search, selectedFilter, page, seed, searchParams]);

  useEffect(() => {
    let isMounted = true;
    const cacheKey = [search.trim(), selectedFilter, page, seed].join("|");
    const cached = libraryCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      setRecipes(cached.recipes);
      setTotalPages(cached.totalPages);
      setTotalItems(cached.totalItems);
      if (cached.page !== page) setPage(cached.page);
      setIsLoading(false);
      return () => {
        isMounted = false;
      };
    }

    const timer = setTimeout(
      async () => {
        setIsLoading(true);

        try {
          const response = await fetch(
            `/api/library/search?q=${encodeURIComponent(search)}&category=${encodeURIComponent(selectedFilter)}&page=${page}&pageSize=12&seed=${encodeURIComponent(seed)}&catalog=${CATALOG_REVISION}`,
            { cache: "no-store" },
          );
          if (!response.ok) throw new Error("Falha ao carregar receitas.");

          const data = (await response.json()) as {
            recipes: Recipe[];
            pagination?: { totalPages?: number; total?: number; page?: number };
          };

          if (isMounted) {
            const nextPage = data.pagination?.page || page;
            const nextTotalPages = Math.max(1, data.pagination?.totalPages || 1);
            const nextTotalItems = Math.max(0, data.pagination?.total || 0);
            libraryCache.set(cacheKey, {
              recipes: data.recipes,
              totalPages: nextTotalPages,
              totalItems: nextTotalItems,
              page: nextPage,
              expiresAt: Date.now() + LIBRARY_CACHE_TTL_MS,
            });
            setRecipes(data.recipes);
            setTotalPages(nextTotalPages);
            setTotalItems(nextTotalItems);
            if (nextPage !== page) {
              setPage(nextPage);
            }
          }
        } catch {
          if (isMounted) {
            setRecipes([]);
            setTotalPages(1);
            setTotalItems(0);
          }
        } finally {
          if (isMounted) setIsLoading(false);
        }
      },
      search.trim() ? 250 : 0,
    );

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [search, selectedFilter, page, seed]);

  const visiblePages = useMemo(() => {
    if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);

    const pages = new Set<number>([1, totalPages]);
    for (let i = page - 1; i <= page + 1; i += 1) {
      if (i > 1 && i < totalPages) pages.add(i);
    }

    return [...pages].sort((a, b) => a - b);
  }, [page, totalPages]);

  const buildRecipeHref = useCallback(
    (recipeId: string): string => {
      const params = new URLSearchParams();
      params.set("origin", "library");
      if (search.trim()) params.set("q", search.trim());
      params.set("category", selectedFilter);
      params.set("page", String(page));
      params.set("seed", seed);
      return `/receita/${recipeId}?${params.toString()}`;
    },
    [page, search, seed, selectedFilter],
  );

  return (
    <section className="space-y-5 pb-2">
      <header className="relative overflow-hidden rounded-[2rem] shadow-[0_20px_45px_-25px_rgba(42,30,23,0.55)]">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{
            backgroundImage: "url(/categories/veggie.webp)",
          }}
        />
        <div className="absolute inset-0 bg-[#2A1E17]/65 backdrop-blur-[2px]" />
        <div className="relative z-10 px-5 pb-6 pt-7 text-[#FDF7EC]">
          <p className="text-xs uppercase tracking-[0.2em] text-[#EADBC0]">Curadoria</p>
          <h1 className="mt-2 font-display text-3xl">Biblioteca de receitas</h1>
          <p className="mt-2 max-w-sm text-sm text-[#E6D7BF]">
            Encontre receitas completas, revisadas e organizadas pela curadoria do TemAi.
          </p>
          <div className="mt-4 rounded-full bg-[#F5F1E8] p-1 shadow-[0_10px_25px_-18px_rgba(0,0,0,0.5)]">
            <Input
              placeholder="Buscar por nome ou ingrediente..."
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
                setSeed(createSeed());
              }}
              className="h-10 border-0 bg-transparent text-[#2A1E17] placeholder:text-[#9F988D]"
            />
          </div>
        </div>
      </header>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {libraryFilters.map((filter) => (
          <button
            key={filter.id}
            onClick={() => {
              setSelectedFilter(filter.id);
              setPage(1);
              setSeed(createSeed());
            }}
            className={
              selectedFilter === filter.id
                ? "rounded-full border border-[#C66A3D] bg-[#F8E8E1] px-4 py-2 text-xs font-semibold text-[#7A4733]"
                : "rounded-full border border-[#E5D7BF] bg-[#FFFCF7] px-4 py-2 text-xs font-semibold text-[#857A6E]"
            }
          >
            {filter.label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div aria-label="Carregando receitas" className="space-y-3">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
      ) : recipes.length === 0 ? (
        <EmptyState
          title="Nenhuma receita encontrada"
          description="Tente buscar outro nome ou ingrediente. Você também pode criar uma receita com o que tem em casa."
          action={
            <Link
              href="/gerar-receita-ia"
              className="inline-flex h-10 items-center justify-center rounded-full bg-[#C66A3D] px-5 text-sm font-semibold text-[#FFF9EE]"
            >
              Criar com IA
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {recipes.map((recipe) => (
            <RecipeCard
              key={recipe.id}
              recipe={recipe}
              href={buildRecipeHref(recipe.id)}
              footerLabel={`Fonte: ${recipe.sourceLabel}`}
            />
          ))}
        </div>
      )}

      {totalPages > 1 ? (
        <div className="rounded-2xl border border-[#E5D7BF] bg-[#FFFCF7] px-3 py-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#7D715F]">
              Página {page} de {totalPages}
            </p>
            <p className="text-xs text-[#7D715F]">{totalItems.toLocaleString("pt-BR")} receitas</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={page <= 1}
              className="rounded-full border border-[#E5D7BF] px-3 py-1 text-xs font-semibold text-[#6A5E52] disabled:opacity-45"
            >
              Anterior
            </button>
            {visiblePages.map((pageNumber, index, arr) => (
              <div key={pageNumber} className="flex items-center gap-2">
                {index > 0 && pageNumber - arr[index - 1] > 1 ? (
                  <span className="text-xs text-[#8B7E70]">...</span>
                ) : null}
                <button
                  onClick={() => setPage(pageNumber)}
                  className={
                    pageNumber === page
                      ? "rounded-full border border-[#C66A3D] bg-[#F8E8E1] px-3 py-1 text-xs font-semibold text-[#7A4733]"
                      : "rounded-full border border-[#E5D7BF] bg-white px-3 py-1 text-xs font-semibold text-[#6A5E52]"
                  }
                >
                  {pageNumber}
                </button>
              </div>
            ))}
            <button
              onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
              disabled={page >= totalPages}
              className="rounded-full border border-[#E5D7BF] px-3 py-1 text-xs font-semibold text-[#6A5E52] disabled:opacity-45"
            >
              Próxima
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
