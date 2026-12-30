import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { ShieldOff } from 'lucide-react';
import { AuthProvider, useAuth } from '@/src/context/AuthContext';
import { ErrorBoundary, PrimaryButton, SectionCard, StatusLabel } from '@/src/components/ui/Primitives';
import { LoginView } from '@/src/components/auth/LoginView';
import { AppLayout } from '@/src/components/layout/AppLayout';
import { OverviewPage } from '@/src/pages/OverviewPage';
import { UsersPage } from '@/src/pages/UsersPage';
import { AnalyticsPage } from '@/src/pages/AnalyticsPage';
import { DiagnosticsPage } from '@/src/pages/DiagnosticsPage';
import { SupportCentrePage } from '@/src/pages/SupportCentrePage';
import { CommunityPage } from '@/src/pages/CommunityPage';
import { SubscriptionsPage } from '@/src/pages/SubscriptionsPage';
import { AppConfigurationPage } from '@/src/pages/AppConfigurationPage';
import { NotificationsPage } from '@/src/pages/NotificationsPage';
import { AdministratorsPage } from '@/src/pages/AdministratorsPage';
import { AuditLogsPage } from '@/src/pages/AuditLogsPage';
import { SettingsPage } from '@/src/pages/SettingsPage';
import type { PermissionKey } from '@/src/types/admin';

function ProtectedRoute({
  permission,
  children,
}: {
  permission: PermissionKey | 'always';
  children: ReactNode;
}) {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();

  if (!hasPermission(permission)) {
    return (
      <SectionCard className="max-w-lg mx-auto mt-10">
        <div className="space-y-4">
          <StatusLabel tone="error" label="Permission denied" />
          <div className="flex items-start gap-3">
            <ShieldOff className="h-5 w-5 text-[#F56473] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold text-[#F1F3F9]">
                Restricted section
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#A5AAB9]">
                Your administrator account does not hold the required permission ({permission}) to
                access this area. Owner-only operations are also enforced on the backend.
              </p>
            </div>
          </div>
          <PrimaryButton type="button" onClick={() => navigate('/')}>
            Return to Overview
          </PrimaryButton>
        </div>
      </SectionCard>
    );
  }

  return <>{children}</>;
}

function ConsoleRouter() {
  const { status } = useAuth();

  if (status !== 'authorized' && status !== 'preview') {
    return <LoginView />;
  }

  return (
    <AppLayout>
      <Routes>
        <Route
          path="/"
          element={
            <ProtectedRoute permission="dashboard.view">
              <OverviewPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/users"
          element={
            <ProtectedRoute permission="users.view">
              <UsersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/analytics"
          element={
            <ProtectedRoute permission="analytics.view">
              <AnalyticsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/diagnostics"
          element={
            <ProtectedRoute permission="diagnostics.view">
              <DiagnosticsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/support"
          element={
            <ProtectedRoute permission="support.manage">
              <SupportCentrePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/community"
          element={
            <ProtectedRoute permission="analytics.view">
              <CommunityPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/subscriptions"
          element={
            <ProtectedRoute permission="subscriptions.view">
              <SubscriptionsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/configuration"
          element={
            <ProtectedRoute permission="configuration.manage">
              <AppConfigurationPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/notifications"
          element={
            <ProtectedRoute permission="notifications.manage">
              <NotificationsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/administrators"
          element={
            <ProtectedRoute permission="administrators.manage">
              <AdministratorsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/audit-logs"
          element={
            <ProtectedRoute permission="audit.view">
              <AuditLogsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings"
          element={
            <ProtectedRoute permission="always">
              <SettingsPage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppLayout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <ConsoleRouter />
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
