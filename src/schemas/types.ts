import type { z } from "zod";
import type {
  placeSchema,
  lang,
  interval,
  venueTypeSchema,
  curationTagSchema,
  primarySignalSchema,
} from "./place.schema";
import type cities from "../data/cities.json";
export type City = (typeof cities)[number];
export type Area = City["areas"][number];
export type DishCategory = City["dishes"][number];
export type Place = z.infer<typeof placeSchema>;
export type VenueType = z.infer<typeof venueTypeSchema>;
export type CurationTag = z.infer<typeof curationTagSchema>;
export type PrimarySignal = z.infer<typeof primarySignalSchema>;
export type Interval = z.infer<typeof interval>;
export type Lang = z.infer<typeof lang>;
export type Point = { lat: number; lng: number };
