import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SiteFlow | 現場・プロジェクト管理",
  description: "チームの案件と進捗を共有し、会議の記録や対応事項を次の会議に引き継げます。",
  other: {
    "codex-preview": "development",
  },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja">
      <body className="antialiased">{children}</body>
    </html>
  );
}
