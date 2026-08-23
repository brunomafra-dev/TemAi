import { cn } from "@/lib/utils";

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("temai-skeleton rounded-2xl", className)} />;
}

export function PageSkeleton() {
  return (
    <div aria-label="Carregando conteúdo" className="space-y-5 pb-8">
      <div className="space-y-2">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <Skeleton className="h-44 w-full rounded-[1.6rem]" />
      <div className="grid grid-cols-2 gap-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
      <Skeleton className="h-24 w-full" />
    </div>
  );
}
