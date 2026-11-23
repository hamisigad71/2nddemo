import { useState, useEffect } from 'react';
import { Search, Users, UserX, UserCheck, Check, X, ShieldAlert, Loader2, Trash2, AlertTriangle } from 'lucide-react';
import AdminLayout from './AdminLayout';
import { supabase } from '../../lib/supabase';
import { getAdminUsers, updateUserStatus, deleteUserAccount, setCreatorVerified } from '../../lib/db';
import { toast } from '../../context/ToastContext';
import { resolveUserAvatar } from '../../lib/avatar';
import { formatLastSeenStatus } from '../../lib/dateUtils';

const statusStyles: Record<string, string> = {
  active: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
  banned: 'text-red-400 bg-red-500/10 border-red-500/20',
  suspended: 'text-yellow-400 bg-yellow-500/10 border-yellow-500/20',
};

const AdminUsers = () => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [usersList, setUsersList] = useState<any[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);

  const [view, setView] = useState<'list' | 'kyc'>(() => {
    try {
      return new URLSearchParams(window.location.search).get('view') === 'kyc' ? 'kyc' : 'list';
    } catch {
      return 'list';
    }
  });
  const [pendingUsers, setPendingUsers] = useState<any[]>([]);
  const [kycDocumentUrls, setKycDocumentUrls] = useState<Record<string, { id: string | null; selfie: string | null }>>({});
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const [deleteModalUser, setDeleteModalUser] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleDeleteUser = async () => {
    if (!deleteModalUser) return;
    const target = deleteModalUser;
    setDeleting(true);
    // Instant optimistic removal from UI
    setUsersList(prev => prev.filter(u => u.id !== target.id));
    setDeleteModalUser(null);
    try {
      const success = await deleteUserAccount(target.id);
      if (success) {
        toast.success(`Subscriber ${target.name} permanently deleted.`);
      } else {
        toast.error('Failed to delete subscriber.');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Error deleting subscriber.');
    } finally {
      setDeleting(false);
      await fetchUsers();
    }
  };

  const fetchUsers = async () => {
    try {
      setLoadingUsers(true);
      const data = await getAdminUsers();
      setUsersList(data);
    } catch (err) {
      console.error('Failed to load subscribers:', err);
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  useEffect(() => {
    if (view === 'kyc') fetchPending();
  }, [view]);

  const fetchPending = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .or('kyc_status.eq.pending,kyc_id_url.not.is.null,kyc_selfie_url.not.is.null')
        .order('created_at', { ascending: false, nullsFirst: false })
        .limit(500);
      if (error) throw error;
      const users = (data || []).filter((u: any) =>
        u.kyc_status === 'pending' ||
        ((u.kyc_id_url || u.kyc_selfie_url) && u.kyc_status !== 'verified')
      );
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith('tgd_creator_profile_')) {
            const uid = key.replace('tgd_creator_profile_', '');
            const local = JSON.parse(localStorage.getItem(key) || '{}');
            const existing = users.find((u: any) => u.uid === uid);
            if (existing) {
              if (!existing.kyc_id_url && local.kyc_id_url) existing.kyc_id_url = local.kyc_id_url;
              if (!existing.kyc_selfie_url && local.kyc_selfie_url) existing.kyc_selfie_url = local.kyc_selfie_url;
              if (!existing.legal_name && local.legalName) existing.legal_name = local.legalName;
              if (!existing.national_id_number && local.nationalId) existing.national_id_number = local.nationalId;
              if (!existing.dob && local.dob) existing.dob = local.dob;
            } else if ((local.kyc_status === 'pending' || local.kyc_id_url || local.kyc_selfie_url) && local.kyc_status !== 'verified') {
              users.push({
                uid,
                name: local.name || local.display_name || 'Creator',
                legal_name: local.legalName,
                national_id_number: local.nationalId,
                dob: local.dob,
                kyc_id_url: local.kyc_id_url,
                kyc_selfie_url: local.kyc_selfie_url,
                kyc_status: 'pending',
                avatar: local.avatar,
                created_at: new Date().toISOString()
              });
            }
          }
        }
        const pendingQueue = JSON.parse(localStorage.getItem('pending_creator_kyc') || '[]');
        if (Array.isArray(pendingQueue)) {
          for (const item of pendingQueue) {
            if (!item?.uid) continue;
            const existing = users.find((u: any) => u.uid === item.uid);
            if (existing) {
              if (!existing.kyc_id_url && item.kyc_id_url) existing.kyc_id_url = item.kyc_id_url;
              if (!existing.kyc_selfie_url && item.kyc_selfie_url) existing.kyc_selfie_url = item.kyc_selfie_url;
              if (!existing.legal_name && item.legal_name) existing.legal_name = item.legal_name;
              if (!existing.national_id_number && item.national_id) existing.national_id_number = item.national_id;
              if (!existing.dob && item.dob) existing.dob = item.dob;
            } else {
              users.push({
                uid: item.uid,
                name: item.display_name || 'Creator',
                legal_name: item.legal_name,
                national_id_number: item.national_id,
                dob: item.dob,
                kyc_id_url: item.kyc_id_url,
                kyc_selfie_url: item.kyc_selfie_url,
                kyc_status: 'pending',
                avatar: item.avatar_url,
                created_at: item.submitted_at || new Date().toISOString()
              });
            }
          }
        }
      } catch {}
      setPendingUsers(users);
      const resolveDocUrl = async (rawUrl: string | null | undefined) => {
        if (!rawUrl) return null;
        if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://') || rawUrl.startsWith('data:')) {
          return rawUrl;
        }
        const cleanPath = rawUrl.replace(/^kyc-documents\//, '').replace(/^kyc\//, '');
        const { data, error } = await supabase.storage.from('kyc-documents').createSignedUrl(cleanPath, 60 * 60);
        if (error) {
          const { data: pubData } = supabase.storage.from('kyc-documents').getPublicUrl(cleanPath);
          return pubData?.publicUrl || null;
        }
        return data?.signedUrl || null;
      };

      const documentUrls = await Promise.all(users.map(async user => {
        const [idUrl, selfieUrl] = await Promise.all([
          resolveDocUrl(user.kyc_id_url),
          resolveDocUrl(user.kyc_selfie_url),
        ]);
        return [user.uid, {
          id: idUrl,
          selfie: selfieUrl,
        }] as const;
      }));
      setKycDocumentUrls(Object.fromEntries(documentUrls));
    } catch (err: any) {
      console.error('Failed to load pending KYC applications:', err);
      toast.error(err?.message || 'Failed to load pending identity verification applications.');
    } finally {
      setLoading(false);
    }
  };

  const handleKycAction = async (id: string, newStatus: 'verified' | 'rejected') => {
    setActionLoading(id);
    try {
      const applicant = pendingUsers.find(user => user.uid === id);
      if (newStatus === 'verified' && (
        !applicant?.legal_name?.trim() ||
        !applicant?.national_id_number?.trim() ||
        !applicant?.dob ||
        !applicant?.kyc_id_url ||
        !applicant?.kyc_selfie_url ||
        !kycDocumentUrls[id]?.id ||
        !kycDocumentUrls[id]?.selfie
      )) {
        throw new Error('Cannot approve KYC until all identity details and proof documents are submitted.');
      }
      await setCreatorVerified(id, newStatus === 'verified');

      setPendingUsers(prev => prev.filter(u => u.uid !== id));
      setKycDocumentUrls(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      toast.success(newStatus === 'verified' ? 'Identity verified! User granted blue verified badge.' : 'KYC rejected.');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update KYC status');
    } finally {
      setActionLoading(null);
    }
  };

  const handleToggleBan = async (userId: string, currentStatus: string) => {
    const isCurrentlySuspended = currentStatus === 'banned' || currentStatus === 'suspended';
    const newStatus = isCurrentlySuspended ? 'active' : 'suspended';
    try {
      await updateUserStatus(userId, newStatus as any);
      setUsersList(prev => prev.map(u => u.id === userId ? { ...u, status: newStatus } : u));
      toast.success(newStatus === 'suspended' ? 'Account suspended & user signed out' : 'Account restored successfully');
    } catch {
      toast.error('Failed to update user status');
    }
  };

  const filtered = usersList.filter(u => {
    const presence = formatLastSeenStatus(u.last_seen);
    const matchFilter =
      filter === 'all'
        ? true
        : filter === 'online'
          ? presence.isOnline
          : u.status === filter;
    const matchSearch = (u.name || '').toLowerCase().includes(search.toLowerCase()) || 
                        (u.email || '').toLowerCase().includes(search.toLowerCase());
    return matchFilter && matchSearch;
  });

  return (
    <AdminLayout>
      <div className="p-4 md:p-6 lg:p-8 space-y-8 max-w-7xl mx-auto custom-scrollbar overflow-y-auto">

        {/* Premium Header Section */}
        <section className="relative overflow-hidden flex flex-col sm:flex-row sm:items-end justify-between gap-6 rounded-2xl sm:rounded-3xl border border-border bg-card p-6 lg:p-8 shadow-sm dark:shadow-2xl">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-primary/70 via-rose-400/40 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-primary/[0.06] dark:bg-primary/10 blur-3xl"
          />
          
          <div className="relative z-10 flex-1">
            <div className="flex items-center gap-3.5 mb-2">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-red-200/80 bg-red-50 text-red-600 shadow-xs dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-400">
                <Users className="w-5 h-5" />
              </div>
              <h1 className="text-2xl sm:text-3xl md:text-4xl font-black text-foreground tracking-tight">Subscriber / Fan Management</h1>
            </div>
            <p className="text-muted-foreground text-sm font-medium max-w-xl leading-relaxed mb-6">
              View and manage all registered subscribers and fans directly from the live database. Manage bans, verification, and subscriber activity.
            </p>
            
            <div className="flex items-center gap-2">
              <button 
                onClick={() => setView('list')}
                className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all duration-300 ${
                  view === 'list' 
                    ? 'bg-red-600 text-white shadow-sm shadow-red-600/20 border border-red-500 scale-100' 
                    : 'bg-muted text-muted-foreground hover:text-foreground border border-border hover:bg-accent'
                }`}
              >
                All Subscribers ({usersList.length})
              </button>
              <button 
                onClick={() => setView('kyc')}
                className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all duration-300 relative ${
                  view === 'kyc' 
                    ? 'bg-red-600 text-white shadow-sm shadow-red-600/20 border border-red-500 scale-100' 
                    : 'bg-muted text-muted-foreground hover:text-foreground border border-border hover:bg-accent'
                }`}
              >
                ID Verifications / KYC
                {pendingUsers.length > 0 && (
                  <span className="ml-2 w-2 h-2 rounded-full bg-red-400 inline-block animate-pulse"></span>
                )}
              </button>
            </div>
          </div>
        </section>

        {view === 'list' ? (
          <>
            {/* Search and Filters Bar */}
            <div className="flex flex-col md:flex-row items-center justify-between gap-4">
              <div className="relative w-full md:w-96">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                <input
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search subscribers by name or email..."
                  className="w-full bg-[#0d0e12] border border-zinc-800 pl-11 pr-4 py-3.5 rounded-2xl text-white text-sm font-medium focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500/50 transition-all placeholder:text-zinc-600 shadow-sm"
                />
              </div>
              
              <div className="flex items-center gap-2 w-full md:w-auto overflow-x-auto no-scrollbar pb-2 md:pb-0">
                <div className="flex bg-[#0d0e12] border border-zinc-800 p-1.5 rounded-2xl">
                  {['all', 'online', 'active', 'banned'].map(s => (
                    <button
                      key={s}
                      onClick={() => setFilter(s)}
                      className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                        filter === s 
                          ? 'bg-red-600 text-white shadow-lg shadow-red-600/20 border border-red-500' 
                          : 'text-zinc-400 hover:text-white hover:bg-zinc-800/50 border border-transparent'
                      }`}
                    >
                      {s === 'online' && (
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      )}
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Extravagant Table */}
            <div className="bg-[#0d0e12] border border-zinc-800/80 rounded-3xl overflow-hidden shadow-2xl">
              <div className="overflow-x-auto min-h-[300px]">
                {loadingUsers ? (
                  <div className="flex flex-col items-center justify-center py-20 text-zinc-500">
                    <Loader2 className="w-8 h-8 animate-spin text-red-500 mb-3" />
                    <span className="text-sm">Loading live subscribers from database...</span>
                  </div>
                ) : filtered.length === 0 ? (
                  <div className="py-20 text-center text-sm text-zinc-500">
                    No subscribers matching criteria. New subscriber registrations will appear here immediately.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#0d0e12] border-b border-zinc-800">
                        <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-zinc-500 pl-8">Subscriber profile</th>
                        <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-zinc-500">Account Type</th>
                        <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-zinc-500">Subscriptions</th>
                        <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-zinc-500">Total Spent</th>
                        <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-zinc-500">Account Status</th>
                        <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-zinc-500">Last Active</th>
                        <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-zinc-500">Date Joined</th>
                        <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-zinc-500 text-right pr-8">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/50">
                      {filtered.map(u => (
                        <tr key={u.id} className="group hover:bg-[#0d0e12]/50 transition-colors">
                          <td className="px-6 py-4 pl-8">
                            <div className="flex items-center gap-4">
                              <div className="relative shrink-0 w-12 h-12">
                                <img src={u.img} alt={u.name} className="w-full h-full rounded-full object-cover border-2 border-zinc-800 group-hover:border-red-500/50 transition-colors" />
                                <div className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-[#0d0e12] ${u.status === 'active' ? 'bg-emerald-500' : 'bg-red-500'}`}></div>
                              </div>
                              <div>
                                <div className="font-bold text-white text-sm group-hover:text-red-400 transition-colors">{u.name}</div>
                                <div className="text-[11px] text-zinc-500 font-medium">{u.email}</div>
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <span className="text-xs font-semibold px-2.5 py-1 rounded-md bg-zinc-800/60 text-zinc-300 border border-zinc-700/50 uppercase text-[10px] tracking-wider">
                              {u.type}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-1.5 font-bold text-white text-sm">
                              <span className="text-zinc-400">{u.subs} active</span>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <span className="font-black text-red-500 text-sm drop-shadow-md">{u.spent}</span>
                          </td>
                          <td className="px-6 py-4">
                            <span className={`inline-flex items-center gap-1.5 text-[10px] uppercase tracking-widest font-black px-3 py-1.5 rounded-full border ${statusStyles[u.status] || statusStyles.active}`}>
                              {u.status}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            {(() => {
                              const presence = formatLastSeenStatus(u.last_seen);
                              return (
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`relative flex h-2 w-2 rounded-full shrink-0 ${
                                      presence.isOnline ? 'bg-emerald-400' : 'bg-zinc-600'
                                    }`}
                                  >
                                    {presence.isOnline && (
                                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                                    )}
                                  </span>
                                  <span
                                    className={`text-xs font-semibold whitespace-nowrap ${
                                      presence.isOnline ? 'text-emerald-400' : 'text-zinc-400'
                                    }`}
                                  >
                                    {presence.label}
                                  </span>
                                </div>
                              );
                            })()}
                          </td>
                          <td className="px-6 py-4 text-zinc-400 text-xs font-medium">
                            {u.joined}
                          </td>
                          <td className="px-6 py-4 pr-8 text-right">
                            <div className="flex items-center justify-end gap-2">
                              {u.status === 'active' ? (
                                <button 
                                  onClick={() => handleToggleBan(u.id, u.status)}
                                  className="px-3 py-1.5 bg-muted/60 text-foreground border border-border hover:text-amber-600 dark:hover:text-amber-400 text-[11px] uppercase tracking-wider font-black rounded-xl transition-all active:scale-95 flex items-center gap-1.5"
                                  title="Suspend Subscriber"
                                >
                                  <UserX className="w-3.5 h-3.5" /> Suspend
                                </button>
                              ) : (
                                <button 
                                  onClick={() => handleToggleBan(u.id, u.status)}
                                  className="px-3 py-1.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 hover:bg-emerald-600 hover:text-white text-[11px] uppercase tracking-wider font-black rounded-xl transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
                                  title="Unsuspend Subscriber and restore account"
                                >
                                  <UserCheck className="w-3.5 h-3.5" /> Unsuspend
                                </button>
                              )}
                              <button
                                onClick={() => setDeleteModalUser(u)}
                                className="px-3 py-1.5 bg-red-600/10 text-red-600 dark:text-red-400 border border-red-500/30 hover:bg-red-600 hover:text-white text-[11px] uppercase tracking-wider font-black rounded-xl transition-all active:scale-95 flex items-center gap-1.5"
                                title="Permanently Delete Account"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="space-y-6">
            {loading ? (
              <div className="flex justify-center py-24">
                <Loader2 className="w-8 h-8 animate-spin text-red-500" />
              </div>
            ) : pendingUsers.length === 0 ? (
              <div className="bg-card border border-border rounded-3xl p-16 flex flex-col items-center justify-center text-center shadow-sm dark:shadow-2xl">
                <div className="w-20 h-20 rounded-full bg-muted border border-border flex items-center justify-center mb-5">
                  <ShieldAlert className="w-10 h-10 text-muted-foreground" />
                </div>
                <h3 className="text-2xl font-black text-foreground mb-2">No Pending Approvals</h3>
                <p className="text-muted-foreground max-w-sm">All identity verifications have been processed. Great job keeping the queue perfectly clean!</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {pendingUsers.map(user => (
                  <div key={user.uid} className="bg-card border border-border rounded-3xl p-6 shadow-sm hover:shadow-md dark:shadow-xl flex flex-col justify-between transition-all">
                    <div>
                      <div className="flex items-center gap-4 mb-4">
                        <img src={resolveUserAvatar(user.avatar, user.name)} alt="avatar" className="w-12 h-12 rounded-xl object-cover border border-border bg-muted shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold text-foreground text-base flex items-center gap-2 flex-wrap">
                            <span className="truncate">{user.name}</span>
                            <span className="text-xs bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/25 px-2 py-0.5 rounded-full font-mono">
                              @{String(user.username || user.handle || user.name || 'creator').replace(/^@+/, '')}
                            </span>
                          </div>
                          <div className="text-xs text-muted-foreground truncate">{user.email}</div>
                          <div className="text-[10px] text-muted-foreground uppercase font-black mt-1">
                            Role: <span className="text-red-600 dark:text-red-400">{user.role || 'creator'}</span>
                          </div>
                        </div>
                      </div>

                      <div className="bg-muted/60 border border-border p-3.5 rounded-xl mb-5 space-y-2">
                        <div className="flex items-center justify-between border-b border-border pb-1.5 gap-2">
                          <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-black">Public Username</span>
                          <span className="text-xs font-mono font-bold text-amber-700 dark:text-amber-400 truncate">@{String(user.username || user.handle || user.name || '').replace(/^@+/, '')}</span>
                        </div>
                        <div className="flex items-center justify-between border-b border-border pb-1.5 gap-2">
                          <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-black">M-Pesa Phone</span>
                          <span className="text-xs font-bold text-foreground truncate">{user.phone || 'Not provided'}</span>
                        </div>
                        <div className="flex items-center justify-between border-b border-border pb-1.5 gap-2">
                          <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-black">Legal Full Name</span>
                          <span className="text-xs font-bold text-foreground truncate">{user.legal_name || 'Not provided'}</span>
                        </div>
                        <div className="flex items-center justify-between border-b border-border pb-1.5 gap-2">
                          <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-black">National ID / Passport</span>
                          <span className="text-xs font-mono font-bold text-foreground truncate">{user.national_id_number || 'Not provided'}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-black">Date of Birth</span>
                          <span className="text-xs font-bold text-foreground tabular-nums">{user.dob || 'Not provided'}</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 mb-5">
                        {[
                          ['National ID / Passport', kycDocumentUrls[user.uid]?.id],
                          ['Selfie with ID', kycDocumentUrls[user.uid]?.selfie],
                        ].map(([label, url]) => (
                          <div key={label} className="rounded-xl border border-border bg-muted/50 p-2.5 flex flex-col items-center">
                            <div className="text-[10px] text-muted-foreground uppercase font-black mb-1.5 text-center">{label}</div>
                            {url ? (
                              <div className="w-full flex flex-col items-center gap-1.5">
                                <a href={url} target="_blank" rel="noreferrer" className="w-full h-24 rounded-lg overflow-hidden border border-border hover:border-red-500 transition-colors block bg-card">
                                  <img src={url} alt={label || 'KYC Document'} className="w-full h-full object-cover" />
                                </a>
                                <a href={url} target="_blank" rel="noreferrer" className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline font-bold">Review Full Photo ↗</a>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground py-6 text-center">Missing or unavailable</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-2 gap-3 pt-4 border-t border-border">
                      <button 
                        disabled={actionLoading === user.uid || !user.legal_name?.trim() || !user.national_id_number?.trim() || !user.dob || !user.kyc_id_url || !user.kyc_selfie_url || !kycDocumentUrls[user.uid]?.id || !kycDocumentUrls[user.uid]?.selfie}
                        onClick={() => handleKycAction(user.uid, 'verified')}
                        className="py-3 bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-600 hover:text-white dark:bg-emerald-600/10 dark:text-emerald-400 dark:border-emerald-500/20 dark:hover:bg-emerald-600 dark:hover:text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 disabled:opacity-45"
                      >
                        {actionLoading === user.uid ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Check className="w-4 h-4" /> Approve</>}
                      </button>
                      <button 
                        disabled={actionLoading === user.uid}
                        onClick={() => handleKycAction(user.uid, 'rejected')}
                        className="py-3 bg-red-50 text-red-700 border border-red-200 hover:bg-red-600 hover:text-white dark:bg-red-600/10 dark:text-red-500 dark:border-red-500/20 dark:hover:bg-red-600 dark:hover:text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 disabled:opacity-45"
                      >
                        {actionLoading === user.uid ? <Loader2 className="w-4 h-4 animate-spin" /> : <><X className="w-4 h-4" /> Reject</>}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Delete Confirmation Modal */}
        {deleteModalUser && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <div className="bg-[#0d0e12] border border-red-500/30 rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl relative">
              <div className="w-12 h-12 rounded-2xl bg-red-600/15 border border-red-500/30 flex items-center justify-center text-red-500 mb-4">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-black text-white mb-2">Permanently Delete Subscriber?</h3>
              <p className="text-zinc-400 text-xs sm:text-sm leading-relaxed mb-6">
                Are you sure you want to delete <strong className="text-white">{deleteModalUser.name}</strong> ({deleteModalUser.email})?
                This will permanently wipe their subscriber account from the database, erase their subscriptions, and immediately log them out of the platform.
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteModalUser(null)}
                  className="flex-1 py-3 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-black uppercase tracking-wider transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDeleteUser}
                  className="flex-1 py-3 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black uppercase tracking-wider transition-all shadow-lg shadow-red-600/30 flex items-center justify-center gap-2"
                >
                  {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Delete Permanently'}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </AdminLayout>
  );
};

export default AdminUsers;
