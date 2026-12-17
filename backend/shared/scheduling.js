import { z } from "zod";

// Booking, collector availability, and reports share the same time zone.
export const timeZone = process.env.APP_TIME_ZONE || "Asia/Dhaka";
export const pickupTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

// Booking and rescheduling accept future times on the hour or half-hour.
export const slotSchema = z.iso.datetime({ offset: true }).transform((value) => new Date(value))
  .refine((value) => value.getTime() > Date.now(), "Choose a future pickup time.")
  .refine((value) => {
    const minute = pickupTimeFormatter.formatToParts(value).find(({ type }) => type === "minute").value;
    return ["00", "30"].includes(minute) && value.getUTCSeconds() === 0 && value.getUTCMilliseconds() === 0;
  }, "Choose a 30-minute pickup slot.");

export const id = z.uuid();
export const notes = z.string().trim().max(1000);
export const latitude = z.number().min(-90).max(90);
export const longitude = z.number().min(-180).max(180);
export const coordinates = z.object({ lat: latitude, lng: longitude });
