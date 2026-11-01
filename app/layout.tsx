import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Redline: review AI edits in a TipTap editor",
  description:
    "Review, steer, accept and undo AI edits in a rich-text editor, with every change tied to a brand rule.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
