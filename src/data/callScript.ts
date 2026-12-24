export interface CallScriptStage {
  id: string;
  step: number;
  title: string;
  shortTitle: string;
  mindset?: string;
  actions?: string[];
  lines: {
    label?: string;
    text: string;
    cue?: boolean;
  }[];
  checklist?: string[];
}

export const EZ_FEX_SCRIPT: CallScriptStage[] = [
  {
    id: 'opener',
    step: 1,
    title: 'Opener & Credentials',
    shortTitle: 'Opener',
    mindset: "I'm required to get this information out to you.",
    actions: [
      'Confirm client name, DOB, state, and address from the lead file',
      'Have them grab a pen & paper for your state license number',
    ],
    lines: [
      {
        text: "Hey {{clientName}}? It's {{agentName}} — I just got a minute to reach out to you right now because I have your file on my desk here, and it looks like you had requested a little bit of information on those new {{state}} life insurance programs, where you listed your date of birth as ________ — is that correct?",
      },
      {
        text: "And you're still over at {{address}} — correct?",
      },
      {
        text: "Okay, perfect — and I'm assuming you haven't received anything in the mail about this yet, is that right?",
      },
      {
        text: "Perfect, that's exactly why I'm calling. The state does require me to get that information out to you, I'll be very quick. Now, the state does require that I give you my credentials. Do you have a pen and paper to write it down?",
      },
      {
        label: 'Give Credentials',
        text: "Okay, write this down for me: My name is {{agentName}}. My state license number is {{license}} — now that's kind of like my business social security, so don't go giving that around please, I just want to make sure you have all my information okay.",
      },
    ],
  },
  {
    id: 'why',
    step: 2,
    title: 'Broker Positioning & The Why',
    shortTitle: 'The Why',
    actions: [
      'If they have existing coverage, capture: Carrier, Coverage Amount, Monthly Price, and How Long they had it',
    ],
    lines: [
      {
        text: "So what I do, {{clientName}}, is I'm actually a broker through the state. I just go over your situation with you, and we can look across the board to see what the best rates are. If we find something that works for you, my job is more to help you get approved for things — does that make sense?",
      },
      {
        text: 'Now, was your biggest thing just covering those final expenses, or were you also looking to leave some money behind for your family?',
      },
      {
        text: 'Who would be taking care of everything for you?',
      },
      {
        text: 'And do you have any current life insurance? (Get carrier, coverage amount, monthly payment, and how long they have had it.)',
      },
      {
        label: 'Optional Follow-Up',
        text: "Now {{clientName}}, if you didn't come home tomorrow, is there anything else you currently have that will help out with final expenses? Like any savings, or any income that gets passed on to your family?",
      },
    ],
  },
  {
    id: 'health',
    step: 3,
    title: 'Health & Medications',
    shortTitle: 'Health',
    actions: [
      'Check conditions directly in the contract Health & Rx tabs while reading this list',
    ],
    lines: [
      { text: 'How are you doing health-wise? Do you have any major health conditions? (If so, any medications?)' },
      { text: 'Okay, and any other medications you are taking for anything?' },
      { text: 'Do you smoke tobacco?' },
      {
        text: "Okay, let me go over the rest of this list — just let me know if you've had any of these before, okay:",
      },
    ],
    checklist: [
      'Heart Attack',
      'Stroke / TIA',
      'Cancer',
      'Stents',
      'Diabetes (Pills vs Insulin)',
      'Neuropathy',
      'High Blood Pressure (HBP)',
      'Lupus / RA',
      'Asthma & COPD (Albuterol vs Corticosteroid)',
      'Thyroid',
      'Anxiety / Depression',
      'Kidney or Liver Disease',
    ],
  },
  {
    id: 'financial',
    step: 4,
    title: 'Financial Inventory',
    shortTitle: 'Financial',
    lines: [
      { text: "Are you working, retired, on disability — what's that look like for you?" },
      { label: 'If working', text: 'Awesome, what do you do for a living?' },
      { text: 'Okay, and what would you say your monthly income is roughly? (after taxes)' },
      { text: 'And for big expenses, do you have a rent or mortgage you are paying?' },
      { text: 'Any other big expenses you want me to take into account?' },
    ],
  },
  {
    id: 'product',
    step: 5,
    title: 'Present Product & Benefits',
    shortTitle: 'Benefits',
    actions: [
      'Pick a product & run quotes (put them on a brief hold if needed)',
      'Write down your 3 options: Lowest, Middle, Highest',
    ],
    lines: [
      {
        text: "Okay, so {{clientName}}, just give me a minute or two here — I'm going to pull up my system and see what your options are.",
      },
      {
        label: 'Whole Life Explanation',
        text: "For your age and what you have going on, we're going to look at a Whole Life policy. Do you know how whole life works at all? It's completely permanent — it doesn't expire — and it builds a bit of cash value over time that you can pull from on a rainy day.",
      },
      {
        label: '5 Key Pillars',
        text: "1) Permanent: NEVER expires, guaranteed to go back to your family.\n2) Immediate: Day-one coverage, no waiting period if approved.\n3) Level: Coverage and premium stay FIXED — never changes on you.\n4) Cash Value: Grows over time.\n5) Living Benefits: If you become terminally, chronically, or critically ill, you get early access to your death benefit while alive for hospital care, income, or final expenses.",
      },
    ],
  },
  {
    id: 'options',
    step: 6,
    title: 'Three Options & Soft Close',
    shortTitle: 'Options',
    actions: [
      'Let them pick an option — do not rush',
      'MAKE SURE they have a copy of your license before starting the app!',
    ],
    lines: [
      {
        text: 'Now let me run a couple options for you, and you can go ahead and write these down:\n• Option 1 (Lowest): $________\n• Option 2 (Middle): $________\n• Option 3 (Highest): $________',
      },
      {
        label: 'Close Question',
        text: 'All right, {{clientName}}, looking at these three options, does one of these make good sense to see if we can get you approved with? Or did you need me to look any higher, lower, or in between?',
      },
      {
        text: "Okay, and I want to make sure as well — do you think that would be doable for you every month? It's not taking any food off the table?",
      },
      {
        text: "We might not get a final decision today, but what we'll do is run you through a quick application and see if we can get you approved. If they approve you, we can always make changes after. If this carrier doesn't accept you, we can try the next best carrier and it shouldn't be far off.",
      },
    ],
  },
  {
    id: 'app_start',
    step: 7,
    title: 'Start Application (Skip SSN First)',
    shortTitle: 'App Info',
    actions: ['Skip Social Security on purpose — come back to it after contact info', 'Select Yes to Insured = Policyowner'],
    lines: [
      { text: 'To double check, your DOB is ________ correct? Perfect.' },
      { text: 'Is that the full legal name? Any middle names? (Check spelling)' },
      { text: 'How tall are you?' },
      { label: 'Weight (light icebreaker)', text: "Women: My mom would smack me for asking, but how much do you weigh?\nMen: Perfect, and then how much do you weigh?" },
      { text: 'Were you born in {{state}}?' },
      { text: 'And {{address}} is still the best one? Good mailing address as well?' },
      { text: 'I have a good email as {{email}} — and is this the best phone number to reach you at?' },
      { text: 'They will send you a text code here in a minute or two to make sure we are on the phone together, okay.' },
    ],
  },
  {
    id: 'ssn_code',
    step: 8,
    title: 'SSN, Medical Qs & Text Code',
    shortTitle: 'SSN & Code',
    actions: ['Scroll back up to SSN', 'Send 6-digit text code from the 877 number', 'Hit No to existing insurance (if replacing/none)'],
    lines: [
      {
        text: "Okay, and to identify you they will take your social, so let me get the box open... I'm ready when you are.",
      },
      {
        label: 'If Needed',
        text: "This is just to identify you and run the medical background check to see if they will approve you or not. Whenever you're ready with that.",
      },
      {
        label: 'Text Code',
        text: "You'll get a text code from an 877 number here in a minute — it will give you a 6-digit code to read back to me, okay.",
      },
      {
        label: 'Icebreaker',
        text: "Now, you don't plan on going skydiving, bungee jumping, or anything crazy soon, do you?",
      },
    ],
  },
  {
    id: 'banking',
    step: 9,
    title: 'Beneficiary, Draft Date & Banking',
    shortTitle: 'Banking',
    actions: [
      'Collect Beneficiary: First/Last Name, DOB, Relationship',
      'Look up bank routing number (state + bank name) and verify with client',
      'Never store SSN or bank numbers in browser notes',
    ],
    lines: [
      { text: 'Alright, and who do you want to be your beneficiary? (First/last name, date of birth, relationship)' },
      {
        label: 'Draft Date Option',
        text: "The state of {{state}} allows these benefits to go into place upon approval. If you are approved, is there any reason you wouldn't want this coverage to begin upon approval? That takes about 1–2 business days.",
      },
      { text: 'For the proof of banking, what account would you want to use for your premiums? Was that opened in {{state}}?' },
      {
        text: 'Let me double check the routing number with you — do you have your banking app, a voided check, or bank statement handy? Perfect, and the account number?',
      },
      { text: 'Perfect, let me go ahead and finish this up and get it submitted — just another minute or two here.' },
    ],
  },
  {
    id: 'close',
    step: 10,
    title: 'Solidify the Sale (Approved / Denied)',
    shortTitle: 'Close',
    actions: ['Remind them of coverage amount, monthly premium, and effective date', 'Have them save your personal phone number'],
    lines: [
      {
        label: 'IF APPROVED',
        text: "Good news {{clientName}}, they approved you right on the spot! You'll get your policy packet in the mail in the next 1–2 weeks. Put it in a safe place and let your beneficiary know you got the coverage.",
      },
      {
        label: 'Anti-Replacement Protection',
        text: "Go ahead and save my personal number — anything you need moving forward, just call or text me. If anyone else calls saying they're the manager or policy director, they're not. Just give them my number and they can talk to me.",
      },
      {
        label: 'IF DENIED / PENDING',
        text: "I've got this all submitted for you. They should get back to me in 1–2 business days, and as soon as I hear back I'll let you know. If they don't approve you for any reason, I'll try the next best carrier and it won't be far off.",
      },
    ],
  },
];
