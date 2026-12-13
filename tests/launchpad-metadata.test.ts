import { describe, expect, it } from "vitest";
import { buildMetadataJson, sniffImageType, validateMetadataInput } from "@/app/lib/launchpad/metadata";

describe("metadata assembly", () => {
  it("builds the JSON shape from validated fields", () => {
    const j = buildMetadataJson({
      name: "Lean Cat", symbol: "lcat", description: "a cat", image: "https://x/img.png",
      website: "https://example.com", twitter: "https://x.com/cat",
    });
    expect(j.name).toBe("Lean Cat");
    expect(j.symbol).toBe("LCAT");
    expect(j.image).toBe("https://x/img.png");
    expect(j.external_url).toBe("https://example.com");
    expect(j.extensions.twitter).toBe("https://x.com/cat");
    expect(j.properties.files[0].uri).toBe("https://x/img.png");
  });

  it("validation catches missing fields and non-URL socials", () => {
    expect(validateMetadataInput({ name: "", symbol: "", image: "" }).length).toBeGreaterThanOrEqual(3);
    expect(validateMetadataInput({ name: "A", symbol: "A", image: "https://x", website: "notaurl" }))
      .toContain("website must be an http(s) URL");
    expect(validateMetadataInput({ name: "A", symbol: "A", image: "https://x" })).toEqual([]);
  });

  it("sniffs image types by magic bytes", () => {
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("png");
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpg");
    expect(sniffImageType(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBe("gif");
    expect(sniffImageType(new Uint8Array([0x00, 0x01, 0x02]))).toBeNull();
  });
});
