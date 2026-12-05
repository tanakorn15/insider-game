import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans_Thai } from "next/font/google";
import "./globals.css";

const sansThai = IBM_Plex_Sans_Thai({
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "INSIDER // Discord Voice Interrogation",
  description:
    "บอร์ดเกม Insider ออนไลน์สำหรับเล่นผ่าน Discord Voice — ไร้จอกลาง ถนอมสายตาในโทน Matte Interrogation",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th" className={`${sansThai.variable} ${plexMono.variable}`}>
      <body>
        <div className="matte-grain" aria-hidden="true" />
        {children}
      </body>
    </html>
  );
}
