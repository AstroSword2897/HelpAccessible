import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useSessionLogs } from "@/hooks/use-session-logs";
import { useChildProfile } from "@/hooks/use-child-profile";
import { useAdaptiveState } from "@/hooks/use-adaptive-state";
import { useActiveChild } from "@/hooks/use-active-child";
import { Link } from "wouter";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, PieChart, Pie } from "recharts";
import { Activity, MessageSquare, Target, Clock, BrainCircuit, ShieldCheck } from "lucide-react";
import { format, subDays } from "date-fns";

export default function Overview() {
  const { children, activeChildId, activeChild, setActiveChildId } = useActiveChild();
  const { data: logs, isLoading: logsLoading } = useSessionLogs({ childId: activeChildId });
  const { data: profile, isLoading: profileLoading } = useChildProfile(activeChildId);
  const { data: adaptiveState, isLoading: adaptiveLoading } = useAdaptiveState(activeChildId);

  if (logsLoading || profileLoading || adaptiveLoading) {
    return (
      <DashboardLayout>
        <div className="flex h-[50vh] items-center justify-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
        </div>
      </DashboardLayout>
    );
  }

  // Data processing for charts
  const communicationLogs = logs?.filter(l => l.eventType === 'communication') || [];
  const promptLogs = logs?.filter(l => l.eventType === 'prompt_started' || l.eventType === 'prompt_response') || [];
  
  // Last 7 days chart data
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = subDays(new Date(), 6 - i);
    return format(d, 'MMM dd');
  });

  const chartData = last7Days.map(dayStr => {
    const count = communicationLogs.filter(l => format(new Date(l.createdAt || Date.now()), 'MMM dd') === dayStr).length;
    return { name: dayStr, value: count };
  });

  // Intent distribution
  const intentCounts = communicationLogs.reduce((acc, log) => {
    acc[log.details] = (acc[log.details] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);
  
  const pieData = Object.entries(intentCounts).map(([name, value], index) => ({
    name, value, fill: ['hsl(172 45% 42%)', 'hsl(0 65% 55%)', 'hsl(22 45% 48%)', 'hsl(208 45% 48%)'][index % 4]
  })).sort((a,b) => b.value - a.value).slice(0, 4);

  const now = new Date();
  const todayKey = format(now, "MMM dd");
  const yesterdayKey = format(subDays(now, 1), "MMM dd");
  const todayInteractions = (logs || []).filter(
    (log) => format(new Date(log.createdAt || Date.now()), "MMM dd") === todayKey,
  ).length;
  const yesterdayInteractions = (logs || []).filter(
    (log) => format(new Date(log.createdAt || Date.now()), "MMM dd") === yesterdayKey,
  ).length;
  const interactionTrend =
    yesterdayInteractions === 0
      ? todayInteractions > 0
        ? "New activity today"
        : "No activity yet"
      : `${todayInteractions - yesterdayInteractions >= 0 ? "+" : ""}${todayInteractions - yesterdayInteractions} vs yesterday`;
  const communicationTrend = communicationLogs.length
    ? `${communicationLogs.length} communication events logged`
    : "Waiting for the first communication";
  const promptTrend = promptLogs.length
    ? `${promptLogs.length} lesson actions recorded`
    : "No lessons completed yet";
  const lastActiveTrend = logs?.[0]
    ? format(new Date(logs[0].createdAt || Date.now()), "MMM d")
    : "No sessions yet";

  return (
    <DashboardLayout>
      <div className="mb-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-3xl font-display font-bold text-foreground">Dashboard Overview</h1>
            <p className="text-muted-foreground mt-1">
              Session and communication activity for {profile?.name || activeChild?.name || 'your child'} — AAC use,
              ABA practice, and engagement.
            </p>
          </div>
          <label className="flex flex-col gap-2 text-sm text-muted-foreground min-w-56">
            <span>Child context</span>
            <select
              value={activeChildId ?? ""}
              onChange={(e) => setActiveChildId(Number(e.target.value))}
              className="h-11 rounded-xl border bg-card px-3 text-foreground"
              disabled={children.length === 0}
            >
              {children.length === 0 ? (
                <option value="">No child profiles</option>
              ) : (
                children.map((child) => (
                  <option key={child.id} value={child.id}>
                    {child.name}
                  </option>
                ))
              )}
            </select>
          </label>
        </div>
      </div>

      {(children.length === 0 || !logs?.length) && (
        <div className="mb-8 grid gap-4 lg:grid-cols-3">
          {[
            {
              href: "/dashboard/account",
              title: "Confirm caregiver + child setup",
              description: "Review account details and add or rename child profiles before exploring analytics.",
            },
            {
              href: "/assessment",
              title: "Run the skill assessment",
              description: "Complete the assessment so tablet complexity and learning content feel tailored instead of generic.",
            },
            {
              href: "/child",
              title: "Generate live activity",
              description: "Use the child tablet to create communication, lesson, and game events that will appear here.",
            },
          ].map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-3xl border border-border/70 bg-card p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className="text-base font-semibold text-foreground">{item.title}</div>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{item.description}</p>
            </Link>
          ))}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <StatCard 
          title="Total Interactions" 
          value={logs?.length || 0} 
          icon={<Activity className="text-primary w-6 h-6" />}
          trend={interactionTrend}
        />
        <StatCard 
          title="Communications" 
          value={communicationLogs.length} 
          icon={<MessageSquare className="text-accent w-6 h-6" />}
          trend={communicationTrend}
        />
        <StatCard 
          title="Prompts Completed" 
          value={promptLogs.length} 
          icon={<Target className="text-secondary w-6 h-6" />}
          trend={promptTrend}
        />
        <StatCard 
          title="Last Active" 
          value={logs?.[0] ? format(new Date(logs[0].createdAt || Date.now()), 'h:mm a') : 'N/A'} 
          icon={<Clock className="text-muted-foreground w-6 h-6" />}
          trend={lastActiveTrend}
        />
        <StatCard
          title="Adaptive Landscape"
          value={adaptiveState?.uiContract.landscape.replaceAll("_", " ") || "Pending"}
          icon={<BrainCircuit className="text-primary w-6 h-6" />}
          trend={adaptiveState
            ? `${adaptiveState.uiContract.visibleModes.join(", ")} available`
            : "No adaptive contract yet"}
        />
        <StatCard
          title="Stability Index"
          value={adaptiveState ? adaptiveState.uiContract.metrics.stabilityIndex.toFixed(2) : "N/A"}
          icon={<ShieldCheck className="text-accent w-6 h-6" />}
          trend={adaptiveState
            ? `Cognitive load ${adaptiveState.uiContract.metrics.cognitiveLoadScore.toFixed(2)}`
            : "No adaptive metrics yet"}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Chart */}
        <div className="lg:col-span-2 bg-card border border-border/50 rounded-2xl p-6 shadow-sm hover:shadow-md transition-shadow">
          <h2 className="text-lg font-semibold mb-6 font-display">Communication Frequency (7 Days)</h2>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#64748b'}} />
                <YAxis axisLine={false} tickLine={false} tick={{fill: '#64748b'}} />
                <Tooltip 
                  cursor={{fill: '#f1f5f9'}}
                  contentStyle={{borderRadius: '0.75rem', border: 'none', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)'}}
                />
                <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                  {chartData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill="hsl(var(--primary))" />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Secondary Chart */}
        <div className="bg-card border border-border/50 rounded-2xl p-6 shadow-sm hover:shadow-md transition-shadow flex flex-col">
          <h2 className="text-lg font-semibold mb-6 font-display">Top Requests</h2>
          <div className="flex-1 flex items-center justify-center">
            {pieData.length > 0 ? (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={80}
                      paddingAngle={5}
                      dataKey="value"
                    >
                      {pieData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.fill} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="text-muted-foreground flex flex-col items-center text-center">
                <MessageSquare className="w-12 h-12 mb-3 opacity-20" />
                <p>Not enough data yet</p>
              </div>
            )}
          </div>
          
          {/* Legend */}
          <div className="mt-4 space-y-2">
            {pieData.map((item, i) => (
              <div key={i} className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full" style={{backgroundColor: item.fill}}></div>
                  <span className="truncate max-w-[150px]">{item.name}</span>
                </div>
                <span className="font-semibold">{item.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

function StatCard({ title, value, icon, trend }: { title: string, value: string | number, icon: React.ReactNode, trend: string }) {
  return (
    <div className="bg-card border border-border/50 rounded-2xl p-6 shadow-sm hover:shadow-md transition-shadow">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-muted-foreground font-medium text-sm">{title}</h3>
        <div className="w-10 h-10 rounded-xl bg-muted/50 flex items-center justify-center">
          {icon}
        </div>
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-3xl font-bold font-display">{value}</span>
      </div>
      <p className="text-xs text-muted-foreground mt-2">{trend}</p>
    </div>
  );
}
