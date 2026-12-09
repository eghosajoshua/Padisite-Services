/**
 * Shopping cart state persisted in localStorage.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  ReactNode,
} from "react";

interface CartItemBase {
  key: string;
  name: string;
  thumbnail: string | null;
}
interface WebsiteCartItem extends CartItemBase {
  kind: "website";
  templateId: number;
  slug: string;
  categorySlug?: string | null;
  hostingPlanId: number | null;
  domainPlanId: number | null;
  ownDomain: boolean;
}
interface DomainCartItem extends CartItemBase {
  kind: "domain";
  domainPlanId: number;
}
interface HostingCartItem extends CartItemBase {
  kind: "hosting";
  hostingPlanId: number;
}
export type CartItem = WebsiteCartItem | DomainCartItem | HostingCartItem;
type NewCartItem =
  | Omit<WebsiteCartItem, "key">
  | Omit<DomainCartItem, "key">
  | Omit<HostingCartItem, "key">;
interface CartState {
  items: CartItem[];
  coupon: string;
  add(i: NewCartItem, key?: string): void;
  update(key: string, patch: Partial<CartItem>): void;
  remove(key: string): void;
  clear(): void;
  setCoupon(c: string): void;
}
const Ctx = createContext<CartState | null>(null);
const KEY = "padisite.cart.v1";

function load(): { items: CartItem[]; coupon: string } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "");
    if (Array.isArray(v.items))
      return {
        items: v.items.map((item: any) => {
          const { domainName, ownDomain, ...saved } = item;
          if (item.kind === "domain")
            return {
              ...saved,
              kind: "domain",
              domainPlanId: Number(item.domainPlanId),
            };
          if (item.kind === "hosting")
            return {
              ...saved,
              kind: "hosting",
              hostingPlanId: Number(item.hostingPlanId),
            };
          return {
            ...saved,
            kind: "website",
            hostingPlanId: item.hostingPlanId ?? null,
            domainPlanId: item.domainPlanId ?? null,
            ownDomain: ownDomain ?? false,
          };
        }) as CartItem[],
        coupon: v.coupon ?? "",
      };
  } catch {
    /* empty or blocked storage */
  }
  return { items: [], coupon: "" };
}

/** The cart stores ONLY ids and choices. Prices are never stored; the server prices everything. */
export function CartProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(load);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* storage unavailable */
    }
  }, [state]);

  const add = useCallback(
    (i: NewCartItem, key?: string) =>
      setState((s) => {
        const k =
          key ?? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const exists = s.items.some((x) => x.key === k);
        return {
          ...s,
          items: exists
            ? s.items.map((x) => (x.key === k ? { ...i, key: k } : x))
            : [...s.items, { ...i, key: k }],
        };
      }),
    [],
  );
  const update = useCallback(
    (key: string, patch: Partial<CartItem>) =>
      setState((s) => ({
        ...s,
        items: s.items.map((x) =>
          x.key === key ? ({ ...x, ...patch } as CartItem) : x,
        ),
      })),
    [],
  );
  const remove = useCallback(
    (key: string) =>
      setState((s) => ({ ...s, items: s.items.filter((x) => x.key !== key) })),
    [],
  );
  const clear = useCallback(() => setState({ items: [], coupon: "" }), []);
  const setCoupon = useCallback(
    (coupon: string) => setState((s) => ({ ...s, coupon })),
    [],
  );

  const value = useMemo(
    () => ({ ...state, add, update, remove, clear, setCoupon }),
    [state, add, update, remove, clear, setCoupon],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useCart = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCart outside CartProvider");
  return c;
};
