// Pure pricing + validation rules. The browser's total is NEVER trusted:
// the server recomputes the amount from the experiences table.

export type Kind = "Event" | "Movie" | "Dining";

export interface ExperienceRow {
  id: number;
  title: string;
  category: string;
  kind: Kind;
  city: string;
  venue: string;
  show_date: string;
  show_time: string;
  price_inr: number;
}

export interface BookingRequest {
  experience_id: number;
  date: string;
  time: string;
  tier?: string | null;
  quantity?: number;
  seats?: string[];
}

export interface PricedBooking {
  quantity: number;
  tier: string | null;
  seats: string[];
  date: string; // as sent by the client ('Today' is resolved later, in SQL)
  time: string;
  amountPaise: number;
}

export class ValidationError extends Error {}

export const MAX_QTY = 8;
export const PREMIUM_UPLIFT_INR = 400; // mirrors the "Premium = price + 400" rule in app.js
export const MOVIE_TIMES = ["2:30 PM", "5:15 PM", "7:30 PM", "9:45 PM"];
export const DINING_TIMES = ["6:30 PM", "7:00 PM", "7:30 PM", "8:00 PM", "8:30 PM"];
export const EVENT_EXTRA_DATE = "Sun, 30 Nov"; // second date button in the event drawer
const SEAT_RE = /^[A-E][1-6]$/; // the 5 x 6 seat map in app.js

export function priceBooking(exp: ExperienceRow, req: BookingRequest): PricedBooking {
  const date = String(req.date ?? "");
  const time = String(req.time ?? "");

  if (exp.kind === "Movie") {
    if (!MOVIE_TIMES.includes(time)) throw new ValidationError("Please choose a valid showtime.");
    if (date !== exp.show_date) throw new ValidationError("Please choose a valid date.");
    const seats = Array.isArray(req.seats) ? [...new Set(req.seats.map(String))] : [];
    if (seats.length < 1 || seats.length > MAX_QTY || !seats.every((s) => SEAT_RE.test(s))) {
      throw new ValidationError("Please choose between 1 and 8 valid seats.");
    }
    return { quantity: seats.length, tier: null, seats, date, time, amountPaise: seats.length * exp.price_inr * 100 };
  }

  const qty = Number(req.quantity);
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
    throw new ValidationError("Please choose between 1 and 8.");
  }

  if (exp.kind === "Dining") {
    if (!DINING_TIMES.includes(time)) throw new ValidationError("Please choose a valid time.");
    if (date !== exp.show_date) throw new ValidationError("Please choose a valid date.");
    return { quantity: qty, tier: null, seats: [], date, time, amountPaise: qty * exp.price_inr * 100 };
  }

  // Event
  const tier = req.tier;
  if (tier !== "Standard" && tier !== "Premium") throw new ValidationError("Please choose a ticket tier.");
  if (time !== exp.show_time) throw new ValidationError("Please choose a valid time.");
  if (date !== exp.show_date && date !== EVENT_EXTRA_DATE) throw new ValidationError("Please choose a valid date.");
  const unit = exp.price_inr + (tier === "Premium" ? PREMIUM_UPLIFT_INR : 0);
  return { quantity: qty, tier, seats: [], date, time, amountPaise: unit * qty * 100 };
}
