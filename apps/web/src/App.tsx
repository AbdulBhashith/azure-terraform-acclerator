import { BrowserRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "./components/Layout";
import { DashboardPage } from "./pages/DashboardPage";
import { SettingsPage } from "./pages/SettingsPage";
import { PhasePlaceholderPage } from "./pages/PhasePlaceholderPage";

const queryClient = new QueryClient();

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<DashboardPage />} />
            <Route
              path="onboarding"
              element={
                <PhasePlaceholderPage
                  title="Platform Onboarding & Level 0 Bootstrap"
                  phase="Phase 8"
                  description="Guided setup for Git connections, enterprise repository initialization, and two-stage Azure backend state bootstrap."
                />
              }
            />
            <Route
              path="landing-zones"
              element={
                <PhasePlaceholderPage
                  title="Enterprise Landing Zone Hierarchy (L0–L3)"
                  phase="Phase 5"
                  description="Navigate Level 0 Foundation, Level 1 Governance & AI Policies, Level 2 Regional Hub Networking, and Level 3 Workload Landing Zones."
                />
              }
            />
            <Route
              path="catalog"
              element={
                <PhasePlaceholderPage
                  title="Azure Verified Modules (AVM) Catalog"
                  phase="Phase 3"
                  description="Browse pinned official Microsoft AVM modules, enterprise wrappers, required inputs, and security defaults."
                />
              }
            />
            <Route
              path="workloads"
              element={
                <PhasePlaceholderPage
                  title="Workload Configuration & Incremental HCL Codegen"
                  phase="Phase 4"
                  description="Generate and safely merge Terraform resources into environment-specific folders with Monaco AST diff preview and terraform validate."
                />
              }
            />
            <Route
              path="ai-landing-zone"
              element={
                <PhasePlaceholderPage
                  title="AI Landing Zone & Regional AI Gateways"
                  phase="Phase 7"
                  description="Configure Regional AI Gateways (APIM), Microsoft Agent Landing Zones, and Traditional AI/ML workloads."
                />
              }
            />
            <Route
              path="git"
              element={
                <PhasePlaceholderPage
                  title="Git Operations & Pull Requests"
                  phase="Phase 2"
                  description="Connect GitHub or Azure DevOps Repos, manage branches, push validated Terraform changes, and track Pull Requests."
                />
              }
            />
            <Route
              path="deployments"
              element={
                <PhasePlaceholderPage
                  title="Azure DevOps Pipelines & Deployments"
                  phase="Phase 6"
                  description="Trigger PL-* deployment pipelines, inspect plans, enforce PRD approval gates, and stream execution logs."
                />
              }
            />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
