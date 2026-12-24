import { useCallback, useEffect, useState } from 'react';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { LegalModal, type LegalDocType } from '@/components/LegalModal';
import { HeroSection } from '@/sections/HeroSection';
import { AboutSection } from '@/sections/AboutSection';
import { ServicesSection } from '@/sections/ServicesSection';
import { ProductsSection } from '@/sections/ProductsSection';
import { PortfolioSection } from '@/sections/PortfolioSection';
import { ContactSection } from '@/sections/ContactSection';

export function App() {
  const [legalDoc, setLegalDoc] = useState<LegalDocType>(null);

  useEffect(() => {
    const syncLegalHash = () => {
      const hash = window.location.hash;
      if (hash === '#privacy') setLegalDoc('privacy');
      else if (hash === '#terms') setLegalDoc('terms');
    };
    syncLegalHash();
    window.addEventListener('hashchange', syncLegalHash);
    return () => window.removeEventListener('hashchange', syncLegalHash);
  }, []);

  const handleNavigate = useCallback((href: string) => {
    if (href === '#privacy') {
      setLegalDoc('privacy');
      return;
    }
    if (href === '#terms') {
      setLegalDoc('terms');
      return;
    }
    const targetId = href.replace(/^#/, '');
    const target = document.getElementById(targetId);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.history.replaceState(null, '', href);
    }
  }, []);

  const handleCloseLegal = useCallback(() => {
    setLegalDoc(null);
    if (window.location.hash === '#privacy' || window.location.hash === '#terms') {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  return (
    <div className="min-h-screen bg-[#0C0E17] text-white">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-lg focus:bg-[#9164FF] focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>

      <Navbar onNavigate={handleNavigate} />

      <main id="main-content">
        <HeroSection onNavigate={handleNavigate} />
        <AboutSection />
        <ServicesSection />
        <ProductsSection onNavigate={handleNavigate} />
        <PortfolioSection onNavigate={handleNavigate} />
        <ContactSection />
      </main>

      <Footer onNavigate={handleNavigate} onOpenLegal={setLegalDoc} />

      <LegalModal activeDoc={legalDoc} onClose={handleCloseLegal} />
    </div>
  );
}

export default App;
