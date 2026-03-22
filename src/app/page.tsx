import AmbientBackground from "@/components/AmbientBackground";
import NavContainer from "@/components/NavContainer";
import { navGroups, navItems } from "@/data/nav.config";

export const runtime = 'edge';

export default function Home() {
  return (
    <main className="min-h-screen relative overflow-hidden font-sans selection:bg-blue-100 selection:text-blue-900" style={{ background: 'var(--bg-primary)' }}>
      {/* Dynamic Starfield & Meteor Background */}
      <AmbientBackground />

      <div className="p-6 sm:p-12 relative z-10 max-w-7xl mx-auto">
        <header className="flex flex-col gap-2 pt-8 pb-4">
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight drop-shadow-sm" style={{ color: 'var(--text-heading)' }}>
            导航站
          </h1>
        </header>

        <NavContainer groups={navGroups} items={navItems} />
      </div>
    </main>
  );
}
