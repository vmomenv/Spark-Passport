import { Route, Routes } from "react-router-dom";

import { AccountPage } from "./pages/account-page";
import { AdminAppsPage } from "./pages/admin/admin-apps-page";
import { AdminAuditPage } from "./pages/admin/admin-audit-page";
import { AdminConsentsPage } from "./pages/admin/admin-consents-page";
import { AdminDashboardPage } from "./pages/admin/admin-dashboard-page";
import { AdminKeysPage } from "./pages/admin/admin-keys-page";
import { AdminStatusPage } from "./pages/admin/admin-status-page";
import { AdminUserDetailPage } from "./pages/admin/admin-user-detail-page";
import { AdminUsersPage } from "./pages/admin/admin-users-page";
import { AdminWebhooksPage } from "./pages/admin/admin-webhooks-page";
import { ApplicationsPage } from "./pages/applications-page";
import { AuthorizePage } from "./pages/authorize-page";
import { AuthorizationDeniedPage } from "./pages/authorization-denied-page";
import { LandingPage } from "./pages/landing-page";
import { LoginPage } from "./pages/login-page";
import { LogoutPage } from "./pages/logout-page";
import { SessionsPage } from "./pages/sessions-page";
import { NotFoundPage } from "./pages/not-found-page";

export function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/account" element={<AccountPage />} />
      <Route path="/account/applications" element={<ApplicationsPage />} />
      <Route path="/account/sessions" element={<SessionsPage />} />
      <Route path="/authorize" element={<AuthorizePage />} />
      <Route path="/authorize/denied" element={<AuthorizationDeniedPage />} />
      <Route path="/logout" element={<LogoutPage />} />
      <Route path="/admin" element={<AdminDashboardPage />} />
      <Route path="/admin/users" element={<AdminUsersPage />} />
      <Route path="/admin/users/:id" element={<AdminUserDetailPage />} />
      <Route path="/admin/apps" element={<AdminAppsPage />} />
      <Route path="/admin/consents" element={<AdminConsentsPage />} />
      <Route path="/admin/login-logs" element={<AdminAuditPage loginOnly />} />
      <Route path="/admin/audit-logs" element={<AdminAuditPage />} />
      <Route path="/admin/webhooks" element={<AdminWebhooksPage />} />
      <Route path="/admin/keys" element={<AdminKeysPage />} />
      <Route path="/admin/status" element={<AdminStatusPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
