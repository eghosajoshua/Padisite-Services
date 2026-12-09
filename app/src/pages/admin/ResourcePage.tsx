/**
 * Generic admin list/edit page driven by field and column definitions.
 */
import { ReactNode, useEffect, useState } from "react";
import {
  IconArrowDown,
  IconArrowUp,
  IconEdit,
  IconGrip,
  IconHash,
  IconPlus,
  IconTrash,
} from "../../components/icons";
import {
  Alert,
  Button,
  Check,
  EmptyState,
  Input,
  Modal,
  PageTitle,
  Select,
  Skeleton,
  TableWrap,
  Td,
  Textarea,
  Th,
  StatusStats,
} from "../../components/ui";
import { api, ApiError, upload } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { useToast } from "../../context/ToastContext";
import { fromMinor, toLocalInput, toMinor } from "../../lib/format";

export interface Field {
  key: string;
  label: string;
  hint?: string;
  required?: boolean;
  defaultValue?: any;
  type:
    | "text"
    | "textarea"
    | "number"
    | "money"
    | "checkbox"
    | "select"
    | "datetime"
    | "lines";
  options?: { value: string | number; label: string }[];
  numeric?: boolean;
  nullable?: boolean;
  visibleWhen?: (form: any) => boolean;
}
interface Column {
  label: string;
  render: (row: any) => ReactNode;
}
interface Props {
  title: string;
  singular: string;
  endpoint: string;
  fields: Field[];
  columns: Column[];
  intro?: string;
  imageEndpoint?: (id: number) => string;
  toForm?: (row: any) => any;
  toPayload?: (form: any, base: any) => any;
  sortable?: boolean;
  onReorder?: (rows: any[]) => Promise<unknown>;
}

const initial = (fields: Field[]) =>
  Object.fromEntries(
    fields.map((f) => [
      f.key,
      f.defaultValue ?? (f.type === "checkbox" ? false : ""),
    ]),
  );

function rowToForm(fields: Field[], row: any) {
  const o: any = {};
  for (const f of fields) {
    const v = row[f.key];
    o[f.key] =
      f.type === "money"
        ? fromMinor(v)
        : f.type === "datetime"
          ? toLocalInput(v)
          : f.type === "lines"
            ? (v ?? []).join("\n")
            : f.type === "checkbox"
              ? !!v
              : f.type === "select"
                ? v == null
                  ? ""
                  : String(v)
                : (v ?? "");
  }
  return o;
}
function formToPayload(fields: Field[], form: any) {
  const o: any = {};
  for (const f of fields) {
    const v = form[f.key];
    if (f.type === "money") o[f.key] = v === "" ? 0 : toMinor(v);
    else if (f.type === "number")
      o[f.key] = v === "" ? (f.nullable ? null : 0) : Number(v);
    else if (f.type === "checkbox") o[f.key] = !!v;
    else if (f.type === "datetime")
      o[f.key] = v ? new Date(v).toISOString() : null;
    else if (f.type === "lines")
      o[f.key] = String(v)
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
    else if (f.type === "select")
      o[f.key] =
        v === "" ? (f.nullable ? null : "") : f.numeric ? Number(v) : v;
    else o[f.key] = v;
  }
  return o;
}

export default function ResourcePage({
  title,
  singular,
  endpoint,
  fields,
  columns,
  intro,
  imageEndpoint,
  toForm,
  toPayload,
  sortable = false,
  onReorder,
}: Props) {
  const toast = useToast();
  const { data, loading, error, reload } = useFetch<{ items: any[] }>(endpoint);
  const [edit, setEdit] = useState<any | "new" | null>(null);
  const [form, setForm] = useState<any>({});
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState<any>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  useEffect(() => {
    setRows(data?.items ?? []);
  }, [data?.items]);

  const open = (row: any | "new") => {
    setErr(null);
    setForm(
      row === "new"
        ? initial(fields)
        : toForm
          ? toForm(row)
          : rowToForm(fields, row),
    );
    setEdit(row);
  };
  async function save() {
    setBusy(true);
    setErr(null);
    try {
      const base = formToPayload(fields, form);
      const body = toPayload ? toPayload(form, base) : base;
      if (edit === "new") await api(endpoint, { method: "POST", body });
      else await api(`${endpoint}/${edit.id}`, { method: "PUT", body });
      toast("success", `${singular} saved`);
      setEdit(null);
      reload();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    try {
      await api(`${endpoint}/${del.id}`, { method: "DELETE" });
      toast("success", `${singular} deleted`);
      setDel(null);
      reload();
    } catch (e) {
      toast("error", (e as ApiError).message);
      setDel(null);
    }
  }
  async function uploadImage(file: File) {
    const fd = new FormData();
    fd.append("images", file);
    try {
      await upload(imageEndpoint!(edit.id), fd);
      toast("success", "Image uploaded");
      reload();
    } catch (e) {
      toast("error", (e as ApiError).message);
    }
  }
  const set = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));

  async function reorder(from: number, to: number) {
    if (!sortable || !onReorder || from === to || busy) return;
    const reordered = [...rows];
    const [moved] = reordered.splice(from, 1);
    reordered.splice(to, 0, moved);
    setRows(reordered);
    setBusy(true);
    try {
      await onReorder(reordered);
      toast("success", `${singular} order saved`);
      reload();
    } catch (e) {
      toast("error", (e as ApiError).message);
      reload();
    } finally {
      setBusy(false);
      setDraggedIndex(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle sub={intro}>{title}</PageTitle>
        <Button onClick={() => open("new")}>
          <IconPlus size={16} /> New {singular.toLowerCase()}
        </Button>
      </div>
      {!loading && rows.some((r) => "is_active" in r) && (
        <StatusStats
          items={[
            {
              label: "Active",
              count: rows.filter((r) => r.is_active).length,
              tone: "green",
            },
            {
              label: "Disabled",
              count: rows.filter((r) => !r.is_active).length,
              tone: "gray",
            },
          ]}
        />
      )}
      {loading ? (
        <Skeleton className="h-48" />
      ) : error ? (
        <Alert>{error.message}</Alert>
      ) : !rows.length ? (
        <EmptyState
          title={`No ${title.toLowerCase()} yet`}
          body={`Create your first ${singular.toLowerCase()}. It is live as soon as you save.`}
          action={
            <Button onClick={() => open("new")}>
              New {singular.toLowerCase()}
            </Button>
          }
        />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              {sortable && <Th icon={<IconHash size={14} />}>Order</Th>}
              {columns.map((c) => (
                <Th key={c.label}>{c.label}</Th>
              ))}
              <Th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr
                key={row.id}
                className="cursor-pointer hover:bg-paper"
                onClick={(event) => {
                  if (
                    (event.target as HTMLElement).closest(
                      "a, button, input, select, textarea",
                    )
                  )
                    return;
                  open(row);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") open(row);
                }}
                tabIndex={0}
                onDragOver={
                  sortable ? (event) => event.preventDefault() : undefined
                }
                onDrop={
                  sortable
                    ? (event) => {
                        event.preventDefault();
                        if (draggedIndex != null)
                          void reorder(draggedIndex, index);
                      }
                    : undefined
                }
              >
                {sortable && (
                  <Td className="whitespace-nowrap">
                    <button
                      type="button"
                      draggable={!busy}
                      disabled={busy}
                      title="Drag to reorder"
                      aria-label={`Drag ${row.name} to reorder`}
                      className="mr-1 inline-grid h-8 w-8 cursor-grab place-items-center rounded-lg text-mute hover:bg-brand-soft active:cursor-grabbing disabled:opacity-40 shrink-0"
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = "move";
                        setDraggedIndex(index);
                      }}
                      onDragEnd={() => setDraggedIndex(null)}
                    >
                      <IconGrip size={16} />
                    </button>
                    <button
                      type="button"
                      disabled={busy || index === 0}
                      className="mr-1 inline-grid h-8 w-8 place-items-center rounded-lg text-brand hover:bg-brand-soft disabled:opacity-40 shrink-0"
                      aria-label={`Move ${row.name} up`}
                      onClick={() => void reorder(index, index - 1)}
                    >
                      <IconArrowUp size={16} />
                    </button>
                    <button
                      type="button"
                      disabled={busy || index === rows.length - 1}
                      className="inline-grid h-8 w-8 place-items-center rounded-lg text-brand hover:bg-brand-soft disabled:opacity-40 shrink-0"
                      aria-label={`Move ${row.name} down`}
                      onClick={() => void reorder(index, index + 1)}
                    >
                      <IconArrowDown size={16} />
                    </button>
                  </Td>
                )}
                {columns.map((c) => (
                  <Td key={c.label}>{c.render(row)}</Td>
                ))}
                <Td className="whitespace-nowrap text-right">
                  <Button
                    variant="ghost"
                    className="!min-h-9 px-3"
                    onClick={() => open(row)}
                  >
                    <IconEdit size={16} /> Edit
                  </Button>
                  <Button
                    variant="dangerSoft"
                    className="!min-h-9 px-3"
                    onClick={() => setDel(row)}
                  >
                    <IconTrash size={16} /> Delete
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}

      {edit && (
        <Modal
          title={
            edit === "new"
              ? `New ${singular.toLowerCase()}`
              : `Edit ${singular.toLowerCase()}`
          }
          onClose={() => setEdit(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
            className="space-y-4"
            noValidate
          >
            {err && !err.fields && <Alert>{err.message}</Alert>}
            {fields.map((f) => {
              if (f.visibleWhen && !f.visibleWhen(form)) return null;
              const e = err?.fields?.[f.key];
              if (f.type === "checkbox")
                return (
                  <Check
                    key={f.key}
                    checked={!!form[f.key]}
                    onChange={(v) => set(f.key, v)}
                    label={f.label}
                    hint={f.hint}
                  />
                );
              if (f.type === "textarea" || f.type === "lines")
                return (
                  <Textarea
                    key={f.key}
                    label={f.label}
                    rows={f.type === "lines" ? 4 : 3}
                    value={form[f.key] ?? ""}
                    onChange={(ev) => set(f.key, ev.target.value)}
                    hint={f.type === "lines" ? "One item per line." : f.hint}
                    error={e}
                  />
                );
              if (f.type === "select")
                return (
                  <Select
                    key={f.key}
                    label={f.label}
                    value={form[f.key] ?? ""}
                    onChange={(ev) => set(f.key, ev.target.value)}
                    error={e}
                  >
                    {f.options?.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                );
              return (
                <Input
                  key={f.key}
                  label={f.label}
                  hint={
                    f.type === "money"
                      ? (f.hint ?? "In the store currency, e.g. 25.00")
                      : f.hint
                  }
                  error={e}
                  required={f.required}
                  type={f.type === "datetime" ? "datetime-local" : "text"}
                  inputMode={
                    f.type === "money" || f.type === "number"
                      ? "decimal"
                      : undefined
                  }
                  value={form[f.key] ?? ""}
                  onChange={(ev) => set(f.key, ev.target.value)}
                />
              );
            })}
            {imageEndpoint && edit !== "new" && (
              <div>
                <p className="mb-1.5 text-sm font-medium">Image</p>
                {edit.image_path && (
                  <img
                    src={edit.image_path}
                    alt=""
                    className="mb-2 h-20 rounded-lg border border-line"
                  />
                )}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(ev) =>
                    ev.target.files?.[0] && uploadImage(ev.target.files[0])
                  }
                  className="text-sm"
                />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setEdit(null)}
              >
                Cancel
              </Button>
              <Button type="submit" loading={busy}>
                Save
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {del && (
        <Modal
          title={`Delete ${singular.toLowerCase()}?`}
          onClose={() => setDel(null)}
        >
          <p className="text-sm">
            This permanently removes <b>{del.name ?? del.code}</b>. Existing
            orders keep their saved details
            {singular === "Category"
              ? ", and its websites stay in the store (uncategorised)"
              : ""}
            .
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
