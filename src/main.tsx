import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import PinnedApp from "./PinnedApp";

const isPinnedWindow =
  new URLSearchParams(window.location.search).get("window") === "compact";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {isPinnedWindow ? <PinnedApp /> : <App />}
  </React.StrictMode>,
);
