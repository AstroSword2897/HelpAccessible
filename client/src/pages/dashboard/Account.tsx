import { useState, useEffect } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { User, Key, Users, Loader2 } from "lucide-react";

export default function Account() {
  const { user, children, refetch, logout } = useAuth();
  const { toast } = useToast();
  const [name, setName] = useState(user?.name ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newChildName, setNewChildName] = useState("");
  const [updatingName, setUpdatingName] = useState(false);

  useEffect(() => {
    if (user?.name != null) setName(user.name);
  }, [user?.name]);
  const [changingPassword, setChangingPassword] = useState(false);
  const [addingChild, setAddingChild] = useState(false);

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
      toast({ title: "Profile updated", description: "Your name has been saved." });
    } catch (err) {
      toast({ title: "Error", description: err instanceof Error ? err.message : "Update failed", variant: "destructive" });
    } finally {
      setUpdatingName(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword || newPassword.length < 8) return;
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
      toast({ title: "Password updated", description: "You can now sign in with your new password." });
    } catch (err) {
      toast({ title: "Error", description: err instanceof Error ? err.message : "Change password failed", variant: "destructive" });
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
      setNewChildName("");
      await refetch();
      toast({ title: "Child added", description: `${newChildName.trim()} has been added to your account.` });
    } catch (err) {
      toast({ title: "Error", description: err instanceof Error ? err.message : "Failed to add child", variant: "destructive" });
    } finally {
      setAddingChild(false);
    }
  };

  const handleSignOut = () => {
    logout.mutate(undefined, { onSuccess: () => { window.location.href = "/"; } });
  };

  return (
    <DashboardLayout>
      <div className="space-y-8 max-w-2xl">
        <h1 className="text-2xl font-display font-bold text-foreground">Account management</h1>

        {/* Profile */}
        <section className="rounded-2xl border bg-card p-6 shadow-sm">
          <h2 className="flex items-center gap-2 font-display font-semibold text-lg mb-4">
            <User className="w-5 h-5" /> Profile
          </h2>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-muted-foreground mb-1">Email</label>
              <p className="text-foreground font-medium">{user?.email}</p>
            </div>
            <form onSubmit={handleUpdateName} className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[200px]">
                <label htmlFor="account-name" className="block text-sm font-medium mb-1">Display name</label>
                <input
                  id="account-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border-2 border-border bg-background px-4 py-2"
                />
              </div>
              <button
                type="submit"
                disabled={updatingName || name === (user?.name ?? "")}
                className="px-4 py-2 rounded-xl font-medium bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {updatingName ? <Loader2 className="w-4 h-4 animate-spin inline" /> : "Save"}
              </button>
            </form>
          </div>
        </section>

        {/* Change password */}
        <section className="rounded-2xl border bg-card p-6 shadow-sm">
          <h2 className="flex items-center gap-2 font-display font-semibold text-lg mb-4">
            <Key className="w-5 h-5" /> Change password
          </h2>
          <form onSubmit={handleChangePassword} className="space-y-4">
            <div>
              <label htmlFor="current-password" className="block text-sm font-medium mb-1">Current password</label>
              <input
                id="current-password"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                className="w-full rounded-xl border-2 border-border bg-background px-4 py-2"
              />
            </div>
            <div>
              <label htmlFor="new-password" className="block text-sm font-medium mb-1">New password (min 8 characters)</label>
              <input
                id="new-password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={8}
                className="w-full rounded-xl border-2 border-border bg-background px-4 py-2"
              />
            </div>
            <button
              type="submit"
              disabled={changingPassword || !currentPassword || newPassword.length < 8}
              className="px-4 py-2 rounded-xl font-medium bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {changingPassword ? <Loader2 className="w-4 h-4 animate-spin inline" /> : "Change password"}
            </button>
          </form>
        </section>

        {/* Children */}
        <section className="rounded-2xl border bg-card p-6 shadow-sm">
          <h2 className="flex items-center gap-2 font-display font-semibold text-lg mb-4">
            <Users className="w-5 h-5" /> Children
          </h2>
          <ul className="space-y-2 mb-4">
            {children.length === 0 ? (
              <li className="text-muted-foreground text-sm">No children added yet. Add one below.</li>
            ) : (
              children.map((c) => (
                <li key={c.id} className="flex items-center gap-2 py-2 px-3 rounded-lg bg-muted/50">
                  <span className="font-medium">{c.name}</span>
                  <span className="text-muted-foreground text-sm">(ID: {c.id})</span>
                </li>
              ))
            )}
          </ul>
          <form onSubmit={handleAddChild} className="flex flex-wrap gap-3">
            <input
              type="text"
              value={newChildName}
              onChange={(e) => setNewChildName(e.target.value)}
              placeholder="Child's name"
              className="flex-1 min-w-[140px] rounded-xl border-2 border-border bg-background px-4 py-2"
            />
            <button
              type="submit"
              disabled={addingChild || !newChildName.trim()}
              className="px-4 py-2 rounded-xl font-medium bg-accent text-accent-foreground hover:bg-accent/90 disabled:opacity-50"
            >
              {addingChild ? <Loader2 className="w-4 h-4 animate-spin inline" /> : "Add child"}
            </button>
          </form>
        </section>

        {/* Sign out */}
        <div className="pt-4">
          <button
            type="button"
            onClick={handleSignOut}
            className="px-6 py-3 rounded-xl font-medium border-2 border-destructive text-destructive hover:bg-destructive/10"
          >
            Sign out
          </button>
        </div>
      </div>
    </DashboardLayout>
  );
}
