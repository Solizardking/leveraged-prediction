"use client";

import { useEffect, useState } from "react";
import { onSoundChange, prepare, setSoundOn, soundOn } from "@/app/lib/sound";

/** Mute switch for the sound FX. Also warms the audio on the first click anywhere. */
export function SoundToggle() {
  const [on, setOn] = useState(true);

  useEffect(() => {
    const sync = window.setTimeout(() => setOn(soundOn()), 0);
    const off = onSoundChange(setOn);
    const warm = () => {
      if (soundOn()) void prepare();
    };
    window.addEventListener("pointerdown", warm, { once: true });
    return () => {
      window.clearTimeout(sync);
      off();
      window.removeEventListener("pointerdown", warm);
    };
  }, []);

  return (
    <button
      type="button"
      className={`quiet-button sound-toggle ${on ? "is-on" : ""}`}
      aria-pressed={on}
      aria-label={on ? "Sound on, click to mute" : "Sound off, click to unmute"}
      title={on ? "Sound on" : "Sound off"}
      onClick={() => setSoundOn(!on)}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M11 5 6 9H3v6h3l5 4V5Z" />
        {on ? (
          <>
            <path d="M15.5 8.5a5 5 0 0 1 0 7" />
            <path d="M18.5 5.5a9 9 0 0 1 0 13" />
          </>
        ) : (
          <>
            <path d="m16 9 5 6" />
            <path d="m21 9-5 6" />
          </>
        )}
      </svg>
    </button>
  );
}
