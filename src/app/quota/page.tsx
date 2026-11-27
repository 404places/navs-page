import type { Metadata } from "next";
import AmbientBackground from "@/components/AmbientBackground";
import QuotaDashboard from "@/components/QuotaDashboard";

export const runtime = "edge";

export const metadata: Metadata = {
  title: "Antigravity 额度监控 - Noplace 导航站",
  description: "查看 Antigravity 5 小时与周限额剩余情况及近 7 天趋势",
};

export default function QuotaPage() {
  return (
    <main
      className="min-h-screen relative overflow-hidden font-sans selection:bg-blue-100 selection:text-blue-900"
      style={{ background: "var(--bg-primary)" }}
    >
      <AmbientBackground />
      <QuotaDashboard />
    </main>
  );
}
