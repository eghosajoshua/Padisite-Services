/**
 * Definitions for categories, hosting plans, domain plans and coupons pages.
 */
import ResourcePage, { Field } from "./ResourcePage";
import { Badge } from "../../components/ui";
import { api } from "../../api/client";
import { fromMinor, money, toMinor, fmtDate } from "../../lib/format";
import { useSettings } from "../../context/SettingsContext";

const active = (r: any) => (
  <Badge tone={r.is_active ? "green" : "gray"}>
    {r.is_active ? "Active" : "Disabled"}
  </Badge>
);
const useCur = () => useSettings().base_currency ?? "USD";

export function Categories() {
  const fields: Field[] = [
    { key: "name", label: "Name", type: "text", required: true },
    {
      key: "slug",
      label: "Slug",
      type: "text",
      hint: "Used in the URL. Leave blank to generate from the name.",
    },
    { key: "description", label: "Description", type: "textarea" },
    {
      key: "is_active",
      label: "Enabled",
      type: "checkbox",
      defaultValue: true,
    },
  ];
  return (
    <ResourcePage
      title="Categories"
      singular="Category"
      endpoint="/admin/categories"
      fields={fields}
      imageEndpoint={(id) => `/admin/categories/${id}/image`}
      intro="Drag categories to change their order in the storefront. Deleting or disabling a category never deletes its websites."
      sortable
      onReorder={(rows) =>
        api("/admin/categories/order", {
          method: "PUT",
          body: { ids: rows.map((row) => row.id) },
        })
      }
      columns={[
        {
          label: "Name",
          render: (r) => <span className="font-semibold">{r.name}</span>,
        },
        { label: "Slug", render: (r) => r.slug },
        { label: "Websites", render: (r) => r.template_count },
        { label: "Status", render: active },
      ]}
    />
  );
}

export function HostingPlans() {
  const cur = useCur();
  const fields: Field[] = [
    { key: "name", label: "Name", type: "text", required: true },
    { key: "price", label: "Price", type: "money", required: true },
    {
      key: "is_active",
      label: "Available",
      type: "checkbox",
      defaultValue: true,
    },
  ];
  return (
    <ResourcePage
      title="Hosting plans"
      singular="Hosting plan"
      endpoint="/admin/hosting-plans"
      fields={fields}
      intro="Plan names describe their duration. Customers can order hosting on its own or add a plan to a website. Manage provisioning and renewal days from Hosting."
      toForm={(row) => ({
        name: row.name,
        price: fromMinor(row.price),
        is_active: !!row.is_active,
      })}
      sortable
      onReorder={(rows) =>
        api("/admin/hosting-plans/order", {
          method: "PUT",
          body: { ids: rows.map((row) => row.id) },
        })
      }
      columns={[
        {
          label: "Name",
          render: (r) => <span className="font-semibold">{r.name}</span>,
        },
        { label: "Price", render: (r) => money(r.price, cur) },
        { label: "Status", render: active },
      ]}
    />
  );
}

export function DomainPlans() {
  const cur = useCur();
  const fields: Field[] = [
    {
      key: "tld",
      label: "Domain extension",
      type: "text",
      required: true,
      hint: "Include the dot, for example .com or .co.uk.",
    },
    { key: "price", label: "Price", type: "money", required: true },
    {
      key: "is_active",
      label: "Available",
      type: "checkbox",
      defaultValue: true,
    },
  ];
  return (
    <ResourcePage
      title="Domains"
      singular="Domain extension"
      endpoint="/admin/domain-plans"
      fields={fields}
      intro="Manage the extensions and prices customers can order. Domain names are confirmed with customers after purchase."
      toForm={(row) => ({
        tld: row.tld,
        price: fromMinor(row.price),
        is_active: !!row.is_active,
      })}
      columns={[
        {
          label: "Extension",
          render: (row) => <span className="font-semibold">{row.tld}</span>,
        },
        { label: "Price", render: (row) => money(row.price, cur) },
        { label: "Status", render: active },
      ]}
    />
  );
}

export function Coupons() {
  const cur = useCur();
  const fields: Field[] = [
    {
      key: "code",
      label: "Code",
      type: "text",
      required: true,
      hint: "Letters, numbers, - or _. Not case sensitive.",
    },
    {
      key: "type",
      label: "Discount type",
      type: "select",
      defaultValue: "percent",
      options: [
        { value: "percent", label: "Percentage" },
        { value: "fixed", label: "Fixed amount" },
      ],
    },
    {
      key: "value",
      label: "Value (% or amount)",
      type: "text",
      required: true,
      hint: "Percentage: 10 means 10%. Fixed: 5.00 means 5.00 off.",
    },
    {
      key: "min_amount",
      label: "Minimum order amount",
      type: "money",
      defaultValue: "0",
    },
    {
      key: "max_uses",
      label: "Total uses allowed",
      type: "number",
      nullable: true,
      hint: "Blank for unlimited.",
    },
    {
      key: "per_user_limit",
      label: "Uses per customer",
      type: "number",
      nullable: true,
    },
    { key: "starts_at", label: "Starts", type: "datetime" },
    { key: "expires_at", label: "Expires", type: "datetime" },
    { key: "is_active", label: "Active", type: "checkbox", defaultValue: true },
  ];
  return (
    <ResourcePage
      title="Coupons"
      singular="Coupon"
      endpoint="/admin/coupons"
      fields={fields}
      toForm={(r) => ({
        code: r.code,
        type: r.type,
        value: r.type === "fixed" ? fromMinor(r.value) : String(r.value),
        min_amount: fromMinor(r.min_amount),
        max_uses: r.max_uses ?? "",
        per_user_limit: r.per_user_limit ?? "",
        starts_at: r.starts_at
          ? new Date(
              new Date(r.starts_at).getTime() -
                new Date(r.starts_at).getTimezoneOffset() * 60000,
            )
              .toISOString()
              .slice(0, 16)
          : "",
        expires_at: r.expires_at
          ? new Date(
              new Date(r.expires_at).getTime() -
                new Date(r.expires_at).getTimezoneOffset() * 60000,
            )
              .toISOString()
              .slice(0, 16)
          : "",
        is_active: !!r.is_active,
      })}
      toPayload={(form, base) => ({
        ...base,
        value:
          form.type === "fixed"
            ? toMinor(form.value)
            : Math.round(Number(form.value)),
      })}
      columns={[
        {
          label: "Code",
          render: (r) => (
            <span className="font-mono font-semibold">{r.code}</span>
          ),
        },
        {
          label: "Discount",
          render: (r) =>
            r.type === "percent" ? `${r.value}%` : money(r.value, cur),
        },
        {
          label: "Used",
          render: (r) =>
            `${r.used_count}${r.max_uses ? ` / ${r.max_uses}` : ""}`,
        },
        { label: "Expires", render: (r) => fmtDate(r.expires_at) },
        { label: "Status", render: active },
      ]}
    />
  );
}
