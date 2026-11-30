// Run: node --experimental-strip-types logic.test.mjs   (Node 22+)
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { priceBooking, ValidationError } from "./pricing.ts";
import { hmacSha256Hex, safeEqual } from "./crypto.ts";

const event = { id: 1, title: "Afterglow Sessions", category: "Live Music", kind: "Event", city: "Chennai", venue: "v", show_date: "Sat, 29 Nov", show_time: "8:00 PM", price_inr: 799 };
const movie = { ...event, id: 2, kind: "Movie", show_date: "Today", show_time: "7:30 PM", price_inr: 240 };
const dining = { ...event, id: 3, kind: "Dining", show_date: "Today", show_time: "7:00 PM", price_inr: 599 };
const bad = (fn, msg) => assert.throws(fn, (e) => e instanceof ValidationError && (!msg || e.message.includes(msg)));

// Events: Premium = +400, amount in paise
assert.equal(priceBooking(event, { experience_id: 1, date: "Sat, 29 Nov", time: "8:00 PM", tier: "Standard", quantity: 2 }).amountPaise, 799 * 2 * 100);
assert.equal(priceBooking(event, { experience_id: 1, date: "Sun, 30 Nov", time: "8:00 PM", tier: "Premium", quantity: 3 }).amountPaise, (799 + 400) * 3 * 100);
bad(() => priceBooking(event, { experience_id: 1, date: "Sat, 29 Nov", time: "8:00 PM", tier: "VIP", quantity: 1 }), "tier");
bad(() => priceBooking(event, { experience_id: 1, date: "Mon, 1 Dec", time: "8:00 PM", tier: "Standard", quantity: 1 }), "date");
bad(() => priceBooking(event, { experience_id: 1, date: "Sat, 29 Nov", time: "3:00 AM", tier: "Standard", quantity: 1 }), "time");
bad(() => priceBooking(event, { experience_id: 1, date: "Sat, 29 Nov", time: "8:00 PM", tier: "Standard", quantity: 9 }));
bad(() => priceBooking(event, { experience_id: 1, date: "Sat, 29 Nov", time: "8:00 PM", tier: "Standard", quantity: 0 }));
bad(() => priceBooking(event, { experience_id: 1, date: "Sat, 29 Nov", time: "8:00 PM", tier: "Standard", quantity: 1.5 }));
bad(() => priceBooking(event, { experience_id: 1, date: "Sat, 29 Nov", time: "8:00 PM", tier: "Standard", quantity: "-3" }));

// Movies: per seat, de-duplicated, labels validated, client "quantity" ignored
const m = priceBooking(movie, { experience_id: 2, date: "Today", time: "7:30 PM", seats: ["A1", "A2", "A2"], quantity: 99 });
assert.equal(m.quantity, 2); assert.equal(m.amountPaise, 2 * 240 * 100); assert.deepEqual(m.seats, ["A1", "A2"]);
bad(() => priceBooking(movie, { experience_id: 2, date: "Today", time: "7:30 PM", seats: [] }), "seats");
bad(() => priceBooking(movie, { experience_id: 2, date: "Today", time: "7:30 PM", seats: ["Z9"] }), "seats");
bad(() => priceBooking(movie, { experience_id: 2, date: "Today", time: "7:30 PM", seats: ["A1","A2","A3","A4","A5","A6","B1","B2","B3"] }), "seats");
bad(() => priceBooking(movie, { experience_id: 2, date: "Today", time: "1:00 AM", seats: ["A1"] }), "showtime");

// Dining: deposit per guest
assert.equal(priceBooking(dining, { experience_id: 3, date: "Today", time: "8:00 PM", quantity: 4 }).amountPaise, 4 * 599 * 100);
bad(() => priceBooking(dining, { experience_id: 3, date: "Today", time: "11:00 PM", quantity: 2 }), "time");

// Signatures: must match Node's reference HMAC; constant-time compare
const secret = "s3cret", order = "order_123", pay = "pay_456";
assert.equal(await hmacSha256Hex(secret, `${order}|${pay}`), createHmac("sha256", secret).update(`${order}|${pay}`).digest("hex"));
const sig = await hmacSha256Hex(secret, `${order}|${pay}`);
assert.ok(safeEqual(sig, sig)); assert.ok(!safeEqual(sig, sig.slice(0, -1) + "0".repeat(sig.endsWith("0") ? 0 : 1) + (sig.endsWith("0") ? "1" : "")));
assert.ok(!safeEqual("abc", "abcd"));
assert.ok(!(await hmacSha256Hex(secret, `${order}|pay_other`) === sig));
console.log("all server-logic tests passed");
