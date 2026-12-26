"""What is typed to you: who types it, why, and the slots the city fills in (docs/179). scenes.py asks for them, compose.py puts them in."""
WHO = {
    "lawyer": "a defense lawyer with forty other clients, typing with one thumb between hearings. Small letters, no apostrophes, hardly any commas. Tired, straight with you, not unkind",
    "boss": "whoever runs the shop you work in, typing in the back with the delivery at the door. Small letters, few apostrophes. Short with everybody",
    "driver": "a cab driver, typing at a red light. Small letters. As few words as it takes",
    "landlord": "your landlord, who's asked before. Small letters mostly. Doesn't trust you",
    "car_buyer": "Mateo, who buys stolen cars. Small letters, no apostrophes, quick, always worried about who can read this",
    "goods_buyer": "Fiona, who buys stolen things, from a lock-up by the park. Sixty. Proper sentences, capitals and full stops, short and cold. She doesn't chat",
}
#: kind.event: (what it is for, slots it must have, slots it may have)
WHAT = {
    "lawyer.hello": ("The first you hear from them. Who they are, what you're charged with, when it's heard and how it looks.", "lawyer charge when odds", "name title firm"),
    "lawyer.updates": ("Something small has happened in your case: the other side called, a page turned up, a witness changed her mind, nothing moved at all.", "", "charge"),
    "lawyer.day_before": ("It's tomorrow. Be there.", "when court", "name"),
    "lawyer.hour_before": ("It's in an hour. They're there already and you aren't.", "court", "name"),
    "boss.welcome": ("You've got the job. When you turn up and what to bring, or just that you've got it.", "name place title", ""),
    "boss.shift_soon": ("Your shift starts soon.", "", "name place"),
    "boss.late": ("Your shift's started and you're not there.", "", "name place"),
    "boss.promoted": ("You're moved up, with more money.", "title pay", "name"),
    "boss.milestone": ("You've worked a lot of hours, and there's something extra in your pay.", "hours bonus", "name"),
    "boss.stepped_up": ("From today you're the one in charge of the others.", "title pay", "name"),
    "driver.coming": ("On the way to you.", "minutes", "name"),
    "driver.here": ("Outside, waiting, and can't wait long.", "seconds", "name"),
    "driver.leaving": ("About to go without you.", "seconds", "name"),
    "driver.left": ("Went without you.", "", "name"),
    "driver.aboard": ("You've just got in and they're pulling out. Typed before they put the phone down.", "", "name"),
    "landlord.rent": ("The rent's due today.", "", "name"),
    "car_buyer.heard": ("He's never texted you before. He's heard what car you took and he'll pay for it.", "car price", ""),
    "car_buyer.quote": ("You asked what he'd pay for the one you've got.", "car price", "state"),
    "car_buyer.want": ("He's looking for a certain car and wants you to find it.", "car price", ""),
    "car_buyer.raise": ("You asked for more and he's gone up, once.", "price", ""),
    "car_buyer.hold": ("You asked for more and he won't.", "price", ""),
    "car_buyer.place": ("It's agreed. Where to bring it and when.", "spot when", ""),
    "car_buyer.wanted": ("You said you'd find him the car. He's telling you how he wants it.", "", ""),
    "car_buyer.here": ("He's at the place, waiting, and you aren't there.", "spot", ""),
    "car_buyer.heat": ("There are police behind you and you're on your way to him.", "", ""),
    "car_buyer.missed": ("He waited and you never came.", "", ""),
    "car_buyer.lost": ("The police have taken the car back, so there's no deal.", "", ""),
    "car_buyer.okay": ("You said no, or not now. The price holds till tomorrow.", "", ""),
    "goods_buyer.heard": ("She's never texted you before. She's heard what you've got and she'll pay for it.", "thing price", ""),
    "goods_buyer.quote": ("You asked what she'd pay for the thing you've got.", "thing price", ""),
    "goods_buyer.want": ("She's looking for a certain thing and wants you to find it.", "thing price", ""),
    "goods_buyer.raise": ("You asked for more and she's gone up, once.", "price", ""),
    "goods_buyer.hold": ("You asked for more and she won't.", "price", ""),
    "goods_buyer.place": ("It's agreed. Where to bring it, and by when.", "spot when", ""),
    "goods_buyer.wanted": ("You said you'd find her the thing. She pays when it's in her hand.", "price", ""),
    "goods_buyer.missed": ("She waited and you never came.", "", ""),
    "goods_buyer.lost": ("The police have it now, so there's no deal.", "", ""),
    "goods_buyer.okay": ("You said no, or not now. The offer stands till tomorrow.", "", ""),
}
MEANS = {"name": "your first name", "lawyer": "the lawyer's own name", "title": "a job, like shift lead (the lawyer's: public defender)", "firm": "the lawyer's firm", "charge": "what you're charged with, like petty theft", "when": "a day and time, like tomorrow at 10:30",
         "odds": "like 60 percent", "court": "which courtroom, like Department 12", "place": "the shop's name", "pay": "dollars an hour, like $22.50", "hours": "a number", "bonus": "dollars, like $80", "minutes": "a number", "seconds": "a number",
         "car": "the car, like a red pickup", "price": "dollars, like $1,400", "state": "how it is, like scratched up", "spot": "a street corner", "thing": "the thing, like a watch"}
SHOWN = ["are you up", "call me when you get this. not later. when you get this", "ok its the side door now, front ones stuck", "where are you", "forget it, i found one", "did you take the keys with you or not", "cant talk. whats it say on the box",
         "he left. come down", "nobody told me it was closed today. did you know it was closed today", "no", "i said tuesday", "that was you?? at the light??", "leave it with the guy downstairs, hes fine", "running behind. order without me"]
ASK = """Text messages. You are {who}.

You're texting somebody ({why})
{slots}
How texts between other people look (not for you to use):
{shown}

Write {n} different ones for this same moment, one a line, numbered. Each is a whole message by itself, three to eighteen words. Different people would open them differently: some just say it, some ask, some are annoyed, some are half a sentence. Nothing clever, no jokes, no comparisons, no sayings, no emoji, no names or places I haven't given you."""
