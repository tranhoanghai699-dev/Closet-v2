import type { Metadata } from "next";
import AuthGate from "@/components/auth-gate";
import "./globals.css";

export const metadata: Metadata = {
  title: "Closet — Tủ đồ của bạn",
  description: "Quản lý tủ đồ cá nhân và xử lý ảnh trang phục nền trong suốt.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body><AuthGate>{children}</AuthGate></body>
    </html>
  );
}
