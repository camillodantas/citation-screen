import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Citation Screen — the screen an AI crawler sees",
  description:
    "Paste a URL and get score cards, blockers and a tap-through fix plan. Local deterministic demo of one page's technical readiness, built with OpenUI.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
