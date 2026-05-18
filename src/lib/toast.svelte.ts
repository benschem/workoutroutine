export type ToastState = {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
};

const state = $state<{ current: ToastState | null }>({ current: null });
let timer: ReturnType<typeof setTimeout> | null = null;
let nextId = 1;

export const toastState = state;

export function showToast(opts: {
  message: string;
  actionLabel?: string;
  durationMs?: number;
  onAction?: () => void;
  onDismiss?: () => void;
}): void {
  if (state.current) finalize();
  const id = nextId++;
  state.current = {
    id,
    message: opts.message,
    actionLabel: opts.actionLabel,
    onAction: opts.onAction,
    onDismiss: opts.onDismiss,
  };
  const dur = opts.durationMs ?? 5000;
  timer = setTimeout(() => {
    if (state.current?.id === id) finalize();
  }, dur);
}

export function dismissToast(): void {
  finalize();
}

export function actToast(): void {
  const t = state.current;
  if (!t) return;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  state.current = null;
  t.onAction?.();
}

function finalize(): void {
  const t = state.current;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  state.current = null;
  t?.onDismiss?.();
}
