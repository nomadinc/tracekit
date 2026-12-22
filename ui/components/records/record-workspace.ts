"use client";
import * as React from "react";

/** Navigation memory contains presentation state only and is reset synchronously
 * when its authenticated tenant/context owner changes. Record ownership fences
 * and request generations remain in the workspace components. */
export type RecordNavigation = { owner: string; scrollTop: number; filter: { query?: string; state?: any } };
export function useRecordNavigation(owner: string) {
  const state = React.useRef<RecordNavigation>({ owner, scrollTop: 0, filter: {} });
  if (state.current.owner !== owner) state.current = { owner, scrollTop: 0, filter: {} };
  return state.current;
}
export function RecordWorkspace({ children, label }: { children: React.ReactNode; label: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof window === "undefined") return;
    const measure = () => node.style.setProperty("--record-height", `${Math.max(0, window.innerHeight - Math.max(0, node.getBoundingClientRect().top) - Math.max(16, parseFloat(getComputedStyle(node.parentElement!).paddingBottom) || 0))}px`);
    measure();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    const header = document.querySelector("[data-app-header]");
    if (header) observer?.observe(header);
    return () => { window.removeEventListener("resize", measure); observer?.disconnect(); };
  }, []);
  return React.createElement("div", { ref, role: "region", "aria-label": label,
    style: { height: "var(--record-height, calc(100dvh - 8rem))" },
    className: "record-workspace flex min-h-0 min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-[#0b0e14] text-slate-100 shadow-sm" }, children);
}
export function RecordListBody({ children, navigation, label }: { children: React.ReactNode; navigation: RecordNavigation; label: string }) {
  return React.createElement("div", { role: "region", "aria-label": label, tabIndex: 0,
    ref: (node: HTMLDivElement | null) => { if (node) node.scrollTop = navigation.scrollTop; },
    onScroll: (event: React.UIEvent<HTMLDivElement>) => { navigation.scrollTop = event.currentTarget.scrollTop; },
    onClickCapture: (event: React.MouseEvent<HTMLDivElement>) => { navigation.scrollTop = event.currentTarget.scrollTop; },
    className: "record-list-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400" }, children);
}
export function RecordDetails({ children, label, busy = false }: { children: React.ReactNode; label: string; busy?: boolean }) {
  const focus = React.useCallback((node: HTMLElement | null) => node?.focus({ preventScroll: true }), []);
  return React.createElement("main", { ref: focus, "aria-label": label, "aria-busy": busy, tabIndex: 0,
    className: "record-detail-scroll min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400" }, children);
}

/** Refresh only visible workspaces, serially. Unsubscribe before changing owner;
 * the workspace's existing request fence still governs every response. */
export function scheduleVisibleRecordRefresh(read: () => Promise<unknown>, runtime = {
  every: (fn: () => void) => setInterval(fn, 60000),
  cancel: (timer: ReturnType<typeof setInterval>) => clearInterval(timer),
  visible: () => typeof document !== "undefined" && document.visibilityState === "visible",
}) {
  let active = true, busy = false;
  const timer = runtime.every(() => {
    if (!active || busy || !runtime.visible()) return;
    busy = true;
    void Promise.resolve().then(read).catch(() => {}).finally(() => { busy = false; });
  });
  return () => { active = false; runtime.cancel(timer); };
}

export function useRecordListDialog(open: boolean, close: () => void) {
  const ref = React.useRef<HTMLElement>(null);
  const closeRef = React.useRef(close); closeRef.current = close;
  React.useEffect(() => {
    const node=ref.current;
    if (!open || !node || typeof document === "undefined") return;
    const previous=document.activeElement as HTMLElement | null;
    const focusable=()=>Array.from(node.querySelectorAll<HTMLElement>('button:not([disabled]),input,[href],[tabindex="0"]'));
    (node.querySelector('input') as HTMLElement | null)?.focus({preventScroll:true});
    const key=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();closeRef.current();}
      if(event.key==='Tab'){const items=focusable(),first=items[0],last=items[items.length-1];
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
      }
    };
    node.addEventListener('keydown',key);
    return()=>{node.removeEventListener('keydown',key);if(previous?.isConnected)previous.focus({preventScroll:true});};
  },[open]);
  return ref;
}
