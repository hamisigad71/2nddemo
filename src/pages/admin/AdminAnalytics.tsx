import { useState, useEffect } from 'react';
import { BarChart3, TrendingUp, Users, DollarSign, ArrowUpRight, Loader2 } from 'lucide-react';
import AdminLayout from './AdminLayout';
import { getAdminAnalyticsData } from '../../lib/db';

const defaultWeekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const AdminAnalytics = () => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{
    weekDays: string[];
    revenueData: number[];
    userGrowth: number[];
    topCreators: any[];
    paymentMethods: { method: string; percent: number; color: string }[];
    totalRevenue: number;
    activeCreators: number;
    activeFans: number;
    avgSubValue: number;
  }>({
    weekDays: defaultWeekDays,
    revenueData: [0, 0, 0, 0, 0, 0, 0],
    userGrowth: [0, 0, 0, 0, 0, 0, 0],
    topCreators: [],
    paymentMethods: [
      { method: 'M-Pesa', percent: 75, color: 'bg-emerald-500' },
      { method: 'Visa / Card', percent: 25, color: 'bg-blue-500' },
      { method: 'Bank Transfer', percent: 0, color: 'bg-zinc-400' },
    ],
    totalRevenue: 0,
    activeCreators: 0,
    activeFans: 0,
    avgSubValue: 1000,
  });

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const res = await getAdminAnalyticsData();
        if (res) {
          setData(res);
        }
      } catch (err) {
        console.error('Failed to load analytics data:', err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const maxRevenue = Math.max(...data.revenueData, 1);
  const maxUsers = Math.max(...data.userGrowth, 1);

  return (
    <AdminLayout>
      <div className="p-4 md:p-6 lg:p-8 space-y-8 max-w-7xl mx-auto custom-scrollbar overflow-y-auto">

        {/* Header */}
        <section className="relative overflow-hidden rounded-2xl sm:rounded-3xl border border-border bg-card p-6 lg:p-8 shadow-sm dark:shadow-2xl">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-primary/70 via-rose-400/40 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-primary/[0.06] dark:bg-primary/10 blur-3xl"
          />
          <div className="relative z-10">
            <div className="flex items-center gap-3.5 mb-2">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-red-200/80 bg-red-50 text-red-600 shadow-xs dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-400">
                <BarChart3 className="w-5 h-5" />
              </div>
              <h1 className="text-2xl sm:text-3xl md:text-4xl font-black text-foreground tracking-tight">Platform Analytics</h1>
            </div>
            <p className="text-muted-foreground text-sm font-medium leading-relaxed">Real-time revenue metrics, user signups, and creator performance.</p>
          </div>
        </section>

        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center text-zinc-500 gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-red-500" />
            <span className="text-sm font-bold">Loading live analytics...</span>
          </div>
        ) : (
          <>
            {/* KPI cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { 
                  label: 'Total Platform Revenue', 
                  value: `KES ${data.totalRevenue.toLocaleString()}`, 
                  sub: data.totalRevenue > 0 ? 'Live transaction volume' : 'Awaiting live payments', 
                  icon: DollarSign, 
                  up: data.totalRevenue > 0 
                },
                { 
                  label: 'Active Creators', 
                  value: `${data.activeCreators}`, 
                  sub: data.activeCreators > 0 ? 'Registered creators' : 'None registered yet', 
                  icon: Users, 
                  up: data.activeCreators > 0 
                },
                { 
                  label: 'Active Fans', 
                  value: `${data.activeFans}`, 
                  sub: data.activeFans > 0 ? 'Verified members' : 'Awaiting subscribers', 
                  icon: TrendingUp, 
                  up: data.activeFans > 0 
                },
                { 
                  label: 'Avg. Subscription Value', 
                  value: `KES ${data.avgSubValue.toLocaleString()}`, 
                  sub: 'Per creator/month', 
                  icon: ArrowUpRight, 
                  up: true 
                },
              ].map(({ label, value, sub, icon: Icon, up }, i) => (
                <div key={i} className="bg-[#0d0e12] border border-zinc-800 rounded-3xl p-6 hover:border-zinc-700 transition-colors group">
                  <div className="flex items-start justify-between mb-4">
                    <div className="w-9 h-9 rounded-xl bg-red-600/10 border border-red-500/20 flex items-center justify-center text-red-500">
                      <Icon className="w-4 h-4" />
                    </div>
                    <span className={`text-[11px] font-black ${up ? 'text-emerald-400' : 'text-zinc-500'}`}>{sub}</span>
                  </div>
                  <div className="text-2xl font-black text-white mb-1">{value}</div>
                  <div className="text-[11px] uppercase tracking-widest text-zinc-500 font-black">{label}</div>
                </div>
              ))}
            </div>

            {/* Charts Row */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

              {/* Revenue Chart */}
              <div className="bg-[#0d0e12] border border-zinc-800 rounded-3xl p-6">
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h3 className="font-black text-white text-base">Revenue This Past Week</h3>
                    <p className="text-xs text-zinc-500 mt-0.5">Daily volume in KES thousands</p>
                  </div>
                  <span className="text-[11px] font-black text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1.5 rounded-full">Live Data</span>
                </div>
                <div className="flex items-end gap-3 h-40 pt-4">
                  {data.revenueData.map((h, i) => (
                    <div key={i} className="flex-1 flex flex-col items-center gap-2">
                      <div className="text-[9px] text-zinc-600 font-bold">{h}k</div>
                      <div className="w-full rounded-t-xl bg-gradient-to-t from-red-600 to-red-400 hover:from-red-500 hover:to-red-300 transition-all cursor-pointer relative group/bar"
                        style={{ height: `${Math.max(8, (h / maxRevenue) * 100)}%`, minHeight: '8px' }}>
                        <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-zinc-800 text-white text-[10px] font-black px-2 py-0.5 rounded-lg opacity-0 group-hover/bar:opacity-100 transition-opacity whitespace-nowrap z-20">
                          KES {h}k
                        </div>
                      </div>
                      <span className="text-[10px] text-zinc-500 font-bold">{data.weekDays[i] || defaultWeekDays[i]}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* User Growth Chart */}
              <div className="bg-[#0d0e12] border border-zinc-800 rounded-3xl p-6">
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h3 className="font-black text-white text-base">New Users This Week</h3>
                    <p className="text-xs text-zinc-500 mt-0.5">Daily user registrations</p>
                  </div>
                  <span className="text-[11px] font-black text-blue-400 bg-blue-500/10 border border-blue-500/20 px-3 py-1.5 rounded-full">Live Registrations</span>
                </div>
                <div className="flex items-end gap-3 h-40 pt-4">
                  {data.userGrowth.map((h, i) => (
                    <div key={i} className="flex-1 flex flex-col items-center gap-2">
                      <div className="text-[9px] text-zinc-600 font-bold">{h}</div>
                      <div className="w-full rounded-t-xl bg-gradient-to-t from-blue-600 to-blue-400 hover:from-blue-500 hover:to-blue-300 transition-all cursor-pointer relative group/bar"
                        style={{ height: `${Math.max(8, (h / maxUsers) * 100)}%`, minHeight: '8px' }}>
                        <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-zinc-800 text-white text-[10px] font-black px-2 py-0.5 rounded-lg opacity-0 group-hover/bar:opacity-100 transition-opacity whitespace-nowrap z-20">
                          {h} users
                        </div>
                      </div>
                      <span className="text-[10px] text-zinc-500 font-bold">{data.weekDays[i] || defaultWeekDays[i]}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Bottom Row */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

              {/* Top Creators */}
              <div className="lg:col-span-2 bg-[#0d0e12] border border-zinc-800 rounded-3xl overflow-hidden">
                <div className="px-6 py-5 border-b border-zinc-800 flex items-center justify-between">
                  <h3 className="font-black text-white">Top Active Creators</h3>
                  <span className="text-xs text-zinc-500 font-medium">Live Database Records</span>
                </div>
                {data.topCreators.length === 0 ? (
                  <div className="p-8 text-center text-zinc-500 text-sm font-medium">
                    No creators registered on the platform yet.
                  </div>
                ) : (
                  <div className="divide-y divide-zinc-800/50">
                    {data.topCreators.map((c, i) => (
                      <div key={c.id || i} className="flex items-center gap-4 px-6 py-4 hover:bg-zinc-900/50 transition-colors group">
                        <div className="text-zinc-600 font-black text-sm w-6 text-center shrink-0">#{i + 1}</div>
                        <img src={c.img} className="w-10 h-10 rounded-full object-cover border-2 border-zinc-800 group-hover:border-red-500/30 transition-colors shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="font-bold text-white text-sm group-hover:text-red-400 transition-colors">{c.name}</div>
                          <div className="text-[11px] text-zinc-500">{c.category || 'Creator'} • {c.subs || 0} fans</div>
                        </div>
                        <div className="text-right">
                          <div className="font-black text-red-500 text-sm">{c.revenue}</div>
                          <div className="text-[11px] text-emerald-400 font-bold">Status: {c.status}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Payment Methods */}
              <div className="bg-[#0d0e12] border border-zinc-800 rounded-3xl p-6">
                <h3 className="font-black text-white mb-6">Payment Methods Distribution</h3>
                <div className="space-y-5">
                  {data.paymentMethods.map(({ method, percent, color }, i) => (
                    <div key={i}>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-sm font-bold text-white">{method}</span>
                        <span className="text-sm font-black text-zinc-400">{percent}%</span>
                      </div>
                      <div className="w-full h-2.5 bg-zinc-900 rounded-full overflow-hidden">
                        <div className={`h-full ${color} rounded-full transition-all`} style={{ width: `${percent}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-8 p-4 bg-zinc-900 border border-zinc-800 rounded-2xl">
                  <div className="text-[11px] uppercase tracking-widest text-zinc-500 font-black mb-1">Active Gateway</div>
                  <div className="text-white font-black text-lg">M-Pesa Express & Card</div>
                  <div className="text-zinc-500 text-xs mt-1">Direct Daraja API & Paystack integration live</div>
                </div>
              </div>

            </div>
          </>
        )}

      </div>
    </AdminLayout>
  );
};

export default AdminAnalytics;
