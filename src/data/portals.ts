import type { CarrierId } from '../types';

export interface PortalLink {
  id: string;
  label: string;
  subtitle: string;
  url: string;
  accent: string;
  hint?: string;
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
    id: 'americo_demo',
    label: 'Americo Demo e-App',
    subtitle: 'Practice Applications',
    url: 'https://tools-demo.americoagent.com/',
    accent: '#ea580c',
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
    url: 'https://www.transamerica.com/login/financial-professional',
    phone: '(844) 533-7206',
  },
  instabrain: {
    name: 'Instabrain',
    url: 'https://ww3.familyfirstlife.com/',
    phone: 'Launch via Gateway / NLC',
  },
};
