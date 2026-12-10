import { useLayoutEffect, useRef, type ReactNode } from 'react';

interface ProfileDialogProps {
  titleId: string;
  onClose: () => void;
  className: string;
  children: ReactNode;
}

/** Native modal provides an inert background and confines keyboard focus to the dialog. */
export default function ProfileDialog({ titleId, onClose, className, children }: ProfileDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.activeElement;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-dialog-initial-focus]')?.focus();
    return () => {
      dialog.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-modal="true"
      className={`m-auto w-[calc(100%_-_2rem)] overflow-hidden border-0 p-0 backdrop:bg-black/50 ${className}`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {children}
    </dialog>
  );
}
