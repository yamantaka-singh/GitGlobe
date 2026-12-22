import { X } from 'lucide-react';

export function CloseButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button className="btn close" onClick={onClick} aria-label={label}>
      <X size={18} strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}
