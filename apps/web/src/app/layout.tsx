import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { TopWorkInProgressBanner } from "../components/TopWorkInProgressBanner";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Geospatial Works | Surveying, Mapping & GIS",
  description: "Surveying, mapping, GIS, and spatial insight for projects across Bangladesh.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col pt-7" suppressHydrationWarning>
        <TopWorkInProgressBanner />
        {children}
      </body>
    </html>
  );
}
