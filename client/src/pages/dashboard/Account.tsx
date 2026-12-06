import { useState, useEffect } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { User, Key, Users, Loader2, LogOut, Mail } from "lucide-react";
import { useActiveChild } from "@/hooks/use-active-child";
import { DeleteAccountSection } from "@/components/account/DeleteAccountSection";
import { passwordMeetsPolicy, PASSWORD_POLICY_HINT, PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from "@shared/passwordPolicy";

export default function Account() {
  const { user, children, refetch, logout } = useAuth();
  const { activeChildId } = useActiveChild();
  const { toast } = useToast();
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviting, setInviting] = useState(false);
  const [name, setName] = useState(user?.name ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newChildName, setNewChildName] = useState("");
  const [updatingName, setUpdatingName] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [addingChild, setAddingChild] = useState(false);

  useEffect(() => {
    if (user?.name != null) setName(user.name);
  }, [user?.name]);

  const handleUpdateName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setUpdatingName(true);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name: name.trim() }),
      });
      if (!res.ok) throw new Error((await res.json()).message ?? "Update failed");
      await refetch();
      toast({ title: "Saved", description: "Your display name has been updated." });
    } catch (err) {
      toast({
        title: "Couldn’t save",
        description: err instanceof Error ? err.message : "Update failed",
        variant: "destructive",
      });
    } finally {
      setUpdatingName(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !passwordMeetsPolicy(newPassword)) return;
    setChangingPassword(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (!res.ok) throw new Error((await res.json()).message ?? "Change password failed");
      setCurrentPassword("");
      setNewPassword("");
      toast({
        title: "Password updated",
        description: "Use your new password the next time you sign in.",
      });
    } catch (err) {
      toast({
        title: "Couldn’t change password",
        description: err instanceof Error ? err.message : "Change password failed",
        variant: "destructive",
      });
    } finally {
      setChangingPassword(false);
    }
  };

  const handleAddChild = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChildName.trim()) return;
    setAddingChild(true);
    try {
      const res = await fetch("/api/children", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name: newChildName.trim() }),
      });
      if (!res.ok) throw new Error((await res.json()).message ?? "Failed to add child");
      const addedName = newChildName.trim();
      setNewChildName("");
      await refetch();
      toast({
        title: "Child added",
        description: `${addedName} now has a profile. You can set up their tablet and assessments in Configuration.`,
      });
    } catch (err) {
      toast({
        title: "Couldn’t add child",
        description: err instanceof Error ? err.message : "Failed to add child",
        variant: "destructive",
      });
    } finally {
      setAddingChild(false);
    }
  };

  const handleSignOut = () => {
    logout.mutate(undefined, {
      onSuccess: () => {
        window.location.href = "/";
      },
    });
  };

  return (
    <DashboardLayout>
      <div className="space-y-8 max-w-2xl">
        <div>
          <h1 className="text-2xl font-display font-bold text-foreground">
            Your account
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Manage your profile, password, and the children you’re caring for. Changes save here and apply across the app.
          </p>
        </div>

        {/* Profile */}
        <section
          className="rounded-2xl border bg-card p-6 shadow-sm"
          aria-labelledby="profile-heading"
        >
          <h2
            id="profile-heading"
            className="flex items-center gap-2 font-display font-semibold text-lg text-foreground mb-1"
          >
            <User className="w-5 h-5 text-muted-foreground" aria-hidden /> Profile
          </h2>
          <p className="text-sm text-muted-foreground mb-4">
            Your email is used to sign in and can’t be changed here. The display name is what we show in the app.
          </p>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-muted-foreground mb-0.5">
                Email (sign-in)
              </label>
              <p className="text-foreground font-medium">{user?.email}</p>
            </div>
            <form onSubmit={handleUpdateName} className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[200px]">
                <label htmlFor="account-name" className="block text-sm font-medium text-foreground mb-1">
                  Display name
                </label>
                <input
                  id="account-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Parent or your first name"
                  className="w-full rounded-xl border-2 border-border bg-background px-4 py-2 placeholder:text-muted-foreground/60"
                />
              </div>
              <button
                type="submit"
                disabled={updatingName || !name.trim() || name === (user?.name ?? "")}
                className="px-4 py-2 rounded-xl font-medium bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {updatingName ? (
                  <Loader2 className="w-4 h-4 animate-spin inline" aria-hidden />
                ) : (
                  "Save"
                )}
              </button>
            </form>
          </div>
        </section>

        {/* Change password */}
        <section
          className="rounded-2xl border bg-card p-6 shadow-sm"
          aria-labelledby="password-heading"
        >
          <h2
            id="password-heading"
            className="flex items-center gap-2 font-display font-semibold text-lg text-foreground mb-1"
          >
            <Key className="w-5 h-5 text-muted-foreground" aria-hidden /> Change password
          </h2>
          <p className="text-sm text-muted-foreground mb-4">
            Enter your current password, then choose a new one. Use at least 8 characters. You’ll sign in with the new password next time.
          </p>
          <form onSubmit={handleChangePassword} className="space-y-4">
            <div>
              <label htmlFor="current-password" className="block text-sm font-medium text-foreground mb-1">
                Current password
              </label>
              <input
                id="current-password"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                autoComplete="current-password"
                placeholder="Enter current password"
                className="w-full rounded-xl border-2 border-border bg-background px-4 py-2 placeholder:text-muted-foreground/60"
              />
            </div>
            <div>
              <label htmlFor="new-password" className="block text-sm font-medium text-foreground mb-1">
                New password
              </label>
              <input
                id="new-password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={PASSWORD_MIN_LENGTH}
                maxLength={PASSWORD_MAX_LENGTH}
                autoComplete="new-password"
                placeholder={PASSWORD_POLICY_HINT}
                className="w-full rounded-xl border-2 border-border bg-background px-4 py-2 placeholder:text-muted-foreground/60"
              />
              <p className="mt-1 text-xs text-muted-foreground">{PASSWORD_POLICY_HINT}</p>
            </div>
            <button
              type="submit"
              disabled={changingPassword || !currentPassword || !passwordMeetsPolicy(newPassword)}
              className="px-4 py-2 rounded-xl font-medium bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {changingPassword ? (
                <Loader2 className="w-4 h-4 animate-spin inline" aria-hidden />
              ) : (
                "Change password"
              )}
            </button>
          </form>
        </section>

        {/* Children */}
        <section
          className="rounded-2xl border bg-card p-6 shadow-sm"
          aria-labelledby="children-heading"
        >
          <h2
            id="children-heading"
            className="flex items-center gap-2 font-display font-semibold text-lg text-foreground mb-1"
          >
            <Users className="w-5 h-5 text-muted-foreground" aria-hidden /> Children you’re supporting
          </h2>
          <p className="sr-only">
            Each child has their own profile: tablet settings, skill assessments, and activity logs. Add a child here, then customize their experience in Configuration.
          </p>
          <ul className="space-y-2 mb-4" role="list">
            {children.length === 0 ? (
              <li className="text-muted-foreground text-sm py-2">
                No children yet. Add one below to get started.
              </li>
            ) : (
              children.map((c) => (
                <li
                  key={c.id}
                  className="flex items-center gap-2 py-2 px-3 rounded-lg bg-muted/50 text-foreground"
                >
                  <span className="font-medium">{c.name}</span>
                </li>
              ))
            )}
          </ul>
          <form onSubmit={handleAddChild} className="flex flex-wrap gap-3">
            <div className="flex-1 min-w-[140px]">
              <label htmlFor="new-child-name" className="sr-only">
                Child’s name
              </label>
              <input
                id="new-child-name"
                type="text"
                value={newChildName}
                onChange={(e) => setNewChildName(e.target.value)}
                placeholder="Child’s name"
                className="w-full rounded-xl border-2 border-border bg-background px-4 py-2 placeholder:text-muted-foreground/60"
              />
            </div>
            <button
              type="submit"
              disabled={addingChild || !newChildName.trim()}
              className="px-4 py-2 rounded-xl font-medium bg-accent text-accent-foreground hover:bg-accent/90 disabled:opacity-50"
            >
              {addingChild ? (
                <Loader2 className="w-4 h-4 animate-spin inline" aria-hidden />
              ) : (
                "Add child"
              )}
            </button>
          </form>
        </section>

        {/* Therapist team */}
        <section className="rounded-2xl border border-border/50 bg-card p-6 shadow-sm mb-8">
          <h2 className="text-lg font-semibold flex items-center gap-2 mb-2">
            <Mail className="w-5 h-5 text-primary" aria-hidden />
            Team — invite therapist
          </h2>
          <p className="text-sm text-muted-foreground mb-4">
            Therapists get read-only access to one child&apos;s trends, care plan, and exports. They cannot edit data or
            trigger SOS on your behalf.
          </p>
          <form
            className="flex flex-wrap gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!inviteEmail.trim() || activeChildId == null) return;
              setInviting(true);
              try {
                const res = await fetch("/api/therapist/invites", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  credentials: "include",
                  body: JSON.stringify({ childId: activeChildId, email: inviteEmail.trim() }),
                });
                const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
                if (!res.ok) throw new Error(json.error?.message ?? "Invite failed");
                setInviteEmail("");
                toast({ title: "Invite sent", description: "The therapist will receive an email with a secure link." });
              } catch (err) {
                toast({
                  title: "Could not send invite",
                  description: err instanceof Error ? err.message : "Invite failed",
                  variant: "destructive",
                });
              } finally {
                setInviting(false);
              }
            }}
          >
            <input
              type="email"
              required
              placeholder="therapist@clinic.org"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              className="flex-1 min-w-[200px] rounded-xl border-2 border-border bg-background px-4 py-2"
              disabled={activeChildId == null}
            />
            <button
              type="submit"
              disabled={inviting || activeChildId == null}
              className="px-4 py-2 rounded-xl font-medium bg-primary text-primary-foreground disabled:opacity-50"
            >
              {inviting ? <Loader2 className="w-4 h-4 animate-spin inline" /> : "Send invite"}
            </button>
          </form>
          {activeChildId == null && (
            <p className="text-xs text-muted-foreground mt-2">Select a child on the dashboard first.</p>
          )}
        </section>

        <DeleteAccountSection role={user?.role === "therapist" ? "therapist" : "caregiver"} />

        {/* Sign out */}
        <div className="pt-2">
          <p className="text-sm text-muted-foreground mb-3">
            Sign out of this device. You can sign back in anytime with your email and password.
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-medium border-2 border-destructive text-destructive hover:bg-destructive/10 transition-colors"
          >
            <LogOut className="w-4 h-4" aria-hidden /> Sign out
          </button>
        </div>
      </div>
    </DashboardLayout>
  );
}
