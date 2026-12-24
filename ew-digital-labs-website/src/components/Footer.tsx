import { siteConfig } from '@/config/siteConfig';
import { Logo } from '@/components/Logo';
import type { LegalDocType } from '@/components/LegalModal';

interface FooterProps {
  onNavigate: (href: string) => void;
  onOpenLegal: (doc: LegalDocType) => void;
}

export function Footer({ onNavigate, onOpenLegal }: FooterProps) {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="border-t border-[#272C40] bg-[#0C0E17]">
      <div className="mx-auto max-w-6xl px-5 py-14 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-4">
            <a
              href="#home"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('#home');
              }}
              className="inline-flex focus-visible:rounded-md"
              aria-label={`${siteConfig.companyName} home`}
            >
              <Logo />
            </a>
            <p className="max-w-xs text-sm leading-relaxed text-[#A5AAB9]">
              {siteConfig.tagline}
            </p>
            <p className="text-xs text-[#A5AAB9]/80">
              {siteConfig.identity} · Founded by {siteConfig.founderName}
            </p>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-white">Navigation</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-[#A5AAB9]">
              {siteConfig.navigation.map((item) => (
                <li key={item.href}>
                  <a
                    href={item.href}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(item.href);
                    }}
                    className="transition-colors hover:text-white"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-white">Services</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-[#A5AAB9]">
              {siteConfig.services.map((service) => (
                <li key={service.id}>
                  <a
                    href="#services"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('#services');
                    }}
                    className="transition-colors hover:text-white"
                  >
                    {service.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-white">Products & Social</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-[#A5AAB9]">
              {siteConfig.products.map((product) => (
                <li key={product.id}>
                  <a
                    href="#products"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('#products');
                    }}
                    className="transition-colors hover:text-white"
                  >
                    {product.name}
                  </a>
                </li>
              ))}
            </ul>

            <div className="mt-5 flex flex-wrap items-center gap-4 text-xs text-[#A5AAB9]">
              {siteConfig.socialLinks.map((social) =>
                social.url ? (
                  <a
                    key={social.id}
                    href={social.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="transition-colors hover:text-white"
                  >
                    {social.label}
                  </a>
                ) : (
                  <span
                    key={social.id}
                    title={`${social.label} profile link not yet configured`}
                    className="cursor-default text-[#A5AAB9]/50"
                  >
                    {social.label}
                  </span>
                )
              )}
            </div>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-4 border-t border-[#272C40] pt-6 text-xs text-[#A5AAB9] sm:flex-row sm:items-center sm:justify-between">
          <p>
            © <span className="tabular-nums">{currentYear}</span> {siteConfig.companyName}. All
            rights reserved.
          </p>
          <div className="flex flex-wrap items-center gap-6">
            <button
              type="button"
              onClick={() => onOpenLegal('privacy')}
              className="transition-colors hover:text-white"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal('terms')}
              className="transition-colors hover:text-white"
            >
              Terms of Service
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
