import sharp from "sharp";
import { z } from "zod";
import { HttpError, requireCondition } from "./http.js";

// Shared by pickup photos, Gemini and campaign images.
const maxImageBytes = 2 * 1024 * 1024;
const maxBase64Length = 4 * Math.ceil(maxImageBytes / 3);
const invalidImage = "Choose a valid JPEG or PNG image up to 2 MB and 24 megapixels.";

export const imageSchema = z.object({
  type: z.enum(["image/jpeg", "image/png"]),
  data: z.base64().max(maxBase64Length),
});

export async function validateImage(image, { forAnalysis = false } = {}) {
  if (!image) return null;
  requireCondition(image.data.length <= maxBase64Length, 400, invalidImage);
  const bytes = Buffer.from(image.data, "base64");
  // Check the first bytes of the actual image, since the reported file type can be wrong.
  const jpeg = bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const validType = (image.type === "image/jpeg" && jpeg) || (image.type === "image/png" && png);
  requireCondition(bytes.length <= maxImageBytes && validType, 400, invalidImage);

  // Decode the image to check it. Resize copies used for Gemini or campaigns.
  // The pixel limit prevents very large images from exhausting server memory.
  let maxSide = 8;
  if (forAnalysis) maxSide = 1280;
  try {
    const decoded = await sharp(bytes, { failOn: "warning", limitInputPixels: 24000000 })
      .autoOrient()
      .resize(maxSide, maxSide, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "white" })
      .jpeg()
      .toBuffer();
    if (forAnalysis) return { type: "image/jpeg", data: decoded.toString("base64") };
  } catch {
    throw new HttpError(400, invalidImage);
  }
  return { type: image.type, data: bytes.toString("base64") };
}

// Return a saved photo after its feature has checked access.
export function imageResponse(image) {
  return new Response(Buffer.from(image.data, "base64"), {
    headers: {
      "Content-Type": image.type,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
