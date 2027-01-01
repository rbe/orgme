import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import "./core/styles/app.css";
import App from "./App.tsx";
import { SignInGate } from "./access/SignInGate.tsx";
import { createAppQueryClient } from "./core/lib/queryClient.ts";

/**
 * Built outside the component tree, so StrictMode's double render cannot
 * create a second cache (and a second global error handler) — see
 * `createAppQueryClient` for the failed-write safety net it carries.
 */
const queryClient = createAppQueryClient();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <SignInGate>
        <App />
      </SignInGate>
    </QueryClientProvider>
  </StrictMode>,
);
