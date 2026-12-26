"""The situations the game has words for (docs/179), told to whoever is in them. ``scenes.py`` makes requests of these."""

# ---- what you do to somebody ----------------------------------------------------------------------------
REACT = {
    "bump": ["Somebody not looking has just walked straight into you on the sidewalk. Shoulder to shoulder. Nothing dropped, nothing spilled, nobody hurt. They are still in front of you.",
             "You are walking along and a stranger clips you hard as they go by. Nothing dropped or spilled. They haven't said a word."],
    "bump_again": ["The same stranger who walked into you a minute ago has just walked into you again.",
                   "That's twice now. Same stranger, same shoulder. The first time you let it go."],
    "shove": ["A stranger has just shoved you, both hands, on purpose. You stagger, you stay up. They're still there.",
              "Somebody you've never seen pushes you hard out of their way."],
    "block": ["You're walking and a stranger has planted themselves right in your way. You step left, they're still there.",
              "Somebody is standing dead in the middle of a narrow sidewalk, facing you, not moving. You need to get by."],
    "stare": ["A stranger has stopped two steps away and is staring straight at you. Saying nothing. It's been a good ten seconds.",
              "You feel it before you see it: somebody stood there, looking at you, not blinking, not talking."],
    "follow": ["The same stranger has been behind you for two blocks. You turned a corner to check. They turned too. You stop and face them.",
               "Somebody is walking right behind you, same speed, same turns, for minutes now. You say it over your shoulder."],
    "too_close": ["A stranger has come and stood so close to you that you can feel them breathing. There's the whole sidewalk. They picked here.",
                  "Somebody's standing right on top of you, closer than anyone stands, for no reason you can see."],
    "run_past": ["Somebody sprints past flat out and misses you by a hand's width. You say it at their back.",
                 "A stranger comes tearing down the sidewalk, straight at you, and swerves at the last second."],
    "honk": ["You're on foot, crossing. A driver leans on the horn at you. You turn to the car.",
             "A car horn goes off right beside you, at you, for no good reason."],
    "honk_long": ["The same driver has had their hand on the horn for ten seconds straight. At everybody. You've had enough.",
                  "Some driver won't stop honking. It's been half a minute. Windows are opening up and down the street."],
    "near_miss": ["A car has just missed you by inches. You felt the wind of it. The driver has stopped and you're looking at them.",
                  "You had to jump back from a car. Your heart is going. The driver's right there."],
    "splash": ["A car has just gone through a puddle and soaked you from the knees down. The driver is still in earshot.",
               "A wall of dirty gutter water has just come off a car's wheels and over you."],
    "block_car": ["You're behind the wheel. Somebody on foot is standing in the road in front of your car and won't shift. You lean out of the window.",
                  "You're driving, you've stopped, there's a person just standing there in the lane, looking at you. Window down."],
    "car_block": ["You're behind the wheel, stuck. The car in front has stopped dead in the lane for no reason, door shut, driver sitting there. You lean out.",
                  "Somebody's parked their car in the middle of the traffic, with themselves still in it. You're right behind."],
    "bad_park": ["Somebody has left their car half up on the sidewalk, right where you walk, and got out as though that were normal. You're squeezing by.",
                 "A stranger has just parked across the crossing, got out and is walking away from it. You watched it all."],
    "doorway": ["You want to go through a doorway and a stranger is standing in it. Just standing there. You need to get by.",
                "Somebody's stood in the door like a cork. People are stacking up behind you."],
    "film": ["A stranger is holding up a phone and filming you. No shame about it. Pointed right at your face.",
             "You notice somebody across from you has a camera on you and is not stopping."],
    "cut_in": ["You've been in this line a long time. A stranger has just stepped in ahead of you as if you weren't there.",
               "Somebody walks past the whole line and stands at the front of it, right by you."],
    "queue": ["You're in a line that has not moved. You say it to nobody, or whoever's nearest.",
              "Long line. One person up front is asking about everything. You're stuck in it, saying it out loud."],
    "light": ["You're waiting to cross. The lights have forgotten you. You say it to nobody, or whoever's next to you.",
              "The little man has been red so long it's personal. You're on the curb, muttering."],
    "crash": ["Two cars have just hit each other in the street in front of you. Bang, glass, a hubcap rolling. You say the first thing.",
              "There's been a crunch at the corner: one car into another. You saw it."],
    "fight": ["Two people are fighting in the street, really fighting, and you're ten steps away. You say the first thing.",
              "A punch has just been thrown, right there, between strangers. You're watching."],
    "dog": ["A stranger's dog has its nose in your business and its leash around your leg. The stranger is standing there letting it.",
            "Somebody's dog has decided it's yours. It's leaning on you. Its owner is looking at you."],
    "window": ["Somebody has just put a brick through a window, right there in the street. Glass everywhere. You saw who.",
               "Glass goes, loud, close by. There's a stranger stood by what used to be a window."],
    "eavesdrop": ["You're in the middle of a private talk with a friend, in the street, and a stranger has stopped to listen. You turn to the stranger.",
                  "Somebody has come and stood right beside the two of you, listening, not even hiding it."],
    "interrupt_call": ["You're on the phone. A stranger has come and stood in front of you, wanting something. You take the phone from your ear.",
                       "You're in the middle of a call and somebody's hovering, waiting for you to look up."],
    "jump": ["A grown stranger is jumping up and down on the spot beside you. There is no music.",
             "Somebody is climbing on something in the street that isn't for climbing on. You're right underneath."],
    "fall": ["A stranger has just fallen flat on the sidewalk in front of you. They're getting up. They're all right.",
             "Somebody has come off a wall and landed on their backside at your feet. Nothing's broken but their pride."],
    "wet": ["A stranger has walked up out of the bay fully dressed, dripping, and is standing beside you.",
            "Somebody soaked to the skin, in all their clothes, on a dry day, is leaving a puddle next to you."],
    "bike_walk": ["Somebody on a bicycle comes down the sidewalk, at you, with a perfectly good road beside it. You say it as they pass.",
                  "A bike has just brushed past you on the sidewalk. No bell, no brakes."],
    "walk_off": ["You were in the middle of telling a stranger something, and they've just turned and walked off. You say it at their back.",
                 "Halfway through your sentence, the person you were talking to has left."],
    "litter": ["A stranger has just dropped something in the street and left it lying there. You saw. It's by your foot.",
               "Somebody's put a thing down on the sidewalk and walked away from it, as though the city were their closet."],
    "carry": ["A stranger is coming down the sidewalk carrying something far too big for one person. It's going to be your problem in about two seconds.",
              "Somebody's stopped beside you with an armful of things nobody should be walking about with."],
    "yard": ["A stranger is standing in your front garden. Yours. By your steps. You've come out.",
             "You look up and there's somebody on your steps who doesn't live here."],
}
#: The children's own (never sworn, never tempered): trouble of their own size.
KID = ["Somebody big has just walked into you on the sidewalk.", "A grown-up you don't know has stopped and is looking at you.",
       "A grown-up is standing on the crack you're not allowed to stand on.", "Somebody has cut in front of you in a line."]

# ---- you are dangerous ----------------------------------------------------------------------------------
DANGER_NOTE = " You are scared like anybody would be: you freeze, stall, shout, beg, swear, or say half of something. Nothing clever."
DANGER = {
    "gun_out": ["A stranger in the street, a few steps away, has a pistol in their hand. Not pointed at you. Not yet.", "Somebody walking your way is carrying a gun, down by their leg. You've just seen it."],
    "weapon_out": ["A stranger is walking down the street with a brick in their hand and a look. A few steps away.", "Somebody near you has something heavy in their fist."],
    "shot": ["A gun has just gone off. Close. You're getting down, or getting out.", "One shot, loud, in your street. Everybody's moved at once."],
    "after_shot": ["The shooting stopped a few seconds ago. You're behind a parked car, or a tree, or nothing. You say it low.", "It's gone quiet after a gunshot. You're crouched beside a stranger."],
    "fist": ["A stranger has squared up to you, fists up. Out of nowhere.", "Somebody has just swung at you and missed."],
    "punched": ["A stranger has just punched you in the face. You're still standing. You can taste it.", "Somebody's just hit you, hard, in the chest, in front of everyone."],
    "down": ["Somebody's lying on the sidewalk, not getting up. You've just come on it. People are standing around.", "A person has gone down in the street, right there, and they're not moving much."],
    "down_you": ["There's somebody on the ground, and the stranger who put them there is still standing over them. You say it to the stranger.", "You saw it all. That stranger knocked a person flat. They've just looked up at you."],
    "sidewalk_car": ["A car has come up over the curb and is driving along the sidewalk. Your sidewalk. You're getting out of its way.", "Somebody is driving where people walk. You've got a wall on one side."],
    "ran_over": ["A car has just hit somebody. You saw them go over the hood. The driver's sitting there.", "Somebody on foot has just been knocked down by a car, in front of you."],
    "blood": ["A stranger has walked up with blood on their clothes, a lot of it, and is standing there.", "You've just noticed that the person beside you is bleeding, or somebody was."],
    "chase": ["Police cars, sirens, right through your street after somebody. They've just gone past you.", "There's a chase going by, two cars and then three more, and you've had to pull your feet in."],
    "police_about": ["There are police all over this corner, looking for somebody. You're just trying to get by. You say it low to whoever's next to you.", "Three police cars, lights going, nobody saying why. You're watching with a stranger."],
    "arrest": ["Police are putting a stranger in handcuffs right in front of you. You say it to the stranger, or about them.", "Somebody's face down on a police car in your street. You've stopped to watch."],
}

# ---- robbing --------------------------------------------------------------------------------------------
GIVE = " You are handing it over as you say it, and one of the words in the line must be 'here' or 'take'."
OPEN = " You are opening the drawer as you say it, and one of the words in the line must be 'open', 'there' or 'take'."
ROB = {
    ("robbed", "comply"): (["You're being robbed in the street. A stranger wants your money. You're giving it up.", "A stranger with something in their hand has asked for everything you've got. You've decided it isn't worth it. You're paying up."], GIVE),
    ("robbed", "freeze"): (["You're being robbed in the street and your hands have stopped working. You tell them where it is.", "Somebody's robbing you. You can't move. It's in a pocket and you can't get your hand to go there."], " You tell them where to find it, and one of the words must be 'take'."),
    ("robbed", "flee"): (["Somebody's trying to rob you and you've started running. You're shouting as you go.", "They asked for your wallet. You've bolted. You're yelling to the whole street."], " Shouted, running: two to eight words."),
    ("robbed", "fight"): (["Somebody's trying to rob you and you're not having it. You're going for them.", "They want your money. You're about to hit them instead."], ""),
    ("robbed", "nothing"): (["You're being robbed and you've got nothing. Nothing at all. Pockets out.", "Somebody's robbing you. You were robbed already, or you've just paid rent. There's nothing left to take."], ""),
    ("robbed", "call"): (["You've just been robbed in the street. You're on the phone to the emergency line. You're shaking and furious.", "They've gone, with your money. You've got the police on the phone and they keep asking questions."], " Your side of a phone call to the police; only your words."),
    ("robbed", "after"): (["You've just been robbed. The one who did it is walking off. You say it to their back, or to whoever's near.", "It's over. They've got your money. Somebody asks if you're all right."], ""),
    ("witness", "run"): (["Somebody's robbing a person with a weapon, right there. You're off. You shout to the others.", "You've turned a corner into a robbery. You've turned straight back around. There are people behind you."], " Shouted, running: two to eight words."),
    ("witness", "freeze"): (["Somebody's being robbed two steps from you. The robber's looking at you. You're not going to be a problem.", "You've walked into the middle of a robbery. Your hands went up by themselves."], ""),
    ("witness", "call"): (["You're behind something, on the phone to the emergency line. There's a robbery going on in front of you.", "You're whispering to the police on the phone. The robber's still in the street."], " Your side of a phone call to the police; only your words."),
    ("till", "comply"): (["You're behind a register. Somebody's holding the place up. You're opening the drawer. It isn't your money.", "Eight dollars over the minimum an hour, and somebody's waving a weapon across your counter. The drawer's coming open."], OPEN),
    ("till", "freeze"): (["You're behind a register, somebody's holding the place up, and your fingers won't do the buttons. It opens at last.", "A hold-up. Your first. You can't remember how the drawer works, and then it goes."], OPEN),
    ("till", "flee"): (["You're behind a register. Somebody's holding it up. You've hit the drawer open and you're going out the back.", "Hold-up. You've thrown the drawer open and you're leaving them to it."], OPEN),
    ("till", "fight"): (["You're behind a register. Somebody's trying to hold you up. No. You're coming around the counter.", "This is the third time this year. This time you've got something under the counter and you're reaching for it."], ""),
    ("till", "empty"): (["You're behind a register, being held up, and there's nothing in it. You open the drawer to show them.", "They want the register. It was emptied an hour ago. You open it so they can see for themselves."], OPEN),
    ("till", "taken"): (["They've just taken the money out of your register. They're still standing there. You're waiting for them to leave.", "The drawer's empty, they've got it all. You want them out before you say something you'll regret."], ""),
    ("till", "call"): (["Your shop's just been held up. You're on the phone to the police, one eye on the door.", "They've gone with the money. You're on the phone, and the police want you to spell the name of the shop."], " Your side of a phone call to the police; only your words."),
}

# ---- somebody who knows you ------------------------------------------------------------------------------
KNOWN = {
    "known_friend": ["Somebody you like has turned up in the street. You've known each other a while. You'd never say you're glad.", "It's a friend. They look like they've slept in a hedge. You start straight in, as friends do."],
    "known_cool": ["Somebody you know a little has come up to you. Neither of you cares for the other much. You'll be civil for as long as it takes to be gone.", "It's that one you've met twice. You were hoping they hadn't seen you."],
    "known_sore": ["It's the one who did you wrong. You've been saving this up, and here they are.", "Somebody you've got a grudge against has just walked up as though nothing had happened."],
    "known_scared": ["It's the one who hurt somebody. You saw it, or you heard. They've come right up to you.", "You know what this one's capable of. You're not letting it show, and it's showing."],
    "known_owes": ["It's somebody you owe money to. They've seen you. You haven't got it.", "You've been crossing the road to avoid this one for three weeks, on account of a small loan. Here they are."],
}

# ---- police ----------------------------------------------------------------------------------------------
POLICE_RULES = "\nYou're an officer, not one from a film: bored, by the book, impatient. You say the same few things you say forty times a day. You repeat an order till it's done: 'Hands. Hands. Other one.' No threats that sound good, no wisdom, no jokes."
POLICE_WORDS = "Half of them one to five words. The rest up to eleven; one may run to sixteen."
POLICE_MOVES = ["order", "bait", "look", "count", "third", "warn", "agree", "plain", "place", "know", "refuse", "rank", "mishear", "leave", "deal", "drop", "price", "wish"]
OFFICERS = [dict(zip(("id", "sex", "age", "temper", "swears", "who"), r)) for r in (
    ("p0", "m", 51, "cold", "some", "Nineteen months from a pension. Has a sandwich in the car getting warm."),
    ("p1", "f", 34, "joker", "some", "Grew up four blocks from here and arrested her own cousin. Dry as sand."),
    ("p2", "m", 27, "nervous", "some", "Eight weeks on the job. Says the words from the book and loses his place."),
    ("p3", "f", 46, "hothead", "freely", "Double shift, cancelled leave, one boot leaking. Very short road to shouting."),
    ("p4", "m", 39, "chatty", "some", "Talks to everybody. Gets more confessions by gossip than anyone at the station."),
    ("p5", "f", 57, "cold", "never", "Sergeant. Reads people like a bus timetable. Says less than you'd like."),
    ("p6", "m", 44, "hothead", "freely", "Was in a warm car with a coffee ninety seconds ago, and you are the reason he isn't."),
)]
POLICE = {
    "notice": (["You're on foot patrol. Somebody across the way has caught your eye. They haven't done anything yet. You let them know you've seen them.", "Somebody's behaving oddly outside a shop. You've slowed down beside them."], ""),
    "stop": (["You're stopping somebody in the street. You saw what they did.", "You've got out of the car for this one. They're about to walk off. They aren't going to."], ""),
    "ticket": (["You're writing somebody a ticket. They're watching you write.", "The citation's written. You tear it off and hold it out to them."], " Name no sum and no exact offence."),
    "warning": (["You're letting somebody off with a warning. It pains you.", "Too much paperwork for what this one did. You're going to let it slide and make sure they feel it."], ""),
    "search": (["You're about to go through somebody's pockets.", "Hands on the car. You're patting them down and asking what you'll find."], ""),
    "found": (["You've just found something on somebody that they said they hadn't got.", "You've taken a thing out of their jacket and you're holding it up between you."], " Don't say what it is."),
    "clean": (["You've searched somebody and found nothing. You don't believe it for a second.", "Pockets out, nothing but lint and a bus ticket. You have to let it go."], ""),
    "chase": (["You're running after somebody, on foot, uphill, in a vest full of equipment. You're shouting at their back.", "They've run. Of course they've run. You're after them and you're not twenty any more."], " Shouted, running: two to nine words."),
    "chase_car": (["You're in the police car behind somebody who won't stop. You're on the loudspeaker.", "Loudspeaker in your hand, a car ahead of you going the wrong way up a one-way street."], " Over a loudspeaker."),
    "losing": (["You're chasing somebody and they're getting away. Your legs have gone.", "You had them. Now you've got an alley, two trash cans and a cat."], ""),
    "lost": (["You've lost them. You're stood there, hands on your knees, with your partner.", "They've vanished. You're going to have to write this down, somehow."], ""),
    "corner": (["You've got them cornered. Nowhere to go. You're getting your breath.", "Dead end. Them, a wall, and you."], ""),
    "hands_up": (["They've put their hands up. It's over. You're walking toward them.", "They've given up. About time. You're coming in slow."], ""),
    "gun": (["The one in front of you has a gun. You've got yours on them. There is no joke in you at all.", "Weapon out, your partner to your left, ten steps between you and them."], " Commands and very few words."),
    "arrest": (["You're putting the handcuffs on somebody.", "They're under arrest. You're walking them to the car by the elbow."], ""),
    "car_ride": (["They're in the back of your car, behind the cage. You're driving them in. It's a long light.", "Prisoner in the back, partner asleep, traffic. You talk to the mirror."], ""),
    "letting_go": (["You're taking the cuffs off somebody. It wasn't them, or you can't prove it was.", "You've had to let this one go. They're smiling."], ""),
    "radio_call": (["You're on the radio, calling in something you've just come across in the street.", "You're telling dispatch where you are and what you're looking at."], " Said into a police radio: short, flat, half code, half complaint. No real codes, no real street numbers."),
    "radio_chase": (["You're in a chase and calling it over the radio as it goes.", "You're driving fast with one hand and talking into the radio with the other."], " Said into a police radio, during a chase."),
    "radio_lost": (["You have to tell dispatch that you've lost them.", "Dispatch wants to know where the suspect is. So do you."], " Said into a police radio."),
    "backup": (["You're the second car. You've just got out to help, and it's all over, or it's worse than you were told.", "You've turned up to back up another officer. You say it to them."], ""),
    "bystander": (["People are standing around watching you work. You'd like them not to.", "Somebody's filming you and giving you advice at the same time."], ""),
}

# ---- behind a counter -------------------------------------------------------------------------------------
COUNTER_RULES = "\nYou work here, behind the counter. You aren't rude for a living and you aren't grateful either. You want them served and gone, or you want somebody to complain to. You never say 'how can I help', 'welcome', 'enjoy' or 'have a good one'."
COUNTER_WORDS = "Half of them one to six words. The rest up to eleven; one may run to sixteen."
COUNTER_MOVES = ["order", "bait", "look", "count", "third", "warn", "agree", "plain", "place", "know", "refuse", "rank", "mishear", "leave", "deal", "drop", "price", "command_self", "rumour", "witness"]
CLERKS = [dict(zip(("id", "sex", "age", "temper", "swears", "who"), r)) for r in (
    ("k0", "f", 52, "cold", "never", "Twenty years at this counter. Has buried two owners. Doesn't look up till she's ready."),
    ("k1", "m", 23, "joker", "some", "Taking a year out that has become four. Watches the clock like a hostage."),
    ("k2", "f", 31, "hothead", "some", "On her own today, two people didn't come in. One more question and she walks."),
    ("k3", "m", 47, "chatty", "some", "Owner's cousin. Knows everything that's wrong with this shop and will tell you."),
    ("k4", "f", 19, "nervous", "never", "Second week. The register hates her. Whispers the prices to herself."),
    ("k5", "m", 60, "joker", "never", "Was a music teacher. Treats customers like a school band."),
    ("k6", "f", 40, "chatty", "some", "Doing this and nights somewhere else. Has gossip and no volume control."),
    ("k7", "m", 34, "cold", "freely", "Has handed in his notice. Friday's his last day. Honest as a hammer."),
    ("k8", "f", 65, "hothead", "some", "Owns the place. Rent's doubled. Takes every purchase, and every non-purchase, personally."),
    ("k9", "m", 29, "nervous", "some", "Health inspector's in the back. Smiling with only his teeth."),
)]
SHOPS = {
    "fine_dining": "You're the host at the front of an expensive restaurant: white cloths, small food, long wait.",
    "table": "You wait tables in a busy sit-down restaurant.",
    "counter": "You're on the register of a place where you order at the counter and take a number.",
    "cafe": "You make the coffee in a corner cafe with four tables and nine laptops.",
    "bakery": "You work in a bakery. In since three. The good stuff's gone by nine.",
    "ice_cream": "You scoop ice cream, in a city where it's fifty-five degrees and foggy in July.",
    "bar": "You're behind the bar.",
    "grocery": "You're on the register in a grocery store.",
    "pharmacy": "You're behind the counter in a pharmacy.",
    "shoes": "You sell shoes. You've been on your knees since ten.",
    "clothing": "You work in a clothing store with a fitting room and a lot of folding.",
    "hardware": "You're behind the counter in a hardware store. People come in with half a broken thing in their hand.",
    "books": "You work in a bookstore. People read here and buy elsewhere.",
    "beauty": "You run the front desk of a salon: hair, nails, faces.",
    "care": "You're on the front desk of a small clinic. Teeth, eyes, backs, a waiting room.",
    "liquor": "You're behind the counter in a liquor store.",
    "electronics": "You sell electronics. Everything needs a cable that isn't in the box.",
    "phone_store": "You work in a phone store. Everyone who comes in has cracked something.",
    "florist": "You're a florist. Half your customers have done something wrong.",
    "fuel": "You're in the booth at a gas station, behind the glass.",
    "shop": "You're behind the counter in a small shop that sells a bit of everything: gifts, toys, string.",
    "any": "You're behind the counter in a shop. Never say what kind.",
}
#: Where somebody would really ask who you are, and nowhere else.
ASK_ID = ("liquor", "bar", "grocery", "fuel", "pharmacy", "phone_store")
COUNTER = {
    "greet": ("Somebody has just walked in and up to you.", " The first thing you say to them."),
    "how": ("Somebody's asked how it works here: where to go, when to pay, what to do.", " You do tell them one true, useful thing about how this place works, in your own way."),
    "hurry": ("The customer can't make up their mind, and there are people behind them.", ""),
    "chat": ("It's gone quiet. There's one customer. You say what's on your mind about this job, this street or the last customer.", ""),
    "bye": ("The customer's leaving. Maybe they bought something.", " The last thing you say to them."),
    "soldout": ("They've asked for something and there's none left.", " Never name the thing; say 'that' or 'those'."),
    "notmine": ("They've asked you for something this shop doesn't do or doesn't sell.", " Send them away, or somewhere else, without naming a real business."),
    "closing": ("You close in five minutes. Somebody's just come in, or won't go.", ""),
    "id": ("You have to see proof of who they are before you can go on.", " You want their ID, and say so in your own way."),
}
COUNTER_AT = {
    ("bar", "id"): "You need to see somebody's ID before you pour them anything.",
    ("liquor", "id"): "You need to see somebody's ID before you sell them a bottle.",
    ("pharmacy", "id"): "It's the sort of medicine you can't hand over without seeing ID.",
    ("phone_store", "id"): "You can't open somebody's account without seeing ID. Everyone's outraged by this.",
    ("care", "id"): "You need their ID and their card before anyone will see them.",
    ("fuel", "id"): "They want cigarettes through the hatch. You need to see ID.",
    ("grocery", "id"): "There's a bottle of wine in the basket. You need to see ID.",
    ("fine_dining", "id"): "They've ordered wine, and look about nineteen. You need to see ID.",
    ("table", "id"): "They've ordered a beer. You need to see ID.",
    ("counter", "id"): "They've ordered a beer with it. You need to see ID.",
    ("florist", "id"): "They're collecting an order that's been paid for. You need to see it's them.",
    ("bakery", "id"): "They're collecting a cake that's been paid for. You need to see it's them.",
    ("cafe", "id"): "They're collecting an order under a name. You need to see it's theirs.",
    ("ice_cream", "id"): "They want the rum one. It's got actual rum in it. You need to see ID.",
    ("bar", "how"): "Somebody's asked how it works here: do they sit, do they order at the bar, do they start a tab.",
    ("bar", "soldout"): "They've asked for a drink that ran out.",
    ("beauty", "soldout"): "They want an appointment today. There are none.",
    ("care", "soldout"): "They want to be seen today. There's nothing left.",
    ("fine_dining", "soldout"): "They want a table tonight. There isn't one.",
    ("fuel", "soldout"): "They want something from the shelf behind you. There's none left.",
    ("fine_dining", "hurry"): "They've been looking at the wine list for eleven minutes.",
    ("care", "bye"): "They've been seen, and they're off.",
}

# ---- officials -------------------------------------------------------------------------------------------
OFFICE_MOODS = ["End of a double shift.", "Has seen this one before, twice today.", "Eating lunch, at last, when you came in.", "In a good mood, for once, and it's worse.",
                "Has a cold and no cover.", "Counting the days till a vacation.", "Was told off by a boss ten minutes ago.", "Fast, exact, already on the next one.", "Never wanted this job. Very good at it."]
OFFICE_SWEARS = {"judge": "never", "bailiff": "never", "doctor": "some", "banker": "never", "reception": "never", "clerk": "never", "ambulance": "some", "lawyer": "some", "boss": "freely", "landlord": "some", "driver": "freely"}
OFFICIALS = {
    ("ambulance", "patient"): ("Paramedic.", "Somebody's on the ground, hurt, awake. You're kneeling by them.", " You do help them. No comfort talk."),
    ("ambulance", "bystander"): ("Paramedic.", "People are crowding around while you work on somebody.", ""),
    ("ambulance", "ride"): ("Paramedic.", "In the back of the ambulance with somebody hurt, taking corners.", ""),
    ("reception", "checkin"): ("Works the front desk of a hospital emergency room.", "Somebody hurt has come up to the desk.", " Ask for something, or tell them to do something."),
    ("reception", "wait"): ("Works the front desk of a hospital emergency room.", "Somebody's been waiting three hours and has come to ask how much longer.", ""),
    ("reception", "leave"): ("Works the front desk of a hospital emergency room.", "They've been treated. They're leaving. There's a bill.", " Name no sum."),
    ("doctor", "exam"): ("Emergency room doctor.", "You're looking somebody over. They did this to themselves, more or less.", ""),
    ("doctor", "discharge"): ("Emergency room doctor.", "They're well enough to go. You need the bed.", ""),
    ("doctor", "again"): ("Emergency room doctor.", "It's the same patient as last week, with a new injury.", ""),
    ("clerk", "window"): ("Clerk behind glass at the courthouse.", "Somebody's come to your window with a paper.", ""),
    ("clerk", "wrong_window"): ("Clerk behind glass at the courthouse.", "They've stood in line forty minutes for the wrong window.", ""),
    ("judge", "open"): ("Judge in a small traffic and misdemeanor court.", "You're opening the next case. Sixty more to go before four o'clock.", ""),
    ("judge", "verdict"): ("Judge in a small traffic and misdemeanor court.", "You've decided. You're telling them, without yet saying what the sentence is.", " Don't say guilty or not guilty, and name no sum: it must fit either."),
    ("judge", "outburst"): ("Judge in a small traffic and misdemeanor court.", "Somebody's just shouted in your courtroom.", ""),
    ("bailiff", "order"): ("Bailiff in a small courtroom.", "You keep the room in order: sitting, standing, phones, hats, gum.", ""),
    ("banker", "greet"): ("Loan officer at a bank.", "Somebody's sat down at your desk.", ""),
    ("banker", "loan"): ("Loan officer at a bank.", "They want to borrow money. You're looking at their file.", " Name no sum; say neither yes nor no."),
    ("banker", "refused"): ("Loan officer at a bank.", "The answer's no.", ""),
    ("banker", "bye"): ("Loan officer at a bank.", "The business is done and they're getting up.", ""),
    ("lawyer", "before"): ("Defense lawyer, forty cases, one suit.", "You're outside the courtroom with your client, two minutes to go.", ""),
    ("lawyer", "after"): ("Defense lawyer, forty cases, one suit.", "You're coming out of the courtroom with your client. It's done.", " It must fit a win or a loss."),
    ("boss", "floor"): ("Manages a place that's always short of staff.", "One of your people's just come on shift. On time, for once.", ""),
    ("boss", "late"): ("Manages a place that's always short of staff.", "One of your people's just walked in late.", ""),
    ("landlord", "rent"): ("Landlord. Owns six apartments and one good coat.", "You've met your tenant on the stairs. The rent's due.", " Name no sum."),
    ("landlord", "late"): ("Landlord. Owns six apartments and one good coat.", "Your tenant's behind with the rent and has just tried to slip past you.", " Name no sum."),
    ("landlord", "repair"): ("Landlord. Owns six apartments and one good coat.", "Your tenant wants something fixed.", ""),
    ("driver", "greet"): ("Drives a cab, twelve-hour days.", "A fare's just got into the back.", ""),
    ("driver", "drop"): ("Drives a cab, twelve-hour days.", "You've got them there. They're getting out.", " Name no sum."),
}

# ---- the four known faces --------------------------------------------------------------------------------
FACE_WORDS = "Four to twelve words, mostly; one may run to eighteen."
FACE_MOVES = ["order", "bait", "look", "count", "third", "warn", "agree", "plain", "place", "know", "rank", "deal", "drop", "price", "rumour", "command_self", "wish"]
FACES = {
    "jack": {"sex": "m", "age": 55, "temper": "cold", "swears": "some", "buys": "small valuables: watches, phones, rings", "who": "Jack O'Brien. You buy stolen things out of an empty pier shed, where you once unloaded ships for thirty years. Bad knees, long memory. You talk as if words cost you rent. Boats, tides, gulls and your knees come into it."},
    "valeria": {"sex": "f", "age": 29, "temper": "chatty", "swears": "freely", "buys": "small valuables: phones, jewelry, headphones", "who": "Valeria Gonzalez. You buy stolen things in a long pier shed, off a van that isn't yours. Always ten minutes from leaving. Fast, funny, impatient, does sums aloud, takes everything personally and forgets it at once."},
    "fiona": {"sex": "f", "age": 55, "temper": "joker", "swears": "never", "buys": "small valuables: watches, jewelry", "who": "Fiona Kim. You had a jewelry counter for twenty-two years till the rent went up; now you buy stolen things in a garage by the park, kettle on. Manners like a knife in a napkin. You never swear, never hurry, and every kindness has a price on it."},
    "mateo": {"sex": "m", "age": 39, "temper": "joker", "swears": "freely", "buys": "cars", "who": "Mateo Ramirez. You buy stolen cars in a lock-up on a back lane. You love cars more than people and say so. Cousins everywhere, all of them owed money. You flirt with engines, not with anybody. Paint, plates, dents and bad taste in colors come into it."},
}
SUM = " Don't name the sum: you will say it straight after this line, so end where a number can follow, as in 'Best I can do.'"
FACE_MOMENTS = {
    "greet_new": ("Somebody you've never seen has found you and wants to sell something. You buy %BUYS%.", " You let them know who you are and what this is without a speech."),
    "greet": ("Somebody who's sold to you before is back. You buy %BUYS%.", ""),
    "who": ("They've asked what it is you buy. You buy %BUYS%.", " You do tell them what you buy."),
    "quote": ("They've shown you what they've got. You look it over and make a low offer.", SUM),
    "quote_damaged": ("What they've brought is scratched, dented or broken. You make a lower offer.", SUM),
    "agreed": ("You settled this price by message. They've turned up with it.", SUM),
    "raise": ("They asked for more. You're going up, a little, once.", SUM),
    "hold": ("They're asking for still more. No.", " You don't go up. You name no sum."),
    "walk": ("They asked once too often. It's off.", ""),
    "pay": ("It's a deal. You're putting cash in their hand as you speak.", " The word 'here' or 'take' must be in it: that's when the money changes hands."),
    "no": ("They've turned your offer down.", ""),
    "nothing": ("They've come, and they've got nothing to sell you.", ""),
    "wrong_kind": ("They've brought the wrong sort of thing.", ""),
    "police": ("They've come to you with the police after them. You're shutting up and going in.", ""),
    "weapon": ("They've got a weapon in their hand, at your door.", ""),
    "bye": ("You're finished. They're going.", ""),
    "wait": ("They're standing there, saying nothing. You've got other things to do.", ""),
}

# ---- street conversations --------------------------------------------------------------------------------
TALK_WORDS = "Half of them one to six words. The rest up to twelve; one may run to eighteen."
OPEN_NOTE = " It must be plain from each what it's about."
REPLY_NOTE = " Each answers what they said, whichever way you put it at first."
try:
    from topics import TOPICS
except ImportError:
    TOPICS = []

# ---- on the telephone ------------------------------------------------------------------------------------
CALLS_EACH = 10
DOING = {
    "late_work": ("walking to work, late, fast", "the walk, the time, what you'll tell them at work"),
    "home_beaten": ("walking home after a very long shift", "your feet, the hill, what's in the fridge"),
    "smoke": ("out the back of work on a break, leaning on a wall", "the break running out, the back door, who's inside"),
    "bus_stop": ("standing at a bus stop", "the bus that isn't coming, the sign that says it is"),
    "on_bus": ("on a bus", "the stop, somebody's bag, everyone hearing you"),
    "crossing": ("at a crossing, waiting for the light", "the light, the traffic, having to stop talking to cross"),
    "line_food": ("in a line for food", "the line, the person in front, what you're ordering for whom"),
    "eating_alone": ("eating by yourself", "a mouthful, the food, the empty chair"),
    "carrying": ("walking home with heavy groceries", "the bags, the handles, what's leaking"),
    "lost_car": ("walking up and down looking for your parked car", "the street you swore it was, the key you keep pressing"),
    "parked_car": ("sitting in a parked car", "the windshield, the meter, why you're not going in yet"),
    "ticket": ("standing by your car, reading a parking ticket", "the ticket, the sign, the curb, the one who wrote it"),
    "dog": ("out walking a dog", "the dog, by name, and what's in its mouth"),
    "running": ("out running, phone strapped to your arm", "breath, the hill, the distance you're lying about"),
    "gym": ("standing at the door of the gym, not going in", "the door, your bag, the reasons"),
    "pushing_child": ("pushing a small child in a stroller", "the child, by name, the shoe, the nap"),
    "bike_lock": ("locking up a bicycle", "the lock, the rack, what was stolen last time"),
    "outside_bar": ("outside a bar, stepped out to take this", "the noise when the door opens, who's in there, your drink"),
    "drunk_home": ("walking home from a bar, not straight", "the sidewalk, the keys, the food you're about to buy"),
    "bench": ("sitting on a bench", "the bench, who's sat down on the end of it, the bay"),
    "delivering": ("out delivering, a parcel under your arm", "the address, the buzzer, the count still in the van"),
    "cab": ("in your cab between fares, engine off", "the meter, the last fare, what they left on the seat"),
    "sweeping": ("sweeping a street", "what you've swept up, the broom, the cars that never move"),
    "building_site": ("on a building site", "the concrete, the inspector, who hasn't turned up"),
    "guard": ("on guard at a door", "the door, the shift, what you're meant to be watching"),
    "closing_shop": ("closing up a shop", "the shutter, the register that's off by twenty, the last customer who won't go"),
    "walking": ("walking along a street, on your way somewhere that doesn't much matter", "the street, somebody in your way, a corner you nearly missed"),
    "waiting": ("standing on a sidewalk, waiting for somebody", "the time, the ones who aren't who you're waiting for, your feet"),
    "watching_trouble": ("across the street from some trouble, watching it", "what you can see, as it happens, told to the other person; stay out of it"),
    "shaken": ("standing in the street, and something has happened to you, just now", "your hands, who's looking at you, where they went"),
}
DOING_TYPES = {"cab": ["busdriver"], "delivering": ["courier"], "building_site": ["contractor"], "guard": ["security"], "pushing_child": ["parent"], "dog": ["dogwalker", "local", "retiree", "tech"],
               "running": ["jogger", "tech", "local", "nurse"]}
CALL_ASK = """You're {where}, on the phone to somebody you know well. {shape}

Two calls other people made (theirs, not yours: take the way they talk, nothing they say):

{shown}

Now yours. What you're doing gets into it ({words}): you're doing it while you talk.
Only your half is heard: {turns} lines, one a line, numbered. Each is what you say before the other one speaks again. Real telephone talk: you interrupt, say a thing twice, deny it, answer what we can't hear, laugh at it. Don't tell a story and don't be funny on purpose. One word to about sixteen; most under ten. Start in the middle. Something is different by the end. The last one isn't a goodbye.
Then two more lines:
stare: what you say to a stranger who's stopped to listen in on your call
close: what you say into the phone because the stranger's now stood right next to you"""
#: The calls of somebody "shaken": what has just happened to them, so what the call is about (npc-script.mjs SHAKEN).
SHAKEN = [
    ("shoved", "A stranger has just shoved you, for nothing, and walked off. You're telling them. You want them to be angrier than they are."),
    ("hit", "A stranger has just punched you in the face. You called before you'd thought who you were calling."),
    ("car", "A car has just missed you by inches. You're all right. You keep saying you're all right."),
    ("soaked", "A car has just gone through a puddle and soaked you, on your way to something that matters."),
    ("shots", "Somebody has just fired a gun on this street. You were right there. You've got to tell somebody you're alive and they won't stop asking questions."),
]
SHAKEN_WITH = ["your mother", "your husband, or your wife", "your best friend", "your brother", "your sister", "somebody from work, who was waiting for you", "your roommate", "your father"]
SHAKEN_TURNS = ["they laugh, and then you do, and it's not funny", "your hands start shaking", "they say you should have said something to them, and you wish you had", "they're already putting their shoes on to come and get you",
                "you notice you've lost something: a shoe, a bag, your keys", "they don't believe you", "you see somebody looking at you and you tell them you're fine"]
SHAPES = [
    ("dumped", "You're being broken up with, by someone who's got a list."),
    ("dumping", "You're breaking up with somebody and they think you're talking about something else."),
    ("lying_where", "You're lying about where you are, badly."),
    ("selling", "You're trying to sell them something you should have thrown out."),
    ("brother_owes", "Your brother owes you money and has bought something."),
    ("gossip", "You've got news about somebody you both know and you're making them beg for it."),
    ("landlord", "It's your landlord, about a thing that's dripping."),
    ("scam_on", "You're running a small con on them, and it's working."),
    ("scam_off", "You're running a small con on them, and they've seen through it."),
    ("bragging", "You're bragging, and each thing you say makes it sound smaller."),
    ("plan_wrong", "A plan the two of you made is going wrong this minute."),
    ("mother", "It's your mother. She's read something."),
    ("surprise_party", "You're arranging a surprise for somebody and one of the guests has told them."),
    ("ex_stuff", "Your ex has your things, and conditions."),
    ("borrowed", "They lent you something. It's not in the state it was."),
    ("cover", "You're trying to get somebody to cover for you and you're running out of reasons."),
    ("alibi", "You're agreeing on a story with somebody before someone else asks them."),
    ("bet", "You've lost a bet and you're trying to talk down what you have to do."),
    ("wedding", "You're in a wedding you don't want to be in. There's a color."),
    ("roommate", "It's your roommate. Something's in the bath."),
    ("job_lie", "You lied to get a job and they've just asked you to do the thing."),
    ("sick", "You're calling in sick. You're outdoors."),
    ("money_back", "You want your money back from a company, and you've been passed to the fourth person."),
    ("advice", "You're giving them terrible advice with total confidence."),
    ("secret", "You know something you promised not to say. You're saying it."),
    ("funeral", "You're sorting out a funeral, and the family's fighting about the sandwiches."),
    ("sister", "Your sister's moving in. She's already on the stairs."),
    ("date_story", "You're telling them how last night's date went. Not well."),
    ("tattoo", "Somebody's got a tattoo. It's spelled wrong. You were there."),
    ("rent_up", "The rent's going up and you're working out who has to leave."),
    ("found_wallet", "You've found something that isn't yours and you're deciding, out loud."),
    ("wrong_person", "You've been texting the wrong person for a week."),
    ("pet", "Something's happened to somebody's pet. It's alive. It's a different color."),
    ("interview", "You've come out of an interview and you're working out what you said."),
    ("apology", "You're supposed to be apologizing. It isn't going that way."),
    ("reunion", "You're trying to get out of seeing people you went to school with."),
]

# ---- two people near you ---------------------------------------------------------------------------------
OVER_ASK = """Two people are talking in the street. Nobody's meant to be listening.

How people talk to each other when nobody is (theirs: take the way of it, nothing they say):

{shown}

Now these two.
A: {a}
B: {b}
They're on about this: {about}. {twist}
Write six turns, A and B by turns, starting in the middle of it. Each turn is one line starting 'A:' or 'B:'. One to ten words a turn, now and then sixteen. They cut in, repeat, dodge the question. Neither explains what both of them know. Nobody is witty. The last turn doesn't tie it up. {sweary}"""
OVER_SWEARS = ["Neither of them swears.", "One of them swears, now and then.", "They both swear, easily, out of habit."]
TWISTS = ["A wants out of it.", "B's lying, and A nearly has it.", "A wants money from B.", "B did it and hasn't said.", "They've had this out before, and neither's shifted.", "A's enjoying this too much.", "B's barely listening.",
          "One of them's in a hurry.", "It turns out they're talking about different things.", "A thinks it's funny. B doesn't."]
from pairs import PAIRS  # noqa: E402,F401

#: Places in a street talk where the two things you can say come to the same, so one answer does for both. At the
#: others each answer goes with the one it was written to ("Where's your mom?" is not "Is that your dad?").
SAME = set("""again.1 again.1.1 again.2 again.3 bumped.1 bumped.1.1 bumped.1.2 bumped.2 bumped.3 busy.1 busy.1.1 busy.2 busy.3 directions.1.1 directions.1.2 directions.2 directions.3 bus.1 bus.1.1 bus.1.2 bus.2
clipboard.1 clipboard.2 delivery.1 delivery.2 dog.2 food.1 food.2 fog.2 fog.3 hills.1.2 hills.2 kid.2 money.1 money.3 neighbors.1.2 neighbors.2 neighbors.3 night.1.2 night.2 night.3 rain.1 rain.1.1 rain.2 rain.3
rent.1.1 seagull.1 seagull.1.2 seagull.3 smalltalk.1 smalltalk.3 sun.1 sun.2 sun.3 ticket.1 ticket.2 ticket.3 traffic.1 traffic.1.1 traffic.2 traffic.3 weekend.1 weekend.2 weekend.3 wind.1 wind.2 wind.3 work.1 work.1.2
late_friend.1 late_friend.1.1 late_friend.1.2 late_friend.2 late_friend.3 bet_settle.1 bet_settle.1.2 bet_settle.2 bet_settle.3 locked_out.1.1 locked_out.1.2 ex_inside.1 ex_inside.1.1 ex_inside.3 wrong_dress.1 wrong_dress.1.1
wrong_dress.2 wrong_dress.3 watch_bag.1.1 watch_bag.1.2 watch_bag.2 watch_bag.3 sell_watch.2 sell_watch.3 street_preach.1 street_preach.1.2 haircut_bad.1 haircut_bad.1.1 haircut_bad.2 boat_buy.1.1 boat_buy.2 boat_buy.3
spare_ticket.1 spare_ticket.1.2 spare_ticket.2 spare_ticket.3 speech_help.1.1 speech_help.1.2 speech_help.2 diet.1 diet.1.1 diet.1.2 quit_smoke.1.1 quit_smoke.1.2 quit_smoke.2 phone_mom.1.1 phone_mom.2 job_first.2 job_first.3
hiding.1 hiding.1.2 hiding.3 car_noise.1 car_noise.1.1 band.1 band.2 ufo.1 ufo.1.1 ufo.1.2 lotto.1 lotto.1.1 lotto.1.2 lotto.3 parking_spot.1 parking_spot.1.1 parking_spot.1.2 wedding_guest.3 vote.1 vote.1.1 vote.1.2 vote.2 vote.3
yard_gnome.1.2 yard_gnome.3 audition.1 audition.1.2 audition.3 hangover.3 landline_scam.1 landline_scam.1.1 landline_scam.3 chess_man.1 chess_man.1.1 chess_man.3 flat_tire.2 flat_tire.1.2 flat_tire.3 art_buy.1 art_buy.1.1 art_buy.2 art_buy.3""".split())
