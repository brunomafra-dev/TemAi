export interface BadgeDefinition {
  slug: string;
  label: string;
  description: string;
  colorClass: string;
}

export const BADGE_CATALOG: BadgeDefinition[] = [
  {
    slug: "estagiario",
    label: "🌱 Estagiário",
    description: "Começando sua jornada no TemAi.",
    colorClass: "bg-[#EAE3D6] text-[#6F5F49]",
  },
  {
    slug: "premium_temai",
    label: "✨ Premium TemAi",
    description: "Assinatura Premium ativa.",
    colorClass: "bg-[#F8E8E1] text-[#7A4733]",
  },
  {
    slug: "chef_ia",
    label: "🪄 Chef IA",
    description: "10 receitas geradas com IA.",
    colorClass: "bg-[#E7F0FF] text-[#24508A]",
  },
  {
    slug: "colecionador_receitas",
    label: "🔖 Colecionador",
    description: "10 receitas salvas.",
    colorClass: "bg-[#FFF0C9] text-[#735A14]",
  },
  {
    slug: "autor_organizado",
    label: "🎙️ Autor Organizado",
    description: "3 receitas autorais organizadas com IA.",
    colorClass: "bg-[#E9F8F0] text-[#246346]",
  },
  {
    slug: "cozinheiro_junior",
    label: "🍳 Cozinheiro Júnior",
    description: "4 a 10 receitas postadas.",
    colorClass: "bg-[#E6F4FF] text-[#2B5D80]",
  },
  {
    slug: "cozinheiro_pleno",
    label: "🥘 Cozinheiro Pleno",
    description: "11 a 30 receitas postadas.",
    colorClass: "bg-[#EAF8E6] text-[#2F6A36]",
  },
  {
    slug: "cozinheiro_senior",
    label: "🔥 Cozinheiro Sênior",
    description: "31 a 50 receitas postadas.",
    colorClass: "bg-[#FFEBD8] text-[#8A4E1B]",
  },
  {
    slug: "chef",
    label: "👨‍🍳 Chef",
    description: "51 a 100 receitas postadas.",
    colorClass: "bg-[#F6E9C8] text-[#8A6B33]",
  },
  {
    slug: "chef_executivo",
    label: "👑 Chef Executivo",
    description: "101+ receitas postadas.",
    colorClass: "bg-[#FDE7AF] text-[#6A4A00]",
  },
  {
    slug: "plant_based_chef",
    label: "🥗 Plant Based Chef",
    description: "30+ receitas veggie postadas.",
    colorClass: "bg-[#DFF7E0] text-[#1F6A29]",
  },
  {
    slug: "confeiteiro",
    label: "🍰 Confeiteiro",
    description: "10 a 30 receitas sobremesa postadas.",
    colorClass: "bg-[#FFE8F1] text-[#8A3D61]",
  },
  {
    slug: "chef_confeiteiro",
    label: "🧁 Chef Confeiteiro",
    description: "31+ receitas sobremesa postadas.",
    colorClass: "bg-[#FADDE9] text-[#8B3A63]",
  },
  {
    slug: "mestre_dos_lanches",
    label: "🍔 Mestre dos Lanches",
    description: "20+ receitas de lanches postadas.",
    colorClass: "bg-[#FCE2CC] text-[#8A4E1B]",
  },
  {
    slug: "mixologista",
    label: "🥤 Mixologista",
    description: "20+ receitas de bebidas postadas.",
    colorClass: "bg-[#DFF2FF] text-[#1D5E8A]",
  },
];
