import { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { LayoutDashboard, BarChart3, FileCheck, SlidersHorizontal, TabletSmartphone, Menu, X, Stethoscope, UserCircle } from "lucide-react";
import { useState, useEffect } from "react";

interface DashboardLayoutProps {
  children: ReactNode;
}

export function DashboardLayout({ children }: DashboardLayoutProps) {
  const [location] = useLocation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const navItems = [
    { name: "Overview", path: "/dashboard", icon: LayoutDashboard },
    { name: "Analytics", path: "/dashboard/analytics", icon: BarChart3 },
    { name: "Skill Assessment", path: "/assessment", icon: FileCheck },
    { name: "Diagnose", path: "/dashboard/diagnose", icon: Stethoscope },
    { name: "Configuration", path: "/dashboard/config", icon: SlidersHorizontal },
    { name: "Account", path: "/dashboard/account", icon: UserCircle },
  ];

  const [scrollY, setScrollY] = useState(0);
  useEffect(() => {
    const onScroll = () => setScrollY(window.scrollY);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div className="min-h-screen flex relative">
      {/* Polka background: slides up when scrolling down, down when scrolling up */}
      <div
        className="fixed inset-0 z-0 bg-polka-dots transition-transform duration-100 will-change-transform"
        style={{ transform: `translateY(${-scrollY * 0.25}px)` }}
        aria-hidden
      />
      <div className="fixed inset-0 z-0 bg-background/30 pointer-events-none" aria-hidden />
      {/* Sidebar - Desktop */}
      <aside className="hidden md:flex w-64 flex-col bg-card border-r shadow-sm z-10 relative">
        <div className="p-6 border-b">
          <Link href="/" className="flex items-center gap-2 cursor-pointer group">
            <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center shadow-sm group-hover:shadow-md transition-shadow ring-2 ring-primary/20">
              <span className="text-primary-foreground font-display font-bold text-lg">A</span>
            </div>
            <h1 className="font-display font-bold text-xl text-foreground">AuXel</h1>
          </Link>
        </div>
        <nav className="flex-1 p-4 space-y-2">
          {navItems.map((item) => {
            const isActive = location === item.path;
            return (
              <Link 
                key={item.path} 
                href={item.path}
                className={`
                  flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200
                  ${isActive 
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
        <div className="p-4 border-t">
          <Link 
            href="/child" 
            className="flex items-center gap-3 px-4 py-3 rounded-xl bg-accent text-accent-foreground font-semibold shadow-sm hover:bg-accent/90 transition-all hover:-translate-y-0.5 ring-2 ring-accent/20"
          >
            <TabletSmartphone className="w-5 h-5" strokeWidth={1.8} />
            Launch Tablet
          </Link>
        </div>
      </aside>

      {/* Mobile Header */}
      <div className="md:hidden fixed top-0 left-0 right-0 h-16 bg-card border-b flex items-center justify-between px-4 z-50">
        <Link href="/" className="font-display font-bold text-lg flex items-center gap-2">
          <div className="w-6 h-6 rounded bg-primary flex items-center justify-center text-primary-foreground text-sm">A</div>
          AuXel
        </Link>
        <button onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)} className="p-2">
          {isMobileMenuOpen ? <X /> : <Menu />}
        </button>
      </div>

      {/* Mobile Menu */}
      {isMobileMenuOpen && (
        <div className="md:hidden fixed inset-0 top-16 bg-polka-dots z-40 p-4">
          <nav className="space-y-2">
            {navItems.map((item) => (
              <Link 
                key={item.path} 
                href={item.path}
                onClick={() => setIsMobileMenuOpen(false)}
                className={`
                  flex items-center gap-3 px-4 py-4 rounded-xl text-lg
                  ${location === item.path 
                    ? "bg-primary/10 text-primary font-semibold" 
                    : "text-muted-foreground"
                  }
                `}
              >
                <item.icon className="w-5 h-5" />
                {item.name}
              </Link>
            ))}
          </nav>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 md:pt-0 pt-16 relative z-10">
        <div className="flex-1 p-6 md:p-8 max-w-6xl mx-auto w-full">
          {children}
        </div>
      </main>
    </div>
  );
}
