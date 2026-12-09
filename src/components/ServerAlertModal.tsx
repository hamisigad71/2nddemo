import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ShieldAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

const REAPPEAR_DELAY_MS = 5000;

export default function ServerAlertModal() {
  const [isOpen, setIsOpen] = useState(true);
  const reopenTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (reopenTimerRef.current !== null) {
        window.clearTimeout(reopenTimerRef.current);
      }
    };
  }, []);

  const handleDismiss = () => {
    setIsOpen(false);
    if (reopenTimerRef.current !== null) {
      window.clearTimeout(reopenTimerRef.current);
    }
    reopenTimerRef.current = window.setTimeout(() => {
      setIsOpen(true);
      reopenTimerRef.current = null;
    }, REAPPEAR_DELAY_MS);
  };

  if (!isOpen) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="server-alert-title"
      className="fixed inset-0 z-[99998] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-lg rounded-2xl bg-card text-card-foreground border border-border shadow-xl overflow-hidden">
        {/* Flat crimson top accent bar (no glow) */}
        <div className="h-1 w-full bg-red-600/80" />

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Close server alert"
          className="absolute top-4 right-4 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-muted/40 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="p-6 sm:p-7">
          {/* Header with restrained shield icon & status tag */}
          <div className="flex flex-col items-center text-center mb-5">
            <div className="w-12 h-12 rounded-xl bg-muted border border-border flex items-center justify-center text-red-600 dark:text-red-400 mb-3.5">
              <ShieldAlert className="w-6 h-6" />
            </div>

            <span className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-muted border border-border text-muted-foreground text-[11px] font-semibold uppercase tracking-wider mb-3">
              <span className="h-1.5 w-1.5 rounded-full bg-red-600 dark:bg-red-400" />
              System Status · Critical Alert
            </span>

            <h2
              id="server-alert-title"
              className="text-lg sm:text-xl font-bold text-foreground tracking-tight leading-snug"
            >
              Critical Server Alert — Immediate Action Required
            </h2>
          </div>

          {/* Structured message body */}
          <div className="rounded-xl bg-muted/40 border border-border p-4 mb-4">
            <p className="text-sm text-foreground/90 leading-relaxed">
              A critical server issue has been detected on the platform. Please notify the development team or contact support immediately so this bug can be resolved and normal service restored safely. Failure to address this promptly may lead to system instability, data corruption, or security vulnerabilities. If you experience any unexpected errors, please report them right away.
            </p>
          </div>

          {/* Priority strip */}
          <div className="flex items-center gap-2.5 text-xs text-muted-foreground bg-muted/30 border border-border rounded-xl px-3.5 py-2.5 mb-6">
            <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
            <span className="font-medium">
              Urgent Priority: Report any server errors immediately to protect platform stability.
            </span>
          </div>

          {/* Actions */}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
            <Button
              type="button"
              variant="outline"
              onClick={handleDismiss}
              className="sm:w-32"
            >
              Dismiss
            </Button>
            <Button
              type="button"
              onClick={handleDismiss}
              className="flex-1 sm:flex-none sm:min-w-[150px]"
            >
              I Understand
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
