import { useState, useCallback, useRef, useEffect } from "react";
import { Link } from "wouter";
import { Sparkles, LayoutGrid, BookOpenCheck, Compass, ArrowRight, Stethoscope } from "lucide-react";
import { motion } from "framer-motion";
import { PolkaBackground } from "@/components/PolkaBackground";
import { useAuth } from "@/hooks/use-auth";

const MAIN_CARDS = [
  { href: "/child", title: "Child Tablet", icon: Sparkles, color: "blue", description: "AAC-style communication board and ABA practice (needs, distress, refusal, help) plus lesson and game modes tailored to your child's profile.", cta: "Launch Tablet" },
  { href: "/assessment", title: "Skill Assessment", icon: BookOpenCheck, color: "green", description: "In-depth, ABA-aligned questionnaire across communication, social, adaptive, and play domains to map support needs and recommend tablet complexity.", cta: "Start Assessment" },
  { href: "/dashboard", title: "Caregiver Dashboard", icon: LayoutGrid, color: "amber", description: "Overview and analytics, skill assessment results and spectrum placement, configuration (theme, complexity, sensory preferences), and activity logs.", cta: "Open Dashboard" },
] as const;

const colorClasses: Record<string, { border: string; bg: string; shadow: string; hoverBorder: string; cta: string }> = {
  blue: { border: "border-blue-200", bg: "bg-white/95", shadow: "shadow-blue-100", hoverBorder: "hover:border-blue-300", cta: "text-blue-600" },
  green: { border: "border-green-200", bg: "bg-white/95", shadow: "shadow-green-100", hoverBorder: "hover:border-green-300", cta: "text-green-600" },
  amber: { border: "border-yellow-200", bg: "bg-white/95", shadow: "shadow-amber-100", hoverBorder: "hover:border-yellow-300", cta: "text-amber-600" },
};

const iconBgClasses: Record<string, string> = {
  blue: "bg-blue-500 text-white",
  green: "bg-green-500 text-white",
  amber: "bg-amber-400 text-foreground",
};

export default function Home() {
  const [focusedIndex, setFocusedIndex] = useState(0);
  const cardRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const { user, logout } = useAuth();

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    const len = MAIN_CARDS.length;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      setFocusedIndex((i) => (i + 1) % len);
      return;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      setFocusedIndex((i) => (i - 1 + len) % len);
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      const el = cardRefs.current[focusedIndex];
      if (el) {
        e.preventDefault();
        el.click();
      }
    }
  }, [focusedIndex]);

  useEffect(() => {
    const grid = document.querySelector("[data-home-cards]");
    if (!grid) return;
    const onKeyDown = (e: Event) => handleKeyDown(e as KeyboardEvent);
    grid.addEventListener("keydown", onKeyDown);
    return () => grid.removeEventListener("keydown", onKeyDown);
  }, [handleKeyDown]);

  return (
    <PolkaBackground scrollEffect>
    <div className="min-h-screen flex flex-col items-center justify-center p-4">
      <div className="absolute top-4 right-4 flex items-center gap-3">
        {user ? (
          <>
            <span className="text-sm text-muted-foreground">{user.name || user.email}</span>
            <button
              type="button"
              onClick={() => logout.mutate()}
              className="text-sm font-medium text-primary hover:underline"
            >
              Sign out
            </button>
          </>
        ) : (
          <>
            <Link href="/login">
              <a className="text-sm font-medium text-primary hover:underline">Sign in</a>
            </Link>
            <Link href="/signup">
              <a className="text-sm font-medium text-primary hover:underline">Sign up</a>
            </Link>
          </>
        )}
      </div>
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        className="text-center mb-12"
      >
        <div className="flex items-center justify-center gap-3 mb-4">
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center shadow-lg bg-primary text-primary-foreground ring-2 ring-primary/20">
            <Compass className="w-7 h-7" />
          </div>
          <h1 className="text-4xl md:text-5xl font-display font-bold text-foreground">
            AuXel
          </h1>
        </div>
        <p className="text-lg md:text-xl text-muted-foreground max-w-lg mx-auto font-medium">
          Evidence-based support across the autism spectrum: AAC communication, ABA-aligned skill assessment, and caregiver tools in one place.
        </p>
      </motion.div>

      <div
        data-home-cards
        className="w-full max-w-4xl mx-auto"
        role="group"
        aria-label="Main navigation cards"
        tabIndex={0}
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 md:gap-8">
          {MAIN_CARDS.map((card, i) => {
            const Icon = card.icon;
            const colors = colorClasses[card.color];
            const iconBg = iconBgClasses[card.color];
            const isFocused = focusedIndex === i;
            const isMiddle = i === 1;
            return (
              <motion.div
                key={card.href}
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.08 * i, duration: 0.35 }}
                className={isMiddle ? "md:-mt-2 md:mb-2" : ""}
              >
                <a
                  ref={(el) => { cardRefs.current[i] = el; }}
                  href={card.href}
                  className={`block h-full rounded-2xl p-8 flex flex-col items-center text-center transition-all duration-200 border-2 ${colors.border} ${colors.bg} shadow-lg ${colors.shadow} ${colors.hoverBorder} hover:shadow-xl hover:-translate-y-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${isFocused ? "ring-2 ring-primary ring-offset-2" : ""} ${isMiddle ? "md:shadow-xl md:scale-[1.02] md:hover:scale-[1.03]" : ""}`}
                  tabIndex={-1}
                  aria-label={`${card.title}: ${card.cta}`}
                  data-card-index={i}
                >
                  <div className={`w-20 h-20 rounded-2xl ${iconBg} flex items-center justify-center mb-6 shadow-md ring-2 ring-black/5`}>
                    <Icon className="w-10 h-10" strokeWidth={1.8} />
                  </div>
                  <h2 className="text-2xl font-display font-bold mb-3 text-foreground">{card.title}</h2>
                  <p className="text-muted-foreground mb-8 text-base">{card.description}</p>
                  <div className={`mt-auto flex items-center font-bold text-lg ${colors.cta}`}>
                    {card.cta} <ArrowRight className="ml-2 w-5 h-5" />
                  </div>
                </a>
              </motion.div>
            );
          })}
        </div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.35 }}
          className="mt-10 flex justify-center"
        >
          <Link href="/dashboard/diagnose">
            <a className="inline-flex items-center gap-2 rounded-full border-2 border-violet-200 bg-white/95 px-6 py-3 text-violet-700 font-semibold shadow-md shadow-violet-100 hover:bg-violet-50 hover:border-violet-300 hover:shadow-lg transition-all">
              <Stethoscope className="w-5 h-5" />
              Diagnose — screening &amp; resources
            </a>
          </Link>
        </motion.div>
      </div>
    </div>
    </PolkaBackground>
  );
}
