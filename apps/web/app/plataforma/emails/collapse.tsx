'use client';

import { useState, type ReactNode } from 'react';

/** Abre ou fecha todos os grupos de empresas da página de uma vez. */
export function CollapseAll() {
  const set = (open: boolean) =>
    document.querySelectorAll<HTMLDetailsElement>('.mail-groups > details').forEach(d => (d.open = open));
  return (
    <span className="mail-toggle-all">
      <button type="button" className="btn ghost sm" onClick={() => set(true)}>
        Ver todos
      </button>
      <button type="button" className="btn ghost sm" onClick={() => set(false)}>
        Recolher todos
      </button>
    </span>
  );
}

/** Emails de uma empresa para além dos mais recentes: escondidos até pedir «Ver mais». */
export function MoreEmails({ count, children }: { count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {open && children}
      <button type="button" className="mail-more" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        {open ? 'Recolher' : `Ver mais ${count} ${count === 1 ? 'email' : 'emails'}`}
      </button>
    </>
  );
}
