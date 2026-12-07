import { z } from "zod";

export const timeZone = process.env.APP_TIME_ZONE || "Asia/Dhaka";
const formatter = new Intl.DateTimeFormat("en-GB", {
  timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const time = z.string().regex(/^(?:[01]\d|2[0-3]):(?:00|30)$/);

export const availabilitySchema = z.object({
  availability: z.array(z.object({
    day: z.enum(days), start: time, end: z.union([time, z.literal("24:00")]),
  }).refine(({ start, end }) => start < end, "End time must be after start time.")).max(28),
});

export function isAvailable(availability, date) {
  const { weekday, hour, minute } = Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
  const local = `${hour}:${minute}`;
  return availability.some(({ day, start, end }) => (
    day === weekday && local >= start && local < end
  ));
}

export const slotSchema = z.iso.datetime({ offset: true }).transform((value) => new Date(value))
  .refine((value) => value.getTime() > Date.now(), "Choose a future pickup time.")
  .refine((value) => {
    const minute = formatter.formatToParts(value).find(({ type }) => type === "minute").value;
    return ["00", "30"].includes(minute) && value.getUTCSeconds() === 0 && value.getUTCMilliseconds() === 0;
  }, "Choose a 30-minute pickup slot.");

export const id = z.uuid();
export const notes = z.string().trim().max(1000);
export const latitude = z.number().min(-90).max(90);
export const longitude = z.number().min(-180).max(180);
export const coordinates = z.object({ lat: latitude, lng: longitude });
