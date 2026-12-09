/**
 * Toast notifications (useToast).
 */
import { createContext, useCallback, useContext, useState, ReactNode } from 'react';

type Kind = 'success' | 'error';
interface Toast { id: number; kind: Kind; text: string }
const Ctx = createContext<(kind: Kind, text: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Kind, text: string) => {
    const id = Date.now() + Math.random();
    setItems((t) => [...t, { id, kind, text }]);
    setTimeout(() => setItems((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed left-4 right-4 top-4 z-[200] flex flex-col gap-2 sm:left-auto sm:w-80 [&>*]:pointer-events-auto">
        {items.map((t) => (
          <div key={t.id} role="status"
            className={`animate-slide-in rounded-xl border px-4 py-3 text-sm font-medium shadow-lg bg-surface ${t.kind === 'error' ? 'border-red-300 text-red-800' : 'border-brand/40 text-ink'}`}>
            {t.text}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
export const useToast = () => useContext(Ctx);
