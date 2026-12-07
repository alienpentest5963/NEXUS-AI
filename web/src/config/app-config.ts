import packageJson from "../../package.json";

const currentYear = new Date().getFullYear();

export const APP_CONFIG = {
  name: "NEXUS ULTIMATE Ai",
  shortName: "NEXUS",
  version: packageJson.version,
  copyright: `© ${currentYear}, NEXUS ULTIMATE Ai.`,
  meta: {
    title: "NEXUS ULTIMATE Ai — Authorized Security Testing Console",
    description: "AI-assisted console for authorized security assessment, evidence collection, and reporting",
  },
};
