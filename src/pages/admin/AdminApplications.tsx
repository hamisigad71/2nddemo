import { useState, useEffect, type ReactNode } from 'react';
import { 
  Search, ShieldCheck, CheckCircle2, Crown, XCircle, AlertTriangle, 
  ExternalLink, ZoomIn, Eye, RefreshCw, Loader2, 
  FileText, Camera, Phone, Mail, Calendar, Check, X, ShieldAlert
} from 'lucide-react';
import AdminLayout from './AdminLayout';
import { 
  getAdminApplications, 
  approveCreatorApplication, 
  rejectCreatorApplication,
  type CreatorApplicationItem 
} from '../../lib/db';
import { resolveUserAvatar } from '../../lib/avatar';
import { toast } from '../../context/ToastContext';

interface ApplicationDocThumbProps {
  label: string;
  icon: ReactNode;
  src?: string | null;
  emptyLabel: string;
  onInspect: () => void;
}

const ApplicationDocThumb = ({
  label,
  icon,
  src,
  emptyLabel,
  onInspect,
}: ApplicationDocThumbProps) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  return (
    <div className="flex flex-col items-center">
      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5 flex items-center gap-1">
        {icon} {label}
      </span>
      {src && !failed ? (
        <button
          type="button"
          onClick={onInspect}
          className="relative group cursor-pointer w-24 h-16 rounded-xl overflow-hidden border border-border hover:border-primary/60 transition-all bg-card shadow-xs"
        >
          <img
            src={src}
            alt={label}
            onError={() => setFailed(true)}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
          />
          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
            <ZoomIn className="w-4 h-4" />
          </div>
        </button>
      ) : src && failed ? (
        <button
          type="button"
          onClick={onInspect}
          className="w-24 h-16 rounded-xl border border-amber-200 dark:border-amber-500/25 bg-amber-50/80 dark:bg-amber-500/10 hover:border-amber-400 transition-colors flex flex-col items-center justify-center text-amber-700 dark:text-amber-300 text-[10px] font-semibold px-1 text-center cursor-pointer"
        >
          <AlertTriangle className="w-3.5 h-3.5 mb-0.5 shrink-0" />
          <span>Preview error</span>
        </button>
      ) : (
        <div className="w-24 h-16 rounded-xl border border-dashed border-border bg-card flex flex-col items-center justify-center text-muted-foreground text-[10px] font-medium">
          <X className="w-4 h-4 mb-0.5 text-muted-foreground/70" />
          <span>{emptyLabel}</span>
        </div>
      )}
    </div>
  );
};

const AdminApplications = () => {
  const [applications, setApplications] = useState<CreatorApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'ready' | 'incomplete' | 'rejected'>('all');
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  // Inspection Modal State
  const [inspectItem, setInspectItem] = useState<CreatorApplicationItem | null>(null);

  // Reject Modal State
  const [rejectModalItem, setRejectModalItem] = useState<CreatorApplicationItem | null>(null);
  const [rejectReason, setRejectReason] = useState('Please upload a clearer, well-lit photo of your National ID and selfie.');
  const [customRejectReason, setCustomRejectReason] = useState('');

  const loadData = async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const data = await getAdminApplications({ throwOnError: true });
      setApplications(data);
    } catch (err: any) {
      console.error('Failed to load applications:', err);
      setLoadError(err?.message || 'Could not load creator applications from Supabase.');
      toast.error('Failed to load creator applications.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();

    const handleUpdate = () => loadData();
    window.addEventListener('applications_updated', handleUpdate);
    window.addEventListener('creators_updated', handleUpdate);
    return () => {
      window.removeEventListener('applications_updated', handleUpdate);
      window.removeEventListener('creators_updated', handleUpdate);
    };
  }, []);

  const handleApprove = async (app: CreatorApplicationItem, type: 'creator' | 'vip') => {
    setActionLoading(`${app.uid}-${type}`);
    try {
      await approveCreatorApplication(app.uid, type);
      toast.success(
        type === 'vip' 
          ? `👑 ${app.name} approved as VIP Creator!` 
          : `✅ ${app.name} approved as Verified Creator!`
      );
      if (inspectItem?.uid === app.uid) setInspectItem(null);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to approve application.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejectModalItem) return;
    const finalReason = customRejectReason.trim() || rejectReason;
    setActionLoading(`${rejectModalItem.uid}-reject`);
    try {
      await rejectCreatorApplication(rejectModalItem.uid, finalReason);
      toast.success(`Application rejected for ${rejectModalItem.name}. Notification sent.`);
      setRejectModalItem(null);
      setCustomRejectReason('');
      if (inspectItem?.uid === rejectModalItem.uid) setInspectItem(null);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to reject application.');
    } finally {
      setActionLoading(null);
    }
  };

  // Filter logic
  const filteredApps = applications.filter((app) => {
    const q = search.toLowerCase();
    const matchSearch =
      (app.name && app.name.toLowerCase().includes(q)) ||
      (app.legalName && app.legalName.toLowerCase().includes(q)) ||
      (app.email && app.email.toLowerCase().includes(q)) ||
      (app.phone && app.phone.toLowerCase().includes(q)) ||
      (app.nationalId && app.nationalId.toLowerCase().includes(q));

    if (!matchSearch) return false;

    if (filterTab === 'ready') return app.hasBothDocs && app.kycStatus !== 'rejected';
    if (filterTab === 'incomplete') return !app.hasBothDocs && app.kycStatus !== 'rejected';
    if (filterTab === 'rejected') return app.kycStatus === 'rejected';
    return true;
  });

  const readyCount = applications.filter(a => a.hasBothDocs && a.kycStatus !== 'rejected').length;
  const incompleteCount = applications.filter(a => !a.hasBothDocs && a.kycStatus !== 'rejected').length;
  const rejectedCount = applications.filter(a => a.kycStatus === 'rejected').length;

  return (
    <AdminLayout>
      <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
        
        {/* Header */}
        <section className="relative overflow-hidden flex flex-col md:flex-row md:items-center justify-between gap-5 rounded-2xl sm:rounded-3xl border border-border bg-card p-6 lg:p-8 shadow-sm dark:shadow-2xl">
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
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground mb-0.5">
                  Verification / Onboarding
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-2xl sm:text-3xl font-black text-foreground tracking-tight">
                    Creator Applications &amp; KYC Review
                  </h1>
                  <span className="text-xs bg-red-600 text-white font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider shadow-xs">
                    {applications.length} Pending
                  </span>
                </div>
              </div>
            </div>
            <p className="mt-2.5 max-w-2xl text-xs sm:text-sm font-medium leading-relaxed text-muted-foreground">
              Inspect submitted National IDs and verification selfies. Approve applicants as regular Creators or elevate them to VIP Creators.
            </p>
          </div>

          <div className="relative z-10 flex items-center gap-2 shrink-0 self-start md:self-center">
            <button
              onClick={loadData}
              disabled={loading}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-muted hover:bg-accent border border-border text-foreground text-xs font-bold transition-all cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-red-500' : ''}`} />
              Refresh
            </button>
          </div>
        </section>

        {/* Stats Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col justify-between">
            <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Total Queue</span>
            <div className="flex items-baseline justify-between mt-2">
              <span className="text-2xl sm:text-3xl font-black tabular-nums text-foreground">{applications.length}</span>
              <span className="text-xs text-muted-foreground font-medium">Applicants</span>
            </div>
          </div>

          <div className="bg-card border border-emerald-200/80 dark:border-emerald-500/20 rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col justify-between">
            <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">Ready for Review</span>
            <div className="flex items-baseline justify-between mt-2">
              <span className="text-2xl sm:text-3xl font-black tabular-nums text-emerald-600 dark:text-emerald-400">{readyCount}</span>
              <span className="text-[10px] text-emerald-700/80 dark:text-emerald-500/80 font-bold uppercase">ID + Selfie OK</span>
            </div>
          </div>

          <div className="bg-card border border-amber-200/80 dark:border-amber-500/20 rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col justify-between">
            <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">Awaiting Docs</span>
            <div className="flex items-baseline justify-between mt-2">
              <span className="text-2xl sm:text-3xl font-black tabular-nums text-amber-600 dark:text-amber-400">{incompleteCount}</span>
              <span className="text-[10px] text-amber-700/80 dark:text-amber-500/80 font-bold uppercase">Missing Photos</span>
            </div>
          </div>

          <div className="bg-card border border-red-200/80 dark:border-red-500/20 rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col justify-between">
            <span className="text-[11px] font-bold text-red-700 dark:text-red-400 uppercase tracking-wider">Needs Resubmit</span>
            <div className="flex items-baseline justify-between mt-2">
              <span className="text-2xl sm:text-3xl font-black tabular-nums text-red-600 dark:text-red-400">{rejectedCount}</span>
              <span className="text-[10px] text-red-700/80 dark:text-red-500/80 font-bold uppercase">Rejected KYC</span>
            </div>
          </div>
        </div>

        {/* Filter and Search Bar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-card p-3 rounded-2xl border border-border shadow-xs">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search applicant name, legal name, ID number, email, phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-background border border-border focus:border-primary/60 rounded-xl pl-10 pr-4 py-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/15"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-hide no-scrollbar">
            <button
              onClick={() => setFilterTab('all')}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
                filterTab === 'all'
                  ? 'bg-red-600 text-white shadow-xs'
                  : 'bg-muted text-muted-foreground hover:text-foreground hover:bg-accent'
              }`}
            >
              All ({applications.length})
            </button>
            <button
              onClick={() => setFilterTab('ready')}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
                filterTab === 'ready'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-muted text-muted-foreground hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-accent'
              }`}
            >
              Ready ({readyCount})
            </button>
            <button
              onClick={() => setFilterTab('incomplete')}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
                filterTab === 'incomplete'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'bg-muted text-muted-foreground hover:text-amber-700 dark:hover:text-amber-400 hover:bg-accent'
              }`}
            >
              Missing Docs ({incompleteCount})
            </button>
            <button
              onClick={() => setFilterTab('rejected')}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
                filterTab === 'rejected'
                  ? 'bg-red-600 text-white shadow-xs'
                  : 'bg-muted text-muted-foreground hover:text-red-700 dark:hover:text-red-400 hover:bg-accent'
              }`}
            >
              Rejected ({rejectedCount})
            </button>
          </div>
        </div>

        {/* Applications List */}
        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-8 h-8 text-red-500 animate-spin" />
            <p className="text-xs text-muted-foreground font-bold uppercase tracking-wider">Loading Applications...</p>
          </div>
        ) : loadError ? (
          <div className="bg-card border border-red-200 dark:border-red-500/30 rounded-3xl p-10 text-center flex flex-col items-center justify-center shadow-sm">
            <div className="w-14 h-14 rounded-2xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/25 flex items-center justify-center text-red-600 dark:text-red-400 mb-4">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h3 className="text-base font-black text-foreground">Failed to Load Applications</h3>
            <p className="text-xs text-muted-foreground max-w-md mt-1">{loadError}</p>
            <button
              type="button"
              onClick={loadData}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        ) : filteredApps.length === 0 ? (
          <div className="bg-card border border-border rounded-3xl p-12 text-center flex flex-col items-center justify-center shadow-sm">
            <div className="w-16 h-16 rounded-2xl bg-muted border border-border flex items-center justify-center text-muted-foreground mb-4">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="text-base font-black text-foreground">No Applications Found</h3>
            <p className="text-xs text-muted-foreground max-w-sm mt-1">
              {search
                ? `No applications matched "${search}". Try clearing your search.`
                : 'All creator applications have been reviewed. New submissions will appear here automatically.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {filteredApps.map((app) => {
              const avatarUrl = resolveUserAvatar(app.avatar, app.name);
              const isWorking = actionLoading?.startsWith(app.uid);

              return (
                <div
                  key={app.uid}
                  className="bg-card border border-border hover:border-slate-300 dark:hover:border-zinc-700 rounded-2xl sm:rounded-3xl p-5 sm:p-6 transition-all shadow-sm hover:shadow-md dark:shadow-xl dark:shadow-black/30 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
                >
                  {/* Main Body: Identity + Metadata + Document Thumbnails */}
                  <div className="flex-1 min-w-0 space-y-4">
                    {/* Row 1: Avatar, Name, Badges & Contact */}
                    <div className="flex items-start gap-4">
                      <img
                        src={avatarUrl}
                        alt={app.name}
                        className="w-14 h-14 rounded-2xl object-cover border border-border shrink-0 bg-muted shadow-xs"
                      />
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-black text-foreground truncate">{app.name}</h3>
                          {app.isVip && (
                            <span className="bg-amber-50 border border-amber-200 text-amber-700 dark:bg-amber-500/15 dark:border-amber-500/30 dark:text-amber-300 text-[10px] font-black px-2.5 py-0.5 rounded-full flex items-center gap-1">
                              <Crown className="w-3 h-3" /> VIP Requested
                            </span>
                          )}
                          <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border uppercase tracking-wider ${
                            app.kycStatus === 'verified'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-500/25 dark:text-emerald-300'
                              : app.kycStatus === 'rejected'
                              ? 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-red-500/15 dark:border-red-500/25 dark:text-red-300'
                              : app.hasBothDocs
                              ? 'bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-500/15 dark:border-blue-500/25 dark:text-blue-300'
                              : 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-500/15 dark:border-amber-500/25 dark:text-amber-300'
                          }`}>
                            {app.kycStatus === 'verified' ? 'Verified' : app.kycStatus === 'rejected' ? 'Rejected' : app.hasBothDocs ? 'Ready for Review' : 'Missing Photos'}
                          </span>
                        </div>

                        {/* Contact & Meta */}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          {app.email && (
                            <div className="flex items-center gap-1.5 min-w-0">
                              <Mail className="w-3.5 h-3.5 text-muted-foreground/80 shrink-0" />
                              <span className="truncate">{app.email}</span>
                            </div>
                          )}
                          {app.phone && (
                            <div className="flex items-center gap-1.5">
                              <Phone className="w-3.5 h-3.5 text-muted-foreground/80 shrink-0" />
                              <span className="tabular-nums">{app.phone}</span>
                            </div>
                          )}
                          <div className="flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-muted-foreground/80 shrink-0" />
                            <span>Submitted {new Date(app.createdAt).toLocaleDateString()}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Row 2: Full-Width Legal KYC Details + Visual Document Previews */}
                    <div className="flex flex-col md:flex-row md:items-stretch gap-3">
                      {/* Legal KYC Details Badge Strip */}
                      <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div className="bg-muted/60 border border-border rounded-xl px-3.5 py-2.5 flex flex-col justify-center min-w-0">
                          <span className="text-[10px] uppercase tracking-wider font-bold text-muted-foreground mb-0.5">Legal Name</span>
                          <span className="text-xs font-semibold text-foreground truncate block">
                            {app.legalName || <span className="text-muted-foreground/75 italic font-normal">Not provided</span>}
                          </span>
                        </div>
                        <div className="bg-muted/60 border border-border rounded-xl px-3.5 py-2.5 flex flex-col justify-center min-w-0">
                          <span className="text-[10px] uppercase tracking-wider font-bold text-muted-foreground mb-0.5">National ID #</span>
                          <span className="text-xs font-mono font-semibold text-foreground truncate block">
                            {app.nationalId || <span className="text-muted-foreground/75 italic font-sans font-normal">Not provided</span>}
                          </span>
                        </div>
                        <div className="bg-muted/60 border border-border rounded-xl px-3.5 py-2.5 flex flex-col justify-center min-w-0">
                          <span className="text-[10px] uppercase tracking-wider font-bold text-muted-foreground mb-0.5">Date of Birth</span>
                          <span className="text-xs font-semibold text-foreground tabular-nums whitespace-nowrap truncate block">
                            {app.dob || <span className="text-muted-foreground/75 italic font-normal">Not provided</span>}
                          </span>
                        </div>
                      </div>

                      {/* Visual KYC Document Thumbnails */}
                      <div className="flex items-center justify-center sm:justify-start gap-3 shrink-0 bg-muted/50 px-3.5 py-2.5 rounded-2xl border border-border">
                        <ApplicationDocThumb
                          label="National ID"
                          icon={<FileText className="w-3 h-3 text-red-500" />}
                          src={app.idDocUrl}
                          emptyLabel="No ID"
                          onInspect={() => setInspectItem(app)}
                        />
                        <ApplicationDocThumb
                          label="Selfie w/ ID"
                          icon={<Camera className="w-3 h-3 text-red-500" />}
                          src={app.selfieUrl}
                          emptyLabel="No Selfie"
                          onInspect={() => setInspectItem(app)}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Actions */}
                  <div className="flex flex-col sm:flex-row lg:flex-col gap-2 shrink-0 lg:w-48 lg:border-l lg:border-border lg:pl-5">
                    {/* Inspect Documents Button */}
                    <button
                      type="button"
                      onClick={() => setInspectItem(app)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-muted/70 hover:bg-muted text-foreground border border-border text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Eye className="w-4 h-4 text-muted-foreground" />
                      Inspect Documents
                    </button>

                    {/* Approve as VIP Creator */}
                    <button
                      type="button"
                      disabled={isWorking || !app.hasBothDocs}
                      title={!app.hasBothDocs ? 'Applicant must upload both National ID and selfie before approval' : 'Approve as VIP Creator'}
                      onClick={() => handleApprove(app, 'vip')}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-600 hover:to-yellow-600 text-amber-950 font-black text-xs uppercase tracking-wider border border-amber-600/20 transition-all flex items-center justify-center gap-1.5 shadow-sm shadow-amber-500/20 disabled:opacity-45 disabled:shadow-none disabled:cursor-not-allowed cursor-pointer"
                    >
                      {actionLoading === `${app.uid}-vip` ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Crown className="w-3.5 h-3.5" />
                      )}
                      Approve as VIP
                    </button>

                    {/* Approve as Regular Creator */}
                    <button
                      type="button"
                      disabled={isWorking || !app.hasBothDocs}
                      title={!app.hasBothDocs ? 'Applicant must upload both National ID and selfie before approval' : 'Approve as Verified Creator'}
                      onClick={() => handleApprove(app, 'creator')}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 shadow-sm shadow-emerald-600/20 disabled:opacity-45 disabled:shadow-none disabled:cursor-not-allowed cursor-pointer"
                    >
                      {actionLoading === `${app.uid}-creator` ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      Approve as Creator
                    </button>

                    {/* Reject / Resubmit */}
                    <button
                      type="button"
                      disabled={isWorking}
                      onClick={() => setRejectModalItem(app)}
                      className="w-full px-3.5 py-2 rounded-xl bg-red-50 hover:bg-red-600 text-red-700 hover:text-white border border-red-200 dark:bg-red-500/10 dark:hover:bg-red-600 dark:text-red-400 dark:hover:text-white dark:border-red-500/20 text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Reject / Resubmit
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ========================================================================= */}
        {/* Full Document Inspection Modal */}
        {/* ========================================================================= */}
        {inspectItem && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/75 dark:bg-black/85 backdrop-blur-sm animate-in fade-in overflow-y-auto">
            <div className="bg-card border border-border rounded-3xl p-6 sm:p-8 max-w-4xl w-full shadow-2xl relative my-auto space-y-6">
              
              {/* Modal Top Bar */}
              <div className="flex items-center justify-between border-b border-border pb-4">
                <div className="flex items-center gap-3">
                  <img
                    src={resolveUserAvatar(inspectItem.avatar, inspectItem.name)}
                    alt={inspectItem.name}
                    className="w-12 h-12 rounded-xl object-cover border border-border bg-muted"
                  />
                  <div>
                    <h3 className="text-lg font-black text-foreground flex items-center gap-2">
                      {inspectItem.name}
                      {inspectItem.isVip && (
                        <span className="text-[10px] bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 px-2 py-0.5 rounded-full font-bold flex items-center gap-1">
                          <Crown className="w-3 h-3" /> VIP Requested
                        </span>
                      )}
                    </h3>
                    <p className="text-xs text-muted-foreground">KYC Verification Dossier &amp; ID Match</p>
                  </div>
                </div>

                <button
                  onClick={() => setInspectItem(null)}
                  className="w-9 h-9 rounded-full bg-muted border border-border hover:bg-accent flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Legal Info Summary Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-muted/60 border border-border rounded-2xl p-4 text-xs">
                <div>
                  <span className="text-[10px] font-bold text-muted-foreground uppercase block">Legal Name</span>
                  <span className="text-foreground font-bold">{inspectItem.legalName || 'N/A'}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-muted-foreground uppercase block">National ID / Passport</span>
                  <span className="text-foreground font-mono font-bold">{inspectItem.nationalId || 'N/A'}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-muted-foreground uppercase block">Date of Birth</span>
                  <span className="text-foreground font-bold tabular-nums">{inspectItem.dob || 'N/A'}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-muted-foreground uppercase block">Phone</span>
                  <span className="text-foreground font-mono font-bold">{inspectItem.phone || 'N/A'}</span>
                </div>
              </div>

              {/* Side-by-Side Photos */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* National ID Photo */}
                <div className="bg-muted/50 border border-border rounded-2xl p-4 flex flex-col space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-red-500" />
                      1. National ID Document
                    </span>
                    {inspectItem.idDocUrl && (
                      <a
                        href={inspectItem.idDocUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[10px] font-bold text-red-600 dark:text-red-400 hover:underline flex items-center gap-1"
                      >
                        Open Full Res <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  {inspectItem.idDocUrl ? (
                    <div className="aspect-[4/3] rounded-xl overflow-hidden bg-muted/80 dark:bg-black border border-border flex items-center justify-center">
                      <img
                        src={inspectItem.idDocUrl}
                        alt="National ID"
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                  ) : (
                    <div className="aspect-[4/3] rounded-xl bg-muted border border-dashed border-border flex flex-col items-center justify-center text-muted-foreground text-xs">
                      <AlertTriangle className="w-6 h-6 text-amber-500 mb-1" />
                      <span>ID Document not uploaded</span>
                    </div>
                  )}
                </div>

                {/* Verification Selfie Photo */}
                <div className="bg-muted/50 border border-border rounded-2xl p-4 flex flex-col space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
                      <Camera className="w-4 h-4 text-red-500" />
                      2. Verification Selfie (Holding ID)
                    </span>
                    {inspectItem.selfieUrl && (
                      <a
                        href={inspectItem.selfieUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[10px] font-bold text-red-600 dark:text-red-400 hover:underline flex items-center gap-1"
                      >
                        Open Full Res <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  {inspectItem.selfieUrl ? (
                    <div className="aspect-[4/3] rounded-xl overflow-hidden bg-muted/80 dark:bg-black border border-border flex items-center justify-center">
                      <img
                        src={inspectItem.selfieUrl}
                        alt="Verification Selfie"
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                  ) : (
                    <div className="aspect-[4/3] rounded-xl bg-muted border border-dashed border-border flex flex-col items-center justify-center text-muted-foreground text-xs">
                      <AlertTriangle className="w-6 h-6 text-amber-500 mb-1" />
                      <span>Selfie not uploaded</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Bottom Actions */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-border">
                <button
                  type="button"
                  onClick={() => {
                    setRejectModalItem(inspectItem);
                  }}
                  className="w-full sm:w-auto px-5 py-3 rounded-xl bg-red-50 hover:bg-red-600 text-red-700 hover:text-white border border-red-200 dark:bg-red-600/10 dark:hover:bg-red-600 dark:text-red-400 dark:hover:text-white dark:border-red-500/20 text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <XCircle className="w-4 h-4" /> Reject / Request Resubmit
                </button>

                <div className="flex items-center gap-3 w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={!inspectItem.hasBothDocs}
                    title={!inspectItem.hasBothDocs ? 'Applicant must upload both National ID and selfie before approval' : 'Approve as Verified Creator'}
                    onClick={() => handleApprove(inspectItem, 'creator')}
                    className="flex-1 sm:flex-initial px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 shadow-sm shadow-emerald-600/25 disabled:opacity-45 disabled:shadow-none disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Check className="w-4 h-4" /> Approve as Creator
                  </button>

                  <button
                    type="button"
                    disabled={!inspectItem.hasBothDocs}
                    title={!inspectItem.hasBothDocs ? 'Applicant must upload both National ID and selfie before approval' : 'Approve as VIP Creator'}
                    onClick={() => handleApprove(inspectItem, 'vip')}
                    className="flex-1 sm:flex-initial px-5 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-600 hover:to-yellow-600 text-amber-950 font-black text-xs uppercase tracking-wider border border-amber-600/20 transition-all flex items-center justify-center gap-2 shadow-sm shadow-amber-500/25 disabled:opacity-45 disabled:shadow-none disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Crown className="w-4 h-4" /> Approve as VIP
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* Rejection / Resubmit Modal */}
        {/* ========================================================================= */}
        {rejectModalItem && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 dark:bg-black/80 backdrop-blur-sm animate-in fade-in">
            <div className="bg-card border border-red-200 dark:border-red-900/40 rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl relative text-left space-y-4">
              <button
                onClick={() => setRejectModalItem(null)}
                className="absolute top-5 right-5 text-muted-foreground hover:text-foreground p-1 rounded-full hover:bg-muted transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 dark:bg-red-600/15 dark:border-red-500/30 flex items-center justify-center text-red-600 dark:text-red-500">
                <ShieldAlert className="w-6 h-6" />
              </div>

              <div>
                <h3 className="text-xl font-black text-foreground">Reject / Request Resubmission</h3>
                <p className="text-xs text-muted-foreground mt-1">
                  Specify the reason why <strong className="text-foreground">{rejectModalItem.name}</strong>'s documents cannot be accepted. An immediate notification will be sent to them.
                </p>
              </div>

              <div className="space-y-2 pt-2">
                <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                  Select Quick Reason:
                </label>
                {[
                  'Please upload a clearer, well-lit photo of your National ID and selfie.',
                  'Selfie photo does not match the person pictured on the National ID.',
                  'National ID document is expired or illegible.',
                  'Missing legal name or ID number mismatch.',
                ].map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => {
                      setRejectReason(reason);
                      setCustomRejectReason('');
                    }}
                    className={`w-full text-left p-3 rounded-xl border text-xs transition-all cursor-pointer ${
                      rejectReason === reason && !customRejectReason
                        ? 'border-red-500 bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-white font-bold'
                        : 'border-border bg-muted/50 text-muted-foreground hover:text-foreground hover:bg-muted'
                    }`}
                  >
                    {reason}
                  </button>
                ))}
              </div>

              <div className="space-y-1 pt-2">
                <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                  Or Custom Reason:
                </label>
                <textarea
                  rows={2}
                  value={customRejectReason}
                  onChange={(e) => setCustomRejectReason(e.target.value)}
                  placeholder="Enter specific instructions for the creator..."
                  className="w-full bg-background border border-border focus:border-red-500 rounded-xl p-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setRejectModalItem(null)}
                  className="flex-1 py-3 rounded-xl bg-muted hover:bg-accent text-foreground font-bold text-xs uppercase tracking-wider border border-border transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={Boolean(actionLoading)}
                  onClick={handleConfirmReject}
                  className="flex-1 py-3 rounded-xl bg-red-600 hover:bg-red-700 dark:hover:bg-red-500 text-white font-black text-xs uppercase tracking-wider transition-all shadow-sm shadow-red-600/25 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
                >
                  {actionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirm Rejection'}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </AdminLayout>
  );

  function handleConfirmReject() {
    handleRejectConfirm();
  }
};

export default AdminApplications;

