import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in server/.env');
const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
app.use(express.json());
const eventSelect = 'id,title,category,date,time,location,city,price,capacity,booked_count,description,image,tag';
const mapEvent = (e: any) => ({ ...e, bookedCount: e.booked_count, available: Math.max(0, e.capacity - e.booked_count) });
const mapBooking = (b: any) => ({ id:b.id, userId:b.user_id, eventId:b.event_id, quantity:b.quantity, totalAmount:b.total_amount, paymentStatus:b.payment_status, status:b.status, createdAt:b.created_at, event:b.event ? mapEvent(b.event) : undefined });

app.get('/api/health', async (_req,res) => {
  const { error } = await supabase.from('events').select('id',{head:true,count:'exact'});
  res.status(error ? 503 : 200).json({ ok: !error, database: error ? 'disconnected' : 'connected' });
});
app.get('/api/events', async (req,res) => {
  try {
    let q = supabase.from('events').select(eventSelect).order('date',{ascending:true});
    const {city,category,search} = req.query;
    if (city && city !== 'All cities') q=q.eq('city',String(city));
    if (category && category !== 'All') q=q.eq('category',String(category));
    if (search) q=q.or(`title.ilike.%${String(search).replace(/[(),]/g,' ')}%,location.ilike.%${String(search).replace(/[(),]/g,' ')}%`);
    const {data,error}=await q; if(error) throw error;
    res.json((data||[]).map(mapEvent));
  } catch(e) { console.error(e); res.status(500).json({error:'Unable to fetch events'}); }
});
app.get('/api/events/:id/availability', async (req,res) => {
  const {data,error}=await supabase.from('events').select('capacity,booked_count').eq('id',req.params.id).maybeSingle();
  if(error) return res.status(500).json({error:'Unable to check availability'});
  if(!data) return res.status(404).json({error:'Event not found'});
  res.json({available:Math.max(0,data.capacity-data.booked_count)});
});
const bookingSchema=z.object({eventId:z.string().uuid(),name:z.string().trim().min(2).max(80),email:z.string().email(),quantity:z.number().int().min(1).max(12)});
app.post('/api/bookings', async (req,res) => {
  const parsed=bookingSchema.safeParse(req.body);
  if(!parsed.success) return res.status(400).json({error:parsed.error.issues[0]?.message||'Invalid booking details'});
  const {eventId,name,email,quantity}=parsed.data;
  const {data,error}=await supabase.rpc('create_booking',{p_event_id:eventId,p_name:name,p_email:email,p_quantity:quantity});
  if(error) {
    const msg=error.message||'';
    if(msg.includes('EVENT_NOT_FOUND')) return res.status(404).json({error:'This event is no longer available.'});
    if(msg.includes('NOT_ENOUGH_CAPACITY')) return res.status(409).json({error:'Not enough spots left. Please refresh and choose a smaller quantity.'});
    if(msg.includes('INVALID_QUANTITY')) return res.status(400).json({error:'Invalid quantity'});
    console.error(error); return res.status(500).json({error:'Could not complete booking. Check your Supabase SQL setup.'});
  }
  res.status(201).json(data);
});
app.get('/api/bookings', async (req,res) => {
  const email=String(req.query.email||'').trim().toLowerCase();
  if(!email) return res.status(400).json({error:'Email is required'});
  const {data:user,error:userError}=await supabase.from('profiles').select('id').eq('email',email).maybeSingle();
  if(userError) return res.status(500).json({error:'Unable to find user'});
  if(!user) return res.json([]);
  const {data,error}=await supabase.from('bookings').select(`id,user_id,event_id,quantity,total_amount,payment_status,status,created_at,event:events(${eventSelect})`).eq('user_id',user.id).order('created_at',{ascending:false});
  if(error) return res.status(500).json({error:'Unable to load bookings'});
  res.json((data||[]).map(mapBooking));
});
app.post('/api/bookings/:id/cancel', async (req,res) => {
  const email=z.string().email().safeParse(req.body?.email);
  if(!email.success) return res.status(400).json({error:'A valid email is required'});
  const {data,error}=await supabase.rpc('cancel_booking',{p_booking_id:req.params.id,p_email:email.data});
  if(error) {
    if(error.message.includes('BOOKING_NOT_FOUND')) return res.status(404).json({error:'Booking not found for this email'});
    if(error.message.includes('ALREADY_CANCELLED')) return res.status(409).json({error:'This booking is already cancelled'});
    console.error(error); return res.status(500).json({error:'Could not cancel booking'});
  }
  res.json(data);
});
const port=Number(process.env.PORT||8080);
app.listen(port,()=>console.log(`Be My Bookie API running at http://localhost:${port}`));
