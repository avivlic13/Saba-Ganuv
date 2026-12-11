# Ezra – Final project presentation: speaker notes

Live, editable deck (Claude Slides): https://claude.ai/artifact/Mzcs65n935AEGV5GmwQXHM


## 1. Ezra

Hi, we’re Aviv, Nitai, Yaniv and Kirill. Our venture is Ezra: a patient helper on the phone that lets older adults solve everyday tech problems on their own, one step at a time, and check whether a message is a scam before they tap. The screen on the right is from our working prototype.

## 2. Older Israelis are online, but not independent

The unmet need: older adults in Israel have mostly got online, but many still can’t use what’s online on their own. According to the CBS 2025 Social Survey, 74% of Israelis aged 65 and over use the internet, up from 49% in 2015. But only 48% of all 65+ bank online and only 36% use government services online. That gap between “online” and “independent” is our problem.

Who has it: 1.3 million Israelis aged 65+, 13.3% of the population (CBS, 2025). About a quarter of them report medium or weak Hebrew reading, or none, so Hebrew-only help doesn’t reach them.

How it affects them: each stuck moment means calling the kids and waiting, giving up on the service, or asking someone they don’t know, which is exactly the opening scammers use (next slide).

## 3. The gap is where scammers find them

Evidence that the problem is big and growing.

Israel: police opened about 2,639 elder-fraud cases in 2024 versus about 2,082 the year before, a 27% rise, and the real number is higher because many victims are embarrassed to report. The Bank of Israel’s banking supervision says scammers target people with low digital familiarity and have started using AI to clone voices.

Abroad, the same trend: Americans aged 60+ reported $4.9 billion lost to fraud in 2024, 43% more than in 2023 (FBI Internet Crime Report). Tech-support scams were the most common fraud type reported by people over 60 in 2023.

And the root cause, dependence: in a Pew survey, about three-quarters of Americans 65+ (48% very well, 25% somewhat) said they usually need someone else to set up or show them a new device.

Our own validation: [add our interviews/survey here if we run them, e.g. “we spoke with __ seniors and __ adult children”].

## 4. Ezra: a patient helper in your pocket

Our solution is Ezra, an app that turns any tech problem into short, patient steps.

How it works:
1. Ask your way: choose a topic (phone, health fund, bank, National Insurance, scams), or just say or type the problem. You can photograph the screen and Ezra looks at it.
2. One step at a time: Ezra gives one instruction per screen, in big text, and can read it aloud. If something doesn’t work, “I am stuck” offers: explain it another way, take a photo of what I see now, I pressed and nothing happened, or start again.
3. Check before you tap: paste or photograph a message and get red, yellow or green, with the reasons and what to do now.

How it solves the problem: the senior does the task themselves, so they gain independence instead of depending on a relative, and they get a safe second opinion before acting on a suspicious message. The screen on the right is from our prototype.

## 5. From “help!” to “I did it” in three moves

A walk through the prototype.

Step 1: the home screen offers five everyday topics: real or a scam, my phone, health fund, bank and payments, National Insurance and rights. Or the user simply speaks, types, or takes a photo of the screen.

Step 2: an AI vision model reads the question and the photo and writes a short plan. The app checks each step before showing it and phrases it in fixed, simple wording, so the senior never gets a wall of text. In our TV prototype the same loop checks, after every press, what actually changed on screen.

Step 3: for a suspicious message the answer is a traffic light (red, yellow, green), the reasons and what to do now. The example on screen is the common “your parcel is delayed, pay ₪4.90” SMS. Every solved problem is saved on the phone (without the photos) so the user can repeat it alone next time.

Demo option: open the prototype file (prototype/index.html in our repo) and show the “Suspicious message” and “Bigger text” examples, which work without AI.

## 6. Built for older adults, not adapted for them

What is distinctive about Ezra compared with what exists today:

1. Patient by design: one instruction per screen and a dedicated “I am stuck” path, instead of a long answer that assumes the user can follow it.
2. Sees what you see: the user photographs the screen, so they don’t need the vocabulary to describe the problem.
3. Scam check built in: the same app that helps with WhatsApp also says whether a message is a scam and what to do.
4. Speaks their language: Hebrew, Arabic, Russian and English. That matters in Israel, where a large share of older adults are Russian or Arabic speakers and about a quarter read Hebrew poorly.
5. Safe by design: Ezra only explains. It never asks for passwords, codes or card numbers and never acts on the user’s behalf, which also makes it hard for scammers to impersonate.
6. Next step, Ezra for TV: a second prototype in our repo guides the user through TV menus (subtitles, menu language, YouTube) one remote press at a time, checking the screen with the camera after each press.

## 7. Israel first: older adults online, and their families

Market definition: Israelis aged 65+ who use the internet, and the adult children who pay to help them. Organisations that serve these seniors (health funds, banks, municipalities) are a second, B2B channel.

Sizing (our calculations from CBS data):
• TAM: 1.3M Israelis 65+ × 74% who use the internet = about 962,000 people. At ₪348 a year (₪29/month) that’s about ₪335M a year.
• SAM: those online but not yet doing things online alone. Proxy: 74% online minus 48% who bank online = 26% of 1.3M ≈ 338,000 people ≈ ₪118M a year.
• SOM: our model reaches about 2,600 paying families and 25,000 B2B seats by month 36, about 27,600 seniors or 2.9% of online 65+, with a revenue run-rate of about ₪3.3M a year.

The SOM uses lower B2B seat prices (₪8 a month), which is why it is not simply 28k × ₪348.

Beyond Israel, the same product works in any country with an ageing, multilingual population; Russian and Arabic are already in the prototype.

## 8. A growing market, and a faster-growing problem

Growth information (CAGR = compound annual growth rate, which we calculated from each source’s start and end values):

• Israel’s 65+ population: 1.3M (13.3%) in 2025, projected by the CBS to exceed 2 million by 2045. (2.0 / 1.3)^(1/20) − 1 ≈ 2.2% a year. Within it, the share aged 75+ rises from 46% to 51%, and those are the people who need help most.
• Spending on technology by adults 50+: about $94.5B in 2025, projected to reach $120B by 2030 (AARP and CTA’s AgeTech Collaborative). (120 / 94.5)^(1/5) − 1 ≈ 4.9% a year. Narrower AgeTech market reports give higher growth rates, but we use the more conservative figure.
• Also: the share of Israelis 65+ online rose from 49% in 2015 to 74% in 2025 (CBS), so our reachable pool grows faster than the population.
• The problem: reported fraud losses of Americans 60+ grew from about $600M in 2020 to $2.4B in 2024 (FTC). 4^(1/4) − 1 ≈ 41% a year.

What it means for Ezra: a steady, predictable user base, and a pain that is getting worse quickly, which justifies paying for prevention.

## 9. One user, one buyer

Primary target audience: Israelis aged 65 to 85 who already own a smartphone and use WhatsApp, but still need help with apps and services, especially speakers of Russian, Arabic and Hebrew. The paying customer is usually their adult child, aged 40 to 60.

Representative customer (an illustrative persona, not a real person):
Miriam, 76, from Ashdod. Widowed, immigrated from Kharkiv in 1991, reads Russian better than Hebrew. She has an Android phone and uses WhatsApp and her health-fund app, with her grandson’s help. Last month she got an SMS about a “delayed parcel” and almost paid. She wants to manage on her own and not feel like a burden.

Buyer: Dana, 47, her daughter, in Tel Aviv. Works full time and gets about three “how do I…?” calls a week. She discovers Ezra through the health-fund newsletter or a Facebook ad for adult children, and pays ₪29 a month: less than one visit from a technician.

How Ezra meets their needs: Miriam gets help in her own language, at her pace, plus a scam check. Dana saves time and worry. [Replace or support with our own interview quotes.]

## 10. How seniors get help today

Direct competitors and the alternatives seniors use today.

• Family and grandchildren: the default. Free in money, but it costs their time, depends on their patience, and isn’t there at 9 p.m. when the message arrives.
• Remote computer technician: about ₪200–250 per hour in Israel (Midrag). They fix the problem for you, so you don’t learn, and it’s by appointment.
• Telecom support (Partner, Bezeq): free for customers. Partner even lets customers show the fault to an AI agent through the phone camera, but only for its own TV, internet and cellular services.
• Bitdefender Scamio: a free AI scam checker on the web and WhatsApp. Strong on scams, but it doesn’t teach you to use your phone or services.
• GrandPad (US): a simplified tablet for seniors with family administration, about $40–65 a month plus the device. Not available in Hebrew in Israel as far as we know [verify].
• General AI chatbots (ChatGPT, Gemini): powerful and cheap, but they answer in long text and assume the user knows what to ask.

Ezra combines what the others do separately: a guide built for seniors, step-by-step help, a scam check and availability at any hour, at a price below one technician visit.

## 11. Where we win, and where others are stronger

Our relative advantage: Ezra is the only option we found that puts patient step-by-step guidance and a scam check in one product built for older adults, natively in Hebrew, Arabic and Russian. It teaches rather than fixes, so the senior becomes more independent over time, and a month of Ezra costs less than one hour of a remote technician.

Where competitors are stronger, honestly:
• Family has trust and a human touch. Ezra should make family help easier, not compete with it.
• Telecoms and banks already reach millions of customers and own the devices and accounts. That’s why B2B partnerships are part of our model.
• Big tech AI and security companies (Bitdefender, Google, OpenAI) have stronger models and scam databases. We build on top of such models; our edge is the senior-first experience and local language and partnerships.
• Technicians can fix hardware in person, which an app can’t.

## 12. Free for seniors, paid by families and institutions

How we create and deliver value: an app (Android, iPhone and web) that solves the senior’s problem in minutes, at any hour, in their language. The family gets peace of mind; institutions get fewer support calls and fewer fraud cases.

Who pays, for what, and how:
• Seniors: free. Scam checks and a few guided questions a month. This builds trust and makes the senior the one who recommends Ezra.
• Families: ₪29 a month family plan for one senior, paid monthly by credit card: unlimited guidance, the TV mode, and a short summary to the family of what was solved. [The family summary is planned, not yet in the prototype.]
• Institutions (health funds, banks, municipalities, senior housing): ₪8 per enrolled senior a month, annual contract. Their value: fewer calls to service centres about app use, fewer fraud losses, better adoption of their digital services. We can add their own flows (e.g. booking an appointment in their app).

Main revenue sources: family subscriptions and B2B licenses. Main costs: AI model usage (about ₪3 per active user a month in our model), salaries, marketing to adult children, cloud, support and privacy compliance.

## 13. Monthly break-even in month 21

Main figures and assumptions (our model, monthly, NIS, excluding VAT):

Revenue
• Family plan: ₪29 a month. Variable cost ₪5 (AI about ₪3, payments and support about ₪2), so each family contributes ₪24.
• B2B seat: ₪8 per enrolled senior a month. Variable cost ₪3, contribution ₪5.
• Free users cost about ₪0.50 a month each in AI.

Costs
• Fixed: ₪75,000 a month (salaries ₪50k, marketing ₪15k, cloud, tools and legal ₪10k).

Growth
• New free users: 800 a month in months 1–6, 1,500 in months 7–12, 2,500 after that; 3% of free users leave each month.
• 6% of new free users become paying families; 4% of families cancel each month.
• First B2B pilot (for example a health fund or municipality) in month 10 with 5,000 seats, then 1,000 more seats a month from month 16, capped at 25,000.

Result
• Monthly revenue first exceeds monthly costs in month 21, with about 1,630 paying families and 11,000 B2B seats.
• The largest cumulative loss is about ₪940,000 (month 20), which is the funding we need to raise (pre-seed or grants such as the Israel Innovation Authority).
• By month 36 the run-rate is about ₪275k a month in revenue against about ₪187k in costs.
• Sensitivity: without B2B, families alone would need about 3,125 paying customers just to cover the fixed costs (75,000 ÷ 24); B2B is what makes break-even reachable in under two years.

## 14. What could slow us down, and what we do about it

Main risks, their potential impact and how we manage them:

1. The AI gives a wrong instruction (high impact): the senior gets stuck or, worse, loses trust. Mitigation: our prototypes already check each step before showing it (in the TV version, a navigation checker corrects the model’s suggested press); we will build verified guides for the most common tasks; the “I am stuck” path; and Ezra never acts for the user.
2. Privacy (high impact): screenshots can contain personal or financial data, and a leak would end the venture. Mitigation: photos aren’t stored, the app tells users to cover codes and card numbers, and we design for Israel’s privacy law with legal review before launch.
3. Seniors don’t adopt the app (medium): growth is slower than planned. Mitigation: acquisition through adult children and institutions the senior already trusts; voice, large text, four languages.
4. Slow B2B sales (medium): health funds and banks have long procurement cycles, which pushes break-even later. Mitigation: start with families, run small municipal pilots, and keep a families-only path (about 3,125 paying families would cover fixed costs).
5. AI costs rise (medium): margins shrink. Mitigation: smaller models for simple steps and reuse of answers to repeat questions.
6. A big player copies us (medium). Mitigation: partner instead of competing, and move faster on the senior experience and local languages.

## 15. Four founders, one prototype already working

[Fill in each member’s full name and role: CEO, CTO, CMO or CFO.]

Suggested way to present each person: role, one relevant skill or experience, and one concrete contribution to Ezra so far (for example: built the prototype, ran the market research, built the financial model, designed the user experience).

What we already have: a working prototype of the Ezra app in four languages, and a second prototype that guides a user through TV menus with the phone camera.

Expertise the team still needs:
• A gerontology or UX researcher who works with older adults, to test with real users.
• B2B sales experience with health funds, banks and municipalities.
• An advisor on fraud prevention or cyber security.

## 16. Questions?

Thank you for listening. To sum up: older adults are online but not independent, scammers exploit that gap, and Ezra closes it with patient, step-by-step help and a scam check, in their own language. Families and institutions pay; seniors use it free. We expect monthly break-even around month 21.

We’d be happy to take questions, or to show the prototype live.
