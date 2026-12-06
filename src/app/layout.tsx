import type { Metadata } from "next";
import {
  Cinzel,
  IBM_Plex_Mono,
  IBM_Plex_Sans_Thai,
  JetBrains_Mono,
  Playfair_Display,
  Prompt,
  Sarabun,
  Space_Mono,
} from "next/font/google";
import "./globals.css";

const sansThai = IBM_Plex_Sans_Thai({
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
});

const prompt = Prompt({
  subsets: ["thai", "latin"],
  weight: ["500", "600", "700"],
  variable: "--font-heading",
});

const sarabun = Sarabun({
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-body",
});

const spaceMono = Space_Mono({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-space-mono",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-mono",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["500", "700"],
  variable: "--font-jetbrains",
});

const cinzel = Cinzel({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-display",
});

const playfair = Playfair_Display({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-serif",
});

export const metadata: Metadata = {
  title: "INSIDER — Digital Tabletop Briefing",
  description:
    "บอร์ดเกม Insider ออนไลน์สำหรับเล่นผ่าน Discord Voice — ไร้จอกลาง ในธีม Oink Velvet & Ivory",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="th"
      className={`${sansThai.variable} ${prompt.variable} ${sarabun.variable} ${spaceMono.variable} ${plexMono.variable} ${jetbrainsMono.variable} ${cinzel.variable} ${playfair.variable}`}
    >
      <body>
        <div className="matte-grain" aria-hidden="true" />
        {children}
      </body>
    </html>
  );
}
