export interface SamplePreset {
  id: string;
  label: string;
  badge: string;
  source: "email" | "form" | "dm" | "transcript";
  raw_text: string;
}

export const SAMPLE_PRESETS: SamplePreset[] = [
  {
    id: "qualified",
    label: "High-Intent B2B Lead",
    badge: "Likely Auto-Qualified",
    source: "email",
    raw_text:
      "Hey team, I'm Rohan from Linear (rohan@linear.app). Looking to automate our inbound invoice triage workflow ASAP. Budget around $12k, need something live next month.",
  },
  {
    id: "review",
    label: "Incomplete / Free Email",
    badge: "Needs Review",
    source: "form",
    raw_text:
      "hey do u guys build custom ai agents? we might need one for our clinic soon, let me know pricing. reach me at doc.rahul99@gmail.com",
  },
  {
    id: "spam",
    label: "Spam / Junk Blast",
    badge: "Rejected",
    source: "dm",
    raw_text:
      "BUY CHEAP FOLLOWERS NOW!!! 10,000 REAL INSTAGRAM FOLLOWERS FOR $5 CLICK HERE NOW!!!",
  },
];

export const SAMPLE_CSV_CONTENT = `source,raw_text,external_id
email,"Hi, I'm Aarav from Stripe (aarav@stripe.com). Need a custom workflow integration by next month, budget $15k. Reach me at aarav@stripe.com",csv-001
form,"BUY CHEAP FOLLOWERS NOW CLICK HERE!!!",csv-002
dm,"looking for help with a billing bug on our account, no email attached",csv-003
email,"hey do u guys build custom ai agents? we might need one for our clinic soon, reach me at doc.rahul99@gmail.com",csv-004
form,"",csv-005
email,"fwd: hi!! we run a 40-person logistics startup called FreightPulse (freightpulse.invalid-tld) and want a demo this week. - Neha, neha@freightpulse.invalid-tld",csv-006
`;
