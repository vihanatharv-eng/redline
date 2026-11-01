import type { BrandRule } from "./types";

/** A made-up company, so the demo never borrows a real brand. */
export const BRAND = {
  name: "Northwind Analytics",
  product: "Northwind",
};

export const BRAND_RULES: BrandRule[] = [
  {
    id: "R1",
    title: "No hype words",
    detail:
      "Avoid revolutionary, game-changing, cutting-edge, best-in-class, world-class and synergy. Say what the product does instead.",
  },
  {
    id: "R2",
    title: "Plain verbs",
    detail: 'Write "use", not "leverage" or "utilize". Write "to", not "in order to".',
  },
  {
    id: "R3",
    title: "Short sentences",
    detail: "Keep every sentence under 25 words.",
  },
  {
    id: "R4",
    title: "Calm punctuation",
    detail: "No exclamation marks.",
  },
  {
    id: "R5",
    title: "Product name",
    detail: 'The product is always "Northwind", never "NorthWind" or "NW".',
  },
];

export function ruleById(id: string | null | undefined): BrandRule | undefined {
  if (!id) return undefined;
  return BRAND_RULES.find((r) => r.id === id);
}

export const SAMPLE_CONTENT = `
<h1>Your data, finally clear</h1>
<p>Northwind Analytics is a revolutionary platform that helps teams leverage their data to unlock game-changing insights! With our cutting-edge dashboards, NorthWind makes it very easy for every team to utilize real-time metrics in order to make better decisions and share them across the whole organization without waiting weeks for a data team to build a report.</p>
<p>Our best-in-class connectors sync with over 40 tools, so you can stop copying numbers between spreadsheets and start focusing on the work that really matters to your customers!</p>
<p>Try NW free for 14 days. No credit card, no sales call, and your first dashboard is ready in about ten minutes.</p>
`;
