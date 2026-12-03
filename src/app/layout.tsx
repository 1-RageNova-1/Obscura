import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Obscura — Code Protection",
  description: "Protect and obfuscate your source code with Obscura.",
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
