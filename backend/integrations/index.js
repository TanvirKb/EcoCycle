// Export the external API functions from one place.
export { identifyWaste, validateImage } from "./gemini.js";
export { computeRoute, reversePickupAddress } from "./openrouteservice.js";
export { emailConfigured, sendPickupEmail } from "./sendgrid.js";
