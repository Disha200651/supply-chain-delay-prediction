import {
  ArrowRight,
  BarChart3,
  Boxes,
  ChevronRight,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  Route as RouteIcon,
  ScanSearch,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";

type Mode = "login" | "register";

const demoAccounts = [
  {
    name: "Ananya Deshmukh",
    role: "Admin / ML Lead",
    email: "ananya.deshmukh@routepulse.in",
    password: "Admin@123",
    tone: "bg-brand-soft text-brand",
  },
  {
    name: "Rohan Kulkarni",
    role: "Ops Dispatcher",
    email: "rohan.kulkarni@routepulse.in",
    password: "Ops@123",
    tone: "bg-warm-soft text-warm-deep",
  },
];

export default function LoginPage() {
  const { user, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState<Mode>("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const destination = (location.state as { from?: string } | null)?.from || "/";

  useEffect(() => {
    if (user) navigate(destination, { replace: true });
  }, [user, navigate, destination]);

  if (user) return <Navigate to={destination} replace />;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      if (mode === "register") {
        await register(fullName, email, password);
      } else {
        await login(email, password);
      }
      navigate(destination, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign in failed. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const useDemo = (demoEmail: string, demoPassword: string) => {
    setMode("login");
    setEmail(demoEmail);
    setPassword(demoPassword);
    setError("");
  };

  const switchMode = (nextMode: Mode) => {
    setMode(nextMode);
    setError("");
    if (nextMode === "register") {
      setPassword("");
    }
  };

  return (
    <div className="min-h-screen bg-canvas p-3 sm:p-4">
      <div className="mx-auto grid min-h-[calc(100vh-1.5rem)] max-w-[1500px] overflow-hidden rounded-2xl border border-line bg-white shadow-card lg:min-h-[calc(100vh-2rem)] lg:grid-cols-[1.08fr_0.92fr]">
        <section className="relative hidden overflow-hidden border-r border-line bg-[#F3F7F5] px-12 py-10 lg:flex lg:flex-col xl:px-16">
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.55]"
            style={{
              backgroundImage:
                "radial-gradient(circle at 1px 1px, #C8D7D2 1px, transparent 1px)",
              backgroundSize: "26px 26px",
              maskImage: "linear-gradient(to bottom, black, transparent 88%)",
            }}
          />
          <div className="relative z-10 flex items-center gap-3">
            <div className="relative grid h-10 w-10 place-items-center rounded-xl bg-brand text-white shadow-sm">
              <RouteIcon className="h-5 w-5" strokeWidth={2.1} />
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#FCD34D]" />
            </div>
            <div>
              <p className="text-[17px] font-semibold tracking-[-0.03em] text-ink">RoutePulse</p>
              <p className="text-[8px] font-semibold uppercase tracking-[0.2em] text-slate-500">Freight operations</p>
            </div>
          </div>

          <div className="relative z-10 my-auto max-w-[580px] pb-8 pt-12">
            <p className="mb-4 text-[10px] font-semibold uppercase tracking-[0.18em] text-brand">Supply chain intelligence</p>
            <h1 className="max-w-[520px] text-[44px] font-semibold leading-[1.08] tracking-[-0.045em] text-ink xl:text-[52px]">
              Freight risk operations.
            </h1>
            <div className="relative mt-12 h-[240px] w-full max-w-[540px]">
              <svg viewBox="0 0 540 240" className="absolute inset-0 h-full w-full" aria-hidden="true">
                <path
                  d="M 40 178 C 130 164, 154 70, 252 82 S 360 186, 500 62"
                  fill="none"
                  stroke="#B9D5D0"
                  strokeWidth="1.4"
                  strokeDasharray="5 6"
                />
                <path
                  d="M 40 178 C 130 164, 154 70, 252 82 S 360 186, 500 62"
                  fill="none"
                  stroke="#0F766E"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeDasharray="48 180"
                  className="animate-dash-flow"
                />
                <path d="M 40 178 L 142 210 L 252 82" fill="none" stroke="#D8E4E1" strokeWidth="1.2" />
                <circle cx="40" cy="178" r="5" fill="#0F766E" />
                <circle cx="40" cy="178" r="10" fill="none" stroke="#0F766E" opacity="0.18" />
                <circle cx="252" cy="82" r="5" fill="#D97706" />
                <circle cx="252" cy="82" r="10" fill="none" stroke="#D97706" opacity="0.2" />
                <circle cx="500" cy="62" r="4" fill="#475569" />
                <circle cx="142" cy="210" r="3" fill="#94A3B8" />
              </svg>
              <div className="absolute left-[1%] top-[68%] rounded-lg border border-line bg-white px-3 py-2 shadow-card">
                <p className="font-mono text-[9px] font-medium text-slate-400">LANE 04</p>
                <p className="mt-0.5 text-[11px] font-semibold text-ink">Bengaluru → Chennai</p>
                <span className="mt-1 inline-flex rounded bg-risk-lowSoft px-1.5 py-0.5 text-[8px] font-semibold text-risk-low">LOW RISK</span>
              </div>
              <div className="absolute left-[36%] top-[1%] rounded-lg border border-line bg-white px-3 py-2 shadow-card">
                <p className="font-mono text-[9px] font-medium text-slate-400">LANE 11</p>
                <p className="mt-0.5 text-[11px] font-semibold text-ink">Mumbai → Bengaluru</p>
                <span className="mt-1 inline-flex rounded bg-risk-mediumSoft px-1.5 py-0.5 text-[8px] font-semibold text-risk-medium">ELEVATED</span>
              </div>
              <div className="absolute right-[0%] top-[4%] rounded-lg border border-line bg-white px-3 py-2 shadow-card">
                <p className="font-mono text-[9px] font-medium text-slate-400">MODEL</p>
                <p className="mt-0.5 text-[11px] font-semibold text-ink">Delay risk engine</p>
                <span className="mt-1 inline-flex rounded bg-brand-soft px-1.5 py-0.5 text-[8px] font-semibold text-brand">ONLINE</span>
              </div>
            </div>
            <div className="mt-10 grid max-w-[520px] grid-cols-3 gap-3 border-t border-[#D8E4E1] pt-5">
              {[
                { icon: ScanSearch, label: "Risk scoring" },
                { icon: BarChart3, label: "Driver analysis" },
                { icon: Boxes, label: "Batch triage" },
              ].map((item) => (
                <div key={item.label} className="flex items-center gap-2">
                  <item.icon className="h-3.5 w-3.5 text-brand" />
                  <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">{item.label}</span>
                </div>
              ))}
            </div>
          </div>
          <p className="relative z-10 text-[9px] font-medium uppercase tracking-[0.14em] text-slate-400">
            RoutePulse Logistics · Operations Console
          </p>
        </section>

        <section className="flex flex-col justify-center px-6 py-10 sm:px-12 lg:px-14 xl:px-20">
          <div className="mx-auto w-full max-w-[390px]">
            <div className="mb-8 flex items-center gap-2.5 lg:hidden">
              <div className="grid h-9 w-9 place-items-center rounded-[10px] bg-brand text-white">
                <RouteIcon className="h-[18px] w-[18px]" />
              </div>
              <div>
                <p className="text-[15px] font-semibold tracking-[-0.025em]">RoutePulse</p>
                <p className="text-[8px] font-semibold uppercase tracking-[0.16em] text-slate-400">Freight operations</p>
              </div>
            </div>
            <div className="mb-6">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-brand">Secure access</p>
              <h2 className="mt-2 text-[25px] font-semibold tracking-[-0.035em] text-ink">
                {mode === "login" ? "Sign in to the console" : "Create an operator account"}
              </h2>
            </div>

            <div className="mb-6 grid grid-cols-2 rounded-lg border border-line bg-slate-50 p-1">
              {(["login", "register"] as Mode[]).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => switchMode(option)}
                  className={`h-8 rounded-md text-[11px] font-semibold transition ${
                    mode === option ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"
                  }`}
                >
                  {option === "login" ? "Sign in" : "Register"}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "register" ? (
                <label className="block">
                  <span className="field-label">Full name</span>
                  <div className="relative">
                    <UserRound className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <input
                      className="field-input pl-9"
                      value={fullName}
                      onChange={(event) => setFullName(event.target.value)}
                      placeholder="Priya Nair"
                      autoComplete="name"
                      required
                      minLength={2}
                    />
                  </div>
                </label>
              ) : null}
              <label className="block">
                <span className="field-label">Work email</span>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <input
                    className="field-input pl-9"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="name@routepulse.in"
                    autoComplete="email"
                    required
                  />
                </div>
              </label>
              <label className="block">
                <span className="field-label">Password</span>
                <div className="relative">
                  <LockKeyhole className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <input
                    className="field-input pl-9 pr-10"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder={mode === "register" ? "At least 8 characters" : "Enter your password"}
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                    required
                    minLength={mode === "register" ? 8 : undefined}
                  />
                  <button
                    type="button"
                    className="absolute right-2.5 top-2.5 grid h-5 w-5 place-items-center text-slate-400 hover:text-ink"
                    onClick={() => setShowPassword((current) => !current)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </label>

              {error ? (
                <div className="rounded-lg border border-[#F1C0C0] bg-risk-highSoft px-3 py-2 text-[11px] leading-snug text-risk-high">
                  {error}
                </div>
              ) : null}

              <button type="submit" className="btn-primary mt-1 h-11 w-full" disabled={submitting}>
                {submitting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}
                {mode === "login" ? "Sign in" : "Create account"}
                {!submitting ? <ArrowRight className="h-4 w-4" /> : null}
              </button>
            </form>

            {mode === "login" ? (
              <div className="mt-7 border-t border-line pt-5">
                <div className="mb-2.5 flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.13em] text-slate-400">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Demo access
                </div>
                <div className="space-y-2">
                  {demoAccounts.map((account) => (
                    <button
                      key={account.email}
                      type="button"
                      onClick={() => useDemo(account.email, account.password)}
                      className="group flex w-full items-center justify-between gap-3 rounded-lg border border-line px-3 py-2.5 text-left transition hover:border-brand/30 hover:bg-brand-faint"
                    >
                      <div className="min-w-0">
                        <span className={`inline-flex rounded px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-[0.05em] ${account.tone}`}>
                          {account.role}
                        </span>
                        <p className="mt-1 text-[11px] font-semibold text-ink">{account.name}</p>
                        <p className="mt-0.5 truncate font-mono text-[10px] text-muted">{account.email}</p>
                        <p className="mt-0.5 font-mono text-[9px] text-slate-400">{account.password}</p>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="mt-6 border-t border-line pt-5 text-[10px] leading-relaxed text-muted">
                New accounts receive Operations Dispatcher access. Admin access is assigned by an ML Lead.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
