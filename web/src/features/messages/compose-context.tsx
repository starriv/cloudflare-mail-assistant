import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { ComposeDialog, type ComposeSeed } from "./compose-dialog";

interface ComposeContextValue {
  openCompose: (seed?: ComposeSeed) => void;
}

const ComposeContext = createContext<ComposeContextValue | null>(null);

export function ComposeProvider({ children }: { children: ReactNode }) {
  const [seed, setSeed] = useState<ComposeSeed | null>(null);
  const [open, setOpen] = useState(false);

  const openCompose = useCallback((nextSeed: ComposeSeed = {}) => {
    setSeed(nextSeed);
    setOpen(true);
  }, []);

  const value = useMemo(() => ({ openCompose }), [openCompose]);

  return (
    <ComposeContext.Provider value={value}>
      {children}
      <ComposeDialog open={open} seed={seed} onOpenChange={setOpen} />
    </ComposeContext.Provider>
  );
}

export function useCompose(): ComposeContextValue {
  const ctx = useContext(ComposeContext);
  if (!ctx) {
    throw new Error("useCompose must be used within ComposeProvider");
  }
  return ctx;
}
