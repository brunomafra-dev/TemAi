# Catálogo seguro e importação por vídeo

## Ordem de ativação

1. Aplicar `20260814120000_recipe_catalog_imports_and_storage.sql` no Supabase.
2. Manter `LEGACY_CATALOG_ENABLED=true` somente durante a transição, nunca por mais de 30 dias.
3. Ativar `AI_IMAGE_GENERATION_ENABLED=true` após validar billing, bucket `recipe-images` e moderação.
4. Ativar `SOCIAL_IMPORT_ENABLED=true` e `NEXT_PUBLIC_SOCIAL_IMPORT_ENABLED=true` juntos.
5. Ativar `PANTRY_ENABLED=true` e `NEXT_PUBLIC_PANTRY_ENABLED=true` juntos.

Para links compartilhados, aplique também `20260815100000_social_recipe_import_links.sql` e
`20260815103000_preserve_shared_recipe_context.sql`, depois configure
`SUPADATA_API_KEY` somente no servidor. `SUPADATA_TIMEOUT_MS` controla por quanto tempo a função aguarda uma
transcrição assíncrona (padrão: 120 segundos). Nunca exponha a chave com prefixo `NEXT_PUBLIC_`.

As flags de servidor bloqueiam as APIs; as flags públicas controlam apenas a apresentação dos atalhos.

## Importação social por link

- A tela aceita YouTube, Instagram, TikTok, Facebook e X; o conteúdo precisa estar público e acessível sem login.
- Android/PWA recebe texto e URL pelo `share_target`; o wrapper Android também registra `ACTION_SEND`.
- No iPhone sem app nativo, use um Atalho da Folha de Compartilhamento que abra
  `https://temaiapp.vercel.app/importar-video?source=ios-shortcut&url=<URL_CODIFICADA>`.
- O upload TUS continua disponível em “Outras opções”.
- O TemAi tenta aproveitar primeiro uma descrição culinária completa recebida no compartilhamento, sem chamar
  a Supadata. Quando isso não basta, consulta a descrição pública do post; somente sem receita utilizável a
  Supadata procura uma transcrição nativa e gera uma nova transcrição apenas se a plataforma não fornecer uma.
  A OpenAI estrutura a receita no final do fluxo.
- A cota de três importações gratuitas é consumida apenas quando o processamento começa.
- Links privados, com login, restrição de idade/região ou sem fala culinária suficiente devem falhar sem criar
  uma receita.

## Ondas do catálogo próprio

O gerador cria um arquivo de rascunho por padrão. Ele prepara textos originais com a distribuição editorial
aprovada e impede títulos repetidos, mas não altera o banco. Um editor precisa revisar todas as entradas e
trocar `reviewStatus` de `pending` para `approved`; `--apply` exige esse arquivo revisado e recusa ondas
incompletas.

```bash
npm run catalog:generate -- --wave=25
# revisar catalog-drafts/wave-25.json
npm run catalog:generate -- --wave=25 --input=catalog-drafts/wave-25.json --apply
npm run catalog:generate -- --wave=100
# revisar e aplicar catalog-drafts/wave-100.json
npm run catalog:generate -- --wave=250
# revisar e aplicar catalog-drafts/wave-250.json
```

Cada receita publicada substitui uma receita `legacy_transition` da mesma categoria. A relação fica em
`recipe_replacements`; o registro externo é arquivado, não apagado. Imagens abaixo de 0,8 de confiança são
geradas uma segunda vez e depois caem para `/icon.png`.

Após cada onda:

```bash
npm run audit:recipes
npm run audit:recipe-media
```

O catálogo não deve ser liberado se houver conteúdo incompleto, direitos pendentes, hotlink externo ou
duplicidade sem `parent_recipe_id`.

## Fontes externas

`recipe_sources` é a única allowlist. Uma fonte precisa estar ativa, ter `verified_at`, licença reconhecida e
permissão de texto. A imagem só é copiada quando `image_permission=true`. TudoGostoso e Receiteria são
inseridos como bloqueados; importação em lote responde `410`.

## Retenção e limpeza

Executar diariamente a RPC `expire_legacy_recipes_and_imports` com service role. Ela despublica legados cujo
prazo venceu e expira metadados de importações. Objetos privados pertencentes a falhas expiradas também devem
ser removidos por uma tarefa de Storage que compare os caminhos com jobs ativos.

## Rollback

- Desligar a feature específica pelas flags.
- Retornar à onda segura anterior usando `recipe_replacements` e os IDs das receitas próprias.
- Nunca republicar receita externa bloqueada como rollback.
