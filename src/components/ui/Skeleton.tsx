"use client";

import React from "react";

export function OrderCardSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm animate-pulse space-y-3"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <div className="h-5 w-28 rounded-lg bg-slate-200" />
              <div className="h-5 w-32 rounded-full bg-slate-100" />
            </div>
            <div className="h-8 w-24 rounded-xl bg-slate-200" />
          </div>
          <div className="h-4 w-2/3 rounded bg-slate-200" />
          <div className="grid grid-cols-4 gap-2 pt-1">
            <div className="h-2 rounded-full bg-slate-200" />
            <div className="h-2 rounded-full bg-slate-100" />
            <div className="h-2 rounded-full bg-slate-100" />
            <div className="h-2 rounded-full bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function KpiGridSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-2xl border border-slate-200 bg-white p-4 animate-pulse space-y-2.5"
        >
          <div className="h-3 w-20 rounded bg-slate-200" />
          <div className="h-7 w-14 rounded bg-slate-200" />
          <div className="h-2.5 w-24 rounded bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden animate-pulse">
      <div className="h-10 bg-slate-50 border-b border-slate-200" />
      <div className="divide-y divide-slate-100">
        {Array.from({ length: rows }).map((_, idx) => (
          <div key={idx} className="px-4 py-3.5 flex items-center gap-4">
            <div className="h-4 w-24 rounded bg-slate-200" />
            <div className="h-4 flex-1 rounded bg-slate-100" />
            <div className="h-4 w-28 rounded bg-slate-200" />
            <div className="h-6 w-20 rounded-full bg-slate-100" />
          </div>
        ))}
      </div>
    </div>
  );
}
