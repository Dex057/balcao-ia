import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Balcão · Distribuidora Vale do Ipê",
  description: "Demonstração: pedidos por mensagem e por áudio com aprovação, e perguntas em linguagem natural sobre as vendas de uma distribuidora fictícia.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#183f31" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
