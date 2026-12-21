import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://citation.camillodantas.com"),
  alternates: { canonical: "/" },
  openGraph: { title: "Citation Screen — the screen an AI crawler sees", description: "Paste a URL and get score cards, blockers and a tap-through fix plan. Real server-side audit, rendered with OpenUI Lang.", url: "https://citation.camillodantas.com/", type: "website" },
  title: "Citation Screen — the screen an AI crawler sees",
  description:
    "Paste a URL and get score cards, blockers and a tap-through fix plan. Real server-side audit of one page's AI-crawler readiness, rendered with OpenUI Lang.",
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
