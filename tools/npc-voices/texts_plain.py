"""What is typed to you: who types it, why, and the slots the city fills in (docs/179). scenes.py asks for them, compose.py puts them in."""
WHO = {
    "lawyer": "a defense lawyer with forty other clients, typing with one thumb between hearings. Small letters, no apostrophes, hardly any commas. Tired, straight, not unkind",
    "boss": "the manager of a shop, typing in the back with the delivery at the door. Small letters, few apostrophes. Short with everybody",
    "driver": "a cab driver, typing at a red light. Small letters. As few words as it takes",
    "landlord": "a landlord, who's asked before. Small letters mostly. Doesn't trust this tenant",
    "car_buyer": "Mateo, who buys stolen cars. Small letters, no apostrophes, quick, always worried about who can read this",
    "goods_buyer": "Fiona, who buys stolen things, from a lock-up by the park. Sixty. Proper sentences, capitals and full stops, short and cold. She doesn't chat",
}
#: kind.event: (what it is for, slots it must have, slots it may have)
WHAT = {
    "lawyer.hello": ("The first they hear from you. Who you are, what they're charged with, when it's heard and how it looks.", "lawyer charge when odds", "name title firm"),
    "lawyer.updates": ("Something small has happened in their case: the other side called, a page turned up, a witness changed her mind, nothing moved at all.", "", "charge"),
    "lawyer.day_before": ("It's tomorrow. Be there.", "when court", "name"),
    "lawyer.hour_before": ("It's in an hour. You're there already and they aren't.", "court", "name"),
    "boss.welcome": ("They've got the job. When to turn up and what to bring, or just that they've got it.", "name place title", ""),
    "boss.shift_soon": ("Their shift starts soon.", "", "name place"),
    "boss.late": ("Their shift's started and they're not there.", "", "name place"),
    "boss.promoted": ("You're moving them up, with more money.", "title pay", "name"),
    "boss.milestone": ("They've worked a lot of hours, and there's something extra in their pay.", "hours bonus", "name"),
    "boss.stepped_up": ("From today they're the one in charge of the others.", "title pay", "name"),
    "driver.coming": ("You're on the way to them.", "minutes", "name"),
    "driver.here": ("You're outside, waiting, and can't wait long.", "seconds", "name"),
    "driver.leaving": ("You're about to go without them.", "seconds", "name"),
    "driver.left": ("You went without them.", "", "name"),
    "driver.aboard": ("They've just got in and you're pulling out. You type this before you put the phone down.", "", "name"),
    "landlord.rent": ("Their rent's due today.", "", "name"),
    "car_buyer.heard": ("You've never texted them before. You've heard what car they took and you'll pay for it.", "car price", ""),
    "car_buyer.quote": ("They asked what you'd pay for the one they've got.", "car price", "state"),
    "car_buyer.want": ("You're looking for a certain car and want them to find it.", "car price", ""),
    "car_buyer.raise": ("They asked for more and you've gone up, once.", "price", ""),
    "car_buyer.hold": ("They asked for more and you won't.", "price", ""),
    "car_buyer.place": ("It's agreed. Where to bring it and when.", "spot when", ""),
    "car_buyer.wanted": ("They said they'd find you the car. You're telling them how you want it.", "", ""),
    "car_buyer.here": ("You're at the place, waiting, and they aren't there.", "spot", ""),
    "car_buyer.heat": ("There are police behind them and they're on their way to you.", "", ""),
    "car_buyer.missed": ("You waited and they never came.", "", ""),
    "car_buyer.lost": ("The police have taken the car back, so there's no deal.", "", ""),
    "car_buyer.okay": ("They said no, or not now. The price holds till tomorrow.", "", ""),
    "goods_buyer.heard": ("You've never texted them before. You've heard what they've got and you'll pay for it.", "thing price", ""),
    "goods_buyer.quote": ("They asked what you'd pay for the thing they've got.", "thing price", ""),
    "goods_buyer.want": ("You're looking for a certain thing and want them to find it.", "thing price", ""),
    "goods_buyer.raise": ("They asked for more and you've gone up, once.", "price", ""),
    "goods_buyer.hold": ("They asked for more and you won't.", "price", ""),
    "goods_buyer.place": ("It's agreed. Where to bring it, and by when.", "spot when", ""),
    "goods_buyer.wanted": ("They said they'd find you the thing. You pay when it's in your hand.", "price", ""),
    "goods_buyer.missed": ("You waited and they never came.", "", ""),
    "goods_buyer.lost": ("The police have it now, so there's no deal.", "", ""),
    "goods_buyer.okay": ("They said no, or not now. The offer stands till tomorrow.", "", ""),
}
MEANS = {"name": "their first name", "lawyer": "the lawyer's own name", "title": "a job, like shift lead (the lawyer's: public defender)", "firm": "the lawyer's firm", "charge": "what they're charged with, like petty theft", "when": "a day and time, like tomorrow at 10:30",
         "odds": "like 60 percent", "court": "which courtroom, like Department 12", "place": "the shop's name", "pay": "dollars an hour, like $22.50", "hours": "a number", "bonus": "dollars, like $80", "minutes": "a number", "seconds": "a number",
         "car": "the car, like a red pickup", "price": "dollars, like $1,400", "state": "how it is, like scratched up", "spot": "a street corner", "thing": "the thing, like a watch"}
SHOWN = ["are you up", "call me when you get this. not later. when you get this", "ok its the side door now, front ones stuck", "where are you", "forget it, i found one", "did you take the keys with you or not", "cant talk. whats it say on the box",
         "he left. come down", "nobody told me it was closed today. did you know it was closed today", "no", "i said tuesday", "that was you?? at the light??", "leave it with the guy downstairs, hes fine", "running behind. order without me"]
ASK = """Text messages. You are {who}.

You're texting somebody. {why}
{slots}
How texts between other people look (not for you to use):
{shown}

Write {n} different ones for this same moment, one a line, numbered. Each is a whole message by itself, three to eighteen words. Different people would open them differently: some just say it, some ask, some are annoyed, some are half a sentence. Nothing clever, no jokes, no comparisons, no sayings, no emoji, no names or places I haven't given you."""

#: What you can answer with one tap, and what they write back: place>Word: (what you wrote, what is so, slots it must have, may have)
BACK = {
    "lawyer.hello>Odds": ("give me the odds again", "You tell them, once more.", "odds", ""),
    "lawyer.hello>Cost": ("whats this costing me", "It costs, and it'll be on the bill.", "", ""),
    "lawyer.hello>Worried": ("should i be worried", "A bit. Mostly they need to show up.", "", ""),
    "lawyer.updates>Good": ("good or bad", "Fairly good. You don't promise anything.", "", ""),
    "lawyer.updates>Worse": ("what else", "Nothing you're going to put in a text.", "", ""),
    "lawyer.updates>Delay": ("can we push it back", "You asked. No.", "", ""),
    "lawyer.day_before>Coming": ("ill be there", "Early, and dressed for it.", "", ""),
    "lawyer.day_before>Nervous": ("im nervous", "So is everybody. You do the talking, not them.", "", ""),
    "lawyer.day_before>Late": ("what if im late", "Then there's a warrant, and you're up there alone.", "", ""),
    "lawyer.hour_before>Leaving": ("on my way", "You need them there now.", "", ""),
    "lawyer.hour_before>Where": ("where exactly", "You're outside the courtroom.", "court", ""),
    "boss.welcome>Start": ("when do i start", "The app shows the hours. The first shift that's up.", "", ""),
    "boss.welcome>Rules": ("anything i should know", "Clock in, be on time, stay off the phone.", "", ""),
    "boss.welcome>Uniform": ("is there a uniform", "Dark, clean, closed shoes.", "", ""),
    "boss.shift_soon>Coming": ("on my way", "Good. It's busy.", "", ""),
    "boss.shift_soon>Late": ("might be a bit late", "You're not happy. You want to know how late.", "", ""),
    "boss.shift_soon>Swap": ("can i swap", "Only if they find somebody.", "", ""),
    "boss.late>Bus": ("the bus never came", "You've heard it before. Get here.", "", ""),
    "boss.late>Sorry": ("wont happen again", "You'll see. You've got them on the bathrooms.", "", ""),
    "boss.late>Deny": ("i was on time", "The clock says they weren't.", "", ""),
    "boss.promoted>Money": ("is that all", "That's all there is.", "", "pay"),
    "boss.promoted>Party": ("do i get a party", "No.", "", ""),
    "boss.milestone>Money": ("ill take it", "It's in this week's pay, taxed.", "", ""),
    "boss.milestone>Hours": ("thats a lot of hours", "It is. You noticed.", "", ""),
    "boss.stepped_up>Ready": ("im ready", "Good, there's something wrong already.", "", ""),
    "boss.stepped_up>More": ("that all youre paying", "Yes.", "", "pay"),
    "driver.coming>Ready": ("im out here", "You can't see them yet.", "", ""),
    "driver.coming>Wait": ("give me a second", "You can wait a bit. Not long.", "", ""),
    "driver.here>Coming": ("coming", "You see them, or you don't. Hurry.", "", ""),
    "driver.here>Minute": ("one minute", "You can't stand there a minute.", "seconds", ""),
    "driver.leaving>Coming": ("im coming", "Then run.", "", ""),
    "driver.leaving>Cancel": ("go without me", "Fine. They could've said.", "", ""),
    "driver.left>Rude": ("you left me", "You waited. You said you'd go.", "", ""),
    "driver.left>Back": ("come back", "You've got another fare in the back.", "", ""),
    "driver.aboard>Fast": ("im in a hurry", "You're driving as fast as the street goes.", "", ""),
    "driver.aboard>Quiet": ("can we not talk", "Fine by you.", "", ""),
    "landlord.rent>Pay": ("youll have it", "When? You want a day.", "", ""),
    "landlord.rent>Heat": ("the heats still broken", "Somebody's coming. You've said so before.", "", ""),
    "landlord.rent>Chair": ("not my chair", "Somebody left a chair in the hall. You want it gone.", "", ""),
}
ASK_BACK = """Text messages. You are {who}.

You had texted somebody. {why}
They wrote back: "{you}"
Now you answer. {so}
{slots}
How texts between other people look (not for you to use):
{shown}

Write {n} different answers, one a line, numbered. Each is the whole answer by itself, one to twelve words, and has to make sense as an answer to "{you}". Nothing clever, no jokes, no comparisons, no sayings, no emoji, no names or places I haven't given you."""
