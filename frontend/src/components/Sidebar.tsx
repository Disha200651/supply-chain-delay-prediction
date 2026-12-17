import {
  FlaskConical,
  Layers3,
  LayoutDashboard,
  LogOut,
  Route as RouteIcon,
  ScanSearch,
  TrendingUp,
  X,
} from "lucide-react";
import { NavLink } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { initials, roleLabel } from "../utils/format";

const navigation = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true, adminOnly: false },
  { to: "/predict", label: "Risk Predictor", icon: ScanSearch, end: false, adminOnly: false },
  { to: "/drivers", label: "Delay Drivers", icon: TrendingUp, end: false, adminOnly: false },
  { to: "/slices", label: "Supplier & Route Slices", icon: Layers3, end: false, adminOnly: false },
  { to: "/models", label: "Model Lab", icon: FlaskConical, end: false, adminOnly: true },
];

export function Sidebar({
  mobileOpen,
  onClose,
}: {
  mobileOpen: boolean;
  onClose: () => void;
}) {
  const { user, isAdmin, logout } = useAuth();
  const items = navigation.filter((item) => !item.adminOnly || isAdmin);

  return (
    <>
      {mobileOpen ? (
        <button
          type="button"
          aria-label="Close navigation overlay"
          className="fixed inset-0 z-30 bg-ink/25 backdrop-blur-[2px] lg:hidden"
          onClick={onClose}
        />
      ) : null}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[252px] flex-col border-r border-line bg-white transition-transform duration-200 lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-[78px] items-center gap-3 border-b border-line px-5">
          <div className="relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-brand text-white shadow-sm">
            <RouteIcon className="h-[19px] w-[19px]" strokeWidth={2.2} />
            <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#FCD34D]" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[16px] font-semibold tracking-[-0.03em] text-ink">RoutePulse</p>
            <p className="text-[8px] font-semibold uppercase tracking-[0.2em] text-slate-400">Freight operations</p>
          </div>
          <button
            type="button"
            className="btn-ghost h-8 w-8 px-0 lg:hidden"
            aria-label="Close navigation"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-5">
          <p className="mb-2 px-2.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-400">Workspace</p>
          <nav className="space-y-1">
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={onClose}
                  className={({ isActive }) =>
                    `group relative flex h-[42px] items-center gap-3 rounded-lg px-2.5 text-[12px] font-medium transition ${
                      isActive
                        ? "bg-brand-soft text-brand"
                        : "text-muted hover:bg-slate-50 hover:text-ink"
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        className={`absolute left-0 h-4 w-[2px] rounded-r bg-brand transition-opacity ${
                          isActive ? "opacity-100" : "opacity-0"
                        }`}
                      />
                      <Icon
                        className={`h-[16px] w-[16px] ${
                          isActive ? "text-brand" : "text-slate-400 group-hover:text-slate-600"
                        }`}
                        strokeWidth={1.9}
                      />
                      <span className="truncate">{item.label}</span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-line p-3">
          <div className="rounded-xl border border-line bg-slate-50/70 p-3">
            <div className="flex items-center gap-2.5">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand text-[10px] font-semibold text-white">
                {user ? initials(user.full_name) : "RP"}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-semibold text-ink">{user?.full_name ?? "RoutePulse user"}</p>
                <p className="mt-1 inline-flex rounded border border-line bg-white px-1.5 py-[2px] text-[8px] font-semibold uppercase tracking-[0.08em] text-muted">
                  {roleLabel(user?.role ?? "ops")}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              className="mt-3 flex h-8 w-full items-center justify-center gap-2 rounded-md border border-line bg-white text-[11px] font-semibold text-muted transition hover:border-[#E9C4C4] hover:bg-risk-highSoft hover:text-risk-high"
            >
              <LogOut className="h-3.5 w-3.5" />
              Log out
            </button>
          </div>
          <p className="mt-2 px-1 font-mono text-[9px] text-slate-400">ROUTEPULSE / OPS CONSOLE</p>
        </div>
      </aside>
    </>
  );
}
