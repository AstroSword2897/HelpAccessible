import { createRoot } from "react-dom/client";
import { installZod3Messages } from "@shared/zodMessages";
import App from "./App";
import "./index.css";
import "./styles/tokens.css";

installZod3Messages();

createRoot(document.getElementById("root")!).render(<App />);
