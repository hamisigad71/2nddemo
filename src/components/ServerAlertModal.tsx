import { useEffect, useState } from 'react';
import { AlertTriangle, ShieldAlert, X } from 'lucide-react';

const SESSION_STORAGE_KEY = 'tgd_server_alert_dismissed_v1';

export default function ServerAlertModal() {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    try {
      const dismissed = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!dismissed) {
        setIsOpen(true);
      }
    } catch {
      setIsOpen(true);
    }
  }, []);

  const handleDismiss = () => {
    try {
      sessionStorage.setItem(SESSION_STORAGE_KEY, 'true');
    } catch {}
    setIsOpen(false);
  };

  if (!isOpen) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="server-alert-title"
      className="fixed inset-0 z-[99998] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-300"
    >
      <div className="relative w-full max-w-lg rounded-3xl bg-zinc-950 border border-red-500/40 shadow-[0_0_65px_rgba(220,38,38,0.35)] overflow-hidden">
        {/* Top glowing crimson accent bar */}
        <div className="h-1.5 w-full bg-gradient-to-r from-red-700 via-red-500 to-amber-500" />

        {/* Subtle radial red highlight */}
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-72 h-48 bg-red-600/20 rounded-full blur-3xl pointer-events-none" />

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Close server alert"
          className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="relative p-6 sm:p-8">
          {/* Status badge & icon */}
          <div className="flex flex-col items-center text-center mb-5">
            <div className="relative mb-4">
              <div className="absolute inset-0 rounded-2xl bg-red-600/30 blur-lg animate-pulse" />
              <div className="relative w-16 h-16 rounded-2xl bg-gradient-to-br from-red-600/25 via-zinc-900 to-black border border-red-500/40 flex items-center justify-center text-red-500 shadow-lg">
                <ShieldAlert className="w-8 h-8" />
              </div>
            </div>

            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-600/15 border border-red-500/35 text-red-400 text-[11px] font-black uppercase tracking-widest mb-3">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500" />
              </span>
              System Status · Critical Alert
            </span>

            <h2
              id="server-alert-title"
              className="text-xl sm:text-2xl font-black text-white tracking-tight leading-snug"
            >
              Critical Server Alert — Immediate Action Required
            </h2>
          </div>

          {/* Main alert copy */}
          <div className="rounded-2xl bg-red-950/25 border border-red-500/25 p-4 sm:p-5 mb-6">
            <p className="text-sm text-zinc-200 leading-relaxed">
              A critical server issue has been detected on the platform. Please notify the development team or contact support immediately so this bug can be resolved and normal service restored safely. Failure to address this promptly may lead to system instability, data corruption, or security vulnerabilities. If you experience any unexpected errors, please report them right away.
            </p>
          </div>

          <div className="flex items-center gap-2.5 text-xs text-amber-300/90 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3.5 py-2.5 mb-6">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="font-medium">
              Urgent Priority: Report any server errors immediately to protect platform stability.
            </span>
          </div>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={handleDismiss}
              className="flex-1 py-3.5 px-5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-red-600/30 transition-all cursor-pointer active:scale-[0.98]"
            >
              I Understand
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              className="sm:w-32 py-3.5 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-300 hover:text-white font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
