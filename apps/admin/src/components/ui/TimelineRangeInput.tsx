'use client';

import React, { useMemo } from 'react';
import { Calendar } from 'lucide-react';

interface TimelineRangeInputProps {
  value: string;
  onChange: (value: string) => void;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMonthValue(ym: string): string {
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym;
  const monthIdx = Number(m[2]) - 1;
  return `${MONTHS[monthIdx] || m[2]} ${m[1]}`;
}

function formatDateValue(ymd: string): string {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd;
  const monthIdx = Number(m[2]) - 1;
  return `${Number(m[3])} ${MONTHS[monthIdx] || m[2]} ${m[1]}`;
}

function parseToDateInput(part: string): string {
  const clean = part.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  // "15 Jan 2025" or "15 January 2025"
  const dText = clean.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (dText) {
    const idx = MONTHS.findIndex((m) => m.toLowerCase() === dText[2].slice(0, 3).toLowerCase());
    if (idx >= 0) return `${dText[3]}-${String(idx + 1).padStart(2, '0')}-${String(Number(dText[1])).padStart(2, '0')}`;
  }
  // "Jan 15, 2025"
  const dTextUs = clean.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (dTextUs) {
    const idx = MONTHS.findIndex((m) => m.toLowerCase() === dTextUs[1].slice(0, 3).toLowerCase());
    if (idx >= 0) return `${dTextUs[3]}-${String(idx + 1).padStart(2, '0')}-${String(Number(dTextUs[2])).padStart(2, '0')}`;
  }
  // "Jan 2025" -> 2025-01-01
  const mOnly = parseToMonthInput(clean);
  if (mOnly) return `${mOnly}-01`;
  return '';
}

function parseToMonthInput(part: string): string {
  const clean = part.trim();
  // "Jan 2025" or "January 2025"
  const mText = clean.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (mText) {
    const idx = MONTHS.findIndex((m) => m.toLowerCase() === mText[1].slice(0, 3).toLowerCase());
    if (idx >= 0) return `${mText[2]}-${String(idx + 1).padStart(2, '0')}`;
  }
  // "15 Jan 2025"
  const dText = clean.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (dText) {
    const idx = MONTHS.findIndex((m) => m.toLowerCase() === dText[2].slice(0, 3).toLowerCase());
    if (idx >= 0) return `${dText[3]}-${String(idx + 1).padStart(2, '0')}`;
  }
  // "2025-01-15" -> "2025-01"
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean.slice(0, 7);
  // "2025-01"
  if (/^\d{4}-\d{2}$/.test(clean)) return clean;
  // "2025"
  if (/^\d{4}$/.test(clean)) return `${clean}-01`;
  return '';
}

export function TimelineRangeInput({ value, onChange }: TimelineRangeInputProps) {
  const hasFullDateInValue = /\b\d{1,2}\s+[A-Za-z]{3,}\s+\d{4}\b|\b[A-Za-z]{3,}\s+\d{1,2},?\s+\d{4}\b|\d{4}-\d{2}-\d{2}/.test(
    value || '',
  );
  const [mode, setMode] = React.useState<'date' | 'month'>(hasFullDateInValue ? 'date' : 'date');

  const { startVal, endVal, isOngoing } = useMemo(() => {
    const parts = (value || '').split(/\s*(?:–|—|\bto\b)\s*|\s+-\s+/i).filter(Boolean);
    const parser = mode === 'date' ? parseToDateInput : parseToMonthInput;
    const s = parts[0] ? parser(parts[0]) : '';
    const last = parts[1] || '';
    const ongoing = /ongoing|present|current/i.test(last);
    const e = !ongoing && last ? parser(last) : '';
    return { startVal: s, endVal: e, isOngoing: ongoing };
  }, [value, mode]);

  const emit = (nextStart: string, nextEnd: string, nextOngoing: boolean, targetMode = mode) => {
    const formatter = targetMode === 'date' ? formatDateValue : formatMonthValue;
    const sLabel = nextStart ? formatter(nextStart) : '';
    const eLabel = nextOngoing ? 'Ongoing' : nextEnd ? formatter(nextEnd) : '';
    if (sLabel && eLabel) onChange(`${sLabel} – ${eLabel}`);
    else if (sLabel) onChange(sLabel);
    else if (eLabel) onChange(eLabel);
    else onChange('');
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-slate-500">Precision</span>
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setMode('date')}
            className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
              mode === 'date' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            From–To Date
          </button>
          <button
            type="button"
            onClick={() => setMode('month')}
            className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
              mode === 'month' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Month Only
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <span className="text-[11px] font-medium text-slate-500 block mb-1">From</span>
          <div className="relative">
            <Calendar size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type={mode}
              value={startVal}
              onChange={(e) => emit(e.target.value, endVal, isOngoing)}
              className="w-full h-10 pl-8 pr-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-medium text-slate-500">To</span>
            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-indigo-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isOngoing}
                onChange={(e) => emit(startVal, endVal, e.target.checked)}
                className="rounded text-indigo-600 w-3.5 h-3.5 cursor-pointer"
              />
              Ongoing
            </label>
          </div>
          <div className="relative">
            <Calendar size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type={mode}
              disabled={isOngoing}
              value={isOngoing ? '' : endVal}
              onChange={(e) => emit(startVal, e.target.value, false)}
              className="w-full h-10 pl-8 pr-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 disabled:bg-slate-100 disabled:text-slate-400"
            />
          </div>
        </div>
      </div>

      {value && (
        <p className="text-[11px] text-slate-500">
          Formatted display: <strong className="text-slate-800">{value}</strong>
        </p>
      )}
    </div>
  );
}
