import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { watchBar } from "@reemoat/ui";
import "../index.css";
import "./team.css";
import { installTheme } from "../theme";
import { RootErrorBoundary } from "../ui/ErrorBoundary";
import { toast } from "../ui/Toast";
import { createRealClient } from "./api";
import { takeOauthReturn } from "./apps/oauth";
import { App, provideSignIn } from "./App";
import { takeConsent } from "./connections/consent";
import { createDemoClient } from "./demo";
import { takeSetupReturn } from "./git/setup";
import { TeamStore } from "./store";

const root = document.getElementById("root");
if (root === null) throw new Error("no #root");

installTheme();
// Before anything else, so that what GitHub sent does not stay in the address.
takeSetupReturn(window.location, window.history);
// An app's code goes no further than memory.
takeOauthReturn(window.location, window.history);
takeConsent(window.location);
const demo = new URLSearchParams(window.location.search).get("demo") === "1";
// Outside React: StrictMode's double mount would open two feeds.
const store = TeamStore.create(demo ? createDemoClient(Number(new URLSearchParams(window.location.search).get("tasks")) || 0) : createRealClient(), (text) => toast("error", text));
provideSignIn(store);
void store.start();

watchBar();
createRoot(root).render(
  <StrictMode>
    <RootErrorBoundary>
      <App store={store} />
    </RootErrorBoundary>
  </StrictMode>,
);
