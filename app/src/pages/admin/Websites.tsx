/**
 * Admin websites list.
 */
import { useState } from "react";
import { IconEdit, IconTrash } from "../../components/icons";
import { Link, useNavigate } from "react-router-dom";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Input,
  Modal,
  PageTitle,
  Segmented,
  Select,
  Skeleton,
  TableWrap,
  Td,
  Th,
  StatusStats,
  statItems,
} from "../../components/ui";
import { Thumb } from "../../components/WebsiteCard";
import { useFetch } from "../../hooks/useFetch";
import { useToast } from "../../context/ToastContext";
import { useSettings } from "../../context/SettingsContext";
import { api, ApiError } from "../../api/client";
import { money, toMinor } from "../../lib/format";

export default function AdminWebsites() {
  const nav = useNavigate();
  const toast = useToast();
  const cur = useSettings().base_currency ?? "USD";
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const { data, loading, error, reload } = useFetch<{ templates: any[] }>(
    `/admin/templates?${new URLSearchParams({ ...(q && { q }), ...(status === "featured" ? { featured: "1" } : status && { status }) })}`,
  );
  const categories = useFetch<{ items: any[] }>("/admin/categories");
  const templates = (data?.templates ?? []).filter((template) => {
    if (!categoryId) return true;
    if (categoryId === "uncategorized") return template.category_id == null;
    return String(template.category_id) === categoryId;
  });
  // Keep the last known counts so the chips don't flash to skeletons while a filter reloads.
  const counts = (data as any)?.counts as Record<string, number> | undefined;
  const [del, setDel] = useState<any>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustScope, setAdjustScope] = useState<"all" | "selected">("all");
  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustMode, setAdjustMode] = useState<"amount" | "percent">("percent");
  const [adjustDir, setAdjustDir] = useState<"add" | "remove">("add");
  const [adjusting, setAdjusting] = useState(false);

  const adjustValue = Number(adjustAmount);
  const adjustValid = Number.isFinite(adjustValue) && adjustValue > 0;
  const sign = adjustDir === "add" ? 1 : -1;
  /** New price in minor units for the preview — mirrors the server (never below zero). */
  const previewPrice = (minor: number) =>
    Math.max(
      0,
      adjustMode === "percent"
        ? Math.round(minor * (1 + (sign * adjustValue) / 100))
        : minor + sign * toMinor(adjustValue),
    );
  const affected: any[] = (data?.templates ?? []).filter(
    (t) => adjustScope === "all" || selected.has(t.id),
  );

  async function adjustPrices() {
    if (!adjustValid) {
      toast(
        "error",
        `Enter a ${adjustMode === "percent" ? "percentage" : "amount"} greater than zero.`,
      );
      return;
    }
    if (
      adjustMode === "percent" &&
      adjustDir === "remove" &&
      adjustValue > 99
    ) {
      toast("error", "You can't remove more than 99%.");
      return;
    }
    if (adjustScope === "selected" && selected.size === 0) {
      toast("error", "Select at least one website.");
      return;
    }
    setAdjusting(true);
    try {
      const r = await api<{ changed: number }>(
        "/admin/templates/adjust-prices",
        {
          method: "POST",
          body: {
            ...(adjustMode === "percent"
              ? { percent: sign * adjustValue }
              : { amount: sign * toMinor(adjustValue) }),
            scope: adjustScope,
            ids: [...selected],
          },
        },
      );
      toast(
        "success",
        `Updated ${r.changed} website${r.changed === 1 ? "" : "s"}.`,
      );
      setAdjustOpen(false);
      setAdjustAmount("");
      setSelected(new Set());
      reload();
    } catch (e) {
      toast("error", (e as ApiError).message);
    } finally {
      setAdjusting(false);
    }
  }

  async function remove() {
    try {
      const r = await api<{ archived: boolean }>(`/admin/templates/${del.id}`, {
        method: "DELETE",
      });
      toast(
        "success",
        r.archived ? "Website archived (it has orders)" : "Website deleted",
      );
      reload();
    } catch (e) {
      toast("error", (e as ApiError).message);
    }
    setDel(null);
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <PageTitle>Websites</PageTitle>
          {data ? (
            <span className="text-sm opacity-70">
              {templates.length}{" "}
              {templates.length === 1 ? "website" : "websites"}
            </span>
          ) : null}
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setAdjustOpen(true)}>
            Adjust prices
          </Button>
          <Button onClick={() => nav("/admin/websites/new")}>
            New website
          </Button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Website name"
        />
        <Select
          label="Category"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
        >
          <option value="">All categories</option>
          <option value="uncategorized">Uncategorized</option>
          {(categories.data?.items ?? []).map((category) => (
            <option key={category.id} value={String(category.id)}>
              {category.name}
            </option>
          ))}
        </Select>
      </div>
      <StatusStats
        loading={loading && !data && !counts}
        items={statItems(counts, [
          "published",
          "draft",
          "archived",
          "featured",
        ])}
        value={status}
        onChange={setStatus}
        total={
          (counts?.published ?? 0) +
          (counts?.draft ?? 0) +
          (counts?.archived ?? 0)
        }
      />
      {loading && !data ? (
        <Skeleton className="h-56" />
      ) : error ? (
        <Alert>{error.message}</Alert>
      ) : !templates.length ? (
        <EmptyState
          title="No websites found"
          body="Create a website-development service and publish it."
          action={
            <Button onClick={() => nav("/admin/websites/new")}>
              New website
            </Button>
          }
        />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <Th className="w-10">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-brand shrink-0"
                  aria-label="Select all visible websites"
                  checked={
                    templates.length > 0 &&
                    templates.every((t) => selected.has(t.id))
                  }
                  onChange={(e) => {
                    setSelected((current) => {
                      const next = new Set(current);
                      templates.forEach((t) =>
                        e.target.checked ? next.add(t.id) : next.delete(t.id),
                      );
                      return next;
                    });
                  }}
                />
              </Th>
              <Th>Website</Th>
              <Th>Category</Th>
              <Th>Development fee</Th>
              <Th>Sales</Th>
              <Th>Status</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {templates.map((t) => (
              <tr
                key={t.id}
                className="cursor-pointer hover:bg-paper"
                onClick={(event) => {
                  if (
                    (event.target as HTMLElement).closest(
                      "a, button, input, select, textarea",
                    )
                  )
                    return;
                  nav(`/admin/websites/${t.id}`);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") nav(`/admin/websites/${t.id}`);
                }}
                tabIndex={0}
              >
                <Td>
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-brand shrink-0"
                    aria-label={`Select ${t.name}`}
                    checked={selected.has(t.id)}
                    onChange={(e) => {
                      setSelected((current) => {
                        const next = new Set(current);
                        e.target.checked ? next.add(t.id) : next.delete(t.id);
                        return next;
                      });
                    }}
                  />
                </Td>
                <Td>
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-14 shrink-0 overflow-hidden rounded border border-line">
                      <Thumb src={t.thumbnail} name={t.name} />
                    </div>
                    <div>
                      <Link
                        to={`/admin/websites/${t.id}`}
                        className="font-semibold text-brand"
                      >
                        {t.name}
                      </Link>
                      <div className="flex gap-1.5">
                        {t.is_featured ? (
                          <Badge tone="brand">Featured</Badge>
                        ) : null}
                        {t.is_popular ? (
                          <Badge tone="amber">Popular</Badge>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </Td>
                <Td>{t.category_name ?? "—"}</Td>
                <Td>{t.min_price != null ? money(t.min_price, cur) : "—"}</Td>
                <Td>{t.sales_count}</Td>
                <Td>
                  <Badge>{t.status}</Badge>
                </Td>
                <Td className="whitespace-nowrap text-right">
                  <Link to={`/admin/websites/${t.id}`}>
                    <Button variant="ghost" className="!min-h-9 px-3">
                      <IconEdit size={16} /> Edit
                    </Button>
                  </Link>
                  <Button
                    variant="dangerSoft"
                    className="!min-h-9 px-3"
                    onClick={() => setDel(t)}
                  >
                    <IconTrash size={16} /> Delete
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      {adjustOpen && (
        <Modal
          title="Adjust website prices"
          onClose={() => setAdjustOpen(false)}
        >
          <div className="space-y-5">
            <Select
              label="Apply to"
              value={adjustScope}
              onChange={(e) =>
                setAdjustScope(e.target.value as "all" | "selected")
              }
            >
              <option value="all">All websites (every status)</option>
              <option value="selected">
                Selected websites ({selected.size})
              </option>
            </Select>

            <div className="grid gap-3 sm:grid-cols-2">
              <Segmented
                label="Change by"
                value={adjustMode}
                onChange={setAdjustMode}
                options={[
                  { value: "percent", label: "Percentage %" },
                  { value: "amount", label: `Fixed amount (${cur})` },
                ]}
              />
              <Segmented
                label="Direction"
                value={adjustDir}
                onChange={setAdjustDir}
                options={[
                  { value: "add", label: "Add (raise)" },
                  { value: "remove", label: "Remove (lower)" },
                ]}
              />
            </div>

            <Input
              label={adjustMode === "percent" ? "Percentage" : "Amount"}
              type="number"
              min="0"
              step={adjustMode === "percent" ? "0.1" : "0.01"}
              value={adjustAmount}
              onChange={(e) => setAdjustAmount(e.target.value)}
              placeholder={adjustMode === "percent" ? "10" : "25.00"}
              hint={
                adjustMode === "percent"
                  ? "Applied to each website's current development fee, e.g. 10 changes $200 to $220 (add) or $180 (remove)."
                  : "The same amount is added to, or taken off, every affected website."
              }
            />

            {adjustValid && affected.length > 0 && (
              <div className="rounded-xl border border-line bg-paper p-3 text-sm">
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-mute">
                  Preview · {sign > 0 ? "+" : "−"}
                  {adjustMode === "percent"
                    ? `${adjustValue}%`
                    : money(toMinor(adjustValue), cur)}
                </p>
                <ul className="space-y-1">
                  {affected.slice(0, 4).map((t) => (
                    <li
                      key={t.id}
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="truncate">{t.name}</span>
                      <span className="shrink-0 tabular-nums">
                        <span className="text-mute line-through">
                          {money(t.min_price, cur)}
                        </span>{" "}
                        <b>{money(previewPrice(t.min_price ?? 0), cur)}</b>
                      </span>
                    </li>
                  ))}
                </ul>
                {affected.length > 4 && (
                  <p className="mt-2 text-xs text-mute">
                    …and {affected.length - 4} more shown in the list
                  </p>
                )}
              </div>
            )}
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAdjustOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={adjusting}
              disabled={!adjustValid}
              onClick={adjustPrices}
            >
              Apply adjustment
            </Button>
          </div>
        </Modal>
      )}
      {del && (
        <Modal title="Delete website?" onClose={() => setDel(null)}>
          <p className="text-sm">
            If <b>{del.name}</b> has been ordered it is archived instead of
            deleted. Past orders stay intact, but its images are removed.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDel(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={remove}>
              Delete
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
