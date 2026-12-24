import { ArrowUpRight } from 'lucide-react';
import { siteConfig } from '@/config/siteConfig';
import { ImageWithFallback } from '@/components/ImageWithFallback';

interface ProductsSectionProps {
  onNavigate: (href: string) => void;
}

export function ProductsSection({ onNavigate }: ProductsSectionProps) {
  return (
    <section id="products" className="border-b border-[#272C40]/60 bg-[#0C0E17]">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 lg:px-8 lg:py-24">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-[#3CCDDC]">Products</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            Our Products.
          </h2>
        </div>

        <div className="mt-12 space-y-8">
          {siteConfig.products.map((product) => (
            <article
              key={product.id}
              className="grid grid-cols-1 items-stretch overflow-hidden rounded-2xl border border-[#272C40] bg-[#171A27] lg:grid-cols-12"
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#1F2333] lg:col-span-6 lg:aspect-auto">
                <ImageWithFallback
                  src={product.imageUrl}
                  alt={product.imageAlt}
                  fallbackLabel={product.name}
                  className="h-full w-full object-cover"
                />
              </div>

              <div className="flex flex-col justify-center p-6 sm:p-10 lg:col-span-6">
                <p className="text-xs font-medium text-[#A5AAB9]">
                  <span>{product.platform}</span>
                  <span className="mx-2 text-[#323954]" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[#FFAF50]">{product.status}</span>
                </p>

                <h3 className="mt-3 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                  {product.name}
                </h3>
                <p className="mt-2 text-base font-medium text-[#9164FF]">
                  {product.tagline}
                </p>
                <p className="mt-4 max-w-lg text-sm leading-relaxed text-[#A5AAB9] sm:text-base">
                  {product.description}
                </p>

                <ul className="mt-6 space-y-2 border-t border-[#272C40] pt-5 text-sm text-[#A5AAB9]">
                  {product.highlights.map((highlight) => (
                    <li key={highlight} className="flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className="h-1 w-1 rounded-full bg-[#3CCDDC] shrink-0"
                      />
                      <span>{highlight}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  {product.destinationUrl ? (
                    <a
                      href={product.destinationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ew-btn-primary inline-flex min-h-[44px] items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-medium whitespace-nowrap"
                    >
                      <span>{product.destinationLabel}</span>
                      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </a>
                  ) : (
                    <a
                      href="#contact"
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigate('#contact');
                      }}
                      className="ew-btn-secondary inline-flex min-h-[44px] items-center justify-center rounded-lg px-5 py-2.5 text-sm font-medium whitespace-nowrap"
                    >
                      Ask About Release Updates
                    </a>
                  )}
                  {!product.destinationUrl && (
                    <span className="text-xs text-[#A5AAB9]/80">
                      {product.destinationLabel}
                    </span>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
