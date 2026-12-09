/**
 * Delete button with the grace-period countdown rules for records that can only be removed for a
 * limited time.
 */
import { IconTrash } from "./icons";
import { Button } from "./ui";
import { fmtDate } from "../lib/format";

/** Hosting / domain records that can only be deleted after 30 days of inactivity. */
export type Deletable = {
  status: string;
  deletable: boolean;
  deletable_on?: string | null;
  deletable_in_days?: number | null;
};

/** Days left before the record unlocks. Falls back to the date when the API did not send a day count. */
function daysLeft(r: Deletable): number | null {
  if (r.deletable_in_days != null) return r.deletable_in_days;
  if (!r.deletable_on) return null;
  return Math.max(0, Math.ceil((Date.parse(r.deletable_on) - Date.now()) / 86_400_000));
}

/**
 * Delete button for a record with a 30-day inactivity rule. While locked it says why on the button itself
 * ("12 days left" / "Active"), because tooltips never show on disabled buttons and are invisible on touch screens.
 */
export function DeleteButton({
  record,
  onClick,
}: {
  record: Deletable;
  onClick: () => void;
}) {
  const days = daysLeft(record);
  let hint = "Delete this record";
  let text = "Delete";
  if (!record.deletable) {
    if (record.status === "active") {
      hint = "Active records can't be deleted. Change the status first; deletion unlocks 30 days after it becomes inactive.";
      text = "Delete · locked";
    } else if (days != null) {
      hint = `Can be deleted from ${fmtDate(record.deletable_on)} (30 days after it became inactive).`;
      text = days <= 1 ? "Delete · 1 day left" : `Delete · ${days} days left`;
    } else {
      hint = "This record isn't old enough to delete yet.";
      text = "Delete · locked";
    }
  }
  return (
    <span title={hint} className="inline-block">
      <Button
        variant="dangerSoft"
        className="!min-h-9 px-3"
        disabled={!record.deletable}
        aria-label={`${text}. ${hint}`}
        onClick={onClick}
      >
        <IconTrash size={16} /> {text}
      </Button>
    </span>
  );
}
