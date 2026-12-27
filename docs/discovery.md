# Discovery note

## The problem

About 18% of cash-on-delivery parcels fail on the first try. A 40-person desk phones those customers from a spreadsheet and gets through to about 35%, usually after the parcel is already on its way back. Each return costs the brand ₹150 to ₹200, and brands are leaving because of it.

I went through the 2,000 failed deliveries in the pilot pack. Only 13% were refused. The rest wanted a different time (14%), weren't reachable (38%), had an address problem (23%) or didn't have cash (12%). Most of these can be saved if someone reaches the customer quickly.

## Who it's for

| Who | What they need |
|---|---|
| The customer | Fix it in a message or two, in their own language |
| Fatima's desk | See every chat, deal only with the hard ones, take over anytime |
| Ritu, ops head | How many were rescued, what each one cost, no double bookings |
| Karan, TMS | Stay under 30 requests a minute and never repeat a write |
| The brand | Fewer returns, and nobody promising discounts |

## Today and in the pilot

| Step | Today | Pilot |
|---|---|---|
| Spot the failure | Spreadsheet | Polled from the TMS, plus the webhook |
| Reach the customer | Phone call, 35% answer | Chat, within 30 minutes |
| Agree a fix | Handwritten notes | Repeated back and confirmed |
| Tell the courier | Typed into the TMS | Saved once, then checked |
| No answer | Call again | One reminder, then the desk |

## How we'll know it works

| Measure | Now | In 4 weeks |
|---|---|---|
| RTO rate on pilot brands | 31% | Below 24% |
| Re-attempts that get delivered | Measure in week 1 | Above 70% |
| Median time to resolve | Measure in week 1 | Under 2 hours |
| Cost per rescue | Not tracked | Under ₹10 |
| Double bookings, or messages after STOP | Not tracked | 0 |

"Rescued" in our console means the customer agreed a fix and the TMS saved it. It doesn't prove the parcel arrived. To claim a lower RTO rate, we'd keep a group of shipments on the old process and compare.

## In scope

Chat in four languages, new slots, address fixes with a pincode check, switching to prepaid, returns, opt-outs, one reminder, the ops console and brand settings.

## Left out

- **Real WhatsApp.** Template approval won't fit in five days. I built a web chat that can be swapped.
- **Real phone calls.** The voice call runs in the browser.
- **Refunds and complaints.** These go to the desk.
- **Predicting failures.** Fix the ones we have first.

## Choices I made

- **Rules first, LLM second.** Rules are quick, cheap and keep addresses in-house. They miss slang, so an LLM reads what they can't.
- **Always confirm.** One extra message costs far less than a wrong delivery.
- **Insults aren't refusals.** We apologise, stop, and flag the desk. We don't return the parcel.

## Risks

| What could go wrong | What we do |
|---|---|
| The TMS saves a write but loses the reply | Retry with the same key, then look the shipment up |
| We misread someone | Confirm first; hand over after three unclear replies |
| Customer data leaks | No addresses to the LLM; names, phones and pincodes masked |
| People feel spammed | One reminder, and STOP is permanent |
| Someone redirects a parcel | Not solved yet. Watch for city changes on costly orders |

## Market check

Vendors put COD returns in India at 30 to 40% ([Base.com](https://www.base.com/en-IN/blog/india-ecommerce-benchmarks-2026-how-brands-reduce-rto-in-india-and-hit-accuracy-sla-targets)), close to Dellivery's 31%. A WhatsApp utility message costs about ₹0.115 plus GST, and they're no longer free inside the 24-hour window ([AiSensy](https://m.aisensy.com/blog/whatsapp-pricing-update-october-2026/)), so we count the cost of every message.
