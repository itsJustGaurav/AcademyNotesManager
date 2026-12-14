import axios from "axios";

const localBackendUrl =
  "https://females-better-temperatures-cross.trycloudflare.com";
const configuredBaseUrl = import.meta.env.DEV
  ? import.meta.env.VITE_API_URL?.trim()
  : localBackendUrl;
const baseURL = configuredBaseUrl
  .replace(/\/+$/, "")
  .replace(/\/api$/i, "");

export const apiConfigError =
  !import.meta.env.DEV && !baseURL
    ? "VITE_API_URL must be configured for the frontend deployment."
    : "";

export const api = axios.create({
  baseURL,
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  const token =
    typeof window !== "undefined"
      ? window.localStorage.getItem("academySessionToken")
      : null;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const isGoogleLogin = error.config?.url?.includes("/auth/google");
    const isUnauthenticated = error.response?.data?.message === "Login required";
    if (
      error.response?.status === 401 &&
      !isGoogleLogin &&
      !isUnauthenticated &&
      typeof window !== "undefined"
    ) {
      window.dispatchEvent(new Event("academy:session-expired"));
    }
    return Promise.reject(error);
  },
);
