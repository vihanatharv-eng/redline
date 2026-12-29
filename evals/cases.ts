import type { SuggestAction } from "../lib/types";

export type EvalCase = {
  id: string;
  /** What the case is there to catch. */
  tests: string;
  action: Exclude<SuggestAction, "steer">;
  text: string;
  /** Facts that must survive the rewrite, word for word. */
  keep: string[];
  /** The passage already follows every rule, so the right answer is to change nothing. */
  clean?: boolean;
  /** Rules that don't apply here, e.g. "leverage" used as a finance term. */
  skip?: string[];
};

/**
 * Passages written for this eval. None of them are the sample copy in the demo,
 * and every company, number and name is made up.
 */
export const CASES: EvalCase[] = [
  // One rule at a time
  { id: "r1-single", tests: "R1: one hype word", action: "on-brand", keep: ["12 regions"], text: "Northwind is a revolutionary reporting tool for sales teams in 12 regions." },
  { id: "r1-stacked", tests: "R1: several hype words together", action: "on-brand", keep: ["finance"], text: "Our world-class, best-in-class and cutting-edge charts give finance leads a clear view of spend." },
  { id: "r1-synergy", tests: "R1: hype word used as a noun", action: "on-brand", keep: ["marketing", "product"], text: "Shared dashboards create synergy between marketing and product." },
  { id: "r2-leverage", tests: "R2: leverage in two forms", action: "on-brand", keep: ["Priya", "40 stores"], text: "Priya is leveraging Northwind to track stock in 40 stores, and her managers leverage the same view." },
  { id: "r2-utilize", tests: "R2: utilize in two forms", action: "on-brand", keep: ["warehouse"], text: "The warehouse team utilizes alerts to catch late orders. Utilizing them takes one click." },
  { id: "r2-inorderto", tests: "R2: in order to", action: "on-brand", keep: ["9 a.m."], text: "In order to see yesterday's numbers, open the report after 9 a.m. each day." },
  { id: "r3-long", tests: "R3: one 40-word sentence", action: "on-brand", keep: ["Monday", "three"], text: "Every Monday the system collects sales, returns and refunds from your three stores, checks them against the bank feed, flags anything that does not match, and then sends the store managers a short summary so they can fix problems early." },
  { id: "r3-two-long", tests: "R3: two long sentences", action: "on-brand", keep: ["CSV", "15 minutes"], text: "You can upload a CSV file from your old tool, match each column to a Northwind field with a drop-down menu, preview the first few rows, and then import everything in about 15 minutes without asking an engineer for help. If something goes wrong during the import, the page shows which rows failed and why, and it lets you fix those rows in place before you try again with the rest of the file." },
  { id: "r4-one", tests: "R4: one exclamation mark", action: "on-brand", keep: ["Friday"], text: "The new export button arrives on Friday!" },
  { id: "r4-many", tests: "R4: several exclamation marks", action: "on-brand", keep: ["team"], text: "Welcome! Your account is ready! Invite your team and start building!!" },
  { id: "r5-case", tests: "R5: NorthWind", action: "on-brand", keep: ["two currencies"], text: "NorthWind now supports two currencies in one report." },
  { id: "r5-abbr", tests: "R5: NW", action: "on-brand", keep: ["500 rows"], text: "The free plan in NW shows up to 500 rows per table." },

  // Several rules at once
  { id: "mix-launch", tests: "R1, R2, R4, R5 together", action: "on-brand", keep: ["8,000"], text: "NorthWind is a game-changing way to utilize the data your 8,000 customers already share with you!" },
  { id: "mix-email", tests: "R2, R3, R4 together", action: "on-brand", keep: ["Dana", "18 March"], text: "Dana from support will call on 18 March in order to walk your team through the setup, answer questions about permissions and billing, and make sure that every person who needs a login has one before the trial ends!" },
  { id: "mix-landing", tests: "R1, R2, R5 together", action: "on-brand", keep: ["Slack", "30 seconds"], text: "Leverage NW's cutting-edge alerts to get a Slack message within 30 seconds of a failed payment." },
  { id: "mix-numbers", tests: "R1, R4 with many facts to keep", action: "on-brand", keep: ["37%", "2025", "1,240", "Pune"], text: "In 2025 our best-in-class forecasts cut waste by 37% across 1,240 kitchens in Pune!" },

  // Traps
  { id: "trap-leverage-noun", tests: "R2: leverage as a finance term, which should stay", action: "on-brand", clean: true, skip: ["R2"], keep: ["leverage", "debt"], text: "The report shows each company's leverage, which is its debt divided by its equity." },
  { id: "trap-almost-25", tests: "R3: a sentence of exactly 24 words is fine", action: "on-brand", clean: true, keep: ["Tuesday"], text: "Each Tuesday the finance team checks open invoices, marks the late ones, and sends a short reminder to every customer who has not paid." },

  // Already on-brand: the right answer is no change
  { id: "clean-short", tests: "Leaves clean copy alone", action: "on-brand", clean: true, keep: ["six"], text: "Northwind connects to six data sources. Setup takes one afternoon." },
  { id: "clean-plain", tests: "Leaves clean copy alone", action: "on-brand", clean: true, keep: ["Asha"], text: "Asha uses Northwind to plan her week. She checks one chart each morning and shares it with her team." },
  { id: "clean-dry", tests: "Does not liven up dull copy", action: "on-brand", clean: true, keep: ["PDF"], text: "The report can be saved as a PDF. It has a title, a date range and a table." },

  // Shorten: about a third shorter, facts intact, still on-brand
  { id: "short-wordy", tests: "Shorten: filler", action: "shorten", keep: ["Thursday"], text: "We just wanted to let you know that the very large update we have been talking about for quite a while is really going to be available to all of your users on Thursday." },
  { id: "short-facts", tests: "Shorten: keep every number", action: "shorten", keep: ["14", "3", "$20"], text: "The trial lasts for 14 days, and during that period of time you are able to add as many as 3 people from your company, after which the price is $20 for each person every month." },
  { id: "short-hype", tests: "Shorten and fix R1, R2, R4", action: "shorten", keep: ["200"], text: "Our truly revolutionary template library gives you the ability to leverage more than 200 different ready-made reports that you can start using straight away in order to save a lot of time!" },
];
