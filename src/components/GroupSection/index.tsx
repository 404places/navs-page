interface GroupSectionProps {
  title: string;
  description?: string;
  children: React.ReactNode;
}

export default function GroupSection({ title, description, children }: GroupSectionProps) {
  return (
    <section className="mb-12 last:mb-0 w-full">
      <div className="mb-6">
        <h2 className="text-2xl font-bold inline-flex items-center gap-2" style={{ color: 'var(--text-heading)' }}>
          <span className="w-1.5 h-6 bg-blue-500 rounded-full inline-block"></span>
          {title}
        </h2>
        {description && (
          <p className="mt-2 ml-3.5 text-sm" style={{ color: 'var(--text-secondary)' }}>{description}</p>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {children}
      </div>
    </section>
  );
}
