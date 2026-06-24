import { useCallback, useEffect, useRef, useState } from "react";

export type WakeLockState = "unsupported" | "idle" | "active" | "denied";

export function useWakeLock(enabled: boolean) {
  const sentinel = useRef<WakeLockSentinel | null>(null);
  const [state, setState] = useState<WakeLockState>(
    "wakeLock" in navigator ? "idle" : "unsupported"
  );

  const request = useCallback(async () => {
    if (!("wakeLock" in navigator) || document.visibilityState !== "visible") {
      setState("wakeLock" in navigator ? "idle" : "unsupported");
      return false;
    }

    try {
      const lock = await navigator.wakeLock.request("screen");
      sentinel.current = lock;
      setState("active");
      lock.addEventListener("release", () => {
        sentinel.current = null;
        setState("idle");
      });
      return true;
    } catch {
      setState("denied");
      return false;
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      void sentinel.current?.release();
      return;
    }

    void request();
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && !sentinel.current) {
        void request();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      void sentinel.current?.release();
    };
  }, [enabled, request]);

  return { state, request };
}
