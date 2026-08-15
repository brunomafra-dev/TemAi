export type SocialVideoPlatform = "youtube" | "instagram" | "tiktok" | "facebook" | "x";

export type ValidatedSocialVideoUrl = {
  url: string;
  platform: SocialVideoPlatform;
};

const TRACKING_PARAMETERS = new Set([
  "fbclid",
  "feature",
  "igsh",
  "igshid",
  "si",
  "utm_campaign",
  "utm_content",
  "utm_medium",
  "utm_source",
  "utm_term",
]);

function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "");
}

function platformForUrl(url: URL): SocialVideoPlatform | null {
  const hostname = normalizeHostname(url.hostname);
  const pathname = url.pathname.toLowerCase();

  if (hostname === "youtu.be") return pathname.length > 1 ? "youtube" : null;
  if (hostname === "youtube.com" || hostname === "m.youtube.com") {
    const isWatch = pathname === "/watch" && Boolean(url.searchParams.get("v"));
    const isVideoPath = /^\/(shorts|live|embed)\/[^/]+/.test(pathname);
    return isWatch || isVideoPath ? "youtube" : null;
  }
  if (hostname === "instagram.com" || hostname === "m.instagram.com" || hostname === "instagr.am") {
    return /^\/(reel|reels|p|tv)\/[^/]+/.test(pathname) ? "instagram" : null;
  }
  if (hostname === "tiktok.com" || hostname === "m.tiktok.com") {
    return /^\/@[^/]+\/video\/\d+/.test(pathname) ? "tiktok" : null;
  }
  if (hostname === "vm.tiktok.com" || hostname === "vt.tiktok.com") {
    return pathname.length > 1 ? "tiktok" : null;
  }
  if (hostname === "fb.watch") return pathname.length > 1 ? "facebook" : null;
  if (hostname === "facebook.com" || hostname === "m.facebook.com") {
    return /^\/(reel|watch|share\/r|video|[^/]+\/videos)\/?/.test(pathname) ? "facebook" : null;
  }
  if (hostname === "x.com" || hostname === "twitter.com" || hostname === "mobile.twitter.com") {
    return /^\/[^/]+\/status\/\d+/.test(pathname) ? "x" : null;
  }

  return null;
}

function stripTrailingPunctuation(value: string): string {
  return value.replace(/[),.;!?\]}]+$/g, "");
}

export function extractFirstHttpUrl(value: string): string | null {
  const match = value.match(/https?:\/\/[^\s<>"']+/i);
  return match ? stripTrailingPunctuation(match[0]) : null;
}

export function validateSocialVideoUrl(value: string): ValidatedSocialVideoUrl {
  const extracted = extractFirstHttpUrl(value.trim()) || value.trim();
  let parsed: URL;

  try {
    parsed = new URL(extracted);
  } catch {
    throw new Error("Cole um link válido de Reel, Short ou vídeo social.");
  }

  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) {
    throw new Error("O link precisa usar HTTPS e não pode conter credenciais ou porta personalizada.");
  }

  const platform = platformForUrl(parsed);
  if (!platform) {
    throw new Error("Link não suportado. Use YouTube, Instagram, TikTok, Facebook ou X.");
  }

  parsed.hash = "";
  for (const key of Array.from(parsed.searchParams.keys())) {
    if (TRACKING_PARAMETERS.has(key.toLowerCase())) parsed.searchParams.delete(key);
  }

  return { url: parsed.toString(), platform };
}

export function platformLabel(platform: SocialVideoPlatform): string {
  switch (platform) {
    case "youtube":
      return "YouTube";
    case "instagram":
      return "Instagram";
    case "tiktok":
      return "TikTok";
    case "facebook":
      return "Facebook";
    case "x":
      return "X";
  }
}
