import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LeadTriage — Messy Lead Intake & Triage Pipeline",
  description:
    "Ingest unstructured leads from forms, CSVs, and webhooks; extract structured data with LLM validation; enrich via live DNS/HTTP checks; and triage deterministically.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
