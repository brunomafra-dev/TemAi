"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export default function TabsError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <EmptyState
      title="Algo não saiu como esperado"
      description="Seus dados continuam seguros. Tente carregar esta tela novamente."
      action={<Button onClick={reset}>Tentar novamente</Button>}
    />
  );
}
