import { Route, Routes } from "react-router-dom";

import { AccountPage } from "./pages/account-page";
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
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
