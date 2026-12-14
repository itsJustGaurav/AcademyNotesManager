import React from "react";
import { createRoot } from "react-dom/client";
import { GoogleOAuthProvider } from "@react-oauth/google";
import App from "./App.jsx";
import "./style.css";
const googleClientId =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  "701559633672-nr2l03i3s0kjoo9sr6ql2h9oj5c387a3.apps.googleusercontent.com";

createRoot(document.getElementById("root")).render(
  <GoogleOAuthProvider clientId={googleClientId}>
    <App />
  </GoogleOAuthProvider>,
);
