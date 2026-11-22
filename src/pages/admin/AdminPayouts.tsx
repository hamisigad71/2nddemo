import { useState, useEffect } from "react";
import {
  CheckCircle,
  XCircle,
  Clock,
  Search,
  Wallet,
  Loader2,
  Copy,
  Phone,
} from "lucide-react";
import AdminLayout from "./AdminLayout";
import { getAdminPayouts, updateAdminPayoutStatus } from "../../lib/db";
import { supabase } from "../../lib/supabase";
import { toast } from "../../context/ToastContext";

const statusStyles: Record<string, string> = {
  pending:
    "text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-500/10 dark:border-amber-500/20",
  approved:
    "text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-500/10 dark:border-emerald-500/20",
  rejected:
    "text-rose-700 bg-rose-50 border-rose-200 dark:text-rose-300 dark:bg-rose-500/10 dark:border-rose-500/20",
};

const statusIcons: Record<string, React.ReactNode> = {
  pending: <Clock className="w-3 h-3" />,
  approved: <CheckCircle className="w-3 h-3" />,
  rejected: <XCircle className="w-3 h-3" />,
};

const AdminPayouts = () => {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [payouts, setPayouts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState<string | null>(null);

  const loadPayouts = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const data = await getAdminPayouts();
      setPayouts(data || []);
    } catch (err) {
      console.error("Failed to load payouts:", err);
      setPayouts([]);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadPayouts();

    const handleUpdate = () => loadPayouts(true);
    window.addEventListener("payouts_updated", handleUpdate);
    window.addEventListener("wallet_updated", handleUpdate);

    const channel = supabase
      .channel("admin_payouts_realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "transactions" },
        () => loadPayouts(true),
      )
      .subscribe();

    return () => {
      window.removeEventListener("payouts_updated", handleUpdate);
      window.removeEventListener("wallet_updated", handleUpdate);
      supabase.removeChannel(channel);
    };
  }, []);

  const handleAction = async (payout: any, action: "approved" | "rejected") => {
    try {
      setProcessingId(payout.id);
      const rawAmount =
        payout.rawAmount ||
        parseInt(String(payout.amount).replace(/\D/g, ""), 10) ||
        0;
      await updateAdminPayoutStatus(
        payout.id,
        payout.creatorId || "",
        rawAmount,
        payout.phone || "M-Pesa",
        action,
      );
      setPayouts((prev) =>
        prev.map((p) => (p.id === payout.id ? { ...p, status: action } : p)),
      );
      if (action === "approved") {
        toast.success(
          `Approved ${payout.amount} payout to ${payout.creator} (${payout.phone})! Creator notified.`,
        );
      } else {
        toast.info(
          `Declined payout ${payout.id}. ${payout.amount} has been restored to ${payout.creator}'s wallet.`,
        );
      }
    } catch (err) {
      console.error("Error updating payout:", err);
      toast.error("Failed to update payout status");
    } finally {
      setProcessingId(null);
    }
  };

  const copyPhone = (phone: string) => {
    navigator.clipboard.writeText(phone);
    toast.success(`Copied M-Pesa number: ${phone}`);
  };

  const filtered = payouts.filter((p) => {
    const q = search.toLowerCase().trim();
    const matchFilter = filter === "all" || p.status === filter;
    const matchSearch =
      !q ||
      p.creator.toLowerCase().includes(q) ||
      (p.legalName || "").toLowerCase().includes(q) ||
      (p.phone || "").toLowerCase().includes(q) ||
      (p.email || "").toLowerCase().includes(q) ||
      p.id.toLowerCase().includes(q);
    return matchFilter && matchSearch;
  });

  const totalPending = payouts
    .filter((p) => p.status === "pending")
    .reduce(
      (acc, p) => acc + (parseInt(p.amount.replace(/\D/g, ""), 10) || 0),
      0,
    );

  return (
    <AdminLayout>
      <div className="p-4 md:p-6 lg:p-8 space-y-8 max-w-7xl mx-auto">
        {/* Header */}
        <section className="relative overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-5 rounded-2xl sm:rounded-3xl border border-border bg-card p-6 lg:p-8 shadow-sm dark:shadow-2xl">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-primary/70 via-rose-400/40 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-primary/[0.06] dark:bg-primary/10 blur-3xl"
          />
          <div className="relative z-10 min-w-0">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-red-200/80 bg-red-50 text-red-600 shadow-xs dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-400">
                <Wallet className="w-5 h-5" />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground mb-0.5">
                  Finance / Operations
                </p>
                <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground">
                  Payout Management
                </h1>
              </div>
            </div>
            <p className="mt-2.5 max-w-2xl text-sm font-medium leading-relaxed text-muted-foreground">
              Live balances and withdrawal requests for creators. Payouts are
              settled via M-Pesa.
            </p>
          </div>
          <div className="relative z-10 shrink-0 self-start sm:self-center inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            M-Pesa Settlement Active
          </div>
        </section>

        {/* Summary Stats */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            {
              label: "Pending Requests",
              value: payouts.filter((p) => p.status === "pending").length,
              color: "text-amber-600 dark:text-amber-400",
            },
            {
              label: "Total Pending Amount",
              value: `KES ${totalPending.toLocaleString()}`,
              color: "text-red-600 dark:text-red-500",
            },
            {
              label: "Approved Payouts",
              value: payouts.filter((p) => p.status === "approved").length,
              color: "text-emerald-600 dark:text-emerald-400",
            },
          ].map(({ label, value, color }, i) => (
            <div
              key={i}
              className="bg-card border border-border rounded-2xl sm:rounded-3xl p-5 sm:p-6 shadow-sm"
            >
              <div className="text-[11px] uppercase tracking-widest font-bold text-muted-foreground mb-2">
                {label}
              </div>
              <div className={`text-3xl font-black tabular-nums ${color}`}>
                {value}
              </div>
            </div>
          ))}
        </div>

        {/* Filters */}
        <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
          <div className="relative w-full md:w-96 group">
            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
              <Search className="w-5 h-5 text-muted-foreground group-focus-within:text-red-500 transition-colors" />
            </div>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by creator, legal name, M-Pesa number, or ID..."
              className="w-full bg-card border border-border pl-11 pr-4 py-3 rounded-2xl text-foreground text-sm font-medium focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all placeholder:text-muted-foreground shadow-xs"
            />
          </div>
          <div className="flex bg-card border border-border p-1.5 rounded-2xl shadow-xs">
            {["all", "pending", "approved", "rejected"].map((s) => (
              <button
                key={s}
                onClick={() => setFilter(s)}
                className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                  filter === s
                    ? "bg-red-600 text-white shadow-sm shadow-red-600/20"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <div className="bg-card border border-border rounded-2xl sm:rounded-3xl overflow-hidden shadow-sm dark:shadow-2xl">
          <div className="overflow-x-auto min-h-[250px]">
            {loading ? (
              <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
                <Loader2 className="w-8 h-8 animate-spin text-red-500 mb-3" />
                <span className="text-sm">Loading live payouts...</span>
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-muted/60 border-b border-border">
                    <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-muted-foreground pl-8">
                      Creator
                    </th>
                    <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                      Request ID
                    </th>
                    <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                      Amount
                    </th>
                    <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                      Method
                    </th>
                    <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                      Status
                    </th>
                    <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                      Requested
                    </th>
                    <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-muted-foreground text-right pr-8">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-16 text-center text-muted-foreground font-medium"
                      >
                        No live creator payout requests match your criteria.
                      </td>
                    </tr>
                  ) : (
                    filtered.map((p) => (
                      <tr
                        key={p.id}
                        className="group hover:bg-muted/40 transition-colors"
                      >
                        <td className="px-6 py-4 pl-8">
                          <div className="flex items-center gap-3">
                            <img
                              src={p.img}
                              alt={p.creator}
                              className="w-10 h-10 rounded-full object-cover border-2 border-border group-hover:border-red-500/40 transition-colors shrink-0"
                            />
                            <div>
                              <div className="font-bold text-foreground text-sm">
                                {p.creator}
                              </div>
                              <div className="text-[11px] text-muted-foreground">
                                {p.email}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4 text-muted-foreground text-xs font-mono">
                          {p.id}
                        </td>
                        <td className="px-6 py-4 font-black text-red-600 dark:text-red-500 text-sm tabular-nums">
                          {p.amount}
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            <div>
                              <div className="text-foreground text-xs font-bold">
                                {p.method}
                              </div>
                              <div className="text-emerald-600 dark:text-emerald-400 font-mono text-xs font-bold flex items-center gap-1 mt-0.5">
                                <Phone className="w-3 h-3" /> {p.phone}
                              </div>
                              {p.legalName && (
                                <div className="text-[11px] text-muted-foreground mt-0.5">
                                  ID Name:{" "}
                                  <span className="text-foreground font-semibold">
                                    {p.legalName}
                                  </span>
                                </div>
                              )}
                            </div>
                            {p.phone && p.phone !== "Not provided" && (
                              <button
                                onClick={() => copyPhone(p.phone)}
                                title="Copy M-Pesa number"
                                className="p-1.5 rounded-lg bg-muted border border-border text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center gap-1.5 text-[10px] uppercase tracking-widest font-black px-3 py-1.5 rounded-full border ${statusStyles[p.status] || statusStyles.pending}`}
                          >
                            {statusIcons[p.status] || statusIcons.pending}{" "}
                            {p.status}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-muted-foreground text-xs font-medium">
                          {p.requested}
                        </td>
                        <td className="px-6 py-4 pr-8 text-right">
                          {p.status === "pending" ? (
                            <div className="flex items-center justify-end gap-2">
                              <button
                                disabled={processingId === p.id}
                                onClick={() => handleAction(p, "approved")}
                                className="px-4 py-2 bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-600 hover:text-white dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20 dark:hover:bg-emerald-500 dark:hover:text-white text-[11px] uppercase tracking-wider font-black rounded-xl transition-all active:scale-95 flex items-center gap-1.5 disabled:opacity-50"
                              >
                                {processingId === p.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <CheckCircle className="w-3.5 h-3.5" />
                                )}{" "}
                                Mark Paid
                              </button>
                              <button
                                disabled={processingId === p.id}
                                onClick={() => handleAction(p, "rejected")}
                                className="px-4 py-2 bg-red-50 text-red-700 border border-red-200 hover:bg-red-600 hover:text-white dark:bg-red-500/10 dark:text-red-400 dark:border-red-500/20 dark:hover:bg-red-600 dark:hover:text-white text-[11px] uppercase tracking-wider font-black rounded-xl transition-all active:scale-95 flex items-center gap-1.5 disabled:opacity-50"
                              >
                                <XCircle className="w-3.5 h-3.5" /> Reject
                              </button>
                            </div>
                          ) : (
                            <span className="text-muted-foreground text-xs font-bold uppercase tracking-wider">
                              {p.status === "approved"
                                ? "Paid Out ✓"
                                : "Refunded to Wallet"}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </AdminLayout>
  );
};

export default AdminPayouts;
