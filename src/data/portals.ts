import type { CarrierId } from '../types';

export const TRANSAMERICA_EAPP_URL =
  'https://igoforms2.ipipeline.com/CossEnterpriseSuite/(S(db402artgcybfkal1mb1chwe))/webforms/newcaseresp.aspx';

export interface PortalLink {
  id: string;
  label: string;
  subtitle: string;
  url: string;
  accent: string;
  hint?: string;
}

export interface DirectoryCarrier {
  key: string;
  name: string;
  phone: string;
  defaultUrl: string;
  timeline: string;
  category: string;
  accent: string;
}

export const CORE_AGENT_PORTALS: PortalLink[] = [
  {
    id: 'gateway_hcms',
    label: 'Gateway / HCMS',
    subtitle: 'CRM, Leads & IP Reports',
    url: 'https://ww3.familyfirstlife.com/',
    accent: '#0a84ff',
  },
  {
    id: 'surelc',
    label: 'SureLC Contracting',
    subtitle: 'SuranceBay Producer Login',
    url: 'https://surelc.com/',
    accent: '#10b981',
    hint: 'Use your agency email link for producer sign-in',
  },
  {
    id: 'integrity',
    label: 'Integrity Leads',
    subtitle: 'Lead Center (Code: EIQXYDES)',
    url: 'https://integrity.com/lifecenter/',
    accent: '#8b5cf6',
  },
  {
    id: 'diligence',
    label: 'Diligence Hub',
    subtitle: 'Training & Blueprints',
    url: 'https://ffldiligence.com/',
    accent: '#f59e0b',
    hint: 'PW: wintheday',
  },
  {
    id: 'diligence_submit',
    label: 'Submit Policy (Diligence)',
    subtitle: 'Post AP to Agency Discord',
    url: 'https://submit.ffldiligence.com/',
    accent: '#5865F2',
  },
  {
    id: 'americo_demo',
    label: 'Americo Demo e-App',
    subtitle: 'Practice Applications',
    url: 'https://tools-demo.americoagent.com/',
    accent: '#ea580c',
  },
];

export const CARRIER_DIRECTORY: DirectoryCarrier[] = [
  {
    key: 'americo',
    name: 'Americo',
    phone: '(800) 231-0801',
    defaultUrl:
      'https://account.americoagent.com/Identity/Account/Login/?returnUrl=https%3a%2f%2ftools.americoagent.com%2f',
    timeline: '1–7 days',
    category: 'FE / Term / Mortgage',
    accent: '#ea580c',
  },
  {
    key: 'mutual_of_omaha',
    name: 'Mutual of Omaha',
    phone: '(800) 775-7896',
    defaultUrl: 'https://www3.mutualofomaha.com/mobile-quotes/#/home',
    timeline: '1–5 days',
    category: 'FE / GI / IUL',
    accent: '#0d9488',
  },
  {
    key: 'transamerica',
    name: 'Transamerica',
    phone: '(844) 533-7206',
    defaultUrl: TRANSAMERICA_EAPP_URL,
    timeline: '1–2 weeks',
    category: 'FE / Term / Living Ben.',
    accent: '#e11d48',
  },
  {
    key: 'corebridge',
    name: 'Corebridge',
    phone: '(877) 399-7747',
    defaultUrl:
      'https://www.connext.corebridgefinancial.com/life/connext-portal/public/login',
    timeline: '1–2 weeks',
    category: 'FE / GIWL / Quick Term',
    accent: '#2563eb',
  },
  {
    key: 'american_amicable',
    name: 'American Amicable',
    phone: '(800) 736-7311',
    defaultUrl: 'https://www.insuranceapplication.com/cgi/webapp/mlogin.aspx',
    timeline: '7 days',
    category: 'FE / Whole Life',
    accent: '#0284c7',
  },
  {
    key: 'national_life',
    name: 'National Life Group',
    phone: '(866) 272-6630',
    defaultUrl: 'https://nationallife.com/agent',
    timeline: '1–2 weeks',
    category: 'IUL / Annuities',
    accent: '#10b981',
  },
  {
    key: 'aetna',
    name: 'Aetna',
    phone: '(877) 913-8467',
    defaultUrl: 'https://www.aetnaseniorproducts.com/',
    timeline: '1–7 days',
    category: 'Senior / FE / Med',
    accent: '#7c3aed',
  },
  {
    key: 'fg',
    name: 'Fidelity & Guaranty (F&G)',
    phone: '(877) 234-4848',
    defaultUrl: 'https://saleslink.fglife.com/',
    timeline: '1–2 weeks',
    category: 'IUL / Annuities',
    accent: '#eab308',
  },
  {
    key: 'ethos',
    name: 'Ethos',
    phone: '(800) 906-3310',
    defaultUrl: 'https://agents.ethoslife.com/login',
    timeline: '1–5 days',
    category: 'Instant Term / WL',
    accent: '#06b6d4',
  },
  {
    key: 'ladder',
    name: 'Ladder Life',
    phone: '(800) 445-6758',
    defaultUrl: 'https://www.ladderlife.com/login',
    timeline: '1–5 days',
    category: 'Digital Term',
    accent: '#3b82f6',
  },
  {
    key: 'athene',
    name: 'Athene',
    phone: '(888) 266-8489',
    defaultUrl: 'https://www.athene.com/producer/login',
    timeline: '1–2 weeks',
    category: 'Annuities',
    accent: '#6366f1',
  },
  {
    key: 'chubb',
    name: 'Chubb',
    phone: '',
    defaultUrl: 'https://ww3.familyfirstlife.com/',
    timeline: '0–2 days',
    category: 'Supplemental / AD&D',
    accent: '#8b5cf6',
  },
  {
    key: 'instabrain',
    name: 'Instabrain',
    phone: '',
    defaultUrl: 'https://ww3.familyfirstlife.com/',
    timeline: '2–5 days',
    category: 'Instant-Decision Term',
    accent: '#7c3aed',
  },
];

export const CARRIER_EAPP_PORTALS: Record<CarrierId, { name: string; url: string; phone: string }> = {
  americo: {
    name: 'Americo',
    url: 'https://account.americoagent.com/Identity/Account/Login/?returnUrl=https%3a%2f%2ftools.americoagent.com%2f',
    phone: '(800) 231-0801',
  },
  mutual_of_omaha: {
    name: 'Mutual of Omaha',
    url: 'https://www3.mutualofomaha.com/mobile-quotes/#/home',
    phone: '(800) 775-7896',
  },
  corebridge: {
    name: 'Corebridge',
    url: 'https://www.connext.corebridgefinancial.com/life/connext-portal/public/login',
    phone: '(877) 399-7747',
  },
  transamerica: {
    name: 'Transamerica',
    url: TRANSAMERICA_EAPP_URL,
    phone: '(844) 533-7206',
  },
  instabrain: {
    name: 'Instabrain',
    url: 'https://ww3.familyfirstlife.com/',
    phone: 'Launch via Gateway / NLC',
  },
};
