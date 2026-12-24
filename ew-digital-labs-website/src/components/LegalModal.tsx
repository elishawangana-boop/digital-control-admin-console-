import { useEffect } from 'react';
import { X } from 'lucide-react';
import { siteConfig } from '@/config/siteConfig';

export type LegalDocType = 'privacy' | 'terms' | null;

interface LegalModalProps {
  activeDoc: LegalDocType;
  onClose: () => void;
}

export function LegalModal({ activeDoc, onClose }: LegalModalProps) {
  useEffect(() => {
    if (!activeDoc) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDoc, onClose]);

  if (!activeDoc) return null;

  const isPrivacy = activeDoc === 'privacy';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C0E17]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
      onClick={onClose}
    >
      <div
        className="relative max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#272C40] bg-[#171A27] p-6 sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#272C40] pb-4">
          <div>
            <h2
              id="legal-modal-title"
              className="text-xl font-semibold text-white"
            >
              {isPrivacy ? 'Privacy Policy' : 'Terms of Service'}
            </h2>
            <p className="mt-1 text-xs text-[#A5AAB9]">
              {siteConfig.companyName} · Last updated {siteConfig.legalLastUpdated}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal notice"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#272C40] bg-[#1F2333] text-[#A5AAB9] transition-colors hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-6 space-y-5 text-sm leading-relaxed text-[#A5AAB9]">
          {isPrivacy ? (
            <>
              <section className="space-y-2">
                <h3 className="text-base font-medium text-white">1. Information We Collect</h3>
                <p>
                  This website does not require user accounts and does not use invasive
                  advertising trackers. When you choose to submit a project inquiry, we
                  collect only the details you provide: your name, email address, project
                  type, and message.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="text-base font-medium text-white">2. How We Use Information</h3>
                <p>
                  Submitted inquiry details are used strictly to review your request and
                  respond to you regarding software, website, AI automation, or custom
                  digital solution projects. We do not sell personal information to third
                  parties.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="text-base font-medium text-white">3. Security & Retention</h3>
                <p>
                  Contact submissions are validated and processed server-side over HTTPS.
                  Basic spam-prevention checks run without storing unnecessary personal
                  profiles.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="text-base font-medium text-white">4. Products & Separate Apps</h3>
                <p>
                  Individual products published by {siteConfig.companyName}, including
                  Digital Control, maintain their own product-specific privacy practices
                  inside their respective applications and store listings.
                </p>
              </section>
            </>
          ) : (
            <>
              <section className="space-y-2">
                <h3 className="text-base font-medium text-white">1. Use of This Website</h3>
                <p>
                  This website provides general information about {siteConfig.companyName},
                  its services, and its software products. You agree to use it lawfully and
                  not attempt to disrupt or abuse any interactive forms or endpoints.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="text-base font-medium text-white">2. Intellectual Property</h3>
                <p>
                  Unless otherwise stated, the {siteConfig.companyName} name, branding,
                  interface designs, and original content on this site belong to{' '}
                  {siteConfig.companyName}.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="text-base font-medium text-white">3. Project Inquiries</h3>
                <p>
                  Submitting an inquiry does not create a binding contract. Project scope,
                  timelines, and deliverables are agreed separately in writing before work
                  begins.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="text-base font-medium text-white">4. Products in Development</h3>
                <p>
                  Products marked as &ldquo;In Development&rdquo; may evolve prior to public
                  release. Availability, features, and release dates remain subject to
                  change.
                </p>
              </section>
            </>
          )}
        </div>

        <div className="mt-8 flex justify-end border-t border-[#272C40] pt-4">
          <button
            type="button"
            onClick={onClose}
            className="ew-btn-secondary rounded-lg px-4 py-2 text-sm font-medium"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
