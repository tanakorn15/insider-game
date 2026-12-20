import type { Metadata } from "next";
import {
  IBM_Plex_Sans_Thai,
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
  weight: ["500", "600", "700", "800"],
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

export const metadata: Metadata = {
  title: "INSIDER — Digital Tabletop Game",
  description:
    "บอร์ดเกม Insider ออนไลน์สำหรับเล่นผ่านการคุยเสียง — สไตล์ Oink Pocket Print",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="th"
      className={`${sansThai.variable} ${prompt.variable} ${sarabun.variable} ${spaceMono.variable}`}
    >
      <body>
        <div className="matte-grain" aria-hidden="true" />
        {children}
      </body>
    </html>
  );
}
