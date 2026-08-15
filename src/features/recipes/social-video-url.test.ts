import { describe, expect, it } from "vitest";
import { extractFirstHttpUrl, validateSocialVideoUrl } from "@/features/recipes/social-video-url";

describe("validateSocialVideoUrl", () => {
  it.each([
    ["https://www.youtube.com/shorts/abc123?si=tracking", "youtube", "https://www.youtube.com/shorts/abc123"],
    ["https://youtu.be/abc123", "youtube", "https://youtu.be/abc123"],
    [
      "https://www.instagram.com/reel/ABC123/?igsh=tracking",
      "instagram",
      "https://www.instagram.com/reel/ABC123/",
    ],
    [
      "https://www.tiktok.com/@chef/video/1234567890",
      "tiktok",
      "https://www.tiktok.com/@chef/video/1234567890",
    ],
    ["https://www.facebook.com/reel/1234567890", "facebook", "https://www.facebook.com/reel/1234567890"],
    ["https://x.com/chef/status/1234567890", "x", "https://x.com/chef/status/1234567890"],
  ])("accepts %s", (input, platform, expectedUrl) => {
    expect(validateSocialVideoUrl(input)).toEqual({ platform, url: expectedUrl });
  });

  it("extracts a link from text shared by another app", () => {
    expect(extractFirstHttpUrl("Veja esta receita: https://instagram.com/reel/ABC123/.")).toBe(
      "https://instagram.com/reel/ABC123/",
    );
  });

  it.each([
    "http://youtube.com/shorts/abc123",
    "https://example.com/video/123",
    "https://youtube.com/@chef",
    "https://user:pass@instagram.com/reel/ABC123",
  ])("rejects unsupported or unsafe input: %s", (input) => {
    expect(() => validateSocialVideoUrl(input)).toThrow();
  });
});
