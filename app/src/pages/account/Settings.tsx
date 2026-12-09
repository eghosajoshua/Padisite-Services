/**
 * Customer profile, email change and password change.
 */
import * as I from "../../components/icons";
import { FormEvent, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Input,
  PageTitle,
} from "../../components/ui";
import { useAuth, User } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { api, ApiError } from "../../api/client";
import { fieldErr } from "../auth/AuthShell";

export default function AccountSettings() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [profile, setProfile] = useState({
    name: user?.name ?? "",
    phone: user?.phone ?? "",
  });
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "" });
  const [pErr, setPErr] = useState<ApiError | null>(null);
  const [wErr, setWErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState<"p" | "w" | "e" | null>(null);
  const [mail, setMail] = useState({ newEmail: "", currentPassword: "" });
  const [eErr, setEErr] = useState<ApiError | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function saveEmail(e: FormEvent) {
    e.preventDefault();
    setBusy("e");
    setEErr(null);
    try {
      await api("/account/change-email", {
        method: "POST",
        body: {
          newEmail: mail.newEmail,
          ...(user?.hasPassword ? { currentPassword: mail.currentPassword } : {}),
        },
      });
      setSentTo(mail.newEmail.trim().toLowerCase());
      setMail({ newEmail: "", currentPassword: "" });
    } catch (x) {
      setEErr(x as ApiError);
    } finally {
      setBusy(null);
    }
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setBusy("p");
    setPErr(null);
    try {
      const r = await api<{ user: User }>("/account/profile", {
        method: "PATCH",
        body: profile,
      });
      setUser(r.user);
      toast("success", "Profile saved");
    } catch (x) {
      setPErr(x as ApiError);
    } finally {
      setBusy(null);
    }
  }
  async function savePassword(e: FormEvent) {
    e.preventDefault();
    setBusy("w");
    setWErr(null);
    try {
      await api("/account/change-password", { method: "POST", body: pw });
      setPw({ currentPassword: "", newPassword: "" });
      toast("success", "Password changed");
    } catch (x) {
      setWErr(x as ApiError);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageTitle icon={<I.IconUser size={22} />} sub="Your profile, email address and password.">Account settings</PageTitle>
      <Card>
        <h2 className="mb-4 text-lg font-semibold">Profile</h2>
        <form
          onSubmit={saveProfile}
          className="grid gap-4 sm:grid-cols-2"
          noValidate
        >
          {pErr && !pErr.fields && (
            <div className="sm:col-span-2">
              <Alert>{pErr.message}</Alert>
            </div>
          )}
          <Input
            label="Full name"
            value={profile.name}
            onChange={(e) => setProfile({ ...profile, name: e.target.value })}
            error={fieldErr(pErr, "name")}
          />
          <Input
            label="Phone (optional)"
            value={profile.phone}
            onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
            error={fieldErr(pErr, "phone")}
          />
          <div className="sm:col-span-2">
            <Button type="submit" loading={busy === "p"}>
              Save changes
            </Button>
          </div>
        </form>
      </Card>
      <Card>
        <h2 className="text-lg font-semibold">Email address</h2>
        <p className="mb-4 mt-1 text-sm text-mute">
          Signed in as <b className="text-ink">{user?.email}</b>. To change it, we send a confirmation link to
          the new address. Your purchases and projects stay on your account, and nothing changes until you
          confirm.
        </p>
        {sentTo && (
          <div className="mb-4">
            <Alert kind="success">
              We sent a confirmation link to <b>{sentTo}</b>. It expires in 24 hours. Check your spam folder if
              you don't see it.
            </Alert>
          </div>
        )}
        <form onSubmit={saveEmail} className="grid gap-4 sm:grid-cols-2" noValidate>
          {eErr && !eErr.fields && (
            <div className="sm:col-span-2">
              <Alert>{eErr.message}</Alert>
            </div>
          )}
          <Input
            label="New email address"
            type="email"
            autoComplete="email"
            value={mail.newEmail}
            onChange={(e) => setMail({ ...mail, newEmail: e.target.value })}
            error={fieldErr(eErr, "newEmail")}
          />
          {user?.hasPassword && (
            <Input
              label="Current password"
              type="password"
              autoComplete="current-password"
              value={mail.currentPassword}
              onChange={(e) => setMail({ ...mail, currentPassword: e.target.value })}
              hint="Needed to confirm it's you."
            />
          )}
          <div className="sm:col-span-2">
            <Button type="submit" loading={busy === "e"} disabled={!mail.newEmail.trim()}>
              Send confirmation link
            </Button>
          </div>
        </form>
      </Card>
      <Card>
        <h2 className="mb-4 text-lg font-semibold">Change password</h2>
        <form
          onSubmit={savePassword}
          className="grid gap-4 sm:grid-cols-2"
          noValidate
        >
          {wErr && !wErr.fields && (
            <div className="sm:col-span-2">
              <Alert>{wErr.message}</Alert>
            </div>
          )}
          <Input
            label="Current password"
            type="password"
            autoComplete="current-password"
            value={pw.currentPassword}
            onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })}
          />
          <Input
            label="New password"
            type="password"
            autoComplete="new-password"
            value={pw.newPassword}
            onChange={(e) => setPw({ ...pw, newPassword: e.target.value })}
            minLength={8}
            hint="At least 8 characters."
            error={fieldErr(wErr, "newPassword")}
          />
          <div className="sm:col-span-2">
            <Button type="submit" loading={busy === "w"}>
              Change password
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
