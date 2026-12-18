import type {ReactNode} from 'react';

/** A macOS-style app window: traffic lights and a centred title over the content. */
export default function MacWindow({title, children, className = ''}: {title: string; children: ReactNode; className?: string}) {
  return (
    <div className={`overflow-hidden rounded-[10px] border border-black/10 bg-card shadow-2xl shadow-black/25 ${className}`}>
      <div className="relative flex h-7 items-center gap-1.5 border-b border-black/5 bg-linear-to-b from-[#f4f4f5] to-[#e7e7ea] px-3">
        <span className="h-3 w-3 rounded-full border border-black/10 bg-[#ff5f57]" />
        <span className="h-3 w-3 rounded-full border border-black/10 bg-[#febc2e]" />
        <span className="h-3 w-3 rounded-full border border-black/10 bg-[#28c840]" />
        <span className="absolute inset-x-0 text-center text-[11px] font-medium text-[#4b4b50]">{title}</span>
      </div>
      {children}
    </div>
  );
}
