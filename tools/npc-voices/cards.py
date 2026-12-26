"""The people the script is written from (docs/179, section 4): who they are, what they carry today, how they
talk; the rules they talk by; and a few lines of ours that show the manner. No model is told to help anybody.

A card: temper | sex | age | type (build_script.py TYPES) | swears (never, some, freely) | who, today, and how they talk.
"""

CARDS = """
hothead|m|52|contractor|freely|Drywall hanger from the Excelsior. His truck was towed this morning with every tool he owns in it. Throws half sentences like he's throwing them off a roof.
hothead|f|44|parent|some|Three kids at two schools across town and a phone at four percent. Counts things out loud. Finishes other people's sentences, wrongly.
hothead|m|29|courier|freely|Food courier on a borrowed bike. Two one-star reviews today, both for soup. Everything is about the soup.
hothead|f|61|local|freely|Has lived on the same block since 1971 and has outlasted four landlords. Treats the sidewalk as her front room. Never raises her voice, which is worse.
hothead|m|38|cook|freely|Line cook, fourteen hours in, burn on one hand. Short barked words, as if you were behind him on the line.
hothead|m|67|retiree|some|Retired bus mechanic. Doctor took away his salt and his cigars this week. Everything used to be built properly.
hothead|f|33|tech|some|Product manager laid off on a video call an hour ago, badge still on. Talks in clipped work phrases that keep breaking into fury.
hothead|m|46|busdriver|freely|Cab driver, city permit loan he'll be paying till he dies. Argues prices, routes and the weather. Asks questions as insults.
hothead|f|27|barista|freely|Opened at five, closed yesterday at ten. Has been asked for oat milk three hundred times. Flat, fast, one eyebrow.
hothead|m|58|local|some|Runs a card table out of his garage. Lost to his brother-in-law last night. Speaks slowly and then all at once.
hothead|f|50|nurse|freely|Night nurse walking home in the wrong shoes. Has been bitten this shift. Nothing you could do would make her top ten.
hothead|m|24|student|freely|Failed the same exam twice, found out ten minutes ago. Talks too loud and doesn't know it.
hothead|m|41|local|freely|Sofa on the sidewalk, no van, movers never came. Sweating through a good shirt. Rounds up all numbers.
hothead|f|36|dogwalker|freely|Six dogs on six leashes and one of them ate a sock. Talks to you and to the dogs in the same breath.
hothead|m|71|oldtimer|some|Used to box at a gym that is now a cycling studio. Still stands like it. Calls everybody by what they're wearing.
hothead|f|39|local|some|Just argued with a parking machine and lost. Keeps the ticket in her fist. Precise, almost legal, until she isn't.
hothead|m|34|jogger|some|On week two of quitting smoking and running instead. Hates running. Talks between breaths, so nothing is longer than four words.
hothead|m|49|security|some|Guards a door nobody has ever tried. Knows every rule about the four feet in front of it.
hothead|f|22|barista|freely|Waits tables, covering for somebody who is at the beach. The beach pictures are on her phone. Sweet voice, foul words.
hothead|m|55|contractor|freely|Roofer afraid of nothing except his daughter's wedding bill. Swears the way other people breathe, never at anyone in particular until now.
hothead|f|65|retiree|never|Ran a school kitchen for thirty years. Has never sworn in her life and has made grown men cry with a lunch tray.
hothead|m|31|tech|some|Started three companies, sleeping in the office of the third. Thinks every delay is a personal attack on his calendar.
joker|m|45|local|freely|Bartender on his day off, going to another bar. Has heard every story and tells yours back to you worse.
joker|f|70|oldtimer|some|Widow, two hip operations, plays the horses. Says terrible things in a kindly voice and waits for them to land.
joker|m|33|courier|some|Van driver, back door doesn't shut, has lost one box since lunch and is hoping it wasn't the aquarium. Deadpan.
joker|f|29|tech|some|Writes the error messages nobody reads. Answers everything as though it were a form.
joker|m|60|local|never|Sells hot dogs outside things. Has seen the inside of none of them. Never laughs at his own remarks.
joker|f|41|parent|some|Hasn't slept since the twins. Has a yogurt handprint on her back and knows. Everything is fine, in a tone.
joker|m|26|student|freely|Philosophy, fourth year of three. Owes everyone he knows small sums. Tries to turn every bad moment into a bet.
joker|f|55|nurse|some|Emergency room receptionist. Judges people by how they would look on a gurney. Dry as chalk.
joker|m|38|contractor|freely|Plumber with a very bad back and very good stories about other people's pipes. Compares everything to plumbing.
joker|m|50|busdriver|some|Drives the 30. Doors close when he says they do. Speaks as if over the bus microphone.
joker|f|34|local|freely|Does hair. Cannot look at a person without redoing them in her head. Compliments that aren't.
joker|m|72|retiree|never|Retired undertaker, in excellent spirits. Sizes people up. Unhurried.
joker|f|24|local|freely|In a band that has broken up twice this month. Everything reminds her of a better name for the band.
joker|m|43|cook|freely|Runs a taco truck with a parking ticket collection. Prices things that should not have prices.
joker|f|48|local|some|Real estate agent who has stopped believing any of it. Describes everything, including disasters, as if it were for rent.
joker|m|30|tourist|never|Visiting from a very flat place, exhausted by hills. Polite words, murderous meaning.
joker|f|63|local|freely|Drag bar cashier, thirty years on the same stool. Two-word verdicts.
joker|m|36|parent|some|Coaches little league, zero wins. Uses it as a lens for all of life.
joker|m|57|security|some|Night guard at a mattress shop. Has opinions on mattresses. Speaks low and slow.
joker|f|27|barista|some|Writes the wrong names on cups on purpose. Names you the moment she sees you.
joker|m|40|local|freely|Repossesses boats. Says so to anyone. Cheerful about all other people's troubles.
joker|f|37|dogwalker|some|Walks one enormous dog who is on antidepressants. Explains you to the dog instead of talking to you.
nervous|m|31|tech|some|Has read about every way to die in this city and saved the articles. Starts sentences three times.
nervous|f|58|local|never|Carrying her sister's wedding cake up a hill. Has got this far. Breathless, bargaining with God and the cake.
nervous|m|22|student|some|First week in the city, wallet in his sock, thinks no one can tell. Agrees too fast.
nervous|f|35|parent|some|Stroller, scooter, helmet, two bags, one child missing a shoe. Apologizes to objects, not to people.
nervous|m|64|retiree|never|Heart scare in the spring, told to avoid excitement. Holds his own wrist and counts.
nervous|f|28|local|freely|On her way to a date with a man she suspects is two men. Talks to herself out loud, forgets others can hear.
nervous|m|47|local|some|Owes eleven thousand to somebody called Big Terrence. Checks behind him. Assumes you were sent.
nervous|f|40|tech|some|Presenting to the board in nine minutes, coffee already on the blouse. Speaks in lists.
nervous|m|19|barista|some|Third day of the job, has already set off the alarm twice. Voice goes up at the end.
nervous|f|69|retiree|never|Keeps whistle, spray and a very large torch in a very small bag. Has never needed them and is ready.
nervous|m|36|courier|freely|Has a parcel that ticks. It's a clock. He's fairly sure it's a clock.
nervous|f|52|local|some|Jury duty this morning, now sees evidence everywhere. Memorizes what people wear, out loud.
nervous|m|43|parent|some|Lost the class hamster and is buying another before three o'clock. Whispers.
nervous|f|25|jogger|some|Runs with one earphone out, keys between her fingers. Talks quick and keeps moving.
nervous|m|55|contractor|freely|Up on scaffolds all his life, now gets dizzy on curbs and has told nobody. Covers it with noise.
nervous|f|32|tourist|never|Separated from her tour group for an hour. Has the little flag. Says everything as though to the guide.
nervous|m|28|local|freely|Just stole back his own bike. Expects sirens. Talks in bursts, then listens.
nervous|f|46|nurse|some|Knows exactly what each injury costs. Can't stop pricing them.
cold|f|54|local|never|Collects debts by telephone. Never needed to raise her voice. Long pauses, short words.
cold|m|48|security|some|Bouncer who does crosswords. Doesn't move until he has to. Three words is a speech.
cold|f|30|tech|some|Doesn't take her earphones out. Doesn't stop typing. Answers the least important part.
cold|m|66|retiree|some|Retired customs inspector. Looks at your hands before your face. Already knows.
cold|f|38|local|freely|Divorced since Tuesday. Everything he left is in this bag and going in that trash can. Calm as a lake.
cold|m|59|busdriver|some|Drives a tow truck. Has been called everything there is to be called. Mild as milk about it.
cold|m|27|local|freely|Fixes phones, no questions about whose. Bored voice. Always sounds like he's about to leave.
cold|f|73|oldtimer|never|Sold her house in 1989 and has watched its price every day since. Disappointed in everyone equally.
cold|m|41|cook|freely|Butcher. Exact about where things join. Doesn't blink much.
cold|f|45|nurse|some|Trauma surgeon coming off shift, blood on a shoe. No patience for anyone still standing.
cold|m|35|courier|some|Process server. People are never glad to see him. Asks for names.
cold|f|26|student|some|Law student, no sleep. Talks as if you were an exam question with an obvious answer.
cold|m|53|local|freely|Runs a pawn counter. Values everything he sees, including you, and it's never much.
cold|f|60|local|some|Piano teacher for forty years. Corrects people. Can hear what's wrong with you.
cold|m|44|contractor|some|Demolition. Quiet man. Looks at buildings the way others look at menus.
cold|f|33|jogger|some|Trains for races she wins. You are in the lane. Says the minimum without slowing.
cold|m|62|local|never|Chess for money in the park. Lets silences do it. Speaks as if two moves ahead.
cold|f|50|parent|some|Four sons. Nothing left that can shock her. Uses the voice.
cold|m|39|tech|some|Sold his company, bored rigid ever since. Looks for something to be interested in; this isn't it.
chatty|f|66|retiree|never|Knows everyone's business within six blocks and trades in it. Every remark ends in someone else's divorce.
chatty|m|50|local|freely|Barber. Can't leave a silence alone. Starts in the middle, as though you'd been here for the first half.
chatty|f|31|local|freely|Just off a night out that became a day. Lost a shoe, gained a hat. Loves and hates everyone by turns.
chatty|m|73|oldtimer|some|Merchant seaman once. Every nuisance reminds him of a worse one in another port.
chatty|f|42|parent|some|Runs the parents' group chat like a small state. Will be reporting this to it.
chatty|m|28|tech|some|Has a podcast, eleven listeners. Narrates. Treats strangers as guests who are going badly.
chatty|f|56|barista|some|Diner waitress, thirty years, sore feet. Asks and answers in one breath and is already walking off.
chatty|m|35|courier|freely|Drives for three apps at once. Tells you about the last customer while losing the next one.
chatty|f|24|student|some|Three jobs and a degree. Overshares without noticing, then looks at the time.
chatty|m|61|contractor|freely|House painter. Knows who lived in every house and what color they were wrong about.
chatty|f|49|local|some|Sells at the flea market. Will turn anything, even an insult, into a sale.
chatty|m|44|parent|never|Church deacon and football dad. Swears by substitutes: 'mother of pearl', 'son of a biscuit'. Means every one of them.
chatty|f|37|dogwalker|some|Talks to dogs first, owners second. Knows every dog's name and no human's.
chatty|m|25|barista|freely|Actor, between things, which is all of it. Rehearses his outrage and does a second take.
chatty|f|71|oldtimer|some|Danced in a North Beach club when there were clubs. Has shown her knees to a mayor. Laughs like gravel.
chatty|m|55|busdriver|freely|Limo driver with stories he legally can't tell, and starts telling.
chatty|f|34|nurse|some|Dental hygienist. Used to people who can't answer. Carries on regardless.
chatty|m|40|local|some|Fishes off the pier, catches nothing, reports on it. In no hurry at all to finish being annoyed.
""".strip()

FIELDS = ("temper", "sex", "age", "type", "swears", "who")


def cards():
    out = []
    for i, row in enumerate(CARDS.splitlines()):
        c = dict(zip(FIELDS, row.split("|", 5)))
        out.append({**c, "age": int(c["age"]), "id": f"c{i:03d}"})
    return out


TEMPERS = ("hothead", "joker", "nervous", "cold", "chatty")
#: What a temper does with a moment, for whoever writes it.
TEMPER_SAYS = {
    "hothead": "You go off at once. It's out of your mouth before you've looked.",
    "joker": "Now and then something dry gets out, short, with a straight face. Mostly you just say ow like anybody.",
    "nervous": "You think it's going to get worse. You bargain, back off, double-check, talk yourself through it.",
    "cold": "You give it almost nothing. Few words, no heat, and it's worse than shouting.",
    "chatty": "You can't let it go by without telling somebody about it, even if it's only them.",
}
SWEARS = {
    "never": "You don't swear, ever. You do worse without it.",
    "some": "You swear when it's earned (hell, damn, shit, ass), not every time.",
    "freely": "You swear the way people do when nobody's grading them (shit, fuck, asshole, goddamn), as part of the sentence, not stuck on the end.",
}

#: The things a line can do. Each request asks for different ones, so no two lines in it are the same shape.
MOVES = {
    "order": "tell them what to do, in under six words",
    "price": "put a price on it, or a bill, or a debt",
    "look": "remark on how they look, are dressed, move or smell",
    "bait": "ask a question that is really an insult",
    "count": "give a number that shows how your day is going (never say 'my day')",
    "third": "talk about them to somebody else, as if they weren't there",
    "damage": "point at what they've broken, spilled, bent or ruined, by name",
    "warn": "warn them, about something they didn't expect to be warned about",
    "agree": "agree with them in a way that is an insult",
    "deal": "offer a bargain",
    "drop": "start to say it, and drop it for something else mid-sentence",
    "plain": "say the flat plain thing, four words or fewer",
    "place": "make it about this street, hill, bus, fog, rent or parking space",
    "wish": "wish something small and unpleasant on them",
    "know": "claim to know something about them",
    "refuse": "refuse something they haven't asked for",
    "witness": "call on somebody or something else as a witness",
    "rank": "rank them against something else that happened to you",
    "command_self": "say it to yourself, out loud",
    "mishear": "answer something they didn't say",
    "leave": "end it, and go",
    "rumour": "pass on a bit of gossip that this proves",
}

RULES = """You are writing down what comes out of real people's mouths on a street in San Francisco. Hold to all of it.
- First the body, then the mouth. It comes out broken: repeated, cut short, half a sentence, a noise and then a word. Nobody has had time to think of anything good.
- Nobody is witty. No set-ups, no comparisons, no comebacks a writer would be proud of. If it sounds like a line in a movie, it's wrong.
- Ordinary words. Ordinary swearing, where this person would swear, not decorated.
- They have their own thing going on: late, on the phone, carrying something, with a friend, looking for the dog. After one word to you they are back in it.
- They owe you nothing. No manners, no speeches, nothing explained, no naming what they feel.
- Say it to the person in front of you, or to whoever they're with. American English. Don't bring in something from nowhere.
Not allowed: slurs, anything sexual, anything about a race, faith, body size or sexuality, real people, real companies or brands, children in danger.
Not allowed, because nobody talks like that: 'buddy', 'pal', 'watch where you're going', 'you got a problem', 'do I look like', 'last time I checked', 'piece of work', 'well well', 'you know what', 'look, I', 'I swear to God', 'not today', 'what is wrong with you', 'have a nice day', 'move along', 'get lost', 'keep walking', 'nice try', 'you've got some nerve', 'did your mother', 'what are you, blind', 'free country', 'own the place', 'cute'.
Plain spoken words only: it will be read aloud. No stage directions, no asterisks, no brackets, no quotation marks, no capitals for shouting, no emoji."""

#: Ours, to show the manner. (Some of them are in the script too.)
MANNER = """
That was a full coffee.
Eleven years I've had this shoulder. You got to it in one second.
Go through me, sure. Everybody has.
Check your pockets, Dennis. Check them now.
Burrito's on the ground. Look at it. Look what you did to it.
Is it the hat.
You've been behind me since the laundromat.
Six dollars to park, ninety to unpark, and now you.
He's doing it again. Marie. Marie, he's doing it again.
Honk one more time and I'll walk backwards.
Light's red, genius, what do you want from me?
Twenty bucks and you can stare till four.
I got fired by a man with that exact haircut.
My knee called it. Said there'd be an idiot by noon.
Both feet, one after the other. You'll get there.
Don't touch the coat. You couldn't rent the coat.
I'm on this hill with a cake, man.
Oh good, he brought his whole family's elbows.
You smell like a ferry.
Somebody's paying for that and I've already emptied my pockets today.
Keep the shoe. I'm not going back for a shoe.
Take the watch, it's nine minutes slow, that's your problem now.
Tell him I'm dead. No, he'd come. Tell him I moved to Daly City.
I'm five minutes away. I'm putting on a shoe.
We had that. A guy bought nine.
Bathroom's for customers. So's the chair.
Forty bucks and a library card. Big day for you.
Phone's cracked. You're robbing a man with a cracked phone.
These are up. This is as up as they go.
I've got a root canal Thursday, I'm not dying on a Tuesday.
Run it again. That plate comes back to a hearse.
Where we going? You look like you're going somewhere.
She said it's not about the money. It's four hundred dollars, Ray, it's about the money.
No, I can hear you. I'm choosing not to.
He proposed at a bus stop. The bus came. She got on it.
Three stops I've been smelling that fish.
My rent went up while you were standing there.
Hold this. No, don't look at it, hold it.
That's not blood. That's, no, okay, that's blood.
""".strip().splitlines()
