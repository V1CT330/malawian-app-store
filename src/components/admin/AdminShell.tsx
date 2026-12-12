import type { ReactNode } from "react";

export function AdminShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#F5F7FA] text-slate-950">
      <main className="w-full flex-1 px-0 py-0">
        {children}
      </main>
      <footer className="mt-auto px-4 py-6 text-center text-[10px] font-medium uppercase tracking-[0.18em] text-slate-400">
        MAS INTERNAL OPERATIONS · AUTHORIZED ADMINISTRATORS ONLY
      </footer>
    </div>
  );
}
