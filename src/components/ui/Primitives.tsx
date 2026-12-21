import { Component, type ErrorInfo, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  X,
  XCircle,
} from 'lucide-react';
import { cn } from '@/src/lib/utils';

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-[#272C40] pb-6">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-[#F1F3F9] sm:text-[28px] [text-wrap:balance]">
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#A5AAB9]">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3 shrink-0">{actions}</div>}
    </div>
  );
}

export function SectionCard({
  title,
  subtitle,
  action,
  children,
  className,
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        'rounded-xl bg-[#171A27] border border-[#272C40] p-5 sm:p-6',
        className
      )}
    >
      {(title || action) && (
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            {title && (
              <h2 className="text-base font-semibold text-[#F1F3F9]">{title}</h2>
            )}
            {subtitle && (
              <p className="mt-0.5 text-xs text-[#A5AAB9]">{subtitle}</p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatCard({
  label,
  value,
  meta,
  tone = 'default',
}: {
  label: string;
  value: string;
  meta: string;
  tone?: 'default' | 'violet' | 'blue' | 'cyan' | 'green' | 'orange' | 'red';
}) {
  const accentMap: Record<NonNullable<typeof tone>, string> = {
    default: 'text-[#F1F3F9]',
    violet: 'text-[#B599FF]',
    blue: 'text-[#7AB0FF]',
    cyan: 'text-[#66DDE9]',
    green: 'text-[#46D291]',
    orange: 'text-[#FFAF50]',
    red: 'text-[#F56473]',
  };

  return (
    <div className="rounded-xl bg-[#171A27] border border-[#272C40] p-5">
      <p className="text-xs font-medium text-[#A5AAB9]">{label}</p>
      <p
        className={cn(
          'mt-2.5 font-mono text-2xl font-semibold tracking-tight tabular-nums',
          accentMap[tone]
        )}
      >
        {value}
      </p>
      <p className="mt-2 text-xs text-[#80879E]">{meta}</p>
    </div>
  );
}

export type ToneKind = 'operational' | 'warning' | 'error' | 'pending' | 'info' | 'neutral';

/**
 * Clean unboxed semantic label with icon and explicit text (zero candy pills).
 */
export function StatusLabel({
  tone,
  label,
  className,
}: {
  tone: ToneKind;
  label: string;
  className?: string;
}) {
  const styles: Record<ToneKind, { text: string; icon: ReactNode }> = {
    operational: {
      text: 'text-[#46D291]',
      icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    },
    warning: {
      text: 'text-[#FFAF50]',
      icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    },
    error: {
      text: 'text-[#F56473]',
      icon: <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    },
    pending: {
      text: 'text-[#3CCDDC]',
      icon: <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    },
    info: {
      text: 'text-[#4B91FF]',
      icon: <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    },
    neutral: {
      text: 'text-[#A5AAB9]',
      icon: <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    },
  };

  const entry = styles[tone];
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap', entry.text, className)}>
      {entry.icon}
      <span>{label}</span>
    </span>
  );
}

export function PrimaryButton({
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer',
        'bg-gradient-to-r from-[#9164FF] to-[#4B91FF] hover:opacity-90 transition-opacity duration-150',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9164FF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0C0E17]',
        'disabled:opacity-45 disabled:cursor-not-allowed',
        className
      )}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-[#F1F3F9] whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer',
        'bg-[#1F2333] border border-[#2F354D] hover:bg-[#272C40] transition-colors duration-150',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4B91FF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0C0E17]',
        'disabled:opacity-45 disabled:cursor-not-allowed',
        className
      )}
    >
      {children}
    </button>
  );
}

export function DangerButton({
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-[#F56473] whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer',
        'bg-[#F56473]/10 border border-[#F56473]/30 hover:bg-[#F56473]/20 transition-colors duration-150',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F56473] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0C0E17]',
        'disabled:opacity-45 disabled:cursor-not-allowed',
        className
      )}
    >
      {children}
    </button>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#2C3249] px-6 py-12 text-center">
      {icon && <div className="mb-3 text-[#6F768C]">{icon}</div>}
      <h3 className="text-sm font-semibold text-[#F1F3F9]">{title}</h3>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#A5AAB9]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function NoticeBanner({
  tone,
  title,
  message,
  action,
}: {
  tone: 'info' | 'warning' | 'error' | 'success';
  title: string;
  message: string;
  action?: ReactNode;
}) {
  const palette: Record<typeof tone, string> = {
    info: 'border-[#4B91FF]/35 bg-[#4B91FF]/8 text-[#DCE9FF]',
    warning: 'border-[#FFAF50]/35 bg-[#FFAF50]/8 text-[#FFE8C8]',
    error: 'border-[#F56473]/35 bg-[#F56473]/8 text-[#FFD6DA]',
    success: 'border-[#46D291]/35 bg-[#46D291]/8 text-[#D0F5E4]',
  };
  const iconTone: Record<typeof tone, ToneKind> = {
    info: 'info',
    warning: 'warning',
    error: 'error',
    success: 'operational',
  };

  return (
    <div className={cn('rounded-xl border px-4 py-3.5 text-sm', palette[tone])}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <StatusLabel tone={iconTone[tone]} label={title} className="text-xs font-semibold" />
          <p className="text-xs leading-relaxed text-[#C9CEDB]">{message}</p>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </div>
  );
}

export function LoadingSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading data">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-11 w-full animate-pulse rounded-lg bg-[#1F2333]"
        />
      ))}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06070D]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[#2F354D] bg-[#171A27] p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="confirm-dialog-title" className="text-base font-semibold text-[#F1F3F9]">
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-lg p-1 text-[#A5AAB9] hover:bg-[#1F2333] hover:text-[#F1F3F9] cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-[#A5AAB9]">{description}</p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <SecondaryButton type="button" onClick={onCancel} disabled={busy}>
            Cancel
          </SecondaryButton>
          {destructive ? (
            <DangerButton type="button" onClick={onConfirm} disabled={busy}>
              {busy ? 'Working…' : confirmLabel}
            </DangerButton>
          ) : (
            <PrimaryButton type="button" onClick={onConfirm} disabled={busy}>
              {busy ? 'Working…' : confirmLabel}
            </PrimaryButton>
          )}
        </div>
      </div>
    </div>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'An unexpected UI error occurred.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Console ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#0C0E17] p-6">
          <div className="w-full max-w-lg rounded-xl border border-[#F56473]/30 bg-[#171A27] p-6">
            <StatusLabel tone="error" label="Application error" />
            <h1 className="mt-3 text-lg font-semibold text-[#F1F3F9]">
              Something went wrong rendering this view
            </h1>
            <p className="mt-2 font-mono text-xs break-words text-[#A5AAB9]">
              {this.state.message}
            </p>
            <div className="mt-5">
              <PrimaryButton
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  window.location.href = '/';
                }}
              >
                Reload console
              </PrimaryButton>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
