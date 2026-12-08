import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const sans = Inter({ subsets: ["latin"], variable: "--sans", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--mono", display: "swap" });

export const metadata = {
  title: "divchu183 — deteksi live TikTok",
  description: "Pantau room live TikTok dengan koin terbanyak secara berkala.",
};

export const viewport = { themeColor: "#0a0a0c" };

export default function RootLayout({ children }) {
  return (
    <html lang="id" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
