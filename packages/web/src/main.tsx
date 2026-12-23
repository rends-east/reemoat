import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App, openingScreen } from "./App";
import "./index.css";
import { inNativeShell, setNativeTheme } from "./native";
import { installWakeDetection } from "./resume";
import { store } from "./store";
import { installTheme } from "./theme";
import { RootErrorBoundary } from "./ui/ErrorBoundary";

const root = document.getElementById("root");
if (root === null) throw new Error("no #root");

installTheme(inNativeShell() ? setNativeTheme : undefined);
// Outside React on purpose: StrictMode's double mount would mint two tokens and open two sockets.
installWakeDetection();
void store.bootstrap();

/** The first commit waits this long at most for the conversation it is of: both its halves are on this device. */
const OPENING_PATIENCE_MS = 150;

function draw(): void {
  createRoot(root!).render(
    <StrictMode>
      <RootErrorBoundary>
        <App />
      </RootErrorBoundary>
    </StrictMode>,
  );
}

void Promise.race([openingScreen(), new Promise((resolve) => setTimeout(resolve, OPENING_PATIENCE_MS))]).then(draw, draw);
