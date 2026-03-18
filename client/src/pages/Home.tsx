import { Link } from "wouter";
import { Sparkles, BookOpenCheck, LayoutGrid, Compass, ArrowRight, LogIn, UserPlus, LogOut, Stethoscope } from "lucide-react";
import { motion } from "framer-motion";
import { useAuth } from "@/hooks/use-auth";

export default function Home() {
  const { user, isLoading, logout } = useAuth();

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4">
      {/* Auth links: top-right */}
      <div className="absolute top-4 right-4 flex items-center gap-3">
        {!isLoading && (
          user ? (
            <>
              <span className="text-slate-600 text-sm font-medium hidden sm:inline">{user.name}</span>
              <button
                type="button"
                onClick={() => logout.mutate(undefined, { onSuccess: () => { window.location.href = "/"; } })}
                className="flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-white/80 text-slate-700 hover:bg-white font-medium text-sm"
              >
                <LogOut className="w-4 h-4" /> Sign out
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className="flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-white/80 text-slate-700 hover:bg-white font-medium text-sm">
                <LogIn className="w-4 h-4" /> Sign in
              </Link>
              <Link href="/signup" className="flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-500 text-white hover:bg-sky-600 font-medium text-sm">
                <UserPlus className="w-4 h-4" /> Sign up
              </Link>
            </>
          )
        )}
      </div>

      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        className="text-center mb-12"
      >
        <div className="flex items-center justify-center gap-3 mb-4">
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center shadow-md bg-sky-400 text-white">
            <Compass className="w-7 h-7" />
          </div>
          <h1 className="text-4xl md:text-5xl font-display font-bold text-slate-800">
            AuXel
          </h1>
        </div>
        <p className="sr-only">
          AAC-style communication, skill assessment, and caregiver tools in one place.
        </p>
      </motion.div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full max-w-5xl">
        <motion.div
          initial={{ opacity: 0, x: -40 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.1 }}
        >
          <Link href="/child" className="block h-full">
            <div className="h-full rounded-2xl p-8 flex flex-col items-center text-center transition-all duration-200 card-polka shadow-sm hover:shadow-lg hover:-translate-y-0.5 ring-2 ring-black/5">
              <div className="w-20 h-20 rounded-2xl bg-primary flex items-center justify-center mb-6 text-primary-foreground ring-2 ring-primary/20">
                <Sparkles className="w-10 h-10" strokeWidth={1.8} />
              </div>
              <h2 className="text-2xl font-display font-bold mb-3 text-slate-800">Child Tablet</h2>
              <p className="text-slate-600 mb-8 text-base">AAC-style communication board plus simple practice games tailored to your child’s profile.</p>
              <div className="mt-auto flex items-center text-primary font-bold text-lg">
                Launch Tablet <ArrowRight className="ml-2 w-5 h-5" strokeWidth={1.8} />
              </div>
            </div>
          </Link>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
        >
          <Link href="/assessment" className="block h-full">
            <div className="h-full rounded-2xl p-8 flex flex-col items-center text-center card-polka shadow-sm md:shadow-xl md:scale-[1.02] hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 ring-2 ring-black/5">
              <div className="w-20 h-20 rounded-2xl bg-secondary flex items-center justify-center mb-6 text-secondary-foreground ring-2 ring-secondary/20">
                <BookOpenCheck className="w-10 h-10" strokeWidth={1.8} />
              </div>
              <h2 className="text-2xl font-display font-bold mb-3 text-slate-800">Skill Assessment</h2>
              <p className="text-slate-600 mb-8 text-base">Quick, ABA-aligned questionnaire to map support needs and recommend tablet complexity.</p>
              <div className="mt-auto flex items-center text-secondary font-bold text-lg">
                Start Assessment <ArrowRight className="ml-2 w-5 h-5" strokeWidth={1.8} />
              </div>
            </div>
          </Link>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, x: 40 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.2 }}
        >
          <Link href="/dashboard" className="block h-full">
            <div className="h-full rounded-2xl p-8 flex flex-col items-center text-center card-polka shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 ring-2 ring-accent/20">
              <div className="w-20 h-20 rounded-2xl bg-accent flex items-center justify-center mb-6 text-accent-foreground">
                <LayoutGrid className="w-10 h-10" strokeWidth={1.8} />
              </div>
              <h2 className="text-2xl font-display font-bold mb-3 text-slate-800">Caregiver Dashboard</h2>
              <p className="text-slate-600 mb-8 text-base">Overview, configuration (theme &amp; complexity), and activity logs.</p>
              <div className="mt-auto flex items-center text-accent-foreground font-bold text-lg">
                Open Dashboard <ArrowRight className="ml-2 w-5 h-5" strokeWidth={1.8} />
              </div>
            </div>
          </Link>
        </motion.div>
      </div>

      {/* Diagnose: pill link below main cards */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.3 }}
        className="mt-10"
      >
        <Link
          href="/dashboard/diagnose"
          className="inline-flex items-center gap-2 px-6 py-3 rounded-full border-2 border-amber-200 bg-amber-50/80 text-amber-800 hover:bg-amber-100 hover:border-amber-300 font-medium text-sm transition-colors"
        >
          <Stethoscope className="w-4 h-4" />
          Diagnose — screening, observations &amp; resources
        </Link>
      </motion.div>
    </div>
  );
}
