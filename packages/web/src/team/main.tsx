import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installPull, watchBar } from "@reemoat/ui";
import "../index.css";
import "./team.css";
import "./scene/scene.css";
import "./editor/field.css";
import "../ui/drawn.css";
import "../ui/fileView.css";
import { installTheme } from "../theme";
import { RootErrorBoundary } from "../ui/ErrorBoundary";
import { toast } from "../ui/Toast";
import { createRealClient } from "./api";
import { takeOauthReturn } from "./apps/oauth";
import { App, provideSignIn } from "./App";
import { takeConsent } from "./connections/consent";
import { createDemoClient } from "./demo";
import { watchFresh } from "./fresh";
import { takeSetupReturn } from "./git/setup";
import { TeamStore } from "./store";

const root = document.getElementById("root");
if (root === null) throw new Error("no #root");

installTheme();
takeSetupReturn(window.location, window.history);
takeOauthReturn(window.location, window.history);
takeConsent(window.location);
const demo = new URLSearchParams(window.location.search).get("demo") === "1";
const store = TeamStore.create(demo ? createDemoClient(Number(new URLSearchParams(window.location.search).get("tasks")) || 0) : createRealClient(), (text) => toast("error", text));
provideSignIn(store);
void store.start();
watchFresh(store);

watchBar();
installPull(document);
createRoot(root).render(
  <StrictMode>
    <RootErrorBoundary>
      <App store={store} />
    </RootErrorBoundary>
  </StrictMode>,
);
