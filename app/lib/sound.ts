"use client";
/**
 * Sound FX, shared with Trickshot's replay: `kaching` when money lands,
 * `bandos` for the big moments.
 *
 * Web Audio rather than <audio> tags so overlapping cues each get their own
 * voice. Everything fails quietly: a browser that will not decode a clip or
 * start audio loses the sound and nothing else. The context only starts on a
 * user gesture (browsers refuse otherwise), and the mute choice is kept per
 * browser.
 */

export type Cue = "kaching" | "bandos";

const FILES: Record<Cue, string> = {
  kaching: "/sfx/kaching.mp3",
  /** QuickTime container, audio only — decoded by the platform. */
  bandos: "/sfx/bandos.mov",
};

const KEY = "lever.sound";
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const buffers = new Map<Cue, AudioBuffer>();
let loading: Promise<void> | null = null;
const listeners = new Set<(on: boolean) => void>();
/**
 * The choice as made on this page. Storage can throw (private modes, blocked
 * cookies); without this the toggle would show muted while `soundOn()` kept
 * reading true from nowhere.
 */
let override: boolean | null = null;

export function soundOn(): boolean {
  if (override !== null) return override;
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundOn(on: boolean): void {
  override = on;
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // Storage unavailable: the in-memory choice above still holds for this page.
  }
  listeners.forEach((fn) => fn(on));
  if (on) void prepare();
}

export function onSoundChange(fn: (on: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function context(): AudioContext | null {
  if (ctx) return ctx;
  try {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.6;
    master.connect(ctx.destination);
    return ctx;
  } catch {
    return null;
  }
}

/** Decode both clips once. Call from a user gesture. */
export function prepare(): Promise<void> {
  const audio = context();
  if (!audio) return Promise.resolve();
  if (audio.state === "suspended") void audio.resume();
  loading ??= Promise.all(
    (Object.keys(FILES) as Cue[]).map(async (cue) => {
      try {
        const res = await fetch(FILES[cue]);
        if (!res.ok) return;
        buffers.set(cue, await audio.decodeAudioData(await res.arrayBuffer()));
      } catch {
        // A clip that will not decode simply never plays.
      }
    }),
  ).then(() => undefined);
  return loading;
}

/** Fire a cue if sound is on. Overlapping calls each get their own voice. */
export function play(cue: Cue): void {
  if (!soundOn()) return;
  const audio = ctx;
  const buffer = buffers.get(cue);
  if (!audio || !master || !buffer) {
    // Not decoded yet (first trade before any gesture finished loading):
    // load now and play once ready.
    void prepare().then(() => {
      // Muted while the clips were loading: honour it.
      if (!soundOn()) return;
      const b = buffers.get(cue);
      if (!ctx || !master || !b) return;
      try {
        const s = ctx.createBufferSource();
        s.buffer = b;
        s.connect(master);
        s.start();
      } catch { /* silent */ }
    });
    return;
  }
  if (audio.state === "suspended") void audio.resume();
  try {
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(master);
    source.start();
  } catch {
    // The page carries on silently.
  }
}
