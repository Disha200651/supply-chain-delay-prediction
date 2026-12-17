import { LoaderCircle } from "lucide-react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { useAuth } from "./context/AuthContext";
import DriversPage from "./pages/DriversPage";
import LoginPage from "./pages/LoginPage";
import ModelsPage from "./pages/ModelsPage";
import OverviewPage from "./pages/OverviewPage";
import PredictorPage from "./pages/PredictorPage";
import SlicesPage from "./pages/SlicesPage";

function FullPageLoader() {
  return (
    <div className="grid min-h-screen place-items-center bg-canvas">
      <div className="flex items-center gap-2.5 rounded-xl border border-line bg-white px-4 py-3 shadow-card">
        <LoaderCircle className="h-4 w-4 animate-spin text-brand" />
        <span className="text-[12px] font-medium text-muted">Starting console</span>
      </div>
    </div>
  );
}

function ProtectedLayout() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <AppShell />;
}

function AdminOnly({ children }: { children: React.ReactNode }) {
  const { isAdmin } = useAuth();
  if (!isAdmin) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<ProtectedLayout />}>
        <Route index element={<OverviewPage />} />
        <Route path="predict" element={<PredictorPage />} />
        <Route path="drivers" element={<DriversPage />} />
        <Route path="slices" element={<SlicesPage />} />
        <Route
          path="models"
          element={
            <AdminOnly>
              <ModelsPage />
            </AdminOnly>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
