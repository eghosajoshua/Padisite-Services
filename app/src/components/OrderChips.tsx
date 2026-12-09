import { Badge } from "./ui";

export type DevelopmentRequestSource =
  | "website"
  | "marketplace"
  | "custom"
  | "invoice";

export function SourceBadge({ source }: { source: DevelopmentRequestSource }) {
  return (
    <Badge tone={source === "website" ? "gray" : "brand"}>
      {source === "website" || source === "marketplace"
        ? "Website Style"
        : source === "custom"
          ? "Custom Website"
          : "Invoice"}
    </Badge>
  );
}
