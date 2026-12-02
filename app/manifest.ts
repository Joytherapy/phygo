import type { MetadataRoute } from "next";

// Web app manifest: lets PHYGO be added to the iPad/Android home screen and
// open full screen, without Safari's address bar. On iPadOS a home-screen
// app also keeps its local storage (IndexedDB) instead of having it cleared
// after 7 days without use, which the upcoming offline save queue relies on.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/dashboard",
    name: "PHYGO",
    short_name: "PHYGO",
    description: "Clinical workspace for physiotherapists.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0B0D12",
    theme_color: "#0B0D12",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
