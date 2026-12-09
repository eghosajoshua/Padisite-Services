/**
 * Admin site-wide discount settings.
 */
import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Input,
  Select,
  Skeleton,
} from "../../components/ui";
import { api, ApiError } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { useToast } from "../../context/ToastContext";
import { fromMinor, toMinor } from "../../lib/format";

export default function AdminDiscounts() {
  const { data, loading, error, reload } = useFetch<any>("/admin/settings");
  const toast = useToast();
  const [enabled, setEnabled] = useState(false);
  const [discountType, setDiscountType] = useState("percent");
  const [value, setValue] = useState("10");
  const [saveError, setSaveError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!data) return;
    setEnabled(data.values.general_discount_enabled === true);
    const type = data.values.general_discount_type || "percent";
    setDiscountType(type);
    setValue(
      type === "fixed"
        ? fromMinor(data.values.general_discount_amount ?? 0)
        : String(data.values.general_discount_percent || 10),
    );
  }, [data]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setSaveError(null);
    try {
      await api("/admin/settings", {
        method: "PUT",
        body: {
          general_discount_enabled: enabled,
          general_discount_type: discountType,
          ...(discountType === "fixed"
            ? { general_discount_amount: toMinor(value) }
            : { general_discount_percent: Number(value) }),
        },
      });
      toast("success", "General discount saved");
      reload();
    } catch (e) {
      setSaveError(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <Skeleton className="h-72" />;
  if (error) return <Alert>{error.message}</Alert>;

  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm font-semibold text-brand">
          Catalog &amp; settings
        </p>
        <h1 className="mt-1 text-2xl font-bold">Discounts</h1>
      </header>

      {saveError && <Alert>{saveError.message}</Alert>}

      <Card>
        <form className="space-y-5" onSubmit={save}>
          <div>
            <h2 className="text-lg font-semibold">General website discount</h2>
            <p className="mt-1 text-sm text-mute">
              Applies to website development prices without an individual
              discount. A website-specific discount takes priority; setting it
              to 0 opts that website out.
            </p>
          </div>

          <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
            <input
              type="checkbox"
              className="h-5 w-5 accent-brand shrink-0"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
            />
            Enable general discount
          </label>

          <div className="grid max-w-xl gap-4 sm:grid-cols-2">
            <Select
              label="Discount type"
              value={discountType}
              disabled={!enabled}
              onChange={(event) => setDiscountType(event.target.value)}
            >
              <option value="percent">Percentage</option>
              <option value="fixed">Fixed amount</option>
            </Select>
            <Input
              label={
                discountType === "fixed" ? "Amount off" : "Discount percentage"
              }
              type="number"
              min={discountType === "fixed" ? "0.01" : "1"}
              max={discountType === "fixed" ? undefined : "100"}
              step={discountType === "fixed" ? "0.01" : "1"}
              required
              disabled={!enabled}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              hint={
                discountType === "fixed"
                  ? "Amount is deducted from the website development price. Discounted prices stay at least $0.99."
                  : "Discounted prices stay at least $0.99. Turn the discount off at any time without losing its value."
              }
            />
          </div>

          <Button type="submit" loading={busy}>
            Save discount
          </Button>
        </form>
      </Card>
    </div>
  );
}
