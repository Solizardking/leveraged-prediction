"use client";
import { Keypair } from "@solana/web3.js";
import type { MintSuffix } from "@/app/lib/launchpad/program/constants";
import { assertMintSuffix } from "../grind";

export interface GrindHandle {
  promise: Promise<Keypair>;
  cancel: () => void;
}

/**
 * Fan the grind out across hardwareConcurrency workers; first hit wins,
 * the rest are terminated. Progress = summed tries across workers.
 */
export function grindMint(suffix: MintSuffix, onProgress?: (tries: number) => void): GrindHandle {
  const workers: Worker[] = [];
  const triesByWorker = new Map<number, number>();
  let done = false;
  const count = Math.max(1, Math.min(8, navigator.hardwareConcurrency || 4));
  const promise = new Promise<Keypair>((resolve, reject) => {
    for (let i = 0; i < count; i++) {
      const w = new Worker(new URL("../workers/grind.worker.ts", import.meta.url), { type: "module" });
      workers.push(w);
      w.onmessage = (e: MessageEvent) => {
        if (done) return;
        const msg = e.data as { type: string; tries: number; secretKey?: number[]; address?: string };
        if (msg.type === "progress") {
          triesByWorker.set(i, msg.tries);
          onProgress?.(Array.from(triesByWorker.values()).reduce((a, b) => a + b, 0));
        } else if (msg.type === "found" && msg.secretKey) {
          done = true;
          workers.forEach((x) => x.terminate());
          try {
            const kp = Keypair.fromSecretKey(Uint8Array.from(msg.secretKey));
            assertMintSuffix(kp.publicKey); // UI-side gate re-checked on the main thread
            resolve(kp);
          } catch (err) { reject(err); }
        }
      };
      w.onerror = () => { /* a dead worker just slows the grind */ };
      w.postMessage({ suffix, workerIndex: i });
    }
  });
  return {
    promise,
    cancel: () => { done = true; workers.forEach((w) => w.terminate()); },
  };
}
