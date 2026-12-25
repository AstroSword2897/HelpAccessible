import { type ReactNode, useState } from "react";
import { MedicalNotice } from "@/components/legal/MedicalNotice";
import { Link, useLocation } from "wouter";
import {
  LayoutDashboard,
  BarChart3,
  FileCheck,
  SlidersHorizontal,
  TabletSmartphone,
  Menu,
  X,
  UserCircle,
  Stethoscope,
  AudioLines,
  Gamepad2,
  TrendingUp,
  ClipboardList,
} from "lucide-react";
import { AppLogoWordmark } from "@/components/AppLogo";
import { isLearnAndPlayUiEnabled } from "@/lib/learn-and-play/featureFlag";

interface DashboardLayoutProps {
  children: ReactNode;
}

/** Exported for unit tests — nested Learn & Play routes must stay highlighted. */
export function isNavActive(location: string, path: string): boolean {
  if (path === "/dashboard") return location === "/dashboard";
  return location === path || location.startsWith(`${path}/`);
}

export function DashboardLayout({ children }: DashboardLayoutProps) {
  const [location] = useLocation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // 3.10: Playtime is off in V1; no entry point to it is shown when its flag is off.
  const learnAndPlayEnabled = isLearnAndPlayUiEnabled();

  const navItems = [
    { name: "Overview", path: "/dashboard", icon: LayoutDashboard },
    // NAV-1 (owner, 2026-12-24): ABC entries drive suggestions, so the log is reachable before any assessment.
    { name: "ABC quick log", path: "/dashboard/abc-log", icon: ClipboardList },
    ...(learnAndPlayEnabled
      ? [{ name: "Learn & Play", path: "/dashboard/learn-and-play", icon: Gamepad2 }]
      : []),
    { name: "Analytics", path: "/dashboard/analytics", icon: BarChart3 },
    { name: "Voice Analytics", path: "/dashboard/voice-analytics", icon: AudioLines },
    // Owner decision 2026-10-27: caregivers see their child's progress; the engine view stays at /dashboard/adaptive.
    { name: "Progress", path: "/dashboard/progress", icon: TrendingUp },
    { name: "Skill Assessment", path: "/assessment", icon: FileCheck },
    { name: "Configuration", path: "/dashboard/config", icon: SlidersHorizontal },
    { name: "Care guidance", path: "/dashboard/diagnose", icon: Stethoscope },
    { name: "Account", path: "/dashboard/account", icon: UserCircle },
  ];

  return (
    <div className="min-h-screen flex">
      <aside className="hidden md:flex w-64 flex-col bg-card border-r shadow-sm z-10">
        <div className="p-6 border-b">
          <Link href="/" className="flex items-center gap-2 cursor-pointer">
            <AppLogoWordmark size="md" wordClassName="text-xl" />
          </Link>
        </div>
        <nav className="flex-1 p-4 space-y-2">
          {navItems.map((item) => {
            const isActive = isNavActive(location, item.path);
            return (
              <Link
                key={item.path}
                href={item.path}
                className={`
                  flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200
                  ${
                    isActive
                      ? "bg-primary/10 text-primary font-semibold"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }
                `}
              >
                <item.icon className={`w-5 h-5 ${isActive ? "text-primary" : ""}`} />
                {item.name}
              </Link>
            );
          })}
        </nav>
        <div className="p-4 border-t space-y-2">
          {learnAndPlayEnabled && (
            <Link
              href="/child?mode=games"
              className="flex items-center gap-3 px-4 py-3 rounded-xl bg-primary/10 text-primary font-semibold shadow-sm hover:bg-primary/15 transition-all"
            >
              <Gamepad2 className="w-5 h-5" />
              Launch Play
            </Link>
          )}
          <Link
            href="/child"
            className="flex items-center gap-3 px-4 py-3 rounded-xl bg-accent text-accent-foreground font-semibold shadow-sm hover:bg-accent/90 transition-all hover:-translate-y-0.5"
          >
            <TabletSmartphone className="w-5 h-5" />
            Launch Tablet
          </Link>
        </div>
      </aside>

      <div className="md:hidden fixed top-0 left-0 right-0 h-16 bg-card border-b flex items-center justify-between px-4 z-50">
        <Link href="/" className="font-display font-bold text-lg flex items-center gap-2">
          <AppLogoWordmark size="sm" wordClassName="text-lg" />
        </Link>
        <button onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)} className="p-2">
          {isMobileMenuOpen ? <X /> : <Menu />}
        </button>
      </div>

      {isMobileMenuOpen && (
        <div className="md:hidden fixed inset-0 top-16 bg-background z-40 p-4 overflow-auto">
          <nav className="space-y-2">
            {navItems.map((item) => (
              <Link
                key={item.path}
                href={item.path}
                onClick={() => setIsMobileMenuOpen(false)}
                className={`
                  flex items-center gap-3 px-4 py-4 rounded-xl text-lg
                  ${
                    isNavActive(location, item.path)
                      ? "bg-primary/10 text-primary font-semibold"
                      : "text-muted-foreground"
                  }
                `}
              >
                <item.icon className="w-5 h-5" />
                {item.name}
              </Link>
            ))}
            <div className="pt-4 mt-4 border-t space-y-2">
              {learnAndPlayEnabled && (
                <Link
                  href="/play"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="flex items-center gap-3 px-4 py-4 rounded-xl text-lg bg-primary/10 text-primary font-semibold"
                >
                  <Gamepad2 className="w-5 h-5" />
                  Launch Play
                </Link>
              )}
              <Link
                href="/child"
                onClick={() => setIsMobileMenuOpen(false)}
                className="flex items-center gap-3 px-4 py-4 rounded-xl text-lg bg-accent text-accent-foreground font-semibold"
              >
                <TabletSmartphone className="w-5 h-5" />
                Launch Tablet
              </Link>
            </div>
          </nav>
        </div>
      )}

      <main className="flex-1 flex flex-col min-w-0 md:pt-0 pt-16">
        <div className="flex-1 p-6 md:p-8 max-w-6xl mx-auto w-full">{children}</div>
        {/* docs/legal/MEDICAL_NOTICE_AND_DELETION.md §1.1: the notice on every caregiver and therapist page. */}
        <footer className="border-t border-border/60 px-6 md:px-8 py-5 max-w-6xl mx-auto w-full">
          <MedicalNotice />
        </footer>
      </main>
    </div>
  );
}
