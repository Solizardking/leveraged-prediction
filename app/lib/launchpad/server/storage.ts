import { promises as fs } from "fs";
import path from "path";

/**
 * Storage abstraction for hosted assets (token images + metadata JSON).
 * v1 is a local-disk implementation behind this interface; swapping in
 * IPFS/Arweave/S3 later is a new implementation, not a call-site change.
 */
export interface AssetStorage {
  put(id: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(id: string): Promise<{ bytes: Uint8Array; contentType: string } | null>;
}

const dataDir = () => process.env.LAUNCHPAD_DATA_DIR ?? ".launchpad-data";
const assetDir = () => path.join(process.cwd(), dataDir(), "assets");

const CONTENT_TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp", json: "application/json",
};

class LocalStorage implements AssetStorage {
  async put(id: string, bytes: Uint8Array): Promise<void> {
    await fs.mkdir(assetDir(), { recursive: true });
    await fs.writeFile(path.join(assetDir(), id), bytes);
  }
  async get(id: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    try {
      const bytes = await fs.readFile(path.join(assetDir(), id));
      const ext = id.split(".").pop() ?? "";
      return { bytes, contentType: CONTENT_TYPES[ext] ?? "application/octet-stream" };
    } catch {
      return null;
    }
  }
}

export const storage: AssetStorage = new LocalStorage();
export const assetPath = (id: string) => path.join(assetDir(), id);
