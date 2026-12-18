import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

export type ModalConfig =
  | {
      kind: 'confirm';
      title: string;
      message: string;
      confirmLabel?: string;
      danger?: boolean;
      onConfirm: () => void;
    }
  | {
      kind: 'prompt';
      title: string;
      message: string;
      placeholder?: string;
      initialValue?: string;
      confirmLabel?: string;
      onConfirm: (value: string) => void;
    }
  | {
      kind: 'alert';
      title: string;
      message: string;
    };

interface AppModalProps {
  modal: ModalConfig | null;
  onClose: () => void;
}

export function AppModal({ modal, onClose }: AppModalProps) {
  const [inputVal, setInputVal] = useState('');

  useEffect(() => {
    if (modal?.kind === 'prompt') {
      setInputVal(modal.initialValue ?? '');
    }
  }, [modal]);

  useEffect(() => {
    if (!modal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, onClose]);

  if (!modal) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <h3 id="app-modal-title" className="text-base font-bold text-slate-900">
            {modal.title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="閉じる"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2.5 whitespace-pre-line text-sm leading-relaxed text-slate-600">
          {modal.message}
        </p>

        {modal.kind === 'prompt' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = inputVal.trim();
              if (!trimmed) return;
              modal.onConfirm(trimmed);
              onClose();
            }}
            className="mt-4"
          >
            <input
              type="text"
              autoFocus
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value)}
              placeholder={modal.placeholder}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2459ac] focus:outline-none focus:ring-2 focus:ring-[#2459ac]/20"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={!inputVal.trim()}
                className="rounded-lg bg-[#2459ac] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1d488c] disabled:opacity-50"
              >
                {modal.confirmLabel || '追加'}
              </button>
            </div>
          </form>
        ) : modal.kind === 'confirm' ? (
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={() => {
                modal.onConfirm();
                onClose();
              }}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold text-white ${
                modal.danger
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-[#2459ac] hover:bg-[#1d488c]'
              }`}
            >
              {modal.confirmLabel || '実行'}
            </button>
          </div>
        ) : (
          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-[#2459ac] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d488c]"
            >
              OK
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
