import { Code2, Cpu, Globe, Layers } from 'lucide-react';
import { siteConfig, type ServiceItem } from '@/config/siteConfig';

function ServiceIcon({ icon, color }: { icon: ServiceItem['icon']; color: string }) {
  const props = { className: 'h-5 w-5', style: { color }, 'aria-hidden': true as const };
  switch (icon) {
    case 'code':
      return <Code2 {...props} />;
    case 'globe':
      return <Globe {...props} />;
    case 'cpu':
      return <Cpu {...props} />;
    case 'layers':
      return <Layers {...props} />;
  }
}

export function ServicesSection() {
  return (
    <section id="services" className="border-b border-[#272C40]/60 bg-[#0C0E17]">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 lg:px-8 lg:py-24">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-[#4B91FF]">Services</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            What we build.
          </h2>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2">
          {siteConfig.services.map((service) => (
            <article
              key={service.id}
              className="ew-card-surface flex h-full flex-col rounded-2xl p-6 sm:p-8"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#1F2333]">
                  <ServiceIcon icon={service.icon} color={service.accent} />
                </div>
                <span className="font-mono text-xs tabular-nums text-[#A5AAB9]/70">
                  {service.index}
                </span>
              </div>

              <h3 className="mt-6 text-xl font-semibold text-white">
                {service.title}
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-[#A5AAB9]">
                {service.description}
              </p>

              <ul className="mt-6 space-y-2 border-t border-[#272C40] pt-5 text-sm text-[#A5AAB9]">
                {service.items.map((item) => (
                  <li key={item} className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="h-1 w-1 rounded-full shrink-0"
                      style={{ backgroundColor: service.accent }}
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
