import { z } from "zod";

// Use the same time zone for pickups, availability and reports.
export const timeZone = process.env.APP_TIME_ZONE || "Asia/Dhaka";
export const pickupTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

// Allow future pickup times in 30-minute slots.
export const slotSchema = z.iso.datetime({ offset: true }).transform((value) => new Date(value))
  .refine((value) => value.getTime() > Date.now(), "Choose a future pickup time.")
  .refine((value) => {
    const minute = pickupTimeFormatter.formatToParts(value).find(({ type }) => type === "minute").value;
    const validMinute = ["00", "30"].includes(minute);
    const exactTime = value.getUTCSeconds() === 0 && value.getUTCMilliseconds() === 0;
    return validMinute && exactTime;
  }, "Choose a 30-minute pickup slot.");

export const id = z.uuid();
export const notes = z.string().trim().max(1000);
export const latitude = z.number().min(-90).max(90);
export const longitude = z.number().min(-180).max(180);
export const coordinates = z.object({ lat: latitude, lng: longitude });
