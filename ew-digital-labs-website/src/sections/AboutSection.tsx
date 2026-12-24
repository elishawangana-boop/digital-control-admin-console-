import { siteConfig } from '@/config/siteConfig';
import { ImageWithFallback } from '@/components/ImageWithFallback';

export function AboutSection() {
  return (
    <section id="about" className="border-b border-[#272C40]/60 bg-[#0C0E17]">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 lg:px-8 lg:py-24">
        <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12 lg:gap-14">
          <div className="flex flex-col justify-center lg:col-span-6">
            <p className="text-sm font-medium text-[#9164FF]">About</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              {siteConfig.aboutHeading}
            </h2>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#A5AAB9]">
              {siteConfig.aboutDescription}
            </p>
            <div className="mt-8 border-t border-[#272C40] pt-6 text-sm text-[#A5AAB9]">
              <span>Founded by {siteConfig.founderName}</span>
              <span className="mx-2.5 text-[#323954]" aria-hidden="true">
                ·
              </span>
              <span>Local & international clients</span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="aspect-[16/10] w-full overflow-hidden rounded-2xl border border-[#272C40] bg-[#171A27] lg:h-full">
              <ImageWithFallback
                src="/images/studio-prism.jpg"
                alt="Precision glass and slate geometric prisms symbolizing thoughtful software engineering"
                fallbackLabel="Engineering Clarity"
                className="h-full w-full object-cover"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
