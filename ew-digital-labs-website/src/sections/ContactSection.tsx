import { type FormEvent, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Send } from 'lucide-react';
import { siteConfig } from '@/config/siteConfig';

interface FormState {
  name: string;
  email: string;
  projectType: string;
  message: string;
  website: string; // Honeypot spam trap
}

interface FieldErrors {
  name?: string;
  email?: string;
  projectType?: string;
  message?: string;
}

const INITIAL_FORM: FormState = {
  name: '',
  email: '',
  projectType: siteConfig.projectTypes[0],
  message: '',
  website: '',
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validate(values: FormState): FieldErrors {
  const errors: FieldErrors = {};
  if (values.name.trim().length < 2) {
    errors.name = 'Please enter your name.';
  } else if (values.name.trim().length > 100) {
    errors.name = 'Name must be under 100 characters.';
  }

  if (!EMAIL_PATTERN.test(values.email.trim())) {
    errors.email = 'Please enter a valid email address.';
  }

  if (!siteConfig.projectTypes.includes(values.projectType as (typeof siteConfig.projectTypes)[number])) {
    errors.projectType = 'Please choose a valid project type.';
  }

  if (values.message.trim().length < 10) {
    errors.message = 'Please share a brief message (at least 10 characters).';
  } else if (values.message.trim().length > 3000) {
    errors.message = 'Message must be under 3,000 characters.';
  }
  return errors;
}

export function ContactSection() {
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error' | 'not_configured';
    message: string;
  } | null>(null);
  const renderedAtRef = useRef<number>(Date.now());

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);

    const validationErrors = validate(form);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(siteConfig.contact.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email.trim(),
          projectType: form.projectType,
          message: form.message.trim(),
          website: form.website,
          elapsedMs: Date.now() - renderedAtRef.current,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? ((await response.json()) as {
            ok?: boolean;
            message?: string;
            error?: { code?: string; message?: string };
          })
        : null;

      if (response.ok && payload?.ok) {
        setFeedback({
          tone: 'success',
          message: payload.message || 'Thank you. Your inquiry has been sent successfully.',
        });
        setForm(INITIAL_FORM);
        setErrors({});
        renderedAtRef.current = Date.now();
        return;
      }

      if (response.status === 503 || response.status === 404 || payload?.error?.code === 'not_configured') {
        setFeedback({
          tone: 'not_configured',
          message:
            payload?.error?.message ||
            'Online message delivery is not yet connected on this deployment. No message was sent.',
        });
        return;
      }

      setFeedback({
        tone: 'error',
        message:
          payload?.error?.message ||
          'We could not submit your inquiry right now. Please try again later.',
      });
    } catch {
      setFeedback({
        tone: 'error',
        message:
          'Unable to reach the contact server. Please check your connection and try again.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section id="contact" className="bg-[#0C0E17]">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 lg:px-8 lg:py-24">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-14">
          <div className="lg:col-span-5">
            <p className="text-sm font-medium text-[#9164FF]">Contact</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              {siteConfig.contactHeading}
            </h2>
            <p className="mt-4 max-w-md text-base leading-relaxed text-[#A5AAB9]">
              {siteConfig.contactSubtext}
            </p>

            <div className="mt-8 space-y-4 border-t border-[#272C40] pt-6 text-sm text-[#A5AAB9]">
              <p>{siteConfig.contact.responseNote}</p>
              {siteConfig.contact.publicEmail ? (
                <p>
                  Email:{' '}
                  <a
                    href={`mailto:${siteConfig.contact.publicEmail}`}
                    className="text-white underline decoration-[#9164FF]/60 underline-offset-4 transition-colors hover:decoration-[#9164FF]"
                  >
                    {siteConfig.contact.publicEmail}
                  </a>
                </p>
              ) : (
                <p className="text-xs text-[#A5AAB9]/75">
                  Direct business email can be configured in site settings once published.
                </p>
              )}
            </div>
          </div>

          <div className="lg:col-span-7">
            <form
              onSubmit={(e) => void handleSubmit(e)}
              noValidate
              className="rounded-2xl border border-[#272C40] bg-[#171A27] p-6 sm:p-8"
            >
              {/* Hidden honeypot trap for automated spam bots */}
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="ew-contact-website">Leave this field empty</label>
                <input
                  id="ew-contact-website"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={form.website}
                  onChange={(e) => setForm((prev) => ({ ...prev, website: e.target.value }))}
                />
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="contact-name" className="block text-sm font-medium text-white">
                    Name
                  </label>
                  <input
                    id="contact-name"
                    name="name"
                    type="text"
                    required
                    maxLength={100}
                    value={form.name}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, name: e.target.value }));
                      if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
                    }}
                    placeholder="Your name"
                    className="mt-2 h-11 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3.5 text-sm text-white placeholder-[#A5AAB9]/55 transition-colors focus:border-[#9164FF] focus:outline-none"
                    aria-invalid={Boolean(errors.name)}
                    aria-describedby={errors.name ? 'contact-name-error' : undefined}
                  />
                  {errors.name && (
                    <p id="contact-name-error" className="mt-1.5 text-xs text-[#F56473]">
                      {errors.name}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="contact-email" className="block text-sm font-medium text-white">
                    Email
                  </label>
                  <input
                    id="contact-email"
                    name="email"
                    type="email"
                    required
                    maxLength={160}
                    value={form.email}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, email: e.target.value }));
                      if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
                    }}
                    placeholder="you@example.com"
                    className="mt-2 h-11 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3.5 text-sm text-white placeholder-[#A5AAB9]/55 transition-colors focus:border-[#9164FF] focus:outline-none"
                    aria-invalid={Boolean(errors.email)}
                    aria-describedby={errors.email ? 'contact-email-error' : undefined}
                  />
                  {errors.email && (
                    <p id="contact-email-error" className="mt-1.5 text-xs text-[#F56473]">
                      {errors.email}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-5">
                <label htmlFor="contact-type" className="block text-sm font-medium text-white">
                  Project type
                </label>
                <select
                  id="contact-type"
                  name="projectType"
                  value={form.projectType}
                  onChange={(e) => setForm((prev) => ({ ...prev, projectType: e.target.value }))}
                  className="mt-2 h-11 w-full rounded-lg border border-[#272C40] bg-[#1F2333] px-3.5 text-sm text-white transition-colors focus:border-[#9164FF] focus:outline-none"
                >
                  {siteConfig.projectTypes.map((type) => (
                    <option key={type} value={type} className="bg-[#171A27] text-white">
                      {type}
                    </option>
                  ))}
                </select>
                {errors.projectType && (
                  <p className="mt-1.5 text-xs text-[#F56473]">{errors.projectType}</p>
                )}
              </div>

              <div className="mt-5">
                <label htmlFor="contact-message" className="block text-sm font-medium text-white">
                  Message
                </label>
                <textarea
                  id="contact-message"
                  name="message"
                  required
                  rows={5}
                  maxLength={3000}
                  value={form.message}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, message: e.target.value }));
                    if (errors.message) setErrors((prev) => ({ ...prev, message: undefined }));
                  }}
                  placeholder="Tell us briefly about your project or idea..."
                  className="mt-2 w-full rounded-lg border border-[#272C40] bg-[#1F2333] p-3.5 text-sm text-white placeholder-[#A5AAB9]/55 transition-colors focus:border-[#9164FF] focus:outline-none"
                  aria-invalid={Boolean(errors.message)}
                  aria-describedby={errors.message ? 'contact-message-error' : undefined}
                />
                {errors.message && (
                  <p id="contact-message-error" className="mt-1.5 text-xs text-[#F56473]">
                    {errors.message}
                  </p>
                )}
              </div>

              {feedback && (
                <div
                  role="status"
                  className={`mt-5 flex items-start gap-2.5 rounded-lg border p-3.5 text-sm ${
                    feedback.tone === 'success'
                      ? 'border-[#46D291]/35 bg-[#46D291]/10 text-[#46D291]'
                      : feedback.tone === 'not_configured'
                        ? 'border-[#FFAF50]/35 bg-[#FFAF50]/10 text-[#FFAF50]'
                        : 'border-[#F56473]/35 bg-[#F56473]/10 text-[#F56473]'
                  }`}
                >
                  {feedback.tone === 'success' ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{feedback.message}</span>
                </div>
              )}

              <div className="mt-6">
                <button
                  type="submit"
                  disabled={submitting}
                  className="ew-btn-primary inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg px-6 py-3 text-sm font-medium disabled:opacity-60 sm:w-auto"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>{submitting ? 'Sending...' : 'Send Inquiry'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}
