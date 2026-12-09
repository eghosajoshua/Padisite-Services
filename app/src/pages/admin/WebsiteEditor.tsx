/**
 * Create/edit a marketplace website: details, pricing, images, services.
 */
import { IconArrowLeft, IconCheck, IconEdit } from "../../components/icons";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Badge,
  Button,
  Card,
  Check,
  ConfirmModal,
  Input,
  Segmented,
  Select,
  Skeleton,
  Textarea,
} from "../../components/ui";
import { api, ApiError, upload } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { useToast } from "../../context/ToastContext";
import { useSettings } from "../../context/SettingsContext";
import { fromMinor, money, toMinor } from "../../lib/format";

function SectionHead({
  n,
  title,
  sub,
}: {
  n?: number;
  title: string;
  sub?: string;
}) {
  return (
    <div className="flex items-start gap-3">
      {n != null && (
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand text-xs font-extrabold text-white">
          {n}
        </span>
      )}
      <div>
        <h2 className="text-lg font-bold leading-tight">{title}</h2>
        {sub && <p className="mt-0.5 text-sm text-mute">{sub}</p>}
      </div>
    </div>
  );
}

const blank = {
  name: "",
  slug: "",
  category_id: "",
  description: "",
  demo_url: "",
  whats_included: "",
  is_featured: false,
  is_popular: false,
  hosted_setup_price: "",
  discount_type: "",
  discount_value: "",
  status: "draft",
};

const lines = (s: string) =>
  s
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);

export default function WebsiteEditor() {
  const { id } = useParams();
  const isNew = id === "new";
  const nav = useNavigate();
  const toast = useToast();
  const cur = useSettings().base_currency ?? "USD";
  const cats = useFetch<{ items: any[] }>("/admin/categories");
  const loaded = useFetch<{ template: any }>(
    isNew ? null : `/admin/templates/${id}`,
  );
  const [f, setF] = useState<any>(blank);
  const [t, setT] = useState<any>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [newIncluded, setNewIncluded] = useState("");
  const [confirmSave, setConfirmSave] = useState(false);
  const [up, setUp] = useState<string | null>(null);
  const [newThumbnail, setNewThumbnail] = useState<File | null>(null);
  const [newScreenshots, setNewScreenshots] = useState<File[]>([]);
  const [newThumbnailPreview, setNewThumbnailPreview] = useState<string | null>(
    null,
  );
  const [newScreenshotPreviews, setNewScreenshotPreviews] = useState<string[]>(
    [],
  );
  const [draggedNewScreenshot, setDraggedNewScreenshot] = useState<
    number | null
  >(null);
  const [draggedScreenshotId, setDraggedScreenshotId] = useState<number | null>(
    null,
  );

  useEffect(() => {
    const tpl = loaded.data?.template;
    if (!tpl) return;
    setT(tpl);
    setF({
      name: tpl.name,
      slug: tpl.slug,
      category_id: tpl.category_id ?? "",
      description: tpl.description ?? "",
      demo_url: tpl.demo_url ?? "",
      whats_included: tpl.whats_included.join("\n"),
      is_featured: tpl.is_featured,
      is_popular: tpl.is_popular,
      hosted_setup_price: tpl.hosted_setup_price
        ? fromMinor(tpl.hosted_setup_price)
        : "",
      discount_type: tpl.discount_type ?? "",
      discount_value:
        tpl.discount_type === "fixed"
          ? fromMinor(tpl.discount_amount)
          : tpl.discount_type === "percent"
            ? String(tpl.discount_percent ?? "")
            : "",
      status: tpl.status,
    });
  }, [loaded.data]);

  useEffect(() => {
    if (!newThumbnail) {
      setNewThumbnailPreview(null);
      return;
    }
    const preview = URL.createObjectURL(newThumbnail);
    setNewThumbnailPreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [newThumbnail]);

  useEffect(() => {
    const previews = newScreenshots.map((file) => URL.createObjectURL(file));
    setNewScreenshotPreviews(previews);
    return () => previews.forEach((preview) => URL.revokeObjectURL(preview));
  }, [newScreenshots]);

  const set = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  const reorderNewScreenshots = (from: number, to: number) => {
    if (from === to) return;
    setNewScreenshots((current) => {
      const reordered = [...current];
      const [moved] = reordered.splice(from, 1);
      reordered.splice(to, 0, moved);
      return reordered;
    });
  };

  async function reorderExistingScreenshots(
    sourceId: number,
    targetId: number,
  ) {
    if (sourceId === targetId || !t) return;
    const screenshots = t.images.filter(
      (image: any) => image.kind === "screenshot",
    );
    const from = screenshots.findIndex((image: any) => image.id === sourceId);
    const to = screenshots.findIndex((image: any) => image.id === targetId);
    if (from < 0 || to < 0) return;
    const [moved] = screenshots.splice(from, 1);
    screenshots.splice(to, 0, moved);
    const images = [
      ...t.images.filter((image: any) => image.kind === "thumbnail"),
      ...screenshots,
    ];
    setT({ ...t, images });
    setDraggedScreenshotId(null);
    try {
      await api(`/admin/templates/${id}/images/order`, {
        method: "PUT",
        body: { imageIds: screenshots.map((image: any) => image.id) },
      });
      loaded.reload();
    } catch (e) {
      toast("error", (e as ApiError).message);
      loaded.reload();
    }
  }

  async function moveExistingScreenshotBy(imageId: number, offset: number) {
    const screenshots = (t?.images ?? []).filter(
      (image: any) => image.kind === "screenshot",
    );
    const index = screenshots.findIndex((image: any) => image.id === imageId);
    const target = screenshots[index + offset];
    if (target) await reorderExistingScreenshots(imageId, target.id);
  }

  const payload = () => ({
    name: f.name,
    slug: f.slug || undefined,
    category_id: f.category_id === "" ? null : Number(f.category_id),
    description: f.description,
    demo_url: f.demo_url,
    whats_included: lines(f.whats_included),
    is_featured: f.is_featured,
    is_popular: f.is_popular,
    hosted_setup_price: toMinor(f.hosted_setup_price || 0),
    discount_type: f.discount_type || null,
    discount_percent:
      f.discount_type === "percent" && f.discount_value !== ""
        ? Number(f.discount_value)
        : null,
    discount_amount:
      f.discount_type === "fixed" && f.discount_value !== ""
        ? toMinor(f.discount_value)
        : null,
    status: f.status,
  });

  async function save() {
    setBusy(true);
    setErr(null);
    let createdId: number | null = null;
    try {
      if (isNew) {
        const r = await api<{ template: { id: number } }>("/admin/templates", {
          method: "POST",
          body: { ...payload(), status: "draft" },
        });
        createdId = r.template.id;
        if (newThumbnail) {
          const form = new FormData();
          form.append("images", newThumbnail);
          await upload(
            `/admin/templates/${createdId}/images?kind=thumbnail`,
            form,
          );
        }
        if (newScreenshots.length) {
          const form = new FormData();
          newScreenshots.forEach((file) => form.append("images", file));
          await upload(
            `/admin/templates/${createdId}/images?kind=screenshot`,
            form,
          );
        }
        if (f.status !== "draft")
          await api(`/admin/templates/${createdId}`, {
            method: "PUT",
            body: payload(),
          });
        toast(
          "success",
          f.status === "published"
            ? "Website created and published."
            : "Website created as a draft.",
        );
        nav(`/admin/websites/${createdId}`, { replace: true });
      } else {
        const r = await api(`/admin/templates/${id}`, {
          method: "PUT",
          body: payload(),
        });
        setT(r.template);
        loaded.reload();
        toast(
          "success",
          f.status === "published" ? "Website saved and live" : "Website saved",
        );
      }
    } catch (e) {
      const error = e as ApiError;
      if (createdId) {
        toast("error", `Website saved as a draft. ${error.message}`);
        nav(`/admin/websites/${createdId}`, { replace: true });
      } else {
        setErr(error);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } finally {
      setBusy(false);
      setConfirmSave(false);
    }
  }
  async function run(key: string, fn: () => Promise<unknown>, ok: string) {
    setUp(key);
    try {
      await fn();
      toast("success", ok);
      loaded.reload();
    } catch (e) {
      toast("error", (e as ApiError).message);
    } finally {
      setUp(null);
    }
  }
  const sendFile = (
    path: string,
    name: string,
    files: FileList | null,
    key: string,
    ok: string,
  ) => {
    if (!files?.length) return;
    const fd = new FormData();
    Array.from(files).forEach((file) => fd.append(name, file));
    run(key, () => upload(path, fd), ok);
  };

  if (!isNew && loaded.loading && !t) return <Skeleton className="h-96" />;
  const fe = (k: string) => err?.fields?.[k];

  const thumb =
    (t?.images ?? []).find((i: any) => i.kind === "thumbnail") ??
    (t?.images ?? [])[0];
  const priceMinor = toMinor(f.hosted_setup_price || 0);
  const discValue = Number(f.discount_value);
  const hasOwnDiscount =
    f.discount_type && f.discount_value !== "" && Number.isFinite(discValue);
  const reduction = !hasOwnDiscount
    ? 0
    : f.discount_type === "percent"
      ? Math.floor((priceMinor * Math.min(Math.max(discValue, 0), 100)) / 100)
      : toMinor(Math.max(discValue, 0));
  // Same rule as the server: a discount can't push the price below $0.99 (or the price itself if lower).
  const finalMinor = hasOwnDiscount
    ? Math.max(Math.min(priceMinor, 99), priceMinor - reduction)
    : priceMinor;
  const includedItems = lines(f.whats_included);
  const setIncluded = (items: string[]) =>
    set("whats_included", items.join("\n"));
  const slugPreview = `/${t?.category_slug ?? cats.data?.items.find((c) => String(c.id) === String(f.category_id))?.slug ?? "category"}/${f.slug || "website-name"}`;

  return (
    <div className="space-y-6 pb-32">
      <div>
        <Link
          to="/admin/websites"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:underline"
        >
          <IconArrowLeft size={14} /> All websites
        </Link>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <div className="h-16 w-24 shrink-0 overflow-hidden rounded-xl border border-line bg-brand-soft">
            {(newThumbnailPreview || thumb?.path) && (
              <img
                src={newThumbnailPreview ?? thumb.path}
                alt=""
                className="h-full w-full object-cover"
              />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-extrabold sm:text-3xl">
              {isNew ? "New website" : f.name || "Edit website"}
            </h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <Badge>{f.status}</Badge>
              {f.is_featured && <Badge tone="brand">Featured</Badge>}
              {f.is_popular && <Badge tone="amber">Popular</Badge>}
              {!isNew && t?.sales_count != null && (
                <span className="text-xs text-mute">{t.sales_count} sold</span>
              )}
              {!isNew && t?.slug && f.status === "published" && (
                <a
                  href={
                    t.category_slug
                      ? `/${t.category_slug}/${t.slug}`
                      : `/uncathegorized/${t.slug}`
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-semibold text-brand hover:underline"
                >
                  View live ↗
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
      {err && (
        <Alert>
          {err.message}
          {err.fields && (
            <ul className="mt-1 list-disc pl-5">
              {Object.entries(err.fields).map(([k, m]) => (
                <li key={k}>
                  {k}: {m}
                </li>
              ))}
            </ul>
          )}
        </Alert>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <Card className="space-y-5">
            <SectionHead
              n={1}
              title="Details"
              sub="What customers see on the storefront."
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Name"
                value={f.name}
                onChange={(e) => set("name", e.target.value)}
                error={fe("name")}
                required
              />
              <Select
                label="Category"
                value={f.category_id}
                onChange={(e) => set("category_id", e.target.value)}
              >
                <option value="">Uncategorised</option>
                {cats.data?.items.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.is_active ? "" : " (disabled)"}
                  </option>
                ))}
              </Select>
            </div>
            <Input
              label="URL slug"
              value={f.slug}
              onChange={(e) => set("slug", e.target.value)}
              hint={`Leave blank to generate from the name. Page address: ${slugPreview}`}
              error={fe("slug")}
            />
            <Textarea
              label="Description"
              rows={5}
              value={f.description}
              onChange={(e) => set("description", e.target.value)}
              hint="Explain who this style suits and what the customer gets."
            />
            <Input
              label="Live demo URL"
              value={f.demo_url}
              onChange={(e) => set("demo_url", e.target.value)}
              placeholder="https://demo.example.com"
              error={fe("demo_url")}
            />
          </Card>

          <Card className="space-y-4">
            <SectionHead
              n={2}
              title="What's included"
              sub="Short bullet points shown on the website page and printed on the rate card."
            />
            {includedItems.length > 0 ? (
              <ul className="space-y-2">
                {includedItems.map((item, index) => (
                  <li
                    key={`${item}-${index}`}
                    className="flex items-center gap-2 rounded-xl border border-line bg-paper px-3 py-2 text-sm"
                  >
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand text-white">
                      <IconCheck size={12} />
                    </span>
                    <span className="min-w-0 flex-1 break-words">{item}</span>
                    <button
                      type="button"
                      aria-label={`Move “${item}” up`}
                      disabled={index === 0}
                      className="px-1.5 font-semibold text-mute hover:text-ink disabled:opacity-30"
                      onClick={() => {
                        const next = [...includedItems];
                        [next[index - 1], next[index]] = [
                          next[index],
                          next[index - 1],
                        ];
                        setIncluded(next);
                      }}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`Move “${item}” down`}
                      disabled={index === includedItems.length - 1}
                      className="px-1.5 font-semibold text-mute hover:text-ink disabled:opacity-30"
                      onClick={() => {
                        const next = [...includedItems];
                        [next[index + 1], next[index]] = [
                          next[index],
                          next[index + 1],
                        ];
                        setIncluded(next);
                      }}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove “${item}”`}
                      className="px-1.5 font-semibold text-red-700 hover:underline"
                      onClick={() =>
                        setIncluded(includedItems.filter((_, i) => i !== index))
                      }
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-xl border border-dashed border-line px-4 py-5 text-center text-sm text-mute">
                Nothing listed yet. Add the first item below.
              </p>
            )}
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const v = newIncluded.trim();
                if (!v) return;
                setIncluded([...includedItems, v]);
                setNewIncluded("");
              }}
            >
              <div className="flex-1">
                <Input
                  label="Add an item"
                  value={newIncluded}
                  onChange={(e) => setNewIncluded(e.target.value)}
                  placeholder="e.g. Contact form with email alerts"
                />
              </div>
              <Button
                type="submit"
                variant="secondary"
                className="self-end"
                disabled={!newIncluded.trim()}
              >
                Add
              </Button>
            </form>
          </Card>

          <Card className="space-y-4">
            <SectionHead
              n={3}
              title="Images"
              sub="The thumbnail shows on the storefront card; screenshots appear on the website page. Drag screenshots to reorder."
            />
            <div className="flex flex-wrap gap-3">
              <label className="inline-flex min-h-[40px] cursor-pointer items-center rounded-lg border border-line bg-surface px-4 text-sm font-semibold hover:bg-brand-soft">
                {isNew
                  ? (newThumbnail?.name ?? "Choose thumbnail")
                  : up === "thumb"
                    ? "Uploading…"
                    : "Upload thumbnail"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  disabled={!!up}
                  onChange={(e) => {
                    if (isNew) setNewThumbnail(e.target.files?.[0] ?? null);
                    else
                      sendFile(
                        `/admin/templates/${id}/images?kind=thumbnail`,
                        "images",
                        e.target.files,
                        "thumb",
                        "Thumbnail updated",
                      );
                    e.target.value = "";
                  }}
                />
              </label>
              <label className="inline-flex min-h-[40px] cursor-pointer items-center rounded-lg border border-line bg-surface px-4 text-sm font-semibold hover:bg-brand-soft">
                {isNew
                  ? newScreenshots.length
                    ? `${newScreenshots.length} screenshots selected`
                    : "Choose screenshots"
                  : up === "shots"
                    ? "Uploading…"
                    : "Add screenshots"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  className="sr-only"
                  disabled={!!up}
                  onChange={(e) => {
                    if (isNew)
                      setNewScreenshots(Array.from(e.target.files ?? []));
                    else
                      sendFile(
                        `/admin/templates/${id}/images?kind=screenshot`,
                        "images",
                        e.target.files,
                        "shots",
                        "Screenshots added",
                      );
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            <p className="text-xs text-mute">
              PNG, JPG or WebP, up to 5 MB each.
            </p>
            {isNew ? (
              <div className="space-y-4">
                {newThumbnail && (
                  <div className="flex max-w-md items-start gap-3 rounded-lg border border-line p-3">
                    {newThumbnailPreview && (
                      <img
                        src={newThumbnailPreview}
                        alt={`Thumbnail preview: ${newThumbnail.name}`}
                        className="aspect-[16/10] w-40 rounded object-fill"
                      />
                    )}
                    <div className="min-w-0">
                      <Badge tone="brand">Thumbnail</Badge>
                      <p className="mt-1 break-all text-sm text-mute">
                        {newThumbnail.name}
                      </p>
                      <button
                        type="button"
                        className="mt-2 text-sm font-semibold text-brand hover:underline"
                        onClick={() => {
                          setNewScreenshots((current) => [
                            ...current,
                            newThumbnail,
                          ]);
                          setNewThumbnail(null);
                        }}
                      >
                        Use as screenshot
                      </button>
                    </div>
                  </div>
                )}
                {newScreenshots.length > 0 ? (
                  <div>
                    <p className="mb-2 text-sm font-medium">Screenshots</p>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {newScreenshots.map((file, index) => (
                        <div
                          key={`${file.name}-${file.lastModified}-${index}`}
                          draggable
                          onDragStart={() => setDraggedNewScreenshot(index)}
                          onDragOver={(event) => event.preventDefault()}
                          onDrop={(event) => {
                            event.preventDefault();
                            if (draggedNewScreenshot != null)
                              reorderNewScreenshots(
                                draggedNewScreenshot,
                                index,
                              );
                            setDraggedNewScreenshot(null);
                          }}
                          onDragEnd={() => setDraggedNewScreenshot(null)}
                          className="cursor-grab overflow-hidden rounded-lg border border-line active:cursor-grabbing"
                          title="Drag to reorder screenshots"
                        >
                          <img
                            src={newScreenshotPreviews[index]}
                            alt={`Screenshot preview: ${file.name}`}
                            className="aspect-[16/10] w-full object-fill"
                          />
                          <div className="space-y-1 p-2 text-xs">
                            <p className="truncate font-medium">{file.name}</p>
                            <div className="flex flex-wrap gap-x-3 gap-y-1">
                              <button
                                type="button"
                                className="font-semibold text-brand hover:underline"
                                onClick={() => {
                                  setNewThumbnail(file);
                                  setNewScreenshots((current) =>
                                    current.filter(
                                      (_, currentIndex) =>
                                        currentIndex !== index,
                                    ),
                                  );
                                }}
                              >
                                Make thumbnail
                              </button>
                              <button
                                type="button"
                                className="font-semibold text-red-700 hover:underline"
                                onClick={() =>
                                  setNewScreenshots((current) =>
                                    current.filter(
                                      (_, currentIndex) =>
                                        currentIndex !== index,
                                    ),
                                  )
                                }
                              >
                                Remove
                              </button>
                            </div>
                            <div className="flex gap-3">
                              <button
                                type="button"
                                disabled={index === 0}
                                className="font-semibold text-mute hover:text-ink disabled:opacity-40"
                                aria-label={`Move ${file.name} earlier`}
                                onClick={() =>
                                  reorderNewScreenshots(index, index - 1)
                                }
                              >
                                Move up
                              </button>
                              <button
                                type="button"
                                disabled={index === newScreenshots.length - 1}
                                className="font-semibold text-mute hover:text-ink disabled:opacity-40"
                                aria-label={`Move ${file.name} later`}
                                onClick={() =>
                                  reorderNewScreenshots(index, index + 1)
                                }
                              >
                                Move down
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  !newThumbnail && (
                    <p className="text-sm text-mute">No images selected.</p>
                  )
                )}
              </div>
            ) : t?.images.length ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {t.images.map((im: any) => (
                  <div
                    key={im.id}
                    draggable={im.kind === "screenshot"}
                    onDragStart={() => {
                      if (im.kind === "screenshot")
                        setDraggedScreenshotId(im.id);
                    }}
                    onDragOver={(event) => {
                      if (im.kind === "screenshot") event.preventDefault();
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (
                        im.kind === "screenshot" &&
                        draggedScreenshotId != null
                      )
                        void reorderExistingScreenshots(
                          draggedScreenshotId,
                          im.id,
                        );
                    }}
                    onDragEnd={() => setDraggedScreenshotId(null)}
                    className={`overflow-hidden rounded-lg border border-line ${im.kind === "screenshot" ? "cursor-grab active:cursor-grabbing" : ""}`}
                    title={
                      im.kind === "screenshot"
                        ? "Drag to reorder screenshots"
                        : undefined
                    }
                  >
                    <img
                      src={im.path}
                      alt=""
                      className="aspect-[16/10] w-full object-fill"
                    />
                    <div className="flex items-center justify-between gap-1 p-2 text-xs">
                      {im.kind === "thumbnail" ? (
                        <div className="flex items-center gap-2">
                          <Badge tone="brand">Thumbnail</Badge>
                          <button
                            className="font-semibold text-brand"
                            onClick={() =>
                              run(
                                "k",
                                () =>
                                  api(`/admin/template-images/${im.id}`, {
                                    method: "PATCH",
                                    body: { kind: "screenshot" },
                                  }),
                                "Screenshot set",
                              )
                            }
                          >
                            Make screenshot
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <button
                            className="font-semibold text-brand"
                            onClick={() =>
                              run(
                                "k",
                                () =>
                                  api(`/admin/template-images/${im.id}`, {
                                    method: "PATCH",
                                    body: { kind: "thumbnail" },
                                  }),
                                "Thumbnail set",
                              )
                            }
                          >
                            Make thumbnail
                          </button>
                          <button
                            disabled={
                              t.images
                                .filter(
                                  (image: any) => image.kind === "screenshot",
                                )
                                .findIndex(
                                  (image: any) => image.id === im.id,
                                ) === 0
                            }
                            className="font-semibold text-mute hover:text-ink disabled:opacity-40"
                            aria-label="Move screenshot earlier"
                            onClick={() =>
                              void moveExistingScreenshotBy(im.id, -1)
                            }
                          >
                            Move up
                          </button>
                          <button
                            disabled={
                              t.images
                                .filter(
                                  (image: any) => image.kind === "screenshot",
                                )
                                .findIndex(
                                  (image: any) => image.id === im.id,
                                ) ===
                              t.images.filter(
                                (image: any) => image.kind === "screenshot",
                              ).length -
                                1
                            }
                            className="font-semibold text-mute hover:text-ink disabled:opacity-40"
                            aria-label="Move screenshot later"
                            onClick={() =>
                              void moveExistingScreenshotBy(im.id, 1)
                            }
                          >
                            Move down
                          </button>
                        </div>
                      )}
                      <button
                        className="font-semibold text-red-700"
                        onClick={() =>
                          run(
                            "d",
                            () =>
                              api(`/admin/template-images/${im.id}`, {
                                method: "DELETE",
                              }),
                            "Image removed",
                          )
                        }
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-mute">No images yet.</p>
            )}
          </Card>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-4">
          <Card className="space-y-4">
            <SectionHead title="Visibility" />
            <Segmented
              value={f.status}
              onChange={(v) => set("status", v)}
              options={[
                { value: "draft", label: "Draft" },
                { value: "published", label: "Published" },
                { value: "archived", label: "Archived" },
              ]}
            />
            <p className="text-xs text-mute">
              {f.status === "published"
                ? "Live on the storefront. Needs a development price above zero."
                : f.status === "archived"
                  ? "Hidden from the storefront. Past orders are kept."
                  : "Hidden from the storefront until you publish it."}
            </p>
            <div className="divide-y divide-line/60 border-t border-line/60">
              <Check
                checked={f.is_featured}
                onChange={(v) => set("is_featured", v)}
                label="Featured"
                hint="Highlighted at the top of the marketplace."
              />
              <Check
                checked={f.is_popular}
                onChange={(v) => set("is_popular", v)}
                label="Popular"
                hint="Shows a “Popular” badge."
              />
            </div>
          </Card>

          <Card className="space-y-4">
            <SectionHead
              title="Pricing"
              sub="One-time fee for building and customising this website."
            />
            <Input
              label={`Development price (${cur})`}
              inputMode="decimal"
              value={f.hosted_setup_price}
              onChange={(e) => set("hosted_setup_price", e.target.value)}
              placeholder="250.00"
              error={fe("hosted_setup_price")}
              required
            />
            <Segmented
              label="Discount"
              value={f.discount_type || "general"}
              onChange={(v) => {
                set("discount_type", v === "general" ? "" : v);
                set("discount_value", "");
              }}
              options={[
                {
                  value: "general",
                  label: "Store",
                  hint: "Use the store-wide discount from Settings",
                },
                { value: "percent", label: "%" },
                { value: "fixed", label: cur },
              ]}
            />
            {f.discount_type ? (
              <Input
                label={
                  f.discount_type === "fixed" ? "Amount off" : "Percentage off"
                }
                type="number"
                min={f.discount_type === "fixed" ? "0.01" : "0"}
                max={f.discount_type === "fixed" ? undefined : "100"}
                step={f.discount_type === "fixed" ? "0.01" : "1"}
                value={f.discount_value}
                onChange={(e) => set("discount_value", e.target.value)}
                placeholder={f.discount_type === "fixed" ? "10.00" : "10"}
                hint={
                  f.discount_type === "fixed"
                    ? "The discounted price never goes below 0.99."
                    : "Enter 0 to opt out of the store-wide discount."
                }
                error={fe(
                  f.discount_type === "fixed"
                    ? "discount_amount"
                    : "discount_percent",
                )}
                required
              />
            ) : (
              <p className="text-xs text-mute">
                The store-wide discount from Settings (if enabled) applies at
                checkout.
              </p>
            )}
            <dl className="space-y-1.5 rounded-xl bg-brand-soft/60 p-3.5 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-mute">List price</dt>
                <dd className="tabular-nums">{money(priceMinor, cur)}</dd>
              </div>
              {hasOwnDiscount && (
                <div className="flex justify-between gap-3">
                  <dt className="text-mute">
                    Discount{" "}
                    {f.discount_type === "percent" ? `(${discValue}%)` : ""}
                  </dt>
                  <dd className="tabular-nums text-emerald-700">
                    −{money(priceMinor - finalMinor, cur)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-3 border-t border-brand/20 pt-1.5 font-bold">
                <dt>Customer pays</dt>
                <dd className="tabular-nums">{money(finalMinor, cur)}</dd>
              </div>
            </dl>
          </Card>
        </aside>
      </div>

      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-3 sm:px-6 lg:left-[296px] lg:pr-10"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <div className="pointer-events-auto mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 rounded-xl border border-line/70 bg-surface/95 px-4 py-3 shadow-xl backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
              <IconEdit size={18} />
            </span>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-bold">
                {isNew ? "New website" : f.name || "Edit website"}
              </p>
              <p className="truncate text-xs text-mute">
                {isNew
                  ? "Not saved yet"
                  : "Remember to save before leaving this page"}
              </p>
            </div>
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            <Button
              variant="secondary"
              className="flex-1 sm:flex-none"
              onClick={() => nav("/admin/websites")}
            >
              <IconArrowLeft size={16} /> Cancel
            </Button>
            <Button
              className="flex-1 sm:flex-none"
              onClick={() => setConfirmSave(true)}
              loading={busy}
            >
              <IconCheck size={16} />{" "}
              {isNew ? "Create website" : "Save changes"}
            </Button>
          </div>
        </div>
      </div>
      <ConfirmModal
        open={confirmSave}
        title={isNew ? "Create website?" : "Save website changes?"}
        message={
          isNew
            ? `Create “${f.name || "Untitled website"}” as ${f.status}? Selected images will be uploaded with it.`
            : `Save changes to “${f.name || "this website"}”?`
        }
        confirmLabel={isNew ? "Create website" : "Save changes"}
        loading={busy}
        onCancel={() => setConfirmSave(false)}
        onConfirm={save}
      />
    </div>
  );
}
