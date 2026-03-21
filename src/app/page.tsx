import AmbientBackground from "@/components/AmbientBackground";
import NavContainer from "@/components/NavContainer";
import { navGroups, navItems } from "@/data/nav.config";

export const dynamic = 'force-dynamic';

export default function Home() {
  return (
    <main className="min-h-screen relative overflow-hidden font-sans selection:bg-blue-100 selection:text-blue-900" style={{ background: 'var(--bg-primary)' }}>
      {/* Dynamic Starfield & Meteor Background */}
      <AmbientBackground />

      <div className="p-6 sm:p-12 relative z-10 max-w-7xl mx-auto">
        <header className="flex flex-col gap-2 pt-8 pb-4">
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight drop-shadow-sm" style={{ color: 'var(--text-heading)' }}>
            Navigation
          </h1>
          <p className="text-lg font-medium tracking-wide" style={{ color: 'var(--text-secondary)' }}>您的专属聚合导航站探索空间</p>
        </header>

        <NavContainer groups={navGroups} items={navItems} />
      </div>
    </main>
  );
}
