import { Link, Route, Routes } from 'react-router-dom'
import { MapPin, Search, Heart, ArrowUpRight } from 'lucide-react'

function Home() {
  return (
    <main className="min-h-screen px-5 pb-16">
      <header className="glass sticky top-4 z-20 mx-auto mt-4 flex max-w-6xl items-center gap-4 rounded-2xl px-5 py-3">
        <Link to="/" className="flex items-center gap-2 no-underline">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber text-xl font-bold text-ink">b.</span>
          <span className="font-display text-lg font-bold text-paper">be my bookie</span>
        </Link>
        <button className="ml-auto hidden items-center gap-2 rounded-full border border-white/10 px-4 py-2 text-sm text-paper sm:flex">
          <MapPin size={15} /> Chennai
        </button>
        <div className="hidden max-w-sm flex-1 items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 md:flex">
          <Search size={16} className="text-muted" />
          <input aria-label="Search experiences" placeholder="Find your next plan..." className="w-full bg-transparent text-sm text-paper outline-none placeholder:text-muted" />
        </div>
        <Link to="/login" className="rounded-full bg-amber px-4 py-2 text-sm font-semibold text-ink no-underline">Sign in</Link>
      </header>

      <section className="mx-auto max-w-6xl pt-20">
        <p className="mb-4 text-xs font-bold uppercase tracking-[.28em] text-amber">Your city, your kind of plans</p>
        <h1 className="max-w-3xl font-display text-5xl font-bold leading-tight text-paper sm:text-7xl">
          Make tonight <span className="text-amber">a story.</span>
        </h1>
        <p className="mt-5 max-w-xl text-base leading-7 text-muted">
          Discover live music, movies, dining and nights worth remembering.
        </p>
        <div className="mt-10 flex flex-wrap gap-2">
          {['All', 'Events', 'Movies', 'Dining', 'Live Music', 'Nightlife'].map((item, i) =>
            <button key={item} className={`rounded-full border px-5 py-2.5 text-sm ${i === 0 ? 'border-amber bg-amber text-ink' : 'border-white/10 bg-white/5 text-paper hover:border-amber/50'}`}>{item}</button>
          )}
        </div>
        <div className="glass mt-12 rounded-3xl p-8 sm:p-12">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="rounded-full bg-lavender/15 px-3 py-1 text-xs font-semibold text-lavender">START HERE</span>
              <h2 className="mt-5 font-display text-3xl font-bold text-paper">Good plans are closer than you think.</h2>
              <p className="mt-3 max-w-xl text-muted">Your experiences will appear here once we connect the Supabase database.</p>
            </div>
            <Heart className="hidden text-amber sm:block" size={28} />
          </div>
          <div className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-amber">Explore the city <ArrowUpRight size={16} /></div>
        </div>
      </section>
    </main>
  )
}

function Login() {
  return <main className="grid min-h-screen place-items-center px-5"><div className="glass w-full max-w-md rounded-3xl p-8"><Link to="/" className="text-amber no-underline">← Back home</Link><h1 className="mt-6 font-display text-3xl font-bold">Welcome back.</h1><p className="mt-2 text-muted">Authentication will be connected in Phase 2.</p></div></main>
}

export default function App() {
  return <Routes><Route path="/" element={<Home />} /><Route path="/login" element={<Login />} /><Route path="*" element={<Home />} /></Routes>
}