import { z } from "zod";

export const stayAreas = {
  "old-city": {
    ko: "올드타운 올드시티 타패",
    en: "Old Town Old City Tha Phae",
  },
  nimman: { ko: "님만해민", en: "Nimman Nimmanhaemin" },
  "night-bazaar": { ko: "나이트 바자", en: "Night Bazaar" },
  "ping-river": { ko: "핑강 리버사이드", en: "Ping River Riverside" },
  "chang-khlan": { ko: "창클란", en: "Chang Khlan Chang Klan" },
  santitham: { ko: "산티탐", en: "Santitham" },
} as const;
export const bounds = {
  south: 18.65,
  north: 18.95,
  west: 98.85,
  east: 99.1,
} as const;
export const pointSchema = z.object({
  lat: z.number().min(bounds.south).max(bounds.north),
  lng: z.number().min(bounds.west).max(bounds.east),
});
const id = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const staySchema = pointSchema
  .extend({
    id,
    name: z
      .object({ ko: z.string().trim().min(1), en: z.string().trim().min(1) })
      .strict(),
    areaId: z.enum([
      "old-city",
      "nimman",
      "night-bazaar",
      "ping-river",
      "chang-khlan",
      "santitham",
    ]),
    coordSource: z.literal("osm"),
    referenceUrl: z
      .string()
      .regex(/^https:\/\/www\.openstreetmap\.org\/(?:way|node)\/[1-9]\d*$/),
  })
  .strict();
export const savedStaySchema = pointSchema
  .extend({
    id: id.optional(),
    label: z.string().trim().min(1).max(100),
    source: z.enum(["preset", "url"]),
  })
  .strict();
export type Stay = z.infer<typeof staySchema>;
export type SavedStay = z.infer<typeof savedStaySchema>;
