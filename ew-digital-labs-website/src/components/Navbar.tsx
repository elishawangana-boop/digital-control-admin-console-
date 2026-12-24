import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { siteConfig } from '@/config/siteConfig';
import { Logo } from '@/components/Logo';

interface NavbarProps {
  onNavigate: (href: string) => void;
}

export function Navbar({ onNavigate }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLinkClick = (href: string) => {
    setMobileOpen(false);
    onNavigate(href);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#272C40]/80 bg-[#0C0E17]/88 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-5 sm:px-6 lg:px-8">
        <a
          href="#home"
          onClick={(e) => {
            e.preventDefault();
            handleLinkClick('#home');
          }}
          className="shrink-0 whitespace-nowrap focus-visible:rounded-md"
          aria-label={`${siteConfig.companyName} home`}
        >
          <Logo />
        </a>

        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-[#A5AAB9]"
        >
          {siteConfig.navigation.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={(e) => {
                e.preventDefault();
                handleLinkClick(item.href);
              }}
              className="whitespace-nowrap shrink-0 transition-colors duration-150 hover:text-white focus-visible:rounded-sm"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <a
            href="#contact"
            onClick={(e) => {
              e.preventDefault();
              handleLinkClick('#contact');
            }}
            className="hidden md:inline-flex ew-btn-primary items-center justify-center rounded-lg px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0"
          >
            Get In Touch
          </a>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex md:hidden h-10 w-10 items-center justify-center rounded-lg border border-[#272C40] bg-[#171A27] text-white transition-colors hover:border-[#323954]"
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-menu"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          id="mobile-nav-menu"
          aria-label="Mobile navigation"
          className="md:hidden border-t border-[#272C40] bg-[#0C0E17] px-5 py-4"
        >
          <div className="flex flex-col gap-1">
            {siteConfig.navigation.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => {
                  e.preventDefault();
                  handleLinkClick(item.href);
                }}
                className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-[#A5AAB9] transition-colors hover:bg-[#171A27] hover:text-white"
              >
                {item.label}
              </a>
            ))}
            <a
              href="#contact"
              onClick={(e) => {
                e.preventDefault();
                handleLinkClick('#contact');
              }}
              className="mt-2 ew-btn-primary flex min-h-[44px] items-center justify-center rounded-lg px-4 py-2.5 text-sm font-medium whitespace-nowrap"
            >
              Get In Touch
            </a>
          </div>
        </nav>
      )}
    </header>
  );
}
