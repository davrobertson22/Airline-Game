import { useState, useMemo, useRef } from 'react';
import { Glyph } from './Icons.jsx';
import useIsMobile from '../hooks/useIsMobile.js';

// ─────────────────────────────────────────────────────────────────────────────
// In-game Wiki / Help panel.
//
// A player-facing how-to guide. Content lives in the WIKI array below as plain
// data so it's easy to keep in sync with the game. Each section renders into the
// content pane on the right; the left rail is a filterable table of contents.
//
// Block types supported by the renderer:
//   { p:  'text' }                  paragraph (supports **bold** inline)
//   { h:  'text' }                  sub-heading inside a section
//   { ul: ['a', 'b', ...] }         bulleted list (each item supports **bold**)
//   { steps: ['a', 'b', ...] }      numbered step list
//   { tip: 'text' }                 highlighted tip / callout
//   { warn: 'text' }                highlighted warning callout
// ─────────────────────────────────────────────────────────────────────────────

const WIKI = [
  {
    id: 'start',
    icon: '🚀',
    title: 'Getting Started',
    blurb: 'Your first 15 minutes',
    blocks: [
      { p: "You've founded an airline with **$10 million in equity** (less in an early historical start, where money is scaled to the period): no debt to service, just cash to invest. Your job is to build a route network that earns more than it spends, week after week, and eventually outgrow every rival." },
      { h: 'The fastest path to your first flight' },
      { steps: [
        'Open **Fleet ▸ Market** and lease a Turboprop or Regional Jet. They are cheap to run and low-commitment, perfect for week one.',
        'Open **Airports ▸ Gates** and lease a gate at the airport you want to fly to. You already start with a gate at your home hub, but you need one at *both* ends of every route.',
        'Go to **Network ▸ Route Planner** (or Network ▸ Routes → New Route), pick your two airports, assign the aircraft, set a ticket price and weekly frequency, then open the route.',
        'Hit **Next Week** in the top bar to fly the route and collect revenue. Check the **Dashboard** afterwards for alerts.',
      ] },
      { tip: "Don't over-spend in week one. Keep a cash cushion, leases, fuel and crew are billed every week whether your planes are full or not." },
      { p: "The game auto-advances one week every hour by default. You can change how often, or turn it off, from the clock button in the top bar (in the map view: **Settings → Auto-advance**). You can always advance manually with **Next Week**. Your progress is auto-saved; use **Save** to keep manual save slots you can return to." },
    ],
  },
  {
    id: 'loop',
    icon: '🔁',
    title: 'The Core Loop & Winning',
    blurb: 'How a week works, how you win and lose',
    blocks: [
      { p: 'Every week you collect ticket (and cargo) revenue from your routes. Every week, costs come out: fuel, crew, leases, maintenance, gate fees, overhead and any loan payments. The gap between the two is your weekly profit or loss.' },
      { h: 'How you win' },
      { p: 'In a Classic game you win when **no rival is left standing**: buy them out from the **Competition** tab, or outlast them as they collapse. The game never ends on its own, so you can keep playing after the victory screen.' },
      { p: 'A game that starts in a **historical year** has an ending instead: the clock stops at the end of **2050**, and you are ranked by market capitalisation against the rivals still flying.' },
      { h: 'How you go bankrupt' },
      { ul: [
        '**Miss 3 loan payments** · i.e. your cash is negative on a week when loan repayments are due, three times.',
        '**Stay cash-negative for 6 consecutive weeks**: even with no loans, running on empty for too long ends the game.',
      ] },
      { warn: 'Warning toasts appear before you hit either limit. Watch the Finance tab and act early, debt is much easier to manage before it spirals.' },
      { h: 'Sandbox games' },
      { p: 'Switch on **Sandbox** on the Launch step of a new game to try things out: choose your starting money ($10M up to $10B, or type any amount), and optionally **instant deliveries**, where aircraft arrive the moment you sign, paid in full, and crew you hire start work at once. Era games scale the money to their year, as they do the usual $10M. Everything else is the normal game, bankruptcy included. A sandbox is chosen at new game only and is marked **Sandbox** in the top bar and on its saves.' },
      { h: 'Why no two games play the same' },
      { p: 'Fuel prices fluctuate, random events fire at different times and intensities, aircraft failures are unpredictable, and regional booms or downturns hit different parts of the world each run. A strategy that won one game may struggle the next.' },
    ],
  },
  {
    id: 'newrules',
    icon: '🆕',
    title: 'Newer Game Rules',
    blurb: 'Frequency, superjumbos, the economy and more',
    blocks: [
      { p: 'Games started from November 2026 run a newer rule set. Everything else in this guide still applies; these are the differences.' },
      { h: 'Frequency sells seats' },
      { p: 'How often you fly now matters even on a route you fly alone. A business traveller who cannot get there and back in a day drives, takes the train or stays home, so a **daily** service is the yardstick: twice a week serves noticeably fewer travellers, several flights a day serve more. Long-haul travellers are happy with once a day. Against a rival, frequency wins **more than its share**: three times their departures takes around four in five business travellers.' },
      { tip: 'A big aircraft flown a few times a week is no longer a free win. On a busy pair, more frequent smaller aircraft often fill better and beat a rival on the same lane.' },
      { h: 'Superjumbo stands' },
      { p: 'The **A380** and the **747-8I** need code-F stands, which only the big international gateways have. The route planners only offer them where both airports can take them.' },
      { h: 'Gate rent' },
      { p: 'Gates cost a flat rate by airport size, with a **volume discount** for a big tenant (gates 11–25 at 90%, 26 and beyond at 80%). A fortress hub is cheaper per gate, not dearer. Scarcity, auctions and congestion still apply where a world has them.' },
      { h: 'The world economy' },
      { p: 'One **business cycle** runs through the whole game world, a few game years from peak to peak. It scales every route\'s demand (up to about +12% in a boom and −15% in a bust) and the rate a **new** lease is signed at (leases you already hold keep their rate). The Dashboard shows the phase — expanding, slowing, contracting, recovering — and its momentum, which is the early warning. Demand events still happen, but less often and harder.' },
      { tip: 'The classic play: lock cheap leases and order aircraft while the economy is contracting or recovering, so they deliver into the upswing.' },
      { h: 'Operational meltdowns' },
      { p: 'Two things put an airline at risk of an **operational meltdown**, and either one is enough: working the fleet past about **85%** of its hours (worse with fewer than one aircraft in twenty spare), or letting pilot, ground or cabin crew morale fall below **55**. The risk starts small and grows the further past those lines you go; in practice nothing happens until around 90% of hours or morale in the mid-40s. A meltdown strands passengers, costs satisfaction and reputation, and makes your news. A well-run airline with slack carries no risk at all, and airlines with fewer than five aircraft are exempt. The Dashboard\'s Fleet Utilisation card shows the week\'s risk when there is one.' },
      { h: 'Belly cargo (games started from 9 November 2026)' },
      { p: 'Passenger flights carry freight in their holds. A flight can take the smaller of its hold and the weight it has to spare at that distance: about **14 tonnes** on a 787-9 across the Atlantic, about **one tonne** on a narrow-body, and nothing at the edge of an aircraft\'s range. Around half the space sells in a good week, at about half the freighter rate, and each tonne costs handling plus the fuel to carry it. Each route\'s detail page shows what its holds earned and lets you set the **belly rate**; left alone it follows the market. Rivals sell their hold space too, and holds share each lane\'s freight with the freighters.' },
      { h: 'Peak hours (games started from 16 November 2026)' },
      { p: 'When your flights leave and land matters. Business travellers want the **morning and evening peaks** (06:30–09:00 and 16:00–19:30 local); leisure travellers like the middle of the day; hardly anyone flies in the **dead of night**. On a long flight the arrival time counts more than the departure. **Big airports charge more to land at the peaks** (up to +35% at the largest) and less at night (down to 60%); regional airports charge the same all day.' },
      { ul: [
        'Every route is measured **against the automatic timetable**, so a route you never time sells and pays exactly as it would have. Timing it well wins up to **+4%** demand; a bad timetable can cost up to **20%**.',
        'The automatic timetable keeps your flights to waking hours: each day\u2019s flights spread from about 06:00 to 23:00, and an aircraft flying a long first sector is timed to land in the morning.',
        '**Holds:** in **Company ▸ Operations ▸ Schedule**, click a flight and set a time to **wait at the far end and leave at**. Every flight on the route waits there until that local time, once a day. It costs **parking by the hour** at mega and major airports (none at regional ones), and the aircraft can fly nothing else while it waits. The hold never costs you a flight: one that can\u2019t wait (the week is full, or it lands too late) turns round as usual.',
        'Each flight\u2019s panel says which band it leaves and lands in, and how the route compares with the automatic timetable on demand, landing fees and parking.',
        'Older games, and new games with **Peak hours** unticked at setup, leave the clock out.',
      ] },
      { tip: 'A business-heavy trunk earns its peak landing fees back. A leisure route can fly at midday and late evening, lose almost nothing, and save on landings at big airports.' },
      { h: 'Board mandates' },
      { p: 'From the second quarter, the board sets you **one mandate a quarter**, chosen from where you stand — grow the traffic, widen the margin, fill the aircraft, lift satisfaction, reach a new country or open new routes. Hit it in any week before the quarter ends for a flat **$1.5M** bonus. Missing it costs nothing but the bonus.' },
    ],
  },
  {
    id: 'dashboard',
    icon: '📊',
    title: 'Dashboard',
    blurb: 'Your weekly health check',
    blocks: [
      { p: 'The Dashboard is the first thing you see after each week. It summarises how the airline is doing and flags anything that needs attention.' },
      { ul: [
        '**Getting Started** checklist, early objectives to guide your first decisions.',
        '**Financial History**: revenue, costs and profit trends over recent weeks.',
        '**Weekly Cost Breakdown**: where your money is going (fuel, crew, leases, maintenance, gates, overhead and more).',
        '**Fleet Utilisation**: how hard your aircraft are working. Idle planes still cost money.',
        '**Alerts** · surfaced automatically when something needs a look, e.g. idle aircraft, loss-making routes or low cash.',
      ] },
      { tip: 'Make the Dashboard your first stop every week. Acting on its alerts early is the cheapest way to stay healthy.' },
    ],
  },
  {
    id: 'advisor',
    icon: '💡',
    title: 'Advisor & AI briefing',
    blurb: 'Tips from your own figures, and a briefing for your AI',
    blocks: [
      { p: '**Company ▸ Advisor** reads your airline the way an experienced manager would and lists what to do about it, most urgent first. Each tip says why, names the routes or aircraft involved, and has a button that takes you to the screen that fixes it. The Dashboard shows the count and the top tip on one line.' },
      { h: 'What it looks for' },
      { ul: [
        '**Idle aircraft** · grouped by type, with a button that opens the Route Finder already set to that aircraft.',
        '**Aircraft with hours to spare** · tails flying well under the weekly block-hour cap, ready for more frequency or a second route.',
        '**Routes that are full but losing money** · the fare is below what the seats cost to fly.',
        '**Routes flying mostly empty at a loss** · too many seats for the market. Routes in their first 16 weeks are left out while demand builds.',
        '**Routes selling out** · more people want seats than you fly: room to charge more or add capacity.',
        '**Heavy checks coming due** with nothing booked, plus the settings that let the airline book them itself.',
        '**Gates nearly full**, **crew pay below the going rate** while you are short-handed, **unfunded marketing**, **unhedged fuel**, **loans you could clear from cash**, and **no ancillaries policy**.',
      ] },
      { p: 'The tips use the same figures as the Dashboard (this week\'s projection), so the two never disagree. They are rules, not guesses: if nothing is flagged, nothing crossed a line.' },
      { h: 'Copy airline briefing' },
      { p: 'The **Copy airline briefing** button puts your airline on the clipboard as plain text. **Download .md** saves the same text as a file. Paste or attach it in Claude, ChatGPT or any AI chat you use, then ask it questions about your airline.' },
      { steps: [
        'Open **Company ▸ Advisor** and press **Copy airline briefing**.',
        'Paste it into a new chat with your AI.',
        'Ask: “What should I fix first?”, “Which routes should I reprice?”, “Why did my profit drop?”',
      ] },
      { ul: [
        '**What\'s in it:** cash and recent profit, the Advisor\'s tips, your best and worst routes (load factor, revenue, profit, fares against the reference fare, number of rivals), fleet by type, gate use, your main settings, and a guide to where every page is, so your AI can point you to the exact screen.',
        '**What isn\'t:** anything about other players beyond the number of rivals on your routes.',
        '**Private:** the game sends nothing anywhere — the text goes only where you paste it.',
      ] },
      { tip: 'The briefing is a snapshot. After you act on the advice, copy it again so your AI is working from the new numbers.' },
      { warn: 'An AI only knows what is in the briefing. It has no demand figures for routes you don\'t fly yet, so for new routes use the Route Finder, which forecasts them properly.' },
    ],
  },
  {
    id: 'map',
    icon: '🗺️',
    title: 'Map',
    blurb: 'Visualise your network',
    blocks: [
      { p: 'The Map shows your whole route network geographically, every city pair you fly, your hubs, and where your aircraft are deployed.' },
      { p: 'Use it to spot gaps and opportunities: clusters of demand you are not yet serving, routes that overlap inefficiently, or regions where a hub could feed connecting traffic. Click elements on the map to drill into airports and routes.' },
      { p: 'Switch between **Map** and **Globe** above the map. The globe draws the same routes on a 3D Earth you can spin, so long routes over the poles and across the Pacific show their true path. On the globe your aircraft fly their timetables in your livery: hover a plane to see which tail it is and how far along it is. The **✈** button hides them. The globe needs a browser with WebGL; if yours has none, it offers the flat map instead.' },
    ],
  },
  {
    id: 'planner',
    icon: '🧭',
    title: 'Route Planner',
    blurb: 'Model a route before you commit',
    blocks: [
      { p: 'The Route Planner lets you test a potential route and see its **estimated economics** before spending a cent. Pick an origin and destination (search by city or IATA code), choose an aircraft type, then set the ticket price and weekly frequency.' },
      { h: 'What the estimate shows you' },
      { ul: [
        '**Demand** split into business and leisure travellers, plus any **connecting passengers** feeding through your hubs.',
        '**Estimated load factor**: what fraction of seats you expect to fill at your chosen price.',
        '**Revenue vs. operating cost**, so you can see whether the route is likely to make money.',
      ] },
      { tip: 'Price is a lever, not a fixed number. Higher fares mean more revenue per seat but fewer passengers; lower fares fill the plane but thin your margin. Nudge the price and watch the load factor respond to find the sweet spot.' },
      { p: 'If an aircraft can\'t reach the destination, the planner will tell you. Lease a longer-range type from the Market first. The planner also has a **multi-stop mode** for routing one aircraft through intermediate stops (see Multi-stop Routes), and a **freight mode** for cargo lanes (see Cargo & Freight).' },
    ],
  },
  {
    id: 'routes',
    icon: '🛫',
    title: 'Routes',
    blurb: 'Open, tune and manage routes',
    blocks: [
      { p: 'The Routes tab lists every route you operate, with load factor, assigned aircraft and profitability at a glance. This is where you open new routes and fine-tune existing ones.' },
      { h: 'Opening a route' },
      { steps: [
        'Click **New Route** and choose two airports. You must hold a gate at *both* ends. Buy gates in the Gates tab first.',
        'Assign one or more aircraft and set the weekly frequency (how many round trips).',
        'Set the ticket price and catering level, then confirm.',
      ] },
      { h: 'Managing a route' },
      { p: 'Click any route to open its **Route Detail**, where you can see your performance, market share, the competitors flying the same city pair, connecting-passenger contribution and maintenance status. Adjust price, frequency, aircraft or catering here as conditions change.' },
      { tip: 'A new route ramps up over its first weeks as travellers discover it · don\'t panic if early load factors look soft. Give it time before judging it.' },
      { tip: 'Changing the aircraft on a route does not restart the ramp. Use **Move** on the Routes list to put a route on another tail, or open the pair on the new aircraft and close the old one: an extra tail on a pair you already fly joins at the pair\'s maturity. A pair you closed is remembered for a few weeks (it loses two weeks of maturity for every week off), so a quick reopen is a swap, not a new launch.' },
    ],
  },
  {
    id: 'multistop',
    icon: '🔗',
    title: 'Multi-stop Routes',
    blurb: 'One aircraft, several cities',
    blocks: [
      { p: 'A **multi-stop (tag) route** is a single aircraft flying through one or two intermediate stops on its way to the final destination, for example **A → B → C**: and back again. Instead of one city pair, it sells **every market along the way**: the local legs *and* the longer "through" journeys.' },
      { p: 'For an A → B → C route that means three markets: **A–B**, **B–C**, and the through **A–C**. A traveller can fly just one leg or ride the whole way. You can add up to **two intermediate stops** (four airports, three legs).' },
      { h: 'Why fly one' },
      { ul: [
        '**Reach farther than your aircraft can in one hop.** Only each *leg* has to be within range, the total trip can be longer. A stop turns an out-of-range city into a reachable one.',
        '**Serve a thin city in the middle.** A stop that would never justify its own route can ride along on a busier one.',
        '**Feed more of your network.** Each leg becomes part of your map, so its stops can also connect passengers onto your other flights.',
      ] },
      { h: 'How to build one' },
      { steps: [
        'Open the **Route Planner** and switch to **Multi-stop** mode (the toggle next to Passenger and Freight).',
        'Pick your airports in order, origin, one or two stops, destination, with **+ Add stop**. You need a gate at *every* airport on the route.',
        'Choose an aircraft that can fly the **longest single leg**, and set the weekly frequency.',
        'Set the **fare for each market**, including the through fares (premium cabins scale automatically), then open the route.',
      ] },
      { h: 'How seats are shared' },
      { p: 'The aircraft has the same seats on every leg, and the markets compete for them. A **through passenger occupies a seat on every leg they fly**, so a busy A–C through market eats into the seats available for local A–B and B–C travellers. The game allocates seats to the most valuable mix automatically. Watch the **per-leg load factors** in the planner to see how full each leg runs.' },
      { warn: 'Every leg adds flying time, so a multi-stop route burns through your aircraft\'s weekly block-hour budget faster, which can cap how many times a week you can fly it. Long chains naturally settle at lower frequencies. You also pay landing fees at every stop.' },
      { p: 'Multi-stop routes appear in their own section on the **Routes** page, showing the full path and each leg\'s load factor.' },
      { tip: 'Reach for a stop when a direct flight isn\'t possible or a lone city is too thin to serve, not as a default. A clean nonstop almost always fills better and costs less when the demand is there.' },
    ],
  },
  {
    id: 'fleet',
    icon: '✈️',
    title: 'Fleet',
    blurb: 'Your aircraft and their cabins',
    blocks: [
      { p: 'The Fleet tab is your aircraft roster: every plane, its type, age, utilisation, lease cost and maintenance status. It also shows aircraft on order and their delivery progress.' },
      { h: 'Configure Cabin' },
      { p: 'Open **Configure** on any aircraft to set its cabin layout and quality:' },
      { ul: [
        '**Cabin Layout**: how many seats and the class mix (economy, premium economy, business and first). More premium seats earn more per passenger but reduce total capacity.',
        '**Seat Quality** and **Service Quality**: raise these to lift your in-flight product score, which boosts demand and supports premium pricing. They cost more to run.',
      ] },
      { warn: 'Idle aircraft are pure loss. They accrue leases and maintenance while earning nothing. If a plane has no route, either assign it or return/sell it.' },
      { tip: 'Match the aircraft to the route: turboprops and regional jets for short, thin routes; narrowbodies for busy domestic corridors; widebodies for long, dense international legs.' },
    ],
  },
  {
    id: 'market',
    icon: '🛒',
    title: 'Market',
    blurb: 'Lease or buy aircraft',
    blocks: [
      { p: 'The Market is where you grow your fleet. Browse by manufacturer and category, compare fuel burn per seat and weekly maintenance per seat, then either **lease** (lower commitment, weekly payments) or **order** aircraft outright.' },
      { h: 'Delivery times' },
      { p: 'Nothing arrives the week you order it. Each type has a lead time by size: 1 week for turboprops, 2 for regional jets, 3 for narrowbodies, 4 for widebodies and 5 for double-deckers. The **first** aircraft of a type takes **twice** that (so 2, 4, 6, 8 and 10 weeks), and each further one follows one lead time behind the last.' },
      { p: 'In newer games aircraft come off **production lines** shared with your rivals instead: the order form shows the first week each line can deliver, a busy line means a longer wait, and you can pay a premium for an earlier slot.' },
      { h: 'Customising an order' },
      { ul: [
        '**Engine Options** and a **Wingtip Package** can extend range and adjust fuel burn.',
        '**Cabin Configuration** with seat and service quality is set at order time (and can be changed later in Fleet → Configure).',
        'Ordering shows an **Order Summary** with unit price, total weekly lease and maintenance estimates before you confirm.',
      ] },
      { tip: 'Leasing keeps cash free and commitment low early on. Buying outright makes more sense once you have stable cash flow and want to cut long-run per-aircraft costs.' },
    ],
  },
  {
    id: 'gates',
    icon: '🚪',
    title: 'Gates',
    blurb: 'Secure the right to fly somewhere',
    blocks: [
      { p: 'You can only operate a route between airports where you hold gates. The Gates tab (search by code, city or country) is where you buy them.' },
      { ul: [
        'You need a gate at **both** the origin and destination of every route.',
        'Buying more gates at one airport increases your capacity there, and is the first step toward making it a hub.',
        'Click an airport to see your presence and its slot utilisation in **Airport Detail**.',
      ] },
      { tip: 'Buy gates ahead of demand at airports you plan to build around. Securing gates early at a future hub protects you from being locked out as competitors expand.' },
    ],
  },
  {
    id: 'hubs',
    icon: '🏢',
    title: 'Hubs & Focus Cities',
    blurb: 'Unlock connecting traffic',
    blocks: [
      { p: 'A hub is an airport where your routes connect, letting passengers transfer between your flights. Connecting revenue comes from **real one-stop itineraries** sold over the hub, every spoke you add opens new city-pair markets, plus a residual feed from gateway and partner traffic. Hubs also cut operating costs on routes touching them: own ground staff, own flight kitchens, crews sleeping at home, and (at Major Hub and above) on-site line maintenance.' },
      { h: 'Hub banks (games started from 10 November 2026)' },
      { p: 'Your hubs run on **banks**: waves of arrivals, then departures. A passenger can connect when the inbound flight lands **40 minutes to 6 hours** before the onward one leaves, and a shorter wait sells better. A pair of spokes your timetable never connects sells no connecting tickets.' },
      { ul: [
        'The **automatic timetable banks every hub for you**: 3 banks a day at a Focus City or Hub, 4 at a Major Hub, 6 at an International Gateway. You never have to open the editor.',
        'Aircraft **wait at the far end** (up to 4 hours, or overnight before the day\u2019s first bank) to come back on a wave. That is what banking costs: a busy aircraft fits fewer round trips.',
        '**Company ▸ Operations ▸ Schedule** has a card per hub: arrivals and departures through the day, connections a week, the average wait. Choose 3, 4 or 6 banks, your own bank times, or **Rolling** (no waiting, but far fewer connections).',
        'A flight you move off a bank is marked on the timeline, and **Snap to the bank** puts it back. Charters keep the customer\u2019s times and connect nobody.',
        'Older games, and new games with **Hub banks** unticked at setup, keep the old rule: every pair of flights at a hub connects.',
      ] },
      { h: 'Focus cities' },
      { ul: [
        'A cheap starter designation: **5 gates**, $1M, active immediately.',
        'Enables own-metal connections at a reduced level plus small cost savings.',
        'Allowed **anywhere**: but only one per country outside your home country, and foreign focus cities can never become full hubs.',
        'At home, a focus city with 10 gates can be **promoted to a full hub**.',
        '**Single aviation markets** count as home. A European airline (EU, Norway, Iceland or Switzerland) may hub anywhere in that market, so a German airline can hub in Madrid or Oslo, and an Australian airline may hub in New Zealand and vice versa. Focus cities inside your market are not capped as foreign. The UK is outside Europe\'s market, and nowhere else works this way.',
      ] },
      { h: 'Hub tiers' },
      { ul: [
        'Full hubs cost real capex and take weeks of construction: Hub ($5M, 4 wks), Major Hub ($25M, 8 wks), International Gateway ($100M, 16 wks).',
        'Higher tiers demand a network to match: **20 routes** (2 international) at the airport for Major Hub; **50 routes**, 6 international destinations, 1,000 connecting pax/wk and 26 weeks as a Major Hub for International Gateway.',
        'Each tier improves the transfer product (more connecting share), quality bonus, and cost savings.',
      ] },
      { h: 'Which connections sell' },
      { ul: [
        'A connection is sold when the hub is **on the way**: the trip over the hub is no more than 1.5 times the nonstop distance. Tokyo to São Paulo over New York sells; Dubai to Tokyo over New York does not.',
        'Each hub sells its best markets, ranked by how many people travel between the two cities and how little the stop costs them, and every route into the hub gets its own best connections. A bigger hub sells more markets.',
        '**Nonstop passengers board first.** Connecting passengers take the seats left over, so the hub card shows the passengers you carried. When many more wanted to connect than found seats, the card says so: add seats or frequency on the busiest routes into the hub.',
        '**Worlds opened from 11 November 2026 seat connections differently.** A connection boards on both of its flights or on neither, and the best fares board first. On a full flight a connection takes a local passenger\'s seat when its fare is worth more than the local passengers it displaces, up to a share of each flight that grows with the hub: 10% at a Focus City, 15% at a Hub, 18% at a Major Hub, 22% at an International Gateway. The route that gives up the seat is paid what its local passenger would have paid before the rest of the fare is shared, so no route earns less for it. Route Detail shows how many local passengers gave up seats.',
      ] },
      { h: 'Congestion & competition' },
      { ul: [
        'Congestion is based on **slot utilisation** — weekly aircraft departures vs gate capacity, not route count. A gate physically holds 50 departures a week, but a hub starts to clog before it hits that wall: comfortable capacity is about 30 per gate at a Focus City, 35 at a Hub, 40 at a Major Hub and 45 at a Gateway. Better hubs run their gates harder before connections start to slip. Past that point connecting traffic suffers, and the further over you are the worse it gets (floored at 80%). A few low-frequency spokes barely register, while many daily flights fill your slots fast. Buy gates (or trim frequency) to relieve congestion.',
        'Competitors hubbing at the same airport **contest the connecting pool**. Dominate an International Gateway with over 60% share and it becomes a **fortress hub**: +2 quality and pricing power on every route touching it.',
      ] },
      { tip: 'Hubs reward density. The more spokes you fly into a hub, the more connections become possible, the value compounds as the network grows. When gates run short, that is the game telling you to open a second hub.' },
    ],
  },
  {
    id: 'groundstations',
    icon: '\uD83D\uDEEB',
    title: 'Ground Handling Stations',
    blurb: 'Self-handle the airports where you have the volume',
    blocks: [
      { p: 'Every passenger you board pays a ground handling contractor \u2014 ramp agents, baggage, pushback, check-in \u2014 by cabin class, wherever they board. A **ground handling station** turns that per-head bill into your own payroll at **one airport**. Build it from the airport\u2019s detail page.' },
      { h: 'Three levels' },
      { ul: [
        'A **Ramp Station** ($8M, 8 weeks, $60K/wk, 2 gates) handles up to 250 departures a week; a **Handling Base** ($18M, 12 weeks, $130K/wk, 3 gates) up to 600; a **Hub Operation** ($40M, 16 weeks, $260K/wk, 4 gates) has no ceiling.',
        'Departures the station covers cost **30% less** to handle. Beyond its capacity the overflow goes to the contractor at the full rate, pro-rata \u2014 so a station you have outgrown quietly earns less each week you grow.',
        'Upgrades build **in place**: the existing station keeps working while the bigger one is fitted out.',
        'A new station opens at 60% efficiency and reaches full effect over 12 weeks. Closing one refunds 25% of what you sank into it (half that if it is still being built).',
      ] },
      { h: 'On-time performance' },
      { p: 'Your own crews turn your own aircraft first. Self-handling lifts your airline-wide on-time rate by up to **3 points**, weighted by the share of your weekly departures that leave from a station you run \u2014 one station at a 40-route hub moves the number; a station at a two-route outstation does not.' },
      { p: 'A station\u2019s discount is taken as the **best of** the station and any hub discount at that airport, never both, and it applies to ground handling only \u2014 a hub\u2019s flight-kitchen saving on catering is unchanged. Cargo is handled per tonne on its own line and is not affected.' },
      { tip: 'The break-even for a Ramp Station is roughly 20 daily narrowbody departures. It is a hub decision, not a spoke one \u2014 the airport page shows what handling there cost you last week and what each level would save.' },
    ],
  },
  {
    id: 'serviceplans',
    icon: '\uD83C\uDF74',
    title: 'Service Plans',
    blurb: 'Build your own catering, cabin by cabin',
    blocks: [
      { p: 'The five catering levels are fixed menus. A **service plan** is a menu of your own: for each cabin you choose what is served, how good it is, and whether it is free or sold and for how much. Build them under **Operations \u203A Catering**, then put a plan on as many routes as you like. The classic levels stay exactly as they were.' },
      { h: 'The menu' },
      { ul: [
        'Ten items: water, soft drinks, beer and wine, spirits, champagne, a snack, a cold meal, a hot meal, extra courses, and fine dining in business and first.',
        'Meals, snacks, wine and champagne come in three tiers. **Basic** costs 60% of Standard and is worth 70% as much to passengers. **Premium** costs 150% and is worth 125%.',
        'A cold meal and a hot meal do not stack: only the better one counts, though you pay for both.',
        'Each cabin has a set of items it expects. Serve that set free at Standard and you have the classic Full Service, at the same cost and the same quality. More, or Premium, takes you above it.',
      ] },
      { h: 'Free or sold' },
      { ul: [
        '**Free:** everyone gets it and you pay for everyone.',
        '**Sold:** only buyers get it and you pay only for what sells. You type the price. The dearer it is, the fewer buy.',
        'A sold item still adds quality, but less than a free one, and less again as the price rises. Priced high enough it adds nothing, though it is never worse than not offering it.',
        'The editor shows, for every item, what it costs you per passenger, how many buy, what it earns, and a bar for the quality it adds, with a mark where the bar would reach if the item were free.',
      ] },
      { h: 'Flight length' },
      { ul: [
        'Costs and the quality at stake both grow with distance, as they do for the classic levels.',
        'Short flights have their own expectations. Under 1,000 km, water, soft drinks and a snack are a full economy service, and beer, wine or a meal only add a little; premium economy also expects beer and wine and a cold meal, and business and first a little more again. From 4,000 km the meal is most of what passengers judge, and between the two the expectations blend. That is the reason to keep a short-haul plan and a long-haul plan.',
      ] },
      { h: 'Putting a plan on routes' },
      { ul: [
        '**Apply to routes** on a plan lists every route, filtered by length, region or hub, with the change in catering money and quality for each. Tick the ones you want.',
        'Every catering picker (Route Detail, the Routes page, the Route Planner, the bulk bar) offers your plans beside the classic levels, and any plan can be the default for new routes.',
        'Editing a plan changes every route on it from the next week. A plan in use cannot be deleted.',
        'Economy counts for half of a route\u2019s catering quality and the premium cabins share the other half by seats.',
      ] },
      { h: 'Plans and caterers' },
      { ul: [
        'A caterer does not cap a plan by level. It leaves out what its kitchen cannot make at the airports it cooks for: a standard kitchen serves Premium items as Standard and has no fine dining; a snack-box kitchen also has no hot meals or extra courses.',
        'Each end of a route caters its own departures, so a weak kitchen at one end means half the flights go without. You pay only for what is served, and the route screen names what is missing.',
      ] },
    ],
  },
  {
    id: 'cateringcontracts',
    icon: '\uD83C\uDF7D',
    title: 'Catering Contracts',
    blurb: 'Who cooks, at what rate, and for how long',
    blocks: [
      { p: 'Each route picks a catering **level** (none to full service) or one of your own **service plans**. A **catering contract** decides what that level costs you and how good it can actually be, across a whole **region** \u2014 one country, one continent, or the world. Sign them on the Operations page.' },
      { h: 'Choosing a caterer' },
      { ul: [
        'Budget caterers are cheap but have a **quality cap**: a route set to Full Service under a caterer that tops out at Partial is served \u2014 and charged \u2014 as Partial, and the route screen says so.',
        'Premium caterers cost more than the standard rate but add catering quality where they cook.',
        'The **most specific** contract wins at each airport: a country deal beats a continental one beats a global one. Holding a cheap home-country deal alongside a global one is normal.',
        'At a hub, your own flight kitchen cooks whenever it is cheaper than the contract \u2014 and then the contract\u2019s cap and quality don\u2019t apply there either.',
        'Every supplier will sign anyone, but below their minimum volume (weekly seats departing the airports they cover) you pay a surcharge of up to 20%.',
      ] },
      { h: 'Terms and leaving' },
      { ul: [
        'Contracts run **1, 3 or 5 years**; longer terms lock a lower rate. The rate you sign at is fixed for the term.',
        'The supplier book re-prices every six months, and it is the same book for every airline in a world.',
        'Breaking early costs **35% of the remaining spend** \u2014 weeks left times last week\u2019s spend under the contract. You are warned eight weeks before a contract lapses; after that those airports pay the standard rate until you sign again.',
      ] },
      { tip: 'A five-year deal is the cheapest per meal and the most dangerous commitment: it bets that you will still be flying that region, at that size, in five years. Sign long where your network is settled and short where it is still moving.' },
    ],
  },
  {
    id: 'operations',
    icon: '⚙️',
    title: 'Operations',
    blurb: 'Staff pay, maintenance & overhead',
    blocks: [
      { p: 'Operations is where you manage the people and upkeep behind the flights. Changes take effect next week.' },
      { h: 'Pay rates & morale' },
      { p: 'You set pay rates for your labour groups, pilots, cabin crew, ground staff and maintenance. Pay influences **staff morale**, which feeds your quality score and demand.' },
      { p: 'Your **on-time rate** blends the morale of pilots (50%), ground staff (30%) and cabin crew (20%), and suffers when your fleet is worked too hard. Above roughly 84 average block hours a week per aircraft, schedules lose the slack to absorb delays. In newer games, where an aircraft can be scheduled for 100 hours at most, a fleet flown flat-out loses about 3 points of punctuality; in older games with the 140-hour cap it can lose up to 12. Idle spare aircraft act as a buffer that protects on-time performance. Late flights hurt your quality score and increase passenger compensation payouts.' },
      { warn: 'Pay cuts reduce costs immediately, but morale falls gradually over several weeks (~12% per week toward the new target) and recovers just as slowly. Underpaying now has lasting consequences.' },
      { p: 'Wages across the industry keep rising, so a pay rate above 1.0\u00d7 slips back toward market by about 6% a year unless you **hold it**: tick **\uD83D\uDD12 Hold this rate** on a group and its multiplier stays where you set it, with the full premium paid every week.' },
      { h: 'Crew: hiring, training & shortfalls' },
      { p: 'In newer games and worlds your airline also has to **hire its crew**. Every aircraft needs pilots, cabin crew, ground staff and maintenance staff, and bigger aircraft need more. New hires **train before they can work** \u2014 about 10 weeks for pilots, 5 for cabin crew \u2014 and a few leave every week (more when pay or morale is low), so a workforce you never top up slowly shrinks.' },
      { p: 'You can only **recruit so many people a week**. A hire bigger than this week\u2019s intake is paid for up front and fills week by week from a recruiting queue (you can cancel what is still queued for a refund). The better you pay, the faster it fills: pay above market and recruits come faster, pay under it and they trickle in.' },
      { ul: [
        '**A little short:** your on-time rate and passenger satisfaction drop. Nothing is grounded yet.',
        '**15% or more short on pilots or cabin crew:** aircraft are **parked**. Their routes earn nothing that week, while their lease and maintenance still bill. Parked aircraft are marked **No crew** on the Fleet page, and the Dashboard warns you.',
        'Parked aircraft fly again the week enough crew qualify \u2014 nothing needs re-assigning.',
      ] },
      { tip: 'If your routes look profitable but the week comes in short, check Operations first. Hire ahead of new deliveries: the hire buttons size the order for training time and attrition, so a pilot is ready when the aircraft lands.' },
      { h: 'Keep me fully staffed & reserve staff' },
      { p: 'The **Staffing** card at the top of Operations shows every group on one row: people on the line against people needed, anyone short or spare, who is in training, and what your reserves cost. Tick **Keep me fully staffed** and the hiring is done for you: leavers are replaced before they are missed and aircraft on order are crewed in time for delivery, at the normal training cost. It is on by default in new games, and the aircraft order form says what crew an order needs and what they will cost to train. Without it, **Hire everything needed** makes the same hires in one click.' },
      { p: 'Trained staff above what your fleet needs are **reserve staff**. They are paid **half a normal wage** and earn it three ways: morale rises (up to +4 points at a 10% reserve), on-time performance rises (up to +2 points across pilots, ground staff and cabin crew) and meltdown risk falls. They can also fly a new aircraft the week it arrives, with no training wait, which is what lets an airline grow in a hurry. Past 10% a bigger reserve only buys room to grow.' },
      { p: 'Each group has its own **reserve level**, from none to 20% of its requirement, and Keep me fully staffed hires up to it. Staff above your level (after selling aircraft, or buying an airline for its fleet) are not replaced as they leave, or you can **release** them for four weeks\u2019 pay each. Nobody your aircraft need can be released. Tick **Release staff above my reserve level** and this happens at the end of every week instead: aircraft on order keep their crews, and staff in training are never released. It is off by default.' },
      { h: 'Unions & strikes' },
      { p: 'Each labour group has a union. While a group\'s morale sits below 50, **union unrest** builds week by week (faster the deeper the deficit); once it crosses the strike threshold the group can walk out. A **strike** cancels a large share of your flights, pilots hit hardest, for one to two weeks while your fixed costs keep running. You can settle a walkout instantly by granting a 15% raise, or hold out and absorb the losses; either way a truce follows before the union will strike again.' },
      { p: 'Unions no longer table contract demands: pay is entirely your call. Keep morale above 50 and they stay calm.' },
      { h: 'Maintenance' },
      { p: 'Maintenance has its own page now, under Company. Pay rates for the maintenance team still live here, because they gate automatic check scheduling.' },
      { h: 'Corporate Overhead' },
      { p: 'Marketing works like real advertising (adstock): brand spend builds awareness over weeks rather than boosting demand instantly, and awareness persists, then slowly fades, after spend stops. Demand reach runs from 40% for an unknown brand to 112% for a household name. Targeted campaigns at individual airports add a fast-building, fast-fading local demand lift (up to ~+10% sustained) on routes touching that airport; bigger metros cost more to saturate. Advertising is a share-of-voice battle: competitors market at their hubs and stations too, which dilutes your campaigns, drags demand at contested airports, and can escalate, invade a fortress carrier\'s hub with a big campaign and expect a counter-blitz.' },
    ],
  },
  {
    id: 'maintenance',
    icon: '\uD83D\uDD27',
    title: 'Maintenance & Jet Bases',
    blurb: 'Keeping the fleet airworthy',
    blocks: [
      { p: 'Maintenance is three costs pulling in different directions: the routine upkeep you choose to fund, the heavy checks the calendar forces on you, and the breakdowns you cannot predict. The Maintenance page under Company shows all three in one place.' },
      { h: 'Line maintenance' },
      { p: 'The **maintenance budget** covers day-to-day upkeep, parts and components. Higher spending keeps aircraft reliable and slows ageing; cutting it saves money now but raises breakdown risk and wears airframes out faster.' },
      { h: 'Heavy checks' },
      { p: 'Every airframe is due a **C check** roughly every 4,500 block hours or two years, and a **D check** every 24,000 hours or six years. A D check also resets the C clock and knocks years off the airframe\u2019s effective age. Miss the grace window and the regulator grounds the aircraft itself: longer downtime, 50% more cost, and a reputation hit. Pay the maintenance team at least 1.30\u00d7 market **and** set the budget to 1.30\u00d7 and due checks book themselves.' },
      { h: 'Breakdowns cost money' },
      { p: 'An unscheduled mechanical failure carries a **repair bill**, not just downtime, and the bill climbs steeply with the airframe\u2019s age: an old jet costs several times what a new one does to fix. If a repair would cost more than the aircraft is worth, it is **written off** instead \u2014 hull insurance pays out on owned metal, and the aircraft leaves your fleet.' },
      { h: 'Jet bases' },
      { p: 'You can build your own maintenance infrastructure. A **jet base** sits at one airport and is certified for specific aircraft **families**. Three levels: a **Line Station** handles breakdowns, a **Maintenance Base** brings C checks in-house, and a **Heavy MRO** does D checks too.' },
      { p: 'A base helps an aircraft only when all three of these are true: it is certified for that aircraft\u2019s family, it sits on an airport that aircraft\u2019s routes touch, and it still has a **shop slot** free that week. Everything that overflows goes to a third party at full price and full downtime.' },
      { p: 'Bases need **gates** at their airport, and the hangar occupies them \u2014 those gates stop being available for flying. At a congested airport that is a real trade.' },
      { warn: 'A new base opens at 60% effectiveness and takes about six months to reach full strength. Building one the week your fleet starts falling apart is too late.' },
      { h: 'Outsourced contracts' },
      { p: 'Every aircraft family you operate carries a fixed weekly **MRO contract**, whatever the fleet size \u2014 which is why flying nine families is so much more expensive than flying two. A certified base does that work in-house and offsets most of the family\u2019s contract, up to 85% at a Heavy MRO. Concentrate a family through one base and it goes a long way toward paying for itself.' },
      { h: 'Parts pool' },
      { p: 'Each base holds a **spares inventory** you can dial from 0.5\u00d7 to 2.0\u00d7. A deeper pool ties up cash every week but gets grounded aircraft flying again sooner.' },
    ],
  },
  {
    id: 'reputation',
    icon: '⭐',
    title: 'Brand',
    blurb: 'Why travellers pick you, and your reputation',
    blocks: [
      { p: 'The **Brand** page (Company \u25b8 Brand; Service \u25b8 Brand in the map view) answers one question for each kind of traveller: on routes where they have a choice, do they pick you or a rival, and why? Business and leisure travellers each get a verdict from **Weak** to **Excellent** and the two or three things helping or hurting most. They weigh things differently: leisure travellers care most about price and are twice as swayed by targeted campaigns; business travellers care most about quality and frequency, and only they use lounges. **See all factors** shows each one and on how many of your routes you are ahead of the average rival. On a route you fly alone there is no one to beat, so those routes are left out of the verdict; there the same things decide how many people fly at all.' },
      { p: 'Your marketing budget and targeted campaigns are on the Brand page too, below the cards.' },
      { p: 'Three scores describe how travellers see your airline, each answering one question and pulling one lever:' },
      { ul: [
        '**Quality (0–100)**: how good is the product on the plane? Built from on-time performance, cabin product, fleet age (and, in era games, design age: a type loses a point a year once it has been in service 15 years, up to 20) and your earned customer rating, plus catering, space and hub bonuses per route. Wins market share against competitors and captures business travelers. See the breakdown on any route\'s detail page.',
        '**Reputation (0–100)**: how much do travellers trust the brand? Built from service, fleet freshness, network reach, staff morale and loyalty. Nudges demand on every route (±7.5%) and makes your passengers less price-sensitive.',
        '**Awareness (0–100)**: how many travellers know you exist? Built by marketing spend and passengers flown, with a lag. Gates how much of potential demand you can reach at all (40%–112%). It levels off rather than climbing forever: ~1% of your awareness above 5 fades each week, so flying alone settles you near 52 and sustained heavy brand spend settles near 83. Brand spend is judged against your size, roughly 4% of weekly revenue buys most of the gain available, so a budget that moved the needle as a startup does very little at national scale.',
      ] },
      { p: '**Passenger satisfaction** is earned, not set: each week it drifts toward the experience you actually delivered, punctuality, crew service, cabin product and catering, fleet age. It moves slowly in both directions, and your customer rating (a big slice of the quality score) comes from it. Slash service to save money and your rating erodes over the following weeks; win it back the same slow way.' },
      { p: '**Quality captures business travelers.** Business demand you can actually win scales with your quality score (roughly ±12%) even on routes you have to yourself, corporate travelers take rail, another hub, or a video call rather than a shoddy product. Against competitors, quality also dominates how the business segment splits. Quality also stretches the business fare travelers tolerate (about ±7%), so a flagship product can hold a fatter premium before demand collapses. If you sell premium cabins, quality is the engine that fills them.' },
      { p: '**The jet age (era games started from November 2026).** Once jets are flying, travellers stop wanting propellers on longer trips. From 1958 to 1965 a piston or turboprop airliner loses up to **35%** of its demand and its share on sectors over about 1,600 km, less on shorter ones, and nothing under 400 km, where props keep the short hops. Against a jet at the same fare, a prop on a long sector keeps about 40% of the travellers. If only props fly a pair, the travellers who want a jet drive, take the train or don\u2019t go. The route detail page shows the hit on any route it affects. Games started before this change keep the old rules.' },
      { p: '**Watch for service moments.** Random events can shock satisfaction directly, a catering contractor meltdown or baggage-system failure dents it; a viral crew moment or an industry service award lifts it. Shocks fade gradually over the following weeks as your delivered experience reasserts itself.' },
      { h: 'Market positioning' },
      { p: 'Where you sit on the price/quality spectrum shapes who flies you:' },
      { ul: [
        '**Premium** · high revenue per seat, profitable even at moderate load. Focus on service consistency and business-friendly routes.',
        '**Low-Cost** · volume over margin. Fill planes at low prices and minimise costs everywhere; best with high frequency and dense leisure routes.',
        '**The middle**: the hardest place to compete. If you\'re not clearly differentiated, consider committing to Premium or Low-Cost.',
      ] },
      { tip: 'Reputation is built slowly through consistent service quality, fair pricing and a loyal member base, and it pays off on every route at once.' },
    ],
  },
  {
    id: 'loyalty',
    icon: '🎟️',
    title: 'Loyalty Program',
    blurb: 'Keep passengers coming back',
    blocks: [
      { p: 'A loyalty program turns one-time flyers into repeat customers, but it\'s a long-term asset, not a quick win. Set a **weekly investment** (tiers from Basic to Elite) to enrol members over time and slowly build **program maturity**.' },
      { h: 'How it pays off' },
      { ul: [
        'Effects scale with **program strength = member penetration × maturity**. Maturity takes **~18 months of continuous funding** to max out, so a young program delivers only a fraction of its potential.',
        'Members are **less price-sensitive**: they book with you even when rivals undercut (up to ~18% sensitivity reduction with Elite caps at full strength).',
        'A strong program adds a **demand boost on hub routes** (up to +12.5% at Elite) and a **reputation bonus** (up to +8).',
        'Higher tiers raise the **effect caps**: Gold and Elite aren\'t just faster, they unlock stronger ceilings.',
      ] },
      { h: 'The cost, and the debt' },
      { p: 'Beyond the weekly investment, members **earn points on every flight** which accrue as a **points liability**: a real debt you repay over the following months as award seats. A growing program looks cheap early because redemptions lag earn; the bill arrives later. Roughly 20% of points expire unused (breakage), which is where a well-run program eventually finds its margin.' },
      { p: '**Defunding a mature program is painful**: elite members defect fast, maturity unwinds four times faster than it was built, and outstanding points must still be honoured.' },
      { tip: 'Expect the program to be a net cost for its first year or more. It pays for itself once maturity unlocks the full demand shield, commit early, budget for the long haul, and don\'t start it during a cash crunch.' },
      { h: 'City loyalty (games started from 31 October 2026)' },
      { p: 'New games replace the budget with **city loyalty**. Frequent flyers live in cities, and every airline flying there competes for them, the AI carriers included. Make your program worth joining, fly your members reliably, and don\'t cut it once they have.' },
      { ul: [
        '**One dial: generosity**, the share of the fare members earn back (3–12%). Raising it is free. **Lowering it is a devaluation**: members walk out, every city you fly shops around for 8 weeks, and reputation takes a hit for 12. You can take a raise back within 4 weeks without penalty. Points already earned keep their value either way.',
        'Your **pull on a city** is the seats you fly from it times what your program is worth there. The checklist: generosity, a **lounge members can use** in that city, a **checked bag included**, **premium cabins**, an **alliance**, **how many places you fly** from the city, **travel partners** working there (hotels and ride share count most), and being **on time**. Most travellers carry no card at all unless a program is worth it.',
        '**AI carriers run programs too.** Premium and full-service carriers are strongest at their own hubs; budget carriers barely bother. You won\'t take a fortress hub from its owner, but you can own the cities around it.',
        'Members only decide **which airline** people fly. They never add travellers to a market: on a route nobody else flies the program does nothing; where you compete, members (above all elites) choose you and shrug off a cheaper fare.',
        '**Elites** are a slice of members that grows with maturity and counts three times over. Below 80% on time they start to leave.',
        '**The status year**: every December elites requalify against the flying you kept up in their city. Cut a city\'s routes and its elites leave with them.',
        '**Status match**: when an AI carrier devalues its program, you have 3 weeks to honour its members\' status in the cities you both fly and take half of those walking out. It costs money, and they only stay if your program is the better one there.',
        'Turn on the **Loyalty** layer on the Network map to see who holds each city\'s frequent flyers.',
      ] },
    ],
  },
  {
    id: 'travelpartners',
    icon: '🛳️',
    title: 'Travel Partnerships',
    blurb: 'Cruise lines, tour operators, hotels and ride share',
    blocks: [
      { p: 'In games started from 30 October 2026, you can sign **travel partners** in **Company → Partnerships**. Each one brings extra travellers to the airports it works in, and wants something back.' },
      { ul: [
        '**Cruise lines** and **tour operators** lift **leisure** demand. Cruise lines only sail in their season (Caribbean Nov–Apr, Alaska May–Sep and so on), and lift nothing out of it.',
        '**Hotel chains** and **ride share** lift **business** demand.',
        'The lift applies to routes touching the partner\'s airports: up to +8% for one partner, and at most **+15% per segment** from all of them together. On a route you fly alone it grows the market; against a rival it wins you share.',
      ] },
      { h: 'What partners want' },
      { p: 'Every partner sets its own **targets**: passengers delivered into its airports, how many of them you serve, departures, on-time rate, route quality, a business cabin. A new partner gives you **8 weeks** to add flights, then judges you every week.' },
      { ul: [
        '**Happiness** (0–100) heads 10% of the way towards a target each week. Meet the brief exactly and it settles around **80**; beat it to push towards 100; miss badly and it sinks.',
        'Below **50** a partner promotes you less, and by **20** the lift is gone.',
        'Delighted partners (75+) add up to **+2 reputation**; frustrated ones (below 35) take up to **8 off**, more for the big names.',
        'Below **15** for **4 weeks** in a row, a partner **walks out**. It costs reputation, and that partner **won\'t work with you again for 5 years**.',
      ] },
      { h: 'Contracts and renewal' },
      { p: 'Every contract runs **2 years**, paid as two yearly instalments. Renewal opens 8 weeks before the end and is priced by happiness: **delighted** partners renew at 40% off on the same terms, **content** ones at 15% off, **frustrated** ones charge 35% more and raise their targets. Below 15 they **refuse**, and that counts as losing them for 5 years. Auto-renew handles it for you as long as the partner is at least lukewarm (35+).' },
      { p: 'Ending a deal early costs half of what is still unpaid and some reputation, and the partner remembers: sign again and they start at 40 happiness instead of 60.' },
      { tip: 'Pick partners whose airports you already fly to. The book shows last week\'s figures against every target and where each partner would settle, so you can see a bad fit before you sign.' },
    ],
  },
  {
    id: 'alliances',
    icon: '🤝',
    title: 'Alliances',
    blurb: 'Partner with other carriers',
    blocks: [
      { p: 'Alliances and codeshares let you earn from passengers you don\'t carry yourself by partnering with competitors.' },
      { h: 'Alliance membership' },
      { p: 'Joining an alliance costs an **initiation fee** plus **weekly dues**, and connects you to a network of partner carriers, extending your reach and reputation.' },
      { h: 'Bilateral codeshare agreements' },
      { p: 'You can also strike **codeshare agreements** directly with individual competitors. Each agreement has a weekly fee scaled to the partner\'s tier, and earns **interline revenue** from shared traffic across the airports you both serve.' },
      { tip: 'Your in-flight product score matters to partners, upgrade seat and service quality in Fleet → Configure to make yourself a more attractive ally.' },
    ],
  },
  {
    id: 'news',
    icon: '\ud83d\udcf0',
    title: 'News',
    blurb: 'Your world\'s story, kept',
    blocks: [
      { p: 'The **News** tab is the running record of your world. The Weekly Debrief tells you what happened *this* week and then moves on; News keeps it, so you can go back and find when a fare war actually started, or what the board paid you for an objective.' },
      { h: 'What shows up' },
      { ul: [
        '**World** \u00b7 economy events starting and ending: fuel spikes, recessions, regional demand shocks.',
        '**Competitors** \u00b7 everything the other airlines do. Fare wars opening and ending, marketing blitzes, second hubs, route launches and withdrawals, quality investment, distress, mergers, failures and new entrants.',
        '**Fleet** \u00b7 aircraft arriving, heavy checks finishing, unplanned groundings and mechanical faults.',
        '**Company** \u00b7 board objectives completed, and your best trading week so far.',
      ] },
      { h: 'It groups the busy stuff' },
      { p: 'In a healthy market several carriers launch routes every week, usually one each. Listed individually they would bury everything else, so a week\'s launches (and withdrawals, and capacity matches) collapse into a single line you can open for the full list. Anything rare \u2014 a fare war, a merger, an airline failing \u2014 always gets its own line.' },
      { h: 'Two filters' },
      { ul: [
        '**Big moves only** \u00b7 fare wars, mergers, failures, new entrants, world events, objectives, unplanned groundings, and any competitor move on a route you fly.',
        '**Near my network** \u00b7 only what touches an airport you serve or a city pair you fly. A rival opening a route into your hub is promoted automatically, filter or not.',
      ] },
      { tip: 'A competitor launching on one of your pairs is the single most useful thing on this page. If you check one filter, check that one.' },
      { h: 'How far back it goes' },
      { p: 'Your save keeps the most recent 250 items, which works out at roughly **two game years** of ordinary weeks. News begins accumulating from the first week you play after this update; earlier history was never recorded and cannot be recovered.' },
    ],
  },
  {
    id: 'competition',
    icon: '⚔️',
    title: 'Competition',
    blurb: 'Track rivals and acquire them',
    blocks: [
      { p: 'The Competition tab is your view of the rest of the industry, a leaderboard of competitors with their cash, fleet size and quality scores, plus their route networks.' },
      { h: 'Living rivals' },
      { p: 'Every rival runs its own airline. Each has a **personality**: Aggressive carriers attack busy routes (including yours), Copycats follow you onto proven markets, Fortress carriers defend their home hub, Niche players hunt under-served pairs, and Expansionists grow fast and thin. They open routes where they see profit, add capacity when you out-schedule them, cut routes that keep losing money, and react to your fares every week.' },
      { h: 'How rivals choose (new games)' },
      { ul: [
        '**They look before they launch.** A rival costs a route on its own books first: the aircraft, the schedule, and who already flies the pair. A route that would lose money is not opened.',
        '**Aircraft that suit the route.** A thin short route gets a regional aircraft, a busy one a big narrow-body, a dense long-haul route a wide-body. Rivals order types that are still being built, and each leans towards Airbus or Boeing.',
        '**They stay at home.** A rival bases aircraft in its own country, and every route it opens has one end there. European carriers treat the single market as home.',
        '**Fares move.** A route that keeps selling out is priced up before flights are added, further where the rival has the pair to itself. A soft route is priced down.',
        '**They feel you.** On a pair you share, a rival\'s passengers depend on what each of you offers: departures, fare and quality. Out-fly or undercut a rival and its income on that route falls. Sell out, and it picks up the passengers you turn away.',
        '**Regional airports.** Rivals now serve the regional airports of their home market as well as the big ones.',
        '**Old fleets cost money.** Rival aircraft age, and maintenance climbs with age. A healthy rival replaces a fleet at around 14 years. One that cannot afford to keeps paying more each year.',
      ] },
      { p: 'Games started before this update keep the rivals they started with.' },
      { h: 'Rival connections' },
      { p: 'Rivals hub too. A carrier with a hub at Frankfurt and flights to New York and Amsterdam sells **New York–Amsterdam via Frankfurt** — one itinerary, two of its flights — and it competes on that pair even though it never flies it nonstop. Rival connections go through the same demand model as everything else: a connection is penalised for the stop, priced as the sum of its two legs, and limited to the seats the rival protects for connecting passengers, so you beat it on fare, frequency and quality. Routings that backtrack (more than 1.5× the nonstop distance) are never sold. Your own connections over your hubs face rival connections the same way. The contested-route card shows each rival routing as its own **via HUB** column.' },
      { h: 'Head-to-head' },
      { p: 'On routes you both fly, you can see **contested-route** comparisons: who has the better price, quality and market share. Use this to decide where to attack and where to retreat. If a rival out-scores you on quality, consider upgrading your cabins. Remember that every carrier on a city pair splits its passenger pool, crowded lanes are thin for everyone.' },
      { h: 'Fare wars' },
      { p: 'Undercut an Aggressive carrier, or invade a Fortress carrier\'s hub · and it may declare a **fare war**: for weeks it prices below cost on the contested route, tracking your fare down at a deep undercut. Wars end in a truce, or early if the attacker runs out of cash. You can fight through it, match down, or retreat.' },
      { h: 'A shifting field' },
      { p: 'Quality scores are not fixed: profitable rivals **invest in cabins and service** (up to what their business model supports), while distressed ones cut standards. Successful carriers also open a **second hub** mid-game, and airlines **join alliances** over time, allied carriers look better to passengers and rescue struggling members. Your own alliance\'s partner benefits track live membership.' },
      { h: 'Boom, bust and consolidation' },
      { p: 'Rivals that overreach bleed cash. A struggling carrier enters a **fire sale** (buy it at a discount instead of a premium), and prolonged distress ends in **bankruptcy**. Strong airlines sometimes acquire weak ones, and brand-new startups appear mid-game to fill the gaps.' },
      { p: 'In new games an established rival gets a second chance. The first time it fails it **restructures**: it drops its loss-making routes, its debts are written down and its costs are cut for three years. A second failure closes it, and its aircraft go on a **liquidation sale** at the top of the Competition tab for eight weeks. Each is sold at its book value, owned outright, and joins your fleet the week you buy it, with no wait for a delivery slot.' },
      { h: 'Acquisitions' },
      { p: 'As you grow and rivals weaken, you can **acquire** competitors. The **Acquisition Summary** previews the cost and the fleet and gates that would transfer to you. Buying out a competitor folds their network into yours.' },
      { p: 'The price is whichever is higher: their **market cap plus a 25% premium**, or their **break-up value** — the cash in their bank plus what their aircraft would fetch if you sold them. A carrier that is losing money can be worth less as a business than the jets it owns, and no board sells below the value of the metal. What a takeover gets you cheaply is the **network**: the routes, gates and slots come with the deal.' },
      { warn: 'You win when no rival remains standing, acquire them, or outlast them as they collapse. Each purchase is a big cash outlay, so make sure a takeover strengthens you rather than overextending your balance sheet.' },
    ],
  },
  {
    id: 'finance',
    icon: '💰',
    title: 'Finance',
    blurb: 'P&L, loans and key ratios',
    blocks: [
      { p: 'Finance is your full profit-and-loss view: weekly revenue (including connecting feed and cargo), every cost line, and headline metrics like **RASK**, **yield** and your **break-even load factor**: the load factor needed to cover all costs at your current fare mix.' },
      { h: 'Loans' },
      { ul: [
        'Three unsecured loans (13, 26 and 52 weeks) are available from day one. A new airline can borrow up to **$20M in total** across them ($5M of it short-term, $10M medium-term); the headline amounts are a combined ceiling, not three separate allowances. Higher weekly revenue raises the ceiling (up to 16× weekly revenue in all).',
        '**Aircraft Finance** is an 8-year loan secured on aircraft you own, advanced at 70% of their book value. It is the cheapest money in the game and the way to buy rather than lease.',
        '**Interest rates reflect your credit rating**: a healthier airline borrows more cheaply.',
        'Loan payments are **deducted automatically each week** before your cash updates, split into deductible interest and principal.',
        '**Early repayment** incurs a 2% penalty on the remaining principal.',
      ] },
      { h: 'Key ratios' },
      { p: 'The leverage ratio counts loans plus capitalised lease commitments, so it reflects your true obligations. Keep an eye on it, over-leveraging is the most common road to bankruptcy.' },
      { warn: 'Remember the two failure conditions: missing 3 loan payments, or 6 consecutive cash-negative weeks. Borrow to invest in growth that pays back, not to plug a structural loss.' },
    ],
  },
  {
    id: 'cargo',
    icon: '📦',
    title: 'Cargo & Freight',
    blurb: 'Earn from freight lanes',
    blocks: [
      { p: 'Beyond passengers, you can run dedicated **freight lanes** using freighter aircraft. Switch the Route Planner into freight mode to model a lane: pick origin and destination, choose a freighter type, and review the estimated freight economics before committing.' },
      { p: 'In newer games your **passenger flights carry belly cargo** as well (see Newer Game Rules). It needs no freighter and no extra route: it is booked on the passenger route, priced by that route\'s belly rate, and shown as its own line in Finance.' },
      { p: 'Cargo revenue shows up as its own line in Finance, so you can see exactly how much your freight operation contributes. It can diversify income and make use of routes where passenger demand alone is thin.' },
    ],
  },
  {
    id: 'objectives',
    icon: '🎯',
    title: 'Objectives & Progress',
    blurb: 'Goals that guide your growth',
    blocks: [
      { p: 'The game tracks **board objectives** that reward natural milestones as you grow. They\'re a useful checklist of what a healthy, expanding airline looks like.' },
      { p: 'Examples include: launch your first route (First Departure), achieve a profitable week (In the Black), operate 3+ then 10+ aircraft, serve 4+ airports and 5+ city pairs, string together profitable weeks, hit weekly revenue milestones ($500K, $1M, $2M), reach a 15%+ operating margin, and serve airports in 3+ countries (Going Global).' },
      { tip: 'Use objectives as soft goals, not a strict order. Chase the ones that fit your strategy and they\'ll fall into place as you expand.' },
    ],
  },
  {
    id: 'tips',
    icon: '💡',
    title: 'Tips & Survival',
    blurb: 'Stay solvent, grow smart',
    blocks: [
      { h: 'Cash discipline' },
      { ul: [
        'Always keep a buffer. Fuel spikes and random events can swing a profitable week into a loss.',
        'Idle aircraft and empty routes bleed cash, cut or fix them quickly.',
        'Borrow to fund growth that pays back, never to cover a route that structurally loses money.',
      ] },
      { h: 'Grow deliberately' },
      { ul: [
        'Right-size aircraft to routes; an over-large plane flies half-empty, a too-small one turns away demand.',
        'Build hub density before chasing far-flung routes, connections multiply the value of what you already fly.',
        'Differentiate clearly (Premium or Low-Cost). The undifferentiated middle is the toughest place to make money.',
      ] },
      { h: 'Read the market' },
      { ul: [
        'Check **Company ▸ Competition** before opening a contested route, undercutting a stronger rival can be a losing battle.',
        'Reputation and loyalty are slow to build but pay off everywhere; invest in them steadily, not in panic.',
      ] },
      { h: 'Keyboard shortcuts' },
      { ul: [
        '**Number keys** open the main pages, numbered left to right as they appear on screen. In the map view: **1** Dashboard, **2**–**8** the bar along the bottom (Search, Network, Fleet and so on), **9** Guide, **0** Settings. In the classic layout: **1**, **2**, **3** … the menu bar, and **0** the pop-up alert settings.',
        'Press a group\'s number again to move to its next page: in the map view **3**, **3**, **3** steps through Routes, Charters and Gates.',
        '**B** goes back to the previous screen, the same as the **← Back** button (at the left of the menu bar in the classic layout, at the top left of an open page in the map view). Press it again to keep going back.',
        '**Esc** closes the open page and goes back to the map (map view). **Delete** clears every pop-up.',
        'Keys do nothing while you are typing in a box or while a dialog is open.',
      ] },
      { tip: 'You can reopen the quick tutorial any time with the ? button in the top bar. This wiki is here whenever you need the detail.' },
    ],
  },
];

// ─── Inline **bold** renderer ───────────────────────────────────────────────────
function renderInline(text) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i} style={{ color: 'var(--text)', fontWeight: 700 }}>{part.slice(2, -2)}</strong>;
    }
    return <span key={i}>{part}</span>;
  });
}

function Block({ block }) {
  if (block.h) {
    return (
      <h3 style={{
        fontSize: 15, fontWeight: 700, color: 'var(--text)',
        margin: '22px 0 8px', letterSpacing: '0.01em',
      }}>{block.h}</h3>
    );
  }
  if (block.p) {
    return (
      <p style={{ fontSize: 14, lineHeight: 1.75, color: 'var(--text-muted)', margin: '0 0 12px' }}>
        {renderInline(block.p)}
      </p>
    );
  }
  if (block.ul) {
    return (
      <ul style={{ margin: '0 0 14px', paddingLeft: 0, listStyle: 'none' }}>
        {block.ul.map((item, i) => (
          <li key={i} style={{
            position: 'relative', paddingLeft: 20, marginBottom: 8,
            fontSize: 14, lineHeight: 1.7, color: 'var(--text-muted)',
          }}>
            <span style={{ position: 'absolute', left: 2, top: 1, color: 'var(--accent)' }}>›</span>
            {renderInline(item)}
          </li>
        ))}
      </ul>
    );
  }
  if (block.steps) {
    return (
      <ol style={{ margin: '0 0 14px', paddingLeft: 0, listStyle: 'none', counterReset: 'wiki-step' }}>
        {block.steps.map((item, i) => (
          <li key={i} style={{
            position: 'relative', paddingLeft: 34, marginBottom: 10,
            fontSize: 14, lineHeight: 1.7, color: 'var(--text-muted)',
          }}>
            <span style={{
              position: 'absolute', left: 0, top: 0,
              width: 22, height: 22, borderRadius: '50%',
              background: 'var(--accent-dim)', color: 'var(--accent)',
              border: '1px solid var(--accent)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 12, fontWeight: 700,
            }}>{i + 1}</span>
            {renderInline(item)}
          </li>
        ))}
      </ol>
    );
  }
  if (block.tip) {
    return (
      <div style={{
        display: 'flex', gap: 10, padding: '12px 14px', margin: '0 0 14px',
        background: 'var(--accent-dim)', border: '1px solid var(--accent)',
        borderRadius: 10,
      }}>
        <span style={{ fontSize: 15, lineHeight: 1.4 }}><Glyph e="💡" /></span>
        <span style={{ fontSize: 13.5, lineHeight: 1.65, color: 'var(--text)' }}>{renderInline(block.tip)}</span>
      </div>
    );
  }
  if (block.warn) {
    return (
      <div style={{
        display: 'flex', gap: 10, padding: '12px 14px', margin: '0 0 14px',
        background: 'rgba(255,93,108,0.10)', border: '1px solid var(--red)',
        borderRadius: 10,
      }}>
        <span style={{ fontSize: 15, lineHeight: 1.4 }}><Glyph e="⚠️" /></span>
        <span style={{ fontSize: 13.5, lineHeight: 1.65, color: 'var(--text)' }}>{renderInline(block.warn)}</span>
      </div>
    );
  }
  return null;
}

export default function Wiki() {
  const [activeId, setActiveId] = useState(WIKI[0].id);
  const [query, setQuery] = useState('');
  // Phones: one column, with the topic list folded behind a toggle so the
  // article isn't pushed below ~40 topic buttons.
  const isMobile = useIsMobile();
  const [tocOpen, setTocOpen] = useState(false);
  const articleRef = useRef(null);
  const pickTopic = (id) => {
    setActiveId(id);
    if (isMobile) {
      setTocOpen(false);
      requestAnimationFrame(() => articleRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return WIKI;
    return WIKI.filter(s => {
      if (s.title.toLowerCase().includes(q) || s.blurb.toLowerCase().includes(q)) return true;
      return s.blocks.some(b => {
        const text = b.p || b.h || b.tip || b.warn || (b.ul || b.steps || []).join(' ') || '';
        return text.toLowerCase().includes(q);
      });
    });
  }, [query]);

  // Keep the active section valid as the filter narrows results.
  const active = filtered.find(s => s.id === activeId) || filtered[0];

  return (
    <div className="page-content">
      <h2 className="page-title">Help & Wiki</h2>
      <p style={{ fontSize: 14, color: 'var(--text-muted)', margin: '0 0 18px', lineHeight: 1.6 }}>
        Detailed how-to guides for every part of the game. Pick a topic, or search to jump to what you need.
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : '240px 1fr', gap: isMobile ? 12 : 18, alignItems: 'start' }}>
        {/* ── Table of contents ── */}
        <div className="card" style={{ padding: 12, position: isMobile ? 'static' : 'sticky', top: 12 }}>
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search the wiki…"
            style={{
              width: '100%', boxSizing: 'border-box', marginBottom: 10,
              padding: '8px 10px', fontSize: isMobile ? 16 : 13,
              background: 'var(--surface2)', color: 'var(--text)',
              border: '1px solid var(--border)', borderRadius: 8, outline: 'none',
            }}
          />
          {isMobile && !query && (
            <button
              type="button"
              onClick={() => setTocOpen(o => !o)}
              aria-expanded={tocOpen}
              style={{
                display: 'flex', alignItems: 'center', gap: 9, width: '100%', minHeight: 44,
                textAlign: 'left', cursor: 'pointer', padding: '8px 10px', borderRadius: 8,
                border: '1px solid var(--border)', background: 'var(--surface2)',
                color: 'var(--text)', fontSize: 14, fontWeight: 600,
              }}
            >
              <span style={{ color: 'var(--text-dim)', fontWeight: 500 }}>Topic:</span>
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{active?.title}</span>
              <span aria-hidden="true" style={{ color: 'var(--text-dim)' }}>{tocOpen ? '▴' : '▾'}</span>
            </button>
          )}
          {(!isMobile || tocOpen || query) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: isMobile && !query ? 8 : 0 }}>
            {filtered.length === 0 && (
              <div style={{ fontSize: 13, color: 'var(--text-dim)', padding: '8px 6px' }}>
                No topics match “{query}”.
              </div>
            )}
            {filtered.map(s => {
              const isActive = active && s.id === active.id;
              return (
                <button
                  key={s.id}
                  onClick={() => pickTopic(s.id)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 9, width: '100%',
                    minHeight: isMobile ? 40 : undefined,
                    textAlign: 'left', cursor: 'pointer',
                    padding: '8px 10px', borderRadius: 8,
                    border: '1px solid', borderColor: isActive ? 'var(--accent)' : 'transparent',
                    background: isActive ? 'var(--accent-dim)' : 'transparent',
                    color: isActive ? 'var(--text)' : 'var(--text-muted)',
                    fontSize: 13, fontWeight: isActive ? 600 : 500,
                    transition: 'background 0.15s, color 0.15s',
                  }}
                >
                  <span style={{ flexShrink: 0, display: 'inline-flex' }}><Glyph e={s.icon} size={15} /></span>
                  <span>{s.title}</span>
                </button>
              );
            })}
          </div>
          )}
        </div>

        {/* ── Content pane ── */}
        <div ref={articleRef} className="card" style={{ padding: isMobile ? '18px 16px' : '24px 28px', minHeight: 400, minWidth: 0, scrollMarginTop: 12 }}>
          {active && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
                <span style={{ lineHeight: 1, display: 'inline-flex', color: 'var(--accent)' }}><Glyph e={active.icon} size={28} /></span>
                <div>
                  <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text)', lineHeight: 1.2 }}>
                    {active.title}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-dim)', marginTop: 2 }}>{active.blurb}</div>
                </div>
              </div>
              <div style={{ height: 1, background: 'var(--border)', margin: '16px 0 20px' }} />
              {active.blocks.map((b, i) => <Block key={i} block={b} />)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
