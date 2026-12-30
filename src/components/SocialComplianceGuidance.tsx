import { GlassCard } from './GlassUI';

type StateNote = {
  name: string;
  status: string;
  hours: string;
  consent: string;
  frequency: string;
  texts: string;
  takeaway: string;
  sources: { label: string; href: string }[];
};

const states: StateNote[] = [
  {
    name: 'Florida', status: 'Verified summary',
    hours: '8 a.m.–8 p.m. in the called party’s local time.',
    consent: 'Fla. Stat. 501.059 requires prior express written consent for covered automated marketing calls/texts and prerecorded voicemail; exceptions apply.',
    frequency: 'No more than 3 calls in 24 hours on the same subject.',
    texts: 'Text messages are expressly covered by 501.059.',
    takeaway: 'Keep written consent records, identify the caller, and do not block caller ID. Florida insurance ads must not mislead or imply government/Medicare sponsorship; obtain carrier/IMO approval.',
    sources: [{ label: 'Fla. Stat. 501.059', href: 'https://www.leg.state.fl.us/Statutes/index.cfm?App_mode=Display_Statute&URL=0500-0599/0501/Sections/0501.059.html' }, { label: 'Fla. Stat. 626.9541', href: 'https://www.leg.state.fl.us/Statutes/index.cfm?App_mode=Display_Statute&URL=0600-0699/0626/Sections/0626.9541.html' }],
  },
  {
    name: 'Maryland', status: 'Verified statutory summary; scope caveat below',
    hours: '8 a.m.–8 p.m. in the called party’s time zone.',
    consent: 'For covered solicitations using an automated number-selection/dialing system or a recorded message, prior express written consent is required. The statute defines this consent to authorize calls, texts, or voicemail; do not infer that every text is covered by this particular prohibition.',
    frequency: 'Maximum 3 solicitations to the same called party in 24 hours on the same subject, regardless of calling number.',
    texts: 'Text is included in the statutory definition of written consent; whether a given text falls within the covered solicitation provisions depends on facts and other law.',
    takeaway: 'Transmit caller identity and number; keep proof of consent. Maryland insurance-advertising requirements were not verified in this review—get carrier/IMO approval and check the Insurance Article before publishing.',
    sources: [{ label: 'Md. Code, Com. Law §§ 14-4501–4502', href: 'https://mgaleg.maryland.gov/mgawebsite/Laws/StatuteText?article=gcl&section=14-4502' }, { label: 'Md. Code, Pub. Util. § 8-205', href: 'https://mgaleg.maryland.gov/mgawebsite/Laws/StatuteText?article=gpu&section=8-205' }, { label: 'HB 37 / Chapter 414 effective-date record', href: 'https://mgale.maryland.gov/mgawebsite/Legislation/Details/HB0037?ys=2023RS' }],
  },
  {
    name: 'Oklahoma', status: 'Verified calling limits; other scope unverified',
    hours: '8 a.m.–8 p.m. recipient local time.',
    consent: 'Covered automated calls/texts have statutory consent requirements; exact exceptions and scope should be checked against the current Act for the planned campaign.',
    frequency: 'Maximum 3 calls in 24 hours on the same subject.',
    texts: 'Automated solicitation text is addressed in the Act; broader manual-text coverage is unverified here.',
    takeaway: 'Do not conceal caller ID; confirm the current statute and exemptions before campaign launch.',
    sources: [{ label: 'Oklahoma Telephone Solicitation Act (statute text)', href: 'https://govt.westlaw.com/okjc/Document/N07A5375022B011EDB75D87F4AE3C972D' }],
  },
  {
    name: 'Washington', status: 'Verified calling hours; other fields unverified',
    hours: 'Commercial telephone solicitation calls may not be received before 8 a.m. or after 8 p.m. local time.',
    consent: 'State consent standard for this campaign type not verified in this pass.',
    frequency: 'No state frequency cap verified in the cited section.',
    texts: 'Text-specific state coverage not verified in the cited section.',
    takeaway: 'Keep calls inside the customer-local window; check the Washington Telephone Solicitation Act and applicable federal text rules before sending.',
    sources: [{ label: 'RCW 80.36.390', href: 'https://apps.leg.wa.gov/RCW/default.aspx?cite=80.36.390' }],
  },
  {
    name: 'Texas', status: 'Verified general hours; consent/text scope caveat',
    hours: 'Texas State Law Library summarizes business solicitation hours as 9 a.m.–9 p.m.; Sundays have a separate 12 p.m.–9 p.m. window.',
    consent: 'Consent and exemptions vary by call/text method and statutory chapter; do not treat this hours summary as a consent determination.',
    frequency: 'No general frequency cap verified in the cited source.',
    texts: 'Texas law reaches some text solicitations, but consent-based and other exemptions are fact-specific; exact scope unverified for a particular campaign.',
    takeaway: 'Check the current Texas statute and your campaign’s consent/exemption facts before sending.',
    sources: [{ label: 'Texas State Law Library: telemarketing hours', href: 'https://www.sll.texas.gov/faqs/how-late-can-telemarketers-call/' }],
  },
  {
    name: 'New York', status: 'Verified summary',
    hours: '8 a.m.–9 p.m. at the customer’s location, unless the customer expressly consents to another time.',
    consent: 'The statute treats electronic messaging texts as telemarketing; written, specific-seller consent is required for prerecorded-message solicitation. Other consent questions depend on the method and applicable federal law.',
    frequency: 'No general numeric frequency cap verified in § 399-z.',
    texts: 'Real-time/near-real-time electronic messaging texts are expressly included; DNC and opt-out provisions apply as stated in the statute.',
    takeaway: 'Scrub against the national DNC list at the statutory interval, provide the required disclosures, and preserve records.',
    sources: [{ label: 'N.Y. General Business Law § 399-z', href: 'https://www.nysenate.gov/legislation/laws/GBS/399-Z' }],
  },
  {
    name: 'California', status: 'Verified ADAD rule; broader rules unverified',
    hours: 'For automatic dialing-announcing devices, calls received in California are prohibited from 9 p.m. to 9 a.m. California time.',
    consent: 'The reviewed PUC provisions require a natural-voice introduction that identifies the call, asks whether the recipient consents to hear the recording, and discloses an AI-generated/altered voice. This is not a complete consent analysis.',
    frequency: 'No frequency cap verified in the cited PUC sections.',
    texts: 'The cited ADAD provisions concern calls. California-specific marketing-text consent rules were not verified in this pass.',
    takeaway: 'Treat the 9 a.m.–9 p.m. window as applying to covered ADAD calls only; verify seller registration, insurance advertising, and text requirements separately.',
    sources: [{ label: 'Cal. Pub. Util. Code § 2872', href: 'https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?sectionNum=2872.&lawCode=PUC' }, { label: 'Cal. Pub. Util. Code § 2874', href: 'https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?sectionNum=2874.&lawCode=PUC' }],
  },
  {
    name: 'Illinois', status: 'Verified Telephone Solicitations Act scope; caveat',
    hours: 'The Telephone Solicitations Act bars covered sales calls from 9 p.m. to 8 a.m.',
    consent: 'The Act requires a live operator to ask at the start whether the person consents to the solicitation. It lists licensed insurers and their agents among entities outside this Act; do not assume that removes other federal/state obligations.',
    frequency: 'No numeric frequency cap verified in the cited Act.',
    texts: 'The Act defines solicitation as live-operator telephone calls; text-specific coverage under this Act is not shown. Apply relevant federal text rules and verify any other Illinois law.',
    takeaway: 'Check whether the caller/seller fits the Act’s insurer/agent exclusion, then separately review autodialer, prerecorded-voice, and text rules.',
    sources: [{ label: '815 ILCS 413, official Illinois General Assembly', href: 'https://www.ilga.gov/Legislation/ILCS/Articles?ActID=2349&ChapterID=67&Print=True' }],
  },
  {
    name: 'Pennsylvania', status: 'Verified current amended text',
    hours: 'Act 47 of 2026 took effect 90 days after July 20, 2026 (October 18, 2026): no solicitation on Sundays or legal holidays, or before 9 a.m./after 7 p.m.',
    consent: 'The 2026 text requires prior express written consent for robocalls, with statutory exceptions; it defines the term to include texts.',
    frequency: 'No numeric frequency cap identified in the reviewed Act 47 text.',
    texts: 'Telephone solicitation includes texts; listed STOP/QUIT/END/REVOKE/OPT OUT/CANCEL/UNSUBSCRIBE replies indicate opt-out intent in the amended text.',
    takeaway: 'Use the 9 a.m.–7 p.m. customer-local window, do not solicit Sundays/legal holidays, retain specific written consent for covered robocalls/texts, and check statutory exclusions.',
    sources: [{ label: 'Pennsylvania Act 47 of 2026', href: 'https://legis.state.pa.us/WU01/LI/LI/US/HTM/2026/0/0047..HTM' }],
  },
  {
    name: 'New Jersey', status: 'Verified call window; text scope unverified',
    hours: 'Unsolicited telemarketing sales calls may not be made 9 p.m.–8 a.m. at the customer’s local time.',
    consent: 'A consent standard for every call type was not verified in the cited provisions; follow applicable federal consent requirements.',
    frequency: 'No numeric frequency cap verified in the cited provision.',
    texts: 'The cited section is framed around unsolicited sales calls; text-specific state coverage not verified here.',
    takeaway: 'Observe customer-local hours, identify the caller and purpose, preserve DNC suppression, and verify registration requirements.',
    sources: [{ label: 'N.J. P.L. 2023, c.58 (amends C.56:8-128)', href: 'https://pub.njleg.gov/bills/2022/PL23/58_.HTM' }],
  },
  {
    name: 'Georgia', status: 'Verified for ADAD; live-call/text details limited',
    hours: 'Georgia PSC guidance says live solicitors should not call before 8 a.m. or after 9 p.m.; the Georgia ADAD statute separately limits covered devices to 8 a.m.–9 p.m.',
    consent: 'The cited PSC guidance does not establish a general consent threshold. ADAD consent scope must be checked in current statute/rules; unverified here.',
    frequency: 'No numeric cap verified in the cited official guidance.',
    texts: 'Georgia’s cited telephone-solicitation definition is voice communication; text-specific state coverage unverified.',
    takeaway: 'Identify the caller and honor do-not-call requests. Verify permit and consent requirements before using automated dialing equipment.',
    sources: [{ label: 'Georgia PSC telephone solicitation guidance', href: 'https://psc.ga.gov/about-the-psc/consumer-corner/telephone/consumer-rights/telephone-solicitation/' }, { label: 'Georgia PSC Rule 515-14-1 (official)', href: 'https://rules.sos.ga.gov/GAC/515-14-1' }, { label: 'Georgia PSC Rule 515-12-1 (official ADAD conditions)', href: 'https://rules.sos.ga.gov/gac/515-12-1' }],
  },
  {
    name: 'Arizona', status: 'Verified automated solicitation rule; other fields unverified',
    hours: 'No Arizona-specific general calling window verified in the cited statute.',
    consent: 'A.R.S. § 13-2919 prohibits covered automated selection/dialing plus recorded message or text solicitation, except with prior express invitation/permission or an existing business relationship.',
    frequency: 'No numeric cap verified in the cited section.',
    texts: 'The statute expressly includes automated solicitation text messages; the consent exception is in the same section.',
    takeaway: 'Do not send automated marketing texts/calls without checking that the recipient and method fit the statute’s permission or relationship exception.',
    sources: [{ label: 'A.R.S. § 13-2919, Arizona Legislature', href: 'https://www.azleg.gov/viewDocument/?docName=http%3A%2F%2Fwww.azleg.gov%2Fars%2F13%2F02919.htm' }],
  },
  {
    name: 'Colorado', status: 'Verified no-call list requirements; hours/consent gaps marked',
    hours: 'No Colorado-specific general calling-hours rule verified in the reviewed state materials; follow federal 8 a.m.–9 p.m. baseline unless a stricter rule applies.',
    consent: 'The reviewed Colorado No-Call Act addresses registered-list suppression and registration, not a general written-consent threshold; method-specific consent remains unverified here.',
    frequency: 'No numeric frequency cap verified in the cited sections.',
    texts: 'State text-message coverage under these No-Call Act sections was not established in this review.',
    takeaway: 'Register and scrub the applicable Colorado no-call list, avoid caller-ID blocking, and separately verify automated-call and text requirements.',
    sources: [{ label: 'Colorado Revised Statutes § 6-1-904 (official legislative PDF)', href: 'https://content.leg.colorado.gov/sites/default/files/images/olls/crs2024-title-06.pdf' }, { label: 'Colorado Legislative Council telemarketing brief', href: 'https://content.leg.colorado.gov/publications/state-and-federal-laws-regarding-telemarketing' }],
  },
];

export function SocialComplianceGuidance() {
  return <GlassCard className="p-5 space-y-4">
    <div><p className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">Agent compliance notes</p><h2 className="text-lg font-bold mt-1">Lead generation and advertising</h2><p className="text-xs text-[var(--text-muted)] mt-1">Educational reminders, not legal advice. Rules change; verify current federal, state, carrier and IMO requirements before every campaign.</p></div>
    <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-3 text-sm font-semibold">Top line: follow the law where the CUSTOMER is located, and only sell in states where you are licensed. iAgent does not license you.</div>
    <ul className="list-disc pl-5 space-y-2 text-sm text-[var(--text-secondary)]">
      <li>Keep a consent record for every lead. The FCC one-to-one consent rule was vacated by the 11th Circuit before taking effect; prior-express-written-consent requirements still apply where required.</li>
      <li>AI-generated voice is an artificial/prerecorded voice under FCC guidance. Covered calls require applicable prior consent, caller identification and a working opt-out.</li>
      <li>Honor revocations within 10 business days. A marketing STOP must suppress further marketing from that caller across channels.</li>
      <li>Use a National Do Not Call Registry version no older than 31 days, maintain your own DNC list, and observe applicable 18-month transaction / 3-month inquiry relationship windows.</li>
      <li>State law can be stricter. Florida example: 8 a.m.–8 p.m. customer local time, max 3 calls per 24 hours on the same subject, consent rules for automated calls/texts/prerecorded voicemail, and no caller-ID blocking.</li>
      <li>Insurance ads must not mislead or imply government/Medicare sponsorship. Carriers and IMOs may require pre-approval of ads, landing pages and seminar materials.</li>
      <li>Meta insurance ads use the applicable Special Ad Category. Age/gender/ZIP/lookalike options and exclusions are restricted; audience settings and minimum radius must be verified in current Ads Manager. Let the creative self-select; do not imply personal attributes.</li>
      <li>CRM texting requires the applicable A2P 10DLC registration. Do not text shared or third-party-consent lists without valid, applicable consent.</li>
    </ul>
    <div className="space-y-2"><h3 className="font-semibold">State-by-state reminders</h3><p className="text-xs text-[var(--text-muted)]">This is a source-linked checklist, not a complete fifty-state survey. “Unverified” means do not rely on an unstated rule; confirm the current law and campaign facts before use.</p>
      {states.map((s) => <details key={s.name} className="rounded-xl border border-[var(--divider)] p-3">
        <summary className="cursor-pointer text-sm font-semibold">{s.name} · {s.status}</summary>
        <dl className="mt-2 space-y-2 text-sm text-[var(--text-secondary)]">
          <div><dt className="font-semibold">Calling hours</dt><dd>{s.hours}</dd></div>
          <div><dt className="font-semibold">Consent</dt><dd>{s.consent}</dd></div>
          <div><dt className="font-semibold">Frequency</dt><dd>{s.frequency}</dd></div>
          <div><dt className="font-semibold">Texts</dt><dd>{s.texts}</dd></div>
          <div><dt className="font-semibold">Practical takeaway</dt><dd>{s.takeaway}</dd></div>
        </dl>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">{s.sources.map((source) => <a key={source.href} className="inline-block text-xs text-[var(--accent)]" href={source.href} target="_blank" rel="noreferrer">{source.label} ↗</a>)}</div>
      </details>)}
    </div>
  </GlassCard>;
}
