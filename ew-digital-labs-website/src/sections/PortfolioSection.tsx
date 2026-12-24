import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { siteConfig, type ProjectStatus } from '@/config/siteConfig';
import { ImageWithFallback } from '@/components/ImageWithFallback';

type FilterOption = 'All' | ProjectStatus;

interface PortfolioSectionProps {
  onNavigate: (href: string) => void;
}

const FILTERS: FilterOption[] = ['All', 'In Development', 'Completed'];

export function PortfolioSection({ onNavigate }: PortfolioSectionProps) {
  const [activeFilter, setActiveFilter] = useState<FilterOption>('All');

  const projects = useMemo(() => {
    if (activeFilter === 'All') return siteConfig.portfolio;
    return siteConfig.portfolio.filter((item) => item.status === activeFilter);
  }, [activeFilter]);

  return (
    <section id="work" className="border-b border-[#272C40]/60 bg-[#0C0E17]">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 lg:px-8 lg:py-24">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-[#46D291]">Portfolio</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              Selected Work.
            </h2>
          </div>

          <div
            role="tablist"
            aria-label="Filter projects by status"
            className="inline-flex w-fit items-center gap-1 rounded-lg border border-[#272C40] bg-[#171A27] p-1"
          >
            {FILTERS.map((filter) => {
              const selected = activeFilter === filter;
              return (
                <button
                  key={filter}
                  role="tab"
                  type="button"
                  aria-selected={selected}
                  onClick={() => setActiveFilter(filter)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    selected
                      ? 'bg-[#1F2333] text-white'
                      : 'text-[#A5AAB9] hover:text-white'
                  }`}
                >
                  {filter}
                </button>
              );
            })}
          </div>
        </div>

        {projects.length === 0 ? (
          <div className="mt-12 rounded-2xl border border-[#272C40] bg-[#171A27] p-10 text-center">
            <h3 className="text-lg font-medium text-white">
              No completed projects published yet
            </h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#A5AAB9]">
              Our studio is currently focused on building Digital Control. Completed releases
              will appear here as they ship.
            </p>
            <button
              type="button"
              onClick={() => setActiveFilter('In Development')}
              className="mt-6 ew-btn-secondary inline-flex min-h-[40px] items-center rounded-lg px-4 py-2 text-sm font-medium"
            >
              View In Development
            </button>
          </div>
        ) : (
          <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {projects.map((project) => (
              <article
                key={project.id}
                className="ew-card-surface flex h-full flex-col overflow-hidden rounded-2xl"
              >
                <div className="aspect-[4/3] w-full overflow-hidden bg-[#1F2333]">
                  <ImageWithFallback
                    src={project.imageUrl}
                    alt={project.imageAlt}
                    fallbackLabel={project.title}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="flex flex-1 flex-col p-6">
                  <p className="text-xs font-medium text-[#A5AAB9]">
                    <span>{project.category}</span>
                    <span className="mx-2 text-[#323954]" aria-hidden="true">
                      ·
                    </span>
                    <span
                      className={
                        project.status === 'Completed'
                          ? 'text-[#46D291]'
                          : 'text-[#FFAF50]'
                      }
                    >
                      {project.status}
                    </span>
                  </p>
                  <h3 className="mt-2.5 text-lg font-semibold text-white">
                    {project.title}
                  </h3>
                  <p className="mt-2 flex-1 text-sm leading-relaxed text-[#A5AAB9]">
                    {project.summary}
                  </p>
                  {project.href && (
                    <a
                      href={project.href}
                      onClick={(e) => {
                        if (project.href.startsWith('#')) {
                          e.preventDefault();
                          onNavigate(project.href);
                        }
                      }}
                      className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-[#4B91FF] transition-colors hover:text-[#3CCDDC]"
                    >
                      <span>View details</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
