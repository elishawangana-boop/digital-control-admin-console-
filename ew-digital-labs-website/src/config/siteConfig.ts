export type ProjectStatus = 'In Development' | 'Completed';

export interface ServiceItem {
  id: string;
  index: string;
  title: string;
  description: string;
  items: string[];
  accent: string;
  icon: 'code' | 'globe' | 'cpu' | 'layers';
}

export interface ProductItem {
  id: string;
  name: string;
  category: string;
  tagline: string;
  description: string;
  status: ProjectStatus;
  platform: string;
  imageUrl: string;
  imageAlt: string;
  highlights: string[];
  /** Leave empty until published (e.g. Google Play Store URL). */
  destinationUrl: string;
  destinationLabel: string;
}

export interface PortfolioItem {
  id: string;
  title: string;
  category: string;
  summary: string;
  status: ProjectStatus;
  platform: string;
  imageUrl: string;
  imageAlt: string;
  /** Leave empty until a public destination exists. */
  href: string;
}

export interface SocialLink {
  id: 'github' | 'linkedin' | 'x';
  label: string;
  /** Leave empty until your official profile URL is ready. */
  url: string;
}

/**
 * Centralized EW Digital Labs configuration.
 * Update company details, social links, product URLs, and contact settings here
 * without editing multiple components. Never store secrets in this file.
 */
export const siteConfig = {
  companyName: 'EW Digital Labs',
  founderName: 'Elisha Wangana',
  identity: 'Independent Software Development Studio',
  tagline: 'Technology designed to make a difference.',
  heroSubtext:
    'We build innovative software, websites and intelligent digital solutions.',
  aboutHeading: 'Building technology with purpose.',
  aboutDescription:
    'EW Digital Labs is an independent technology studio focused on developing practical software, modern websites and intelligent digital solutions that solve real-world problems.',
  contactHeading: 'Have a project in mind?',
  contactSubtext: "Let's turn your idea into a digital solution.",

  /**
   * Optional public contact details. Leave blank to avoid publishing unverified info.
   * Example once configured: 'hello@ewdigitallabs.com'
   */
  contact: {
    endpoint: '/api/contact',
    publicEmail: '',
    responseNote:
      'Inquiries are handled securely through our server-side contact endpoint.',
  },

  navigation: [
    { label: 'Home', href: '#home' },
    { label: 'About', href: '#about' },
    { label: 'Services', href: '#services' },
    { label: 'Products', href: '#products' },
    { label: 'Contact', href: '#contact' },
  ],

  projectTypes: [
    'Software Development',
    'Website Development',
    'AI & Automation',
    'Custom Digital Solutions',
    'General Inquiry',
  ],

  services: [
    {
      id: 'software-development',
      index: '01',
      title: 'Software Development',
      description: 'Reliable software tailored to everyday workflows and business operations.',
      items: ['Android applications', 'Custom software', 'Business applications'],
      accent: '#9164FF',
      icon: 'code',
    },
    {
      id: 'website-development',
      index: '02',
      title: 'Website Development',
      description: 'Fast, responsive web experiences built for clarity and long-term growth.',
      items: ['Business websites', 'Responsive web applications', 'Digital platforms'],
      accent: '#4B91FF',
      icon: 'globe',
    },
    {
      id: 'ai-automation',
      index: '03',
      title: 'AI & Automation',
      description: 'Practical automation that reduces manual effort and sharpens execution.',
      items: ['AI-powered solutions', 'Intelligent automation', 'Workflow optimization'],
      accent: '#3CCDDC',
      icon: 'cpu',
    },
    {
      id: 'custom-digital-solutions',
      index: '04',
      title: 'Custom Digital Solutions',
      description: 'Focused technical guidance and bespoke products designed around real needs.',
      items: ['Tailored digital products', 'Technology consulting', 'Custom client solutions'],
      accent: '#46D291',
      icon: 'layers',
    },
  ] satisfies ServiceItem[],

  /**
   * Add new studio products here as EW Digital Labs expands.
   */
  products: [
    {
      id: 'digital-control',
      name: 'Digital Control',
      category: 'Digital Wellbeing',
      tagline: 'Take Charge. Stay Focused.',
      description:
        'Digital Control is designed to help people manage digital distractions and build healthier technology habits.',
      status: 'In Development',
      platform: 'Android Application',
      imageUrl: '/images/digital-control-mockup.jpg',
      imageAlt: 'Digital Control Android app focus timer shown on a matte black smartphone',
      highlights: [
        'Intentional focus sessions',
        'Distraction management',
        'Healthier screen-time habits',
      ],
      destinationUrl: '',
      destinationLabel: 'Release Link Coming Soon',
    },
  ] as ProductItem[],

  /**
   * Selected Work showcase. Only list genuine projects — no fabricated client work.
   */
  portfolio: [
    {
      id: 'digital-control-project',
      title: 'Digital Control',
      category: 'Mobile Product',
      summary:
        'An Android digital wellbeing and productivity application built to help users reduce distractions and stay focused.',
      status: 'In Development',
      platform: 'Android',
      imageUrl: '/images/digital-control-mockup.jpg',
      imageAlt: 'Digital Control focus interface preview',
      href: '#products',
    },
  ] as PortfolioItem[],

  /**
   * Fill in official profile URLs once created. Unconfigured links stay disabled cleanly.
   */
  socialLinks: [
    { id: 'github', label: 'GitHub', url: '' },
    { id: 'linkedin', label: 'LinkedIn', url: '' },
    { id: 'x', label: 'X', url: '' },
  ] as SocialLink[],

  legalLastUpdated: 'December 2026',
};
