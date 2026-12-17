export default {
  agentRules: false,
  devIndicators: false,
  // Resolve imports from the project root so the app, frontend, and backend build together.
  turbopack: { root: import.meta.dirname },
};
