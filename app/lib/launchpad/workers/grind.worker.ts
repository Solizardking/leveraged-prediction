/**
 * Mint suffix grinder — runs in Web Workers so the mint secret is born in
 * the user's tab and never leaves it (native launch path). Uses noble
 * ed25519 directly for speed; reports progress back to the UI.
 */
import { etc, getPublicKey } from "@noble/ed25519";
import { sha512 } from "@noble/hashes/sha512";
import bs58 from "bs58";

etc.sha512Sync = (...m) => sha512(etc.concatBytes(...m));

interface GrindRequest { suffix: string; workerIndex: number }
interface GrindProgress { type: "progress"; tries: number }
interface GrindFound { type: "found"; secretKey: number[]; address: string; tries: number }

let stopped = false;
let localTries = 0;
let lastReport = 0;

function loop(suffix: string) {
  const batch = 2000;
  for (let i = 0; i < batch && !stopped; i++) {
    const seed = new Uint8Array(32);
    crypto.getRandomValues(seed);
    const pub = getPublicKey(seed);
    localTries++;
    const address = bs58.encode(pub);
    if (address.endsWith(suffix)) {
      const secretKey = new Uint8Array(64);
      secretKey.set(seed, 0);
      secretKey.set(pub, 32);
      const msg: GrindFound = { type: "found", secretKey: Array.from(secretKey), address, tries: localTries };
      (self as unknown as Worker).postMessage(msg);
      return;
    }
  }
  const now = Date.now();
  if (now - lastReport > 250) {
    lastReport = now;
    const msg: GrindProgress = { type: "progress", tries: localTries };
    (self as unknown as Worker).postMessage(msg);
  }
  if (!stopped) setTimeout(() => loop(suffix), 0);
}

self.onmessage = (e: MessageEvent) => {
  const data = e.data as (GrindRequest & { type?: string }) | undefined;
  if (data?.type === "stop") { stopped = true; return; }
  if (data?.suffix) loop(data.suffix);
};

export {};
