"use client";

import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";

/**
 * Launchpad UI context — the toast queue from the lean-launches app,
 * trimmed to what the launchpad needs (the Lever shell owns wallet/session
 * state; there is no separate launchpad sign-in).
 */

export interface LaunchpadToast {
  id: number;
  title: string;
  body?: string;
  kind: "ok" | "err" | "info";
}

interface LaunchpadUiState {
  toasts: LaunchpadToast[];
  toast: (title: string, opts?: { body?: string; kind?: LaunchpadToast["kind"] }) => void;
  dismissToast: (id: number) => void;
}

const Ctx = createContext<LaunchpadUiState | null>(null);

export const useLaunchpadUi = (): LaunchpadUiState => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useLaunchpadUi outside LaunchpadUiProvider");
  return v;
};

export function LaunchpadUiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<LaunchpadToast[]>([]);
  const idRef = useRef(0);

  const dismissToast = useCallback((id: number) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const toast = useCallback(
    (title: string, opts?: { body?: string; kind?: LaunchpadToast["kind"] }) => {
      const id = ++idRef.current;
      setToasts((t) => [...t, { id, title, body: opts?.body, kind: opts?.kind ?? "info" }]);
      setTimeout(() => dismissToast(id), 6000);
    },
    [dismissToast],
  );

  return (
    <Ctx.Provider value={{ toasts, toast, dismissToast }}>
      {children}
      <div className="lp-toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`lp-toast lp-toast-${t.kind}`}
            onClick={() => dismissToast(t.id)}
            role="status"
          >
            <strong>{t.title}</strong>
            {t.body ? <span>{t.body}</span> : null}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
