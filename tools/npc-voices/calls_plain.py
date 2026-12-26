"""Telephone calls as whole scenes (docs/179): who is on the line, what each of the two wants, where it turns.

The model writes both halves; the game keeps the one you hear (sieve.py). A half cut from a real talk answers something;
a half written alone only sounded as if it did, and nobody could tell who was on the other end.
"""
#: key: (who is on the other end, what they want, what you want, how it turns)
SCENES = {
    "couch": ("your mother", "She's bought you a couch. It's on a truck, it's coming today.", "You don't want it. It won't fit through the door.", "it's already outside your building"),
    "tooth": ("your sister, at the dentist with your kid", "She wants to know who said the kid could have gum.", "You want to know what it's going to cost.", "it was two teeth"),
    "brother_boat": ("your brother", "He's bought half a boat with the money he owes you.", "You want your nine hundred dollars.", "you ask which half"),
    "list": ("the one you live with, who's leaving", "They've written down why. They're reading it to you.", "You want to argue with number four.", "number six is fair and you go quiet"),
    "leaving": ("somebody you've been seeing for a month", "They think you're calling about Saturday.", "You're trying to end it, nicely, and it isn't getting through.", "they thought you weren't together anyway"),
    "bathroom": ("your landlord", "He says run a towel under it till Monday.", "Water's coming through the ceiling from upstairs.", "he asks if you've tried knocking"),
    "keys": ("your roommate, locked out", "They want you to come home now.", "You're not going home now. You told them to take the keys.", "the stove's on"),
    "boss_sick": ("your boss, who you told you were sick", "She wants to know what that noise is behind you.", "You need her to believe you're in bed.", "she's across the street, or says she is"),
    "cousin_wedding": ("your cousin, getting married on Saturday", "They need you to walk in with Uncle Ray.", "You'll do anything but walk in with Uncle Ray.", "Uncle Ray asked for you"),
    "dog_vet": ("your ex, who has the dog this week", "The dog ate a sock. They want half of what the vet costs.", "You want to know whose sock.", "it's yours, from March"),
    "car_loan": ("your nephew, who borrowed your car", "He's telling you it's fine before he tells you what it is.", "You want him to say what he hit.", "it was your other car"),
    "poker": ("a friend you play cards with", "He wants to know who told his wife.", "It was you. You're hoping he thinks it was Dennis.", "Dennis is with him"),
    "mom_phone": ("your mother, who can't get her email", "She says it's gone. All of it. She pressed something.", "You want her to turn it off and on.", "she's been holding the television remote"),
    "dad_ladder": ("your father, who's seventy-eight", "He's on the roof. He wants to tell you how good it looks.", "You want him off the roof.", "he called because the ladder fell"),
    "casserole": ("your aunt", "She's doing the food for the funeral and somebody else is bringing the same thing.", "You want to stay out of it.", "the somebody is your wife, or your husband"),
    "name_tattoo": ("your best friend, just out of the tattoo place", "They want you to say it looks good.", "You've seen the picture. It's spelled wrong.", "they ask what's wrong with it"),
    "job_got": ("your sister", "She wants to know how the interview went.", "You got the job and you don't trust it.", "you don't know what the job is"),
    "job_lost": ("your wife, or your husband", "They're asking what you want for dinner.", "You were let go at ten this morning and haven't said so.", "they already know, somebody called the house"),
    "parking": ("a friend who's circling the block", "They want you to go and stand in a space for them.", "You're not going to stand in a space.", "you're standing in the space"),
    "eleven_bikes": ("your brother-in-law, who sells things", "He wants to leave some bikes at your place, just till Thursday.", "You want to know where he got eleven bikes.", "they're in your garage already"),
    "birthday": ("your daughter, who's eight", "She wants to know if the present is alive.", "You can't say. You can't lie to her either.", "she's heard it bark"),
    "surprise": ("the friend you're planning a party with", "They let it slip. To him. To his face.", "You want to know exactly what was said.", "he thinks it's for somebody else and he's hurt"),
    "money_back": ("a store, on the phone with their returns desk", "They say it's been opened.", "Of course it's been opened. That's how you know it's broken.", "it's the wrong store"),
    "wrong_text": ("a friend", "They want to know why you sent them a picture of your foot.", "It was meant for the doctor.", "you ask who else got it"),
    "neighbor_rooster": ("your neighbor", "She says it's not a rooster, it's a hen with problems.", "You want to sleep past five.", "she offers you eggs"),
    "ex_blender": ("your ex", "They want the blender back.", "You're keeping the blender. You bought the blender.", "you broke it a year ago"),
    "bank_hold": ("your bank, after forty minutes on hold", "They need your mother's maiden name and you've given it three times.", "Somebody's spent two hundred dollars at a tire place and you don't have a car.", "you remember lending somebody the card"),
    "doctor_result": ("your brother, who's just come from the doctor", "He's telling you it's nothing, too fast.", "You want him to say the word the doctor said.", "it really is nothing and you're furious with him"),
    "loan": ("an old friend who hasn't called in two years", "He's asking how your mother is. He's asking how everybody is.", "You're waiting for him to ask for the money.", "he's calling to pay you back"),
    "kid_school": ("the school, about your son", "He's bitten somebody. They'd like you to come in.", "You want to know what the other kid did first.", "it was a teacher"),
    "camping": ("the friend who planned the trip", "They say it's going to be great, there's no bathroom but it's great.", "You want to know why nobody mentioned the bathroom.", "you've already paid"),
    "moving": ("a friend who's moving on Sunday", "They want to know if your back's better.", "Your back is as bad as it needs to be.", "they've got movers, they only wanted you there for the pizza"),
    "gossip_boss": ("somebody from your old job", "They're dying for you to guess who got walked out.", "You want the name. Just the name.", "it's the one who fired you"),
    "gossip_neighbor": ("your sister", "She wants to know if you saw who came out of number twelve this morning.", "You saw. You're going to make her beg.", "it was her ex"),
    "band": ("the drummer in your band", "He's quitting. He's been thinking about it a long time.", "You've got a show tonight.", "he'll do tonight if he can sing one"),
    "phone_scam": ("a man who says he's from the electric company", "He wants you to pay in gift cards or they'll shut you off.", "You know what he is. You've got ten minutes to kill.", "he asks you to please stop wasting his time"),
    "roof_date": ("your friend, after your date last night", "They want to know everything.", "You don't want to say that you fell asleep.", "so did the other one"),
    "gym_friend": ("the friend who got you to sign up", "They want to know if you went.", "You went. You went in. You used the bathroom.", "they're inside and didn't see you"),
    "crab": ("your father-in-law, on the pier", "He's caught something and wants to know if he can bring it over.", "Not in the bathtub. Not again.", "it's already in the bathtub"),
    "will": ("your brother, about your grandmother's things", "He says she promised him the clock.", "She promised you the clock.", "she promised everybody the clock"),
    "locked_bath": ("your husband, or your wife, at home with the kids", "One of them's locked in the bathroom and the water's running.", "You want them to use a butter knife on the lock.", "which one of them is locked in: it's the grown-up"),
    "grandma_date": ("your grandmother", "She's got a date. She wants to know what people wear.", "You want to know who he is and how old he is.", "he's sixty and she thinks that's a bit young"),
    "lottery": ("the friend you buy lottery tickets with", "You had four numbers. They want to know where the ticket is.", "You're trying to remember which pants.", "the pants are at the laundry"),
    "song": ("your brother", "He can't sleep because he can't think who sang that song.", "You want him to stop humming it at you.", "now you've got it and can't think who sang it either"),
    "tow": ("the tow yard", "They say you owe three days. You want them to say how it's three days when they took it this morning.", "You want your car, or at least the shoes that were in it.", "it isn't your car they've got"),
    "babysitter": ("the sitter", "She's asking where you keep the towels. All of them.", "You want to know why she needs all of them.", "it's only paint"),
    "apology": ("a friend you had words with last night", "They're waiting for you to say it.", "You called to say it and you can't get it out.", "they say it first and you're annoyed"),
    "alibi": ("a friend who's lying to his wife", "He was with you last night. If anybody asks, he was with you.", "You want to know where he really was.", "it's something stupid: a class, dancing, pottery"),
    "roommate_fish": ("your roommate", "Your fish is, they don't want to say it on the phone.", "You asked them to do one thing.", "it's the wrong fish, it was theirs"),
    "test": ("your son, who's nineteen", "He failed the driving test. The man got out of the car.", "You're trying not to laugh.", "he got out while it was moving"),
    "costume": ("the friend whose party it is", "They're telling you it was never a costume party.", "You're dressed. You're on your way.", "they ask what you came as"),
    "plumber": ("a plumber", "He can come between eight and six, sometime this week or next.", "You want him to say a day.", "he's the one who came last time and made it worse"),
    "raise": ("a friend from work", "She's telling you what the new guy makes.", "You want to know how she knows. You make less.", "the new guy told her because he thought it was low"),
    "allergy": ("your mother-in-law", "She put nuts in it. Only a few nuts.", "You've told her every year for six years.", "you've eaten some of it"),
    "bird": ("your wife, or your husband", "There's a bird in the house. They're on the table.", "You want them to open a window.", "it's gone in your closet and there are two"),
    "wallet": ("a stranger whose wallet you found", "They keep asking what's in it. They think you've taken something.", "You're trying to do a nice thing.", "it's got your neighbor's picture in it"),
    "mechanic": ("the garage that has your car", "He says it's the same thing as last time, only the other side.", "You want him to say a number.", "the number's more than you paid for the car"),
    "haircut": ("your sister, who's cut her own hair", "She wants you to come over and not say anything.", "You want to know how short.", "she's done the back first"),
    "flight": ("your brother, at the airport", "He's at the airport to pick you up.", "You land tomorrow. You're standing right here.", "he's paid for the whole day's parking"),
    "chess": ("your uncle, who plays by phone", "He's moved his bishop. He wants to know what you'll do about it.", "You've lost the board. You've been making it up for a week.", "he's been making it up too"),
}
ASK = """A telephone call. Write BOTH sides of it, though only YOU will be heard.

YOU: the person above, {where}.
THEM: {them}.
What they want: {they_want}
What you want: {you_want}
Where it turns: {turn}.

Two calls other people made, to hear how it goes (nothing in them is yours to use):

{shown}

How to write it:
- {turns} lines for YOU, and what THEM says between. Write "YOU:" or "THEM:" at the start of each. YOU goes first, in the middle of it.
- Somebody walking past hears only YOU, and has to be able to tell who's on the line and what it's about. So YOU calls them by what they are once (Ma, Uncle Ray, sir, honey, man), and says back the word that matters when it's hard to believe: "What do you mean, sold it?"
- YOU is {where}. That gets into it once or twice, because something there happens or gets in the way ({words}). Not in every line.
- YOU interrupts, says a thing twice, denies it, loses the thread, laughs at what THEM said. Most of YOUR lines are three to ten words. One may be longer.
- Ordinary words. Nobody's funny on purpose and nobody explains. {sweary}
- The last YOU line isn't goodbye, and it isn't a joke."""
SWEARS = ["YOU swears the way people do, two or three times in the call.", "YOU swears once, when it turns.", "YOU doesn't swear in this one.", "YOU swears when they can't believe it."]
