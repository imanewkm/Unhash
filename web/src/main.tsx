import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import "./index.css";
import { Layout } from "./components/ui";
import { I18nProvider } from "./lib/i18n";
import { isRefreshRequired } from "./lib/pagination";
import { LiveProvider } from "./lib/ws";
import { AddressPage } from "./pages/Address";
import { BlockPage } from "./pages/Block";
import { BlocksPage } from "./pages/Blocks";
import { ContractPage } from "./pages/Contract";
import { ContractsPage } from "./pages/Contracts";
import { DashboardPage } from "./pages/Dashboard";
import { EventsPage } from "./pages/Events";
import { NotFoundPage } from "./pages/NotFound";
import { SearchPage } from "./pages/Search";
import { TransactionPage } from "./pages/Transaction";
import { TransactionsPage } from "./pages/Transactions";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      retry: (failures, error) => failures < 1 && !isRefreshRequired(error),
      refetchOnWindowFocus: false,
    },
  },
});

function App(): JSX.Element {
  return (
    <I18nProvider>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <LiveProvider>
          <Layout>
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/blocks" element={<BlocksPage />} />
              <Route path="/block/:number" element={<BlockPage />} />
              <Route path="/transactions" element={<TransactionsPage />} />
              <Route path="/tx/:hash" element={<TransactionPage />} />
              <Route path="/address/:address" element={<AddressPage />} />
              <Route path="/events" element={<EventsPage />} />
              <Route path="/contracts" element={<ContractsPage />} />
              <Route path="/contracts/:address" element={<ContractPage />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Layout>
        </LiveProvider>
      </BrowserRouter>
    </QueryClientProvider>
    </I18nProvider>
  );
}

const container = document.getElementById("root");
if (container === null) throw new Error("#root element not found");
createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
