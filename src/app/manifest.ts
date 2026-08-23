import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  const result: MetadataRoute.Manifest & {
    share_target: {
      action: string;
      method: "GET";
      params: { title: string; text: string; url: string };
    };
  } = {
    name: "TemAi",
    short_name: "TemAi",
    description: "Receitas com IA a partir dos ingredientes que você tem.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F5F1E8",
    theme_color: "#C66A3D",
    categories: ["food", "lifestyle", "productivity"],
    share_target: {
      action: "/importar-video",
      method: "GET",
      params: {
        title: "title",
        text: "text",
        url: "url",
      },
    },
    shortcuts: [
      {
        name: "Importar receita",
        short_name: "Importar receita",
        description: "Transforme um link de vídeo em um rascunho privado de receita.",
        url: "/importar-video",
        icons: [{ src: "/icon.png", sizes: "512x512", type: "image/png" }],
      },
      {
        name: "Despensa Inteligente",
        short_name: "Despensa",
        description: "Organize ingredientes e cozinhe com o que está disponível.",
        url: "/despensa",
        icons: [{ src: "/icon.png", sizes: "512x512", type: "image/png" }],
      },
    ],
    icons: [
      {
        src: "/icon.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/apple-icon.png",
        sizes: "180x180",
        type: "image/png",
        purpose: "any",
      },
    ],
  };
  return result;
}
