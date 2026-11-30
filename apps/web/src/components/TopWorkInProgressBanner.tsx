'use client';

import React from 'react';

const NOTICE_TEXT = 'WEBSITE WORK IN PROGRESS — SOME PAGES AND DATA ARE CURRENTLY BEING UPDATED';

export function TopWorkInProgressBanner() {
  return (
    <div
      role="status"
      aria-label="Website work in progress notice"
      className="fixed top-0 left-0 right-0 z-[60] h-7 bg-[#0B1F44] border-b border-white/15 text-white overflow-hidden flex items-center select-none"
    >
      <div className="gw-marquee-track flex items-center whitespace-nowrap text-[11px] font-mono font-bold tracking-[0.16em] uppercase">
        {Array.from({ length: 8 }).map((_, idx) => (
          <span key={idx} className="inline-flex items-center gap-4 px-6">
            <span className="h-1.5 w-1.5 rounded-full bg-[#FB1D10] shrink-0" />
            <span>{NOTICE_TEXT}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
