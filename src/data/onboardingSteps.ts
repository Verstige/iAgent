export interface OnboardingStepItem {
  id: string;
  phase: 1 | 2 | 3 | 4 | 5 | 6;
  title: string;
  summary: string;
  details: string[];
  required: boolean;
  importantNote?: string;
  links?: Array<{ label: string; url: string }>;
}

export interface OnboardingPhase {
  phase: 1 | 2 | 3 | 4 | 5 | 6;
  title: string;
  shortTitle: string;
  subtitle: string;
  badge: string;
}

export const ONBOARDING_PHASES: OnboardingPhase[] = [
  {
    phase: 1,
    title: 'Pre-Licensing & Exam Scheduling',
    shortTitle: 'License',
    subtitle: 'Schedule & pass your state Life Producer exam (skip if already licensed).',
    badge: 'Pre-Req',
  },
  {
    phase: 2,
    title: 'HCMS Onboarding',
    shortTitle: 'HCMS',
    subtitle: 'Complete your initial Family First Life profile & verify NIPR details.',
    badge: 'Start Here',
  },
  {
    phase: 3,
    title: 'SuranceBay / SureLC Setup',
    shortTitle: 'SureLC',
    subtitle: 'Clear ALL red and yellow dots BEFORE starting NLC contracting.',
    badge: 'Required First',
  },
  {
    phase: 4,
    title: 'NLC, Chubb & InstaBrain Contracting',
    shortTitle: 'NLC & Carriers',
    subtitle: 'Submit carrier contracts only after SureLC is 100% complete.',
    badge: 'Contracting',
  },
  {
    phase: 5,
    title: 'Carrier Approvals & Writing Numbers',
    shortTitle: 'Writing #s',
    subtitle: 'Track timelines, open carrier portals, and enter writing #s in HCMS.',
    badge: 'Critical',
  },
  {
    phase: 6,
    title: 'Blueprint, Training & Launch',
    shortTitle: 'Launch',
    subtitle: 'Review training folders, practice e-apps, and confirm weekly call schedule.',
    badge: 'Final Step',
  },
];

export const ONBOARDING_STEPS: OnboardingStepItem[] = [
  // === PHASE 1: PRE-LICENSING (IMG_1216.jpeg) ===
  {
    id: 'lic_practice_exam',
    phase: 1,
    title: 'Practice State Life Producer Exam (90 Questions)',
    summary: 'Use the built-in practice tests, timed 105-min simulator, flashcards & analytics.',
    details: [
      'Click "Open Practice Exam" below to launch the full 90-question Maryland Life Producer simulator.',
      'All quiz attempts, weak-spot analytics, and flashcard mastery automatically save to your account—even after logging out.',
      'Aim for 70%+ consistently across all 6 categories before exam day.',
    ],
    required: true,
  },
  {
    id: 'lic_compat',
    phase: 1,
    title: 'Check Computer Compatibility (Remote Exam)',
    summary: 'If taking the exam online/remotely, verify your computer first before registering.',
    details: [
      'Open the Prometric remote-proctoring compatibility checker.',
      'If your device is not compatible, plan to schedule at an in-person Prometric testing center.',
    ],
    required: true,
    links: [{ label: 'Prometric System Check', url: 'https://rpcandidate.prometric.com/' }],
  },
  {
    id: 'lic_schedule',
    phase: 1,
    title: 'Schedule Your Life Producer Exam',
    summary: 'Register on Prometric (Maryland example: "2027: Life Producer", $62 single-line fee).',
    details: [
      'For first-time users: click "Create Account", fill in your information, then log in.',
      'Choose remote proctoring or testing center → "Schedule your exam".',
      'Select the Life Producer single-line exam ($62 fee in Maryland; confirm fee for your resident state).',
    ],
    required: true,
    links: [{ label: 'MD Prometric Portal', url: 'https://www.prometric.com/maryland/insurance' }],
  },
  {
    id: 'lic_npn',
    phase: 1,
    title: 'Pass Exam & Confirm Resident License / NPN',
    summary: 'Verify your state license is active in NIPR and record your NPN below.',
    details: [
      'Once your license issues, confirm your name, phone, email, and address match in NIPR.',
      'Save your NPN (National Producer Number) inside this portal so you have it ready for HCMS, SureLC, and NLC.',
    ],
    required: true,
    links: [{ label: 'NIPR Portal', url: 'https://nipr.com/' }],
  },

  // === PHASE 2: HCMS (Onboarding Guide p10-18) ===
  {
    id: 'hcms_email',
    phase: 2,
    title: 'Open HCMS Onboarding Invitation Email',
    summary: 'Subject: "Family First Life (FFL) – Onboarding for New Agent".',
    details: [
      'Check your spam/junk folder if you do not see it right away.',
      'Use a laptop or tablet for onboarding so every form renders properly.',
      'If not received within 24 hours, notify Bailey Berentsen (Operations).',
    ],
    required: true,
  },
  {
    id: 'hcms_verify',
    phase: 2,
    title: 'Verify NPN, DOB, OTP & Enter TIN in HCMS',
    summary: 'Complete disclaimer → NPN → DOB → 6-digit OTP → SSN/ITIN directly inside HCMS.',
    details: [
      'Confirm your basic details pulled from NIPR (restart with correct NPN if mismatched).',
      'Enter the 6-digit OTP sent to your NIPR phone/email.',
      'Select SSN or ITIN and enter it ONLY inside HCMS (never type SSNs into iAgent).',
    ],
    required: true,
    importantNote: 'Security: Never store SSN/ITIN or bank numbers inside iAgent — enter them only in official HCMS/SureLC/NLC portals.',
  },
  {
    id: 'hcms_password',
    phase: 2,
    title: 'Set HCMS Password & Confirm Completion Email',
    summary: 'Watch for "FFL – Onboarding Completed" and double-check all personal data.',
    details: [
      'Save your email + password securely (you will reuse this login across FFL tools).',
      'The original invite link stops working after completion.',
      'Review the confirmation email and alert Bailey immediately if any info is wrong.',
    ],
    required: true,
  },

  // === PHASE 3: SURANCEBAY / SURELC (Onboarding Guide p19-27) ===
  {
    id: 'surelc_register',
    phase: 3,
    title: 'Register New SuranceBay / SureLC Account',
    summary: 'Skip NLC for now! Open "FFL – Contracting Process" email and register a NEW account.',
    details: [
      'Check your welcome email from Bailey if you need the direct SureLC link.',
      'Click "Register New Account" and save your credentials safely.',
      'Work on a laptop/tablet and complete the Contact Info tab (legal name, DL#, addresses, phone, email).',
    ],
    required: true,
  },
  {
    id: 'surelc_dba_bank',
    phase: 3,
    title: 'Complete DBA & Bank Info Tabs',
    summary: 'Select Individual DBA + upload voided check or qualifying bank statement.',
    details: [
      'Doing Business As: choose "Individual" — leave "has solicitors" and "assigning commissions" blank.',
      'Residential/business address must be in the same state as your resident license.',
      'Bank Info: voided check OR front page of bank statement MUST show (1) full legal name, (2) routing #, and (3) account # — otherwise carriers decline it.',
    ],
    required: true,
  },
  {
    id: 'surelc_bg_aml',
    phase: 3,
    title: 'FINRA, Background Questions & FREE AML Training',
    summary: 'Set FINRA = No, disclose honestly, and finish SuranceBay AML (10 Qs, valid 2 yrs).',
    details: [
      'Licenses tab auto-syncs. FINRA = No.',
      'Questions tab: answer every criminal/financial question honestly; upload supporting docs for any "Yes".',
      'CE & Training tab → "Start Training" → select SuranceBay (TOP FREE option, 10 questions). Use your NPN as Enrollment ID. Disregard all other trainings.',
    ],
    required: true,
  },
  {
    id: 'surelc_eo_sign',
    phase: 3,
    title: 'Purchase $1M E&O Insurance & Authorize Signature',
    summary: 'Buy CalSurance Option B ($1M, <$100k revenue) and clear ALL red/yellow dots.',
    details: [
      'Required by carriers to protect you against underwriting/professional errors.',
      'Use CalSurance → choose Option B (recommended middle tier to cover IULs/annuities) → "Less than $100,000" annual revenue.',
      'If E&O doesn’t auto-sync, drag-and-drop the PDF certificate from your email.',
      'Authorize your electronic signature and confirm ZERO red or yellow dots remain in SureLC.',
    ],
    required: true,
  },

  // === PHASE 4: NLC + CHUBB + INSTABRAIN (Onboarding Guide p28-30) ===
  {
    id: 'nlc_profile',
    phase: 4,
    title: 'Complete NLC Profile Steps 1–9',
    summary: 'Open "User Creation" email → click "Start" → complete Steps 1–9 left to right.',
    details: [
      'ONLY begin NLC after SureLC is 100% cleared.',
      'Enter your CalSurance E&O details and upload your AML certificate under "Training" (NPN = enrollment ID).',
      'Answer background questions accurately and attach docs for any "Yes".',
    ],
    required: true,
  },
  {
    id: 'nlc_carriers',
    phase: 4,
    title: 'Submit New Contracting Requests (5 Core Carriers)',
    summary: 'Add Americo, American Amicable, Mutual of Omaha, Transamerica, and Corebridge.',
    details: [
      'Click "+" or "Add Requests" → Request Sub-Type: "New Contracting".',
      'Select all 5: Americo, American Amicable, Mutual of Omaha, Transamerica, Corebridge.',
      'Under Training tab: check the box → "Add Training to Request" (you can skip Documents tab).',
      'Complete questions → Read & Review → enter phone OTP + NLC password to submit.',
    ],
    required: true,
  },
  {
    id: 'nlc_chubb_insta',
    phase: 4,
    title: 'Confirm Submission & Request Chubb + InstaBrain',
    summary: 'Contact Bailey Berentsen to verify NLC and request Chubb & InstaBrain contracts.',
    details: [
      'Confirm everything submitted cleanly inside NLC.',
      'Ask Bailey specifically to initiate Chubb and InstaBrain contracting.',
    ],
    required: true,
  },

  // === PHASE 5: APPROVALS & WRITING NUMBERS (Onboarding Guide p31-32) ===
  {
    id: 'car_portals',
    phase: 5,
    title: 'Monitor Approvals & Set Up Carrier Agent Portals',
    summary: 'Check welcome emails for writing #s (Agent IDs) and activate each carrier portal.',
    details: [
      'Timelines: Chubb (0–2d) · InstaBrain (2–5d) · Mutual of Omaha (1–5d) · Americo (1–7d) · American Amicable (7d) · Corebridge (1–2 wks) · Transamerica (1–2 wks).',
      'Enter your writing numbers in the tracker below as each email arrives.',
    ],
    required: true,
  },
  {
    id: 'car_hcms_nums',
    phase: 5,
    title: 'Add ALL Writing Numbers into HCMS',
    summary: 'CRITICAL: Required for compensation raises, IP reporting, bonuses, and incentives.',
    details: [
      'Log into HCMS and add every carrier writing number immediately upon receipt.',
      'Double-check spelling/digits or ask Bailey if a number needs updating.',
    ],
    required: true,
    importantNote: 'Missing writing numbers in HCMS will delay compensation raises, IP reporting, bonuses, and incentives.',
  },

  // === PHASE 6: BLUEPRINT, TRAINING & LAUNCH (IMG_1217.jpeg + Blueprint PDF) ===
  {
    id: 'launch_blueprint',
    phase: 6,
    title: 'Review New Broker Blueprint & 5 Pillars of Income',
    summary: 'Study advances (75%/9-mo), backends (mos 10–12), residuals (mo 13+), and overrides.',
    details: [
      'Open the New Broker Blueprint PDF linked below.',
      'Understand the 5 Pillars of Income, product guides (WL / Term / IUL), scripts, rebuttals, and NSF/NTO/ACL/AFZ retention codes.',
    ],
    required: true,
    links: [
      {
        label: 'New Broker Blueprint (Drive)',
        url: 'https://drive.google.com/file/d/1Egy7dkU-XwLqZOMNIIX9rtKHX4C7-JUA/view?usp=drive_link',
      },
    ],
  },
  {
    id: 'launch_folders',
    phase: 6,
    title: 'Review ONBOARDING Folder & Sales Recordings',
    summary: 'Study demo app walkthroughs, scripts, and listen to top-agent presentations.',
    details: [
      'Priority #1: get comfortable with the presentation start-to-finish (objections come with reps).',
      'Bookmark both Google Drive folders so you can review scripts and tonality before dial sessions.',
    ],
    required: true,
    links: [
      {
        label: 'ONBOARDING Folder',
        url: 'https://drive.google.com/drive/folders/1zcMW_L8BcLjNZzJKP7Z6nW9MVoJkfPb-?usp=drive_link',
      },
      {
        label: 'Sales Recordings',
        url: 'https://drive.google.com/drive/folders/1pXbND8WovYhWVqsPA6amYBIkA5avtn3y?usp=drive_link',
      },
    ],
  },
  {
    id: 'launch_resources',
    phase: 6,
    title: 'Join Agency Hub, Bootcamp, GroupMe, Gateway & Discord',
    summary: 'Connect to every training & lead system (website password: "wintheday").',
    details: [
      'Bookmark ffldiligence.com (password: wintheday).',
      'Request Bootcamp access (include a short message), join F90 GroupMe, and ask your upline for the Discord invite.',
      'Verify Gateway login (CRM, Leads, IP reports).',
    ],
    required: true,
    links: [
      { label: 'Diligence Website', url: 'https://ffldiligence.com/' },
      { label: 'Bootcamp Drive', url: 'https://drive.google.com/drive/folders/1TtEIvTbGTehG3Drai-4zqfoU-yYOGuIa?usp=sharing' },
      { label: 'F90 Google Drive', url: 'https://drive.google.com/drive/folders/1oGWN-51zoBPD_x8E91bo9vZzco7Pxrml' },
      { label: 'F90 GroupMe', url: 'https://groupme.com/join_group/110525616/fqcTNOLl' },
      { label: 'Gateway Portal', url: 'https://ww3.familyfirstlife.com/' },
    ],
  },
  {
    id: 'launch_demo_apps',
    phase: 6,
    title: 'Practice 10 Americo Demo e-Apps & Commit to Call Schedule',
    summary: 'Run 10 mock apps (WL, IUL, Term, AD&D) & review F90 rules before buying leads.',
    details: [
      'Complete 10 practice e-Apps using the Americo demo tool so every carrier flow feels natural.',
      'F90 Zoom rules: on time, on camera, dialing or training. Give upline a heads-up if late/absent.',
      'IMPORTANT: Do NOT buy leads until you consult your upline! (Integrity Lead Center code EIQXYDES saves $50.)',
    ],
    required: true,
    links: [
      { label: 'Americo Demo e-App Tool', url: 'https://tools-demo.americoagent.com/' },
      { label: 'Demo e-App Video', url: 'https://ffl-limitless-bootcamp.teachable.com/courses/1792917/lectures/62699342' },
      { label: 'Integrity Lead Center', url: 'https://integrity.com/lifecenter/' },
    ],
  },
];

export const CARRIER_APPROVAL_TIMELINES = [
  { key: 'chubb', name: 'Chubb', timeline: '0–2 days' },
  { key: 'instabrain', name: 'InstaBrain', timeline: '2–5 days' },
  { key: 'mutual_of_omaha', name: 'Mutual of Omaha', timeline: '1–5 days' },
  { key: 'americo', name: 'Americo', timeline: '1–7 days' },
  { key: 'american_amicable', name: 'American Amicable', timeline: '7 days' },
  { key: 'corebridge', name: 'Corebridge', timeline: '1–2 weeks' },
  { key: 'transamerica', name: 'Transamerica', timeline: '1–2 weeks' },
];

export const CARRIER_QUICKLINKS = [
  { name: 'Americo', phone: '(800) 231-0801', url: 'https://account.americoagent.com/Identity/Account/Login/?returnUrl=https%3a%2f%2ftools.americoagent.com%2f' },
  { name: 'Mutual of Omaha', phone: '(800) 775-7896', url: 'https://www3.mutualofomaha.com/mobile-quotes/#/home' },
  { name: 'American Amicable', phone: '(800) 736-7311', url: 'https://www.insuranceapplication.com/cgi/webapp/mlogin.aspx' },
  { name: 'Corebridge', phone: '(877) 399-7747', url: 'https://www.connext.corebridgefinancial.com/life/connext-portal/public/login' },
  { name: 'National Life Group', phone: '(866) 272-6630', url: 'https://nationallife.com/agent' },
  { name: 'Aetna', phone: '(877) 913-8467', url: 'https://www.aetnaseniorproducts.com/' },
  { name: 'Fidelity & Guaranty (F&G)', phone: '(877) 234-4848', url: 'https://saleslink.fglife.com/' },
  { name: 'Ethos', phone: '(800) 906-3310', url: 'https://agents.ethoslife.com/login' },
  { name: 'Ladder Life', phone: '(800) 445-6758', url: 'https://www.ladderlife.com/login' },
  { name: 'Transamerica', phone: '(844) 533-7206', url: 'https://igoforms2.ipipeline.com/CossEnterpriseSuite/(S(db402artgcybfkal1mb1chwe))/webforms/newcaseresp.aspx' },
  { name: 'Athene', phone: '(888) 266-8489', url: 'https://www.athene.com/producer/login' },
];

export const WEEKLY_CALL_SCHEDULE = [
  { day: 'Monday', items: ['9:00 AM PST — FFL Builders Call', '10:30 AM PST — F90 Sales Psychology Training'] },
  { day: 'Tuesday', items: ['10:30 AM PST — F90 Call Center Review'] },
  { day: 'Wednesday', items: ['10:30 AM PST — F90 Leadership / Mindset Training'] },
  { day: 'Thursday', items: ['8:00 AM PST — F90 Referrals Training', '9:00 AM PST — SRS Lift Off Call', '4:00 PM PST — Diligence Agencies Team Call'] },
  { day: 'Friday', items: ['9:00 AM PST — Shawn Meaike (FFL CEO) Call', '10:30 AM PST — F90 Product Knowledge Training'] },
];

export const RETENTION_CODES = [
  { code: 'NSF', meaning: 'Insufficient Funds — check client payday & schedule redraft.' },
  { code: 'NTO', meaning: 'Not Taken Out — happens if a modified policy wasn’t accepted.' },
  { code: 'ACL', meaning: 'Account Closed — contact client for updated ACH details.' },
  { code: 'AFZ', meaning: 'Account Frozen — call the carrier immediately to resolve.' },
];

export const CLOSED_SALE_TEXT = `Hey [client name], I wanted to send over your policy information:
Company:
Policy Number:
Coverage:
Monthly Payment:
Draft Date:

Like I mentioned on our call, nobody else but me should be reaching out to you. If you DO receive a phone call, just let them know you only work with one person – which is me :) If they mention something that interests you, call me first. I'll verify if it's legitimate and handle everything for you.
-[Your name]`;

export const TOTAL_REQUIRED_ONBOARDING_STEPS = ONBOARDING_STEPS.filter((s) => s.required).length;
