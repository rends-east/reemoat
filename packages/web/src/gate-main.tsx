import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { watchBar } from "@reemoat/ui";
import "./index.css";
import * as cp from "./cp";
import { store } from "./gateStore";
import { provideSignInAuth } from "./signInAuth";
import { GateApp } from "./ui/gate/GateApp";
import { RootErrorBoundary } from "./ui/ErrorBoundary";

cp.onSignedOut((failure) => store.handleSignedOut(failure));
provideSignInAuth(store);

const root = document.getElementById("root");
if (root === null) throw new Error("no #root");

void store.refreshConfig();

watchBar();
createRoot(root).render(
  <StrictMode>
    <RootErrorBoundary>
      <GateApp />
    </RootErrorBoundary>
  </StrictMode>,
);
