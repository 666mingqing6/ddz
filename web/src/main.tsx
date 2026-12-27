import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/cards.css";
import "./styles/table.css";
import "./styles/components.css";
import "./styles/animations.css";
import "./styles/auth.css";
import "./styles/lobby.css";
import "./styles/responsive.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
