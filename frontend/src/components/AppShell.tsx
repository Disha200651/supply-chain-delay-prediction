import { Menu, Route as RouteIcon } from "lucide-react";
import { useState } from "react";
import { Outlet } from "react-router-dom";
import { Sidebar } from "./Sidebar";

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  return (
    <div className="min-h-screen bg-canvas">
      <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div className="min-h-screen lg:pl-[252px]">
        <header className="sticky top-0 z-20 flex h-[58px] items-center justify-between border-b border-line bg-canvas/95 px-4 backdrop-blur lg:hidden">
          <div className="flex items-center gap-2.5">
            <div className="grid h-7 w-7 place-items-center rounded-lg bg-brand text-white">
              <RouteIcon className="h-4 w-4" />
            </div>
            <span className="text-[14px] font-semibold tracking-[-0.02em]">RoutePulse</span>
          </div>
          <button
            type="button"
            aria-label="Open navigation"
            className="grid h-9 w-9 place-items-center rounded-lg border border-line bg-white text-muted"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="h-4 w-4" />
          </button>
        </header>
        <main>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
