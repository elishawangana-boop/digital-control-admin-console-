import { ArrowRight } from 'lucide-react';
import { siteConfig } from '@/config/siteConfig';
import { ImageWithFallback } from '@/components/ImageWithFallback';

interface HeroSectionProps {
  onNavigate: (href: string) => void;
}

export function HeroSection({ onNavigate }: HeroSectionProps) {
  return (
    <section
      id="home"
      className="relative overflow-hidden border-b border-[#272C40]/60 bg-[#0C0E17] ew-hero-glow"
    >
      <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-12 px-5 py-20 sm:px-6 md:py-28 lg:grid-cols-12 lg:gap-10 lg:px-8 lg:py-32">
        <div className="relative z-10 lg:col-span-6">
          <p className="text-sm font-medium text-[#3CCDDC]">
            {siteConfig.identity}
          </p>
          <h1
            className="mt-4 text-4xl font-semibold tracking-tight text-white sm:text-5xl lg:text-[3.5rem] lg:leading-[1.08]"
            style={{ textWrap: 'balance' }}
          >
            {siteConfig.tagline}
          </h1>
          <p className="mt-6 max-w-lg text-base leading-relaxed text-[#A5AAB9] sm:text-lg">
            {siteConfig.heroSubtext}
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-4">
            <a
              href="#products"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('#products');
              }}
              className="ew-btn-primary inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-6 py-3 text-sm font-medium whitespace-nowrap"
            >
              <span>Explore Our Work</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
            <a
              href="#contact"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('#contact');
              }}
              className="ew-btn-secondary inline-flex min-h-[44px] items-center justify-center rounded-lg px-6 py-3 text-sm font-medium whitespace-nowrap"
            >
              Get In Touch
            </a>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-[#272C40] bg-[#171A27]">
            <ImageWithFallback
              src="/images/hero-visual.jpg"
              alt="Layered dark architectural glass planes representing EW Digital Labs engineering"
              loading="eager"
              fallbackLabel={siteConfig.companyName}
              className="h-full w-full object-cover object-right"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0C0E17]/45 via-transparent to-transparent"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
