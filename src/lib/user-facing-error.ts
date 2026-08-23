const TECHNICAL_MESSAGE =
  /(?:supabase|openai|api[_ -]?key|billing|bucket|tus|token|payload|content-type|json|status\s*\d|rate limit|servidor|ambiente)/i;

const FRIENDLY_REPLACEMENTS: Array<[RegExp, string]> = [
  [/sessão obrigatória/i, "Entre na sua conta para continuar."],
  [/falha ao carregar/i, "Não foi possível carregar agora. Tente novamente."],
  [/falha ao adicionar/i, "Não foi possível adicionar agora. Tente novamente."],
  [/falha ao editar/i, "Não foi possível salvar a alteração. Tente novamente."],
  [/falha ao salvar/i, "Não foi possível salvar agora. Tente novamente."],
  [/falha ao importar/i, "Não foi possível importar esse conteúdo. Confira o link e tente novamente."],
];

export function getUserFacingMessage(error: unknown, fallback: string): string {
  const original = error instanceof Error ? error.message.trim() : "";
  if (!original || TECHNICAL_MESSAGE.test(original)) return fallback;

  for (const [pattern, replacement] of FRIENDLY_REPLACEMENTS) {
    if (pattern.test(original)) return replacement;
  }

  return original.length <= 180 ? original : fallback;
}
